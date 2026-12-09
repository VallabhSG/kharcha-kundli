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
    biggest: { name: 'Croma', amount: 42000, date: new Date(2026, 2, 3, 10, 15), known: false }, // a business: people never show here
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
    // rent platforms (E1h)
    [/no\s*broker/i, 'NoBroker', 'rent'],
    [/\brent\s*pay\b|cred\s*rent/i, 'RentPay', 'rent'],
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
    [/instamart/i, 'Swiggy Instamart', 'quick'],
    [/swiggy|bundl/i, 'Swiggy', 'food'],
    [/blinkit|grofers|blink\s*commerce/i, 'Blinkit', 'quick'],
    [/zomato|eternal/i, 'Zomato', 'food'],
    [/zepto|kiranakart/i, 'Zepto', 'quick'],
    [/bigbasket|innovative\s*retail/i, 'BigBasket', 'quick'],
    [/jio\s*mart/i, 'JioMart', 'quick'],
    [/\bkfc\b/i, 'KFC', 'food'],
    [/domino|jubilant\s*food/i, "Domino's", 'food'],
    [/mcdonald|hardcastle/i, "McDonald's", 'food'],
    [/\bola\b|ani\s*technologies/i, 'Ola', 'ride'],
    [/\buber\b/i, 'Uber', 'ride'],
    [/rapido|roppen/i, 'Rapido', 'ride'],
    [/amazon/i, 'Amazon', 'shop'],
    [/flipkart/i, 'Flipkart', 'shop'],
    [/myntra/i, 'Myntra', 'shop'],
    [/meesho|fashnear/i, 'Meesho', 'shop'],
    [/irctc/i, 'IRCTC', 'travel'],
    [/makemytrip/i, 'MakeMyTrip', 'travel'],
    [/interglobe|\bindigo\b/i, 'IndiGo', 'travel'],
    [/\boyo\b|oravel/i, 'OYO', 'travel'],
    [/bookmyshow|bigtree\s*entertainment/i, 'BookMyShow', null],
    [/\bbpcl\b|bharat\s*petroleum/i, 'BPCL', null],
    [/\bhpcl\b|hindustan\s*petroleum/i, 'HPCL', null],
    [/\biocl?\b|indian\s*oil/i, 'IOCL', null],
    [/bescom|bangalore\s*electricity/i, 'BESCOM', 'bill'],
    [/msedcl|maharashtra\s*state\s*electricity/i, 'MSEDCL', 'bill'],
    [/\bbses\b/i, 'BSES', 'bill'],
    [/sbi\s*card/i, 'SBI Card', 'bill'],
    [/netflix/i, 'Netflix', 'sub'],
    [/spotify/i, 'Spotify', 'sub'],
    [/hotstar|novi\s*digital/i, 'JioHotstar', 'sub'],
    [/airtel/i, 'Airtel', 'bill'],
    [/\bjio\b/i, 'Jio', 'bill'],
    // common unbranded-looking merchants (E1j): chains, metros, utilities, gas
    [/decathlon/i, 'Decathlon', 'shop'],
    [/\bd\s*mart\b|avenue\s*supermarts?/i, 'DMart', 'shop'],
    [/reliance\s*(?:smart|fresh|retail|trends|digital)/i, 'Reliance Retail', 'shop'],
    [/chaayos/i, 'Chaayos', 'food'],
    [/third\s*wave/i, 'Third Wave Coffee', 'food'],
    [/cafe\s*coffee\s*day|\bccd\b/i, 'Cafe Coffee Day', 'food'],
    [/haldiram/i, "Haldiram's", 'food'],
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
    [/youtube/i, 'YouTube', 'sub'],
    [/google\s*play/i, 'Google Play', 'sub'],
    [/apple\s*(?:media|services)|itunes/i, 'Apple', 'sub'],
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
    var kind = verb[2] || null, brand = BRANDS.find((b) => b[0].test(name));
    if (brand) { name = brand[1]; kind = brand[2]; }
    else if (!kind) kind = hint(name);
    return { date: new Date(+d[0], d[1], +d[2], hour || 0, min), hour, amount, dir: dir || inst || verb[1], name, kind, ref };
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
    var name = c >= 0 ? f[Math.max(r, c) + 1] : r === 0 ? '' : f[0];
    if (!name || /@|\d/.test(name) || /^[a-z0-9._-]+$/.test(name) || /^(NA|UPI)$/i.test(name)) name = '';
    // The brand comes from the name, else from the start of the VPA (banks cut names short; "rahul.ola@" isn't Ola).
    var vpa = (f.find((x) => x.includes('@')) || '').replace(/\s+/g, ''), local = vpa.split('@')[0], kind = null;
    var brand = BRANDS.find((b) => b[0].test(name)) || (vpa && BRANDS.find((b) => { var m = b[0].exec(local); return m && m.index === 0; }));
    if (brand) { name = brand[1]; kind = brand[2]; }
    else kind = hint(name) || (local && (VPA_HINTS.find((h) => h[0].test(local.toLowerCase())) || [])[1]) || null;
    row.t = { date: new Date(+d[0], d[1], +d[2], tm ? +tm[1] : 0, tm ? +tm[2] : 0), hour: tm ? +tm[1] : null, amount: row.amount, dir: null, name, kind, ref };
    if (f[c] === 'P2M' || MERCHANT_VPA.test(vpa) || VPA_BIZ.test(local.toLowerCase())) row.t.merchant = true; // a business even when its name looks like a person's
    // banks cut names short ("APOLLO P"); the VPA keeps the word. Digits go first, so "rahul11@" isn't a fantasy app.
    if (local && SENSITIVE.test(local.replace(/\d+/g, ' '))) row.t.sensitive = true;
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
  var SENSITIVE = new RegExp([
    // health: hospitals, clinics, diagnostics, pharmacies, health platforms and chains
    '\\bhospitals?\\b', '\\bhosp(?!itality)', 'clinic', 'medic', 'pharm', 'chemist', 'diagnos', 'pathlab', '\\bpath(?:o|\\s*lab|\\b)', '\\blabs?\\b',
    'nursing', 'dental', 'psych', 'therap', '\\bhealth(?:care)?\\b', '(?:health|medi|eye|skin|ortho|heart|cancer|neuro|mother|baby|child)\\s*care\\b',
    '\\bcare\\s*(?:health|hospitals?|clinic|insurance)', '\\bapollo\\s*(?:h|ph|cl|di|24|[pcd]\\b)', 'fortis', '\\bmanipal\\b', '\\bmax\\s*(?:health|hosp|super)', 'medanta',
    'narayana\\s*(?:health|hrudayalaya|hosp|multi)', '\\baster\\s*(?:dm|cmi|rv|medcity|hosp|clinic|pharm)', 'cloud\\s*nine', '\\bkims\\b', 'rainbow\\s*child',
    'motherhood\\s*hosp', 'sankara\\s*nethra', 'aravind\\s*eye', '\\baiims\\b', 'practo', '1mg', 'netmeds', 'truemeds', 'medibuddy', 'medplus', '\\bmfine\\b',
    'thyrocare', 'metropolis', 'redcliffe', 'healthians', '\\bagilus\\b',
    // insurance
    'insurance', '\\blic\\b', 'star\\s*health', '\\backo\\b', 'go\\s*digit|digit\\s*(?:general|insurance)', 'policy\\s*bazaar', 'hdfc\\s*ergo', 'icici\\s*lombard',
    'niva\\s*bupa|max\\s*bupa', 'bajaj\\s*allianz', 'tata\\s*aig',
    // loans, EMIs, buy-now-pay-later
    '\\bloans?\\b', '\\bemi\\b', 'financ', 'finserv', 'bajaj\\s*fin', '\\bbajaj\\s*fi?\\b', 'credit', 'kreditbee', 'money\\s*view', 'mpokket', 'lendingkart',
    'navi\\s*(?:finserv|technolog|loan|fin\\b)', 'sliceit|\\bslice\\s*(?:card|pay)', 'lazy\\s*pay', '\\bsimpl\\b', '\\bfibe\\b|earlysalary', 'kissht', '\\bcashe\\b',
    'home\\s*credit', 'paysense', '\\bdhani\\b', 'zestmoney',
    // fantasy sports, betting, gambling
    'dream11', 'my11circle', '\\bmpl\\b', 'winzo', '\\ba23\\b', 'rummy', 'poker', 'casino', '\\bbet(?:ting|way|365)?\\b',
    // dating
    'tinder', '\\bbumble\\b', '\\bhinge\\b', '\\baisle\\b', 'truly\\s*madly', '\\bhappn\\b',
    // alcohol ("Coffee Bar", "Juice Bar" are food)
    '\\bwines?\\b', 'liquor', '\\bbeer', 'pub\\b', '(?<!(?:coffee|juice|salad|snack|chocolate|tea|shake|sandwich|dessert|candy|milk)\\s)\\bbar\\b', 'spirits', '\\btheka\\b', 'tavern', 'madhushala',
    // generic (Q5): "Superspeciality"/"Multispeciality" hospitals, fantasy apps named <word>11
    'speciali', '[a-z]11\\b', '(?:multi|super)[\\s-]*specia(?!ls?\\b)', // but "Super Special Biryani", "Specials Mart" are shops
  ].join('|'), 'i');
  // Food words beat the weak sensitive words (health, lab, wine, bar): "Health Juice Corner" and "Lab Coffee Roasters" are food,
  // "City Health Clinic" stays hidden because "clinic" remains. A VPA flag (bank rows) also counts.
  // ponytail: word lists; a "Wine & Dine Bar" with no other cue reads as food.
  var WEAK = /\b(?:health|labs?|wines?|bar)\b/gi, FOOD_WORD = /\b(?:juice|coffee|caf[eé]|restaurant|dine|dosa|bar-?b-?q|sutta|chai|kitchen|bakery)\b/i;
  var sens = (t) => !!t.sensitive || (SENSITIVE.test(t.name) && (!FOOD_WORD.test(t.name) || SENSITIVE.test(t.name.replace(WEAK, ' '))));
  var BRAND_NAMES = new Set(BRANDS.map((b) => b[1]));
  // ponytail: people's names don't come camelCased ("SonyLIV") or with a trade suffix ("Bikanerwala"); anything else
  // without a business word, kind or merchant VPA still reads as a person.
  var BIZ_SHAPE = /[a-z][A-Z]|\w(?:wala|vala|walla)\b/;
  var isPerson = (t) => !t.kind && !t.merchant && !BRAND_NAMES.has(t.name) && !masked(t.name) && !BIZ.test(t.name) && !BIZ_SHAPE.test(t.name) &&
    !sens(t) && !/\d/.test(t.name);
  var unnamed = (t) => masked(t.name) || sens(t) || t.kind === 'rent'; // counts as spending, never named on a card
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
      var k = t.name.toUpperCase().replace(/\s+/g, ' ').trim();
      var g = m[k] || (m[k] = { name: t.name, amt: 0, count: 0, kind: t.kind });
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
      if ((BRAND_NAMES.has(g[0].name) && g[0].kind && g[0].kind !== 'rent') || sens(g[0]) || NOT_RENT.test(g[0].name)) return;
      var big = g.filter((t) => t.amount >= RENT_MIN), m = big.length ? median(big.map((t) => t.amount)) : 0;
      var near = big.filter((t) => Math.abs(t.amount - m) <= RENT_SPREAD * m), ym = (t) => t.date.getFullYear() * 12 + t.date.getMonth();
      var months = new Set(near.map(ym)).size, paid = new Set(g.map(ym)).size;
      if (months >= RENT_MONTHS && near.length <= months + 1 && months >= RENT_SHARE * paid) { near.forEach((t) => rent.add(t)); recurring.add(g); }
    });
    return out.map((t) => {
      var g = groups[t.name.toUpperCase().replace(/\s+/g, ' ').trim()], kind = t.kind;
      if (rent.has(t)) kind = 'rent';
      else if (kind === 'food' && !BRAND_NAMES.has(t.name) && g && (recurring.has(g) || median(g.map((x) => x.amount)) >= FOOD_MEDIAN_MAX)) kind = null;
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

  function buildStats(txns) {
    // Dedupe only on equal UPI ref (an app and a bank statement can both carry a payment); timed copies sort first and win.
    // Same-minute repeats without a shared ref are real payments (P3).
    var seen = {};
    var out = txns.filter((t) => t.dir === 'out' && t.date)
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
      topSpend: top && { name: biz.length ? top.name : firstName(top.name), amt: top.amt, count: top.count, kind: top.kind, person: !biz.length, known: !!biz.length && BRAND_NAMES.has(top.name) },
      topPerson: friend && { name: firstName(friend.name), amt: friend.amt, count: friend.count },
      peakHour: timed.length ? hourly.indexOf(Math.max(...hourly)) : null,
      hourly,
      late: { amt: sum(late), count: late.length, food: sum(late.filter((t) => t.kind === 'food')), quick: sum(late.filter((t) => t.kind === 'quick')) },
      biggest: big && { name: big.name, amount: big.amount, date: big.date, known: BRAND_NAMES.has(big.name) }, // known: from the brand map
      // known: the name is from the brand map; person: a person's first name. Card 1 names only these two.
      first: { hour: out[0].hour, min: out[0].hour === null ? null : out[0].date.getMinutes(), name: unnamed(out[0]) ? null : shown(out[0]),
        known: !unnamed(out[0]) && BRAND_NAMES.has(out[0].name), person: isPerson(out[0]) },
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
    return s;
  }

  return { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT };
})();

if (typeof module === 'object') module.exports = { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT };
