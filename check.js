// node check.js — tests for wrapped.js. Fixtures are synthetic, built from docs/formats.md examples.
const assert = require('assert');
const { linesFromPdfItems, parseLines, buildStats, SAMPLE_STATS, SAMPLE_STATS_ALT } = require('./public/wrapped.js');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok  ', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message.split('\n').join('\n     ')); }
}
const T = (...cells) => cells.join('\t'); // a CSV/XLSX row as index.html hands it over
const ymdh = (t) => t.date && [t.date.getFullYear(), t.date.getMonth() + 1, t.date.getDate(), t.hour, t.date.getMinutes()];

// ---------- SAMPLE_STATS ----------
test('SAMPLE_STATS passes every "Shows when" gate of the 10 cards', () => {
  const s = SAMPLE_STATS;
  assert.ok(s.year > 2000 && s.first.name && s.first.hour === s.firstDate.getHours()); // 1 intro + first payment
  assert.ok(s.count > 0 && s.total > 0);                               // 2 total
  assert.ok(s.topSpend.name && s.topSpend.count > 0 && s.topSpend.amt / 250 >= 2 && s.topSpend.kind === 'food' && s.topSpend.person === false); // 3
  assert.ok(s.topPerson.count >= 3 && !/\s/.test(s.topPerson.name));   // 4 most loyal, first name only
  assert.ok(s.peakHour >= 0 && s.peakHour <= 23);                      // 5 peak hour
  assert.ok(s.late.count >= 3 && s.late.amt > 0);                      // 6 after 10 PM
  assert.ok(s.streak.days >= 3 && s.deliveryBreak > 0 && s.streak.from < s.streak.to); // 7 streak + break line
  assert.strictEqual(Math.round((s.streak.to - s.streak.from) / 864e5) + 1, s.streak.days);
  assert.ok(s.biggest && s.biggest.amount > 0 && s.biggest.date instanceof Date); // 8 biggest, a business
  assert.ok(/^(day|night)-(steady|bursty)-(people|brands)-(chhutta|bada)$/.test(s.type.code)); // 9 personality
  assert.ok(s.people > 0);                                             // 10 summary grid line
  assert.deepStrictEqual([s.topSpend.known, s.biggest.known, SAMPLE_STATS_ALT.topSpend.known, SAMPLE_STATS_ALT.biggest.known], [true, true, true, true]); // Croma is a brand since E1o
  // D5: weekday and kinds both add up to the payment count; first.min goes with firstDate
  assert.strictEqual(s.weekday.reduce((a, b) => a + b), s.count);
  assert.strictEqual(Object.values(s.kinds).reduce((a, b) => a + b), s.count);
  assert.strictEqual(s.first.min, s.firstDate.getMinutes());
  for (const x of [s, SAMPLE_STATS_ALT]) { // E1i forecast data
    assert.strictEqual(x.monthly.length, 12);
    assert.strictEqual(x.monthly.reduce((a, b) => a + b), x.total);
    assert.ok(x.trends.length >= 3 && x.trends.length <= 6);
    assert.deepStrictEqual(x.trends.map((t) => Math.abs(t.change)), x.trends.map((t) => Math.abs(t.change)).sort((a, b) => b - a));
    x.trends.forEach((t) => assert.strictEqual(t.dir, t.change >= 0.15 ? 'up' : t.change <= -0.15 ? 'down' : 'flat'));
  }
  assert.ok(s.impulse >= s.late.amt && s.impulseCount >= s.late.count); // end screen
  // D2 fields stay consistent with the rest
  assert.strictEqual(s.hourly.length, 24);
  assert.strictEqual(s.hourly.reduce((a, b) => a + b), s.total);
  assert.strictEqual(s.hourly.indexOf(Math.max(...s.hourly)), s.peakHour);
  assert.ok(s.hourly[20] > s.hourly[9] && s.hourly[21] > s.hourly[13]); // evening peak
  assert.ok(s.late.food + s.late.quick === s.late.amt && s.late.food > s.late.quick);
  assert.ok(s.firstDate < s.lastDate && s.firstDate.getFullYear() === s.year && s.lastDate.getFullYear() === s.year);
});

// ---------- linesFromPdfItems ----------
// pdf.js item: { str, transform: [a, b, c, d, x, y], width, hasEOL }; y origin is bottom-left.
const item = (str, x, y) => ({ str, transform: [1, 0, 0, 1, x, y], width: str.length * 5, hasEOL: false });

test('linesFromPdfItems: groups items by y (±2pt), top to bottom, left to right; drops blanks', () => {
  const items = [
    item('₹101', 500, 700.4),
    item('May 31, 2026', 40, 700),
    item(' ', 300, 700),
    item('Paid to YOGITHA FILLING STATION', 150, 701.5),
    item('DEBIT', 420, 699),
    item('07:26 pm', 40, 685),
    item('Transaction ID T2605311926491470595875', 150, 684),
  ];
  assert.deepStrictEqual(linesFromPdfItems(items), [
    'May 31, 2026 Paid to YOGITHA FILLING STATION DEBIT ₹101',
    '07:26 pm Transaction ID T2605311926491470595875',
  ]);
});

// ---------- parseLines ----------
// compact view of a Txn: [y, m, d, hour, minute, amount, dir, name, kind]
const flat = (txns) => txns.map((t) => [...ymdh(t), t.amount, t.dir, t.name, t.kind]);

const PHONEPE_HEAD = T('Date', 'Time', 'Transaction Details', 'Transaction ID', 'UTR', 'Transaction Type', 'Credit/debit instrument', 'Amount');
test('PhonePe CSV (2026): header-mapped rows, preamble and footer ignored, brand mapped', () => {
  const lines = [
    'Transaction Statement for 98XXXXXX10',
    T('Duration', '01 Sep, 2026 - 30 Sep, 2026'),
    '',
    PHONEPE_HEAD,
    T('Sep 25, 2026', '06:33 PM', 'Paid to SWIGGY', 'T2609251833xxxxxxxxxxx', '6123xxxxxxxx', 'DEBIT', 'Paid by XXXXXXXXXX1234', '380'),
    T('Sep 24, 2026', '10:52 AM', 'Received from RAHUL S', 'T2609241052xxxxxxxxxxx', '6122xxxxxxxx', 'CREDIT', 'Credited to XXXXXXXXXX1234', '1500.50'),
    'This is an automatically generated statement. ...',
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2026, 9, 25, 18, 33, 380, 'out', 'Swiggy', 'food'],
    [2026, 9, 24, 10, 52, 1500.5, 'in', 'RAHUL S', null],
  ]);
});

test('PhonePe CSV (older): ISO dates, tab-prefixed 24h time, mixed-case type, date+time in one cell', () => {
  const lines = [
    PHONEPE_HEAD,
    T('2025-01-05', '\t08:56', 'Paid to SHARMA KIRANA STORE', 'T2501050856xxxx', '5005xxxx', 'Debit', 'XXXXXX7512', '6514.00'),
    T('2020-12-24 15:32', '', 'Received from ANITA DESAI', 'T2012241532xxxx', '5355xxxx', 'Credit', 'Account', '200.00'),
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2025, 1, 5, 8, 56, 6514, 'out', 'SHARMA KIRANA STORE', null],
    [2020, 12, 24, 15, 32, 200, 'in', 'ANITA DESAI', null],
  ]);
});

test('PhonePe PDF: blocks by date anchor, both label eras, wrapped/reordered row, garbled ₹, refund in, self-transfer out', () => {
  const lines = [
    'Transaction Statement for 98XXXXXX10',
    'Sep 01, 2026 - Sep 30, 2026',
    'Date Transaction Details Type Amount',
    'Sep 30, 2026 Paid to YOGITHA FILLING STATION DEBIT ₹101',
    '07:26 pm Transaction ID T2609301926491470595875',
    'UTR No. 4118xxxxxxxx',
    'Paid by XXXX2090',
    // payee wrapped over two lines, so Type/Amount sit between "Paid to" and the name; ₹ mis-decoded; no colon in time
    'Sept 29, 2026 Paid to DEBIT â‚¹1,250.50',
    '0905 pm Bundl Technologies Private',
    'Limited',
    'Transaction ID T2609292105xxxxxxxxxxx',
    'Paid by XXXX2090',
    'Page 1 of 2',
    'Sep 3, 2026 Refund from Amazon CREDIT `599',
    '10:15 am Transaction ID T2609031015xxxxxxxxxxx',
    'Credited to XXXX2090',
    'Sep 2, 2026 Transfer to XXXX1452 DEBIT ₹5,000',
    '11:00 am Transaction ID T2609021100xxxxxxxxxxx',
    'Paid by XXXX2090',
    // ≤2023 labels
    'Jun 1, 2026 Paid to RAMESH KUMAR Debit INR 600.00',
    '11:19 AM Transaction ID : T2606011119xxxxxxxxxxx',
    'UTR No : 3155xxxxxxxx',
    'Debited from XX1234',
    'This is an automatically generated statement.',
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2026, 9, 30, 19, 26, 101, 'out', 'YOGITHA FILLING STATION', null],
    [2026, 9, 29, 21, 5, 1250.5, 'out', 'Swiggy', 'food'],
    [2026, 9, 3, 10, 15, 599, 'in', 'Amazon', 'shop'],
    [2026, 6, 1, 11, 19, 600, 'out', 'RAMESH KUMAR', null],
  ]);
});

test('PhonePe PDF (2026, INR layout): no DEBIT/CREDIT word, direction from "Debited from"/"Credited to", amount may wrap onto the ID line', () => {
  const lines = [
    // 14x / 13x-out: payee then INR amount, no verb; out from the last line
    'Apr 12, 2026 Ravi Kumar INR 349.50',
    '10:15 AM Transaction ID : PTM1234567890123456789012Z',
    'UTR No : 612345678980',
    'Debited from XX1234',
    // 13x-in: "Received from" with the amount wrapped onto the Transaction ID line
    'Apr 13, 2026 Received from Asha de Souza INR',
    '09:05 PM Transaction ID : T2604132105123456789012 12500.00',
    'UTR No : 612345678981',
    'Credited to XX1234',
    // 2x: two words, small amount, incoming
    'Apr 14, 2026 Scratchy Reward INR 5.00',
    '11:00 AM Transaction ID : 26A1234567890123456789',
    'UTR No : 612345678982',
    'Credited to XX1234',
    // 1x: long description, alphanumeric ID with the wrapped amount
    'Apr 15, 2026 Paid to Nimbus Solutions Pv Ltd Bangalore Branch Store INR',
    '07:45 PM Transaction ID : AXIS9ab12c3def4a56b7c8901de2f34abc5 18999.00',
    'UTR No : 612345678983',
    'Debited from XX1234',
    // a page footer merged into the last row
    'Apr 16, 2026 Meena Stores INR 9.99',
    '08:00 AM Transaction ID : T2604160800123456789012',
    'UTR No : 612345678984',
    'Debited from XX1234',
    'Page 12 of 120',
    'This is a system generated statement. For any queries, contact us at https://support.example.com/statement.',
    'Statement Generated From App Help Centre',
  ];
  assert.deepStrictEqual(parseLines(lines).map((t) => [...ymdh(t), t.amount, t.dir, t.name, t.ref]), [
    [2026, 4, 12, 10, 15, 349.5, 'out', 'Ravi Kumar', '612345678980'],
    [2026, 4, 13, 21, 5, 12500, 'in', 'Asha de Souza', '612345678981'],
    [2026, 4, 14, 11, 0, 5, 'in', 'Scratchy Reward', '612345678982'],
    [2026, 4, 15, 19, 45, 18999, 'out', 'Nimbus Solutions Pv Ltd Bangalore Branch Store', '612345678983'],
    [2026, 4, 16, 8, 0, 9.99, 'out', 'Meena Stores', '612345678984'],
  ]);
});

test('linesFromPdfItems: per-glyph items join without spaces; a real gap becomes one space', () => {
  const glyphs = [...'Paid'].map((c, i) => item(c, 150 + i * 5, 700)).concat(item('to', 175, 700));
  assert.deepStrictEqual(linesFromPdfItems(glyphs), ['Paid to']);
});

test('Google Pay PDF: summary ignored, received row keeps dir in, wrapped name, lakh grouping, missing/garbled ₹, self transfer dropped', () => {
  const lines = [
    'Transaction statement',
    '98XXXXXX84, someone@gmail.com',
    'Transaction statement period Sent Received',
    '01 May 2026 - 31 October 2026 ₹2,68,038.33 ₹91,511',
    'Date & time Transaction details Amount',
    '03 May, 2026 Paid to Selva Mani ₹100',
    '10:49 AM UPI Transaction ID: 612375013035',
    'Paid by State Bank of India 9998',
    '12 May, 2026 Received from Velmurugan P ₹1,50,000',
    '03:44 PM UPI Transaction ID: 123011101569',
    'Paid to State Bank of India 9998', // instrument line of a received row: must not flip dir
    'Page 1 of 33',
    '14 Sept, 2026 Paid to Zepto Marketplace Pr â‚¹432',
    '11:58 PM UPI Transaction ID: 612375013036',
    'Paid by State Bank of India 9998',
    '15 Sep, 2026 Self transfer to HDFC Bank 1234 ₹20,000',
    '09:00 AM UPI Transaction ID: 612375013037',
    'Paid by State Bank of India 9998',
    '20 Oct, 2026 Paid to BLINK COMMERCE PRIVATE ₹349',
    '12:30 AM LIMITED',
    'UPI Transaction ID: 612375013038',
    'Paid by State Bank of India 9998',
    '21 Oct, 2026 Paid to Shop 24 40', // ₹ dropped entirely, digits in the name
    '07:05 AM UPI Transaction ID: 612375013039',
    'Paid by State Bank of India 9998',
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2026, 5, 3, 10, 49, 100, 'out', 'Selva Mani', null],
    [2026, 5, 12, 15, 44, 150000, 'in', 'Velmurugan P', null],
    [2026, 9, 14, 23, 58, 432, 'out', 'Zepto', 'quick'],
    [2026, 10, 20, 0, 30, 349, 'out', 'Blinkit', 'quick'],
    [2026, 10, 21, 7, 5, 40, 'out', 'Shop 24', null],
  ]);
});

test('Paytm XLSX: DD/MM/YYYY (not US), signed amounts, "Bank Of Baroda - 63" ignored, recharge is a bill', () => {
  const lines = [
    T('Date', 'Time', 'Transaction Details', 'Your Account', 'Amount', 'UPI Ref No.', 'Order ID', 'Remarks', 'Tags', 'Comment'),
    T('08/07/2025', '13:48:35', 'Paid to Lava M*** G***', 'Bank Of Baroda - 63', '-22.00', '6874890xxxxx', '', '', '#🥘 Food', ''),
    T('05/05/2025', '09:10:02', 'Received from Aakash A*** Y***', 'Bank Of Baroda - 63', '+1,000.00', '6874000xxxxx', '', '', '', ''),
    T('07/07/2025', '21:19:50', 'Money sent to Ashay P*** B***', 'Bank Of Baroda - 63', '-500.00', '6874684xxxxx', '', '', '#💵 Transfers', ''),
    T('01/07/2025', '22:05:11', 'Recharge of Jio Prepaid 98XXXXXX10', 'Bank Of Baroda - 63', '-349.00', '6874111xxxxx', '25506606805', '', '', ''),
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2025, 7, 8, 13, 48, 22, 'out', 'Lava M*** G***', null],
    [2025, 5, 5, 9, 10, 1000, 'in', 'Aakash A*** Y***', null],
    [2025, 7, 7, 21, 19, 500, 'out', 'Ashay P*** B***', null],
    [2025, 7, 1, 22, 5, 349, 'out', 'Mobile recharge', 'bill'],
  ]);
});

test('Paytm XLSX: 2026 extra column mapped by header name; re-saved file with Excel serial date and time', () => {
  const lines = [
    T('Date', 'Time', 'Transaction Details', 'Other Transaction Details (UPI ID or A/c No)', 'Your Account', 'Amount', 'UPI Ref No.'),
    T('03/02/2026', '20:01:00', 'Paid to Roppen Transportation Services', 'rapido@ybl', 'HDFC Bank - 12', '-118.00', '6100xxxxxxxx'),
    T('45846', '0.5754050926', 'Paid to SWIGGY', 'swiggy@ybl', 'HDFC Bank - 12', '-380.00', '6100xxxxxxxx'), // 08/07/2025 13:48:35
  ];
  assert.deepStrictEqual(flat(parseLines(lines)), [
    [2026, 2, 3, 20, 1, 118, 'out', 'Rapido', 'ride'],
    [2025, 7, 8, 13, 48, 380, 'out', 'Swiggy', 'food'],
  ]);
});

test('failed, reversed and pending payments are dropped (PDF block and CSV Status column)', () => {
  const pdf = [
    '04 May, 2026 Paid to Selva Mani ₹100',
    '10:49 AM UPI Transaction ID: 612375013040',
    'Paid by State Bank of India 9998 Failed',
    'Sep 5, 2026 Paid to SWIGGY DEBIT ₹380',
    '09:12 pm Transaction ID T2609052112xxxxxxxxxxx Reversed',
    '05 May, 2026 Paid to Selva Mani ₹60',
    '11:00 AM UPI Transaction ID: 612375013041',
    'Paid by State Bank of India 9998',
  ];
  assert.deepStrictEqual(parseLines(pdf).map((t) => t.amount), [60]);
  const csv = [
    T('Date', 'Time', 'Transaction Details', 'Transaction Type', 'Amount', 'Status'),
    T('Sep 25, 2026', '06:33 PM', 'Paid to SWIGGY', 'DEBIT', '380', 'FAILED'),
    T('Sep 25, 2026', '06:40 PM', 'Paid to SWIGGY', 'DEBIT', '390', 'PENDING'),
    T('Sep 25, 2026', '06:45 PM', 'Paid to SWIGGY', 'DEBIT', '400', 'SUCCESS'),
  ];
  assert.deepStrictEqual(parseLines(csv).map((t) => t.amount), [400]);
});

test('brand map: legal entities become brands with a kind; look-alikes do not', () => {
  const row = (who) => T('Sep 25, 2026', '06:33 PM', 'Paid to ' + who, 'DEBIT', '100');
  const got = parseLines([T('Date', 'Time', 'Transaction Details', 'Transaction Type', 'Amount'), ...[
    'BUNDL TECHNOLOGIES PRIVATE LIMITED', 'Eternal Limited', 'ZOMATO PAYMENTS', 'GROFERS INDIA PRIVATE LIMITED',
    'Swiggy Instamart', 'KiranaKart Technologies Private Limited', 'ANI TECHNOLOGIES PVT LTD', 'Roppen Transportation Services',
    'Uber India Systems', 'Jubilant FoodWorks', 'IRCTC', 'NETFLIX', 'Meghana Biryani House', 'COLABA CAFE', 'NICOLA SUPER',
  ].map(row)]).map((t) => t.name + ':' + t.kind);
  assert.deepStrictEqual(got, [
    'Swiggy:food', 'Zomato:food', 'Zomato:food', 'Blinkit:quick',
    'Swiggy Instamart:quick', 'Zepto:quick', 'Ola:ride', 'Rapido:ride',
    'Uber:ride', "Domino's:food", 'IRCTC:travel', 'Netflix:sub', 'Meghana Biryani House:food', 'COLABA CAFE:food', 'NICOLA SUPER:null',
  ]);
});

test('P1: tab rows take the amount from the Amount cell, not a "Bank - <last4>" fragment in the details', () => {
  const lines = [T('Date', 'Time', 'Transaction Details', 'Amount'), T('03/02/2026', '20:01:00', 'Paid to Ravi Kumar, SBI - 4321', '250.00')];
  assert.deepStrictEqual(parseLines(lines).map((t) => [t.amount, t.dir]), [[250, 'out']]);
});

test('P2: Paytm "Transferred to" with an unsigned amount is a self-transfer and is dropped', () => {
  const lines = [
    T('Date', 'Time', 'Transaction Details', 'Other Transaction Details (UPI ID or A/c No)', 'Your Account', 'Amount', 'UPI Ref No.'),
    T('04/02/2026', '10:00:00', 'Transferred to Asha Rao, HDFC Bank - 1234', 'XXXX1234', 'SBI - 63', '5,000.00', '6100xxxxxxxx'),
    T('04/02/2026', '10:05:00', 'Transferred to Asha Rao, HDFC Bank - 1234', 'XXXX1234', 'SBI - 63', '-700.00', '6100xxxxxxxx'),
    T('04/02/2026', '11:00:00', 'Money sent to Ashay P*** B***', 'ashay@ybl', 'SBI - 63', '-500.00', '6100xxxxxxxx'),
  ];
  assert.deepStrictEqual(parseLines(lines).map((t) => [t.amount, t.dir]), [[700, 'out'], [500, 'out']]);
});

// ---------- bank statements (E1c): synthetic rows shaped like docs/formats.md §5 ----------
// compact bank Txn: [y, m, d, hour, amount, dir, name, kind, ref]
const bank = (lines) => parseLines(lines).map((t) => [t.date.getFullYear(), t.date.getMonth() + 1, t.date.getDate(), t.hour, t.amount, t.dir, t.name, t.kind, t.ref]);

test('bank SBI PDF: date and year wrap, name split mid-word (SWIGG/Y), TO/BY TRANSFER direction, ref from UPI/DR/<rrn>', () => {
  assert.deepStrictEqual(bank([
    'Txn Date Value Date Description Ref No./Cheque No. Debit Credit Balance',
    '12 Aug 12 Aug TO TRANSFER- 250.00 1,23,456.78',
    '2026 2026 UPI/DR/422512345678/SWIGG',
    'Y /YESB/swiggy@yb/UPI-',
    '13 Aug 13 Aug BY TRANSFER- 1,000.00 1,24,456.78',
    '2026 2026 UPI/CR/422598765432/RAHUL KU',
    '/SBIN/rahul@oksbi/UPI-',
  ]), [
    [2026, 8, 12, null, 250, 'out', 'Swiggy', 'food', '422512345678'],
    [2026, 8, 13, null, 1000, 'in', 'RAHUL KU', null, '422598765432'],
  ]);
});

test('bank SBI PDF (real layout): Ref column "TRANSFER TO" on the date line, 13-digit a/c after the name, year on the date line or wrapped', () => {
  assert.deepStrictEqual(bank([
    '3 Apr 2026 3 Apr 2026 TO TRANSFER- TRANSFER TO 45.00 955.00',
    'UPI/DR/612345678901/RAMESH 1234567890123',
    'K/SBIN/ramesh@oksbi/Payme',
    'nt-',
    '4 Apr 2026 4 Apr 2026 BY TRANSFER- TRANSFER 1,000.00 1,955.00',
    'NEFT*HDFC0000001*ACME01 FROM',
    '9876543210*EMPLOYER 1234567890123',
    'SALARY*-',
    '5 Apr 5 Apr TO TRANSFER- TRANSFER TO 120.00 1,835.00',
    '2026 2026 UPI/DR/612345678902/ZOMA 1234567890123',
    'TO LTD/HDFC/zomato@hdfcbank/Pay-',
  ]), [
    [2026, 4, 3, null, 45, 'out', 'RAMESHK', null, '612345678901'], // fixed-width wrap: the split name joins without a space
    [2026, 4, 5, null, 120, 'out', 'Zomato', 'food', '612345678902'],
  ]);
});

test('bank HDFC PDF: dd/mm/yy, narration over 4 lines with amounts on line 3, direction from the balance chain (non-UPI rows kept in the chain, not emitted)', () => {
  assert.deepStrictEqual(bank([
    'Date Narration Chq./Ref.No. Value Dt Withdrawal Amt. Deposit Amt. Closing Balance',
    '01/04/26 UPI-RAJESH',
    'KUMAR-9812345678@YBL-HDFC',
    '0000120555000001 01/04/26 25,000.00 359,500.00',
    '0000314-120555000001-UPI',
    '05/04/26 UPI-PRIYA S-priya@ptyes-ICIC0000123-600512345678-NA',
    '0000600512345678 06/04/26 7,000.00 366,500.00',
    '06/04/26 NEFT CR-HDFC0000001-ACME CORP SALARY',
    'N123456789 06/04/26 50,000.00 416,500.00',
    '06/04/26 UPI-ZOMATO LIMITED-zomato@hdfcbank-HDFC0000499-600612345678-PAY VIA RAZORPAY',
    '0000600612345678 06/04/26 432.50 416,067.50',
  ]), [
    [2026, 4, 1, null, 25000, 'out', 'RAJESH KUMAR', null, '120555000001'], // first row: no balance before it, assumed out
    [2026, 4, 5, null, 7000, 'in', 'PRIYA S', null, '600512345678'],
    [2026, 4, 6, null, 432.5, 'out', 'Zomato', 'food', '600612345678'],
  ]);
});

test('bank ICICI PDF: S No. first, dd.mm.yyyy, amounts before remarks; name only in the 2025 H2+ shape, never a VPA', () => {
  assert.deepStrictEqual(bank([
    'S No. Cheque Number Transaction Remarks Date Withdrawal Amount (INR) Deposit Amount (INR) Balance (INR)',
    '1 02.04.2026 5000.00 35718.24 UPI/RAHUL KUMAR SH/rahulk@okax/Sent using/State Bank/601712345678/PTM10093fe3f/',
    '2 03.04.2026 165.00 35553.24 UPI/rahulk@okaxis/Sent using Payt/State Bank/501412345678/PTM15c8be0a/',
    '3 04.04.2026 1200.00 36753.24 UPI/200112345678/UPI Payment/merchant@ybl//ICI6d526cac/',
  ]), [
    [2026, 4, 2, null, 5000, 'out', 'RAHUL KUMAR SH', null, '601712345678'],
    [2026, 4, 3, null, 165, 'out', '', null, '501412345678'],
    [2026, 4, 4, null, 1200, 'in', '', null, '200112345678'],
  ]);
});

test('bank ICICI PDF (2026 real layout): the narration wraps around the row line, top half above it', () => {
  assert.deepStrictEqual(bank([
    'S No. Transaction Remarks Date Withdrawal Amount (INR) Deposit Amount (INR) Balance (INR)',
    'UPI/RAHUL KUMAR/rahulk@okaxis/Payment/HDFC',
    '1 02.04.2026 250.00 9750.00',
    'BANK/612345678920/ICI0a1b2c3d4e5f6/',
    'UPI/ZEPTO MARKETPLACE/zepto@ybl/Payment/YES',
    '2 03.04.2026 99.00 9651.00',
    'BANK/612345678921/ICIabc123/',
  ]), [
    [2026, 4, 2, null, 250, 'out', 'RAHUL KUMAR', null, '612345678920'],
    [2026, 4, 3, null, 99, 'out', 'Zepto', 'quick', '612345678921'],
  ]);
});

test('bank ICICI PDF (older layout): 0.00 in the unused column is neither the amount nor the balance', () => {
  assert.deepStrictEqual(bank([
    '01-04-2026 NEFT/ACME/01-04-26/Sal 0.00 50,000.00 50,000.00 Cr',
    '02-04-2026 UPI/612345678930/9876543210@ybl 0.00 1,500.00 51,500.00 Cr',
    '03-04-2026 UPI/612345678931/9876543210@ybl 200.00 0.00 51,300.00 Cr',
    '04-04-2026 UPI/612345678932/9876543210@ybl 0.00 700.00 52,000.00 Cr',
    '05-04-2026 UPI/612345678933/9876543210@ybl 52,000.00 0.00 0.00 Cr', // emptied: a real 0.00 balance
    '06-04-2026 UPI/612345678934/9876543210@ybl 0.00 300.00 300.00 Cr',
  ]), [
    [2026, 4, 2, null, 1500, 'in', '', null, '612345678930'],
    [2026, 4, 3, null, 200, 'out', '', null, '612345678931'],
    [2026, 4, 4, null, 700, 'in', '', null, '612345678932'],
    [2026, 4, 5, null, 52000, 'out', '', null, '612345678933'],
    [2026, 4, 6, null, 300, 'in', '', null, '612345678934'],
  ]);
});

test('bank of Baroda PDF (third layout): UPI/<rrn>/<hh:mm:ss>/... above each row line, sometimes after a lone date line', () => {
  assert.deepStrictEqual(bank([
    '01-04-2026 50.00 1,000.00 Cr',
    'NEFT-12345678901AB-ACMECORP',
    '01-04-2026',
    'UPI/612345678950/10:15:30/UPI/9876543210@',
    '01-04-2026 200.00 800.00 Cr',
    'ybl/Paym',
    'UPI/612345678951/18:40:02/UPI/zepto@ybl',
    '02-04-2026 300.00 1,100.00 Cr',
    '/Pay',
    'UPI/612345678952/20:00:00/UPI/ramesh@okaxis',
    '03-04-2026 100.00 1,000.00 Cr',
  ]), [
    [2026, 4, 1, 10, 200, 'out', '', null, '612345678950'],
    [2026, 4, 2, 18, 300, 'in', 'Zepto', 'quick', '612345678951'],
    [2026, 4, 3, 20, 100, 'out', '', null, '612345678952'],
  ]);
});

test('bank of Baroda PDF (second layout): txn-id + yyyy-mm-dd row line, narration and date-time on the line above', () => {
  assert.deepStrictEqual(bank([
    'Txn Id Txn Date Description Debit/Credit Amount Balance Remarks',
    '01/04/2026 09:15:22',
    'S12345678 2026-04-01 NEFT CREDIT 5000.0 15000.00 NA',
    'aa',
    'UPI/612345678940/210509/YESB/612345678940/2105Ab01/04/2026 21:05:09 UPI/612345678940/210509/YESB',
    'S12345679 2026-04-01 UPI DEBIT 250.0 14750.00 NA',
    'AA/9876543210ybl/Payment',
    'UPI/612345678941/101010/HDFC/612345678941/1010Ab02/04/2026 10:10:10 UPI/612345678941/101010',
    'S12345680 2026-04-02 UPI CREDIT 1000.0 15750.00 NA',
  ]), [
    [2026, 4, 1, 21, 250, 'out', '', null, '612345678940'],
    [2026, 4, 2, 10, 1000, 'in', '', null, '612345678941'],
  ]);
  // page 2 of the same file: the date-time cell leads its line, so that line looks like a row of its own
  assert.deepStrictEqual(bank([
    '02/04/2026 9:05:11 UPI/612345678942/090511/A',
    'S12345681 2026-04-02 UPI CREDIT 75.0 15825.00 NA',
    'aa AA/9876543210ybl/Paym',
    '03/04/2026 7:45:00 UPI/612345678943/074500/A',
    'S12345682 2026-04-03 UPI DEBIT 25.0 15800.00 NA',
  ]), [
    [2026, 4, 2, 9, 75, 'in', '', null, '612345678942'],
    [2026, 4, 3, 7, 25, 'out', '', null, '612345678943'],
  ]);
});

test('P5: a statement-period line ("<date> to <date>", "<date> - <date>") never starts a transaction', () => {
  assert.deepStrictEqual(parseLines([
    '01 Apr 2026 to 30 Apr 2026',
    'Total paid Total received',
    'INR 1,000 INR 500',
    '03 Apr, 2026 Paid to Selva Mani ₹100',
    '10:49 AM UPI Transaction ID: 612375013035',
    'Paid by State Bank of India 9998',
    '01/04/2026 - 30/04/2026 Statement period 12,000.00 11,000.00',
  ]).map((t) => t.name), ['Selva Mani']);
});

test('bank Axis PDF: dd-mm-yyyy, UPI/P2A|P2M/<rrn>/<name>, trailing Init code ignored', () => {
  assert.deepStrictEqual(bank([
    '02-04-2026 UPI/P2A/626112345678/RAHUL S /UTIB/Payment/ 20000.00 29249.73 3693',
    '03-04-2026 UPI/P2M/645912345678/Euronet Services Indi/UPI/AXIS BANK 124.90 29124.83 3693',
  ]), [
    [2026, 4, 2, null, 20000, 'out', 'RAHUL S', null, '626112345678'],
    [2026, 4, 3, null, 124.9, 'out', 'Euronet Services Indi', null, '645912345678'],
  ]);
});

test('bank Kotak PDF: dd-Mon-yyyy, UPI/<name>/<rrn>/<note>, (Dr)/(Cr) on the amount', () => {
  assert.deepStrictEqual(bank([
    '31-Mar-2026 UPI/RED TAPE SHOES/509012345678/Sent UPI-509098765432 810.00(Dr) 8,557.63(Cr)',
    '01-Apr-2026 UPI/ANITA DESAI/509112345678/Received UPI-509198765432 1,500.00(Cr) 10,057.63(Cr)',
  ]), [
    [2026, 3, 31, null, 810, 'out', 'RED TAPE SHOES', null, '509012345678'],
    [2026, 4, 1, null, 1500, 'in', 'ANITA DESAI', null, '509112345678'],
  ]);
});

test('bank Union PDF: S.No, txn id, UPIAR/UPIAB/<rrn>/DR|CR/<name>, amount with (Dr)/(Cr)', () => {
  assert.deepStrictEqual(bank([
    '1 05/04/2026 S12345678 UPIAR/525412345678/DR/RAHUL KUMA/SBIN/98xxxxxx10@ybl 500.00 (Dr) 12,000.00 (Cr)',
    '2 06/04/2026 S12345679 UPIAB/525498765432/CR/PRIYA S/PYTM/priya@paytm 250.00 (Cr) 12,250.00 (Cr)',
  ]), [
    [2026, 4, 5, null, 500, 'out', 'RAHUL KUMA', null, '525412345678'],
    [2026, 4, 6, null, 250, 'in', 'PRIYA S', null, '525498765432'],
  ]);
});

test('bank PNB PDF: newer layout (newest first, Amount + DR/CR type, narration on the next line) and older yyyy/mm/dd layout', () => {
  assert.deepStrictEqual(bank([
    '06/07/2026 500.00 DR 11,500.00',
    'UPI/DR/519312345678/RAHUL KUMA/YESB/rahulk@ybl/Payment',
    '05/07/2026 2,000.00 CR 12,000.00',
    'UPI/CR/519412345678/PRIYA S/SBIN/98xxxxxx10@oksbi/UPI',
  ]), [
    [2026, 7, 6, null, 500, 'out', 'RAHUL KUMA', null, '519312345678'],
    [2026, 7, 5, null, 2000, 'in', 'PRIYA S', null, '519412345678'],
  ]);
  assert.deepStrictEqual(bank(['2026/04/02 750.00 11,250.00 UPI/DR/519512345678/SHARMA KIR/YESB/sharma@ybl/Payment']),
    [[2026, 4, 2, null, 750, 'out', 'SHARMA KIR', null, '519512345678']]);
});

test('bank PNB PDF (real layout): one-decimal amounts, DR/CR after the amount, UPI/<rrn>/P2M|P2V/<vpa> has no name', () => {
  assert.deepStrictEqual(bank([
    '01/04/2026 120.5 DR 9879.50 UPI/519312345670/P2M/merchant123@ybl/Pay',
    'ment',
    '02/04/2026 500.0 CR 10379.50 UPI/519312345671/P2V/9876543210@ybl/UPI',
    'Generated on 30/04/2026 18:22:05 Page 1 of 9', // a page header's timestamp is not a payment time
  ]), [
    [2026, 4, 1, null, 120.5, 'out', '', null, '519312345670'],
    [2026, 4, 2, null, 500, 'in', '', null, '519312345671'],
  ]);
});

test('bank Canara PDF: dd-Mon-yy rows, and the dd-mm-yyyy hh:mm:ss layout that gives an hour', () => {
  assert.deepStrictEqual(bank(['05-Aug-26 UPI/DR/530112345678/SWIGGY LT/YESB/swiggy@yb/Pay 349.00 4,651.00']),
    [[2026, 8, 5, null, 349, 'out', 'Swiggy', 'food', '530112345678']]);
  assert.deepStrictEqual(bank(['06-08-2026 21:15:42 UPI/CR/530198765432/Mr RAHUL /SBIN/rahul@ybl/Payment 1,000.00 5,651.00']),
    [[2026, 8, 6, 21, 1000, 'in', 'Mr RAHUL', null, '530198765432']]);
});

test('bank of Baroda PDF: UPI/<rrn>/<note>/<vpa>: no name (a VPA is never a name), but a brand VPA still maps to the brand', () => {
  assert.deepStrictEqual(bank([
    '02/04/2026 UPI/527612345678/Payment from Ph/98xxxxxx10@ybl/Bank of Baroda 300.00 9,700.00',
    '03/04/2026 UPI/527698765432/xxxxxx/UPI/swiggy@ybl/Payment 450.00 9,250.00',
  ]), [
    [2026, 4, 2, null, 300, 'out', '', null, '527612345678'],
    [2026, 4, 3, null, 450, 'out', 'Swiggy', 'food', '527698765432'],
  ]);
});

test('bank of Baroda PDF (real layout): balance glued to "Cr", direction from the balance chain, payment time in the narration', () => {
  assert.deepStrictEqual(bank([
    '01-04-2026 01-04-2026 UPI/527612345670/09:05:11/UPI/ramesh@ybl/Payment 40.00 10,000.00Cr',
    '02-04-2026 02-04-2026 UPI/527612345671/21:14:05/UPI/swiggy@ybl/Payment 349.00 9,651.00Cr',
    '03-04-2026 03-04-2026 UPI/527612345672/13:40:59/UPI/priya@okaxis/UPI 2,000.00 11,651.00Cr',
  ]), [
    [2026, 4, 1, 9, 40, 'out', '', null, '527612345670'],
    [2026, 4, 2, 21, 349, 'out', 'Swiggy', 'food', '527612345671'],
    [2026, 4, 3, 13, 2000, 'in', '', null, '527612345672'],
  ]);
  // statement order is read from the majority of date steps, not from the first and last rows
  assert.deepStrictEqual(bank([
    '30-04-2026 30-04-2026 UPI/527612345679/10:00:00/UPI/ramesh@ybl/Payment 10.00 9,990.00Cr',
    '01-04-2026 01-04-2026 UPI/527612345680/10:00:00/UPI/ramesh@ybl/Payment 40.00 9,950.00Cr',
    '02-04-2026 02-04-2026 UPI/527612345681/10:00:00/UPI/priya@okaxis/UPI 500.00 10,450.00Cr',
    '03-04-2026 03-04-2026 UPI/527612345682/10:00:00/UPI/ramesh@ybl/Payment 50.00 10,400.00Cr',
  ]).map((t) => t[5]), ['out', 'out', 'in', 'out']);
});

test('bank reversal: a REV row voids the payment with the same ref', () => {
  assert.deepStrictEqual(bank([
    '05-Aug-26 UPI/DR/530112345678/SWIGGY LT/YESB/swiggy@yb/Pay 349.00 4,651.00',
    '05-Aug-26 REV-UPI/CR/530112345678/SWIGGY LT/YESB/swiggy@yb/Pay 349.00 5,000.00',
    '06-Aug-26 UPI/DR/530112340000/ZEPTO MARK/YESB/zepto@yb/Pay 99.00 4,901.00',
  ]).map((t) => t[8]), ['530112340000']);
  // the statement's closing legend ("REV - Reversal", "failed") is not part of the last row
  assert.deepStrictEqual(bank([
    '06-Aug-26 UPI/DR/530112340001/ZEPTO MARK/YESB/zepto@yb/Pay 99.00 4,901.00',
    'CLOSING BALANCE 4,901.00',
    'Customers are requested to report any failed or pending transactions within 30 days.',
    'Legends :',
    'NEFT - National Electronic Funds Transfer',
    'REV - Reversal',
  ]).map((t) => t[8]), ['530112340001']);
});

test('bank reversals: SBI "UPI/REV/<rrn>-" and a credit reusing a debit\'s rrn both cancel that payment', () => {
  assert.deepStrictEqual(bank([
    '3 Apr 2026 3 Apr 2026 TO TRANSFER- TRANSFER TO 450.00 9,550.00',
    'UPI/DR/612345678911/SHARMA 1234567890123',
    'K/SBIN/9876543210/UP-',
    '3 Apr 2026 3 Apr 2026 BY TRANSFER- TRANSFER 450.00 10,000.00',
    'UPI/REV/612345678911- FROM',
    '1234567890123',
    '4 Apr 2026 4 Apr 2026 TO TRANSFER- TRANSFER TO 99.00 9,901.00',
    'UPI/DR/612345678912/ZEPTO 1234567890123',
    '/YESB/zepto@ybl/Pay-',
    '4 Apr 2026 4 Apr 2026 BY TRANSFER- TRANSFER 99.00 10,000.00',
    'UPI/CR/612345678912/ZEPTO 1234567890123',
    '/YESB/zepto@ybl/Pay-',
    '5 Apr 2026 5 Apr 2026 TO TRANSFER- TRANSFER TO 60.00 9,940.00',
    'UPI/DR/612345678913/RAMU 1234567890123',
    '/SBIN/ramu@oksbi/UPI-',
  ]).map((t) => t[8]), ['612345678913']);
  // a debit and a credit that share an rrn but not an amount are not a reversal
  assert.deepStrictEqual(bank([
    '01-04-2026 UPI/DR/612345678914/RAMU/SBIN/ramu@oksbi 60.00 9,940.00',
    '02-04-2026 UPI/CR/612345678914/RAMU/SBIN/ramu@oksbi 500.00 10,440.00',
  ]).map((t) => t[5]), ['out', 'in']);
});

test('H2: payments to the account holder (named in the statement header) are self-transfers and dropped', () => {
  const sbi = bank([
    'Account Name : Mr. RAHUL KUMAR SHARMA',
    'Account Branch : MG ROAD',
    '3 Apr 2026 3 Apr 2026 TO TRANSFER- TRANSFER TO 5,000.00 5,000.00',
    'UPI/DR/612345678960/RAHUL KU 1234567890123',
    '/HDFC/rahul@okhdfc/Self-',
    '4 Apr 2026 4 Apr 2026 TO TRANSFER- TRANSFER TO 40.00 4,960.00',
    'UPI/DR/612345678961/RAMESH K 1234567890123',
    '/SBIN/ramesh@oksbi/UPI-',
  ]);
  assert.deepStrictEqual(sbi.map((t) => t[6]), ['RAMESH K']); // "RAHUL KU" is the holder, cut to 8 characters
  const hdfc = bank([
    'Account Branch : KORAMANGALA',
    'MR RAHUL KUMAR SHARMA',
    '01/04/26 UPI-RAHUL KUMAR SHARMA-rahul@okicici-ICIC0001234-602012345670-SELF',
    '0000602012345670 01/04/26 10,000.00 50,000.00',
    '02/04/26 UPI-RAHUL SINGH-rahuls@ybl-SBIN0001234-602012345671-NA',
    '0000602012345671 02/04/26 500.00 49,500.00',
    '03/04/26 UPI-PRIYA S-priya@ptyes-ICIC0000123-602012345672-NA',
    '0000602012345672 03/04/26 200.00 49,300.00',
  ]);
  assert.deepStrictEqual(hdfc.map((t) => t[6]), ['RAHUL SINGH', 'PRIYA S']); // a namesake with another surname stays
});

test('H2 remainder: a one-word payee equal to the holder\'s surname still counts but is never named (card 4 skips it)', () => {
  const row = (d, rrn, who, amt, bal) => [`${d} Apr 2026 ${d} Apr 2026 TO TRANSFER- TRANSFER TO ${amt} ${bal}`, `UPI/DR/${rrn}/${who} 1234567890123`, '/SBIN/x@oksbi/UPI-'];
  const txns = parseLines(['Account Name : Mr. RAHUL KUMAR SHARMA',
    ...row(3, '612345678970', 'SHARMA', '1,000.00', '9,000.00'), ...row(4, '612345678971', 'SHARMA', '1,000.00', '8,000.00'),
    ...row(5, '612345678972', 'SHARMA', '1,000.00', '7,000.00'), ...row(6, '612345678973', 'RAMESH K', '40.00', '6,960.00')]);
  assert.deepStrictEqual(txns.map((t) => t.name), ['', '', '', 'RAMESH K']);
  const st = buildStats(txns);
  assert.deepStrictEqual([st.count, st.total, st.topPerson.name, st.people], [4, 3040, 'RAMESH', 1]);
});

test('M3: a legend line right under the last row ("REV - Reversal") does not void it; REV still counts as a narration field', () => {
  assert.deepStrictEqual(bank([
    '06-Aug-26 UPI/DR/530112340002/ZEPTO MARK/YESB/zepto@yb/Pay 99.00 4,901.00',
    'REV - Reversal',
    'NEFT - National Electronic Funds Transfer',
  ]).map((t) => t[8]), ['530112340002']);
});

test('ReDoS: crafted lines from QA L1 parse in well under a second', () => {
  for (const line of ['Paid by ' + 'X'.repeat(100000), '01/04/2026 ' + '1,'.repeat(35000) + ' UPI/DR/612345678999/A']) {
    const t0 = Date.now();
    parseLines([line]);
    assert.ok(Date.now() - t0 < 1000, line.slice(0, 12) + ' took ' + (Date.now() - t0) + ' ms');
  }
});

test('app + bank upload: the same UTR counts once and keeps the app copy\'s time; a bank-only year has no hours', () => {
  const app = parseLines([PHONEPE_HEAD, T('Aug 12, 2026', '09:15 PM', 'Paid to SWIGGY', 'T2608122115xxx', '422512345678', 'DEBIT', 'Paid by XXXX1234', '250')]);
  const sbi = parseLines(['12 Aug 12 Aug TO TRANSFER- 250.00 1,23,456.78', '2026 2026 UPI/DR/422512345678/SWIGG', 'Y /YESB/swiggy@yb/UPI-',
    '14 Aug 14 Aug TO TRANSFER- 40.00 1,23,416.78', '2026 2026 UPI/DR/422512340000/RAMESH K', 'UMAR/SBIN/ramesh@ybl/UPI-']);
  const st = buildStats(app.concat(sbi));
  assert.deepStrictEqual([st.count, st.total, st.hourly[21], st.topSpend.name], [2, 290, 250, 'Swiggy']);
  const only = buildStats(sbi);
  assert.deepStrictEqual([only.count, only.peakHour, only.first.hour, only.first.min, only.late.count], [2, null, null, null, 0]);
});

test('acronym brands map to their canonical spelling and are never read as people', () => {
  const row = (who) => T('Sep 25, 2026', '06:33 PM', 'Paid to ' + who, 'DEBIT', '100');
  const t = parseLines([T('Date', 'Time', 'Transaction Details', 'Transaction Type', 'Amount'), ...['IRCTC E TICKETING',
    'BHARAT PETROLEUM CORPORATION', 'Hindustan Petroleum', 'INDIAN OIL CORPORATION', 'BANGALORE ELECTRICITY SUPPLY COMPANY',
    'MSEDCL', 'BSES RAJDHANI POWER', 'SBI CARDS AND PAYMENT SERVICES', 'JIO MART', 'BOOKMYSHOW',
    'ORAVEL STAYS PRIVATE LIMITED', 'KFC'].map(row)]);
  // card bills are hidden, not a named bill (E1r policy d): SBI Cards keeps its own name and never shows
  assert.deepStrictEqual(t.map((x) => x.name), ['IRCTC', 'BPCL', 'HPCL', 'IOCL', 'BESCOM', 'MSEDCL', 'BSES', 'SBI CARDS AND PAYMENT SERVICES',
    'JioMart', 'BookMyShow', 'OYO', 'KFC']);
  const st = buildStats(t);
  assert.deepStrictEqual([st.people, st.topPerson, st.topSpend.person], [0, null, false]);
});

// ---------- buildStats ----------
// Txn.brand as the parser would set it: the name is a brand's display name and its own pattern matches it ("Swiggy", not "Titan")
const brandCache = {};
const branded = (name) => brandCache[name] ?? (brandCache[name] = (() => {
  const t = parseLines([PHONEPE_HEAD, T('Sep 25, 2026', '06:33 PM', `Paid to ${name}`, 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '1')])[0];
  return !!t && !!t.brand && t.name === name;
})());
const tx = (when, amount, name, kind = null, dir = 'out') => {
  const [y, mo, d, h, mi] = when.split(/\D/).map(Number);
  const t = { date: new Date(y, mo - 1, d, h, mi), hour: h, amount, dir, name, kind };
  if (branded(name)) t.brand = true;
  return t;
};

test('buildStats: null without outgoing payments', () => {
  assert.strictEqual(buildStats([]), null);
  assert.strictEqual(buildStats([tx('2026-01-01 10:00', 500, 'RAHUL S', null, 'in')]), null);
});

const YEAR = [
  tx('2025-12-31 23:00', 999, 'Swiggy', 'food'), // previous year: ignored
  tx('2026-01-05 08:10', 15, 'RAMESH KUMAR'), // chaiwala, 4 times
  tx('2026-02-05 08:12', 15, 'RAMESH KUMAR'),
  tx('2026-03-05 08:15', 20, 'RAMESH KUMAR'),
  tx('2026-04-05 08:11', 15, 'Ramesh  Kumar'), // case/space variant groups with the rest
  tx('2026-03-01 10:00', 25000, 'PRIYA SHARMA'), // rent to a person: never topSpend or biggest
  tx('2026-04-01 10:00', 25000, 'PRIYA SHARMA'),
  tx('2026-05-10 22:30', 450, 'Swiggy', 'food'), // late
  tx('2026-05-11 03:59', 300, 'Zepto', 'quick'), // late (last minute of the window)
  tx('2026-05-12 04:00', 200, 'Zepto', 'quick'), // not late
  tx('2026-05-13 21:59', 600, 'Swiggy', 'food'), // not late
  tx('2026-06-01 23:30', 900, 'Uber', 'ride'), // late, but not food/quick
  tx('2026-07-01 12:00', 800, 'SHARMA KIRANA STORE'),
  tx('2026-07-02 12:00', 5000, 'Velmurugan P', null, 'in'), // incoming: ignored
];
const YEAR_STATS = {
  year: 2026,
  count: 12,
  total: 53315,
  topSpend: { name: 'Swiggy', amt: 1050, count: 2, kind: 'food', person: false, known: true },
  topPerson: { name: 'RAMESH', amt: 65, count: 4 },
  peakHour: 10,
  //       0  1  2  3    4    5  6  7  8   9  10     11 12   13 14 15 16 17 18 19 20 21   22   23
  hourly: [0, 0, 0, 300, 200, 0, 0, 0, 65, 0, 50000, 0, 800, 0, 0, 0, 0, 0, 0, 0, 0, 600, 450, 900],
  late: { amt: 750, count: 2, food: 450, quick: 300 },
  biggest: { name: 'Uber', amount: 900, date: new Date(2026, 5, 1, 23, 30), known: true }, // rent to PRIYA is a person: never shown
  first: { hour: 8, min: 10, name: 'RAMESH', known: false, person: true },
  //        Sun Mon Tue Wed Thu Fri Sat   (1 Jan 2026 is a Thursday)
  weekday: [3, 3, 1, 3, 2, 0, 0],
  kinds: { food: 2, quick: 2, shop: 0, ride: 1, travel: 0, sub: 0, bill: 0, rent: 0, person: 6, other: 1 }, // other: the kirana store
  median: 375, // 12 amounts: the middle two are 300 and 450
  //        Jan Feb Mar    Apr    May   Jun  Jul  Aug-Dec
  monthly: [15, 15, 25020, 25015, 1550, 900, 800, 0, 0, 0, 0, 0],
  trends: [{ subject: 'people', dir: 'down', change: -0.5 }], // 4 payments to people in Jan-Mar, 2 in Apr-Jun; other subjects have < 6
  type: { clock: 'day', rhythm: 'bursty', circle: 'people', ticket: 'bada', code: 'day-bursty-people-bada' }, // peak 10 AM, 4-day streak, 6/12 to people
  flavor: 'food',
  badges: [], // under 20 payments: no badges
  streak: { days: 4, from: new Date(2026, 4, 10), to: new Date(2026, 4, 13) },
  deliveryBreak: null, // only 4 food/quick orders
  people: 2, // RAMESH KUMAR (two spellings) and PRIYA SHARMA
  firstDate: new Date(2026, 0, 5, 8, 10),
  lastDate: new Date(2026, 6, 1, 12, 0),
  impulse: 1550,
  impulseCount: 4,
};

test('buildStats: latest year only, businesses-only topSpend, most-frequent person, first names, late window, impulse', () => {
  assert.deepStrictEqual(buildStats(YEAR), YEAR_STATS);
});

test('buildStats: reverse-chronological input gives the same stats', () => {
  assert.deepStrictEqual(buildStats([...YEAR].reverse()), YEAR_STATS);
});

test('dedupe only on equal UPI ref: an app and a bank copy of one payment count once (timed copy kept); same-minute payments with other or no refs all count', () => {
  const row = (utr) => T('Sep 01, 2026', '09:15 PM', 'Paid to SWIGGY', 'T2609012115xxx', utr, 'DEBIT', 'Paid by XXXX1234', '380');
  const app = parseLines([PHONEPE_HEAD, row('412345678901'), row('412345678902'), row(''), row('')]);
  assert.deepStrictEqual(app.map((t) => t.ref), ['412345678901', '412345678902', null, null]);
  // the shape a bank statement row will have (E1c): no time, value date, same UTR
  const bank = { date: new Date(2026, 8, 1), hour: null, amount: 380, dir: 'out', name: 'SWIGGY', kind: 'food', ref: '412345678901' };
  for (const list of [[bank, ...app], [...app, bank]]) {
    const st = buildStats(list);
    assert.deepStrictEqual([st.count, st.total, st.hourly[21]], [4, 1520, 1520]);
  }
});

test('ref: the 12-digit UPI reference from PhonePe PDF UTR, Google Pay UPI Transaction ID and Paytm UPI Ref No.; masked refs are null', () => {
  const refs = (lines) => parseLines(lines).map((t) => t.ref);
  assert.deepStrictEqual(refs(['Sep 30, 2026 Paid to SWIGGY DEBIT ₹101', '07:26 pm Transaction ID T2609301926491470595875',
    'UTR No. 412345678901', 'Paid by XXXX2090', 'Sep 29, 2026 Paid to ZEPTO DEBIT ₹99', '07:26 pm UTR No. 4118xxxxxxxx']), ['412345678901', null]);
  assert.deepStrictEqual(refs(['03 May, 2026 Paid to Selva Mani ₹100', '10:49 AM UPI Transaction ID: 612375013035', 'Paid by State Bank of India 9998']), ['612375013035']);
  assert.deepStrictEqual(refs([T('Date', 'Time', 'Transaction Details', 'Your Account', 'Amount', 'UPI Ref No.'),
    T('08/07/2025', '13:48:35', 'Paid to Lava M*** G***', 'Bank Of Baroda - 63', '-22.00', '687489012345')]), ['687489012345']);
});

test('P4: masked-account payments count but name no card; a masked last-4 matching an own account in the input is a self-transfer', () => {
  const pdf = [
    'Sep 3, 2026 Paid to XXXXXX5678 DEBIT ₹25,000', // someone else's account: spending, unnamed
    '08:00 am Transaction ID T2609030800xxxxxxxxxxx',
    'Paid by XXXX2090',
    'Sep 4, 2026 Paid to XXXXXXXX2090 DEBIT ₹10,000', // own account (its "Paid by" line)
    '09:00 am Transaction ID T2609040900xxxxxxxxxxx',
    'Paid by XXXX2090',
    'Sep 5, 2026 Paid to ******7512 DEBIT ₹9,000', // own account, seen only on a "Debited from" line
    '10:00 am Transaction ID T2609051000xxxxxxxxxxx',
    'Debited from XX7512',
    'Sep 6, 2026 Paid to SWIGGY DEBIT ₹300',
    '11:00 pm Transaction ID T2609062300xxxxxxxxxxx',
    'Paid by XXXX2090',
  ];
  const txns = parseLines(pdf);
  assert.deepStrictEqual(txns.map((t) => [t.name, t.amount]), [['XXXXXX5678', 25000], ['Swiggy', 300]]);
  const st = buildStats(txns);
  assert.deepStrictEqual([st.count, st.total, st.topSpend.name, st.biggest.name, st.topPerson, st.people, st.first],
    [2, 25300, 'Swiggy', 'Swiggy', null, 0, { hour: 8, min: 0, name: null, known: false, person: false }]);
  // older PhonePe CSV: the instrument cell is a bare "XXXXXX7512"
  const csv = [PHONEPE_HEAD,
    T('2025-01-05', '08:56', 'Paid to XXXXXXXX7512', 'T1', '5005xxxx', 'Debit', 'XXXXXX7512', '6514.00'),
    T('2025-01-06', '08:56', 'Paid to 9876543210', 'T2', '5005xxxx', 'Debit', 'XXXXXX7512', '700.00')]; // digits only: unnamed
  assert.deepStrictEqual(parseLines(csv).map((t) => [t.name, t.amount]), [['9876543210', 700]]);
  assert.strictEqual(buildStats(parseLines(csv)).topSpend, null);
});

test('names: consumer numbers (6+ digits) are cut from payee names', () => {
  const t = parseLines([PHONEPE_HEAD, T('Sep 25, 2026', '06:33 PM', 'Bill payment for BESCOM 12345678901', 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '1450')]);
  assert.deepStrictEqual(t.map((x) => [x.name, x.kind]), [['BESCOM', 'bill']]);
});

const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));

const at = (d, hm) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${hm}`;
const at2 = (d) => at(d, '10:00');

test('spending type: each trait\'s cut-off at its boundary (16 types)', () => {
  const at = (h) => buildStats([tx(`2026-03-03 ${String(h).padStart(2, '0')}:30`, 300, 'Swiggy', 'food')]).type.clock;
  assert.deepStrictEqual([5, 6, 17, 18, 23].map(at), ['night', 'day', 'day', 'night', 'night']); // day is 6 AM to 5:59 PM
  const bankOnly = buildStats([{ date: new Date(2026, 2, 3), hour: null, amount: 300, dir: 'out', name: 'Swiggy', kind: 'food', ref: null }]);
  assert.strictEqual(bankOnly.type.clock, 'day'); // no hours (bank statement): day
  const run = (n) => buildStats(times(n, (i) => tx(at2(new Date(2026, 0, 1 + i)), 300, 'Swiggy', 'food'))).type.rhythm;
  assert.deepStrictEqual([run(13), run(14)], ['bursty', 'steady']); // 14 days in a row
  const mix = (people, biz) => buildStats([...times(people, (i) => tx(`2026-01-0${i + 1} 10:00`, 300, 'RAMESH KUMAR')),
    ...times(biz, (i) => tx(`2026-02-0${i + 1} 10:00`, 300, 'Swiggy', 'food'))]).type.circle;
  assert.deepStrictEqual([mix(2, 2), mix(1, 2)], ['people', 'brands']); // half or more of payments to people
  const med = (amts) => { const st = buildStats(amts.map((a, i) => tx(`2026-01-0${i + 1} 10:00`, a, 'Swiggy', 'food'))); return [st.median, st.type.ticket]; };
  assert.deepStrictEqual([med([100, 149.99, 200]), med([100, 150, 200]), med([100, 200])], [[149.99, 'chhutta'], [150, 'bada'], [150, 'bada']]);
  const st = buildStats([tx('2026-01-01 22:30', 60, 'RAMESH KUMAR')]);
  assert.deepStrictEqual([st.type.code, st.flavor], ['night-bursty-people-chhutta', 'person']); // all-person year
  assert.strictEqual(buildStats([tx('2026-01-01 10:00', 900, 'Apollo Pharmacy')]).flavor, null); // no topSpend
});

test('the two demo samples land on different spending types: night-leaning vs day-leaning', () => {
  assert.deepStrictEqual([SAMPLE_STATS.type.code, SAMPLE_STATS.flavor], ['night-steady-brands-chhutta', 'food']);
  assert.deepStrictEqual([SAMPLE_STATS_ALT.type.code, SAMPLE_STATS_ALT.flavor], ['day-steady-brands-bada', 'ride']);
  for (const x of [SAMPLE_STATS, SAMPLE_STATS_ALT]) {
    const t = x.type;
    assert.strictEqual(t.code, [t.clock, t.rhythm, t.circle, t.ticket].join('-'));
    assert.strictEqual(t.ticket, x.median < 150 ? 'chhutta' : 'bada');
    assert.strictEqual(t.circle, x.kinds.person / x.count >= 0.5 ? 'people' : 'brands');
  }
});

test('streak and deliveryBreak: longest run of payment days (across a month end), longest gap between food/quick orders', () => {
  const orders = ['01-01', '01-02', '01-03', '01-29', '01-30', '01-31', '02-01', '02-02', '03-15', '03-16']
    .map((md) => tx(`2026-${md} 20:00`, 300, 'Swiggy', 'food'));
  const list = [...orders, tx('2026-01-30 09:00', 40, 'RAMESH KUMAR'),
    tx('2026-02-03 18:00', 300, 'SHARMA KIRANA STORE'), tx('2026-02-04 18:00', 300, 'SHARMA KIRANA STORE')];
  const s = buildStats(list);
  assert.deepStrictEqual(s.streak, { days: 7, from: new Date(2026, 0, 29), to: new Date(2026, 1, 4) });
  assert.strictEqual(s.deliveryBreak, 41); // 2 Feb -> 15 Mar
  assert.deepStrictEqual(s.first, { hour: 20, min: 0, name: 'Swiggy', known: true, person: false });
  assert.strictEqual(buildStats(list.slice(1)).deliveryBreak, null); // 9 orders: too few to call it a break
});

const SENSITIVE = ['Apollo Hospitals Enterprise', 'Apollo Pharmacy', 'Tata 1mg', 'PharmEasy', 'Dr Lal PathLabs', 'Thyrocare Diagnostics',
  'Smile Dental Clinic', 'Star Health Insurance', 'Bajaj Finance EMI', 'KreditBee', 'Home Credit India', 'Dream11', 'MPL',
  'RummyCircle', 'PokerBaazi', 'Bet365', 'Tinder', 'Bumble', 'Hinge', 'Royal Wines', 'Toit Brewpub', 'The Irish Bar'];
const LOOKALIKES = ['Barbeque Nation Hospitality Ltd', 'Premium Bakers', 'Simple Mart', 'Better Coffee Store', 'Republic Cafe', 'Zanzibar Traders'];
test('spotlight exclusion: sensitive merchants never become topSpend, biggest or topPerson; look-alikes still can', () => {
  for (const name of SENSITIVE) {
    const s = buildStats([tx('2026-01-01 10:00', 50000, name), tx('2026-01-02 10:00', 300, 'Swiggy', 'food'), tx('2026-01-03 10:00', 15, 'RAMESH KUMAR')]);
    assert.deepStrictEqual([s.topSpend.name, s.biggest.name, s.topPerson.name, s.people], ['Swiggy', 'Swiggy', 'RAMESH', 1], name);
  }
  for (const name of LOOKALIKES) {
    const s = buildStats([tx('2026-01-01 10:00', 50000, name, 'shop'), tx('2026-01-02 10:00', 300, 'Swiggy', 'food')]);
    assert.deepStrictEqual([s.topSpend.name, s.biggest.name], [name, name], name);
  }
  const only = buildStats([tx('2026-01-01 10:00', 900, 'Apollo Pharmacy')]);
  assert.deepStrictEqual([only.topSpend, only.biggest], [null, null]); // nothing safe to show: card 3 and 8 skip
  // a sensitive first payment keeps its hour but loses its name; no later payment is swapped in
  assert.deepStrictEqual(buildStats([tx('2026-01-01 08:12', 500, 'Apollo Pharmacy'), tx('2026-01-02 09:00', 300, 'Swiggy', 'food')]).first,
    { hour: 8, min: 12, name: null, known: false, person: false });
});

test('privacy: people cut to first name (honorifics dropped), businesses whole; all-person year still has a topSpend', () => {
  const s = buildStats([
    tx('2026-01-01 10:00', 42000, 'Sharma Properties'),
    tx('2026-01-02 10:00', 500, 'Mr RAHUL SINGH'),
  ]);
  assert.deepStrictEqual(s.biggest, { name: 'Sharma Properties', amount: 42000, date: new Date(2026, 0, 1, 10, 0), known: false }); // not from the brand map
  assert.deepStrictEqual(s.topPerson, { name: 'RAHUL', amt: 500, count: 1 });
  const people = buildStats([tx('2026-01-01 10:00', 25000, 'PRIYA SHARMA'), tx('2026-01-02 10:00', 15, 'RAMESH KUMAR')]);
  assert.deepStrictEqual(people.topSpend, { name: 'PRIYA', amt: 25000, count: 1, kind: null, person: true, known: false });
  assert.strictEqual(people.biggest, null);
  assert.ok(!JSON.stringify(people).includes('SHARMA') && !JSON.stringify(people).includes('KUMAR'));
});

test('SAMPLE_STATS_ALT is a consistent Daily Commuter year: Uber on top, 8 AM peak, long streak, few late nights', () => {
  const s = SAMPLE_STATS_ALT;
  assert.deepStrictEqual([s.topSpend.name, s.topSpend.kind, s.peakHour], ['Uber', 'ride', 8]);
  assert.ok(s.streak.days >= 30 && s.late.count < 3 && s.late.count < SAMPLE_STATS.late.count);
  assert.strictEqual(Math.round((s.streak.to - s.streak.from) / 864e5) + 1, s.streak.days);
  assert.strictEqual(s.hourly.reduce((a, b) => a + b), s.total);
  assert.strictEqual(s.hourly.indexOf(Math.max(...s.hourly)), s.peakHour);
  assert.strictEqual(s.weekday.reduce((a, b) => a + b), s.count);
  assert.strictEqual(Object.values(s.kinds).reduce((a, b) => a + b), s.count);
  assert.strictEqual(s.kinds.food + s.kinds.quick, s.impulseCount);
  assert.ok(s.kinds.ride >= s.topSpend.count && s.first.min === s.firstDate.getMinutes());
});

test('SAMPLE_STATS has exactly the keys buildStats returns', () => {
  const keys = (o) => Object.keys(o).sort().map((k) => (o[k] && o[k].constructor === Object ? k + '{' + keys(o[k]) + '}' : k)).join();
  assert.strictEqual(keys(SAMPLE_STATS), keys(buildStats(YEAR)));
  assert.strictEqual(keys(SAMPLE_STATS_ALT), keys(buildStats(YEAR)));
});

test('rent: a landlord paid monthly is rent, never spotlighted, still counted', () => {
  const st = buildStats([
    tx('2026-01-05 10:00', 15000, 'RAMESH KUMAR'), tx('2026-02-05 10:00', 15000, 'RAMESH KUMAR'),
    tx('2026-03-06 10:00', 15500, 'RAMESH KUMAR'), tx('2026-04-05 23:10', 14000, 'RAMESH KUMAR'), // within ±15%
    ...times(3, (i) => tx(`2026-05-0${i + 1} 08:00`, 15, 'RAVI SHANKAR')),
  ]);
  assert.deepStrictEqual([st.count, st.total, st.kinds.rent, st.kinds.person, st.people], [7, 59545, 4, 3, 1]);
  assert.deepStrictEqual([st.topSpend.name, st.topSpend.person, st.flavor, st.biggest, st.first.name], ['RAVI', true, 'person', null, null]);
});

test('rent: a "Kitchen PG" business paid monthly is rent, not food; a NoBroker or RentPay narration is rent at once', () => {
  const row = (d, who, amt, tm = '10:00 AM') => T(d, tm, 'Paid to ' + who, 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', amt);
  const txns = parseLines([PHONEPE_HEAD,
    row('Jan 03, 2026', 'SAI KITCHEN PG', '9500'), row('Feb 03, 2026', 'SAI KITCHEN PG', '9500'), row('Mar 04, 2026', 'SAI KITCHEN PG', '10000', '11:30 PM'),
    row('Apr 10, 2026', 'NoBroker Technologies Solutions', '25000'), row('Apr 11, 2026', 'CRED RentPay', '18000'),
    row('Apr 12, 2026', 'KFC', '400', '11:15 PM')]);
  assert.deepStrictEqual(txns.slice(3, 5).map((t) => [t.name, t.kind]), [['NoBroker', 'rent'], ['RentPay', 'rent']]);
  const st = buildStats(txns);
  assert.deepStrictEqual([st.kinds.rent, st.kinds.food, st.impulse, st.late.count, st.topSpend.name, st.biggest.name, st.flavor],
    [5, 1, 400, 1, 'KFC', 'KFC', 'food']); // the 11:30 PM PG payment is not a late-night order
});

test('rent: a real cafe paid small amounts stays food; a "sweets" payee with large payments is not food; a monthly bill brand stays a bill', () => {
  const st = buildStats([
    ...times(4, (i) => tx(`2026-0${i + 1}-10 17:00`, 250, 'BLUE DOOR CAFE', 'food')), // monthly but small
    ...times(2, (i) => tx(`2026-06-0${i + 1} 12:00`, 2400, 'ROYAL SWEETS CATERERS', 'food')), // median ₹2,400
    ...times(3, (i) => tx(`2026-0${i + 1}-20 09:00`, 3500, 'BESCOM', 'bill')), // monthly, large, but a named bill brand
  ]);
  assert.deepStrictEqual([st.kinds.food, st.kinds.rent, st.kinds.bill, st.impulse], [4, 0, 3, 1000]);
});

test('trends: the last 3 complete months against the 3 before; guards, rent and sensitive payees excluded', () => {
  const wd = (m, k) => { const out = []; for (let d = 1; out.length <= k; d++) { const x = new Date(2026, m, d); if (x.getDay() % 6) out.push(x); } return out[k]; };
  const per = (m, n, amt, name, kind = null) => times(n, (i) => tx(at(wd(m, i), '13:00'), amt, name, kind));
  const list = [];
  for (const m of [5, 6, 7]) list.push(...per(m, 3, 300, 'Swiggy', 'food'), ...per(m, 6, 150, 'Uber', 'ride'), ...per(m, 2, 900, 'Amazon', 'shop'));
  for (const m of [8, 9, 10]) list.push(...per(m, 6, 300, 'Swiggy', 'food'), ...per(m, 3, 150, 'Uber', 'ride'), ...per(m, 2, 900, 'Amazon', 'shop'),
    ...per(m, 3, 80, 'Apollo Pharmacy')); // sensitive, under ₹100: never a "chhutta" subject
  for (const m of [5, 6, 7, 8, 9, 10]) list.push(...per(m, 1, 12000, 'MEENA IYER')); // rent: never a subject
  list.push(tx('2026-07-14 13:00', 500, 'Airtel', 'bill'), tx('2026-10-14 13:00', 500, 'Airtel', 'bill'), // 2 bills: under the guard
    tx('2026-12-03 13:00', 300, 'Swiggy', 'food')); // December is incomplete, so September-November is the recent window
  const st = buildStats(list);
  assert.deepStrictEqual(st.trends, [
    { subject: 'food', dir: 'up', change: 1 }, // 9 -> 18
    { subject: 'ride', dir: 'down', change: -0.5 }, // 18 -> 9
    { subject: 'shop', dir: 'flat', change: 0 }, // 6 -> 6
  ]);
  assert.strictEqual(st.monthly.reduce((a, b) => a + b), st.total);
  // data that starts inside the 6-month window gives no trends (a half-empty earlier window isn't growth)
  assert.deepStrictEqual(buildStats(list.filter((t) => t.date.getMonth() >= 7)).trends, []);
});

// ---------- Q3 hardening (E1j) ----------
test('Q3: OPENING BALANCE seeds the balance chain (first row direction) and never becomes a row', () => {
  assert.deepStrictEqual(bank([
    'Axis Bank', 'Tran Date Chq No Particulars Debit Credit Balance Init.',
    '01-02-2026 OPENING BALANCE 373433.50',
    '01-02-2026 UPI/P2A/297958553328/RAJU PAN/UPI/UTIB 96690.00 470123.50 3693',
    '04-02-2026 UPI/P2A/900521239492/NEW INDIA/UPI/UTIB 2946.48 467177.02 3693',
  ]).map((t) => [t[4], t[5]]), [[96690, 'in'], [2946.48, 'out']]);
  assert.deepStrictEqual(bank([ // ICICI, narration above the row line: the opening balance is not a payment
    'DETAILED STATEMENT', '04-11-2025 OPENING BALANCE 166135.50',
    'UPI/MOHIT JAIN/merchant@paytm/Sent using/', '1 04.11.2025 1,52,933.00 13,202.50', 'State Bank/603538370502/IBL198626869abc/',
    '2 04.11.2025 1,712.00 14,914.50', 'NEFT-HDFCN300070212-SALARY',
  ]).map((t) => [t[4], t[5], t[6], t[8]]), [[152933, 'out', 'MOHIT JAIN', '603538370502']]);
});

test('Q3: HDFC fixed-width wraps that split the VPA or the rrn are joined back without a space', () => {
  assert.deepStrictEqual(bank([
    'HDFC BANK Ltd. Statement of account', '03-09-2025 OPENING BALANCE 153338.50',
    '03/09/25 UPI-NEW INDIA-kirana@o', 'ksbi-ICIC0001234-68031', '2288889-NA 0006803420803434 03/09/25 2,810.00 1,56,148.50',
    '06/09/25 UPI-HARPREET-q12345678', '@ybl-ICIC0001234-87053', '1518111-NA 0008705585200429 06/09/25 1,494.17 1,54,654.33',
  ]).map((t) => [t[4], t[5], t[6], t[8]]), [[2810, 'in', 'NEW INDIA', '680312288889'], [1494.17, 'out', 'HARPREET', '870531518111']]);
});

test('Q3: non-Latin and accented payee names survive', () => {
  const txns = parseLines([PHONEPE_HEAD, ...['श्री गणेश', 'Cafe Zoë', 'Ramesh गुप्ता'].map((n, i) =>
    T(`Sep 2${i}, 2026`, '06:33 PM', 'Paid to ' + n, 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '100'))]);
  assert.deepStrictEqual(txns.map((t) => t.name), ['श्री गणेश', 'Cafe Zoë', 'Ramesh गुप्ता']);
  assert.strictEqual(buildStats(txns).people, 2);
});

test('Q3: PhonePe PDF: a page footer inside a row is dropped; "A-1" in a name is not a sign; DTH recharges count', () => {
  assert.deepStrictEqual(parseLines(['Oct 24, 2026 Payment to Ravi Kumar 71,889.05', 'Page 1 of 10',
    'This is a system generated statement. For any queries, contact us.', '06:33 pm Transaction ID T2610241833xxxx', 'UTR No. 612345678990',
  ]).map((t) => [t.amount, t.name, t.ref]), [[71889.05, 'Ravi Kumar', '612345678990']]);
  assert.deepStrictEqual(parseLines(['May 24, 2026 Paid to A-1 Tailors 22,812.38 11:58 PM Transaction ID T2605242358970242 UTR No. 612665437075 Paid by XXXX9641'])
    .map((t) => [t.amount, t.dir, t.name]), [[22812.38, 'out', 'A-1 Tailors']]);
  assert.deepStrictEqual(parseLines([PHONEPE_HEAD, T('Sep 25, 2026', '06:33 PM', 'DTH recharged 1234567890', 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '399')])
    .map((t) => [t.name, t.kind]), [['DTH recharge', 'bill']]);
});

test('Q3: more holder headers drop self-transfers: ICICI "(INR) - NAME", "Name :- NAME", "Customer Name NAME", a label after the name', () => {
  const run = (head) => bank([head, '01-02-2026 OPENING BALANCE 10000.00',
    '02-02-2026 UPI/DR/612345678995/TEST HOLDER/SBIN/x@oksbi/Payment 500.00 9500.00',
    '03-02-2026 UPI/DR/612345678996/RAVI KUMAR/SBIN/r@oksbi/Payment 100.00 9400.00']).map((t) => t[6]);
  for (const head of ['Account Number XXXXXXXX1234 (INR) - TEST HOLDER', 'Name :- TEST HOLDER', 'Customer Name TEST HOLDER',
    'Name : TEST HOLDER Customer/CIF No : 123456789']) assert.deepStrictEqual(run(head), ['RAVI KUMAR'], head);
});

test('Q3: Kotak real layout: a serial before "dd Mon yyyy", the UPI-<ref> column, a name wrapped onto the next line', () => {
  assert.deepStrictEqual(bank([
    '- - Opening Balance - - - 1,000.00',
    '1 05 Apr 2026 UPI/RAMESH UPI-509012345678 99.00 901.00', 'KUMAR/612345679001/Payment note',
    '2 06 Apr 2026 UPI/SHARMA STORES/612345679002/NA UPI-509012345679 450.00 451.00',
  ]).map((t) => [t[1], t[2], t[4], t[5], t[6], t[8]]), [[4, 5, 99, 'out', 'RAMESH KUMAR', '612345679001'], [4, 6, 450, 'out', 'SHARMA STORES', '612345679002']]);
});

test('Q3: Union real layout: a letter-led txn id before dd/mm/yyyy, the bank and VPA on the next line', () => {
  assert.deepStrictEqual(bank([
    'DETAILS OF STATEMENT', 'Name : TEST HOLDER Customer/CIF ID : 123456789', 'Tran Id Tran Date Remarks Amount (Rs.) Balance (Rs.)',
    'A12345678 05/04/2026 UPIAR/612345679010/DR/Ramesh Kumar 250.00 (Dr) 9750.00', '/SBIN/9876543210@ybl',
    'A12345679 06/04/2026 UPIAB/612345679011/CR/Priya S 1000.00 (Cr) 10750.00', '/HDFC/priya@okhdfc',
    'A12345680 07/04/2026 UPIAR/612345679012/DR/TEST HOLDER 2000.00 (Dr) 8750.00', '/HDFC/test@okhdfc',
  ]).map((t) => [t[2], t[4], t[5], t[6], t[8]]), [[5, 250, 'out', 'Ramesh Kumar', '612345679010'], [6, 1000, 'in', 'Priya S', '612345679011']]);
});

test('Q3 rent precision: one payment a month, most of the payee\'s months; never suppliers, varying family transfers, EMIs, salaries or tuition', () => {
  const mo = (m, d = 3) => `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')} 10:00`;
  const landlord = times(12, (i) => tx(mo(i + 1), 18000 + (i % 3 - 1) * 500, 'SURESH REDDY'));
  const supplier = times(36, (i) => tx(mo(Math.floor(i / 3) + 1, 3 + (i % 3) * 9), 7000 + (i % 2) * 400, 'GUPTA WHOLESALE')); // 3 a month
  const family = [...times(4, (i) => tx(mo(i + 1, 10), 4000, 'ANJALI NAIR')), ...times(8, (i) => tx(mo(i + 5, 10), 800 + i * 900, 'ANJALI NAIR'))]; // similar only 4 of 12 months
  const emi = times(6, (i) => tx(mo(i + 1, 5), 12500, 'BAJAJ FIN EMI'));
  const tuition = times(6, (i) => tx(mo(i + 1, 7), 6000, 'BRIGHT TUITION CLASSES'));
  const salary = times(6, (i) => tx(mo(i + 1, 1), 9000, 'MAID SALARY SUNITA'));
  const st = buildStats([...landlord, ...supplier, ...family, ...emi, ...tuition, ...salary]);
  assert.strictEqual(st.kinds.rent, 12); // only the landlord
});

test('Q3 merchants: business words, category hints, a brand from the VPA, P2M and merchant-QR VPAs are businesses, not people', () => {
  const row = (who) => T('Sep 25, 2026', '06:33 PM', 'Paid to ' + who, 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '500');
  const got = parseLines([PHONEPE_HEAD, ...['Kaveri Sports', 'Tata Power', 'Bharat Gas', 'Mahalaxmi Wholesale', 'Namma Metro Rail', 'Raju Tea Stall', 'Ravi Kumar']
    .map(row)]);
  const st = buildStats(got);
  assert.deepStrictEqual([st.people, st.kinds.bill, st.kinds.ride, st.kinds.food], [1, 2, 1, 1]); // only Ravi Kumar is a person
  // banks: a truncated name gets its brand from the VPA's start; "rahul.ola@ybl" is still a person
  assert.deepStrictEqual(bank([
    '01/04/2026 500.00 DR 9500.00 UPI/DR/612345679101/DECATHLO/YESB/decathlon@icici',
    '02/04/2026 300.00 DR 9200.00 UPI/DR/612345679102/RAHUL SHAR/YESB/rahul.ola@ybl',
  ]).map((t) => [t[6], t[7]]), [['Decathlon', 'shop'], ['RAHUL SHAR', null]]);
  // Axis P2M and a PhonePe merchant QR mark a business even with a person-like name
  const axis = parseLines(['02-04-2026 UPI/P2M/612345679103/SURESH KUMAR/Payment/UTIB 120.00 9880.00 3693',
    '03-04-2026 UPI/P2A/612345679104/SURESH KUMAR/Payment/UTIB 80.00 9800.00 3693']);
  const hdfc = parseLines(['04/04/26 UPI-MEENA DEVI-q123456789@ybl-YESB0000001-612345679105-PAYMENT 0006123456791050 04/04/26 60.00 9,740.00']);
  const sa = buildStats([...axis, ...hdfc]);
  assert.deepStrictEqual([sa.people, sa.topPerson.count, sa.topSpend.person], [1, 1, false]); // the P2A row is the only person
  // sensitive names cut short by the bank stay off cards
  assert.strictEqual(buildStats([tx('2026-01-01 10:00', 900, 'APOLLO HOS'), tx('2026-01-02 10:00', 700, 'BAJAJ FIN')]).topSpend, null);
});

test('Q4: the sensitive list covers health chains and platforms, diagnostics, insurance, loans and BNPL, betting, dating and liquor; look-alikes stay visible', () => {
  const st = (name) => buildStats([tx('2026-01-01 10:00', 50000, name), tx('2026-01-02 10:00', 300, 'Swiggy', 'food')]);
  const hidden = (name) => { const x = st(name); return x.biggest.name !== name && x.people === 0; }; // not spotlit, and not read as a person either
  const sensitive = ['Fortis Healthcare', 'Manipal Hospitals', 'Max Healthcare', 'Medanta', 'Narayana Health', 'Aster CMI', 'Cloudnine Hospital', 'KIMS',
    'Practo Technologies', 'Truemeds', 'MediBuddy', 'Metropolis Healthcare', 'Redcliffe Labs', 'City Path Lab', 'Sai Medical Stores', 'Family Health Centre',
    'Care Health Insurance', 'ACKO General', 'Go Digit General', 'PolicyBazaar', 'HDFC Ergo', 'Navi Finserv', 'Slice Card', 'LazyPay', 'Simpl Pay', 'Fibe',
    'Kissht', 'CASHe', 'Bajaj Finserv', 'WinZO Games', 'A23 Rummy', 'Aisle Network', 'TrulyMadly', 'Kingfisher Beer Theka', 'Royal Spirits'];
  for (const n of sensitive) assert.ok(hidden(n), n);
  const visible = ['Barbeque Nation Hospitality Ltd', 'Glow Haircare Salon', 'Brahmin Coffee Bar', 'Fresh Juice Bar', 'Car Care Centre',
    'Navi Mumbai Sweets', 'Pizza Slice Cafe', 'Metro Cash and Carry', 'Hotel Annapoorna'];
  for (const n of visible) assert.ok(!hidden(n), n);
});

test('Q4: topSpend.known and biggest.known are true only for names from the brand map', () => {
  const st = buildStats([tx('2026-01-01 10:00', 900, 'Swiggy', 'food'), tx('2026-01-02 10:00', 2500, 'KRISHNA TEXTILES')]);
  assert.deepStrictEqual([st.topSpend.name, st.topSpend.known, st.biggest.name, st.biggest.known], ['KRISHNA TEXTILES', false, 'KRISHNA TEXTILES', false]);
  const br = buildStats([tx('2026-01-01 10:00', 900, 'Swiggy', 'food')]);
  assert.deepStrictEqual([br.topSpend.known, br.biggest.known], [true, true]);
});

test('Q4 honest merchant cues for unseen names: camelCase brands, "-wala" shops, trade words, and word stems in a bank VPA', () => {
  const row = (who) => T('Sep 25, 2026', '06:33 PM', 'Paid to ' + who, 'T1', 'U', 'DEBIT', 'Paid by XXXX1234', '500');
  const got = parseLines([PHONEPE_HEAD, ...['ShelfHive', 'Kulfiwala Corner', 'Annapurna Rasoi', 'Gokul Dairy', 'SkyHigh Airlines', 'TuneBox Music', 'Neha Gupta'].map(row)]);
  const st = buildStats(got);
  assert.deepStrictEqual([st.people, st.kinds.food, st.kinds.quick, st.kinds.travel, st.kinds.sub], [1, 1, 1, 1, 1]); // Neha is the only person
  assert.deepStrictEqual(bank([ // name cut to 10 characters; the VPA keeps the trade
    '01/04/2026 500.00 DR 9500.00 UPI/DR/612345679201/PRAKASH MU/YESB/prakashtiffin@ybl',
    '02/04/2026 300.00 DR 9200.00 UPI/DR/612345679202/RAMESH SHA/YESB/rameshtraders@ybl',
    '03/04/2026 100.00 DR 9100.00 UPI/DR/612345679203/SUNITA RAO/YESB/sunita.rao@ybl',
  ]).map((t) => t[7]), ['food', null, null]);
  const bs = buildStats(parseLines(['01/04/2026 500.00 DR 9500.00 UPI/DR/612345679201/PRAKASH MU/YESB/prakashtiffin@ybl',
    '02/04/2026 300.00 DR 9200.00 UPI/DR/612345679202/RAMESH SHA/YESB/rameshtraders@ybl',
    '03/04/2026 100.00 DR 9100.00 UPI/DR/612345679203/SUNITA RAO/YESB/sunita.rao@ybl']));
  assert.strictEqual(bs.people, 1); // only Sunita
});

test('Q5: food words beat weak sensitive words; a sensitive word in the VPA hides a bank-truncated name; new generic words', () => {
  const st = (name, extra = []) => buildStats([tx('2026-01-01 10:00', 50000, name), tx('2026-01-02 10:00', 300, 'Swiggy', 'food'), ...extra]);
  const hidden = (name) => { const x = st(name); return x.biggest.name !== name && x.people === 0; };
  for (const n of ['Health Juice Corner', 'Wine & Dine Family Restaurant', 'Lab Coffee Roasters', 'Chai Sutta Bar', 'Bar-B-Q Nation']) assert.ok(!hidden(n), n);
  for (const n of ['City Health Clinic', 'Royal Wine Shop', 'Tipsy Tavern', 'Madhushala', 'Sparsh Superspeciality', 'Vision11']) assert.ok(hidden(n), n);
  // SBI cuts names to 8 characters; the VPA still says pharmacy
  const t = parseLines(['3 Apr 2026 3 Apr 2026 TO TRANSFER- 900.00 9,100.00', 'UPI/DR/612345679301/APOLLO P', '/YESB/apollopharmacy@hdfcbank/Pay-',
    '4 Apr 2026 4 Apr 2026 TO TRANSFER- 300.00 8,800.00', 'UPI/DR/612345679302/RAVI KUM', '/YESB/ravi11@okaxis/Pay-']);
  const b = buildStats(t);
  assert.deepStrictEqual([b.topSpend.person, b.topSpend.name, b.biggest, b.people, b.first.name], [true, 'RAVI', null, 1, null]); // "ravi11" stays a person
});

test('Q5/E1m: a one-word name cut at the statement\'s own name width is a business, never a person; cut names can be topSpend (shown as a kind label) but never biggest', () => {
  const row = (d, rrn, who, amt, bal) => [`${d} Apr 2026 ${d} Apr 2026 TO TRANSFER- ${amt} ${bal}`, `UPI/DR/${rrn}/${who}`, '/SBIN/x@oksbi/Pay-'];
  const t = parseLines([...row(3, '612345679311', 'RAMESH K', '40.00', '9,960.00'), ...row(4, '612345679312', 'SURESH P', '60.00', '9,900.00'),
    ...row(5, '612345679313', 'NARAYANA', '5,000.00', '4,900.00'), ...row(6, '612345679314', 'GOPAL RA', '20.00', '4,880.00'),
    ...row(7, '612345679315', 'NARAYANA', '700.00', '4,180.00'), ...row(8, '612345679316', 'RAMESH K', '40.00', '4,140.00')]);
  const st = buildStats(t);
  assert.deepStrictEqual([st.people, st.topPerson.name, st.biggest, st.topSpend.name, st.topSpend.known, st.total, st.count], [3, 'RAMESH', null, 'NARAYANA', false, 5860, 6]);
});

test('first.known and first.person: card 1 names only people and known brands', () => {
  const f = (name, kind = null) => buildStats([tx('2026-01-01 08:05', 100, name, kind), tx('2026-02-01 10:00', 50, 'Swiggy', 'food')]).first;
  assert.deepStrictEqual(f('Swiggy', 'food'), { hour: 8, min: 5, name: 'Swiggy', known: true, person: false });
  assert.deepStrictEqual(f('RAVI KUMAR'), { hour: 8, min: 5, name: 'RAVI', known: false, person: true });
  assert.deepStrictEqual(f('KRISHNA TEXTILES'), { hour: 8, min: 5, name: 'KRISHNA TEXTILES', known: false, person: false }); // unknown business: card 1 skips the name
  assert.deepStrictEqual([SAMPLE_STATS.first.known, SAMPLE_STATS.first.person, SAMPLE_STATS_ALT.first.known, SAMPLE_STATS_ALT.first.person], [false, true, true, false]);
});

test('Q5: a cut sensitive word ("THYROCAR", "HOSPITA") is still sensitive; a cut ordinary name is not', () => {
  const row = (d, rrn, who, amt, bal) => [`${d} Apr 2026 ${d} Apr 2026 TO TRANSFER- ${amt} ${bal}`, `UPI/DR/${rrn}/${who}`, '/SBIN/x@oksbi/Pay-'];
  const t = parseLines([...row(3, '612345679321', 'RAMESH K', '40.00', '9,960.00'), ...row(4, '612345679322', 'SURESH P', '60.00', '9,900.00'),
    ...row(5, '612345679323', 'THYROCAR', '5,000.00', '4,900.00'), ...row(6, '612345679324', 'GOPAL RA', '20.00', '4,880.00'),
    ...row(7, '612345679325', 'SAI HOSP', '3,000.00', '1,880.00'), ...row(8, '612345679326', 'MAHALAXM', '700.00', '1,180.00')]);
  const st = buildStats(t);
  assert.deepStrictEqual([st.biggest, st.topSpend.name, st.people, st.total], [null, 'MAHALAXM', 3, 8820]); // Thyrocare and the hospital stay hidden; cut MAHALAXM is never biggest
  // short cut-offs that merely start a sensitive word stay visible: PNB's 10-character "KOCHI METR", "APPLE MEDI"
  const row10 = (d, rrn, who, amt, bal) => `0${d}/04/2026 ${amt} DR ${bal} UPI/DR/${rrn}/${who}/YESB/x@ybl`;
  const p = buildStats(parseLines([row10(1, '612345679331', 'KOCHI METR', '900.00', '9100.00'), row10(2, '612345679332', 'APPLE MEDI', '500.00', '8600.00'),
    row10(3, '612345679333', 'RAVI KUMAR', '50.00', '8550.00'), row10(4, '612345679334', 'SITA SHARM', '60.00', '8490.00')]));
  assert.strictEqual(p.people, 4); // none hidden as sensitive (a 4-letter cut-off would hide two of them)
});

test('Q5: "APOLLO P" (SBI cut of Apollo Pharmacy) is sensitive; "APOLLO T" (tyres) is not', () => {
  const st = buildStats([tx('2026-01-01 10:00', 900, 'APOLLO P'), tx('2026-01-02 10:00', 800, 'APOLLO T'), tx('2026-01-03 10:00', 50, 'Swiggy', 'food')]);
  assert.deepStrictEqual([st.first.name, st.people, st.topPerson.name], [null, 1, 'APOLLO']); // only the tyres payee is left as a (person-like) name
  const b = buildStats([tx('2026-01-01 10:00', 900, 'BAJAJ FI'), tx('2026-01-02 10:00', 800, 'NAVI FIN'), tx('2026-01-03 10:00', 70, 'BAJAJ AUTO'),
    tx('2026-01-04 10:00', 60, 'NAVI MUMBAI SWEETS'), tx('2026-01-05 10:00', 50, 'RAVI KUMAR')]);
  assert.deepStrictEqual([b.first.name, b.people], [null, 3]); // Bajaj Finance and Navi Finserv cut short stay hidden; Bajaj Auto, Navi Mumbai, Ravi visible
});

test('E1m: multi- and super-speciality hospitals are sensitive in any spelling or cut; "Super Special" shops are not', () => {
  const hidden = (name) => buildStats([tx('2026-01-01 10:00', 5000, name), tx('2026-01-02 10:00', 300, 'Swiggy', 'food')]).first.name === null; // null only when unnamed
  for (const n of ['Sunrise Multispecialty', 'Lotus Super-Specialty Centre', 'GLOBAL MULTI SPECIALIT', 'CITY MULTISPECIA', 'ASHA SUPERSPECIA']) assert.ok(hidden(n), n);
  for (const n of ['Super Special Biryani', 'Super Specials Mart', 'Multi Special Tailors']) assert.ok(!hidden(n), n);
});

test('E1n: one RentMyStay payment is rent from the brand map: counted, never topSpend or biggest', () => {
  const row = (d, rrn, who, vpa, amt, bal) => `0${d}/04/2026 ${amt} DR ${bal} UPI/DR/${rrn}/${who}/YESB/${vpa}`;
  const t = parseLines([row(1, '612345679341', 'RENT MY STAY', 'rentmystay@icici', '18000.00', '32000.00'),
    row(2, '612345679342', 'KRISHNA STORES', 'krishnastores@ybl', '500.00', '31500.00'), row(3, '612345679343', 'SWIGGY', 'swiggy@icici', '300.00', '31200.00')]);
  assert.deepStrictEqual([t[0].name, t[0].kind], ['RentMyStay', 'rent']);
  const st = buildStats(t);
  assert.deepStrictEqual([st.kinds.rent, st.total, st.topSpend.name, st.biggest.name], [1, 18800, 'KRISHNA STORES', 'KRISHNA STORES']);
});

// E1o: PhonePe CSV rows, one per payee, a minute apart from 08:01 so the first row is `first`
const ppRows = (...pays) => parseLines([PHONEPE_HEAD, ...pays.map(([name, amt = 100], i) => T('Sep 25, 2026', `08:${String(i + 1).padStart(2, '0')} AM`, `Paid to ${name}`, `T${i}`, 'U', 'DEBIT', 'Paid by XXXX1234', String(amt)))]);

test('E1o: R5 mislabel fixes, new brands by brand or legal name, and look-alikes left alone', () => {
  const cases = [
    ['NoBrokerHood', 'NoBrokerHood', 'bill'], ['NoBroker Technologies', 'NoBroker', 'rent'], ['Goibibo', 'Goibibo', 'travel'], ['redBus', 'redBus', 'travel'],
    ['JioCinema', 'JioHotstar', 'sub'], ['JioStar India Pvt Ltd', 'JioHotstar', 'sub'], ['MYJIO', 'Jio', 'bill'], ['JIOPREP', 'Jio', 'bill'], ['JioSaavn', 'JioSaavn', 'sub'],
    ['Amazon Fresh', 'Amazon Fresh', 'quick'], ['Amazon Prime', 'Prime Video', 'sub'], ['Amazon Web Services India', 'AWS', 'sub'], ['Amazon Seller Services', 'Amazon', 'shop'],
    ['Flipkart Minutes', 'Flipkart Minutes', 'quick'], ['Dunkin Donuts', "Dunkin'", 'food'], ['Popeyes', 'Popeyes', 'food'], ['Jubilant Foodworks', "Domino's", 'food'],
    ['Eternal Limited', 'Zomato', 'food'], ['Ola Electric Mobility', 'Ola Electric', 'shop'], ['ANI Technologies', 'Ola', 'ride'], ['Airtel Prepaid', 'Airtel', 'bill'],
    ['Mebigo Labs', 'Kuku FM', 'sub'], ['iDisha Info Labs', 'Quick Ride', 'ride'], ['Curefit Healthcare Pvt Ltd', 'cult.fit', 'sub'],
    ['Starbucks', 'Starbucks', 'food'], ['Licious', 'Licious', 'quick'], ['MyGate', 'MyGate', 'bill'], ['TANGEDCO', 'TANGEDCO', 'bill'], ['KSRTC', 'KSRTC', 'travel'],
    ['L&T Metro Rail', 'Hyderabad Metro', 'ride'], ['Urban Company', 'Urban Company', null], ['Google India Digital', 'Google', 'sub'], ['LinkedIn', 'LinkedIn', 'sub'],
    ['Amul Parlour', 'Amul', 'food'], ['Paytm Travel', 'Paytm Travel', 'travel'], ['Vodafone Idea', 'Vi', 'bill'], ['Croma', 'Croma', 'shop'],
  ];
  assert.deepStrictEqual(ppRows(...cases.map(([raw]) => [raw])).map((t) => [t.name, t.kind]), cases.map(([, n, k]) => [n, k]));
  // look-alikes keep their own name: no brand is put on them
  // SBI cuts names to 8 letters: "CRED REN" is CRED RentPay (rent, from the VPA), not a CRED card bill
  const sbi = parseLines(['3 Apr 2026 3 Apr 2026 TO TRANSFER- 25,000.00 9,000.00', 'UPI/DR/612345679381/CRED REN/YESB/cred.rentpay@axis/Pay-',
    '4 Apr 2026 4 Apr 2026 TO TRANSFER- 2,000.00 7,000.00', 'UPI/DR/612345679382/CRED CLU/YESB/cred.club@axis/Pay-',
    '5 Apr 2026 5 Apr 2026 TO TRANSFER- 799.00 6,201.00', 'UPI/DR/612345679383/ACT FIBE/YESB/x@ybl/Pay-']); // not the loan app Fibe
  assert.deepStrictEqual(sbi.map((t) => [t.name, t.kind]), [['RentPay', 'rent'], ['CRED CLU', null], ['ACT Fibernet', 'bill']]); // CRED card bills hidden (E1r policy d)
  const look = ['Eternal Jewellers', 'Delicious Cakes', 'Chai Adda', 'Gaana Bajana Band', 'Westside Motors', 'Amul Patel', 'Airtel Payments Bank', 'Super Subway Mobiles'];
  assert.deepStrictEqual(ppRows(...look.map((n) => [n])).map((t) => t.name), look);
});

test('E1o: R5/Q8 sensitive payees are never named, even behind a brand (Amazon Pay Later); cult.fit and Kuku FM stay visible', () => {
  const firstName = (raw) => buildStats(ppRows([raw, 900], ['Swiggy', 50])).first.name;
  for (const n of ['HealthKart', 'Wellness Forever', 'Davaindia', 'Muthoot Fincorp', 'Manappuram', 'Tata Capital', 'Amazon Pay Later', 'Flipkart Pay Later',
    'Paytm Postpaid', 'OneCard', 'Zupee', 'Probo', '1xBet', 'QuackQuack', 'Hipbar', 'Living Liquidz', 'Tonique', 'Joinditto', 'Sai Kidney Care', 'Paisabazaar', 'Ullu Digital'])
    assert.strictEqual(firstName(n), null, n);
  for (const [raw, shown] of [['Curefit Healthcare Pvt Ltd', 'cult.fit'], ['Mebigo Labs', 'Kuku FM'], ['Amazon', 'Amazon']]) assert.strictEqual(firstName(raw), shown, raw);
  // on a bank row too; a sensitive word in the VPA still hides a brand ("OLA FINANCIAL" with an "olafinancial" VPA is Ola Money credit)
  const b = buildStats(parseLines(['01/04/2026 900.00 DR 9100.00 UPI/DR/612345679351/CUREFIT HEALTHCARE/YESB/curefit@icici',
    '02/04/2026 63.00 DR 9037.00 UPI/DR/612345679352/OLA FINANCIAL/YESB/ola.financial@axis']));
  assert.deepStrictEqual([b.topSpend.name, b.topSpend.known, b.count], ['cult.fit', true, 2]);
  assert.strictEqual(buildStats(parseLines(['02/04/2026 63.00 DR 9037.00 UPI/DR/612345679352/OLA FINANCIAL/YESB/ola.financial@axis'])).first.name, null);
});

test('E1o: payment gateways, "Bank Acco" transfers and app placeholders count but are never named', () => {
  const st = buildStats(ppRows(['Razorpay Software Pvt Ltd', 900], ['BillDesk', 800], ['PayU Payments', 700], ['PhonePe Merchant', 600], ['Paytm App', 500], ['Pine Labs', 400], ['Swiggy', 50]));
  assert.deepStrictEqual([st.count, st.total, st.first.name, st.topSpend.name, st.biggest.name, st.people], [7, 3950, null, 'Swiggy', 'Swiggy', 0]);
  const p2a = buildStats(parseLines(['3 Apr 2026 3 Apr 2026 TO TRANSFER- 5,000.00 9,000.00', 'UPI/P2A/612345679361/Bank Acco/SBIN/Pay-',
    '4 Apr 2026 4 Apr 2026 TO TRANSFER- 300.00 8,700.00', 'UPI/P2M/612345679362/SWIGGY/YESB/swiggy@icici/Pay-']));
  assert.deepStrictEqual([p2a.count, p2a.total, p2a.first.name, p2a.biggest.name], [2, 5300, null, 'Swiggy']);
});

test('E1o: investments are not spending (Vallabh): out of total, count and every card; look-alike shops still count', () => {
  const st = buildStats(ppRows(['Zerodha Broking Ltd', 5000], ['Groww', 1000], ['Indian Clearing Corporation', 2000], ['SBI Mutual Fund', 500], ['Paytm Money', 700],
    ['Swiggy', 300], ['Sip N Bite Cafe', 200], ['Grow More Fertilisers', 150], ['Angel One Beauty Parlour', 120]));
  assert.deepStrictEqual([st.count, st.total, st.biggest.name, st.monthly[8]], [4, 770, 'Swiggy', 770]);
  // a bank row known only by its VPA
  const b = buildStats(parseLines(['01/04/2026 5000.00 DR 9100.00 UPI/DR/612345679371/ZBL/YESB/zerodhabroking@hdfcbank', '02/04/2026 300.00 DR 8800.00 UPI/DR/612345679372/SWIGGY/YESB/swiggy@icici']));
  assert.deepStrictEqual([b.count, b.total], [1, 300]);
});

test('E1o: the demo samples\' known flags agree with the brand map (Croma now shows by name)', () => {
  const knownFor = (name, kind) => buildStats([tx('2026-01-01 10:00', 100, name, kind)]).first.known;
  for (const S of [SAMPLE_STATS, SAMPLE_STATS_ALT]) for (const f of ['topSpend', 'biggest', 'first']) {
    const x = S[f]; if (x && x.name && !x.person) assert.strictEqual(x.known, knownFor(x.name, x.kind || null), `${f} ${x.name}`);
  }
  assert.strictEqual(SAMPLE_STATS.biggest.known, true);
});

// Q11: what a card would show for one payee: [first.name, first.known, first.person]
const q11 = (raw) => { const f = buildStats(ppRows([raw, 900])).first; return [f.name, f.known, f.person]; };

test('Q11: people whose names look like a brand stay people (Tanishq, Ratnadeep, Vidisha, Akasa, Hennessy, Saavni)', () => {
  for (const n of ['Tanishq Sharma', 'Tanishq', 'Ratnadeep Patil', 'Vidisha Sharma', 'Nidisha Rao', 'Akasa Singh', 'Hennessy Dsouza', 'Saavni Kulkarni'])
    assert.deepStrictEqual(q11(n), [n.split(' ')[0], false, true], n);
  for (const [raw, shown] of [['Tanishq Jewellery', 'Tanishq'], ['Ratnadeep Supermarket', 'Ratnadeep'], ['Akasa Air', 'Akasa Air'], ['JioSaavn', 'JioSaavn'], ['Saavn Media', 'JioSaavn'],
    ['Hennes & Mauritz Retail', 'H&M'], ['iDisha Info Labs', 'Quick Ride'], ['Imagine Marketing Ltd', 'boAt']]) assert.deepStrictEqual(q11(raw), [shown, true, false], raw);
  assert.strictEqual(q11('Imagine Marketing Solutions')[1], false);
  // audit: older patterns with the same flaw
  for (const n of ['Bundla Ramesh', 'Haldiram Agarwal']) assert.deepStrictEqual(q11(n), [n.split(' ')[0], false, true], n);
  assert.strictEqual(q11('Tanishq Stores')[1], false);
  for (const [raw, shown] of [['Bundl Technologies Pvt Ltd', 'Swiggy'], ['HALDIRAM', "Haldiram's"], ['Haldirams', "Haldiram's"], ['Haldiram Snacks Pvt Ltd', "Haldiram's"]]) assert.deepStrictEqual(q11(raw), [shown, true, false], raw);
});

test('Q11: known comes from a brand pattern match, never from a payee that is merely named like a brand', () => {
  for (const n of ['Amul', 'More', 'Titan', 'Olive', 'Yatra', 'Chalo', 'Gaana', 'Bounce', 'Lifestyle', 'Vi', 'Hello World']) assert.strictEqual(q11(n)[1], false, n);
  const st = buildStats(ppRows(['Titan', 900], ['More', 500]));
  assert.deepStrictEqual([st.topSpend.known, st.biggest && st.biggest.known], [false, st.biggest ? false : null]);
  assert.deepStrictEqual(q11('Swiggy'), ['Swiggy', true, false]);
  assert.deepStrictEqual(q11('Google'), ['Google', true, false]); // the whole name, in a pattern
});

test('Q11: a sensitive word in the raw name or VPA beats a brand match; cult.fit is the allow-listed exception', () => {
  for (const n of ['Ola Financial Services', 'Jio Finance', 'Amazon Pharmacy', 'Airtel Finance', 'CRED Cash', 'Tata Digital Health', 'Flipkart Health Plus', 'Swiggy Wine Shop'])
    assert.deepStrictEqual(q11(n).slice(0, 2), [null, false], n);
  assert.deepStrictEqual(q11('Curefit Healthcare Pvt Ltd'), ['cult.fit', true, false]);
  assert.deepStrictEqual(q11('Mebigo Labs'), ['Kuku FM', true, false]); // legal names ending in Labs, allow-listed with it
  const b = (name, vpa) => buildStats(parseLines([`01/04/2026 900.00 DR 9100.00 UPI/DR/612345679391/${name}/YESB/${vpa}`])).first;
  assert.deepStrictEqual([b('JIO', 'jiofinance@hdfcbank').name, b('AMAZON', 'amazonpharmacy@axis').name, b('CUREFIT HEALTHCARE', 'curefit.health@icici').name], [null, null, 'cult.fit']);
});

test('Q11: a local shop named like a chain is not that chain: the brand must start the name (after M/S, The)', () => {
  for (const n of ['Sharma Chai Point', 'New India Mart', 'New Star Bazar', 'Wow Momos Stall', 'Cult Fitness Gym', 'Quick Ride Bike Rentals', 'Sri Sai Burger King', 'A1 Burger King'])
    assert.strictEqual(q11(n)[1], false, n);
  for (const [raw, shown] of [['M/S Chai Point', 'Chai Point'], ['The Souled Store Pvt Ltd', 'The Souled Store'], ['Tata Starbucks Private Limited', 'Starbucks'],
    ['Reliance Jio Infocomm', 'Jio'], ['Bharti Airtel Limited', 'Airtel'], ['Star Bazaar', 'Star Bazaar'], ['Quick Ride', 'Quick Ride'],
    ['K040 KFC City Mall', 'KFC'], ['Www Myntra Com', 'Myntra']]) assert.deepStrictEqual(q11(raw), [shown, true, false], raw);
});

test('Q13: the allow-list excuses only its own phrase; Prime Videography, Ola Money Postpaid; a joined gateway name is a business', () => {
  for (const n of ['Curefit Pharmacy', 'Cult Fit Physio Clinic', 'Act Fibe Loan', 'Mebigo Labs Diagnostics', 'Idisha Info Labs Pathology', 'Ola Money Postpaid'])
    assert.deepStrictEqual(q11(n).slice(0, 2), [null, false], n);
  for (const [raw, shown] of [['Curefit Healthcare Pvt Ltd', 'cult.fit'], ['Cult.fit', 'cult.fit'], ['ACT FIBE', 'ACT Fibernet'], ['ACT Fibernet', 'ACT Fibernet'], ['Mebigo Labs', 'Kuku FM'],
    ['Prime Video', 'Prime Video'], ['Ola', 'Ola']]) assert.deepStrictEqual(q11(raw), [shown, true, false], raw);
  const b = buildStats(parseLines(['01/04/2026 900.00 DR 9100.00 UPI/DR/612345679401/CUREFIT/YESB/curefit.pharmacy@icici'])).first;
  assert.deepStrictEqual([b.name, b.known], [null, false]);
  for (const n of ['Prime Videography', 'Prime Video Studio']) assert.strictEqual(q11(n)[1], false, n);
  for (const n of ['CREDPAYSWIGGY', 'Sharma Chai Point']) assert.deepStrictEqual(q11(n), [n, false, false], n); // a business, not a person's first name
});

// E1p badges. day(n): 3 Jan 2026 (a Saturday) plus n days. plain(): a year that earns nothing, 40 shop payments every 9th day at noon.
const day = (n, h = 12, m = 0) => { const d = new Date(2026, 0, 3 + n); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${h}:${m}`; };
const plain = (n = 40) => times(n, (i) => tx(day(i * 9), 200, 'Krishna Stores'));
const badgeIds = (st) => st.badges.map((b) => b.id + (b.tier ? ':' + b.tier : ''));
const has = (txns, id) => badgeIds(buildStats(txns)).filter((k) => k.split(':')[0] === id);

test('badge payments: 365, 730, 1095 payments (one, two, three a day) for tiers 1 to 3', () => {
  assert.deepStrictEqual(badgeIds(buildStats(plain())), []);
  const spread = (n) => times(n, (i) => tx(day(Math.floor(i / 7) * 2), 200, 'Krishna Stores'));
  assert.deepStrictEqual([364, 365, 730, 1095].map((n) => has(spread(n), 'payments')), [[], ['payments:1'], ['payments:2'], ['payments:3']]);
});

test('badge streak: 30, 60, 100 days in a row for tiers 1 to 3', () => {
  const run = (k) => [...plain(), ...times(k, (i) => tx(day(11 + i, 10), 150, 'Mahalaxmi Stores'))]; // days 11.., never next to plain()'s 9n
  assert.deepStrictEqual([29, 30, 60, 100].map((k) => has(run(k), 'streak')), [[], ['streak:1'], ['streak:2'], ['streak:3']]);
});

test('badge midnight-new-year: the year\'s first payment on 1 January before 4 AM; not at 5 AM, not on 2 January, not a sensitive payment', () => {
  const opener = (when, name = 'Krishna Stores') => has([tx(when, 100, name), ...plain()], 'midnight-new-year');
  assert.deepStrictEqual([opener('2026-1-1 0:30'), opener('2026-1-1 5:00'), opener('2026-1-2 0:30'), opener('2026-1-1 0:30', 'Apollo Pharmacy')],
    [['midnight-new-year'], [], [], []]);
});

test('badge early-bird: 15% or more of timed payments between 4 and 9 AM (3 AM is the night before)', () => {
  const morning = (k, h = 7) => has([...plain(), ...times(k, (i) => tx(day(i * 9 + 4, h), 60, 'Krishna Stores'))], 'early-bird');
  assert.deepStrictEqual([morning(7), morning(8), morning(8, 3)], [[], ['early-bird'], []]);
});

test('badge night-owl: 20 or more late food or quick orders; a sensitive late payee doesn\'t count', () => {
  const late = (k, name = 'Swiggy') => has([...plain(), ...times(k, (i) => tx(day(i * 9 + 5, 23), 250, name, 'food'))], 'night-owl');
  assert.deepStrictEqual([late(19), late(20), late(25, 'Tipsy Tavern')], [[], ['night-owl'], []]);
});

test('badge weekend: 40% or more of payments on Saturday or Sunday', () => {
  const wk = (sat) => has(times(40, (i) => tx(day(i < sat ? 7 * i : 7 * i + 2), 200, 'Krishna Stores')), 'weekend');
  assert.deepStrictEqual([wk(15), wk(16)], [[], ['weekend']]);
});

test('badge delivery-detox: 30 or more days between two delivery orders, with 10 or more orders', () => {
  const orders = (gap, k = 12) => has([...plain(), ...times(k, (i) => tx(day(i * 7 + (i >= 6 ? gap : 0), 20), 300, 'Swiggy', 'food'))], 'delivery-detox');
  assert.deepStrictEqual([orders(22), orders(23), orders(23, 9)], [[], ['delivery-detox'], []]);
});

const FOLKS = ['Ravi', 'Sita', 'Arjun', 'Meena', 'Kiran', 'Lata', 'Mohan', 'Geeta', 'Suresh', 'Asha'].flatMap((f) => ['Kumar', 'Sharma', 'Rao', 'Patel', 'Das'].map((l) => `${f} ${l}`));
test('badge wide-circle: 50 or more different people paid', () => {
  const circle = (k) => has([...plain(), ...FOLKS.slice(0, k).map((n, i) => tx(day(i * 7 + 3, 18), 100, n))], 'wide-circle');
  assert.deepStrictEqual([circle(49), circle(50)], [[], ['wide-circle']]);
});

test('badge ride-regular: 50 or more rides', () => {
  const rides = (k) => has([...plain(), ...times(k, (i) => tx(day(i * 6 + 1, 9), 120, 'Uber', 'ride'))], 'ride-regular');
  assert.deepStrictEqual([rides(49), rides(50)], [[], ['ride-regular']]);
});

test('badge app-collector: 6 or more subscription payments', () => {
  const subs = (k) => has([...plain(), ...times(k, (i) => tx(day(i * 30 + 2, 10), 199, 'Netflix', 'sub'))], 'app-collector');
  assert.deepStrictEqual([subs(5), subs(6)], [[], ['app-collector']]);
});

test('badge chhutta-champion: a median payment under ₹50', () => {
  const small = (amt) => has(times(40, (i) => tx(day(i * 9), amt, 'Krishna Stores')), 'chhutta-champion');
  assert.deepStrictEqual([small(50), small(49)], [[], ['chhutta-champion']]);
});

test('badge big-month: one month at twice a usual (median) month, with 6 or more months of data', () => {
  const months = (k, peak) => times(k * 4, (i) => tx(`2026-${(i >> 2) + 1}-${(i % 4) * 7 + 1} 12:0`, (i >> 2) === 2 ? 200 * peak : 200, 'Krishna Stores'));
  assert.deepStrictEqual([months(6, 1.9), months(6, 2), months(5, 3)].map((t) => has(t, 'big-month')), [[], ['big-month'], []]);
});

test('badges: at most 3, rarest first; under 20 eligible payments none; rent, sensitive and investment payments never count', () => {
  const many = [...plain(), ...times(20, (i) => tx(day(i * 9 + 5, 23), 250, 'Swiggy', 'food')), ...times(50, (i) => tx(day(i * 6 + 1, 9), 120, 'Uber', 'ride')),
    ...times(6, (i) => tx(day(i * 30 + 2, 10), 199, 'Netflix', 'sub')), ...FOLKS.map((n, i) => tx(day(i * 7 + 3, 18), 100, n))];
  assert.deepStrictEqual(buildStats(many).badges, [{ id: 'night-owl', tier: null }, { id: 'ride-regular', tier: null }, { id: 'app-collector', tier: null }]);
  const small = (k) => times(k, (i) => tx(day(i * 9), 10, 'Krishna Stores'));
  assert.deepStrictEqual([badgeIds(buildStats(small(19))), badgeIds(buildStats(small(20)))], [[], ['chhutta-champion']]);
  const rent = times(10, (i) => tx(day(i * 30 + 4), 10, 'NoBroker', 'rent'));
  const pharmacy = times(10, (i) => tx(day(i * 30 + 6), 10, 'Apollo Pharmacy'));
  const invest = times(10, (i) => Object.assign(tx(day(i * 30 + 8), 10, 'Zerodha Broking Ltd'), { invest: true }));
  for (const extra of [rent, pharmacy, invest]) assert.deepStrictEqual(badgeIds(buildStats([...small(15), ...extra])), []);
});

test('badges on a one-month statement: no payments tier, no Peak Season; a streak only when it truly ran 30 days', () => {
  const march = (perDay, n) => times(perDay * n, (i) => tx(`2026-3-${(i % n) + 1} 13:0`, 100 + (i % 7) * 10, 'Krishna Stores'));
  assert.deepStrictEqual(badgeIds(buildStats(march(10, 31))), ['streak:1']); // 310 payments on all 31 days of March
  assert.deepStrictEqual(badgeIds(buildStats(march(10, 25))), []); // 250 payments over 25 days
});

test('badges in the demos: each sample shows exactly what its own numbers earn, rarest first, at most 3', () => {
  // The badge rules, read from Stats fields. Stats has no per-hour counts, so Early Bird uses the 4-9 AM share of `hourly`
  // rupees; rent is taken out of `count` as buildStats does.
  const med = (a) => { a = a.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const earn = (s) => {
    const live = s.monthly.filter((x) => x > 0), n = s.count - s.kinds.rent;
    const rules = [['payments', 3, n >= 1095], ['streak', 3, s.streak.days >= 100],
      ['midnight-new-year', null, s.firstDate.getMonth() === 0 && s.firstDate.getDate() === 1 && s.first.hour !== null && s.first.hour < 4],
      ['payments', 2, n >= 730], ['streak', 2, s.streak.days >= 60], ['early-bird', null, sum(s.hourly.slice(4, 9)) / sum(s.hourly) >= 0.15],
      ['night-owl', null, s.late.count >= 20], ['ride-regular', null, s.kinds.ride >= 50], ['weekend', null, (s.weekday[0] + s.weekday[6]) / sum(s.weekday) >= 0.4],
      ['streak', 1, s.streak.days >= 30], ['delivery-detox', null, (s.deliveryBreak || 0) >= 30], ['payments', 1, n >= 365], ['app-collector', null, s.kinds.sub >= 6],
      ['chhutta-champion', null, s.median < 50], ['big-month', null, live.length >= 6 && Math.max(...live) / med(live) >= 2], ['wide-circle', null, s.people >= 50]];
    const got = {};
    return rules.filter(([id, , ok]) => ok && !got[id] && (got[id] = 1)).slice(0, 3).map(([id, tier]) => ({ id, tier }));
  };
  assert.deepStrictEqual(SAMPLE_STATS.badges, earn(SAMPLE_STATS));
  assert.deepStrictEqual(SAMPLE_STATS_ALT.badges, earn(SAMPLE_STATS_ALT));
  assert.notDeepStrictEqual(SAMPLE_STATS.badges, SAMPLE_STATS_ALT.badges);
});

// Q14: PNB-style bank rows (one line each, Dr marker), balances chained from 1,00,000
const pnbRows = (pays) => { let bal = 100000; return pays.map(([name, vpa, amt, dd = '01/04/2026'], i) => { bal -= amt;
  return `${dd} ${amt.toFixed(2)} DR ${bal.toFixed(2)} UPI/DR/6123456794${String(i).padStart(2, '0')}/${name}/YESB/${vpa}`; }); };

test('Q14: sensitive brands spelled with digits stay sensitive on bank rows (name or VPA); digit brands are still brands; "rahul11@" is still a person', () => {
  const t = parseLines(pnbRows([['DREAM11', 'dream11@ybl', 500], ['TATA 1MG', 'tata1mg@icici', 400], ['MY11CIRC', 'x@ybl', 300], ['NA', 'my11circle@axis', 200],
    ['BET365', 'x@ybl', 150], ['1XBET', 'x@ybl', 120], ['NA', 'a23games@axis', 110], ['APOLLO PHARMACY 24X7', 'x@ybl', 100],
    ['ZEE5', 'x@ybl', 90], ['D2H', 'x@ybl', 80], ['RAHUL K', 'rahul11@okaxis', 70], ['MR PRAKASH', 'kamat-paytmqrk1mgylmhab@paytm', 60]]));
  assert.deepStrictEqual(t.map((x) => !!x.sensitive), [true, true, true, true, true, true, true, true, false, false, false, false]); // "k1mgy" in a QR id isn't 1mg
  assert.deepStrictEqual(t.slice(8).map((x) => [x.name, !!x.brand]), [['ZEE5', true], ['d2h', true], ['RAHUL K', false], ['MR PRAKASH', false]]);
  // VPA-only and cut VPAs: banks print 12 characters, joined ("manipalhospi", "narayanaheal"); a bare "apollo@" is the health group
  const v = parseLines(pnbRows([['NA', 'apollo@icici', 500], ['NARAYANA H', 'narayanaheal@okaxis', 400], ['NA', 'manipalhospi@okaxis', 300], ['NA', 'tatamg@icici', 200],
    ['APOLLO TYRES', 'apollotyres@hdfcbank', 100], ['GRAND HOSPITALITY', 'grandhospitality@ybl', 90], ['NARAYANA RAO', 'narayana.rao@okaxis', 80]]));
  assert.deepStrictEqual(v.map((x) => !!x.sensitive), [true, true, true, true, false, false, false]);
  // Dream11 deposits never make a Peak Season: 24 shop payments over six months, plus a big Dream11 month
  const year = [...times(24, (i) => [`KRISHNA STORES`, 'krishnastores@ybl', 200, `${String((i % 4) * 7 + 1).padStart(2, '0')}/${String((i >> 2) + 1).padStart(2, '0')}/2026`]),
    ...times(4, (i) => ['DREAM11', 'dream11@ybl', 3000, `${String(i * 7 + 2).padStart(2, '0')}/03/2026`])];
  assert.deepStrictEqual(buildStats(parseLines(pnbRows(year))).badges, []);
});

test('Q14: a person-shaped name ending in a brand word stays a person ("Ramesh Ola": Ola is a surname); joined or multi-word brand words still say business', () => {
  const last = ['Ola', 'Uber', 'Jio', 'Amazon', 'Swiggy', 'Zomato', 'Airtel', 'Indigo', 'Croma', 'Decathlon'];
  assert.deepStrictEqual(last.map((w) => q11('Ramesh ' + w)), last.map(() => ['Ramesh', false, true]));
  assert.deepStrictEqual(q11('Priya Kumari Ola'), ['Priya', false, true]);
  for (const n of ['CREDPAYSWIGGY', 'Sharma Chai Point', 'New Star Bazar']) assert.strictEqual(q11(n)[2], false, n);
  const b = buildStats(parseLines(pnbRows([['RAMESH OLA', 'ramesh@ybl', 300]]))).first;
  assert.deepStrictEqual([b.name, b.person], ['RAMESH', true]);
});

test('Q14: badge edges QA\'s mutations found: Early Bird at exactly 15%, the 4 AM cut-off, the 20-timed-payment minimum, three adjacent orders', () => {
  const early = (k, base) => has([...plain(base), ...times(k, (i) => tx(day(i * 9 + 4, 7), 60, 'Krishna Stores'))], 'early-bird');
  assert.deepStrictEqual([early(6, 34), early(5, 35)], [['early-bird'], []]); // 6 of 40 is exactly 15%
  const opener = (when) => has([tx(when, 100, 'Krishna Stores'), ...plain()], 'midnight-new-year');
  assert.deepStrictEqual([opener('2026-1-1 3:59'), opener('2026-1-1 4:00')], [['midnight-new-year'], []]);
  // 30 untimed bank-style payments plus 10 timed ones, all at 7 AM: too few timed payments for a share
  const untimed = times(30, (i) => Object.assign(tx(day(i * 9), 200, 'Krishna Stores'), { hour: null }));
  assert.deepStrictEqual(has([...untimed, ...times(10, (i) => tx(day(i * 9 + 4, 7), 60, 'Krishna Stores'))], 'early-bird'), []);
  // adjacent pairs in the rarest-first order come out in that order
  const pairA = [...plain(), ...times(15, (i) => tx(day(i * 9 + 4, 7), 60, 'Krishna Stores')), ...times(20, (i) => tx(day(i * 9 + 5, 23), 250, 'Swiggy', 'food'))];
  const pairB = [...plain(), ...times(30, (i) => tx(day(11 + i, 10), 10, 'Mahalaxmi Stores')), ...times(12, (i) => tx(day(i * 7 + (i >= 6 ? 23 : 0), 20), 60, 'Swiggy', 'food'))]; // small, so January isn't a Peak Season
  const pairC = [...times(24, (i) => tx(`2026-${(i >> 2) + 1}-${(i % 4) * 7 + 1} 12:0`, (i >> 2) === 2 ? 400 : 200, 'Krishna Stores')),
    ...FOLKS.map((n, i) => tx(day(i * 7 + 3, 18), 60, n))];
  assert.deepStrictEqual([pairA, pairB, pairC].map((t) => badgeIds(buildStats(t))), [['early-bird', 'night-owl'], ['streak:1', 'delivery-detox'], ['big-month', 'wide-circle']]);
});

// E1r (R6, formats.md §12): one app row per payee; hidden means no name on any card
const r6Hidden = (n) => q11(n)[0] === null;
const r6HiddenName = (name) => !!name && buildStats([tx('2026-01-01 10:00', 100, name)]).first.name === null;
test('E1r R6: lenders, BNPL, credit cards and chit funds are hidden', () => {
  for (const n of ['Stashfin', 'Akara Capital Advisors', 'Freo', 'MoneyTap', 'Ring by Kissht', 'Si Creva Capital', 'TrueBalance', 'Balancehero India', 'Branch International',
    'LoanTap', 'PostPe', 'Axio', 'Capital Float', 'Snapmint', 'ShopSe', 'Olyv', 'SmartCoin', 'RupeeRedee', 'Krazybee Services', 'Pocketly', 'FlexiLoans', 'InCred', 'Prefr',
    'Piramal Capital', 'Rupeek', 'Margadarsi Chit Funds', 'Shriram Chits Pvt Ltd', 'Spandana Sphoorty', 'Satin Microfinance', 'Scapia', 'American Express', 'Amex',
    'MobiKwik Zip', 'Upwards Fintech']) assert.ok(r6Hidden(n), n);
});

test('E1r R6: gaming, betting, lotteries and satta are hidden', () => {
  for (const n of ['Howzat', 'SportsBaazi', 'BalleBaazi', 'Adda52', 'Pocket52', 'GetMega', 'Junglee Games', 'Dafabet', 'Mostbet', 'Melbet', '22Bet', 'Fun88', '10Cric',
    'JeetWin', 'Raja Bets', 'Lotus365', 'Laser247', 'BetBhai', 'Betfair', 'Mahadev Book', 'Reddy Anna Book', 'Kerala Lottery', 'Satta Matka']) assert.ok(r6Hidden(n), n);
});

test('E1r R6: diagnostics, hospitals, specialties, clinics and health platforms are hidden', () => {
  for (const n of ['Neuberg', 'Pathkind', 'Medall', 'Aarthi Scans', 'City MRI Centre', 'Mahajan Imaging', 'Sterling Accuris', 'Krsnaa', 'Sugar.fit', 'Pathcare',
    'Yashoda Hospitals', 'Sir Ganga Ram', 'Kokilaben Dhirubhai Ambani', 'Jaslok', 'Lilavati Hospital', 'Breach Candy', 'Ruby Hall', 'Wockhardt', 'Sakra World', 'Gleneagles Global',
    'Kauvery Medical', 'MIOT International', 'Moolchand Medcity', 'BLK Max', 'Nanavati Max', 'Asian Heart Institute', 'Shalby', 'HCG', 'Tata Memorial', 'City Oncology Centre',
    'Sai Cardiac Care', 'Mother Gynaec', 'Kidz Paediatrics', 'Nephro Plus', 'Apex Dialysis', 'Shree Urology', 'Sexology Centre', 'Skin Dermatology', 'Shankar Nethralaya',
    'Nethra Eye Care', 'Active Physio', 'Sai Homoeopathy', 'Kerala Ayurveda', 'Nova IVF', 'Indira Fertility', 'Cloud Maternity', 'Smile Dentist', 'Milann', 'Ferty9',
    'Kaya Skin Clinic', 'Oliva Skin', 'Pristyn Care', 'Lybrate', 'DocsApp', 'Eka Care', 'HexaHealth',
    'Amaha', 'InnerHour', 'MindPeers', 'Wysa', 'YourDOST', 'Lissun', 'BetterLYF', 'Manastha', 'TalktoAngel', 'HopeQure', 'Hope Counselling', 'Sai Rehab', 'Nasha Mukti Kendra',
    'Allo Health', 'Bold Care', 'Man Matters', 'Be Bodywise', 'Mosaic Wellness', 'Mars by GHC', 'Gynoveda', 'Misters', 'Traya',
    'Medkart', 'Dawaa Dost', 'Sai Dawakhana', 'Jan Aushadhi Kendra', 'Noble Plus', 'SastaSundar', 'City Drugs', 'Ramesh Druggist']) assert.ok(r6Hidden(n), n);
});

test('E1r R6: insurers, dating, matrimony, adult and liquor are hidden', () => {
  for (const n of ['SBI Life', 'HDFC Life', 'Max Life', 'Tata AIA', 'ICICI Pru', 'PNB MetLife', 'Bharti AXA', 'Reliance General', 'Royal Sundaram', 'Cholamandalam MS', 'Zuno',
    'Iffco Tokio', 'Coverfox', 'Turtlemint', 'Onsurity', 'OkCupid', 'Grindr', 'Badoo', 'Dil Mil', 'FRND', 'Shaadi.com', 'BharatMatrimony', 'Jeevansathi', 'ALTT', 'ALT Balaji',
    'OnlyFans', 'TASMAC', 'BEVCO', 'KSBCL', 'APSBCL', 'TGBCL', 'Kerala State Beverages Corp', 'Toit Brewpub', 'Bira 91', 'Windmills Brewery']) assert.ok(r6Hidden(n), n);
});

test('E1r R6: people and look-alikes the anchored forms must leave alone', () => {
  for (const n of ['Yashoda Sharma', 'Lilavati Patel', 'Moolchand Jain', 'Kokilaben Patel', 'Spandana Reddy', 'Kaya Mehta', 'Nethra Kumar', 'Jeet Winston', 'Mahadev Prasad',
    'Anna Reddy', 'Nanavati Desai', 'Vivekanand Mahadevappa Banale', 'Range Forest Officer Daru Forest Range', 'Rustom Daru', 'Ring Road Dhaba', 'Kauvery Silks', 'Chit Chat Cafe', 'Matka Kulfi', 'Satta Bazar Stores', 'Junglee Pizza', 'Allo Allo Cafe', 'Dawat Restaurant',
    'Milan Sweets', 'Brewing Beans Coffee', 'Mega Mart', 'Shaadi Decorators', 'Kaya Kalp Stores', 'Raja Betala']) assert.ok(!r6Hidden(n), n);
  // bank rows: the brand words in the VPA count, and "ring"/"branch" in ordinary VPAs don't
  const t = parseLines(pnbRows([['YASHODA HO', 'yashodahospitals@icici', 900], ['NA', 'stashfin@axis', 800], ['NA', 'allohealth@ybl', 700], ['NA', 'adda52@paytm', 600],
    ['NA', 'tasmac@sbi', 500], ['YASHODA S', 'yashoda.sharma@okaxis', 400], ['RING ROAD DHABA', 'ringroaddhaba@ybl', 300], ['NA', 'branchoffice.canteen@ybl', 200]]));
  assert.deepStrictEqual(t.map((x) => !!x.sensitive || r6HiddenName(x.name)), [true, true, true, true, true, false, false, false]);
});

test('E1r policy defaults: "Dr" plus a name is health (never the bank DR marker); VLCC; matrimony; every credit card bill hidden', () => {
  for (const n of ['Dr Meena Sharma', 'Dr. Ramesh Kumar', 'Dr. R. K. Sharma', 'VLCC', 'VLCC Wellness', 'BharatMatrimony', 'SBI Card', 'SBI Cards and Payment Services', 'CRED Club'])
    assert.ok(r6Hidden(n), n);
  for (const n of ['DR ENTERPRISES', 'Dr Bakers', 'Meena Sharma']) assert.ok(!r6Hidden(n), n);
  const sbiCard = ppRows(['SBI Card', 500]);
  assert.deepStrictEqual([sbiCard[0].brand, buildStats(sbiCard).first.known], [undefined, false]);
  // bank rows: "UPI/DR/<rrn>/MEENA SHARMA" is a debit to a person; a payee field "DR MEENA SHARMA" is a doctor
  const b = parseLines(pnbRows([['MEENA SHARMA', 'meena.s@okaxis', 300], ['DR MEENA SHARMA', 'drmeena@okaxis', 200]]));
  assert.deepStrictEqual(b.map((x) => buildStats([x]).first.name), ['MEENA', null]);
  // CRED RentPay is still rent, not a card bill
  assert.deepStrictEqual(ppRows(['CRED RentPay', 25000]).map((x) => [x.name, x.kind]), [['RentPay', 'rent']]);
});

test('E1r Q15: statement-header text with an "@" (a bank or customer email) is never read as the payee\'s VPA', () => {
  const t = parseLines(pnbRows([['RAMESH K', 'grievance.loans@axisbank.com Registered office', 300], ['SURESH P', 'swiggycare@swiggy.in Reg. office address', 200],
    ['NA', 'swiggy@icici-----PageTotalCredit:', 100], ['NA', 'swiggy@icici Ref.No 12', 90], ['CHINESE POINT', 'gpay-12345678@okbiz 11/10/25 20.00 Ref.No', 80]]));
  assert.deepStrictEqual(t.map((x) => [x.name, !!x.sensitive]), [['RAMESH K', false], ['SURESH P', false], ['Swiggy', false], ['Swiggy', false], ['CHINESE POINT', false]]);
  assert.strictEqual(t[4].merchant, true); // a real @okbiz handle followed by amounts is still read
});

test('Q16: a VPA followed by glued text keeps its VPA; only a real email domain (a TLD and a word end) makes it header text', () => {
  const t = parseLines(pnbRows([['NA', 'swiggy@okhdfcbank.Ref', 900], ['NA', 'swiggy@ybl.Payment', 800], ['RAMESH', 'dream11@ybl.UPI', 700], ['RAMESH', 'dream11@okhdfcbank.Ref', 650],
    ['NA', 'swiggy@ybl.INR', 600], ['NA', 'swiggy@ybl.Info', 500], ['NA', 'swiggy@ybl.Collect', 400], ['NA', 'swiggy@HDFC0000726.ifsc.npci', 300],
    ['RAMESH K', 'care.loans@aubank.in Reg', 200], ['SURESH P', 'swiggy.help@gmail.com', 100], ['MOHAN R', 'swiggy.care@sbi.co.in', 90],
    ['GITA S', 'swiggy.fan@GMAIL.COMBASSI PATHANA', 80]])); // a customer's email glued to the next header word
  assert.deepStrictEqual(t.map((x) => [x.name, !!x.sensitive]), [['Swiggy', false], ['Swiggy', false], ['RAMESH', true], ['RAMESH', true], ['Swiggy', false], ['Swiggy', false],
    ['Swiggy', false], ['Swiggy', false], ['RAMESH K', false], ['SURESH P', false], ['MOHAN R', false], ['GITA S', false]]);
});

test('Q16: Dawa is a name, Cardio Gym and Brew House cafés are not health or liquor, Lotto and Patanjali are shops', () => {
  for (const n of ['Dawa Sherpa', 'Pasang Dawa', 'Cardio Gym', 'The Cardio Zone', 'Cardio Point Fitness', 'Coffee Brew House', 'The Brew House', 'Lotto Sports', 'Lotto Showroom',
    'Patanjali Ayurved', 'Patanjali Ayurved Ltd']) assert.ok(!r6Hidden(n), n);
  for (const n of ['Dawa Ghar', 'Dawa Khana', 'Dawa Dukan', 'Dawaa Dost', 'Sai Dawakhana', 'Sasti Dawai', 'Sai Cardiac Care', 'Heart Cardiology Centre', 'Cardio Care Clinic',
    'Toit Brewpub', 'Windmills Brewery', 'Arbor Brewing Company', 'Kerala Ayurveda', 'Kerala Lottery']) assert.ok(r6Hidden(n), n);
});

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
