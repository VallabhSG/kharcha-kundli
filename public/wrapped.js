// Kharcha Kundli parser: statement text -> Txn[] -> Stats. Classic script, no DOM.
// Contract: CLAUDE.md "Code contract". Formats: docs/formats.md. Tests: node check.js

// Only the contract names become globals; helpers stay private so index.html can reuse any name.
var { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT } = (function () {
  var SAMPLE_STATS = {
    year: 2026,
    count: 1284,
    total: 342810,
    topSpend: { name: 'Swiggy', amt: 48200, count: 161, kind: 'food', person: false, known: true },
    topPerson: { name: 'Ramesh', amt: 3180, count: 212 },
    peakHour: 21,
    // rupees per hour of day, sums to total; evening peak at 9 PM
    hourly: [3100, 1450, 620, 310, 0, 120, 980, 4200, 9850, 14300, 42600, 9100,
      12400, 20800, 8900, 7400, 8200, 11600, 24580, 30500, 48900, 61240, 13200, 8460],
    late: { amt: 14920, count: 37, food: 10870, quick: 4050 },
    biggest: { name: 'Croma', amount: 42000, date: new Date(2026, 2, 3, 10, 15), known: true }, // a business from the brand map (E1o)
    first: { hour: 8, min: 12, name: 'Ramesh', known: false, person: true }, // 1 Jan, 8:12 AM chai
    weekday: [212, 168, 171, 165, 178, 186, 204], // Sun..Sat
    kinds: { food: 166, quick: 14, shop: 96, ride: 38, travel: 6, sub: 24, bill: 41, rent: 12, person: 520, other: 367 },
    median: 118,
    // rupees per month (December still running); sums to total
    monthly: [24100, 22850, 26400, 25200, 27900, 28300, 30150, 31800, 29600, 33400, 36700, 26410],
    trends: [
      { subject: 'late', dir: 'up', change: 0.8 }, { subject: 'quick', dir: 'up', change: 0.5 },
      { subject: 'chhutta', dir: 'down', change: -0.3 }, { subject: 'food', dir: 'up', change: 0.25 },
      { subject: 'people', dir: 'flat', change: 0.05 },
    ],
    type: { clock: 'night', rhythm: 'steady', circle: 'brands', ticket: 'chhutta', code: 'night-steady-brands-chhutta' },
    flavor: 'food',
    badges: [{ id: 'payments', tier: 3 }, { id: 'night-owl', tier: null }, { id: 'app-collector', tier: null }], // what its own numbers earn
    streak: { days: 23, from: new Date(2026, 9, 12), to: new Date(2026, 10, 3) },
    deliveryBreak: 19,
    people: 143,
    firstDate: new Date(2026, 0, 1, 8, 12),
    lastDate: new Date(2026, 11, 7, 22, 41),
    impulse: 52300,
    impulseCount: 180,
  };

  // ?demo=2: a contrasting Daily Commuter year (Uber on top, 8 AM peak, long streak, hardly any late nights).
  var SAMPLE_STATS_ALT = {
    year: 2026,
    count: 742,
    total: 215180,
    topSpend: { name: 'Uber', amt: 46880, count: 214, kind: 'ride', person: false, known: true },
    topPerson: { name: 'Suresh', amt: 4120, count: 61 },
    peakHour: 8,
    // morning and evening commute peaks; sums to total
    hourly: [0, 0, 0, 0, 0, 120, 1840, 14620, 38450, 22310, 9870, 6240,
      11380, 9650, 5120, 4380, 6910, 14260, 26940, 22150, 13480, 6820, 640, 0],
    late: { amt: 640, count: 2, food: 640, quick: 0 },
    biggest: { name: 'IRCTC', amount: 4860, date: new Date(2026, 9, 18, 7, 42), known: true },
    first: { hour: 7, min: 48, name: 'Uber', known: true, person: false },
    weekday: [40, 138, 141, 136, 139, 128, 20],
    kinds: { food: 52, quick: 12, shop: 41, ride: 268, travel: 9, sub: 12, bill: 30, rent: 12, person: 236, other: 70 },
    median: 180,
    monthly: [15200, 16100, 17350, 16800, 18200, 17900, 19400, 20100, 21300, 22650, 23180, 7000],
    trends: [
      { subject: 'ride', dir: 'up', change: 0.4 }, { subject: 'weekend', dir: 'down', change: -0.35 },
      { subject: 'food', dir: 'down', change: -0.2 }, { subject: 'sub', dir: 'flat', change: 0 },
    ],
    type: { clock: 'day', rhythm: 'steady', circle: 'brands', ticket: 'bada', code: 'day-steady-brands-bada' },
    flavor: 'ride',
    // what its own numbers earn, rarest first (730 non-rent payments, a 61-day streak, ~26% of rupees at 4-9 AM); Ride Regular is 4th
    badges: [{ id: 'payments', tier: 2 }, { id: 'streak', tier: 2 }, { id: 'early-bird', tier: null }],
    streak: { days: 61, from: new Date(2026, 7, 3), to: new Date(2026, 9, 2) },
    deliveryBreak: 27,
    people: 58,
    firstDate: new Date(2026, 0, 2, 7, 48),
    lastDate: new Date(2026, 11, 8, 19, 5),
    impulse: 14980,
    impulseCount: 64,
  };

  // pdf.js items -> one string per visual row: sort by y (top first), chain items within 3pt into a row, x-sort each row.
  // Items closer than 1pt join without a space, so per-glyph items still spell words.
  // ponytail: fixed 3pt y-tolerance (upi-ledger's value) and 1pt gap, untested on a real PDF; tune here if rows merge or split.
  function linesFromPdfItems(items) {
    var rows = [];
    items.filter((it) => it.str.trim())
      .map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }))
      .sort((a, b) => b.y - a.y)
      .forEach((it) => {
        var row = rows[rows.length - 1];
        if (row && row.y - it.y < 3) { row.items.push(it); row.y = it.y; }
        else rows.push({ y: it.y, items: [it] });
      });
    return rows.map((r) => r.items.sort((a, b) => a.x - b.x)
      .reduce((s, it, i, a) => s + (i && it.x - a[i - 1].x - a[i - 1].w >= 1 ? ' ' : '') + it.s, '')
      .replace(/\s+/g, ' ').trim());
  }

  // ---------- parsing ----------
  var MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';
  // Real month spellings only ("Sept" works, "MAYUR" doesn't); mon() reads the first 3 letters.
  var MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?(?![a-z])';
  var mon = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) / 3;
  // [regex anchored at text start, match -> [year, month0, day]]. Year is undefined when SBI's PDF wraps it to the next line.
  var DATES = [
    [new RegExp('^' + MON + '\\s*(\\d{1,2}),\\s*(\\d{4})', 'i'), (m) => [m[3], mon(m[1]), m[2]]], // PhonePe: Sep 25, 2026
    // GPay 03 May, 2026; SBI 1 Mar 2026 or a wrapped "12 Aug"; Kotak 01-Jul-2025; Canara 05-Aug-25
    [new RegExp('^(?:\\d{1,4}\\s+)?(\\d{1,2})[\\s-]*' + MON + '(?:[\\s,-]*(\\d{4})\\b|-(\\d{2})\\b)?', 'i'), (m) => [m[3] || (m[4] && '20' + m[4]), mon(m[2]), m[1]]], // Kotak: "1 05 Apr 2026"
    // PhonePe older CSV 2025-01-05; PNB 2026/04/02; Bank of Baroda's second layout leads with a txn id: S12345678 2026-04-01
    [/^(?:[A-Z]?\d{6,}\s+)?(\d{4})[-/](\d{1,2})[-/](\d{1,2})/, (m) => [m[1], m[2] - 1, m[3]]],
    // DD/MM/YYYY (Paytm, Union), DD/MM/YY (HDFC), DD-MM-YYYY (Axis), DD.MM.YYYY (ICICI); a serial number may lead. Never US order.
    [/^(?:\d{1,4}\s+|[A-Z]{1,2}\d{6,10}\s+)?(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/, (m) => [m[3].length === 2 ? '20' + m[3] : m[3], m[2] - 1, m[1]]],
  ];
  var TIME12 = /\b(\d{1,2}):?(\d{2})(?::\d{2})?\s*([ap])\.?m\b/i; // colon optional: PhonePe via pdf.js gives "0905 pm"
  var TIME24 = /\b(\d{1,2}):(\d{2})(?::\d{2})?\b/; // Paytm 13:48:35, older PhonePe 08:56
  // The ₹ glyph may extract as ₹, "â‚¹", a backtick, a private-use char or nothing: accept 1-3 junk chars or none.
  var CUR = '(?:INR|Rs\\.?|â‚¹|[^\\w\\s,.:+\\-\\p{L}\\p{M}]{1,3})';
  var NUM = '(\\d[\\d,]*(?:\\.\\d{1,2})?)';
  var TYPED = new RegExp('\\b(DEBIT|CREDIT)\\b\\s*' + CUR + '?\\s*' + NUM, 'iu'); // PhonePe Type + Amount cells
  var MONEY = new RegExp('(?:(?<![\\w.,])([+-]))?\\s*(' + CUR + ')?\\s*' + NUM, 'gu');
  // Everything from the first ID or instrument label on is noise (GPay's received rows say "Paid to <your bank>" there).
  var TAIL = /\s(?:UPI\s*)?Transaction\s*ID\b.*|\sUTR\b.*|\sPaid\s*by\b.*|\sDebited\s*from\b.*|\sCredited\s*to\b.*/i;
  // ponytail: status keywords are a guess; no real fixture shows a failed row (formats.md §7).
  var FAILED = /\b(failed|failure|reversed|reversal|pending|declined)\b/i;
  // The 12-digit UPI reference (UTR/RRN): the only dedupe key. Bank narrations (UPI/DR/<ref>/...) come with E1c.
  var REF = /(?:UTR(?:\s*No)?|UPI\s*Transaction\s*ID|UPI\s*Ref(?:\s*No)?)\s*[.:]?\s*(\d{12})\b/i;
  // The user's own accounts, from instrument lines: "Paid by XXXX2090", "Debited from XX1234", "Paid by State Bank of India 9998".
  var OWN = /(?:paid\s*by|debited\s*from|credited\s*to)[^\t\d]{0,60}?(\d{4,})/gi; // bounded: no quadratic scan (QA L1)
  var masked = (name) => !/(?![Xx])\p{L}/u.test(name); // "XXXXXX1234", "******1234", "9876543210": nothing to show on a card
  // [verb, dir, kind, fixed name]. The first verb in the text wins. dir 'self' = transfer to own account, dropped.
  var VERBS = [
    [/self\s*transfer\s*to|transfer\s*to/, 'self'],
    [/mobile\s*recharged|paid\s*-\s*mobile\s*recharge|recharge\s*(?:of|for)/, 'out', 'bill', 'Mobile recharge'],
    [/dth\s*recharged?/, 'out', 'bill', 'DTH recharge'],
    [/fastag\s*recharged?/, 'out', 'bill', 'FASTag recharge'],
    [/bill\s*paid|bill\s*payment\s*for/, 'out', 'bill'],
    [/gold\s*purchased/, 'out', null, 'Digital gold'],
    [/gold\s*sold/, 'in', null, 'Digital gold'],
    [/money\s*sent\s*to|paid\s*to|payment\s*to|sent\s*to|transferred\s*to|purchase\s*of|international\s*roaming\s*pack\s*for|automatic\s*payment(?:.*?\bfor)?/, 'out'],
    [/money\s*received\s*from|received\s*from|refund\s*from|cashback(?:\s*from)?/, 'in'],
  ];
  var VERB = new RegExp(VERBS.map((v) => '(' + v[0].source + ')').join('|'), 'i');
  var APP_LED = new RegExp('^\\s*(?:' + VERB.source + ')', 'i');
  // [payee pattern, brand, kind]: legal entities -> brands (formats.md §7 plus well-known parents).
  var BRANDS = [
    // society maintenance (R5), before NoBroker: its "Hood" app collects maintenance, not rent
    [/no\s*broker\s*hood/i, 'NoBrokerHood', 'bill'],
    [/\bmy\s*gate\b|vivish\s*tech/i, 'MyGate', 'bill'],
    [/apna\s*complex/i, 'ApnaComplex', 'bill'],
    [/\badda\.io\b|apartment\s*adda|\badda\s*(?:app|payments?)\b/i, 'ADDA', 'bill'], // a bare "Adda" is a chai or momo stall
    // rent platforms (E1h, R5)
    [/no\s*broker/i, 'NoBroker', 'rent'],
    [/\brent\s*pay\b|cred[\s._-]*rent/i, 'RentPay', 'rent'],
    [/housing\.com/i, 'Housing.com', 'rent'],
    [/magic\s*bricks/i, 'MagicBricks', 'rent'],
    [/red\s*giraffe/i, 'RedGiraffe', 'rent'],
    [/nest\s*away/i, 'NestAway', 'rent'],
    [/\bzolo\b/i, 'Zolo', 'rent'],
    [/stanza\s*living|dtwelve/i, 'Stanza Living', 'rent'],
    [/\bcolive\b/i, 'Colive', 'rent'],
    [/\bsettl\b/i, 'Settl', 'rent'],
    [/rent\s*my\s*stay/i, 'RentMyStay', 'rent'],
    [/\bhousr\b/i, 'Housr', 'rent'],
    [/\bcoho\b/i, 'CoHo', 'rent'],
    [/your[\s-]*space\s*(?:living|student|hostel|co-?living)/i, 'Your-Space', 'rent'],
    [/olive\s*(?:living|by\s*embassy|co-?living)/i, 'Olive', 'rent'],
    [/tribe\s*stays?/i, 'Tribe Stays', 'rent'],
    [/\buniliv\b/i, 'Uniliv', 'rent'],
    [/hello\s*world\s*(?:co-?living|living|stays?)/i, 'Hello World', 'rent'],
    // food and quick commerce
    [/(?:swiggy\s*)?instamart/i, 'Swiggy Instamart', 'quick'],
    [/swiggy|\bbundl\b/i, 'Swiggy', 'food'], // "Bundla" is a surname
    [/blinkit|grofers|blink\s*commerce/i, 'Blinkit', 'quick'],
    [/zomato|\beternal\s*(?:ltd|limited)\b/i, 'Zomato', 'food'], // not "Eternal Jewellers"
    [/zepto|kiranakart/i, 'Zepto', 'quick'],
    [/bigbasket|innovative\s*retail/i, 'BigBasket', 'quick'],
    [/jio\s*mart/i, 'JioMart', 'quick'],
    [/flipkart\s*minutes/i, 'Flipkart Minutes', 'quick'],
    [/amazon\s*fresh/i, 'Amazon Fresh', 'quick'],
    [/amazon\s*now\b/i, 'Amazon Now', 'quick'],
    [/\blicious\b|delightful\s*gourmet/i, 'Licious', 'quick'], // not "Delicious Cakes"
    [/fresh\s*to\s*home/i, 'FreshToHome', 'quick'],
    [/country\s*delight/i, 'Country Delight', 'quick'],
    [/mother\s*dairy/i, 'Mother Dairy', 'quick'],
    [/\bkfc\b/i, 'KFC', 'food'],
    [/dunkin/i, "Dunkin'", 'food'], // Jubilant runs it too; the brand name wins
    [/popeyes/i, 'Popeyes', 'food'],
    [/domino|jubilant\s*food/i, "Domino's", 'food'],
    [/mcdonald|hardcastle/i, "McDonald's", 'food'],
    [/(?:tata\s*)?starbucks/i, 'Starbucks', 'food'],
    [/burger\s*king|restaurant\s*brands\s*asia/i, 'Burger King', 'food'],
    [/pizza\s*hut/i, 'Pizza Hut', 'food'],
    [/taco\s*bell|burman\s*hospitality/i, 'Taco Bell', 'food'],
    [/theobroma/i, 'Theobroma', 'food'],
    [/baskin\s*robbins|graviss\s*foods/i, 'Baskin Robbins', 'food'],
    [/barbeque[\s-]*nation/i, 'Barbeque Nation', 'food'],
    [/chai\s*point|mountain\s*trail\s*foods/i, 'Chai Point', 'food'],
    [/bikanervala/i, 'Bikanervala', 'food'],
    [/wow\s*!?\s*momo\b/i, 'Wow! Momo', 'food'],
    [/\beatclub\b|\bbox\s*8\b/i, 'EatClub', 'food'],
    [/magic\s*pin|samast\s*tech/i, 'magicpin', 'food'],
    [/hunger\s*box/i, 'HungerBox', 'food'],
    [/eazy\s*diner/i, 'EazyDiner', 'food'],
    [/indian\s*coffee\s*house/i, 'Indian Coffee House', 'food'],
    [/adyar\s*ananda\s*bhavan/i, 'Adyar Ananda Bhavan', 'food'],
    [/\bamul\s*(?:parlou?r|shop|ice\s*cream|dairy|store|outlet)\b|kaira\s*district|\bgcmmf\b/i, 'Amul', 'food'], // "Amul" alone is also a first name
    // rides and transit
    [/ola\s*electric/i, 'Ola Electric', 'shop'],
    [/\bola\b|ani\s*technologies/i, 'Ola', 'ride'],
    [/\buber\b/i, 'Uber', 'ride'],
    [/rapido|roppen/i, 'Rapido', 'ride'],
    [/\byulu\b/i, 'Yulu', 'ride'],
    [/bounce\s*(?:share|infinity|electric)|wicked\s*ride/i, 'Bounce', 'ride'],
    [/quick\s*ride$|quickride|\bidisha\s*info/i, 'Quick Ride', 'ride'], // not "Vidisha", not "Quick Ride Bike Rentals"
    [/\bindrive\b/i, 'inDrive', 'ride'],
    [/park\s*\+|\bparkplus\b/i, 'Park+', 'ride'],
    [/l\s*&?\s*t\s*metro|hyderabad\s*metro/i, 'Hyderabad Metro', 'ride'],
    [/\bcmrl\b|chennai\s*metro/i, 'Chennai Metro', 'ride'],
    [/maha\s*metro|maharashtra\s*metro|pune\s*metro|nagpur\s*metro/i, 'Maha Metro', 'ride'],
    [/\bkmrl\b|kochi\s*metro/i, 'Kochi Metro', 'ride'],
    [/kolkata\s*metro/i, 'Kolkata Metro', 'ride'],
    [/\bgmrc\b|ahmedabad\s*metro|gujarat\s*metro/i, 'Gujarat Metro', 'ride'],
    [/\bupmrc\b|lucknow\s*metro/i, 'UP Metro', 'ride'],
    [/\bbest\s*(?:undertaking|bus)\b/i, 'BEST', 'ride'],
    [/zophop|\bchalo\s*(?:app|mobility|bus)\b/i, 'Chalo', 'ride'],
    [/\baictsl\b/i, 'AiCTSL', 'ride'],
    // shopping
    [/amazon\s*prime|prime\s*video\b(?!\s*(?:studio|editing|shoot|mixing|works?|productions?))/i, 'Prime Video', 'sub'],
    [/amazon\s*web\s*services|\baws\s*india\b/i, 'AWS', 'sub'],
    [/amazon(?!\s*pay\s*later)/i, 'Amazon', 'shop'], // Pay Later is BNPL: sensitive
    [/flipkart(?!\s*pay\s*later)/i, 'Flipkart', 'shop'],
    [/myntra/i, 'Myntra', 'shop'],
    [/meesho|fashnear/i, 'Meesho', 'shop'],
    [/nykaa|fsn\s*e-?commerce/i, 'Nykaa', 'shop'],
    [/\bajio\b/i, 'AJIO', 'shop'],
    [/tata\s*cliq/i, 'Tata CLiQ', 'shop'],
    [/tata\s*(?:neu|unistore|digital)/i, 'Tata Neu', 'shop'],
    [/\bcroma\b|infiniti\s*retail/i, 'Croma', 'shop'],
    [/lenskart/i, 'Lenskart', 'shop'],
    [/pepperfry/i, 'Pepperfry', 'shop'],
    [/snapdeal/i, 'Snapdeal', 'shop'],
    [/first\s*cry|brainbees/i, 'FirstCry', 'shop'],
    [/purplle/i, 'Purplle', 'shop'],
    [/\bboat\s*(?:lifestyle|store)|imagine\s*marketing\s*(?:ltd|limited|pvt|private)/i, 'boAt', 'shop'],
    [/mama\s*earth|honasa/i, 'Mamaearth', 'shop'],
    [/westside\s*(?:store|retail|\.com)/i, 'Westside', 'shop'],
    [/\bzudio\b/i, 'Zudio', 'shop'],
    [/star\s*bazaa?r|trent\s*hypermarket/i, 'Star Bazaar', 'shop'],
    [/shoppers\s*stop/i, 'Shoppers Stop', 'shop'],
    [/lifestyle\s*international/i, 'Lifestyle', 'shop'],
    [/max\s*fashion/i, 'Max Fashion', 'shop'],
    [/pantaloons/i, 'Pantaloons', 'shop'],
    [/hennes\s*(?:&|and)\s*mauritz/i, 'H&M', 'shop'], // "H & M" alone could be initials; "Hennessy" is a name
    [/uniqlo/i, 'Uniqlo', 'shop'],
    [/\bikea\b/i, 'IKEA', 'shop'],
    [/vijay\s*sales/i, 'Vijay Sales', 'shop'],
    [/tanishq\s*(?:jewel|showroom)/i, 'Tanishq', 'shop'], // alone it's a first name
    [/caratlane/i, 'CaratLane', 'shop'],
    [/titan\s*company/i, 'Titan', 'shop'],
    [/more\s*(?:retail|supermarket|megastore)/i, 'More', 'shop'],
    [/spencer'?s\s*retail/i, "Spencer's", 'shop'],
    [/ratnadeep\s*(?:super|retail|mart)/i, 'Ratnadeep', 'shop'], // alone it's a first name
    [/nature'?s\s*basket/i, "Nature's Basket", 'shop'],
    [/style\s*baa?zaa?r|baazar\s*retail/i, 'Style Baazar', 'shop'],
    [/vishal\s*mega\s*mart/i, 'Vishal Mega Mart', 'shop'],
    [/souled\s*store/i, 'The Souled Store', 'shop'],
    [/indiamart/i, 'IndiaMART', 'shop'], // "India Mart" with a space is any local shop
    // travel
    [/irctc/i, 'IRCTC', 'travel'],
    [/makemytrip/i, 'MakeMyTrip', 'travel'],
    [/go\s*ibibo/i, 'Goibibo', 'travel'], // before redBus: a bare "Ibibo Group" stays redBus (one entity, two brands)
    [/cleartrip/i, 'Cleartrip', 'travel'],
    [/ease\s*my\s*trip|easy\s*trip\s*planners/i, 'EaseMyTrip', 'travel'],
    [/\byatra\s*(?:online|\.com)/i, 'Yatra', 'travel'],
    [/ixigo|le\s*travenues/i, 'ixigo', 'travel'],
    [/abhi\s*bus/i, 'AbhiBus', 'travel'],
    [/paytm\s*travel/i, 'Paytm Travel', 'travel'],
    [/\bair\s*india\b(?!\s*colony)/i, 'Air India', 'travel'],
    [/akasa\s*air|snv\s*aviation/i, 'Akasa Air', 'travel'],
    [/spice\s*jet/i, 'SpiceJet', 'travel'],
    [/interglobe|\bindigo\b/i, 'IndiGo', 'travel'],
    [/\bagoda\b/i, 'Agoda', 'travel'],
    [/booking\.com/i, 'Booking.com', 'travel'],
    [/airbnb/i, 'Airbnb', 'travel'],
    [/\boyo\b|oravel/i, 'OYO', 'travel'],
    [/treebo|ruptub/i, 'Treebo', 'travel'],
    [/fab\s*hotels|casa2\s*stays/i, 'FabHotels', 'travel'],
    [/zostel/i, 'Zostel', 'travel'],
    ...'KSRTC TSRTC TGSRTC MSRTC APSRTC UPSRTC GSRTC RSRTC HRTC'.split(' ').map((a) => [new RegExp('\\b' + a + '\\b', 'i'), a, 'travel']), // state buses
    // movies, services, government fees: named, no kind
    [/bookmyshow|bigtree\s*entertainment/i, 'BookMyShow', null],
    [/pvr\s*(?:inox|cinemas?|ltd|limited)\b|inox\s*(?:leisure|movies|cinemas?)\b/i, 'PVR INOX', null],
    [/miraj\s*cinemas?/i, 'Miraj Cinemas', null],
    [/urban\s*company|urbanclap/i, 'Urban Company', null],
    [/delhivery/i, 'Delhivery', null],
    [/physics\s*wallah/i, 'PhysicsWallah', null],
    [/protean\s*e-?gov|nsdl\s*e-?gov/i, 'Protean eGov', null],
    [/\bmp\s*online\b/i, 'MP Online', null],
    [/\bbpcl\b|bharat\s*petroleum/i, 'BPCL', null],
    [/\bhpcl\b|hindustan\s*petroleum/i, 'HPCL', null],
    [/\biocl?\b|indian\s*oil/i, 'IOCL', null],
    // bills: power, water, telecom, DTH, gas, civic
    [/bescom|bangalore\s*electricity/i, 'BESCOM', 'bill'],
    [/msedcl|maharashtra\s*state\s*electricity/i, 'MSEDCL', 'bill'],
    [/\bbses\b/i, 'BSES', 'bill'],
    ...('TANGEDCO TNPDCL TNEB TGSPDCL TSSPDCL TGNPDCL TSNPDCL APSPDCL APEPDCL APCPDCL UPPCL PSPCL KSEB WBSEDCL CESC DHBVN UHBVN AVVNL JVVNL DVVNL ' +
      'JDVVNL MPPKVVCL MPMKVVCL PGVCL DGVCL UGVCL MGVCL CESCOM GESCOM HESCOM MESCOM NBPDCL SBPDCL APDCL CSPDCL HPSEB HPSEBL JBVNL TPDDL BWSSB HMWSSB BBMP GHMC MCGM')
      .split(' ').map((a) => [new RegExp('\\b' + a + '\\b', 'i'), a, 'bill']), // discoms, water boards, municipal bodies (BBPS names)
    [/torrent\s*power/i, 'Torrent Power', 'bill'],
    [/delhi\s*jal\s*board/i, 'Delhi Jal Board', 'bill'],
    [/property\s*tax/i, 'Property Tax', 'bill'],
    [/netflix/i, 'Netflix', 'sub'],
    [/spotify/i, 'Spotify', 'sub'],
    [/(?:jio\s*|disney\s*\+?\s*)?hotstar|novi\s*digital|jio\s*star|jio\s*cinema|viacom\s*18/i, 'JioHotstar', 'sub'], // before Jio
    [/(?:jio\s*)?saavn\b/i, 'JioSaavn', 'sub'], // not "Saavni"
    [/(?:bharti\s*)?airtel(?!\s*payments?\s*bank)/i, 'Airtel', 'bill'], // Airtel Payments Bank is a transfer, never named
    [/\b(?:reliance\s*|my\s*)?jio(?:\b|post|prep|rech|fib)/i, 'Jio', 'bill'], // MYJIO, JIOPREP, JIORECH...
    [/vodafone|\bvi\s*(?:prepaid|postpaid|recharge)\b/i, 'Vi', 'bill'],
    [/\bbsnl\b/i, 'BSNL', 'bill'],
    [/\bmtnl\b/i, 'MTNL', 'bill'],
    [/\bact\s*fibe(?:r|\b)|atria\s*convergence/i, 'ACT Fibernet', 'bill'], // SBI's cut "ACT FIBE" too (not the loan app Fibe)
    [/hathway/i, 'Hathway', 'bill'],
    [/excitel/i, 'Excitel', 'bill'],
    [/tata\s*(?:play|sky)\b/i, 'Tata Play', 'bill'],
    [/dish\s*tv/i, 'Dish TV', 'bill'],
    [/\bd2h\b/i, 'd2h', 'bill'],
    [/sun\s*direct/i, 'Sun Direct', 'bill'],
    [/\bhp\s*gas\b/i, 'HP Gas', 'bill'],
    [/adani\s*total\s*gas/i, 'Adani Total Gas', 'bill'],
    // common unbranded-looking merchants (E1j): chains, metros, utilities, gas
    [/decathlon/i, 'Decathlon', 'shop'],
    [/\bd\s*mart\b|avenue\s*supermarts?/i, 'DMart', 'shop'],
    [/reliance\s*(?:smart|fresh|retail|trends|digital)/i, 'Reliance Retail', 'shop'],
    [/smart\s*bazaa?r/i, 'Smart Bazaar', 'shop'],
    [/chaayos/i, 'Chaayos', 'food'],
    [/third\s*wave/i, 'Third Wave Coffee', 'food'],
    [/cafe\s*coffee\s*day|coffee\s*day\s*global|\bccd\b/i, 'Cafe Coffee Day', 'food'],
    [/haldiram'?s|haldiram\s*(?:s|sn\w*|foods?|bhujia|products|marketing|ethnic|restaurant|sweets)\b|^haldiram$/i, "Haldiram's", 'food'], // also a first name
    [/rebel\s*foods|behrouz|faasos/i, 'Rebel Foods', 'food'],
    [/bmrcl|namma\s*metro|bangalore\s*metro/i, 'Namma Metro', 'ride'],
    [/\bdmrc\b|delhi\s*metro/i, 'Delhi Metro', 'ride'],
    [/mumbai\s*metro|\bmmopl\b/i, 'Mumbai Metro', 'ride'],
    [/namma\s*yatri/i, 'Namma Yatri', 'ride'],
    [/blusmart/i, 'BluSmart', 'ride'],
    [/tata\s*power/i, 'Tata Power', 'bill'],
    [/adani\s*electricity/i, 'Adani Electricity', 'bill'],
    [/mahanagar\s*gas|\bmgl\b/i, 'Mahanagar Gas', 'bill'],
    [/indraprastha\s*gas|\bigl\b/i, 'IGL', 'bill'],
    [/bharat\s*gas/i, 'Bharat Gas', 'bill'],
    [/\bindane\b/i, 'Indane', 'bill'],
    [/redbus|ibibo/i, 'redBus', 'travel'],
    // subscriptions
    [/youtube/i, 'YouTube', 'sub'],
    [/google\s*play/i, 'Google Play', 'sub'],
    [/\bgoogle\s*(?:india|asia|llc|cloud|one|pl\b|i\b)|\bgooglei\b|^google$/i, 'Google', 'sub'], // Play, One, YouTube billing entities
    [/apple\s*(?:media|services)|itunes/i, 'Apple', 'sub'],
    [/sony\s*liv|culver\s*max/i, 'Sony LIV', 'sub'],
    [/\bzee\s*5\b|zee\s*entertainment/i, 'ZEE5', 'sub'],
    [/\bgaana\s*(?:plus|\.com|ltd|limited)\b|gamma\s*gaana/i, 'Gaana', 'sub'], // "gaana" alone is Hindi for song
    [/kuku\s*fm|mebigo/i, 'Kuku FM', 'sub'],
    [/pocket\s*fm/i, 'Pocket FM', 'sub'],
    [/openai|chat\s*gpt/i, 'OpenAI', 'sub'],
    [/times\s*prime/i, 'Times Prime', 'sub'],
    [/linkedin/i, 'LinkedIn', 'sub'],
    [/fan\s*code/i, 'FanCode', 'sub'],
    [/\brooter\b/i, 'Rooter', 'sub'],
    [/go\s*daddy/i, 'GoDaddy', 'sub'],
    [/cult\.?\s*fit\b|curefit/i, 'cult.fit', 'sub'], // a gym, not medical (master's call): the brand wins over "Healthcare"
  ];
  // ponytail: keyword guess for independent eateries; misses names without a food word.
  // Rent labels some apps print ("House Rent", "Rent Payment"): rent, keeping the payee's name.
  var RENTISH = /\b(?:house|room|pg|flat)\s*rent\b|\brent\s*payment\b/i;
  var FOODISH = /restaurant|biryani|\bcaf[eé]\b|bakery|bakers|kitchen|dhaba|pizza|burger|sweets|\bfoods?\b|coffee|\bchai\b|\btea\s*stall|juice|bhavan|upahar|tiffin|canteen|\bmess\b|chaat|bhojan|rasoi|\bmomos?\b|patisserie|confection|\bcakes?\b|ice\s*cream|creamery|eatery|\beats\b|grill|tandoor|\bdosa|\bidli|thali|mithai|halwai|bistro|\bdiner\b|darbar|shawarma|kebab|falooda|lassi|\bpaan\b|snacks/i;
  // ponytail: keyword guesses for unbranded utilities, transit and shops; a "Power Gym" would read as a bill.
  var BILLISH = /\b(?:gas|power|electricity|energy|broadband|fibernet|water\s*(?:board|supply)|cable\s*tv|prepaid|postpaid|telecom)\b/i;
  var RIDEISH = /\bmetro\b|\brail\s*corp|\bcabs?\b|\btaxi\b|\bparking\b|\btoll\s*plaza|\brides?\b|\bbikes\b|rickshaw/i;
  var SHOPISH = /\bsupermarkets?\b|\bsupermarts?\b|\bhypermarket\b|\bsports\b|\bfootwear\b|\bfashions?\b|\bgarments\b|\bdepartmental\b|\bshoppers?\b|\bmall\b|\bappliances\b|\bopticals?\b|\bwatches\b|\bsarees?\b|boutique|stationery|\btoys\b|furniture|\bsales\b/i;
  var QUICKISH = /\bgroc(?:er|ery|eries)\b|\bdairy\b|\bmilk\b|\bbasket\b|vegetables|\bfruits\b/i;
  var SUBISH = /subscription|\bmusic\b|streaming|\bott\b/i;
  var TRAVELISH = /airlines|airways|aviation|\bair\s*india\b|\btravels\b|\btours\b|holidays|\bbus(?:es)?\b|\btrips?\b/i;
  var HINTS = [[RENTISH, 'rent'], [FOODISH, 'food'], [BILLISH, 'bill'], [RIDEISH, 'ride'], [SHOPISH, 'shop'], [QUICKISH, 'quick'], [SUBISH, 'sub'], [TRAVELISH, 'travel']];
  // The brand for a raw payee name, or null (Q11). A txn it names carries brand: true, the only source of `known`.
  // - A sensitive word in the raw name wins ("Amazon Pharmacy", "Jio Finance" stay hidden). BRAND_SAFE is the allow-list:
  //   cult.fit is a gym (master's call), and two legal names merely end in "Labs".
  // - The brand must start the name, after M/S, Mr, The: "Sharma Chai Point" and "New Star Bazar" are local shops.
  // ponytail: a real outlet printed with a prefix ("Hotel X Swiggy") stays unknown; it shows a kind label instead.
  // Each phrase is removed before the sensitive check, so it excuses only itself: "Curefit Pharmacy" stays hidden (Q13).
  var BRAND_SAFE = /curefit(?:[\s.]*health(?:\s*care)?)?|cult\.?\s*fit\b|mebigo\s*labs|idisha\s*info\s*labs|\bact\s*fibe(?:r\w*)?/gi; // "ACT FIBE(rnet)" isn't the loan app Fibe
  var hot = (name) => sens({ name: name.replace(BRAND_SAFE, ' ') });
  // A brand word inside a name says business ("CREDPAYSWIGGY", "Sharma Chai Point"), except one whole word in a person-shaped
  // name (2-3 words, letters only): "Ramesh Ola" is a person, and Ola a surname (Q14).
  var named = (name) => BRANDS.some((b) => {
    var m = b[0].exec(name); if (!m) return false;
    var a = m.index, z = a + m[0].length, whole = (!a || /\s/.test(name[a - 1])) && (z === name.length || /\s/.test(name[z]));
    return !(whole && /^[a-z]+$/i.test(m[0]) && /^[a-z]+(?:\s+[a-z]+){1,2}$/i.test(name.trim()));
  });
  var LEAD = /^(?:(?:m\/s|mr|mrs|ms|shri|sri|the|www|[a-z]\d{3})\b\.?\s*)+/i; // also "www", and outlet codes like "K040 KFC"
  var starts = (b, s) => { var m = b[0].exec(s); return m && m.index === 0; };
  var brandOf = (name) => {
    if (hot(name)) return null;
    var s = name.replace(LEAD, '');
    return BRANDS.find((b) => starts(b, s)) || null;
  };
  // Investments aren't spending (Vallabh): flagged here, dropped in buildStats like a self-transfer. Brand, clearing-house or
  // VPA names only; a bare "SIP" or "fund" isn't enough.
  // ponytail: a named list; an unlisted broker or fund house still counts as spending. Add names as fixtures show them.
  var INVEST = /zerodha|\bgroww\b|upstox|rksv\s*securities|angel\s*(?:one\s*(?:ltd|limited)|broking)|indmoney|indstocks|kuvera|paytm\s*money|\biccl\b|indian\s*clearing|nse\s*clearing|\bnsccl\b|bse\s*star|mutual\s*fund|kfin\s*tech|mf\s*utilit/i;
  var hint = (name) => (HINTS.find((h) => h[0].test(name)) || [])[1] || null;
  // The same word stems inside a VPA (bank rows keep it whole when the name is cut short): "malgudtiffin@ybl".
  var VPA_HINTS = [[/tiffin|biryan|bhojan|coffee|bakery|bakers|kitchen|sweets|momo|dhaba|cafe|restau|eatery|canteen|chaat/, 'food'],
    [/power|electric|broadband|fibernet|watersupply|gasagency/, 'bill'], [/metro|cabs|taxi/, 'ride'], [/dairy|milk|grocer|basket/, 'quick'],
    [/fashion|retail|supermar|footwear|garment|electronic/, 'shop'], [/airline|airways|travels|tours/, 'travel']];
  // Words in a VPA that only a business uses.
  var VPA_BIZ = /traders|agenc|enterpris|wholesale|store|mart|textile|steel|hardware|packag|industr|services|solutions|retail/;
  // Merchant VPAs: PhonePe QR (q…@ybl), Paytm QR, BharatPe, Razorpay, Google Pay for Business. They mark a business.
  var MERCHANT_VPA = /^(?:q\d{6,}|paytmqr|paytm-\d|bharatpe|gpay-\d)|\.rzp@|@okbiz/i;

  var num = (s) => parseFloat(s.replace(/,/g, ''));

  // One transaction's text, starting with its date. Returns a Txn, or null for noise, failed rows and self-transfers.
  // `cell` is a tab row's Type + Amount + Status cells: the amount is read only from there, never from the details (P1).
  function parseBlock(s, cell) {
    if (FAILED.test(s + ' ' + (cell || ''))) return null;
    var d, m, ref = (REF.exec(s) || [])[1] || null;
    for (var i = 0; i < DATES.length && !d; i++) if ((m = DATES[i][0].exec(s))) d = DATES[i][1](m), s = s.slice(m[0].length);
    if (!d || !d[0]) return null;
    var t = TIME12.exec(s) || TIME24.exec(s), hour = null, min = 0;
    if (t) { hour = (+t[1] % (t[3] ? 12 : 24)) + (/p/i.test(t[3]) ? 12 : 0); min = +t[2]; s = s.replace(t[0], ' '); }

    var own = cell === undefined, money = own ? s : cell, dir = null, amount = null;
    if ((m = TYPED.exec(money))) { dir = /^d/i.test(m[1]) ? 'out' : 'in'; amount = num(m[2]); money = money.replace(m[0], ' '); }
    // PhonePe's 2026 INR layout prints no DEBIT/CREDIT word: "Debited from XX1234" / "Credited to XX1234" (cut below as
    // tail) gives the direction, and a long payee pushes the amount onto the Transaction ID line.
    var tail = own ? (TAIL.exec(money) || [''])[0] : '', inst = /\b(Debited\s*from|Credited\s*to)\b/i.exec(tail);
    inst = inst && (/^d/i.test(inst[1]) ? 'out' : 'in');
    s = (own ? money : s).replace(TAIL, '');
    if (own) money = s;
    if (amount === null) {
      // last currency- or sign-marked number, else the last number (GPay: amount ends the date line)
      var all = [], pick;
      while ((m = MONEY.exec(money))) all.push(m);
      pick = all.filter((x) => x[1] || x[2]).pop() || all.pop();
      if (pick) {
        amount = num(pick[3]);
        if (pick[1]) dir = pick[1] === '-' ? 'out' : 'in';
        if (own) s = s.slice(0, pick.index) + ' ' + s.slice(pick.index + pick[0].length);
      } else if (inst && (m = /\s(\d[\d,]{0,15}\.\d{2})(?![\d.])/.exec(tail))) amount = num(m[1]); // wrapped onto the ID line
      else return null;
    }

    // No verb is fine when the instrument line gives the direction: the text before the amount is then the payee.
    var v = VERB.exec(s);
    if ((!v && !inst) || !amount) return null;
    var verb = v ? VERBS[v.slice(1).findIndex(Boolean)] : [null, inst];
    if (verb[1] === 'self') return null;
    var name = s.slice(v ? v.index + v[0].length : 0).replace(/\s+/g, ' ').trim().replace(/\s*\b(?:INR|Rs)\.?$/i, '')
      .replace(/^[\s:-]+/, '').replace(/[^\p{L}\p{M}\p{N})*.]+$/u, '').trim();
    if (!masked(name)) name = name.replace(/\s*\d{6,}/g, '').trim(); // consumer numbers: "BESCOM 12345678901"
    name = verb[3] || name || (v ? v[0] : '');
    var kind = verb[2] || null, brand = brandOf(name), invest = INVEST.test(name);
    if (brand) { name = brand[1]; kind = brand[2]; }
    else if (!kind) kind = hint(name);
    var txn = { date: new Date(+d[0], d[1], +d[2], hour || 0, min), hour, amount, dir: dir || inst || verb[1], name, kind, ref };
    if (brand) txn.brand = true;
    // A brand word that doesn't start the name ("CREDPAYSWIGGY", "Sharma Chai Point") still says business, just not which one.
    // ponytail: a person whose name holds a brand word ("Ravi Ola") reads as an unknown business too.
    else if (named(name)) txn.merchant = true;
    if (invest) txn.invest = true;
    return txn;
  }

  // ---------- bank statements ----------
  // Every bank prints <amount> <balance> and, for UPI rows, a narration like UPI/DR/<rrn>/<name>/... (formats.md §5).
  var DATEISH = new RegExp('\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b\\d{4}[/-]\\d{1,2}[/-]\\d{1,2}\\b|\\b\\d{1,2}[\\s-]*' + MON +
    '(?:[\\s,-]*\\d{4}\\b|-\\d{2}\\b)?|\\b\\d{1,2}:\\d{2}(?::\\d{2})?\\b', 'gi');
  // Bank amounts carry paise, to one place in PNB's PDF ("120.5"); Dr/Cr may follow, even glued (BOB "9,651.00Cr").
  var MONEY2 = /\b(\d[\d,]{0,15}\.\d{1,2})(?![\d.])(?:\s*\(?(Dr|Cr)\b\)?\.?)?/gi; // bounded (QA L1)
  var NARR = /\bUPI(AR|AB|OUT|IN)?([/-])(.*)/i; // Union UPIAR/UPIAB, Federal UPIOUT/UPIIN, HDFC UPI-
  // A narration line minus the other columns: dates, times, amounts, Ref-column numbers, SBI's wrapped years.
  var clean = (l) => l.replace(DATEISH, ' ').replace(MONEY2, ' ').replace(/\b\d{13,}\b|\bUPI-\d{12}(?![\d/-])/g, ' ').replace(/^\s*(?:\d{4}\s+)+/, '').trim();

  // One date-led block of a bank PDF -> { t: Txn|null (UPI rows only), amount, balance, dir, date, voided: ref|null }, or null.
  function bankRow(lines) {
    var text = lines.join(' '), d = null, m, dl = 0;
    for (var i = 0; i < DATES.length && !d; i++) if ((m = DATES[i][0].exec(text))) d = DATES[i][1](m), dl = m[0].length, text = text.slice(dl);
    if (!d || APP_LED.test(text)) return null; // PhonePe and Google Pay rows put a verb right after the date
    if (!d[0]) d[0] = (/^\s*(\d{4})\b/.exec(lines[1] || '') || [])[1]; // SBI: "12 Aug" here, "2026" starts the next line
    if (!d[0]) return null;
    // a time right after the date (Canara, IDFC) or right after the rrn (Bank of Baroda: UPI/<rrn>/<hh:mm:ss>/...)
    // a time right after the date (Canara, IDFC), right after the rrn (Bank of Baroda: UPI/<rrn>/<hh:mm:ss>/...),
    // or a dd/mm/yyyy hh:mm:ss cell (Bank of Baroda's second layout)
    var tm = /^\s*(\d{1,2}):(\d{2})/.exec(text) || /\d{12}\/(\d{1,2}):(\d{2})/.exec(text) || /\d\/\d{4}\s+(\d{1,2}):(\d{2}):\d{2}/.exec(lines.find((l) => /\bUPI[A-Z]*\//.test(l)) || '');
    // The amount is the first non-zero amount (ICICI prints 0.00 in the unused column); the balance is the last amount
    // on the same line, which may itself be 0.00.
    var amt = null, bal = null;
    [lines[0].slice(dl)].concat(lines.slice(1)).some((l) => {
      var k = [...l.replace(DATEISH, ' ').matchAll(MONEY2)], j = k.findIndex((x) => num(x[1]) > 0);
      if (j >= 0) { amt = k[j]; bal = j < k.length - 1 ? k[k.length - 1] : null; }
      return amt;
    });
    // ponytail: SBI (TO/BY TRANSFER-) wraps the narration mid-word at a fixed width, so a line that ends inside a /field
    // joins the next without a space; other banks wrap at spaces.
    // Joining wrapped narration lines: no space where a fixed-width wrap cut a field: inside SBI's /fields, digit to digit
    // (an rrn), or inside a VPA (HDFC). Elsewhere the bank wrapped at a space.
    // ponytail: a name cut mid-word at a letter (HDFC "BALA" / "JI") still gets a space.
    var toby = /\b(TO|BY)\s*TRANSFER\b/i.exec(text), glue = (n, p) => (toby && /\/[^/]*[^/\s-]$/.test(n)) ||
      (/\d$/.test(n) && /^\d/.test(p)) || /^@/.test(p) || (/@[^\s/-]*$/.test(n) && !NARR_LED.test(p)) ? '' : ' ';
    var narr = lines.map(clean).reduce((n, p) => n + glue(n, p) + p);
    var u = NARR.exec(narr);
    if (!amt || (!u && !bal)) return null;
    var row = { amount: num(amt[1]), balance: bal ? num(bal[1]) : null, date: new Date(+d[0], d[1], +d[2]), t: null, voided: null };
    var f = u ? u[3].split(u[2]).map((x) => x.trim()) : [];
    var r = f.findIndex((x) => /^\d{12}(?![\d.])/.test(x)), c = f.findIndex((x) => /^(DR|CR|P2[AMV])$/i.test(x)), ref = r >= 0 ? f[r].slice(0, 12) : null;
    var word = /\b(DEBIT|CREDIT)\s+[\d,]+\.\d/i.exec(text), code = [toby && toby[1], u && u[1], f[c], word && word[1]].join(' '), mk = amt[2];
    row.dir = mk ? (/d/i.test(mk) ? 'out' : 'in') : /\b(TO|OUT|DR|DEBIT)\b/i.test(code) ? 'out' : /\b(BY|IN|CR|CREDIT)\b/i.test(code) ? 'in' : null;
    if (!u) return row; // NEFT, ATM, card: kept only for the balance chain
    // Failed/reversed: a status word on the row line ("REV-UPI/..."), or REV as a whole narration field (SBI UPI/REV/<rrn>).
    // Lines below the row can be a legend ("REV - Reversal") or footer, so they don't count (M3).
    if (FAILED.test(lines[0]) || /\bREV\b/i.test(lines[0]) || f.some((x) => /^REV$/i.test(x))) { row.voided = ref; return row; }
    // Name by layout: after a DR/CR/P2A/P2M code next to the rrn (SBI, PNB, Canara, Axis, Union); none when the rrn leads
    // (Bank of Baroda, older ICICI); else the first field (HDFC, Kotak, ICICI 2025 H2+). Never a VPA or an account fragment.
    var name = c >= 0 ? f[Math.max(r, c) + 1] : r === 0 ? '' : f[0], raw = name || '';
    if (!name || /@|\d/.test(name) || /^[a-z0-9._-]+$/.test(name) || /^(NA|UPI)$/i.test(name)) name = '';
    // The brand comes from the name, else from the start of the VPA (banks cut names short; "rahul.ola@" isn't Ola).
    // "…@aubank.in", "…@gmail.com", "…@sbi.co.in" is statement-header text (a bank or customer email), not the payee's VPA (Q15).
    // An email needs a TLD and a word end: "swiggy@ybl.INR", "@ybl.Collect", "@okhdfcbank.Ref" and "<acct>@<ifsc>.ifsc.npci" are
    // VPAs with text glued on (Q16). A consumer mail domain is never a handle, even glued ("@GMAIL.COMBASSI"). Judged on the
    // unbroken text around the "@", since the joined field also glues on amounts.
    var fv = f.find((x) => x.includes('@')) || '', email = /@[a-z0-9-]+\.(?:com|co|in|net|org|bank)\b|@(?:gmail|yahoo|hotmail|outlook|rediffmail)\./i.test((/\S*@\S*/.exec(fv) || [''])[0]);
    var vpa = email ? '' : fv.replace(/\s+/g, ''), local = vpa.split('@')[0], kind = null;
    // A sensitive word in the VPA hides the payee and blocks a brand too ("OLA FINANCIAL" + "olafinancialse@", "JIO" + "jiofinance@").
    // Digits go before the word lists, so "rahul11@" isn't a fantasy app; DIGIT_SENS reads the raw text. A name blanked for its
    // digits ("DREAM11", "APOLLO PHARMACY 24X7") is still checked, and can still be a brand ("ZEE5", "D2H").
    var digitless = (x) => x.replace(BRAND_SAFE, ' ').replace(/\d+/g, ' ');
    var hotVpa = !!local && (DIGIT_SENS.test(local) || SENSITIVE.test(digitless(local)));
    var hotRaw = !name && !!raw && (DIGIT_SENS.test(raw) || sens({ name: digitless(raw) }));
    var brand = hotVpa || hotRaw || (name && hot(name)) ? null : brandOf(name || raw) || (vpa && BRANDS.find((b) => starts(b, local))) || null;
    var invest = INVEST.test(raw + ' ' + local);
    if (brand) { name = brand[1]; kind = brand[2]; }
    else kind = hint(name) || (local && (VPA_HINTS.find((h) => h[0].test(local.toLowerCase())) || [])[1]) || null;
    row.t = { date: new Date(+d[0], d[1], +d[2], tm ? +tm[1] : 0, tm ? +tm[2] : 0), hour: tm ? +tm[1] : null, amount: row.amount, dir: null, name, kind, ref };
    if (f[c] === 'P2M' || MERCHANT_VPA.test(vpa) || VPA_BIZ.test(local.toLowerCase())) row.t.merchant = true; // a business even when its name looks like a person's
    if (brand) row.t.brand = true;
    if (!brand && name && named(name)) row.t.merchant = true;
    if (hotVpa || hotRaw) row.t.sensitive = true; // banks cut names short ("APOLLO P"); the VPA keeps the word
    if (invest) row.t.invest = true;
    row.cut = brand ? 0 : (name || '').length;
    return row;
  }

  var NARR_LED = /^\s*UPI[A-Z]*[/-]/;
  // Opening/closing balance lines are never rows; the opening one seeds the balance chain (the first row's direction).
  var BAL_LINE = /\b(?:opening|closing)\s*balance\b|\bb\/f\b|brought\s*forward|carried\s*forward/i;
  // Page footers that land inside a row (PhonePe PDFs): never part of it.
  var FOOTER = /^\s*page\s*\d+\s*(?:of\s*\d+)?\s*$|\b(?:system|computer)\s*generated\s*statement/i;
  // H2: the account holder, from a header line before the first row: "Account Name : Mr. X" (SBI) or "MR X" (HDFC).
  var HOLDER = [
    /^\s*(?:account\s*(?:holder\s*)?name|customer\s*name)\s*[:-]*\s*(.+)$/i, // SBI, Kotak, PNB, BOB; Canara has no colon
    /^\s*name\s*:-?\s*(.+)$/i, // "Name :", Axis "Name :-", Union
    /^\s*account\s*(?:number|no)\.?\s*\S+\s*\(\s*INR\s*\)\s*-\s*(.+)$/i, // ICICI "Account Number … (INR) - NAME"
    /^\s*((?:MR|MRS|MS|MISS|DR)\.?\s+[A-Z][A-Z .]+)$/, // HDFC "MR NAME"
  ];
  // The name ends where the next header label, a colon, a slash or a digit starts ("Name : X Customer/CIF : 123").
  var holderName = (s) => s.split(/\s+(?=(?:customer|account|branch|cust|cif|ifsc|address|period|statement|date|mobile|email|phone)\b)|[:/|]|\d/i)[0];
  var tokens = (n) => n.toUpperCase().replace(/^(MR|MRS|MS|MISS|DR|SHRI|SMT)\.?\s+/, '').split(/[^A-Z]+/).filter(Boolean);
  // A payee is the holder when it is the whole name, or 2+ of its words are the holder's; its last word may be cut short
  // (SBI keeps about 8 characters).
  // ponytail: a namesake sharing the holder's first name and surname initial is dropped too; joint holders aren't read.
  var isHolder = (name, h) => {
    var p = tokens(name), hit = p.filter((w, i) => h.some((x) => x === w || (i === p.length - 1 && x.startsWith(w)))).length;
    return p.length > 0 && (hit >= 2 || (hit === p.length && p.length === h.length));
  };
  // A sentence (5+ lowercase words) is a page footer or closing note, never part of a row; skipped so a row that
  // continues on the next page still gets its narration.
  // ponytail: a narration note with 5 lowercase words in a row would be skipped too; none seen in 56 bank files.
  var PROSE = /\b[a-z]{2,}(?:\s+[a-z]{2,}){4}\b/;
  // A line starts a row when it leads with a date, unless it is a period ("01 Apr 2026 to 30 Apr 2026", P5).
  var dateLen = (l) => { for (var i = 0; i < DATES.length; i++) { var m = DATES[i][0].exec(l); if (m) return m[0].length; } return 0; };
  var anchor = (l) => { var n = dateLen(l), sep = /^\s*(?:to|-|–)\s*/i.exec(l.slice(n)); return n > 0 && !(sep && dateLen(l.slice(n + sep[0].length))); };

  function parseLines(lines) {
    var out = [], own = new Set(), voided = new Set(), rows = [], head = null, block = null, carried = [];
    // Layout vote: a UPI line between a continuation and a row line says "narration above"; one right after a row line
    // and followed by a continuation says "below" (PNB, SBI). Ties stay below.
    var isRow = lines.map((l) => !BAL_LINE.test(l) && anchor(l.trim())), vote = 0, openBal = null;
    lines.forEach((l, i) => { if (i && NARR_LED.test(l)) vote += (!isRow[i - 1] && !!isRow[i + 1]) - (isRow[i - 1] && i + 1 < lines.length && !isRow[i + 1]); });
    var above = vote > 0;
    var flush = () => {
      if (!block) return;
      var b = bankRow(block), t = !b && parseBlock(block.join(' '));
      if (t) out.push(t);
      else if (b) { rows.push(b); if (b.voided) voided.add(b.voided); }
      block = null;
    };
    var holder = null;
    lines.forEach((line) => {
      for (var o of line.matchAll(OWN)) own.add(o[1].slice(-4));
      if (!block && !head && !holder) HOLDER.some((re) => { var m = re.exec(line); return m && tokens(holderName(m[1])).length && (holder = tokens(holderName(m[1]))); });
      if (line.indexOf('\t') < 0 && BAL_LINE.test(line)) {
        var ob = /opening|b\/f|brought/i.test(line) && [...line.matchAll(MONEY2)].pop();
        if (ob && openBal === null) openBal = num(ob[1]);
        return;
      }
      if (line.indexOf('\t') >= 0) { // CSV/XLSX row, cells joined by \t: map columns by header name
        var cells = line.split('\t').map((c) => c.replace(/^"|"$/g, '').trim());
        if (cells.some((c) => /^date$/i.test(c)) && cells.some((c) => /^amount$/i.test(c))) return void (head = cells.map((c) => c.toLowerCase()));
        if (!head) return;
        // older PhonePe CSV writes time as "\t08:56", whose tab splits the row: drop the empty cell it leaves
        if (cells.length > head.length) cells = cells.filter(Boolean);
        var get = (h) => cells[head.indexOf(h)] || '', date = get('date'), time = get('time');
        // ponytail: Excel serial date/time only if a user re-saved the XLSX (formats.md guess); rewrite as "YYYY-MM-DD HH:MM"
        if (/^\d{5}(\.\d+)?$/.test(date)) {
          var x = new Date(1899, 11, 30, 0, Math.floor((+date + (+time < 1 ? +time : 0)) * 1440 + 1e-6)), p = (n) => ('0' + n).slice(-2);
          date = x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate()) + ' ' + p(x.getHours()) + ':' + p(x.getMinutes());
          time = '';
        }
        var details = get('transaction details'), type = get('transaction type'), amt = get('amount'), ref = get('utr') || get('upi ref no.');
        var inst = /(\d{4})$/.exec(get('credit/debit instrument')); // older PhonePe CSV: a bare "XXXXXX7512"
        if (inst) own.add(inst[1]);
        // P2: Paytm self-transfers read "Transferred to <you>, <Bank> - <last4>" and are its only unsigned amounts
        if (!type && /^transferred\s*to/i.test(details) && !/^[+-]/.test(amt)) return;
        var t = parseBlock([date, time, details, ref && 'UTR ' + ref].join(' '), [type, amt, get('status')].join(' '));
        if (t) out.push(t);
      } else if (anchor(line.trim())) {
        // Where narrations sit above their row line (ICICI 2026, Bank of Baroda), the UPI line just before a row line
        // belongs to that row; so does a narration line holding a dd/mm/yyyy hh:mm cell, in any layout.
        // ponytail: one line only; a two-line top half keeps its first line in the previous row.
        var last = block && block[block.length - 1], carry = carried;
        if (last && ((above && NARR_LED.test(last)) || (/\bUPI[A-Z]*\//.test(last) && /\d\/\d{4}\s+\d{1,2}:\d{2}/.test(last)))) {
          carry = carry.concat(block.pop());
          if (!block.length) block = null; // the date-time line had opened a block of its own
        }
        flush(); block = [line.trim()].concat(carry); carried = [];
      }
      else if (block && !PROSE.test(line) && !FOOTER.test(line)) block.push(line);
      else if (above && NARR_LED.test(line)) carried.push(line); // top half of the first row
    });
    flush();
    // A one-word name exactly at the statement's name-column width (3+ distinct names hit it) was cut mid-name: a business
    // (known: false), never a person's first name on cards 1 and 4.
    // ponytail: a person whose first name alone fills the column ("SRINIVAS") reads as a business too.
    // ponytail: stems of sensitive words and brands that aren't also common names or words ("Narayana", "Manipal" and
    // "Metropolis" are left out); a cut-off shorter than 5 letters never counts.
    var SENS_STEMS = ['hospital', 'clinic', 'diagnostic', 'pharmacy', 'medical', 'healthcare', 'insurance', 'finance', 'finserv', 'speciality',
      'thyrocare', 'practo', 'redcliffe', 'medanta', 'fortis', 'netmeds', 'truemeds', 'medibuddy', 'pharmeasy', 'kreditbee',
      'moneyview', 'lendingkart', 'kissht', 'policybazaar', 'rummy', 'casino', 'liquor', 'tavern', 'madhushala'];
    var W = Math.max(0, ...rows.map((r) => r.cut || 0));
    if (W >= 6 && new Set(rows.filter((r) => r.cut === W).map((r) => r.t.name)).size >= 3)
      rows.forEach((r) => {
        if (r.cut !== W) return;
        r.t.cut = true; // a cut name might be anything: it counts, and can be topSpend (a kind label unless known), never biggest
        if (!/\s/.test(r.t.name)) r.t.merchant = true;
        // a sensitive word or brand cut mid-word ("THYROCAR", "SAI PHAR") is still sensitive
        var last = r.t.name.split(/\s+/).pop().toLowerCase();
        if (last.length >= 5 && SENS_STEMS.some((w) => w.startsWith(last))) r.t.sensitive = true; // 5+ letters: "METR", "MEDI" are too common
      });
    // Bank rows with no Dr/Cr marker or code take direction from the balance chain: previous balance ± amount = balance.
    // ponytail: the oldest row has no previous balance, so without a marker it is assumed out.
    // Newest-first (PNB, IOB) when most date steps go backwards; a stray row at either end can't flip it.
    var steps = rows.reduce((n, r, i) => n + (i ? Math.sign(rows[i - 1].date - r.date) : 0), 0);
    var newest = steps > 0, near = (x, y) => Math.abs(x - y) < 0.005;
    rows.forEach((r, i) => {
      var p = rows[newest ? i + 1 : i - 1], pb = p ? p.balance : openBal;
      if (!r.dir && pb !== null && r.balance !== null) r.dir = near(pb - r.amount, r.balance) ? 'out' : near(pb + r.amount, r.balance) ? 'in' : null;
      if (r.t) r.t.dir = r.dir || 'out';
    });
    // A bank credit that reuses a debit's rrn and amount is the automatic reversal of a failed payment: both go.
    // ponytail: assumes merchant refunds always get a fresh rrn.
    var dirs = {}, key = (t) => t.ref + '|' + t.amount;
    rows.forEach((r) => { if (r.t && r.t.ref) dirs[key(r.t)] = (dirs[key(r.t)] || '') + r.t.dir; });
    rows.forEach((r) => { if (r.t) /out.*in|in.*out/.test(dirs[key(r.t)]) ? voided.add(r.t.ref) : out.push(r.t); });
    // P4: a masked payee whose last-4 is one of the user's own accounts is a self-transfer.
    // ponytail: only own accounts shown somewhere in this input are known; a transfer to any other own account counts as spending.
    // H2: payments to the holder's own name are self-transfers too.
    // A one-word payee equal to the holder's surname may be the holder or a relative: it still counts, but is never named.
    // ponytail: a friend whose name prints as just that surname loses their name too.
    var surname = holder && holder[holder.length - 1];
    return out.filter((t) => !(masked(t.name) && own.has(t.name.slice(-4))) && !voided.has(t.ref) && !(holder && isHolder(t.name, holder)))
      .map((t) => (surname && tokens(t.name).join(' ') === surname ? Object.assign(t, { name: '' }) : t));
  }

  // ---------- stats ----------
  // ponytail: keyword list; a shop named like a person ("RAMESH") counts as a person, which is the chaiwala effect anyway.
  var BIZ = /\b(pvt|private|ltd|limited|llp|inc|corp|corporation|co|company|enterprises?|traders?|trading|stores?|shop|mart|services?|solutions?|technologies|tech|retail|restaurant|hotel|medicals?|pharmacy|pharma|chemists?|clinic|hospitals?|properties|agency|agencies|industries|centre|center|station|petroleum|fuels?|motors|bank|india|online|payments?|kirana|general|electricals?|electronics|textiles?|jewell?ers|salon|studio|labs?|ventures|associates|society|school|college|academy|gold|sports|power|gas|supermarts?|supermarket|wholesale|metro|coffee|stall|smart|premium|cabs|travels|tours|transport|logistics|distributors|provisions|emporium|bazaar|opticals|garments|fashions?|footwear|telecom|communications|cable|broadband|systems|infotech|media|digital|exports|works|lodge|residency|canteen|mess|juice|steels?|packaging|plastics|paints|cement|plywood|timber|sanitary|hardware|garage|sales|plus|shoppers|mall|bazar)\b/i;
  // Spotlight exclusion (docs/wraps.md §6.4): health, insurance, loans, gambling, dating and alcohol never reach a card.
  // ponytail: a starting list; tune it on real statements. Word edges keep "Hospitality", "Premium", "Better", "Republic" safe.
  // ponytail: brand and word lists (Q4). A business named like one of these ("Health Club Gym") is hidden too, never shown.
  var SENS_TERMS = [
    // health: hospitals, clinics, diagnostics, pharmacies, health platforms and chains
    '\\bhospitals?\\b', 'hosp(?!itality)', 'clinic', 'medic', 'pharm', 'chemist', 'diagnos', 'pathlab', '\\bpath(?:o|\\s*lab|\\b)', '\\blabs?\\b',
    'nursing', 'dental', 'psych', 'therap', '\\bhealth(?:care)?\\b', '(?:health|medi|eye|skin|ortho|heart|cancer|neuro|mother|baby|child)\\s*care\\b',
    '\\bcare\\s*(?:health|hospitals?|clinic|insurance)', '\\bapollo(?:\\s*(?:h|ph|cl|di|24|[pcd]\\b)|$)', 'fortis', '\\bmanipal\\b', '\\bmax\\s*(?:health|hosp|super)', 'medanta',
    'narayana\\s*(?:heal|hrud|hosp|multi)', '\\baster\\s*(?:dm|cmi|rv|medcity|hosp|clinic|pharm)', 'cloud\\s*nine', '\\bkims\\b', 'rainbow\\s*child',
    'motherhood\\s*hosp', 'sankara\\s*nethra', 'aravind\\s*eye', '\\baiims\\b', 'practo', '(?:tata\\s*1?\\s*mg|\\b1\\s*mg)\\b', 'netmeds', 'truemeds', 'medibuddy', 'medplus', '\\bmfine\\b',
    'thyrocare', 'metropolis', 'redcliffe', 'healthians', '\\bagilus\\b', 'health\\s*(?:kart|ify)', 'wellness\\s*forever', 'dava\\s*india', 'frank\\s*ross',
    'generic\\s*aadhaar', 'kidney',
    // insurance
    'insurance', '\\blic\\b', 'star\\s*health', '\\backo\\b', 'go\\s*digit|digit\\s*(?:general|insurance)', 'policy\\s*bazaar', 'hdfc\\s*ergo', 'icici\\s*lombard',
    'niva\\s*bupa|max\\s*bupa', 'bajaj\\s*allianz', 'tata\\s*aig', 'joinditto|ditto\\s*insurance',
    // loans, EMIs, buy-now-pay-later
    '\\bloans?\\b', '\\bemi\\b', 'financ', 'finserv', 'bajaj\\s*fin', '\\bbajaj\\s*fi?\\b', 'credit', 'kreditbee', 'money\\s*view', 'mpokket', 'lendingkart',
    'navi\\s*(?:finserv|technolog|loan|fin\\b)', 'sliceit|\\bslice\\s*(?:card|pay)', 'lazy\\s*pay', '\\bsimpl\\b', '\\bfibe\\b|earlysalary', 'kissht', '\\bcashe\\b',
    'home\\s*credit', 'cred\\s*cash', 'paysense', '\\bdhani\\b', 'zestmoney', 'fincorp', 'muthoot', 'manappuram', '\\biifl\\b', 'tata\\s*capital', 'birla\\s*capital',
    'pay\\s*later', 'paytm\\s*postpaid', 'ola\\s*(?:money\\s*)?postpaid', '\\bone\\s*card\\b|fpl\\s*tech', '\\buni\\s*cards?\\b', 'paisa\\s*bazaar',
    // fantasy sports, betting, gambling
    'dream11', 'my11circ', '\\bmpl\\b', 'winzo', '\\ba23(?:games|rummy)?\\b', 'rummy', 'poker', 'casino', '\\bbet(?:ting|way|365)?\\b', 'zupee', '\\bprobo\\b', 'parimatch', 'stake\\.com', 'fairplay', '1xbet',
    // dating
    'tinder', '\\bbumble\\b', '\\bhinge\\b', '\\baisle\\b', 'truly\\s*madly', '\\bhappn\\b', 'quack\\s*quack',
    // adult content (master's call, R5)
    '\\bullu\\b',
    // alcohol ("Coffee Bar", "Juice Bar" are food)
    '\\bwines?\\b', 'liquor', '\\bbeer', 'pub\\b', '(?<!(?:coffee|juice|salad|snack|chocolate|tea|shake|sandwich|dessert|candy|milk)\\s)\\bbar\\b', 'spirits', '\\btheka\\b', 'tavern', 'madhushala', 'hipbar', 'living\\s*liquidz', '\\btonique\\b',
    // R6 (formats.md §12): lenders, loan apps, BNPL, chit funds, microfinance
    'stash\\s*fin|akara\\s*capital',
    '\\bfreo\\b|money\\s*tap',
    'si\\s*creva|\\bring\\s*(?:by\\s*kissht|app|credit|pay)\\b',
    'true\\s*balance|balance\\s*hero',
    'branch\\s*(?:international|personal\\s*loan|loan\\s*app)',
    'loan\\s*tap',
    '\\bpost\\s*pe\\b',
    '\\baxio\\b|cap(?:ital)?\\s*float',
    'snap\\s*mint',
    '\\bshop\\s*se\\b',
    '\\bolyv\\b|smart\\s*coin',
    'rupee\\s*redee',
    'krazy\\s*bee',
    'pocketly',
    'flexi\\s*loans?',
    '\\bin\\s*cred\\b',
    '\\bprefr\\b',
    'piramal\\s*capital',
    'rupeek',
    'chit\\s*funds?|\\bchits?\\s*(?:pvt|private|ltd|limited|india)\\b',
    'micro\\s*financ|spandana\\s*sphoorty|\\bmfi\\b',
    'mobikwik\\s*zip|\\bzip\\s*pay\\s*later',
    'fintech',
    // credit card bills, every one (policy d, 2026-12-09): issuers, and CRED (card bills; its RentPay stays rent)
    'scapia',
    'american\\s*express|\\bamex\\b',
    'sbi\\s*cards?\\b',
    '\\bcred\\b(?![\\s._-]*r(?:e|\\b))|dreamplug',
    // R6: real-money gaming, offshore betting, lotteries, satta (digit forms reach DIGIT_SENS by themselves)
    'howzat',
    'sports\\s*baazi|balle\\s*baazi',
    'adda\\s*52|pocket\\s*52',
    'get\\s*mega\\b',
    'junglee\\s*games?',
    'dafa\\s*bet|mostbet|melbet|22\\s*bet|fun\\s*88|10\\s*cric|jeet\\s*win\\b|raja\\s*bets?\\b|lotus\\s*365|laser\\s*247|betbhai|betfair',
    'mahadev\\s*(?:book|online\\s*book|app)\\b|reddy\\s*anna\\s*(?:book|club|exch|presto)',
    'lotter(?:y|ies)', // "Lotto" is a shoe brand
    'satta\\s*matka|matka\\s*(?:result|king|bazar)',
    // R6: diagnostics and imaging
    'neuberg',
    'pathkind',
    '\\bmedall\\b',
    '\\bscans\\b|\\bmri\\b|x-?\\s*ray|ultrasound|sonograph|imaging\\s*(?:centre|center)|mahajan\\s*imaging',
    'accuris',
    'krsnaa',
    'sugar\\s*\\.?\\s*fit',
    'pathcare',
    // R6: hospital chains by brand alone (names that are also given names only with a hospital word)
    'yashoda\\s*(?:hosp|health|super|medic|care)',
    'sir\\s*ganga\\s*ram',
    'kokilaben\\s*(?:dhirubhai|ambani|hosp)',
    'jaslok',
    'lilavati\\s*(?:hosp|kirtilal|medical)',
    'breach\\s*candy',
    'ruby\\s*hall',
    'wockhardt',
    'sakra\\s*world',
    'gleneagles',
    'kauvery\\s*(?:hosp|medical|health)',
    '\\bmiot\\b',
    'moolchand\\s*(?:hosp|medcity|kharaiti|health)',
    '\\bblk[\\s-]*max\\b|blk\\s*super',
    'nanavati\\s*(?:max|super|hosp)',
    'asian\\s*heart',
    'shalby',
    '\\bhcg\\b',
    'tata\\s*memorial',
    // R6: specialties, clinics, platforms
    'oncolog|cardiac|cardiolog|cardio\\s*(?:care|clinic|centre|center|hosp|vascular|thoracic)|gyn(?:a?e)?c|obstet|p(?:a)?ediatric|nephro|dialysis|urolog|androlog|sexolog|dermato|net(?:h)?ralaya|nethra\\s*(?:hosp|eye|care|clinic)|physio|homo?eopath|(?<!patanjali\\s*)ayurved|\\bivf\\b|fertility|maternity|\\bdentist',
    'milann|ferty\\s*9',
    'kaya\\s*(?:skin|clinic|ltd|limited)|oliva\\s*(?:skin|clinic|ltd)',
    '\\bvlcc\\b',
    'pristyn',
    'lybrate|docs\\s*app|eka\\s*care|hexa\\s*health',
    // a payee name that is "Dr" plus a 2-3-word name (policy a): only ever tested on the extracted name, never a narration's DR marker
    '^\\s*dr\\.?\\s+[a-z]+\\.?(?:\\s+[a-z]+\\.?){1,2}\\s*$',
    // R6: mental, sexual and fertility health
    '\\bamaha\\b|inner\\s*hour',
    'mind\\s*peers|\\bwysa\\b|your\\s*dost|lissun|better\\s*lyf|manastha|talk\\s*to\\s*angel|hope\\s*qure',
    'counsel+(?:ing|or)|rehab|de-?\\s*addiction|nasha\\s*mukti',
    '\\ballo\\s*(?:health|care|clinic)\\b|allohealth',
    'bold\\s*care|man\\s*matters|be\\s*bodywise|mosaic\\s*wellness',
    'mars\\s*by\\s*ghc|\\bghc\\s*innovation',
    'gynoveda',
    '\\bmisters\\b',
    '\\btraya\\b',
    // R6: pharmacies
    'medkart',
    '\\bdawai\\b|dawakhana|\\bdawaa?\\s*(?:dost|ghar|khana|dukan)\\b|\\bdava(?:a|i)?\\b', // "Dawa" alone is a Sherpa, Bhutia, Tibetan, Ladakhi name
    'aushadh',
    'noble\\s*plus',
    'sasta\\s*sundar',
    '\\bdrugs?\\b|druggist',
    // R6: insurers and brokers
    '\\b(?:hdfc|sbi|max|kotak|axis\\s*max|pnb\\s*met|aegon|bandhan|ageas\\s*federal|edelweiss|bharti\\s*axa|aviva|exide|future\\s*generali|shriram|star\\s*union|indiafirst|pramerica|sahara|canara\\s*hsbc|aditya\\s*birla\\s*sun)\\s*life\\b|tata\\s*aia|icici\\s*pru|prudential|\\bmetlife\\b',
    'bharti\\s*axa|reliance\\s*general|sbi\\s*general|generali|royal\\s*sundaram|chola(?:mandalam)?\\s*ms|\\bzuno\\b|kotak\\s*general|sompo|iffco\\s*tokio|liberty\\s*general|magma\\s*hdi',
    'coverfox|turtlemint|onsurity',
    // R6: dating, and matrimony like dating (policy c)
    'okcupid|grindr|\\bbadoo\\b|dil\\s*mil\\b|\\bfrnd\\b',
    'shaadi\\s*\\.?\\s*com|matrimony|jeevan\\s*sathi',
    // R6: adult
    '\\baltt\\b|alt\\s*balaji|onlyfans',
    // R6: state liquor retailers, breweries
    'tasmac|\\bbevco\\b|\\bksbcl?\\b|\\bapsbcl\\b|\\bt[gs]bcl\\b|beverages?\\s*corp',
    'brew\\s*(?:ery|eries|pub)|brewing\\s*(?:co\\b|company)|\\btoit\\b|bira\\s*91',
    '\\bdaru\\s*(?:shop|store|wala|bhatti|dukan|house)\\b', // "daru" alone is a Parsi surname and a place ("Daru Forest Range")
    // generic (Q5): "Superspeciality"/"Multispeciality" hospitals, fantasy apps named <word>11
    'speciali', '[a-z]11\\b', '(?:multi|super)[\\s-]*specia(?!ls?\\b)', // but "Super Special Biryani", "Specials Mart" are shops
  ];
  var SENSITIVE = new RegExp(SENS_TERMS.join('|'), 'i');
  // Bank names and VPAs lose their digits before the word check ("rahul11@" isn't a fantasy app), so the terms spelled with
  // digits (Dream11, Tata 1mg, My11Circle, bet365...) are also checked on the raw text (Q14).
  var DIGIT_SENS = new RegExp(SENS_TERMS.filter((x) => /\d/.test(x) && x !== '[a-z]11\\b').join('|'), 'i');
  // Food words beat the weak sensitive words (health, lab, wine, bar): "Health Juice Corner" and "Lab Coffee Roasters" are food,
  // "City Health Clinic" stays hidden because "clinic" remains. A VPA flag (bank rows) also counts.
  // ponytail: word lists; a "Wine & Dine Bar" with no other cue reads as food.
  var WEAK = /\b(?:health|labs?|wines?|bar)\b/gi, FOOD_WORD = /\b(?:juice|coffee|caf[eé]|restaurant|dine|dosa|bar-?b-?q|sutta|chai|kitchen|bakery)\b/i;
  var sens = (t) => !!t.sensitive || (SENSITIVE.test(t.name) && (!FOOD_WORD.test(t.name) || SENSITIVE.test(t.name.replace(WEAK, ' '))));
  // ponytail: people's names don't come camelCased ("SonyLIV") or with a trade suffix ("Bikanerwala"); anything else
  // without a business word, kind or merchant VPA still reads as a person.
  var BIZ_SHAPE = /[a-z][A-Z]|\w(?:wala|vala|walla)\b/;
  // Gateways, P2A "Bank Acco(unt)" and app placeholders print in place of the merchant (R5 §11.5, Q8): counted, never named.
  // ponytail: a real merchant printed only as its gateway loses its name; the kind label still shows.
  var NONAME = /razorpay|\bpayu\b|cashfree|billdesk|cc\s*avenue|infibeam|juspay|easebuzz|instamojo|pine\s*labs|bharat\s*pe|^bank\s*acco|airtel\s*payments?\s*bank|^phone\s*pe(?:\s*(?:merchant|pvt|private|ltd|limited))*$|^paytm(?:\s*(?:app|pos|payments?|bank|pvt|ltd))*$|one\s*97/i;
  var noname = (t) => !t.brand && NONAME.test(t.name);
  var isPerson = (t) => !t.kind && !t.merchant && !t.brand && !masked(t.name) && !noname(t) && !BIZ.test(t.name) && !BIZ_SHAPE.test(t.name) &&
    !sens(t) && !/\d/.test(t.name);
  var unnamed = (t) => masked(t.name) || noname(t) || sens(t) || t.kind === 'rent'; // counts as spending, never named on a card
  var firstName = (n) => n.replace(/^(mr|mrs|ms|miss|dr|shri|smt)\.?\s+/i, '').split(/\s+/)[0];
  var shown = (t) => (isPerson(t) ? firstName(t.name) : t.name);
  var isImpulse = (t) => t.kind === 'food' || t.kind === 'quick';
  var isLate = (t) => isImpulse(t) && t.hour !== null && (t.hour >= 22 || t.hour <= 3);
  var r2 = (n) => Math.round(n * 100) / 100;
  var dayNo = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; // DST-proof day number
  var dayOf = (n) => { var d = new Date(n * 864e5); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  var days = (list) => [...new Set(list.map((t) => dayNo(t.date)))]; // ascending when list is

  // [{name, amt, count, kind}] per payee, biggest amt first; display name is the earliest spelling.
  function byPayee(txns) {
    var m = {};
    txns.forEach((t) => {
      var k = (t.brand ? 'brand:' : '') + t.name.toUpperCase().replace(/\s+/g, ' ').trim(); // a payee merely named "Titan" isn't the brand
      var g = m[k] || (m[k] = { name: t.name, amt: 0, count: 0, kind: t.kind, brand: !!t.brand });
      g.amt = r2(g.amt + t.amount); g.count++;
    });
    return Object.values(m).sort((a, b) => b.amt - a.amt);
  }

  // 16 spending types (GLOSSARY.md): four traits, each one plain cut-off. Tuned on 100 fixture years (E1g): the most
  // common type is 31% of them, mostly tiny synthetic files; 26% among years with 20+ payments.
  // ponytail: clock. Day is a peak hour from 6 AM to 5:59 PM. Bank uploads have no hours, so they all read as day.
  var DAY_FROM = 6, DAY_TO = 17;
  // ponytail: rhythm. Steady means paying someone 14 days in a row at least once. Short statements rarely get there.
  var STEADY_DAYS = 14;
  // ponytail: circle. People means half or more of the payments go to people; it leans on isPerson's keyword guess.
  var PEOPLE_SHARE = 0.5;
  // ponytail: ticket. Chhutta means the typical (median) payment is under ₹150, about a snack or an auto ride.
  var CHHUTTA_BELOW = 150;

  // Rent (E1h, tightened in E1j): the same payee in 3+ months at ₹3,000+, within ±15% of that payee's typical large
  // payment, about once a month (at most one month with two), in at least 3/4 of the months that payee was paid at all.
  // Never a sensitive payee, and never one whose name says EMI, SIP, salary, tuition and the like.
  // ponytail: a fixed monthly payment with a plain name (a maid's pay to "SUNITA") still reads as rent; never spotlighted.
  var RENT_MIN = 3000, RENT_SPREAD = 0.15, RENT_MONTHS = 3, RENT_SHARE = 0.75;
  var NOT_RENT = /\b(?:emi|sip|salary|salaries|wages|tuition|school|college|academy|coaching|classes|mutual\s*fund|premium|insurance|loan)\b/i;
  // ponytail: the food keyword guess holds only for payees whose median payment is under ₹1,500 (a meal, not a PG).
  var FOOD_MEDIAN_MAX = 1500;
  var median = (a) => { a = a.slice().sort((x, y) => x - y); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  // Per payee: mark fixed monthly payments as rent (unless the payee is a named non-rent brand), and drop the food
  // keyword guess where it doesn't fit. Returns copies; the input Txns are untouched.
  function withRent(out) {
    var groups = {}, rent = new Set(), recurring = new Set();
    out.forEach((t) => { var k = t.name.toUpperCase().replace(/\s+/g, ' ').trim(); if (k) (groups[k] = groups[k] || []).push(t); });
    Object.values(groups).forEach((g) => {
      if ((g[0].brand && g[0].kind && g[0].kind !== 'rent') || sens(g[0]) || NOT_RENT.test(g[0].name)) return;
      var big = g.filter((t) => t.amount >= RENT_MIN), m = big.length ? median(big.map((t) => t.amount)) : 0;
      var near = big.filter((t) => Math.abs(t.amount - m) <= RENT_SPREAD * m), ym = (t) => t.date.getFullYear() * 12 + t.date.getMonth();
      var months = new Set(near.map(ym)).size, paid = new Set(g.map(ym)).size;
      if (months >= RENT_MONTHS && near.length <= months + 1 && months >= RENT_SHARE * paid) { near.forEach((t) => rent.add(t)); recurring.add(g); }
    });
    return out.map((t) => {
      var g = groups[t.name.toUpperCase().replace(/\s+/g, ' ').trim()], kind = t.kind;
      if (rent.has(t)) kind = 'rent';
      else if (kind === 'food' && !t.brand && g && (recurring.has(g) || median(g.map((x) => x.amount)) >= FOOD_MEDIAN_MAX)) kind = null;
      return kind === t.kind ? t : Object.assign({}, t, { kind });
    });
  }

  // 2027 Forecast (E1i): payment counts per subject, last 3 complete months against the 3 before.
  var TREND_SUBJECTS = {
    food: (t) => t.kind === 'food', quick: (t) => t.kind === 'quick', ride: (t) => t.kind === 'ride', shop: (t) => t.kind === 'shop',
    sub: (t) => t.kind === 'sub', bill: (t) => t.kind === 'bill', people: (t) => isPerson(t), chhutta: (t) => t.amount < 100,
    late: (t) => isLate(t), weekend: (t) => t.date.getDay() % 6 === 0,
  };
  // ponytail: under ±15% reads as flat; 6 payments across the window is the floor for any subject.
  var TREND_FLAT = 0.15, TREND_MIN = 6;
  function trendsOf(out) {
    var ld = out[out.length - 1].date, endOfMonth = ld.getDate() === new Date(ld.getFullYear(), ld.getMonth() + 1, 0).getDate();
    var last = ld.getMonth() - (endOfMonth ? 0 : 1); // the last complete month
    // ponytail: the data must reach back to the window's first month, or a half-empty earlier window would read as growth.
    if (last - 5 < 0 || out[0].date.getMonth() > last - 5) return [];
    var pool = out.filter((t) => t.kind !== 'rent' && !sens(t));
    var cnt = (f, a, b) => pool.filter((t) => f(t) && t.date.getMonth() >= a && t.date.getMonth() <= b).length;
    return Object.keys(TREND_SUBJECTS).map((subject) => {
      var f = TREND_SUBJECTS[subject], prev = cnt(f, last - 5, last - 3), recent = cnt(f, last - 2, last);
      if (prev + recent < TREND_MIN) return null;
      var change = r2((recent - prev) / Math.max(prev, 1));
      return { subject, dir: change >= TREND_FLAT ? 'up' : change <= -TREND_FLAT ? 'down' : 'flat', change };
    }).filter(Boolean).sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 6);
  }

  // ---------- badges (E1p) ----------
  // Earned from the year's own numbers, never from rent or sensitive payments (investments never reach buildStats' list).
  // A year needs BADGE_MIN eligible payments: below that a share or a "big month" is noise. At most BADGE_MAX, rarest first:
  // BADGES is ordered by the share of fixture years (20+ payments) earning each, ties broken by simulate.js.
  // Part-year statements: counts, streaks and people only undercount, so they can't misfire; Big Month needs 6+ months
  // of data, Delivery Detox a gap between two orders, Midnight Opener a first payment on 1 January.
  // ponytail: thresholds and order were measured once (E1p report); re-measure when the fixtures grow.
  var BADGE_MAX = 3, BADGE_MIN = 20;
  var BADGES = [ // rarest first: fixture-year share (E1p), ties broken by simulate.js
    ['payments', 3, (f) => f.n >= 1095], // three a day
    ['streak', 3, (f) => f.streak >= 100],
    ['midnight-new-year', null, (f) => f.midnight],
    ['payments', 2, (f) => f.n >= 730], // two a day
    ['streak', 2, (f) => f.streak >= 60],
    ['early-bird', null, (f) => f.early >= 0.15], // of timed payments, 4 to 9 AM
    ['night-owl', null, (f) => f.late >= 20],
    ['ride-regular', null, (f) => f.rides >= 50],
    ['weekend', null, (f) => f.weekend >= 0.4],
    ['streak', 1, (f) => f.streak >= 30],
    ['delivery-detox', null, (f) => f.detox >= 30],
    ['payments', 1, (f) => f.n >= 365], // one a day
    ['app-collector', null, (f) => f.subs >= 6],
    ['chhutta-champion', null, (f) => f.median < 50],
    ['big-month', null, (f) => f.bigMonth >= 2],
    ['wide-circle', null, (f) => f.people >= 50],
  ];;
  function badgesOf(out) {
    var pool = out.filter((t) => t.kind !== 'rent' && !sens(t)), n = pool.length;
    if (n < BADGE_MIN) return [];
    var d = days(pool), run = 1, streak = 1;
    for (var i = 1; i < d.length; i++) { run = d[i] - d[i - 1] === 1 ? run + 1 : 1; streak = Math.max(streak, run); }
    var timed = pool.filter((t) => t.hour !== null), orders = pool.filter(isImpulse), od = days(orders);
    var monthly = pool.reduce((mo, t) => ((mo[t.date.getMonth()] += t.amount), mo), Array(12).fill(0)), live = monthly.filter((x) => x > 0);
    var share = (list, f) => (list.length >= BADGE_MIN ? list.filter(f).length / list.length : 0);
    var f = {
      n, streak,
      weekend: share(pool, (t) => t.date.getDay() % 6 === 0),
      early: share(timed, (t) => t.hour >= 4 && t.hour < 9), // midnight to 4 AM belongs to the night before
      late: pool.filter(isLate).length,
      detox: orders.length < 10 ? 0 : od.reduce((g, x, j) => (j ? Math.max(g, x - od[j - 1]) : 0), 0), // between two orders, never a statement edge
      people: byPayee(pool.filter(isPerson)).length,
      rides: pool.filter((t) => t.kind === 'ride').length,
      subs: pool.filter((t) => t.kind === 'sub').length,
      median: median(pool.map((t) => t.amount)),
      midnight: pool[0] === out[0] && out[0].hour !== null && out[0].hour < 4 && out[0].date.getMonth() === 0 && out[0].date.getDate() === 1,
      bigMonth: live.length >= 6 ? Math.max(...live) / median(live) : 0, // against a usual (median) month
    };
    var got = {};
    return BADGES.filter((b) => !got[b[0]] && b[2](f) && (got[b[0]] = 1)).slice(0, BADGE_MAX).map((b) => ({ id: b[0], tier: b[1] }));
  }

  function buildStats(txns) {
    // Dedupe only on equal UPI ref (an app and a bank statement can both carry a payment); timed copies sort first and win.
    // Same-minute repeats without a shared ref are real payments (P3).
    var seen = {};
    var out = txns.filter((t) => t.dir === 'out' && t.date && !t.invest) // investments aren't spending
      .sort((a, b) => (a.hour === null) - (b.hour === null))
      .filter((t) => !t.ref || (!seen[t.ref] && (seen[t.ref] = 1)))
      .sort((a, b) => a.date - b.date);
    if (!out.length) return null;
    var year = out[out.length - 1].date.getFullYear();
    out = withRent(out.filter((t) => t.date.getFullYear() === year));
    var n = out.length;

    var sum = (list) => r2(list.reduce((s, t) => s + t.amount, 0));
    var people = out.filter(isPerson), biz = out.filter((t) => !isPerson(t) && !unnamed(t));
    var top = byPayee(biz)[0] || byPayee(people)[0] || null; // no safe business: fall back to the top person
    var friend = byPayee(people).sort((a, b) => b.count - a.count || b.amt - a.amt)[0] || null;
    // a cut name might hide a sensitive bill, and biggest shows its amount and date even when unnamed
    var big = biz.filter((t) => !t.cut).reduce((b, t) => (!b || t.amount > b.amount ? t : b), null);
    var hourly = Array(24).fill(0), timed = out.filter((t) => t.hour !== null);
    timed.forEach((t) => { hourly[t.hour] = r2(hourly[t.hour] + t.amount); });
    var late = out.filter(isLate), impulse = out.filter(isImpulse);

    // longest run of consecutive days with a payment; ties keep the earliest run
    var d = days(out), run = 1, best = [d[0], d[0]];
    for (var i = 1; i < d.length; i++) {
      run = d[i] - d[i - 1] === 1 ? run + 1 : 1;
      if (run > best[1] - best[0] + 1) best = [d[i] - run + 1, d[i]];
    }
    // longest gap, in days, between consecutive food/quick order dates
    var od = days(impulse), gap = od.reduce((g, x, j) => (j ? Math.max(g, x - od[j - 1]) : 0), 0);

    var s = {
      year,
      count: n,
      total: sum(out),
      topSpend: top && { name: biz.length ? top.name : firstName(top.name), amt: top.amt, count: top.count, kind: top.kind, person: !biz.length, known: !!biz.length && !!top.brand },
      topPerson: friend && { name: firstName(friend.name), amt: friend.amt, count: friend.count },
      peakHour: timed.length ? hourly.indexOf(Math.max(...hourly)) : null,
      hourly,
      late: { amt: sum(late), count: late.length, food: sum(late.filter((t) => t.kind === 'food')), quick: sum(late.filter((t) => t.kind === 'quick')) },
      biggest: big && { name: big.name, amount: big.amount, date: big.date, known: !!big.brand }, // known: a brand pattern matched
      // known: the name is from the brand map; person: a person's first name. Card 1 names only these two.
      first: { hour: out[0].hour, min: out[0].hour === null ? null : out[0].date.getMinutes(), name: unnamed(out[0]) ? null : shown(out[0]),
        known: !unnamed(out[0]) && !!out[0].brand, person: isPerson(out[0]) },
      weekday: out.reduce((w, t) => (w[t.date.getDay()]++, w), Array(7).fill(0)), // 0 = Sunday
      kinds: out.reduce((k, t) => (k[t.kind || (isPerson(t) ? 'person' : 'other')]++, k),
        { food: 0, quick: 0, shop: 0, ride: 0, travel: 0, sub: 0, bill: 0, rent: 0, person: 0, other: 0 }),
      streak: { days: best[1] - best[0] + 1, from: dayOf(best[0]), to: dayOf(best[1]) },
      deliveryBreak: impulse.length < 10 ? null : gap,
      people: byPayee(people).length,
      firstDate: out[0].date,
      lastDate: out[n - 1].date,
      impulse: sum(impulse),
      impulseCount: impulse.length,
      monthly: out.reduce((mo, t) => ((mo[t.date.getMonth()] = r2(mo[t.date.getMonth()] + t.amount)), mo), Array(12).fill(0)),
      trends: trendsOf(out),
    };
    var am = out.map((t) => t.amount).sort((x, y) => x - y), mid = n >> 1;
    s.median = r2(n % 2 ? am[mid] : (am[mid - 1] + am[mid]) / 2);
    var tp = {
      clock: s.peakHour === null || (s.peakHour >= DAY_FROM && s.peakHour <= DAY_TO) ? 'day' : 'night',
      rhythm: s.streak.days >= STEADY_DAYS ? 'steady' : 'bursty',
      circle: s.kinds.person / n >= PEOPLE_SHARE ? 'people' : 'brands',
      ticket: s.median < CHHUTTA_BELOW ? 'chhutta' : 'bada',
    };
    tp.code = [tp.clock, tp.rhythm, tp.circle, tp.ticket].join('-');
    s.type = tp;
    s.flavor = s.topSpend ? (s.topSpend.person ? 'person' : s.topSpend.kind) : null;
    s.badges = badgesOf(out);
    return s;
  }

  return { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT };
})();

if (typeof module === 'object') module.exports = { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT };
