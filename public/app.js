
'use strict';
{
const BRAND = 'Kharcha Kundli', DOMAIN = 'kharchakundli.in';
// Vallabh's Tally interest form (docs/launch.md §6). The channel tag rides along as ?src=.
const WAITLIST_URL = 'https://tally.so/r/zEqbQE'; // Vallabh's Tally interest form; its hidden field `src` takes the channel tag
const PDFJS = 'vendor/pdfjs-6.5.438/';
const K = {doodh: '#FFF5E1', chai: '#2B170D', chai2: '#6B4A36', haldi: '#FFC21A', genda: '#FF8A1F', sindoor: '#C4311B', rani: '#C2185B', mor: '#0B5C68', neel: '#1D3480', mehendi: '#3D5A1A', raat: '#0F1B36', bar: '#9A8672', track: '#304270'}; // card 6's meter track: a lifted raat, 1.74:1 on the ground, with the haldi fill 6.07:1 on it;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)'), desk = matchMedia('(min-width: 1024px)');

// pdf.js and its worker both start loading now, in parallel, so reading still works after the network goes away (airplane-mode test).
// The worker counts as loaded once pdf.js inside it posts its first message ("ready"); a failed fetch fires "error".
let worker;
const workerLoaded = new Promise((resolve, reject) => {
  try {
    worker = new Worker(PDFJS + 'pdf.worker.min.mjs', {type: 'module'});
    worker.addEventListener('message', resolve, {once: true});
    worker.addEventListener('error', reject, {once: true});
  } catch (e) { reject(e); }
});
const pdfReady = Promise.all([import('./' + PDFJS + 'pdf.min.mjs'), workerLoaded]).then(([p]) => { p.GlobalWorkerOptions.workerPort = worker; return p; });
let pdfOk = false;
pdfReady.then(() => { pdfOk = true; }, () => {});
const fontsReady = Promise.all(['400 100px "Yatra One"', '500 50px Mukta', '800 50px Mukta'].map(f => document.fonts.load(f)));

// ---- formatting (docs/design.md, Numbers). Times and dates keep a no-break space so a number never ends a line apart from its unit. ----
const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), WD = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const inr = x => '₹' + new Intl.NumberFormat('en-IN', {maximumFractionDigits: 0}).format(Math.round(x));
const num = n => new Intl.NumberFormat('en-IN').format(n);
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const hr = (h, sp = '\u00a0') => `${h % 12 || 12}${sp}${h < 12 ? 'AM' : 'PM'}`; // Yatra One's no-break space is narrow, so its big numbers pass ' '
const between = h => { const a = hr(h), b = hr((h + 1) % 24); return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a} and ${b}`; };
// copy.md "G11 part-year": a deck is part-year when firstDate..lastDate touches fewer than 10 calendar months.
// spanOf(s) replaces the year wherever a line would claim the whole year; short is for lines the owner's name shares.
const monthsOf = s => s.firstDate && s.lastDate ? (s.lastDate.getFullYear() - s.firstDate.getFullYear()) * 12 + s.lastDate.getMonth() - s.firstDate.getMonth() + 1 : 12;
const partYear = s => monthsOf(s) < 10;
function spanOf(s, short) {
  if (!partYear(s)) return String(s.year);
  const a = s.firstDate, b = s.lastDate, y = b.getFullYear();
  return monthsOf(s) > 1 ? `${MON[a.getMonth()]}–${MON[b.getMonth()]} ${y}` : `${short ? MON[b.getMonth()] : b.toLocaleString('en-GB', {month: 'long'})} ${y}`;
}
const dm = d => `${d.getDate()}\u00a0${MON[d.getMonth()]}`;
const day = d => `${WD[d.getDay()]}, ${dm(d)} ${d.getFullYear()}`;
const range = (a, b, sep = ' – ') => `${dm(a)}${a.getFullYear() === b.getFullYear() ? '' : ' ' + a.getFullYear()}${sep}${dm(b)} ${b.getFullYear()}`;
const utc = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
const days = s => Math.round((utc(s.lastDate) - utc(s.firstDate)) / 864e5) + 1;
// Names arrive as the statement prints them: title-case ALL-CAPS ones and drop trailing punctuation (design.md, Names).
const ACRONYM = /^(IRCTC|KFC|LIC|OYO|BSES|BESCOM|MSEDCL|BPCL|HPCL|IOCL|SBI|HDFC|ICICI)$/;
const nice = n => (/\p{Ll}/u.test(n) ? n : n.split(' ').map(w => ACRONYM.test(w) ? w : w.toLowerCase().replace(/(^|[.(-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())).join(' ')).replace(/[\s,.;:-]+$/, '');
const cut = n => n.length > 40 ? n.slice(0, 39).trimEnd() + '…' : n;

// ---- canvas text: the one fit rule from docs/design.md ----
const F = {Y: s => `400 ${s}px "Yatra One"`, M5: s => `500 ${s}px Mukta`, M8: s => `800 ${s}px Mukta`};
function wrap(c, t, font, width) {
  c.font = font;
  const out = [];
  for (const w of t.split(/ +/)) {
    const joined = out.length ? out[out.length - 1] + ' ' + w : w;
    if (out.length && c.measureText(joined).width <= width) out[out.length - 1] = joined; else out.push(w);
  }
  return out;
}
function fit(c, t, f, max, min, width, lines, wmax, wmin, balance) {
  const w = (s, str = t) => (c.font = f(s), c.measureText(str).width);
  let s = Math.min(max, Math.floor(width / w(100) * 50) * 2);
  while (s > min && w(s) > width) s -= 2;
  if (s >= min && w(s) <= width) return {size: s, lines: [t]};
  if (lines > 1) for (s = wmax; s >= wmin; s -= 2) {
    let L = wrap(c, t, f(s), width);
    if (L.length > lines || !L.every(l => w(s, l) <= width)) continue;
    // Balanced: narrow the wrap 8px at a time while the line count holds (like text-wrap: balance).
    for (let bw = width - 8; balance && bw > 0; bw -= 8) {
      const B = wrap(c, t, f(s), bw);
      if (B.length !== L.length || !B.every(l => w(s, l) <= bw)) break;
      L = B;
    }
    return {size: s, lines: L};
  }
  s = lines > 1 ? wmin : min;
  const all = lines > 1 ? wrap(c, t, f(s), width) : [t], keep = all.slice(0, lines);
  let last = keep[keep.length - 1];
  if (all.length > lines || w(s, last) > width) {
    while (last && w(s, last + '…') > width) last = last.slice(0, -1).trimEnd();
    keep[keep.length - 1] = last + '…';
  }
  return {size: s, lines: keep};
}
// Draws fitted text and returns the last baseline, so a label can follow a wrapped value.
// o.gap: a one-line "9 PM" or "23 days" is drawn as two runs, number then unit, o.gap em apart (Yatra's word space is 0.35em).
// o.rupee: a leading ₹ is scaled on the baseline until its top meets the figures' (Yatra's ₹ sits low and light), then the
// figures start 0.04em closer (design.md D11). Both are one-line hero values only.
function text(c, t, o) {
  const {size, min = size, width = 888, lines = 1} = o;
  const r = fit(c, String(t), o.f, size, min, o.rupee ? width - 0.06 * size : width, lines, o.wmax ?? size, o.wmin ?? min, o.balance);
  c.font = o.f(r.size); c.fillStyle = o.color; c.textAlign = o.align || 'left'; c.textBaseline = 'alphabetic';
  const y = r.lines.length > 1 && o.y2 != null ? o.y2 : o.y, step = o.step || r.size * (o.k || 1), one = r.lines.length === 1 && r.lines[0];
  if (one && ((o.gap && one.includes(' ')) || (o.rupee && one[0] === '₹'))) {
    const runs = o.rupee ? ['₹', one.slice(1)] : [one.slice(0, one.lastIndexOf(' ')), one.slice(one.lastIndexOf(' ') + 1)];
    const k = o.rupee ? c.measureText('4').actualBoundingBoxAscent / c.measureText('₹').actualBoundingBoxAscent : 1;
    c.font = o.f(r.size * k); const w0 = c.measureText(runs[0]).width; c.font = o.f(r.size);
    const g = o.rupee ? -0.04 * r.size : o.gap * r.size, W = w0 + g + c.measureText(runs[1]).width;
    const x0 = o.align === 'center' ? o.x - W / 2 : o.align === 'right' ? o.x - W : o.x;
    c.textAlign = 'left';
    c.font = o.f(r.size * k); c.fillText(runs[0], x0, y);
    c.font = o.f(r.size); c.fillText(runs[1], x0 + w0 + g, y);
    return y;
  }
  r.lines.forEach((l, i) => c.fillText(l, o.x, y + i * step));
  return y + (r.lines.length - 1) * step;
}
const lead = (c, t, color, center) => text(c, t, {x: center ? 540 : 96, y: 312, f: F.M8, size: 63, min: 48, color, align: center ? 'center' : 'left'});
const quip = (c, t, y, color, center, width = 888) => text(c, t, {x: center ? 540 : 96, y, f: F.M5, size: 54, lines: 2, step: 66, balance: true, width, color, align: center ? 'center' : 'left'});
const dot = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); };
const rr = (c, x, y, w, h, r) => { c.beginPath(); (c.roundRect || c.rect).call(c, x, y, w, h, r); };
const pill = (c, x, y, w, h, r) => { rr(c, x, y, w, h, r); c.fill(); };
const shape = (c, d, fill) => { c.fillStyle = fill; c.fill(new Path2D(d)); };
function marigold(c, x, y, pr, ring, cr, petal, centre) {
  c.fillStyle = petal;
  for (let i = 0; i < 8; i++) { const a = (i * 45 - 90) * Math.PI / 180; dot(c, x + ring * Math.cos(a), y + ring * Math.sin(a), pr); }
  c.fillStyle = centre; dot(c, x, y, cr);
}
// ---- Make it yours (docs/design.md and docs/copy.md, "Make it yours"). Everything here is computed from Stats on the device. ----
// The spending type and flavour theme the deck (design.md "Spending types"): flavour sets the accent colour,
// clock x rhythm the band motif, and each trait changes one object. The type's name is still revealed on card 9.
const FLAVOR = {
  food: [K.sindoor, 'with a biryani-shaped soft spot'], quick: [K.rani, 'who never waits more than 10 minutes'],
  ride: [K.mor, 'always one auto ride away'], shop: [K.neel, 'with a shopping bag that’s never empty'], sub: [K.raat, 'with an app for every mood'],
  bill: [K.mehendi, 'with every bill paid on the dot'], person: [K.chai, 'who looks after their people'], travel: [K.mor, 'with a bag always half packed'],
};
const MOTIF = {'day-steady': 'scallops', 'day-bursty': 'chevrons', 'night-steady': 'moons', 'night-bursty': 'stars'};
// An older cached wrapped.js has no `type`; the deck then draws as a day, steady, brands, bada year.
const typeOf = s => s.type || {clock: 'day', rhythm: 'steady', circle: 'brands', ticket: 'bada', code: 'day-steady-brands-bada'};
let theme = [K.mor, 'scallops'], owner = '';
// E2h: a name the brand map doesn't know (card 10), or one the person hid (cards 3 and 8), becomes a neutral label.
// copy.md "Kind labels": sentence case at the start of a line; low() for mid-sentence.
const KIND_LABEL = {food: 'Your favourite kitchen', quick: 'Your 10-minute store', ride: 'Your daily ride', shop: 'Your favourite shop',
  sub: 'Your favourite app', bill: 'A monthly bill', travel: 'Your getaways'};
// one: the label stands for a single payment (copy.md G12: travel and ride get a singular form)
const kindLabel = (kind, person, one) => person ? 'One of your people' : one && {travel: 'Your getaway', ride: 'Your ride'}[kind] || KIND_LABEL[kind] || 'A local favourite';
const low = t => t[0].toLowerCase() + t.slice(1);
// Q5 and Q7 (CLAUDE.md, 2026-12-09): a business is named only when the brand map knows it. On card 1 a person's first name
// is opt-in too. Cards 1, 3 and 8 let the person flip that default ("Show name" / "Hide name"), per card, in page memory only.
const nameFlip = {};
const nameShown = (n, s) => (n === 1 ? !!s.first?.known : n === 3 ? !!(s.topSpend.known || s.topSpend.person) : !!s.biggest.known) !== !!nameFlip[n];
// Card 1's first payee: a known brand, or a person's first name once they opt in; otherwise the time and date only.
const firstName = s => { const f = s.first || {}; return f.name && (f.person || f.known) && nameShown(1, s) ? nice(f.name) : ''; }; // set by paint() before every draw; owner is the optional typed first name, memory only
const JHALAR = new Path2D('M0 0H1080V96' + Array.from({length: 18}, (_, i) => `A30 30 0 0 1 ${1020 - 60 * i} 96`).join('') + 'Z');
// The top band: 18 motifs every 60px in the band colour, then the band rect over them. Everything stays above y 200.
function motifBand(c, ground, color) {
  c.fillStyle = color;
  if (theme[1] === 'scallops') return c.fill(JHALAR);
  for (let k = 0; k < 18; k++) {
    const x0 = 60 * k, cx = x0 + 30;
    c.fillStyle = color;
    switch (theme[1]) {
      case 'moons': dot(c, cx, 104, 26); c.fillStyle = ground; dot(c, cx + 10, 94, 24); break;
      case 'chevrons': c.fill(new Path2D(`M${x0} 92L${cx} 132L${x0 + 60} 92Z`)); break;
      case 'stars': { const sy = k % 2 ? 120 : 132, r = k % 2 ? 12 : 16; c.fillRect(cx - 1.5, 94, 3, sy - 94); c.fill(sparkle(cx, sy, r)); break; }
    }
  }
  c.fillStyle = color; c.fillRect(0, 0, 1080, 96);
}
function base(c, ground, band, petals, ink) {
  c.setLineDash([]); c.lineJoin = 'miter'; c.lineCap = 'butt'; c.globalAlpha = 1;
  c.fillStyle = ground; c.fillRect(0, 0, 1080, 1920);
  motifBand(c, ground, band);
  marigold(c, 120, 1612, 9, 14, 8, petals, ink);
  text(c, DOMAIN, {x: 148, y: 1626, f: F.M8, size: 42, color: ink});
}
const rad = d => d * Math.PI / 180;
// A concave 4-point sparkle of radius r at (x, y).
const sparkle = (x, y, r) => new Path2D(`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`);
const hasHours = s => Array.isArray(s.hourly) && s.hourly.some(v => v > 0);
// The spending rangoli: a deterministic fingerprint of the year. 24 hour petals (midnight at the top, clockwise), kolam dots,
// the spending-mix ring from `kinds` and 7 weekday lobes from `weekday`. No ₹ and no names, so it's safe on card 10.
// Missing layers are skipped, and without hours (bank statements) the petals are equal and short.
function rangoli(c, x, y, R, s) {
  const v = hasHours(s) ? s.hourly : null, max = v ? Math.max(...v) : 1, peak = v ? (s.peakHour ?? v.indexOf(max)) : -1;
  c.fillStyle = theme[0]; dot(c, x, y, R);
  c.strokeStyle = K.doodh; c.lineWidth = 3; c.beginPath(); c.arc(x, y, R - 7, 0, 2 * Math.PI); c.stroke();
  for (let h = 0; h < 24; h++) {
    const a = rad(-90 + 15 * h), L = R * (v ? 0.10 + 0.44 * Math.sqrt(v[h] / max) : 0.24), d = 0.40 * R + L / 2, b = a + rad(7.5);
    c.fillStyle = h === peak ? K.doodh : K.haldi;
    c.beginPath(); c.ellipse(x + d * Math.cos(a), y + d * Math.sin(a), L / 2, 0.06 * R, a, 0, 2 * Math.PI); c.fill();
    c.fillStyle = K.doodh; dot(c, x + 0.95 * R * Math.cos(b), y + 0.95 * R * Math.sin(b), 0.018 * R);
  }
  // Known kinds in a fixed order, then any others (rent, or a kind added later) sorted by name, so the ring stays deterministic.
  const base = ['food', 'quick', 'shop', 'ride', 'travel', 'sub', 'bill', 'person', 'other'], kinds = s.kinds || {};
  const order = [...base, ...Object.keys(kinds).filter(k => !base.includes(k)).sort()];
  const all = order.reduce((t, k) => t + (+kinds[k] > 0 ? +kinds[k] : 0), 0);
  if (all) {
    let a0 = -90, i = 0;
    c.lineWidth = 0.05 * R;
    for (const k of order) {
      const span = 360 * (+kinds[k] > 0 ? +kinds[k] : 0) / all;
      if (!span) continue;
      if (span > 4) { c.strokeStyle = i % 2 ? K.haldi : K.doodh; c.beginPath(); c.arc(x, y, 0.30 * R, rad(a0), rad(a0 + span - 4)); c.stroke(); }
      a0 += span; i++;
    }
  }
  const wd = s.weekday; // 0 = Sunday (Code contract); the lobes start at Monday, at the top
  if (Array.isArray(wd) && wd.some(n => n > 0)) {
    const wmax = Math.max(...wd);
    for (let d = 0; d < 7; d++) {
      const a = rad(-90 + d * 360 / 7);
      c.fillStyle = d >= 5 ? K.haldi : K.doodh;
      dot(c, x + 0.17 * R * Math.cos(a), y + 0.17 * R * Math.sin(a), R * (0.03 + 0.045 * Math.sqrt(wd[(d + 1) % 7] / wmax)));
    }
  }
}
// Card 1's first-payment line (copy.md, Make it yours, "Card 1: when the year started"): the first matching row wins.
function firstLine(s) {
  const f = s.first || {}, d = s.firstDate;
  if (!d) return '';
  const name = firstName(s), at = dm(d), y = s.year, h = f.hour, jan = d.getMonth() === 0 ? d.getDate() : 99;
  const clock = h == null ? '' : `${h % 12 || 12}${f.min != null ? ':' + String(f.min).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
  if (jan > 7) return `This statement starts on ${at}, so your kundli does too.`;
  if (jan > 1) return name ? `You eased into ${y}. ${name} got paid on ${at}.` : `You eased into ${y}. First payment on ${at}.`;
  if (h == null) return name ? `It all started with ${name}, on ${at}.` : partYear(s) ? `This statement’s first payment went out on ${at}.` : `Your first payment of ${y} went out on ${at}.`;
  if (h === 0) return name ? `${y} was minutes old. ${name} got paid at ${clock}.` : `${y} was minutes old. First payment at ${clock}.`;
  if (h >= 4 && h <= 8) return name ? `Up early. ${name} got paid at ${clock}, ${at}.` : `Up early. First payment at ${clock}, ${at}.`;
  if (h >= 9 && h <= 16) return name ? `${name} got your first payment at ${clock}, ${at}.` : `Your first payment went out at ${clock}, ${at}.`;
  if (h >= 17 && h <= 21) return name ? `An evening start. ${name} at ${clock}, ${at}.` : `An evening start. First payment at ${clock}, ${at}.`;
  return name ? `Night owl from day one. ${name} at ${clock}, ${at}.` : `Night owl from day one. First payment at ${clock}.`;
}
// Card 3: conversion by top-spend kind (copy.md, Make it yours, "Card 3"). [price, unit slot, basis line, full kicker]
const CONV = {
  food: [250, 'plates of biryani', 'At ₹250 a plate', (a, n) => `${a} in all. That’s ${n} plates of biryani.`],
  quick: [30, 'packets of milk, delivered', 'At ₹30 a packet', (a, n) => `${a} in all, or ${n} packets of milk, delivered.`],
  ride: [80, 'auto rides, meter down', 'At ₹80 a ride', (a, n) => `${a} in all. That’s ${n} auto rides, meter down.`],
  shop: [800, 'kurtas', 'At ₹800 a kurta', (a, n) => `${a} in all, enough for ${n} kurtas.`],
  sub: [199, 'months of a ₹199 plan', 'At ₹199 a month', (a, n) => `${a} in all, or ${n} months of a ₹199 plan.`],
  chai: [15, 'cups of cutting chai', 'At ₹15 a cup', (a, n) => `${a} in all. That’s ${n} cups of cutting chai.`],
};
// Card 3 icons in card 3's palette. food and chai keep their original coordinates; the rest are local glyphs at (216, 1090), scaled 1.15.
const ICON3 = {
  food: c => {
    c.fillStyle = K.haldi; c.fill(new Path2D('M126 1070Q216 960 306 1070Z')); dot(c, 216, 1008, 18); pill(c, 106, 1070, 220, 30, 15);
    c.fillStyle = K.doodh; c.fill(new Path2D('M120 1100C80 1250 352 1250 312 1100Z'));
  },
  chai: c => {
    shape(c, 'M123 1050H309L292 1210H140Z', K.genda); shape(c, 'M123 1050H309L308 1064H124Z', K.doodh);
    c.strokeStyle = K.doodh; c.lineWidth = 10; c.lineJoin = 'round'; c.stroke(new Path2D('M116 980H316L292 1210H140Z'));
  },
  quick: c => { shape(c, 'M-56 -80H36L56 -60V80Q56 92 44 92H-44Q-56 92 -56 80Z', K.doodh); c.fillStyle = K.haldi; c.fillRect(-56, -14, 112, 36); dot(c, 0, -48, 12); },
  shop: c => {
    shape(c, 'M-70 -30H70L58 90H-58Z', K.haldi);
    c.strokeStyle = K.doodh; c.lineWidth = 10; c.lineCap = 'round'; c.stroke(new Path2D('M-34 -30V-54Q-34 -84 0 -84Q34 -84 34 -54V-30'));
  },
  ride: c => {
    shape(c, 'M-76 -10V-56Q-76 -78 -54 -78H34Q62 -78 74 -50L80 -10Z', K.haldi); shape(c, 'M-80 -10H80V30Q80 44 66 44H-66Q-80 44 -80 30Z', K.doodh);
    for (const x of [-46, 54]) { c.fillStyle = K.chai; dot(c, x, 50, 22); c.fillStyle = K.haldi; dot(c, x, 50, 8); }
    c.fillStyle = K.haldi; dot(c, 80, 6, 8);
  },
  sub: c => {
    c.fillStyle = K.doodh; pill(c, -80, -60, 160, 110, 14); c.fillStyle = K.chai; pill(c, -68, -48, 136, 86, 8);
    shape(c, 'M-16 -24L26 -5L-16 14Z', K.haldi); c.fillStyle = K.doodh; c.fillRect(-6, 50, 12, 12); pill(c, -36, 60, 72, 10, 5);
  },
  person: c => {
    for (const dx of [-48, 48]) {
      shape(c, `M${dx - 34} -40H${dx + 34}L${dx + 26} 60H${dx - 26}Z`, K.haldi);
      c.strokeStyle = K.doodh; c.lineWidth = 8; c.lineJoin = 'round'; c.stroke(new Path2D(`M${dx - 40} -70H${dx + 40}L${dx + 26} 60H${dx - 26}Z`));
    }
  },
};
const glyph3 = (c, draw) => { c.save(); c.translate(216, 1090); c.scale(1.15, 1.15); draw(c); c.restore(); };
// Data bands (design.md §4, copy.md "Data-band hooks"): each band changes one drawn thing and one line.
const HOOK = {
  books: ['One ledger. Saturn approves: you pay when it matters.', 'Two ledgers, neatly kept. Mercury runs a tidy desk.',
    'Three ledgers deep. Your thumb has its own house now.', 'Four ledgers. Even Jupiter wants a calculator.'],
  moon: ['Rahu drops by now and then. Just the odd late treat.', 'Half moon. Your cravings have their own house now.',
    'Nearly a full moon. The night menu knows your name.', 'Full moon, full Rahu. Every menu knows you.'],
  garland: ['Short and sweet. Saturn says keep going.', 'Over a week, no break. Saturn is quietly impressed.',
    'A month and more, every day. Saturn is taking notes.', '100+ days. Even slow Saturn had to applaud.'],
};
// copy.md "G16 fun pass" (master's picks, 2026-12-09): the leads, heads and captions in one place, so a swap is one line.
const FUN = {
  head1: span => `Your ${span} kundli is out. The planets have notes.`,
  head1Named: (owner, span) => `${owner}’s ${span} kundli is out. The planets have notes.`,
  chhutta: 'Your thumb is the busiest planet in your chart.',
  lead3: 'Your money house belongs to', lead3Person: 'Your #1 spot',
  lead4: 'Strongest bond in your chart',
  lead9: 'The planets have spoken. You’re',
  head10: span => `Your ${span}, audited by Saturn`,
  head10Named: (owner, span) => `${owner}’s ${span}, audited by Saturn`,
  caption: span => `My ${span} kundli is out. The planets have notes. Yours? kharchakundli.in #KharchaKundli`,
  caption10: span => `Saturn audited my ${span}. Get yours audited: kharchakundli.in #KharchaKundli`,
  captionForecast: 'The stars wrote my 2027 forecast. Get yours: kharchakundli.in #KharchaKundli',
};
const peakHook = h => h >= 5 && h <= 8 ? 'The Sun rises, and so does your UPI.' : h >= 9 && h <= 17 ? 'Mercury rules office hours. So does your QR.'
  : h >= 18 && h <= 20 ? 'Sunset puts snacks in your 5th house of joy.' : 'Night owl with a QR code.';
const ARCH = 'M216 1290V720C216 560 420.12 462 540 392C659.88 462 864 560 864 720V1290Z';
const STARS = [[300, 600], [780, 600], [286, 985], [794, 985], [540, 452]];

// ---- the 10 cards (CLAUDE.md, Cards). `when` is the Shows-when rule. Each draws on a 1080×1920 context and returns its words for screen readers. Copy: docs/copy.md, variant A. ----
// The 16 spending types: [name, reveal line 1, reveal line 2] by type.code (copy.md, "Spending types").
// Same habits, opposite clock (copy.md "Best match"): [match line, reason], keyed by type.code.
const MATCH = {
  'day-steady-people-chhutta': ['Your perfect evening chai partner: The Late-Night Chai Captain', 'Morning chai with you, evening chai with them.'],
  'night-steady-people-chhutta': ['Your perfect morning chai partner: The Chai Stall Regular', 'Evening chai with you, morning chai with them.'],
  'day-steady-people-bada': ['Your perfect bill-paying ally: The Group Chat Treasurer', 'Two people who never leave a bill unpaid.'],
  'night-steady-people-bada': ['Your perfect bill-paying ally: The Household CFO', 'Two people who never leave a bill unpaid.'],
  'day-steady-brands-chhutta': ['Your perfect night-shift partner: The Midnight Snacker', 'You keep the day on schedule. They keep the night fed.'],
  'night-steady-brands-chhutta': ['Your perfect day-shift partner: The Dabbawala', 'You keep the night fed. They keep the day on schedule.'],
  'day-steady-brands-bada': ['Your perfect big-buy co-pilot: The Night-Shift Shopper', 'You plan the big buys by day. They close them by night.'],
  'night-steady-brands-bada': ['Your perfect big-buy co-pilot: The Budget Mantri', 'You close the big buys by night. They plan them by day.'],
  'day-bursty-people-chhutta': ['Your perfect split-the-bill partner: The Fifty-Fifty Friend', 'Market mornings with you, nights out with them.'],
  'night-bursty-people-chhutta': ['Your perfect market-day partner: The Chhutta Philanthropist', 'Nights out with you, market mornings with them.'],
  'day-bursty-people-bada': ['Your perfect celebration partner: The Wedding Season Banker', 'Together, you two have every wedding covered.'],
  'night-bursty-people-bada': ['Your perfect celebration partner: The Favourite Relative', 'Together, you two have every wedding covered.'],
  'day-bursty-brands-chhutta': ['Your perfect after-dark treat partner: The Moonlight Craver', 'Your treats by daylight, theirs by moonlight.'],
  'night-bursty-brands-chhutta': ['Your perfect treat buddy: The Treat Tourist', 'Your treats by moonlight, theirs by daylight.'],
  'day-bursty-brands-bada': ['Your perfect checkout partner: The 2 AM Checkout Champ', 'You find the sale. They hit checkout at 2 AM.'],
  'night-bursty-brands-bada': ['Your perfect sale-scouting partner: The Sale Season Sniper', 'You hit checkout at 2 AM. They found the sale.'],
};
const TYPES = {
  'day-steady-people-chhutta': ['The Chai Stall Regular', 'Same stall, same time, same smile every morning.', 'Your chaiwala knows your order before you say it.'],
  'day-steady-people-bada': ['The Household CFO', 'Maid, tutor, landlord, all paid like clockwork.', 'The house runs smoothly, and you’re the reason.'],
  'day-steady-brands-chhutta': ['The Dabbawala', 'Punctual as Mumbai’s dabbawalas, and as steady.', 'Your favourite shops could set their clocks by you.'],
  'day-steady-brands-bada': ['The Budget Mantri', 'Every big buy planned like it’s Budget Day.', 'Your wallet has a five-year plan, and it’s working.'],
  'day-bursty-people-chhutta': ['The Chhutta Philanthropist', 'Quiet weeks, then a market morning where everyone gets paid.', 'Every stall you visit goes home a little happier.'],
  'day-bursty-people-bada': ['The Favourite Relative', 'A wedding, a birthday, a festival, and you show up.', 'Everyone remembers who came through for them.'],
  'day-bursty-brands-chhutta': ['The Treat Tourist', 'Some weeks are quiet. Then comes a festival of small treats.', 'An ordinary afternoon, upgraded with a small treat.'],
  'day-bursty-brands-bada': ['The Sale Season Sniper', 'Months of calm, then one perfect sale-season strike.', 'The discount banner never stood a chance.'],
  'night-steady-people-chhutta': ['The Late-Night Chai Captain', 'The late-night chai round never starts without you.', 'Chai, gossip and small change, night after night.'],
  'night-steady-people-bada': ['The Group Chat Treasurer', 'Every tab settled by night. Nobody is left waiting.', 'Friends trust you with the split, and with good reason.'],
  'night-steady-brands-chhutta': ['The Midnight Snacker', 'Your stomach runs on IST, Instant Snack Time.', 'The night always ends with a little something.'],
  'night-steady-brands-bada': ['The Night-Shift Shopper', 'The day ends, and your shopping gets serious.', 'Every big buy decided calmly, under the stars.'],
  'night-bursty-people-chhutta': ['The Fifty-Fifty Friend', 'Big night out? You’ve already sent your half.', 'Quick to split, so every night ends on a high.'],
  'night-bursty-people-bada': ['The Wedding Season Banker', 'Wedding season, late nights, and you keep it going.', 'When the drums start, you’re the one who pays the band.'],
  'night-bursty-brands-chhutta': ['The Moonlight Craver', 'Quiet for days, then one moonlit night of little treats.', 'Moonlight, one small order, and pure happiness.'],
  'night-bursty-brands-bada': ['The 2 AM Checkout Champ', 'Long silences, then one confident late-night checkout.', 'Some of your biggest yeses happen after midnight.'],
};
const typeName = s => (TYPES[typeOf(s).code] || TYPES['day-steady-brands-bada'])[0];
// The trait emblems (design.md "The emblems"), in local coordinates inside a 60px box, drawn on the doodh house.
const EMBLEM = {
  day: c => {
    c.strokeStyle = K.sindoor; c.lineWidth = 5; c.lineCap = 'round';
    for (let i = 0; i < 8; i++) { const a = rad(45 * i); c.beginPath(); c.moveTo(20 * Math.cos(a), 20 * Math.sin(a)); c.lineTo(28 * Math.cos(a), 28 * Math.sin(a)); c.stroke(); }
    c.lineCap = 'butt'; c.fillStyle = K.haldi; dot(c, 0, 0, 15); c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 15, 0, 2 * Math.PI); c.stroke();
  },
  night: c => { c.fillStyle = K.neel; dot(c, 0, 0, 22); c.fillStyle = K.doodh; dot(c, 9, -7, 18); c.fillStyle = K.neel; c.fill(sparkle(18, 14, 6)); },
  steady: c => {
    c.strokeStyle = K.chai; c.lineWidth = 3; c.stroke(new Path2D('M-48 -6Q0 26 48 -6'));
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = (1 - t) ** 2 * -48 + t * t * 48, y = (1 - t) ** 2 * -6 + 2 * (1 - t) * t * 26 + t * t * -6;
      c.fillStyle = K.rani; dot(c, x, y, 7); c.fillStyle = K.haldi; dot(c, x, y, 2.5);
    }
  },
  bursty: c => { c.fillStyle = K.rani; for (const [x, y, r] of [[-30, 4, 13], [4, -4, 20], [34, 8, 11]]) c.fill(sparkle(x, y, r)); },
  people: c => {
    c.fillStyle = K.mor;
    for (const [x, y, b] of [[-18, -8, 14], [0, -12, 10], [18, -8, 14]]) { dot(c, x, y, 7); c.fill(new Path2D(`M${x - 11} ${b}A11 11 0 0 1 ${x + 11} ${b}Z`)); }
  },
  brands: c => {
    c.strokeStyle = K.mor; c.lineWidth = 3; c.strokeRect(-22, -8, 44, 28); c.fillStyle = K.mor; c.fillRect(-6, 4, 12, 16);
    c.fillStyle = K.sindoor; c.fillRect(-26, -22, 52, 8);
    [-19.5, -6.5, 6.5, 19.5].forEach((x, i) => { c.fillStyle = i % 2 ? K.genda : K.sindoor; dot(c, x, -14, 6.5); });
  },
  chhutta: c => { c.strokeStyle = K.sindoor; c.lineWidth = 3; for (const [x, y] of [[-9, 8], [9, 8], [0, -8]]) { c.fillStyle = K.haldi; dot(c, x, y, 9); c.beginPath(); c.arc(x, y, 9, 0, 2 * Math.PI); c.stroke(); } },
  bada: c => {
    c.fillStyle = K.haldi; dot(c, 0, 0, 22); c.strokeStyle = K.sindoor; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 22, 0, 2 * Math.PI); c.stroke();
    c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 14, 0, 2 * Math.PI); c.stroke(); shape(c, 'M0 -6L6 0L0 6L-6 0Z', K.sindoor);
  },
};
// The flavour badge: a disc in the flavour colour, a doodh ring and a doodh icon. Travel and unknown flavours get a marigold.
const BADGE = {
  food: c => { shape(c, 'M-12 -2H12Q12 12 0 12Q-12 12 -12 -2Z', K.doodh); c.strokeStyle = K.doodh; c.lineWidth = 2.5; c.lineCap = 'round'; c.stroke(new Path2D('M-4 -6Q-7 -10 -4 -14M4 -6Q1 -10 4 -14')); c.lineCap = 'butt'; },
  quick: c => shape(c, 'M3 -14L-9 2H-1L-4 14L9 -3H1Z', K.doodh),
  ride: c => { c.strokeStyle = K.doodh; c.lineWidth = 3.5; c.beginPath(); c.arc(0, 0, 11, 0, 2 * Math.PI); c.stroke(); c.fillStyle = K.doodh; dot(c, 0, 0, 3); c.lineWidth = 2; c.stroke(new Path2D('M0 -11V11M-11 0H11')); },
  shop: c => { shape(c, 'M-10 -4H10L8 13H-8Z', K.doodh); c.strokeStyle = K.doodh; c.lineWidth = 2.5; c.stroke(new Path2D('M-5 -4V-8Q-5 -13 0 -13Q5 -13 5 -8V-4')); },
  sub: c => shape(c, 'M-5 -9L10 0L-5 9Z', K.doodh),
  bill: c => { c.fillStyle = K.doodh; dot(c, 0, -3, 8); pill(c, -4, 5, 8, 6, 1); },
  person: c => { c.fillStyle = K.doodh; for (const x of [-6, 6]) { dot(c, x, -5, 4.5); c.fill(new Path2D(`M${x - 7} 10A7 7 0 0 1 ${x + 7} 10Z`)); } },
};
function badge(c, flavor) {
  if (!BADGE[flavor]) return marigold(c, 0, 0, 7, 11, 7, K.genda, K.sindoor);
  c.fillStyle = FLAVOR[flavor][0]; dot(c, 0, 0, 22);
  c.strokeStyle = K.doodh; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 19, 0, 2 * Math.PI); c.stroke();
  BADGE[flavor](c);
}
// Draw fn at (x, y) and scale k, in local coordinates.
const at = (c, x, y, k, fn) => { c.save(); c.translate(x, y); c.scale(k, k); fn(c); c.restore(); };
// The compact glyph (card 10, anywhere small): the four emblems around the badge, inside |x| + |y| <= 140.
function compactGlyph(c, s) {
  const t = typeOf(s);
  at(c, 0, -70, 1, EMBLEM[t.clock]); at(c, -66, 0, 1, EMBLEM[t.circle]); at(c, 66, 0, 1, EMBLEM[t.ticket]); at(c, 0, 68, 1, EMBLEM[t.rhythm]);
  badge(c, s.flavor);
}

// ---- Badges (Code contract `badges: {id, tier}[]`, at most 3, rarest first). Names and lines: copy.md "Badges" (G13), with
// G11's period-neutral lines for wide-circle, ride-regular and app-collector. Look: design.md D9 (icons from design/cards.html).
// Each icon is drawn doodh on a disc r 22 in the badge's colour, in a −26..26 box.
const bdDisc = (c, col) => { c.fillStyle = col; dot(c, 0, 0, 22); c.fillStyle = K.doodh; c.strokeStyle = K.doodh; c.lineCap = 'round'; };
const BADGES = {
  payments: [K.neel, ['One-a-Day Club', 'Two-a-Day Club', 'Three-a-Day Club'], ['365+ payments. One for every day on the calendar.', '730+ payments. Two a day, every day, on average.', '1,095+ payments. Three a day, and your thumb loves it.'],
    c => { pill(c, -10, -11, 20, 6, 3); pill(c, -8, -3, 16, 6, 3); pill(c, -6, 5, 12, 6, 3); }],
  streak: [K.mehendi, ['Streak Starter', 'Streak Keeper', 'Streak Legend'], ['A payment every day for 30 days straight.', '60 days in a row without missing one.', '100 days straight, without a single day off.'],
    c => { c.lineWidth = 2; c.stroke(new Path2D('M-12 -4Q0 10 12 -4')); for (const [x, y] of [[-10, -2], [-4, 3], [3, 3], [10, -2]]) dot(c, x, y, 3.2); }],
  weekend: [K.rani, 'Weekend Warrior', 'Weekends carry 40% or more of your payments.',
    c => { c.lineWidth = 2.5; rr(c, -12, -11, 24, 22, 3); c.stroke(); pill(c, 2, -3, 7, 10, 1.5); }],
  'early-bird': [K.sindoor, 'Early Bird', 'Up with the sun. 15%+ of your payments come before 9 AM.',
    c => { dot(c, 0, 0, 6); c.lineWidth = 2.2; for (let i = 0; i < 8; i++) { const a = rad(45 * i); c.beginPath(); c.moveTo(9 * Math.cos(a), 9 * Math.sin(a)); c.lineTo(13 * Math.cos(a), 13 * Math.sin(a)); c.stroke(); } }],
  'night-owl': [K.raat, 'Night Owl', '20 or more late-night orders, each one a small treat.',
    c => { dot(c, 0, 0, 12); c.fillStyle = K.raat; dot(c, 5, -4, 10); }],
  'delivery-detox': [K.mor, 'Delivery Detox', 'A month or more without a single delivery order.',
    c => c.fill(new Path2D('M0 -13Q12 0 0 13Q-12 0 0 -13Z'))],
  'wide-circle': [K.chai, 'Wide Circle', 'You paid 50 or more different people.',
    c => { dot(c, -6, -5, 4.5); dot(c, 6, -5, 4.5); c.fill(new Path2D('M-13 10A7 7 0 0 1 1 10ZM-1 10A7 7 0 0 1 13 10Z')); }],
  'ride-regular': [K.neel, 'Ride Regular', '50 or more rides. You know every shortcut.',
    c => { c.lineWidth = 3.5; c.beginPath(); c.arc(0, 0, 11, 0, 2 * Math.PI); c.stroke(); dot(c, 0, 0, 3); }],
  'app-collector': [K.raat, 'Subscription Loyalist', 'Your subscriptions renewed 6 or more times.',
    c => c.fill(new Path2D('M-5 -9L10 0L-5 9Z'))],
  'chhutta-champion': [K.mehendi, 'Chhutta Champion', 'At least half your payments were under ₹50.',
    c => { dot(c, -6, 5, 6); dot(c, 6, 5, 6); dot(c, 0, -6, 6); }],
  'midnight-new-year': [K.rani, 'Midnight Opener', 'Your first payment came when the year was hours old.',
    c => { c.fill(sparkle(0, 0, 12)); dot(c, 9, -9, 2.5); }],
  'big-month': [K.sindoor, 'Peak Season', s => Array.isArray(s.monthly) && s.monthly.some(v => v > 0)
      ? `${new Date(2026, s.monthly.indexOf(Math.max(...s.monthly)), 1).toLocaleString('en-GB', {month: 'long'})} went big, at least twice a usual month.`
      : 'One month went big, at least twice a usual month.',
    c => { pill(c, -10, 4, 6, 8, 1.5); pill(c, -2, -2, 6, 14, 1.5); pill(c, 6, -10, 6, 22, 1.5); }],
};
// The deck's badges as {name, line, icon}; unknown ids are skipped, and a deck without any gets [] (no badge UI at all).
function badgesOf(s) {
  return (Array.isArray(s.badges) ? s.badges : []).slice(0, 3).map(b => {
    const d = BADGES[b && b.id];
    if (!d) return null;
    const [col, names, lines, draw] = d, tier = Array.isArray(names) ? Math.min(3, Math.max(1, b.tier || 1)) - 1 : 0;
    const line = Array.isArray(lines) ? lines[tier] : typeof lines === 'function' ? lines(s) : lines;
    return {name: Array.isArray(names) ? names[tier] : names, line, icon: c => { bdDisc(c, col); draw(c); c.lineCap = 'butt'; }};
  }).filter(Boolean);
}
// Card 9's chip row (D9): 64 tall, radius 32, doodh; icon at scale 1.2, 34px in; Mukta 800 42 from 66px in; 24px right padding;
// 14px apart; centred on 540 across 1232–1296. Only as many as fit in 888px show, rarest first, with no overflow marker:
// a shared image can't be tapped, and card 10 and the aria-label name every badge.
function chipRow(c, list) {
  if (!list.length) return;
  c.font = F.M8(42);
  const span = row => row.reduce((a, x) => a + x.w, 0) + 14 * (row.length - 1);
  const row = list.map(b => ({b, w: 66 + c.measureText(b.name).width + 24}));
  while (row.length > 1 && span(row) > 888) row.pop();
  let x = 540 - span(row) / 2;
  for (const {b, w} of row) {
    c.fillStyle = K.doodh; pill(c, x, 1232, w, 64, 32);
    at(c, x + 34, 1264, 1.2, b.icon); text(c, b.name, {x: x + 66, y: 1278, f: F.M8, size: 42, width: 600, color: K.chai});
    x += w + 14;
  }
}
// Badge names and lines, for the canvas aria-label and the desktop rail (the lines never go on the PNG).
const badgeNote = s => badgesOf(s).map(b => `${b.name}: ${b.line}`).join(' ');

const CARDS = [
  {n: 1, slug: 'intro', name: 'Intro', draw(c, s) {
    const night = typeOf(s).clock === 'night', ink = night ? K.doodh : K.neel;
    const head = owner ? FUN.head1Named(owner, spanOf(s, true)) : FUN.head1(spanOf(s));
    base(c, K.neel, K.haldi, K.haldi, K.doodh);
    text(c, head, {x: 540, y: 312, y2: 254, f: F.M8, size: 63, min: owner ? 54 : 48, lines: 2, wmax: 54, wmin: 44, step: 58, balance: true, color: K.haldi, align: 'center'}); // 2 lines for a long name or a part-year period
    // The arch: haldi to genda for a day type, a starry raat sky for a night type.
    if (night) { c.fillStyle = K.raat; c.fill(new Path2D(ARCH)); c.fillStyle = K.haldi; for (const [x, y] of STARS) dot(c, x, y, 6); }
    else { const g = c.createLinearGradient(0, 392, 0, 1290); g.addColorStop(0, K.haldi); g.addColorStop(1, K.genda); c.fillStyle = g; c.fill(new Path2D(ARCH)); }
    c.strokeStyle = night ? K.haldi : K.neel; c.lineWidth = 6; c.stroke(new Path2D('M244 1262V726C244 578 430.48 498 540 428C649.52 498 836 578 836 726V1262Z'));
    rangoli(c, 540, 700, 227, s); // the hero: about 70% of the arch's width, with the year below it
    text(c, s.year, {x: 540, y: 1090, f: F.Y, size: 200, min: 150, width: 560, color: night ? K.haldi : K.neel, align: 'center'});
    text(c, BRAND, {x: 540, y: 1175, f: F.Y, size: 76, min: 60, width: 560, color: ink, align: 'center'});
    const period = s.firstDate && s.lastDate ? range(s.firstDate, s.lastDate) : '';
    if (period) text(c, period, {x: 540, y: 1228, f: F.M5, size: 42, color: ink, align: 'center'});
    // copy.md's rangoli line C fits one line under the arch; the bank fallback keeps its first sentence for the same reason.
    const line = partYear(s) ? 'Your spending rangoli: 24 hours, 7 days, all yours.' : hasHours(s) ? 'Every petal is an hour of your year.' : 'Drawn from your own days and payments.';
    text(c, line, {x: 540, y: 1352, f: F.M5, size: 42, color: K.doodh, align: 'center'});
    const kicker = firstLine(s);
    if (kicker) text(c, kicker, {x: 540, y: 1430, f: F.M8, size: 54, lines: 2, step: 66, balance: true, color: K.doodh, align: 'center'});
    return `${head}${period ? ', ' + period : ''}. ${line} ${kicker}`;
  }},
  {n: 2, slug: 'total', name: 'Total', draw(c, s, view) {
    // view is viewer-only and never exported: '?' hides the count while card 2 asks for a guess, and any other string is
    // the guess reaction, which takes the lead's place above the number (copy.md "Guess before the reveal").
    const rate = s.firstDate && s.lastDate ? s.count / days(s) : 1, books = rate < 1 ? 1 : rate < 3 ? 2 : rate < 6 ? 3 : 4;
    base(c, K.haldi, K.genda, K.sindoor, K.chai);
    const react = typeof view === 'string' && view !== '?';
    if (react) text(c, view, {x: 96, y: 312, y2: 256, f: F.M8, size: 54, min: 48, lines: 2, wmax: 50, wmin: 40, k: 1.15, color: K.chai});
    else lead(c, 'You made', K.chai);
    if (view === '?') return ''; // guess mode (design.md D9): ground, band, lead and footer only
    text(c, num(s.count), {x: 96, y: 596, f: F.Y, size: 288, min: 144, color: K.chai});
    text(c, `UPI payments in ${spanOf(s)}`, {x: 96, y: 716, f: F.M8, size: 63, min: 48, color: K.chai});
    text(c, 'and spent', {x: 96, y: 880, f: F.M8, size: 63, color: K.chai});
    text(c, inr(s.total), {x: 96, y: 1040, f: F.Y, size: 144, min: 96, rupee: true, color: K.chai});
    const perDay = s.firstDate && s.lastDate ? `That’s ${inr(s.total / days(s))} a day.` : '';
    if (perDay) text(c, perDay, {x: 96, y: 1140, f: F.M5, size: 54, min: 42, color: K.chai});
    // The object follows type.ticket. Bada: the ledger stack, one bahi-khata per payments-a-day band, each further one up and
    // to the right, the front one at (600, 1190). Chhutta: a heap of 9 coins in the same box (genda, since haldi coins vanish
    // on card 2's haldi ground), with the original kicker,
    // since the ledger hooks talk about bahi-khatas.
    let hook = FUN.chhutta, left = 600;
    if (typeOf(s).ticket === 'chhutta') {
      c.strokeStyle = K.sindoor; c.lineWidth = 4;
      for (const [n, y] of [[4, 1520], [3, 1466], [2, 1412]]) for (let i = 0; i < n; i++) { c.fillStyle = K.genda; c.beginPath(); c.arc(760 + 62 * (i - (n - 1) / 2), y, 30, 0, 2 * Math.PI); c.fill(); c.stroke(); }
      left = 637;
    } else {
      for (let k = 0; k < books; k++) {
        const off = 24 * (books - 1 - k), x = 600 - off, y = 1190 + off;
        c.fillStyle = K.sindoor; rr(c, x, y, 320, 370, 18); c.fill(); c.strokeStyle = K.chai; c.lineWidth = 4; c.stroke();
      }
      c.fillStyle = K.haldi; c.fillRect(600, 1350, 320, 30);
      c.strokeStyle = K.haldi; c.lineWidth = 6; for (const x of [742, 778]) { c.beginPath(); c.arc(x, 1365, 16, 0, 2 * Math.PI); c.stroke(); }
      marigold(c, 760, 1270, 16, 24, 14, K.genda, K.haldi);
      hook = HOOK.books[books - 1]; left = 600 - 24 * (books - 1);
    }
    text(c, hook, {x: 96, y: 1300, f: F.M5, size: 54, lines: 4, step: 66, balance: true, width: left - 126, color: K.chai});
    return `${num(s.count)} UPI payments in ${spanOf(s)}. ${inr(s.total)} in all. ${perDay} ${hook}`;
  }},
  {n: 3, slug: 'destination', name: '#1 destination', when: s => s.topSpend, draw(c, s) {
    // travel, bill and a null-kind business take the chai conversion (copy.md); any other kind (rent, or one added later) gets none.
    const t = s.topSpend, person = !!t.person, shown = nameShown(3, s), name = shown ? nice(t.name) : kindLabel(t.kind, person, t.count === 1), mid = shown ? name : low(name), kind = CONV[t.kind] ? t.kind : [null, undefined, 'travel', 'bill'].includes(t.kind) ? 'chai' : null;
    const [price, unit, basis, kicker] = CONV[kind] || [Infinity], units = person || t.count < 2 ? 0 : Math.floor(t.amt / price); // a single payment gets no conversion (QA Q10-L2)
    const word = t.kind === 'food' || t.kind === 'quick' ? ['order', 'orders'] : t.kind === 'ride' && shown ? ['ride', 'rides'] : ['payment', 'payments']; // a hidden ride's label already says "ride"
    const count = plural(t.count, ...word);
    base(c, K.sindoor, K.haldi, K.haldi, K.doodh);
    lead(c, person ? FUN.lead3Person : FUN.lead3, K.doodh);
    text(c, cut(name), {x: 96, y: 540, y2: 450, f: F.Y, size: 216, min: 144, lines: 2, wmax: 120, wmin: 96, color: K.doodh}); // D12: 2-line names clear the count
    text(c, count, {x: 96, y: 720, f: F.Y, size: 108, min: 72, color: K.doodh});
    // A person's name never sits next to ₹, and a conversion would give the ₹ away, so the fallback is a count and two glasses.
    if (person) {
      quip(c, 'That’s a lot of cutting chai together.', 800, K.doodh);
      glyph3(c, ICON3.person);
      return `${FUN.lead3Person}: ${mid}. ${plural(t.count, 'payment', 'payments')}. That’s a lot of cutting chai together.`;
    }
    text(c, `${inr(t.amt)} in all`, {x: 96, y: 800, f: F.M5, size: 54, min: 42, color: K.doodh});
    if (units >= 2) {
      if (kind === 'food' || kind === 'chai') ICON3[kind](c); else glyph3(c, ICON3[kind]);
      text(c, num(units), {x: 384, y: 1120, f: F.Y, size: 180, min: 108, width: 600, color: K.doodh});
      text(c, unit, {x: 384, y: 1200, f: F.M8, size: 54, lines: 2, step: 63, balance: true, width: 600, color: K.doodh});
      text(c, basis, {x: 96, y: 1300, f: F.M5, size: 42, color: K.doodh});
    }
    return `${FUN.lead3} ${mid}. ${count}. ${units >= 2 ? kicker(inr(t.amt), num(units)) : inr(t.amt) + ' in all.'}`;
  }},
  {n: 4, slug: 'loyal', name: 'Most loyal', when: s => s.topPerson && s.topPerson.count >= 3, draw(c, s) {
    const p = s.topPerson, name = nice(p.name), per = Math.ceil(p.count / 154), dots = Math.ceil(p.count / per);
    base(c, K.mor, K.haldi, K.haldi, K.doodh);
    lead(c, FUN.lead4, K.doodh);
    text(c, name, {x: 96, y: 540, f: F.Y, size: 216, min: 108, color: K.haldi});
    text(c, `${plural(p.count, 'payment', 'payments')} ${partYear(s) ? 'in ' + spanOf(s) : 'this year'}`, {x: 96, y: 650, f: F.M8, size: 54, min: 42, color: K.doodh});
    c.fillStyle = K.haldi;
    for (let i = 0; i < dots; i++) dot(c, 116 + 848 / 13 * (i % 14), 740 + 63 * Math.floor(i / 14), 20); // outer edges on 96 and 984
    text(c, per === 1 ? 'Each dot is one payment' : `Each dot is ${per} payments`, {x: 96, y: Math.max(900, 740 + 63 * Math.floor((dots - 1) / 14) + 90), f: F.M5, size: 42, color: K.doodh});
    return `${FUN.lead4}: ${name}. ${plural(p.count, 'payment', 'payments')}. You two have a whole routine.`;
  }},
  {n: 5, slug: 'peak-hour', name: 'Peak hour', when: s => s.peakHour != null, draw(c, s) {
    const h = s.peakHour, v = s.hourly, max = Math.max(...v) || 1, night = typeOf(s).clock === 'night', ink = night ? K.doodh : K.chai;
    base(c, night ? K.neel : K.doodh, K.mor, night ? K.haldi : K.mor, ink);
    if (night) moon(c, 0, K.neel);
    else skyAt(c, () => { // the sun: haldi disc and 12 genda rays
      c.fillStyle = K.haldi; dot(c, 880, 250, 64);
      c.strokeStyle = K.genda; c.lineWidth = 10; c.lineCap = 'round';
      for (let i = 0; i < 12; i++) { const a = rad(30 * i); c.beginPath(); c.moveTo(880 + 80 * Math.cos(a), 250 + 80 * Math.sin(a)); c.lineTo(880 + 104 * Math.cos(a), 250 + 104 * Math.sin(a)); c.stroke(); }
      c.lineCap = 'butt';
    });
    text(c, 'Your wallet’s favourite hour', {x: 96, y: 312, f: F.M8, size: 63, min: 42, width: 640, color: ink});
    text(c, hr(h, ' '), {x: 96, y: 600, f: F.Y, size: 288, min: 180, gap: 0.16, color: ink});
    text(c, `${inr(v[h])} spent between ${between(h)}`, {x: 96, y: 700, f: F.M5, size: 54, min: 42, color: ink});
    const peakFill = night ? K.haldi : K.sindoor, rest = night ? '#7FA0C8' : K.bar;
    for (let i = 0; i < 24; i++) {
      const bh = Math.max(8, 440 * v[i] / max);
      c.fillStyle = i === h ? peakFill : rest; pill(c, 102 + 37 * i, 1290 - bh, 25, bh, [8, 8, 0, 0]);
    }
    c.fillStyle = rest; c.fillRect(96, 1290, 888, 3);
    c.fillStyle = night ? K.doodh : K.chai2; c.font = F.M5(42); c.textAlign = 'left'; c.fillText(hr(0), 96, 1350);
    c.textAlign = 'center'; for (const a of [6, 12, 18]) c.fillText(hr(a), 96 + 37 * a + 18.5, 1350);
    const hook = peakHook(h);
    quip(c, hook, 1470, ink);
    return `${hr(h)} is your wallet’s favourite hour, with ${inr(v[h])} spent between ${between(h)}. ${hook}`;
  }},
  {n: 6, slug: 'after-10', name: 'After 10 PM', when: s => s.late && s.late.count >= 3, draw(c, s) {
    const l = s.late, split = (l.food || 0) + (l.quick || 0), phase = l.count >= 60 ? 3 : l.count >= 30 ? 2 : l.count >= 10 ? 1 : 0;
    base(c, K.raat, K.neel, K.haldi, K.doodh);
    moon(c, phase, K.raat);
    text(c, 'After 10 PM', {x: 96, y: 312, f: F.M8, size: 63, min: 48, width: 640, color: K.doodh});
    text(c, inr(l.amt), {x: 96, y: 640, f: F.Y, size: 220, min: 108, rupee: true, color: K.haldi});
    text(c, `on ${plural(l.count, 'late-night order', 'late-night orders')}`, {x: 96, y: 764, f: F.M8, size: 63, min: 48, color: K.doodh});
    if (split) for (const [label, amt, y] of [['Food delivery', l.food || 0, 924], ['Quick commerce', l.quick || 0, 1084]]) {
      text(c, label, {x: 96, y, f: F.M8, size: 54, color: K.doodh});
      text(c, inr(amt), {x: 984, y, f: F.M8, size: 54, width: 400, color: K.doodh, align: 'right'});
      c.fillStyle = K.track; pill(c, 96, y + 30, 888, 30, 15);
      c.fillStyle = K.haldi; pill(c, 96, y + 30, Math.max(30, 888 * amt / split), 30, 15);
    }
    quip(c, HOOK.moon[phase], 1314, K.doodh);
    return `After 10 PM, you ordered ${num(l.count)} times, ${inr(l.amt)} in all. ${HOOK.moon[phase]}`;
  }},
  {n: 7, slug: 'streak', name: 'Streak', when: s => s.streak && s.streak.days >= 3, draw(c, s) {
    const k = s.streak, br = s.deliveryBreak, kicker = `Every day from ${dm(k.from)} to ${dm(k.to)}.`;
    const band = k.days >= 100 ? 3 : k.days >= 30 ? 2 : k.days >= 7 ? 1 : 0, n = [5, 9, 13, 17][band], sc = Math.min(1, 13 / n);
    base(c, K.mehendi, K.genda, K.genda, K.doodh);
    lead(c, 'Your longest UPI streak', K.doodh);
    text(c, num(k.days), {x: 96, y: 600, f: F.Y, size: 288, min: 144, color: K.haldi});
    text(c, 'days in a row', {x: 96, y: 700, f: F.M8, size: 63, color: K.doodh});
    text(c, kicker, {x: 96, y: 790, f: F.M5, size: 54, min: 42, color: K.doodh});
    // The object follows type.rhythm. Steady: the marigold garland, one unbroken string, more flowers for longer streaks.
    // Bursty: 9 rani and haldi sparks on the same curve, and no garland hook, since those lines talk about the garland.
    const steady = typeOf(s).rhythm === 'steady', hook = steady ? HOOK.garland[band] : '';
    c.strokeStyle = K.doodh; c.lineWidth = 4; c.stroke(new Path2D('M96 900Q540 1180 984 900'));
    const along = t => [(1 - t) ** 2 * 96 + 2 * (1 - t) * t * 540 + t * t * 984, (1 - t) ** 2 * 900 + 2 * (1 - t) * t * 1180 + t * t * 900];
    if (steady) for (let i = 0; i < n; i++) { const [x, y] = along((i + 1) / (n + 1)); marigold(c, x, y, 16 * sc, 22 * sc, 12 * sc, i % 2 ? K.haldi : K.genda, K.sindoor); }
    else for (let i = 0; i < 9; i++) { const [x, y] = along((i + 1) / 10); c.fillStyle = i % 2 ? K.haldi : K.rani; c.fill(sparkle(x, y, 12 + 16 * ((i * 5) % 9) / 8)); }
    // Under 3 days the delivery break reads like a dig, so the band hook takes its place; otherwise the hook sits under the break.
    if (br >= 3) {
      text(c, 'Longest break from delivery apps', {x: 96, y: 1190, f: F.M8, size: 54, min: 42, color: K.doodh});
      text(c, plural(br, 'day', 'days'), {x: 96, y: 1340, f: F.Y, size: 144, min: 96, gap: 0.16, color: K.haldi});
      if (hook) text(c, hook, {x: 96, y: 1420, f: F.M5, size: 42, lines: 2, step: 52, balance: true, color: K.doodh});
    } else quip(c, hook || 'Not a single day off. Respect.', 1230, K.doodh);
    return `${num(k.days)} days in a row with a UPI payment. ${kicker}${br >= 3 ? ` Your longest break from delivery apps lasted ${br} days.` : ''} ${hook}`.trim();
  }},
  {n: 8, slug: 'biggest', name: 'Biggest payment', when: s => s.biggest, draw(c, s) {
    const b = s.biggest, shown = nameShown(8, s), name = shown ? nice(b.name) : kindLabel(b.kind, false, true); // the biggest payment is one payment
    const teeth = (y, d) => { let p = `M120 ${y}`; for (let x = 120; x <= 920; x += 40) p += `L${x + 20} ${y + d}L${x + 40} ${y}`; return new Path2D(p + 'Z'); };
    base(c, K.rani, K.genda, K.genda, K.doodh);
    lead(c, 'Your biggest payment was', K.doodh);
    c.fillStyle = K.doodh; c.fillRect(120, 400, 840, 1080); c.fill(teeth(400, -20)); c.fill(teeth(1480, 20));
    text(c, 'Paid to', {x: 184, y: 490, f: F.M5, size: 42, color: K.chai2});
    text(c, cut(name), {x: 184, y: 660, y2: 590, f: F.Y, size: 180, min: 120, lines: 2, wmax: 112, wmin: 84, width: 712, color: K.chai});
    c.strokeStyle = K.chai2; c.lineWidth = 4; c.setLineDash([16, 12]); c.beginPath(); c.moveTo(184, 760); c.lineTo(896, 760); c.stroke(); c.setLineDash([]);
    text(c, 'Amount', {x: 184, y: 850, f: F.M5, size: 42, color: K.chai2});
    text(c, inr(b.amount), {x: 184, y: 1040, f: F.Y, size: 176, min: 108, width: 712, rupee: true, color: K.chai});
    if (b.date) text(c, day(b.date), {x: 184, y: 1130, f: F.M8, size: 54, width: 712, color: K.chai});
    text(c, `1 of ${plural(s.count, 'payment', 'payments')}`, {x: 184, y: 1300, f: F.M5, size: 42, width: 400, color: K.chai2});
    c.save(); c.translate(760, 1310); c.rotate(-12 * Math.PI / 180); c.strokeStyle = K.rani;
    c.lineWidth = 8; c.beginPath(); c.arc(0, 0, 104, 0, 2 * Math.PI); c.stroke();
    c.lineWidth = 3; c.beginPath(); c.arc(0, 0, 88, 0, 2 * Math.PI); c.stroke();
    c.fillStyle = K.rani; c.font = F.Y(72); c.textAlign = 'center'; c.fillText('Paid', 0, 24); c.restore();
    return `Your biggest payment was ${inr(b.amount)}. To ${shown ? name : low(name)}${b.date ? ', on ' + dm(b.date) : ''}. Big moves only.`;
  }},
  {n: 9, slug: 'persona', name: 'Personality', draw(c, s, t = Infinity) {
    // design.md D9's badge layout (supersedes D8's numbers) with D7's reveal: each part eases in over its own window; t >= 2600
    // is the final frame. The chip row's space is always kept, so the card looks the same with or without badges.
    // One idea per band: the rarity line, the type's reveal lines and the match reason live in note() (aria-label, desktop rail).
    const P = (start, dur) => { const p = Math.min(1, Math.max(0, (t - start) / dur)); return 1 - (1 - p) ** 3; };
    const ty = typeOf(s), code = TYPES[ty.code] ? ty.code : 'day-steady-brands-bada', [name, r1, r2] = TYPES[code], [match, why] = MATCH[code];
    const mod = FLAVOR[s.flavor] ? FLAVOR[s.flavor][1] : '', traits = `${ty.clock[0].toUpperCase() + ty.clock.slice(1)}, ${ty.rhythm}, ${ty.circle}, ${ty.ticket}`;
    const [phrase, mname] = match.split(': '), flip = {...ty, clock: ty.clock === 'day' ? 'night' : 'day'};
    flip.code = `${flip.clock}-${ty.rhythm}-${ty.circle}-${ty.ticket}`;
    base(c, K.genda, K.rani, K.rani, K.chai);
    lead(c, FUN.lead9, K.chai, true);
    c.globalAlpha = P(0, 200); c.fillStyle = K.doodh; c.fillRect(300, 376, 480, 480); c.globalAlpha = 1;
    c.strokeStyle = theme[0]; c.lineWidth = 8; c.lineJoin = 'round';
    c.setLineDash([1920, 1920]); c.lineDashOffset = 1920 * (1 - P(0, 400)); c.strokeRect(300, 376, 480, 480);
    c.setLineDash([1358, 1358]); c.lineDashOffset = 1358 * (1 - P(500, 400)); c.stroke(new Path2D('M540 376L780 616L540 856L300 616Z'));
    c.setLineDash([]); c.lineDashOffset = 0;
    const pd = P(250, 400);
    if (pd > 0) { c.beginPath(); c.moveTo(300, 376); c.lineTo(300 + 480 * pd, 376 + 480 * pd); c.moveTo(780, 376); c.lineTo(780 - 480 * pd, 376 + 480 * pd); c.stroke(); }
    // the spread glyph: one emblem per trait in the four kendra houses, the flavour badge where the diagonals cross
    const em = (x, y, start, fn) => { const p = P(start, 260); if (!p) return; c.globalAlpha = p; at(c, x, y, 1.75 * (0.6 + 0.4 * p), fn); c.globalAlpha = 1; };
    em(540, 496, 800, EMBLEM[ty.clock]); em(420, 616, 980, EMBLEM[ty.circle]); em(660, 616, 1160, EMBLEM[ty.ticket]); em(540, 736, 1340, EMBLEM[ty.rhythm]);
    const pb = P(1560, 360);
    if (pb) { c.save(); c.globalAlpha = pb; c.translate(540, 616); c.rotate(rad(-30 * (1 - pb))); c.scale(1.5 * (1.5 - 0.5 * pb), 1.5 * (1.5 - 0.5 * pb)); badge(c, s.flavor); c.restore(); }
    // copy.md's reveal lines, in the traits slot every 480 ms, until the traits fade in over them (on screen only)
    const pt = P(1900, 300), pn = P(2050, 400), pl = P(2300, 300);
    if (t < 2200) {
      const lines = ['Drawing your kundli…', hasHours(s) ? 'Reading 24 hours of payments…' : 'Reading your payments…', 'Counting your chai stops…', 'Checking your night sky…', 'Placing your planets…'];
      c.globalAlpha = 1 - pt; text(c, lines[Math.min(4, Math.floor(Math.max(0, t) / 480))], {x: 540, y: 918, f: F.M5, size: 42, color: K.chai, align: 'center'});
    }
    c.globalAlpha = pt;
    text(c, traits, {x: 540, y: 918 + 16 * (1 - pt), f: F.M8, size: 48, min: 40, color: K.chai, align: 'center'});
    c.globalAlpha = pn;
    text(c, name, {x: 540, y: 1064 + 24 * (1 - pn), y2: 1012 + 24 * (1 - pn), f: F.Y, size: 144, min: 108, lines: 2, wmax: 104, wmin: 84, color: K.chai, align: 'center'});
    c.globalAlpha = pl;
    if (mod) text(c, mod, {x: 540, y: 1196, f: F.M8, size: 54, min: 42, color: K.chai, align: 'center'});
    chipRow(c, badgesOf(s)); // the chips fade in with the flavour line
    c.globalAlpha = 1;
    // the best match: the same type with the clock flipped, glyph in the person's flavour
    c.fillStyle = K.doodh; rr(c, 120, 1336, 840, 180, 28); c.fill();
    at(c, 226, 1426, 0.58, cc => compactGlyph(cc, {...s, type: flip}));
    text(c, phrase, {x: 320, y: 1400, f: F.M5, size: 42, min: 36, width: 610, color: K.chai2});
    text(c, mname, {x: 320, y: 1482, f: F.Y, size: 72, min: 36, width: 610, color: K.chai}); // D8 says 48; the two longest names need ~40
    text(c, 'Know one? Tag them.', {x: 984, y: 1626, f: F.M8, size: 42, min: 32, width: 500, color: K.chai, align: 'right'});
    return `${FUN.lead9} ${name}${mod ? ', ' + mod : ''}. ${traits}. ${this.note(s)} ${match}. Know one? Tag them.`;
  }, note(s) {
    const code = TYPES[typeOf(s).code] ? typeOf(s).code : 'day-steady-brands-bada', [, r1, r2] = TYPES[code];
    return `${r1} ${r2} ${BADGE[s.flavor] ? '1 of 16 spending types, in 1 of 7 flavours.' : '1 of 16 spending types.'} ${MATCH[code][1]}${badgesOf(s).length ? ' Badges: ' + badgeNote(s) : ''}`;
  }},
  {n: 10, slug: 'kundli', name: 'Kundli summary grid', draw(c, s) {
    // The year as one South Indian chart (design.md D8). No ₹ and no person's name, by construction; the owner name is the user's own.
    const pname = typeName(s), period = s.firstDate && s.lastDate ? range(s.firstDate, s.lastDate) : '', accent = theme[0];
    const head = owner ? FUN.head10Named(owner, spanOf(s, true)) : FUN.head10(spanOf(s));
    const G = 420, R = 220, r1 = G + R, r2 = G + 2 * R, r3 = G + 3 * R, G1 = G + 4 * R;
    base(c, K.haldi, K.sindoor, K.sindoor, K.chai);
    text(c, head, {x: 540, y: 312, y2: 254, f: F.M8, size: 63, min: owner ? 54 : 48, lines: 2, wmax: 54, wmin: 44, step: 58, balance: true, color: K.chai, align: 'center'}); // 2 lines for a long name or a part-year period
    if (period) text(c, period, {x: 540, y: 372, f: F.M5, size: 42, color: K.chai, align: 'center'});
    c.fillStyle = K.doodh; c.fillRect(318, r1, 444, 2 * R);
    // the lit house follows type.circle: people lights "People paid", brands lights "#1 place"
    if (typeOf(s).circle === 'people') c.fillRect(96, r2, 222, R); else c.fillRect(318, G, 444, R);
    c.strokeStyle = accent; c.lineWidth = 6;
    c.stroke(new Path2D(`M318 ${G}V${G1}M762 ${G}V${G1}M96 ${r1}H984M96 ${r3}H984M96 ${r2}H318M762 ${r2}H984`));
    c.lineWidth = 8; c.strokeRect(96, G, 888, 4 * R);
    const earned = badgesOf(s);
    [[207, G], [873, G], [207, r3], [873, r3]].forEach(([x, top], i) => {
      const b = earned[i];
      if (!b) return marigold(c, x, top + R / 2, 20, 30, 18, K.genda, accent);
      at(c, x, top + 72, 2, cc => { b.icon(cc); cc.strokeStyle = K.doodh; cc.lineWidth = 1.5; cc.beginPath(); cc.arc(0, 0, 20, 0, 2 * Math.PI); cc.stroke(); });
      text(c, b.name, {x, y: top + 156, f: F.M8, size: 42, min: 36, lines: 2, wmax: 42, wmin: 36, step: 44, balance: true, width: 190, color: K.chai, align: 'center'});
    });
    // The centre house: the rangoli and the type's name (card 9 already shows the emblems).
    rangoli(c, 540, 770, 120, s);
    text(c, pname, {x: 540, y: 966, y2: 966, f: F.Y, size: 52, min: 52, lines: 2, wmax: 52, wmin: 40, k: 1.05, width: 404, color: K.chai, align: 'center'});
    // A house whose card was gated out, or whose value is null, holds a marigold instead.
    const house = (x0, x1, y0, value, label) => {
      const x = (x0 + x1) / 2, width = x1 - x0 - 32;
      if (value == null) return marigold(c, x, y0 + R / 2, 20, 30, 18, K.genda, accent);
      const wide = x1 - x0 > 300, last = wide
        ? text(c, value, {x, y: y0 + 102, y2: y0 + 84, f: F.Y, size: 96, min: 64, lines: 2, wmax: 56, wmin: 44, width, gap: 0.16, color: K.chai, align: 'center'})
        : text(c, value, {x, y: y0 + 102, f: F.Y, size: 84, min: 48, width, gap: 0.16, color: K.chai, align: 'center'});
      // wide cells hold descenders ("Swiggy", "days"), so their label sits 14px lower (design.md D11)
      text(c, label, {x, y: wide ? Math.max(y0 + 170, last + 62) : Math.max(y0 + 156, last + 48), f: F.M5, size: 42, lines: 2, step: 44, balance: true, width, color: K.chai, align: 'center'});
    };
    // The #1 place is named only when the brand map knows it (a missing `known` counts as false); else copy's kind label.
    const t = s.topSpend, top = t && !t.person ? (t.known ? cut(nice(t.name)) : kindLabel(t.kind, false, t.count === 1)) : null;
    const streak = s.streak && s.streak.days >= 3 ? plural(s.streak.days, 'day', 'days') : null;
    const peak = s.peakHour != null ? hr(s.peakHour, ' ') : null;
    const late = s.late && (s.late.count === 0 || s.late.count >= 3) ? num(s.late.count) : null; // zero stays "0": a nice flex
    const people = s.people != null ? num(s.people) : null;
    house(318, 762, G, top, '#1 place');
    house(318, 762, r3, streak, 'Longest streak');
    house(96, 318, r1, num(s.count), 'Payments');
    house(762, 984, r1, peak, 'Peak hour');
    house(96, 318, r2, people, 'People paid');
    house(762, 984, r2, late, 'After 10 PM');
    // The 2027 sneak peek strip: one free prediction's first sentence, one line. The unlock nudge is a viewer toast, never here.
    const peek = sneakPeek(s);
    c.fillStyle = K.doodh; rr(c, 96, 1336, 888, 100, 24); c.fill();
    c.fillStyle = K.sindoor; c.fill(sparkle(140, 1384, 16));
    text(c, peek, {x: 172, y: 1400, f: F.M8, size: 42, min: 36, width: 784, color: K.chai});
    text(c, 'Your statement never left your phone.', {x: 540, y: 1512, f: F.M5, size: 42, color: K.chai, align: 'center'});
    text(c, '#KharchaKundli', {x: 984, y: 1626, f: F.M8, size: 42, width: 480, color: K.chai, align: 'right'});
    return [`${head}${period ? ', ' + period : ''}.`, top && `#1 place: ${top}.`, `${num(s.count)} payments.`, peak && `Peak hour: ${peak}.`,
      people && `${people} people paid.`, late && `${late} orders after 10 PM.`, streak && `Longest streak: ${streak}.`, `${pname}.`,
      badgesOf(s).length && `Badges: ${badgesOf(s).map(b => b.name).join(', ')}.`, peek].filter(Boolean).join(' ');
  }, note(s) {
    return badgeNote(s);
  }},
];
// ---- Card 11: the secret 2027 Kharcha Forecast. Just for fun: no ₹, no names, no advice. ----
let forecastUnlocked = false; // page memory only, never stored; set by the first share or download of any card
const TREND_LINES = {
  food: ['Jupiter enters your biryani house. Bigger feasts ahead.', 'Saturn guards your kitchen. Home-cooked days ahead.', 'The stars keep your food orders exactly as they are.'],
  quick: ['Mercury rushes in. More 10-minute deliveries ahead.', 'Mercury slows down. Fewer doorbells, calmer evenings.', 'Mercury holds steady. Your delivery rhythm stays put.'],
  ride: ['Mars takes the wheel. More auto rides on the way.', 'Your stars park the car. More walks in 2027.', 'Your rides keep the same route through 2027.'],
  shop: ['Venus visits the bazaar. Your shopping bag gets fuller.', 'Venus rests. Your shopping bag gets a little lighter.', 'Venus window-shops. Your bag stays just as full.'],
  sub: ['Neptune adds a new app to your home screen.', 'Neptune clears the clutter. One subscription says bye.', 'Your subscriptions renew on time, as the stars intended.'],
  bill: ['Saturn brings more bills, and you’ll pay them all on time.', 'Saturn eases up. Fewer bills land on your doorstep.', 'Bills arrive like clockwork, and so do you.'],
  people: ['The Moon fills your circle. More friends, more splits.', 'The Moon quiets your group chats. Fewer splits ahead.', 'Your circle stays the same, and so does your chai order.'],
  chhutta: ['Your chhutta star rises. More small payments ahead.', 'Your chhutta star rests. Fewer coins change hands.', 'The chai stall can count on you, same as ever.'],
  late: ['A bright Moon ahead. Late-night cravings grow stronger.', 'The Moon sets earlier. More sleep, fewer midnight orders.', 'The Moon keeps its schedule, and so do your midnight snacks.'],
  weekend: ['Weekends rise in your chart. Saturdays get busier.', 'Your weekends turn calm. More naps, fewer payments.', 'Weekends stay just as lively in 2027.'],
};
const TRAIT_LINES = {
  day: ['The Sun rules your chart. 2027 shines in daylight.', 'Morning chai and a clear sky. 2027 starts early for you.'],
  night: ['The Moon rules your chart. 2027 sparkles after dark.', 'Night owls rise in 2027. Keep a snack within reach.'],
  steady: ['Saturn loves a routine. Your streak carries into 2027.', 'Same time, same places. The stars approve of your rhythm.'],
  bursty: ['Comets ahead. Expect quiet weeks and a few big bursts.', 'Your chart sparkles in bursts. A few big days await.'],
  people: ['The Moon lights your circle. More chai with old friends.', 'Your people stay close in 2027, and so do the splits.'],
  brands: ['Venus favours your favourite shops. One more joins them.', 'A new favourite place enters your chart in 2027.'],
  chhutta: ['Small coins, big luck. Your chhutta star keeps shining.', 'Lots of little payments ahead, each one a small joy.'],
  bada: ['Jupiter favours big decisions. A major buy is in your stars.', 'Fewer, bigger moments ahead. You’ll choose them well.'],
};
const FLAVOR_LINES = {
  food: 'Jupiter blesses your plate. A new favourite biryani awaits.', quick: 'Mercury keeps your doorbell busy. Snacks arrive at speed.',
  ride: 'Mars clears your route. Smooth rides through 2027.', shop: 'Venus has a shopping bag ready. A great find is coming.',
  sub: 'Neptune queues a new show for your weekends.', bill: 'Saturn smiles on the punctual. Your bills stay on time.',
  travel: 'A long journey glows in your chart. Pack light.', person: 'The Moon blesses your people. Your circle grows warmer.',
  null: 'A small local shop becomes your new favourite in 2027.',
};
const GENERIC_LINES = ['The stars see more chai in your 2027. They always do.', 'Your 2027 kundli looks bright. Keep the QR codes handy.',
  'Not even Mercury retrograde can break a good UPI streak.', 'Rangoli season returns next December. Come back for yours.'];
// copy.md's order: the 3 strongest trends, then the flavour line, then one line per trait (rhythm, circle, clock, ticket;
// line 1 or 2 by count % 2), then the generic lines; never a repeat. An unknown subject or flavour is skipped.
function forecastLines(s) {
  const out = [], add = l => { if (l && !out.includes(l)) out.push(l); }, ty = typeOf(s), k = (s.count || 0) % 2;
  for (const tr of (Array.isArray(s.trends) ? s.trends : []).slice(0, 3)) add((TREND_LINES[tr.subject] || [])[{up: 0, down: 1, flat: 2}[tr.dir]]);
  add(FLAVOR_LINES[s.flavor == null ? 'null' : s.flavor]);
  for (const trait of [ty.rhythm, ty.circle, ty.clock, ty.ticket]) add((TRAIT_LINES[trait] || [])[k]);
  GENERIC_LINES.forEach(add);
  return out;
}
// Card 10's free sneak peek (design.md D8): "2027 sneak peek: " plus a prediction's first sentence, 44 characters at most.
// It takes the first line in pick order that fits; the clock trait's lines always do. The full forecast skips it.
const PEEK = '2027 sneak peek: ', firstSentence = l => l.split(/(?<=\.) /)[0];
function forecastPick(s) {
  const all = forecastLines(s), free = [...all, ...(TRAIT_LINES[typeOf(s).clock] || [])].find(l => (PEEK + firstSentence(l)).length <= 44) || all[0];
  return {free, full: all.filter(l => l !== free).slice(0, 4)};
}
const sneakPeek = s => PEEK + firstSentence(forecastPick(s).free);
// Each line gets the planet it names (Mercury, Venus and Neptune borrow the comet, Mars and Saturn shapes); none named: the stars.
const PLANET_NAME = l => (l.match(/Jupiter|Saturn|Mars|Venus|Mercury|Neptune|Moon|Sun|Comet/) || ['Your stars'])[0];
const PLANET_SHAPE = {Jupiter: 'jupiter', Saturn: 'saturn', Neptune: 'saturn', Mars: 'mars', Venus: 'mars', Mercury: 'mercury', Comet: 'comet', Moon: 'moon', Sun: 'sun', 'Your stars': 'stars'};
const PLANET = {
  mercury: c => { c.fillStyle = K.doodh; dot(c, 0, 0, 22); c.strokeStyle = K.haldi; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 30, 0, 2 * Math.PI); c.stroke(); },
  stars: c => { c.fillStyle = K.haldi; c.fill(sparkle(-16, 6, 18)); c.fill(sparkle(18, -14, 12)); c.fill(sparkle(20, 18, 8)); },
  sun: c => { c.strokeStyle = K.doodh; c.lineWidth = 6; c.lineCap = 'round'; for (let i = 0; i < 8; i++) { const a = rad(45 * i); c.beginPath(); c.moveTo(40 * Math.cos(a), 40 * Math.sin(a)); c.lineTo(56 * Math.cos(a), 56 * Math.sin(a)); c.stroke(); } c.lineCap = 'butt'; c.fillStyle = K.haldi; dot(c, 0, 0, 30); },
  moon: (c, g) => { c.fillStyle = K.haldi; dot(c, 0, 0, 44); c.fillStyle = g; dot(c, 18, -14, 36); },
  saturn: c => { c.fillStyle = K.doodh; dot(c, 0, 0, 34); c.strokeStyle = K.haldi; c.lineWidth = 7; c.beginPath(); c.ellipse(0, 0, 62, 16, rad(-18), 0, 2 * Math.PI); c.stroke(); },
  jupiter: (c, g) => { c.fillStyle = K.haldi; dot(c, 0, 0, 46); c.fillStyle = K.doodh; c.beginPath(); c.ellipse(0, -14, 43, 7, 0, 0, 2 * Math.PI); c.ellipse(0, 14, 43, 6, 0, 0, 2 * Math.PI); c.fill(); c.fillStyle = g; dot(c, 16, 26, 7); },
  comet: c => { c.strokeStyle = K.doodh; c.lineWidth = 5; c.lineCap = 'round'; c.stroke(new Path2D('M-12 -6L-64 -24M-8 -12L-50 -50M-2 -16L-22 -66')); c.lineCap = 'butt'; c.fillStyle = K.haldi; dot(c, 0, 0, 20); },
  mars: (c, g) => { c.fillStyle = K.haldi; dot(c, 0, 0, 34); c.fillStyle = g; dot(c, -10, -8, 7); dot(c, 12, 10, 5); },
};
const FORECAST = {n: 11, slug: 'forecast-2027', name: '2027 Kharcha Forecast', draw(c, s) {
  const g = theme[0], lines = forecastPick(s).full, n = lines.length, top0 = 450 + (4 - n) * 120;
  base(c, g, K.haldi, K.haldi, K.doodh);
  lead(c, 'Your 2027 Kharcha Forecast', K.doodh);
  const sub = s.trends && s.trends.length ? `Read from your ${spanOf(s)} trends, on your phone.` : `Read from your ${spanOf(s)} kundli, on your phone.`;
  text(c, sub, {x: 96, y: 384, f: F.M5, size: 42, min: 34, color: K.doodh});
  c.globalAlpha = 0.5; c.strokeStyle = K.doodh; c.lineWidth = 3; c.setLineDash([4, 14]);
  c.beginPath(); c.moveTo(176, top0 + 110); c.lineTo(176, top0 + 110 + 240 * (n - 1)); c.stroke();
  c.globalAlpha = 1; c.setLineDash([]);
  lines.forEach((l, i) => {
    const top = top0 + 240 * i, planet = PLANET_NAME(l);
    at(c, 176, top + 110, 1.2, cc => { cc.fillStyle = g; dot(cc, 0, 0, 70); PLANET[PLANET_SHAPE[planet]](cc, g); });
    text(c, planet, {x: 290, y: top + 70, f: F.M5, size: 42, color: K.doodh});
    text(c, l, {x: 290, y: top + 134, f: F.M8, size: 54, lines: 2, step: 64, balance: true, wmax: 54, wmin: 44, width: 694, color: K.doodh});
  });
  c.fillStyle = K.haldi; c.fill(sparkle(110, 1486, 16));
  text(c, 'Just for fun. Not financial advice.', {x: 140, y: 1500, f: F.M8, size: 42, color: K.doodh});
  return `Your 2027 Kharcha Forecast. ${sub} ${lines.join(' ')} Just for fun. Not financial advice.`;
}};
// The sealed teaser (design.md D7): no data on it, so it's safe to share, and sharing it counts as the unlocking share.
// u is the unlock's first phase (0 to 1): the seal grows and fades.
const SEALED = {n: 11, slug: 'secret-card', name: 'A secret card', draw(c, s, u = 0) {
  base(c, theme[0], K.haldi, K.haldi, K.doodh);
  lead(c, 'A secret card is waiting for you', K.doodh, true);
  c.globalAlpha = 0.28; c.strokeStyle = K.doodh; c.lineWidth = 6; c.lineJoin = 'round';
  c.stroke(new Path2D('M240 440L840 1040M840 440L240 1040M540 440L840 740L540 1040L240 740Z')); c.strokeRect(240, 440, 600, 600);
  c.globalAlpha = 1; c.fillStyle = K.haldi;
  for (const [x, y, r] of [[300, 500, 20], [790, 520, 14], [280, 980, 20], [800, 1000, 14], [540, 470, 20], [540, 1010, 14]]) c.fill(sparkle(x, y, r));
  if (u < 1) {
    c.save(); c.globalAlpha = 1 - u; c.translate(540, 740); c.scale(1 + 0.3 * u, 1 + 0.3 * u);
    c.fillStyle = K.haldi; dot(c, 0, 0, 128); c.strokeStyle = K.chai; c.lineWidth = 5; c.beginPath(); c.arc(0, 0, 108, 0, 2 * Math.PI); c.stroke();
    c.scale(4.2, 4.2); c.fillStyle = K.chai; pill(c, -9, -2, 18, 15, 3); c.lineWidth = 3; c.stroke(new Path2D('M-6 -2V-7a6 6 0 0 1 12 0V-2'));
    c.restore();
  }
  text(c, 'Your 2027 Kharcha Forecast', {x: 540, y: 1210, y2: 1210, f: F.Y, size: 108, min: 72, lines: 2, wmax: 96, wmin: 72, k: 1.05, color: K.doodh, align: 'center'});
  text(c, 'Share or download any card to unlock your 2027 forecast.', {x: 540, y: 1440, f: F.M8, size: 54, lines: 2, step: 64, balance: true, color: K.doodh, align: 'center'});
  return 'A secret card is waiting for you: your 2027 Kharcha Forecast. Share or download any card to unlock your 2027 forecast.';
}};
// Slot 11 of every deck: the sealed teaser until the unlock, then the forecast.
const SLOT11 = {n: 11, get slug() { return (forecastUnlocked ? FORECAST : SEALED).slug; }, get name() { return (forecastUnlocked ? FORECAST : SEALED).name; },
  draw: (c, s, t) => (forecastUnlocked ? FORECAST : SEALED).draw(c, s, t)};
