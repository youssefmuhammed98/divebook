// Small DOM and formatting helpers shared by the screens.

import { t as tr } from './lang.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function on(root, ev, sel, fn) {
  root.addEventListener(ev, (e) => {
    const t = e.target.closest(sel);
    if (t && root.contains(t)) fn(e, t);
  });
}

const CURRENCY = { EUR: '€', USD: '$', EGP: 'ج.م', GBP: '£' };
// In an English app the Egyptian pound is written EGP: «ج.م» inside an English
// line reads as two languages at once. The papers keep their own rule — the
// English ticket already prints EGP through print.js, the Arabic papers keep ج.م.
const CURRENCY_EN = { EGP: 'EGP' };

// The money a line prints in when nobody names a currency. It used to be the
// euro, always: a log line on an Egyptian pound ticket read «€60 → €120», and a
// centre reading its own log would notice. The app sets this to the centre's own
// currency as soon as the centre is known, so every formatter that leaves the
// currency out prints the centre's money rather than somebody else's.
// Empty until the centre is known: the app has no currency of its own to
// assume, and a hardcoded euro here stamped «€» on the money of a centre that
// sells in pounds. With nothing known the amount prints without a symbol.
let defaultCurrency = '';
export function currentCurrency() {
  return defaultCurrency;
}
export function setDefaultCurrency(code) {
  const c = String(code || '').trim().toUpperCase();
  if (c) defaultCurrency = c;
}
export function money(amount, currency = defaultCurrency) {
  const n = Number(amount || 0);
  // Grouped from a thousand up: «€ 86,800» is read at a glance, «€ 86800» is
  // counted digit by digit. Same separator the count cards use, so a big day
  // never shows «1,240 ضيف» beside an ungrouped figure.
  const s = n % 1 === 0 ? (Math.abs(n) >= 1000 ? n.toLocaleString('en-US') : String(n)) : n.toFixed(2);
  // Symbol first: the same string on the screen, in the QR image and on the
  // paper, so a price cannot read two ways.
  // The whole amount is isolated left-to-right (LRI … PDI) so the symbol stays
  // in front of the number in an Arabic line — "€ 65", and for an Arabic symbol
  // "ج.م 500", never "500 م.ج". A plain LRM was not enough for ج.م: the dot
  // inside it let the run split and the two letters came out reversed.
  const en = typeof document !== 'undefined' && document.documentElement.lang === 'en';
  // No currency named is not a euro: the amount prints on its own. An unknown
  // code prints as the code itself, never as another country's symbol.
  const code = String(currency || '').trim().toUpperCase();
  if (!code) return `\u2066${s}\u2069`;
  const sym = (en && CURRENCY_EN[code]) || CURRENCY[code] || code;
  return `\u2066${sym} ${s}\u2069`;
}

// What a person actually types into a number field, read as a number. The
// desk's keyboards are Arabic as often as English: ٤٥٠ is four hundred and
// fifty, ٫ is the decimal point, and a comma can be either a decimal comma
// (25,5) or a thousands separator (1,500). Number('٤٥٠') is NaN and
// Number('1,500') is 1.5, and both used to save the wrong money without a word.
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function readNumber(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return NaN;
  s = s
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/\u066B/g, '.') // the Arabic decimal separator
    .replace(/\u066C/g, '') // the Arabic thousands separator
    .replace(/[\s\u00A0]/g, '');
  if (s.includes(',') && s.includes('.')) {
    // Both present: the comma groups thousands, the dot is the decimal point.
    s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    // One comma with one or two digits after it is a decimal comma; three
    // digits after it, or more than one comma, is a thousands separator.
    s = parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
  }
  s = s.replace(/[^0-9.\-]/g, '');
  if (!/[0-9]/.test(s)) return NaN; // letters alone are not zero
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A clock time as the phone shows it. Timestamps are stored as UTC instants;
// printing the stored text directly put the log two hours behind the phone.
// A time and the AM/PM that belongs to it. The booking form stores a 24-hour
// time, so «14:00» needs no «PM»: printing both reads as a time nobody says.
// A time that already carries its own letters keeps them, and when only the
// slot is known the slot is all there is to print.
// The ticket number, in the one shape he settled on:
//   HRG + the day the ticket was issued as DDMMYYYY + the number, no separators
//   HRG2312202601, HRG2312202602, and the next day carries on: HRG2412202603
// The number is a continuous centre-wide count: two digits, growing past 99.
export function formatSerial(n, issueISO) {
  // This function mints a number; it does not reformat one that already exists.
  // Handed a serial by mistake it used to read it as a number, get nothing, and
  // answer «HRG-01» — which is what the boarding list printed on every row of a
  // full day, three digits short of the number on the guest's ticket. A string
  // that already looks like a serial comes back untouched.
  if (typeof n === 'string' && /[A-Za-z]/.test(n)) return n;
  const num = Math.max(1, Math.floor(Number(n) || 0));
  const [y, m, d] = String(issueISO || '').slice(0, 10).split('-');
  // His shape: HRG-261226-01. HRG, the date as YYMMDD, the ticket number, the
  // parts separated by hyphens so a person reading it aloud, or a guest typing
  // it back, cannot run the date into the number.
  const stamp = d && m && y ? `${y.slice(2)}${m}${d}` : '';
  const tail = String(num).padStart(2, '0');
  return stamp ? `HRG-${stamp}-${tail}` : `HRG-${tail}`;
}

// What a serial looks like wherever it is shown. A number issued in this shape
// is already whole and is printed exactly as stored; a ticket from an older
// build keeps whatever it was issued with, and a bare number is padded back to
// three digits so an old 014 never prints as 14.
export function padSerial(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^HRG\d{10,}$/.test(s)) return s;
  // The current shape, and the provisional one with its device tag: both are
  // already whole and print exactly as stored.
  if (/^HRG-\d{6}-\d{1,4}(-[A-Za-z0-9]{2,4})?$/.test(s)) return s;
  if (/^\d+$/.test(s)) return s.padStart(3, '0');
  return s;
}

export function timeText(t, slot) {
  const s = String(t == null ? '' : t).trim();
  const sl = String(slot == null ? '' : slot).trim();
  // No time is no time. It used to fall back to the AM/PM half, so an empty
  // departure printed «AM» on the ticket and in the edit form.
  if (!s) return '';
  if (/^\d{1,2}:\d{2}$/.test(s)) return s;
  return sl && !new RegExp('\\b' + sl + '\\b', 'i').test(s) ? `${s} ${sl}` : s;
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// One date on every screen: the day, the month in words, the year. The month in
// words settles 12/26 against 26/12 for good.
//
// The month is in the language of the screen. A half-Arabic date under an
// Arabic header — «الأحد 27 ديسمبر» in the bar, «27 Dec 2026» in the body — is
// the mix he keeps catching, so the screen says «27 ديسمبر 2026» and the English
// screen says «27 Dec 2026». The papers are English-only by his own rule and
// call fmtDateEn, so a sheet printed from an Arabic session still prints English.
const MON_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_SHORT_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export function fmtDate(iso, { lang } = {}) {
  if (!iso) return '';
  const [y, m, d] = String(iso).split('-');
  const mi = Number(m);
  if (!y || !mi || !Number(d)) return String(iso);
  const en = (lang || document.documentElement.lang || 'ar') === 'en';
  // An English date is one left-to-right run. Inside an Arabic sentence the
  // bidi rule pushed the day to the far end: «26 Dec 2026 · 22:15» printed as
  // «Dec 2026 · 22:15 26», which reads as a wrong date rather than a formatting
  // quirk, so FSI/PDI keeps the day in front of the month wherever it lands.
  if (en) return `\u2066${Number(d)} ${MON_SHORT[mi - 1]} ${y}\u2069`;
  // An Arabic date is day, month, year, read right to left. It goes out as one
  // right-to-left isolate: the field it lands in may be marked dir="ltr" — the
  // date echo over a date input is — and there the two number runs were laid
  // out left to right around the month word, which put the year in the middle
  // and read as «27 2026 ديسمبر».
  return `\u2067${Number(d)} ${MON_SHORT_AR[mi - 1]} ${y}\u2069`;
}

// The papers' date: English whatever the screen is in.
export const fmtDateEn = (iso) => fmtDate(iso, { lang: 'en' });

export function monthLabel(ym) {
  const [y, m] = ym.split('-');
  const names =
    document.documentElement.lang === 'en'
      ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
      : ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${names[Number(m) - 1]} ${y}`;
}

export function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function toast(msg, kind = 'ok', ms = 3200) {
  let box = $('#toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    document.body.appendChild(box);
  }
  // A tap's answer is written in Arabic like everything else, and the words a
  // seller reads back are the ones he cannot learn to ignore: they are put
  // through the table here, so a toast in English mode is English.
  box.textContent = tr(msg);
  box.className = 'toast show ' + kind;
  clearTimeout(box._t);
  // Out of the document when its time is up, not just faded: a transparent
  // element left in place still paints a ghost of its text on some screens.
  box._t = setTimeout(() => {
    box.className = 'toast';
    box.remove();
  }, ms);
}

// A sheet, or a full screen when the job needs the whole height (a picker with
// a search field and a long list, where a bottom sheet leaves the keyboard
// sitting on top of the thing being chosen).
export function sheet(html, { onClose, full = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-back';
  wrap.innerHTML = `<div class="sheet${full ? ' sheet-full' : ''}" role="dialog">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => {
    wrap.remove();
    onClose && onClose();
  };
  // A sheet used to shut itself the moment the keyboard came up: the phone
  // moved the page under the thumb, and the click that arrived a moment later
  // landed on the backdrop. So a backdrop only closes the sheet when the press
  // started on the backdrop too, and never in the first half second.
  const openedAt = Date.now();
  let downOnBackdrop = false;
  wrap.addEventListener('pointerdown', (e) => {
    downOnBackdrop = e.target === wrap;
  }, true);
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target !== wrap) return;
    if (!downOnBackdrop) return;
    if (Date.now() - openedAt < 500) return;
    close();
  });
  return { el: wrap, close };
}

export function busy(text = 'جارٍ…', opts = {}) {
  let b = $('#busy');
  if (!b) {
    b = document.createElement('div');
    b.id = 'busy';
    document.body.appendChild(b);
  }
  // A long job gets a way out of it: a passport that will not read must not
  // hold a seller hostage on a screen he cannot leave.
  b.innerHTML = `<div class="busy-card"><div class="spinner"></div><div>${esc(text)}</div>${
    opts.onSkip ? '<button type="button" class="busy-skip" id="busy-skip">تخطي</button>' : ''
  }</div>`;
  if (opts.onSkip) {
    const sk = b.querySelector('#busy-skip');
    if (sk) sk.onclick = (e) => { e.preventDefault(); e.stopPropagation(); opts.onSkip(); };
  }
  b.classList.add('show');
  let closed = false;
  return {
    text: (t) => {
      if (closed) return;
      const n = b.querySelector('div div:last-child');
      if (n) n.textContent = t;
    },
    // Safe to call from several exit paths: only the first call does anything.
    done: () => {
      if (closed) return;
      closed = true;
      b.classList.remove('show');
      b.innerHTML = '';
    },
  };
}

export function sum(list, fn) {
  return list.reduce((a, b) => a + (Number(fn(b)) || 0), 0);
}

export function roomCount(rooms) {
  return String(rooms || '')
    .split(/[,،\s]+/)
    .filter(Boolean).length;
}

export function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now();
}

export function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}

// --- icons ------------------------------------------------------------
// The device font on a cheap Android phone has no colour emoji, so a 🖨 shows
// up as an empty box. Every icon here is inline SVG: it takes the text colour,
// prints, and cannot go missing.

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  scan: '<path d="M3 8V5.5A2.5 2.5 0 0 1 5.5 3H8M21 8V5.5A2.5 2.5 0 0 0 18.5 3H16M3 16v2.5A2.5 2.5 0 0 0 5.5 21H8M21 16v2.5A2.5 2.5 0 0 1 18.5 21H16"/><rect x="7.5" y="7.5" width="9" height="9" rx="1.5"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  chart: '<path d="M3 20h18"/><path d="M6 20v-6M11 20V7M16 20v-9"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.5L3 21l2-5.4A8.5 8.5 0 1 1 21 11.5z"/>',
  check: '<path d="M20 6.5 9.5 17 4 11.5"/>',
  warn: '<path d="M12 3 2.5 20.5h19z"/><path d="M12 9.5v5M12 18h.01"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  print: '<path d="M6.5 9V3.5h11V9"/><rect x="3.5" y="9" width="17" height="7.5" rx="2"/><path d="M7 16.5h10v4H7z"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.2 2.9-5.2 6-5.2s6 2 6 5.2"/><path d="M16.5 5.4a3.2 3.2 0 0 1 0 5.2"/><path d="M18.5 20c0-2.1-.9-3.8-2.4-4.7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  // A cog, not a sunburst: a ring with eight square teeth and a hole in the
  // middle. The teeth touch the ring and there is a gap between each pair, which
  // is what tells it apart from a starburst at 20px on a phone.
  gear: '<path d="M9.84 6.51L9.84 2.65L14.16 2.65L14.16 6.51A5.9 5.9 0 0 1 14.35 6.59L17.09 3.86L20.14 6.91L17.41 9.65A5.9 5.9 0 0 1 17.49 9.84L21.35 9.84L21.35 14.16L17.49 14.16A5.9 5.9 0 0 1 17.41 14.35L20.14 17.09L17.09 20.14L14.35 17.41A5.9 5.9 0 0 1 14.16 17.49L14.16 21.35L9.84 21.35L9.84 17.49A5.9 5.9 0 0 1 9.65 17.41L6.91 20.14L3.86 17.09L6.59 14.35A5.9 5.9 0 0 1 6.51 14.16L2.65 14.16L2.65 9.84L6.51 9.84A5.9 5.9 0 0 1 6.59 9.65L3.86 6.91L6.91 3.86L9.65 6.59A5.9 5.9 0 0 1 9.84 6.51Z"/><circle cx="12" cy="12" r="2.5"/>',
  trash: '<path d="M4 7h16M9.5 7V4h5v3M6.5 7l1 14h9l1-14"/>',
  camera: '<path d="M4 8.5h3l1.4-2.2h7.2L17 8.5h3a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19.5H4A1.5 1.5 0 0 1 2.5 18v-8A1.5 1.5 0 0 1 4 8.5z"/><circle cx="12" cy="13.5" r="3.2"/>',
  download: '<path d="M12 3.5v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 20.5h15"/>',
  backup: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.5h-4.5"/><path d="M12 8v4.2l2.8 1.7"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><circle cx="8.5" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  id: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 17c.7-1.6 1.9-2.4 3-2.4s2.3.8 3 2.4"/><path d="M14 10h4.5M14 14h4.5"/>',
  mask: '<path d="M3 9.5h18V13a4 4 0 0 1-4 4h-1.2a2.8 2.8 0 0 1-2.1-1h-3.4a2.8 2.8 0 0 1-2.1 1H7a4 4 0 0 1-4-4z"/><path d="M8 9.5v3M16 9.5v3"/>',
  fish: '<path d="M2.5 12c4-5 9.5-5 13 0-3.5 5-9 5-13 0z"/><path d="M15.5 12l6-4v8z"/><circle cx="6.5" cy="11" r=".9"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  bell: '<path d="M18 9a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16S18 14 18 9z"/><path d="M10.2 19a2 2 0 0 0 3.6 0"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/>',
  send: '<path d="M21 3L10.5 13.5"/><path d="M21 3l-6.5 18-4-8-8-4z"/>',
};

export function icon(name, size = 20) {
  const body = ICONS[name] || ICONS.doc;
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