// The moon on cards 5 and 6, phase 0–3: crescent, half, gibbous, full.
// Both are drawn in their original (880, 250) geometry, then placed at (900, 300) at 0.75 scale (design.md D10).
const skyAt = (c, fn) => { c.save(); c.translate(900, 300); c.scale(0.75, 0.75); c.translate(-880, -250); fn(); c.restore(); };
function moon(c, phase, sky) { skyAt(c, () => moonAt(c, phase, sky)); }
function moonAt(c, phase, sky) {
  c.fillStyle = K.haldi; dot(c, 880, 250, 96);
  if (phase === 3) { c.globalAlpha = 0.4; c.strokeStyle = K.haldi; c.lineWidth = 6; c.beginPath(); c.arc(880, 250, 112, 0, 2 * Math.PI); c.stroke(); c.globalAlpha = 1; return; }
  // The cut-out takes the card's ground (design.md D11). No clip: at (900, 300) and 0.75 scale the cuts stay clear of the band,
  // and an unclipped cut covers the disc's antialiased edge, so no hairline seam is left.
  c.fillStyle = sky;
  if (phase === 0) dot(c, 922, 214, 84); else if (phase === 1) c.fillRect(780, 150, 100, 200); else dot(c, 1010, 170, 84);
}
const cardsFor = s => CARDS.filter(k => !k.when || k.when(s));
const byN = n => CARDS[n - 1];
function paint(canvas, card, s, who = '', t) {
  const c = canvas.getContext('2d'), k = canvas.width / 1080;
  const ty = typeOf(s); theme = [(FLAVOR[s.flavor] || FLAVOR.ride)[0], MOTIF[`${ty.clock}-${ty.rhythm}`]]; owner = who;
  c.setTransform(k, 0, 0, k, 0, 0);
  return card.draw(c, s, t);
}
const blobOf = canvas => new Promise(r => canvas.toBlob(r, 'image/png'));
const fileName = (s, card) => `${BRAND.toLowerCase().replace(/\s+/g, '-')}-${s.year}-${String(card.n).padStart(2, '0')}-${card.slug}.png`;

// ---- reading files: everything stays in this tab ----
const panel = $('#panel');
let job = null, destroying = null;
function setState(name, focus = true) {
  for (const el of panel.children) el.hidden = el.dataset.state !== name;
  panel.classList.toggle('bare', name === 'pick'); // the first screen has no teal container; the task states keep it
  if (focus) panel.querySelector(`[data-state=${name}] .panel-title`).focus();
}
function cancelJob() {
  if (!job) return;
  job.cancelled = true; destroying = job.task?.destroy() || destroying; job.reject?.(); job = null;
}
const meter = $('#meter'), petals = $$('.spin .p');
petals.forEach((p, i) => { p.style.animationDelay = (i * 0.15 - 1.2) + 's'; });
function progress(p, n) {
  meter.hidden = !n; meter.setAttribute('aria-valuemax', n || 1); meter.setAttribute('aria-valuenow', p);
  meter.firstElementChild.style.width = n ? p / n * 100 + '%' : '0';
  $('#load-text').textContent = n ? `Page ${p} of ${n}` : 'Reading rows…';
  petals.forEach((el, i) => el.classList.toggle('on', !!n && i < Math.round(p / n * 8)));
}
function sniff(b, f) {
  const head = String.fromCharCode(...b.subarray(0, 1024));
  if (head.includes('%PDF-')) return 'pdf';
  if (head.startsWith('PK\x03\x04')) return 'zip';
  // D0 CF 11 E0 is the old binary Office container: HDFC and ICICI still send statements as .xls. We never parse it.
  if (head.startsWith('\xD0\xCF\x11\xE0')) return /\.docx?$/i.test(f.name) ? 'doc' : 'xls';
  if (/^(\x89PNG|\xFF\xD8\xFF|GIF8|.{4}ftyp(hei|mif|avi))/s.test(head)) return 'image';
  if (/\.csv$/i.test(f.name) || f.type === 'text/csv') return 'csv';
  return 'other';
}
const cell = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
function csvLines(t) {
  const rows = []; let row = [], v = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch !== '"') v += ch; else if (t[i + 1] === '"') { v += '"'; i++; } else q = false; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell(v)); v = ''; }
    else if (ch === '\n') { row.push(cell(v)); rows.push(row.join('\t')); row = []; v = ''; }
    else if (ch !== '\r') v += ch;
  }
  if (v || row.length) { row.push(cell(v)); rows.push(row.join('\t')); }
  return rows.filter(r => r.trim());
}
function unzip(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {}, td = new TextDecoder();
  let e = b.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) return out;
  for (let i = 0, p = dv.getUint32(e + 16, true), n = dv.getUint16(e + 10, true); i < n; i++) {
    const len = dv.getUint16(p + 28, true), local = dv.getUint32(p + 42, true);
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    out[td.decode(b.subarray(p + 46, p + 46 + len))] = {method: dv.getUint16(p + 10, true), data: b.subarray(start, start + dv.getUint32(p + 20, true))};
    p += 46 + len + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}
// A crafted zip can inflate a 1 MB file to gigabytes and freeze the tab. Real statements inflate to a few MB,
// so each file gets a 50 MB budget, counted as the bytes come out, and inflating stops the moment it runs out.
const tooBig = () => Object.assign(new Error('file inflates past the cap'), {kind: 'big'});
async function unzipText(entry, budget) {
  if ((budget.left -= entry.method === 0 ? entry.data.length : 0) < 0) throw tooBig();
  if (entry.method === 0) return new TextDecoder().decode(entry.data);
  const reader = new Blob([entry.data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), td = new TextDecoder();
  let out = '';
  for (let r; !(r = await reader.read()).done;) {
    if ((budget.left -= r.value.length) < 0) { reader.cancel(); throw tooBig(); }
    out += td.decode(r.value, {stream: true});
  }
  return out + td.decode();
}
async function xlsxLines(b) {
  const files = unzip(b), budget = {left: 50e6}, xml = async n => files[n] && new DOMParser().parseFromString(await unzipText(files[n], budget), 'application/xml');
  const tags = (doc, t) => doc ? Array.from(doc.getElementsByTagNameNS('*', t)) : [];
  // Every sheet, in workbook order: 2026 Paytm exports put a Summary sheet before the transactions. The parser skips non-transaction rows.
  const rels = {};
  for (const r of tags(await xml('xl/_rels/workbook.xml.rels'), 'Relationship')) { const t = r.getAttribute('Target') || ''; rels[r.getAttribute('Id')] = t[0] === '/' ? t.slice(1) : 'xl/' + t; }
  let sheets = tags(await xml('xl/workbook.xml'), 'sheet').map(s => rels[s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id')]).filter(n => files[n]);
  if (!sheets.length) sheets = Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, z) => parseInt(a.slice(19)) - parseInt(z.slice(19)));
  if (!sheets.length) throw Object.assign(new Error('not a spreadsheet'), {kind: files['word/document.xml'] ? 'doc' : 'other'});
  const strings = tags(await xml('xl/sharedStrings.xml'), 'si').map(si => si.textContent);
  const col = r => [...(r || '').replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const lines = [];
  for (const sheet of sheets) for (const row of tags(await xml(sheet), 'row')) {
    const cells = [];
    for (const c of tags(row, 'c')) {
      const t = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent;
      const i = col(c.getAttribute('r'));
      cells[i >= 0 ? i : cells.length] = cell(t === 's' ? strings[+v] : t === 'inlineStr' ? c.textContent : v);
    }
    const line = Array.from(cells, x => x ?? '').join('\t');
    if (line.trim()) lines.push(line);
  }
  return lines;
}
function askPassword(my, wrong) {
  return new Promise((resolve, reject) => {
    my.reject = reject;
    const pw = $('#pw');
    setState('password', false);
    $('#pw-err').hidden = !wrong;
    pw.setAttribute('aria-invalid', wrong);
    pw.setAttribute('aria-describedby', wrong ? 'pw-err pw-hint' : 'pw-hint');
    pw.value = ''; pw.type = 'password'; $('#pw-show').setAttribute('aria-pressed', false); pw.focus();
    $('#pw-form').onsubmit = e => { e.preventDefault(); const v = pw.value; pw.value = ''; my.reject = null; setState('loading'); resolve(v); };
  });
}
async function pdfLines(b, my) {
  // Never spin forever: wait up to 30 s for the reader, then say how to fix it (a reload while online).
  if (!pdfOk) $('#load-text').textContent = 'Getting the PDF reader ready…';
  const pdfjs = await Promise.race([pdfReady, new Promise((_, no) => setTimeout(no, 30000))])
    .catch(() => { throw Object.assign(new Error('PDF reader not loaded'), {kind: 'noreader'}); });
  await destroying;
  const task = my.task = pdfjs.getDocument({data: b, disableFontFace: true});
  task.onPassword = (update, reason) => askPassword(my, reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(update, () => {});
  const doc = await task.promise, lines = [];
  for (let p = 1; p <= doc.numPages && !my.cancelled; p++) {
    progress(p, doc.numPages);
    const page = await doc.getPage(p);
    for (const l of linesFromPdfItems((await page.getTextContent()).items)) lines.push(l);
    page.cleanup();
  }
  await task.destroy();
  return lines;
}
const KINDS = {doc: 'This looks like a Word document.', image: 'This looks like a photo or screenshot.', broken: 'This file looks damaged.', big: 'This file is too large to read.'};
function unsupported(kind) {
  job = null;
  const [title, help] = {
    xls: ['Your bank sent an old Excel file.', 'Download the PDF version from net banking instead. That one works.'],
    noreader: ['The PDF reader didn’t finish loading.', 'Turn the internet on, reload this page once, then choose your file again. After that it works offline too.'],
  }[kind] || ['Hmm, we can’t read this one yet.', `${KINDS[kind] || ''} Try a PhonePe, Google Pay, Paytm or bank statement.`.trim()];
  $('#bad-title').textContent = title; $('#bad-help').textContent = help;
  $('#bad-small').hidden = kind === 'xls' || kind === 'noreader';
  setState('unsupported');
}
let loaded = []; // the payments behind the open deck, page memory only, so "Add another statement" can merge
async function readFiles(files, add) {
  cancelJob();
  if (!files.length) return;
  const my = job = {};
  setState('loading'); progress(0, 0);
  try {
    let all = add ? loaded : [];
    for (const f of files) {
      progress(0, 0);
      const b = new Uint8Array(await f.arrayBuffer()), type = sniff(b, f);
      const lines = type === 'pdf' ? await pdfLines(b, my) : type === 'zip' ? await xlsxLines(b) : type === 'csv' ? csvLines(new TextDecoder(b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : 'utf-8').decode(b)) : null;
      if (my.cancelled) return;
      if (!lines) return unsupported(type);
      all = all.concat(parseLines(lines)); // overlapping statements: buildStats dedupes on ref (Code contract)
    }
    job = null;
    const s = buildStats(all);
    if (!s) {
      const dates = all.map(t => t.date).filter(Boolean).sort((a, z) => a - z);
      $('#empty-read').textContent = all.length ? `We read ${plural(all.length, 'transaction', 'transactions')}${dates.length ? ' from ' + range(dates[0], dates[dates.length - 1]) : ''}. ` : '';
      return setState('empty');
    }
    loaded = all;
    await fontsReady;
    if (add) { setState('pick', false); openViewer(s, 0, add.who); } else askOwner(s);
  } catch (e) {
    if (my.cancelled) return;
    job = null;
    unsupported(e.kind || (e.name === 'InvalidPDFException' ? 'broken' : ''));
  }
}
// "Whose kundli is this?": optional, 1–16 letters, spaces or apostrophes; the first word is used. Memory only.
function askOwner(s) {
  const form = $('#name-form'), input = $('#owner'), err = $('#owner-err');
  const done = who => { input.value = ''; err.hidden = true; input.removeAttribute('aria-invalid'); setState('pick', false); openViewer(s, 0, who); };
  setState('name', false); input.focus();
  form.onsubmit = e => {
    e.preventDefault();
    const v = input.value.trim();
    if (v && !/^[\p{L}'’ ]{1,16}$/u.test(v)) { err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'owner-err owner-note'); return input.focus(); }
    done(v.split(/\s+/)[0]);
  };
  $('#owner-skip').onclick = () => done('');
}
// "Add another statement" (part-year nudge): close the deck, read the new files with the loaded ones, reopen with the same name.
$('#f5').addEventListener('change', e => { const files = [...e.target.files], who = V.owner; e.target.value = ''; if (!files.length) return; dlg.close(); readFiles(files, {who}); });
panel.addEventListener('change', e => { if (e.target.type === 'file') { readFiles([...e.target.files]); e.target.value = ''; } });
$('[data-act=cancel]').onclick = () => { cancelJob(); setState('pick'); };
$('#pw-show').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on); $('#pw').type = on ? 'text' : 'password';
};

// Drag a file anywhere over the window. preventDefault everywhere so a dropped PDF never replaces the page.
const over = $('#over');
let drags = 0;
const dropOk = () => panel.querySelector('[data-state=loading]').hidden && !$('#viewer').open;
const hideOver = () => { drags = 0; over.hidden = true; };
addEventListener('dragenter', e => {
  if (!e.dataTransfer.types.includes('Files') || !dropOk()) return;
  if (drags++ === 0) { over.hidden = false; $('#drop-live').textContent = 'Drop to read your statement'; }
});
addEventListener('dragleave', () => { if (drags && --drags === 0) over.hidden = true; });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  if (!over.hidden && files.length) readFiles(files);
  hideOver();
});
addEventListener('keydown', e => { if (e.key === 'Escape') hideOver(); });

// ---- story viewer ----
const dlg = $('#viewer'), story = $('#story'), end = $('#end'), cv = $('#cv'), back = $('#cv-back'), bars = $('#progress'), stage = $('#stage');
const V = {s: null, owner: '', cards: [], i: 0, blob: null, tok: 0, revealed: false, guessed: false, anim: null, raf: 0, flipPending: false, files: null};
const pngs = n => Array.from({length: n}, (_, i) => new File([''], `card${i}.png`, {type: 'image/png'}));
const canShareFiles = (() => { try { return !!navigator.canShare?.({files: pngs(1)}); } catch { return false; } })();
// Shares send the image only, on every platform (CLAUDE.md Decisions; WebKit 251500 drops images sent with text, and WhatsApp
// on Android is untested). The caption goes to the clipboard instead. ?demo&cap=1 adds the caption as shared text, for a
// real-phone test only, and only while the sample deck is on screen: never for a statement someone loaded afterwards.
const capTest = () => { const q = new URLSearchParams(location.search); return q.has('demo') && q.get('cap') === '1'
  && [typeof SAMPLE_STATS !== 'undefined' && SAMPLE_STATS, typeof SAMPLE_STATS_ALT !== 'undefined' && SAMPLE_STATS_ALT].includes(V.s); };
function sharePayload(files, text) {
  const d = {files, text};
  try { if (!capTest() || !navigator.canShare?.(d)) delete d.text; } catch { delete d.text; }
  return d;
}
// "Share all cards" (phones): only where the share sheet takes several images at once; elsewhere people share card by card.
const canShareMany = (() => { try { return !!navigator.canShare?.({files: pngs(2)}); } catch { return false; } })();
$('#share-all').hidden = !canShareMany;
document.documentElement.classList.toggle('noshare', !canShareFiles);
function setPaused(p) {
  dlg.classList.toggle('paused', p);
  for (const b of $$('[data-act=pause]')) {
    b.setAttribute('aria-label', p ? 'Play' : 'Pause');
    const t = b.querySelector('span'); if (t) t.textContent = p ? 'Play' : 'Pause';
  }
}
// The phone bar's measured height (the hint may wrap, the switch row is always kept) feeds --bar, which sizes the card.
// It's the same on every card, so the card never changes size; desktop hides the bar and sizes the card its own way.
function fitBar() { const h = $('.bar').offsetHeight; if (h) story.style.setProperty('--bar', h + 'px'); }
addEventListener('resize', () => { if (!story.hidden) fitBar(); });
function openViewer(s, start = 0, who = V.owner) {
  V.s = s; V.owner = who; V.cards = [...cardsFor(s), SLOT11]; V.revealed = V.guessed = false;
  setPaused(reduce.matches);
  story.hidden = false; end.hidden = true;
  if (!dlg.open) { dlg.showModal(); dlg.focus(); }
  show(start); fitBar();
  $('#hint').hidden = start !== 0;
}
function show(i) {
  if (i >= V.cards.length) return showEnd();
  stopAnim(); endGuess();
  V.i = i = Math.max(0, i);
  const card = V.cards[i];
  $('#hint').hidden = true;
  back.getContext('2d').drawImage(cv, 0, 0);
  const label = `Card ${i + 1} of ${V.cards.length}. ${paint(cv, card, V.s, V.owner)}`;
  cv.setAttribute('aria-label', label); $('#card-live').textContent = label;
  $('#rail-note').textContent = card.note ? card.note(V.s) : ''; $('#rail-note').hidden = !$('#rail-note').textContent;
  placeToast();
  // the forecast hint: 1.5 s after card 10 first shows, while sealed, once per session
  if (card.n === 10 && !forecastUnlocked) setTimeout(() => { if (!forecastUnlocked && V.s) hint('Share or download any card to unlock your 2027 forecast.'); }, 1500);
  const sw = card.n === 3 || card.n === 8 || !!(card.n === 1 && V.s.first?.name && V.s.first.person);
  dlg.classList.add('named'); /* every phone card keeps the switch's row, so the card never resizes (design.md D12) */ $$('.name-sw').forEach(b => { b.hidden = !sw; b.setAttribute('aria-checked', sw && nameShown(card.n, V.s)); });
  bars.replaceChildren(...V.cards.map((k, n) => {
    const seg = document.createElement('span');
    seg.className = (n < i ? 'done' : n === i ? 'now' : '') + (k === SLOT11 && !forecastUnlocked ? ' sealed' : '');
    seg.append(document.createElement('i'));
    return seg;
  }));
  $('#count').textContent = `Card ${i + 1} of ${V.cards.length}`;
  $('#rail-title').textContent = card.name;
  $('#prev-dk').setAttribute('aria-disabled', i === 0);
  // Captured now, from the final frame, so a share or download never gets a mid-animation image.
  V.blob = null;
  const tok = ++V.tok;
  cv.toBlob(b => { if (tok === V.tok) V.blob = b; }, 'image/png');
  if (card === SLOT11 && forecastUnlocked && V.flipPending) { V.flipPending = false; flip(); }
  else if (card.n === 9 && !V.revealed) { V.revealed = true; reveal(card); }
  else if (card.n === 2 && !V.guessed) { V.guessed = true; guess(card); }
  else if (!reduce.matches) cv.animate([{opacity: 0}, {opacity: 1}], 150);
}
// ---- the card 9 reveal and the unlock flip: requestAnimationFrame over the already-captured final frame ----
const ease = p => 1 - (1 - p) ** 3;
// The reveal lines are drawn on the card itself (design.md D8); reduced motion shows the final frame at once.
function reveal(card) {
  if (reduce.matches) return;
  dlg.classList.add('revealing'); V.anim = 'reveal';
  const t0 = performance.now(), frame = now => {
    const t = now - t0;
    paint(cv, card, V.s, V.owner, t);
    if (t < 2600) V.raf = requestAnimationFrame(frame); else stopAnim();
  };
  V.raf = requestAnimationFrame(frame);
}
// The unlock moment (design.md D7): the seal grows and fades, the teaser squeezes shut, the forecast opens out.
function flip() {
  if (reduce.matches) return;
  const c = cv.getContext('2d'), face = document.createElement('canvas'), shut = document.createElement('canvas');
  face.width = shut.width = 1080; face.height = shut.height = 1920;
  paint(face, FORECAST, V.s, V.owner); paint(shut, SEALED, V.s, V.owner, 1);
  V.anim = 'flip';
  const t0 = performance.now(), frame = now => {
    const t = now - t0;
    if (t < 300) paint(cv, SEALED, V.s, V.owner, ease(t / 300));
    else {
      const sx = t < 500 ? 1 - ease((t - 300) / 200) : ease(Math.min(1, (t - 500) / 200));
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = K.raat; c.fillRect(0, 0, 1080, 1920);
      c.drawImage(t < 500 ? shut : face, 540 - 540 * sx, 0, 1080 * sx, 1920);
    }
    if (t < 700) V.raf = requestAnimationFrame(frame); else stopAnim();
  };
  V.raf = requestAnimationFrame(frame);
}
// Ends any animation at once on the final frame (also how a tap or key skips the reveal).
function stopAnim() {
  if (!V.anim) return;
  cancelAnimationFrame(V.raf); V.anim = null; dlg.classList.remove('revealing');
  if (V.s) paint(cv, V.cards[V.i], V.s, V.owner);
}
// ---- card 2's guess (copy.md "Guess before the reveal"): once per viewing, auto-advance held until a tap ----
// The real count plus decoys at about x0.6 and x1.5, all rounded the same way so the real one doesn't stand out.
function guessOptions(n) {
  const step = n < 100 ? 1 : n < 1000 ? 10 : 50, r = x => Math.max(1, Math.round(x / step) * step), real = r(n);
  let lo = r(n * 0.6), hi = r(n * 1.5);
  if (hi <= real) hi = real + step;
  if (lo >= real) lo = real - step;
  if (lo < 1) lo = hi + step;
  const opts = [real, lo, hi];
  for (let i = 2; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return {real, opts};
}
const REACT = {right: ['Spot on. You can read your own kundli.'], low: ['Higher than you guessed. Rahu hid a few from you.'],
  high: ['Fewer than you guessed. Calmer stars than you thought.'], skip: ['Here it is, no guessing needed.']}; // copy.md G16
// The canvas shows card 2 without its count; the exported image was already captured from the normal card in show().
function guess(card) {
  const {real, opts} = guessOptions(V.s.count), box = $('#guess-opts');
  paint(cv, card, V.s, V.owner, '?');
  const ask = `How many UPI payments did you make ${partYear(V.s) ? 'in ' + spanOf(V.s) : 'this year'}?`; $('#guess-q').textContent = ask;
  const label = `Card ${V.i + 1} of ${V.cards.length}. Quick guess first. ${ask}`;
  cv.setAttribute('aria-label', label); $('#card-live').textContent = label;
  box.replaceChildren(...opts.map(v => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn primary'; b.textContent = `About ${num(v)}`;
    b.onclick = () => answer(v === real ? 'right' : v < real ? 'low' : 'high');
    return b;
  }));
  $('#guess').hidden = false; dlg.classList.add('guessing');
  box.firstChild.focus({preventScroll: true});
}
function answer(kind) {
  const card = V.cards[V.i], line = REACT[kind][V.s.count % REACT[kind].length];
  endGuess();
  const label = `Card ${V.i + 1} of ${V.cards.length}. ${line} ${paint(cv, card, V.s, V.owner, line)}`;
  cv.setAttribute('aria-label', label); $('#card-live').textContent = label;
}
function endGuess() {
  const box = $('#guess');
  if (box.hidden) return;
  if (box.contains(document.activeElement)) dlg.focus();
  box.hidden = true; dlg.classList.remove('guessing');
}
// What a share or download sends: the card's normal final frame, never a guess, reveal or flip frame.
async function cardBlob(card) {
  if (V.blob) return V.blob;
  const off = document.createElement('canvas'); off.width = 1080; off.height = 1920;
  paint(off, card, V.s, V.owner);
  return blobOf(off);
}
// ---- unlocking the forecast: the first share or download of any card. Page memory only. ----
function unlock() {
  if (forecastUnlocked) return;
  forecastUnlocked = true; V.flipPending = true; V.files = null;
  toast(2, end.hidden ? 'Your 2027 forecast is unlocked. Swipe to the end.' : 'Your 2027 forecast is unlocked.', 'See it', () => { if (story.hidden) openViewer(V.s, V.cards.length - 1); else show(V.cards.length - 1); });
  if (!story.hidden && V.cards[V.i] === SLOT11) show(V.i);
  else { const seg = bars.children[V.cards.length - 1]; if (seg) seg.classList.remove('sealed'); }
  if (!end.hidden) { fcRow(); prepareAll(); }
}
// design.md D8 toast queue: one toast at a time. Priority 1 error or fallback, 2 unlock, 3 caption, 4 hint. A higher priority
// replaces the current toast at once; the rest wait, FIFO within a priority; no duplicate text; the queue holds 3.
const Q = {cur: null, q: [], t: 0, hints: new Set()};
function toast(pri, msg, label, act) {
  if (Q.cur?.msg === msg || Q.q.some(x => x.msg === msg)) return;
  const item = {pri, msg, label, act};
  if (!Q.cur || pri < Q.cur.pri) return showToast(item);
  Q.q.push(item); Q.q.sort((a, b) => a.pri - b.pri); // stable: FIFO within a priority
  if (Q.q.length > 3) Q.q.pop();
}
const hint = msg => { if (!Q.hints.has(msg)) { Q.hints.add(msg); toast(4, msg); } };
function showToast(item) {
  const el = $('#toast'), b = $('#toast-btn');
  clearTimeout(Q.t); Q.cur = item;
  $('#toast-text').textContent = item.msg; b.hidden = !item.label; b.textContent = item.label || '';
  el.classList.add('on');
  armToast();
}
// The timer never runs while the page is hidden (another app, or the phone's lock); coming back restarts it in full.
function armToast() { clearTimeout(Q.t); if (Q.cur && !document.hidden) Q.t = setTimeout(hideToast, Q.cur.label ? 6000 : 3500); }
// 150 ms fade, then a 300 ms gap before the next one.
function hideToast() {
  clearTimeout(Q.t); $('#toast').classList.remove('on');
  Q.t = setTimeout(() => { Q.cur = null; const next = Q.q.shift(); if (next) showToast(next); }, 450);
}
function clearToasts() { clearTimeout(Q.t); Q.cur = null; Q.q = []; $('#toast').classList.remove('on'); }
$('#toast').addEventListener('click', () => { const act = Q.cur?.act; hideToast(); act?.(); });
// Phones: inside the card stage, below the footer. Desktop: under the rail's Share link. End screen: the bottom of the dialog.
function placeToast() { const el = $('#toast'); if (!end.hidden) $('.end-acts').prepend(el); else if (desk.matches) $('.rail .name-sw').after(el); else stage.append(el); }
desk.addEventListener('change', placeToast);
// copy.md "Share caption": every share and download also copies the caption (Instagram ignores shared text, and WebKit
// shares the image only). If the clipboard refuses, a button offers it again; failing that, the toast shows it.
const caption = (card, s) => card.n === 10 ? FUN.caption10(spanOf(s))
  : card === SLOT11 && forecastUnlocked ? FUN.captionForecast : FUN.caption(spanOf(s));
// Copies in the tap (the clipboard needs the gesture) and resolves to whether it worked; captionToast says so afterwards.
function copyCaption(text) {
  try { return navigator.clipboard.writeText(text).then(() => true, () => false); } catch { return Promise.resolve(false); }
}
function captionToast(ok, text) {
  const copied = () => toast(3, 'Caption copied. Paste it in your chat or story.');
  if (ok) return copied();
  toast(3, 'Your caption with the link is ready.', 'Copy caption', () => navigator.clipboard.writeText(text).then(copied, () => toast(3, text)));
}
const copyAndSay = text => copyCaption(text).then(ok => captionToast(ok, text));
// Let the caption write land before the share sheet opens: a write still pending when the sheet takes focus can be refused
// (the suspected cause of Share all's empty paste on iPhone; unconfirmed). Capped at 300 ms so a stuck clipboard never
// blocks the share, and short enough that the tap still counts for navigator.share.
const settled = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
function showEnd() {
  const s = V.s, fig = $('#end-fig'), wasIn = story.contains(document.activeElement);
  fig.textContent = inr(s.impulse);
  const weekly = s.firstDate && s.lastDate && s.impulseCount ? ` That’s ${plural(s.impulseCount, 'order', 'orders')}, about ${inr(+(s.impulse / Math.max(1, days(s) / 7)).toPrecision(2))} a week.` : '';
  $('#end-line').textContent = `on food and 10-minute deliveries in ${spanOf(s)}.${weekly}`;
  const n = monthsOf(s); $('#nudge-row').hidden = !partYear(s);
  $('#nudge-text').textContent = n > 1 ? `This covers ${n} months. Add the full year for the real picture.` : `This is ${spanOf(s)} only. Add the full year for the real picture.`;
  story.hidden = true; end.hidden = false; dlg.scrollTop = 0;
  stopAnim(); fcRow(); prepareAll(); placeToast();
  fig.style.fontSize = '';
  if (!desk.matches && fig.scrollWidth > fig.clientWidth) fig.style.fontSize = '36px';
  if (wasIn) fig.focus();
}
bars.addEventListener('animationend', () => show(V.i + 1));
function fcRow() {
  if (!V.s) return;
  paint($('#fc-mini'), SLOT11, V.s, V.owner);
  $('#fc-t').textContent = forecastUnlocked ? 'Your 2027 Kharcha Forecast is ready' : 'Your 2027 forecast is sealed.';
  $('#fc-q').textContent = sneakPeek(V.s); $('#fc-q').hidden = forecastUnlocked;
  $('#fc-s').textContent = 'Share or download any card for the full forecast.'; $('#fc-s').hidden = forecastUnlocked;
  $('#fc-btn').textContent = forecastUnlocked ? 'See your forecast' : 'Share a card';
}
async function renderAll() {
  const off = document.createElement('canvas'), out = [], s = V.s;
  off.width = 1080; off.height = 1920;
  for (const card of V.cards) { if (V.s !== s) return null; paint(off, card, s, V.owner); out.push(new File([await blobOf(off)], fileName(s, card), {type: 'image/png'})); }
  return out;
}
function prepareAll() { if (!canShareMany) return; V.files = null; const s = V.s; renderAll().then(f => { if (V.s === s) V.files = f; }); }
async function shareAll() {
  const text = caption(V.cards[0], V.s), copying = copyCaption(text);
  const files = V.files || await renderAll();
  if (!files) return;
  await settled(copying, 300);
  try { await navigator.share(sharePayload(files, text)); unlock(); } catch (e) { if (e.name !== 'AbortError') toast(1, 'Your phone can’t share them all at once.', 'Save all', saveAll); }
  copying.then(ok => captionToast(ok, text)); // after the share sheet closes, so it isn't hidden under it
}
async function shareCard() {
  stopAnim(); setPaused(true);
  const card = V.cards[V.i], text = caption(card, V.s), copying = copyCaption(text);
  const file = new File([await cardBlob(card)], fileName(V.s, card), {type: 'image/png'});
  await settled(copying, 300);
  try { await navigator.share(sharePayload([file], text)); unlock(); }
  catch (e) { if (e.name !== 'AbortError') { download(file, file.name); toast(1, 'Couldn’t share. Saved the image instead.'); unlock(); } }
  copying.then(ok => captionToast(ok, text)); // after the share sheet closes, so it isn't hidden under it
}
// Download path is separate from Web Share: desktop makes it the main action.
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  dlg.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
async function saveCard() {
  stopAnim(); setPaused(true);
  const card = V.cards[V.i];
  copyAndSay(caption(card, V.s));
  download(await cardBlob(card), fileName(V.s, card));
  unlock();
}
let saving = false;
async function saveAll() {
  if (saving) return;
  saving = true; stopAnim(); setPaused(true); copyAndSay(caption(V.cards[0], V.s)); unlock();
  const labels = $$('.all-label'), say = t => labels.forEach(l => { l.textContent = t; }), n = V.cards.length;
  const off = document.createElement('canvas'); off.width = 1080; off.height = 1920;
  $('#all-note').hidden = false;
  for (const [k, card] of V.cards.entries()) {
    if (!V.s) break;
    say(`Saving ${k + 1} of ${n}…`);
    paint(off, card, V.s, V.owner);
    download(await blobOf(off), fileName(V.s, card));
    await new Promise(r => setTimeout(r, 400));
  }
  say(`Saved ${plural(n, 'card', 'cards')}`); $('#all-note').hidden = true; saving = false;
  setTimeout(() => { if (!saving) say('Download all cards'); }, 4000);
}
const ACTS = {
  pause: () => setPaused(!dlg.classList.contains('paused')),
  close: () => dlg.close(),
  prev: () => V.anim === 'reveal' ? stopAnim() : show(V.i - 1),
  next: () => V.anim === 'reveal' ? stopAnim() : show(V.i + 1),
  share: shareCard,
  save: saveCard,
  all: saveAll,
  replay: () => openViewer(V.s),
  shareall: shareAll,
  skipguess: () => answer('skip'),
  hidename: () => { const n = V.cards[V.i].n; nameFlip[n] = !nameFlip[n]; setPaused(true); show(V.i); },
  fcgo: () => { const list = [...cardsFor(V.s), SLOT11]; openViewer(V.s, forecastUnlocked ? list.length - 1 : list.findIndex(k => k.n === 10)); },
  restart: () => { dlg.close(); scrollTo(0, 0); },
};
let held = false, holdT;
dlg.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.classList.contains('tap') && held) { held = false; return; }
  ACTS[b.dataset.act]();
});
// Press and hold the card for 250 ms to pause; releasing resumes and doesn't navigate.
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('.icon-btn, .guess, .toast')) return;
  held = false; clearTimeout(holdT);
  holdT = setTimeout(() => { held = true; dlg.classList.add('hold'); }, 250);
});
for (const t of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(t, () => { clearTimeout(holdT); dlg.classList.remove('hold'); });
stage.addEventListener('contextmenu', e => e.preventDefault());
dlg.addEventListener('keydown', e => {
  if (story.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
  if (V.anim === 'reveal' && e.key !== 'Escape' && e.key !== 'Tab') { e.preventDefault(); return stopAnim(); }
  const go = {ArrowRight: V.i + 1, ArrowLeft: V.i - 1, Home: 0, End: V.cards.length - 1}[e.key];
  if (go != null) { e.preventDefault(); show(go); }
  else if (e.key === ' ' && (e.target === dlg || e.target.matches('.tap, .navb'))) { e.preventDefault(); ACTS.pause(); }
});
document.addEventListener('visibilitychange', () => { dlg.classList.toggle('away', document.hidden); if (Q.cur && $('#toast').classList.contains('on')) armToast(); });
dlg.addEventListener('close', () => {
  stopAnim(); clearToasts();
  V.s = null; V.files = null; endGuess(); dlg.classList.remove('named');
  for (const k in nameFlip) delete nameFlip[k]; V.owner = ''; V.cards = []; V.blob = null;
  cv.width = back.width = 1080;
  $('#f1').focus();
});
const syncDesk = () => { for (const t of $$('.tap')) t.tabIndex = desk.matches ? -1 : 0; };
desk.addEventListener('change', syncDesk); syncDesk();

// Waitlist link carries the channel tag from the landing URL (?src=ig etc.). A link is a navigation, not a request from this page.
const params = new URLSearchParams(location.search), src = params.get('src');
// Only the landing URL's channel tag goes along, never anything from the statement.
$('#waitlist').href = `${WAITLIST_URL}?src=${encodeURIComponent(/^[a-z]{1,12}$/.test(src || '') ? src : 'direct')}`;

// Sample cards on the landing page (phone strip, desktop fan) and ?demo, all from SAMPLE_STATS.
fontsReady.then(() => {
  for (const c of $$('#minis canvas')) paint(c, byN(+c.dataset.card), SAMPLE_STATS);
  const drawFan = () => {
    const fan = $('#fan');
    if (!desk.matches || fan.classList.contains('dealt')) return;
    for (const fc of fan.children) { const c = document.createElement('canvas'); c.width = 540; c.height = 960; paint(c, byN(+fc.dataset.card), SAMPLE_STATS); fc.append(c); }
    fan.classList.add('dealt');
  };
  drawFan(); desk.addEventListener('change', drawFan);
  // ?demo plays the sample year; ?demo=2 plays the contrasting one (a Daily Commuter), for reels and tests.
  if (params.has('demo')) {
    openViewer(params.get('demo') === '2' && typeof SAMPLE_STATS_ALT !== 'undefined' ? SAMPLE_STATS_ALT : SAMPLE_STATS, 0, '');
    // ?demo&at=N jumps to the Nth card, or at=end to the end screen, with the guess and the reveal already done (for shots and reels)
    const at = params.get('at'), n = Number(at);
    if (at === 'end' || (Number.isInteger(n) && n >= 1 && n <= V.cards.length)) { V.guessed = V.revealed = true; if (at === 'end') showEnd(); else show(n - 1); }
  }
});
}
