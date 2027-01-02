// Printable documents.
//
// Two of them are Youssef's own paper forms, reproduced column for column and
// word for word from the .docx he sent:
//   DS-01  Daily Boat Sheet — Pick-up / Boats / Payments
//   BL-01  Boat List / Bootsliste — Snorkeling Trip
// Plus the manager's sales report and the customer ticket image.
//
// Everything prints black on white, on A4, in the orientation its own paper
// wants: the ticket and the day sheet are portrait, the boat list and the sales
// report are landscape. The two @page rules live in index.html and this file
// switches on the one that matches the sheet, so the dialog opens on A4 in the
// right direction by itself and nothing has to be changed by hand. The medical
// declaration is not printed from here at all: the guests sign the centre's own
// paper, and the app keeps only what the seller typed in the guest's notes.

// The papers are English-only, so their dates are English whatever language
// the screen that printed them is in.
import { esc, money, fmtDateEn as fmtDate, timeText, padSerial, toast, currentCurrency } from './ui.js';
import { boatPair } from './seed-boats.js';
import { iso3 } from './iso.js';
import { getLang } from './lang.js';

// The two money words, in one footnote, on every paper that shows both: a
// manager reading the sheet weeks later has to be able to tell why «collected»
// and «handed over» are different numbers without asking anyone. Same words on
// every paper, so the explanation is learned once.
// The centre's address, as it may be shown, printed or sent. A centre that typed
// a nonsense address printed it on every sheet and the letter went out from it;
// the mail worker refuses those and uses the company's own, so the app says the
// same thing in one place and the screen, the paper and the letter agree. An
// empty field is still empty: a centre that never wrote an address is not the
// same as one that wrote a broken one.
export const MAIL_FALLBACK = 'tickets@octode.net';
const OWNER_MAILBOXES = ['youssefmuhammed550@gmail.com', 'youseefm207@gmail.com'];
const PLACEHOLDER_MAIL =
  /@(example\.(com|org|net)|test\.(com|org|net)|domain\.com|email\.com|mail\.local|localhost)$|@[^@]*\.(local|test|invalid|example)$/i;
export function centreEmailOf(centre = {}) {
  const typed = String((centre && centre.email) || '').trim();
  if (!typed) return '';
  if (OWNER_MAILBOXES.includes(typed.toLowerCase())) return '';
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(typed)) return MAIL_FALLBACK;
  if (PLACEHOLDER_MAIL.test(typed)) return MAIL_FALLBACK;
  return typed;
}

export function defsFoot(W) {
  return `<div class="doc-defs"><div>${W(
    '«التحصيل النهاردة» = فلوس التكتات اللي اتعملت النهاردة.',
    '“Collected today” = money on the tickets written today.',
  )}</div><div>${W(
    '«هتسلّم النهاردة» = كل كاش دخل النهاردة، حتى لو على تكت قديم، ناقص اللي رجع للضيوف.',
    '“To hand over today” = all cash that came in today, even on an old ticket, less what went back to guests.',
  )}</div></div>`;
}

// A paper that follows the app's language asks this: the Arabic and the English
// side by side, chosen when the sheet is built. One switch governs every paper
// the centre's own staff read; the guest's ticket and the reception sheet are
// the two that do not follow it, and they say so where they are built.
//
// His rule (25 Dec): every paper prints English, in both app languages. The one
// exception is the reception sheet, which is his own design and stays Arabic;
// the guest ticket was already English. The Arabic of every label is still
// written beside its English in this file, so turning the papers back to the
// app's language is this one switch — but until he says so, it stays off.
export const PAPERS_FOLLOW_APP_LANGUAGE = false;
// The language the paper being printed was asked for, picked on the print
// action itself and remembered between prints. Nothing picked means the paper
// keeps its old rule: English, whatever language the app is in.
let askedLang = '';
function usePaperLang(lang) {
  askedLang = lang === 'ar' || lang === 'en' ? lang : '';
  return askedLang;
}
// True when the paper being built prints in Arabic: the language asked for it,
// or — with none asked — the app's own language under the standing rule.
const arNow = (lang) => {
  const l = lang === 'ar' || lang === 'en' ? lang : askedLang;
  return l ? l === 'ar' : PAPERS_FOLLOW_APP_LANGUAGE && getLang() === 'ar';
};
const P = (ar, en) => (arNow() ? ar : en);

// A printed count agrees with itself: one booking, two bookings. The paper is
// read by people who will notice «1 bookings», so every English count on every
// sheet goes through this.
const enPlural = (n, one, many) => `${n} ${Math.abs(Number(n) || 0) === 1 ? one : many}`;

// An emoji in a guest's name is a box on paper: the sheet's fonts carry no
// glyph for it, and a colour one prints as a grey blob. The record keeps the
// name exactly as it was typed; the paper drops what it cannot draw.
const stripEmoji = (v) => String(v == null ? '' : v)
  .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '')
  .replace(/\s+/g, ' ')
  .trim();


// Nothing a stale sheet can be printed from: called before every print, and by
// any screen that decides there is nothing to print after all.
export function clearPrintArea() {
  document.querySelectorAll('#print-area').forEach((el) => el.remove());
  document.body.classList.remove('printing');
}

// Which page rule applies to the sheet in front of him. Both rules are in the
// page already; the one that does not match is switched off, so exactly one
// @page size is live when the print service reads the document.
function setPaper(landscape) {
  const mixed = landscape === 'mixed';
  const portrait = document.getElementById('pg-portrait');
  const land = document.getElementById('pg-landscape');
  const both = document.getElementById('pg-mixed');
  if (both) {
    both.disabled = !mixed;
    both.media = mixed ? 'all' : 'not all';
  }
  if (mixed) {
    if (portrait) { portrait.disabled = true; portrait.media = 'not all'; }
    if (land) { land.disabled = true; land.media = 'not all'; }
    return;
  }
  // Both switches are set: the disabled property and the media attribute. The
  // attribute is what holds the landscape rule off before any script runs, and
  // a rule left on `media="not all"` would never come back if only the property
  // were flipped.
  if (portrait) {
    portrait.disabled = !!landscape;
    portrait.media = landscape ? 'not all' : 'all';
  }
  if (land) {
    land.disabled = !landscape;
    land.media = landscape ? 'all' : 'not all';
  }
}

async function printDoc(inner, { landscape = false, page = '', paper = 'portrait', dir = '', after = null, mixed = false, onDone = null } = {}) {
  // No content, no print. An empty sheet used to go to the printer as a bare
  // page with a frame on it: a guide holding that cannot tell «nobody booked»
  // from «the print failed». The seller gets a sentence instead.
  if (!String(inner || '').trim()) {
    try {
      toast(P('مفيش حاجة على الورقة دي تطبع', 'Nothing on this sheet to print'), 'warn');
    } catch (e) {
      /* the print still does not happen */
    }
    if (onDone) onDone();
    return;
  }
  clearPrintArea();
  const area = document.createElement('div');
  area.id = 'print-area';
  area.className = (landscape ? 'a4 landscape' : 'a4') + (page ? ' ' + page : '');
  // A sheet that is written in English is laid out left to right even when the
  // app around it is Arabic: the guest holding the paper reads it, not the app.
  if (dir) area.setAttribute('dir', dir);
  // The page rule for this sheet is switched on before the print starts, and
  // the class on the sheet is what the stylesheet measures it by.
  setPaper(mixed ? 'mixed' : landscape);
  area.dataset.paper = paper;
  area.innerHTML = inner;
  document.body.appendChild(area);
  document.body.classList.add('printing');
  // The paper is display:none until the print starts, so its cells have no
  // width to measure while the print is being prepared. It is laid out
  // offscreen at the width it will print at, measured, and put back: without
  // this the fitter measured nothing and every word stayed at full size.
  const hidden = !area.clientWidth;
  // Measured at the narrowest page box the sheet has to survive (28mm margins:
  // 154mm of table in portrait, 241mm in landscape), so a name or a heading is
  // whole at every margin the sheet prints at.
  if (hidden) {
    area.classList.add('probe');
    area.dataset.paper = paper;
    // Offscreen the sheet would otherwise be measured at screen sizes: the
    // paper's own type goes on the cells first, so what is measured is what the
    // printer will draw.
    area.querySelectorAll('.bl-grid td, .bl-grid th, .rf-grid td, .rf-grid th').forEach((el) => {
      // The boat list's headings are measured at the size the paper sets them:
      // 8pt, the same as the cells under them. A heading measured smaller than
      // it prints is a heading the fitter then shrinks for no reason.
      el.style.fontSize = el.tagName === 'TH'
        ? (el.closest('.bl-grid') ? '8pt' : '6.4px')
        : '10.4px';
    });
  }
  // The centre's logo is the only image on the sheet, and it is already the
  // centre's own data URI from settings: nothing to swap in here, only to make
  // sure it has decoded before the printer reads the page.
  await printLogoReady.catch(() => {});
  await Promise.all([...area.querySelectorAll('img')].map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
  fitBoats(area);
  fitCells(area, hidden);
  // A sheet that lays itself out (the day close cuts its own pages) does it
  // here, while the paper is still measured at its printed width.
  if (after) {
    try {
      after(area);
    } catch (e) {
      if (typeof window !== 'undefined') window.__afterErr = String((e && e.message) || e);
    }
  }
  if (hidden) area.classList.remove('probe');
  const keep = window.__keepPrint === true;
  const cleanup = () => {
    if (keep) return; // inspection hook: leave the print layout in place
    document.body.classList.remove('printing');
    area.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  // The next document of a pack waits for this one to be finished with, not for
  // a bare timer: a dialog that is slow or cancelled must not have a second
  // sheet land on top of it. afterprint is the phone saying it is done; the
  // timer is only the fallback for a browser that never says so.
  if (onDone) {
    let fired = false;
    const next = () => {
      if (fired) return;
      fired = true;
      window.removeEventListener('afterprint', next);
      clearTimeout(fallback);
      onDone();
    };
    const fallback = setTimeout(next, 6000);
    window.addEventListener('afterprint', next);
  }
  // Kept for the browser's own Print menu: a print started there never calls
  // this function, and without the sheet on the page it would print the screen
  // instead. Rebuilt only while it is the thing he just printed.
  lastSheet = { inner, opts: { landscape, page, paper, dir, after, mixed, onDone }, at: Date.now() };
  window.print();
  setTimeout(cleanup, 1500);
}

// The paper a report prints on, measured rather than assumed: the @page rule in
// index.html keeps 12mm top and bottom, so a landscape sheet gives 186mm and a
// portrait one 273mm of height. A probe element gives it in the pixels the
// browser lays the sheet out in, so a report breaks where the paper ends on the
// machine that prints it, not on a count that only suits one sheet.
function pageBoxHeight(landscape = true) {
  if (typeof document === 'undefined') return landscape ? 703 : 1032;
  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute;left:-9999px;top:0;width:1px;height:${landscape ? '186mm' : '273mm'};`;
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return h;
}

// Where a table's rows break, measured on the sheet itself. The sheet is already
// in the document at the width it prints at when this runs, so a row whose hotel
// wraps to two lines is measured at the height it will really take. It returns
// one list of row positions per page, or null when the table cannot be measured
// (then the caller keeps the single page it built).
//
// The room is taken from the parts of the sheet, not from its total height: a
// sheet whose content runs past the paper is clipped to the paper in some
// layouts, and a height measured off a clipped sheet says every row fits.
function packByHeight(area, { pageSel, tableSel, landscape = true } = {}) {
  const page = area.querySelector(pageSel);
  const table = page && page.querySelector(tableSel);
  if (!table) return null;
  const rows = [...table.querySelectorAll('tbody > tr')];
  if (rows.length < 2) return null;
  const h = (el) => (el ? el.getBoundingClientRect().height : 0);
  const px = (v) => (Number.parseFloat(v) || 0);
  const sheet = table.closest('.sf') || page;
  const cs = getComputedStyle(sheet);
  // Everything on the sheet that is not a row of this table: the frame's head and
  // rule, the money band and its notes, the foot with the page number, and the
  // margins they carry.
  let fixed = px(cs.paddingTop) + px(cs.paddingBottom);
  const addBox = (el) => {
    if (!el || el === table || el.contains(table)) return;
    const s2 = getComputedStyle(el);
    fixed += h(el) + px(s2.marginTop) + px(s2.marginBottom);
  };
  for (const child of sheet.children) {
    if (child === table) continue;
    if (child.contains(table)) {
      for (const inner of child.children) addBox(inner);
      const s2 = getComputedStyle(child);
      fixed += px(s2.marginTop) + px(s2.marginBottom);
    } else {
      addBox(child);
    }
  }
  const ts = getComputedStyle(table);
  const theadH = h(table.querySelector('thead'));
  const tfootH = [...table.querySelectorAll('tfoot > tr')].reduce((sum, r) => sum + h(r), 0);
  const room = pageBoxHeight(landscape) - fixed - theadH - tfootH - px(ts.marginTop) - px(ts.marginBottom);
  if (!(room > 40)) return null;
  const pages = [];
  let cur = [];
  let used = 0;
  rows.forEach((row, i) => {
    const rh = h(row);
    if (cur.length && used + rh > room) { pages.push(cur); cur = []; used = 0; }
    cur.push(i);
    used += rh;
  });
  if (cur.length) pages.push(cur);
  return pages;
}

// The same measurement, page by page. One room is not enough: the first page of
// a report carries the money band and its notes, a middle page carries neither,
// and the last one carries the totals and the footnotes, so each page holds a
// different number of rows. Packing every page to the first page's room left a
// third of a sheet empty under the last line of pages two onwards, and packing
// them to the last page's room pushed a row over the paper. This fills a page,
// measures what the browser actually drew, and moves a row forward or back until
// every page fits and none is left with room it could have used.
function packByHeightFit(area, { pageSel, tableSel, landscape = true, rebuild } = {}) {
  const first = packByHeight(area, { pageSel, tableSel, landscape });
  if (!first || !first.length || !rebuild) return null;
  // Six pixels short of the paper: a page measured to the last pixel on screen
  // is a page that can lose its last line when the printer lays it out, and a
  // row cut in half by the edge of the sheet is the fault this replaces. Two
  // pixels was not enough: the sheet measured to the edge and the printer put
  // the foot of the last page on a sheet of its own.
  const box = pageBoxHeight(landscape) - 6;
  let pages = first.map((p) => p.slice());
  const render = (p) => {
    area.innerHTML = rebuild(p);
  };
  const pageHeight = (i) => {
    const node = area.querySelectorAll(pageSel)[i];
    return node ? node.getBoundingClientRect().height : 0;
  };
  for (let guard = 0; guard < 400; guard++) {
    render(pages);
    let changed = false;
    for (let i = 0; i < pages.length && !changed; i++) {
      // A page that runs past the paper gives its last row to the next page.
      if (pageHeight(i) > box + 1 && pages[i].length > 1) {
        const row = pages[i].pop();
        if (pages[i + 1]) pages[i + 1].unshift(row);
        else pages.push([row]);
        changed = true;
        break;
      }
      // A page with room for one more row takes it from the page after it: an
      // empty third of a sheet is paper the centre paid for and did not use.
      if (i + 1 < pages.length && pages[i + 1].length > 0) {
        // Two pages may become one, but only if the single sheet really fits:
        // the last page of a split day carries the drawer and the count under
        // the table, so rows that fit on two pages can overflow when they are
        // put back together. Measuring the joined sheet is the only way to know,
        // and it is what stops the two states from chasing each other.
        if (pages.length === 2 && pages[i + 1].length === 1) {
          const joined = [...pages[0], pages[1][0]];
          render([joined]);
          if (pageHeight(0) <= box + 1) {
            pages = [joined];
            changed = true;
          } else {
            // Put the two pages back on the sheet before the scan carries on:
            // what is in the document has to be what the loop is measuring.
            render(pages);
          }
          continue;
        }
        const row = pages[i + 1][0];
        pages[i + 1].shift();
        pages[i].push(row);
        render(pages);
        if (pageHeight(i) > box + 1) {
          pages[i].pop();
          pages[i + 1].unshift(row);
        } else {
          // The page it came from is gone if that was its only row: a sheet
          // carrying one line is a sheet wasted.
          if (!pages[i + 1].length) pages.splice(i + 1, 1);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  // A last page carrying one or two lines is a sheet the centre paid for and got
  // almost nothing on. Rows move back from the page before it until the last page
  // holds three, or the page before it would be left with three itself.
  for (let k = 0; k < 3 && pages.length > 1; k++) {
    const last = pages[pages.length - 1];
    const prev = pages[pages.length - 2];
    if (last.length >= 3 || prev.length <= 3) break;
    last.unshift(prev.pop());
  }
  render(pages);
  if (typeof window !== 'undefined') window.__fit = { first: first.map((p) => p.length), final: pages.map((p) => p.length), box };
  return pages.filter((p) => p.length);
}

// A print started from the browser's menu, seconds after the app's own print:
// put the same sheet back so the paper is the sheet, mark and all.
let lastSheet = null;
window.addEventListener('beforeprint', () => {
  if (document.getElementById('print-area')) return;
  if (!lastSheet || Date.now() - lastSheet.at > 3 * 60 * 1000) return;
  printDoc(lastSheet.inner, lastSheet.opts);
});

// A single-line boat field holds the Arabic name and the English in brackets.
// If both will not fit the field, the bracket goes: the Arabic stays and the
// type is never shrunk to squeeze it in.
function fitBoats(root) {
  const probe = document.createElement('canvas').getContext('2d');
  root.querySelectorAll('.bfit').forEach((el) => {
    const en = el.querySelector('.ben');
    if (!en) return;
    const cs = getComputedStyle(el);
    probe.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const avail = el.clientWidth || (el.parentElement && el.parentElement.clientWidth) || 0;
    if (avail && probe.measureText(el.textContent.trim()).width > avail - 1) en.remove();
    if (!avail) return;
    // Still too wide with the English gone: bring the type down a step at a time
    // (never below 8pt), and only then let it wrap. A name is never clipped.
    const set = () => {
      const cs2 = getComputedStyle(el);
      probe.font = `${cs2.fontStyle} ${cs2.fontWeight} ${cs2.fontSize} ${cs2.fontFamily}`;
      return probe.measureText(el.textContent.trim()).width;
    };
    let guard = 0;
    while (set() > avail - 1 && guard < 6) {
      const size = parseFloat(getComputedStyle(el).fontSize) || 11;
      if (size <= 8) break;
      el.style.fontSize = `${size - 0.5}px`;
      guard += 1;
    }
    if (set() > avail - 1) el.classList.add('wraps');
  });
}

// A value that is one long word shrinks its own cell's type rather than being
// cut in half: a guest reading "Ann" over "a" on the boat list is the thing he
// called unprofessional. Words still wrap between words, never inside one.
function fitCells(root, probing) {
  // Measured with the cell's own font, against the width the cell will have on
  // paper. scrollWidth rounds to whole pixels and misses a word that sits
  // inside its padding, which is exactly how "Maximiliane" printed with its
  // last letter on the border. A break is allowed after a space and after a
  // hyphen, so a hyphenated surname is measured in the pieces that can go on
  // separate lines. Headers are fitted the same way: a heading that cannot fit
  // a narrow page box shrinks its own type instead of printing "Zimme".
  const probe = document.createElement('canvas').getContext('2d');
  root
    .querySelectorAll('.bl-grid tbody td, .rf-grid tbody td, .bl-grid thead th, .rf-grid thead th')
    .forEach((el) => {
      // A boat list heading is not shrunk to fit: it wraps onto a second line
      // inside its own column and keeps the sheet's type size. Shrinking it was
      // what printed DATE / BOAT NAME / TRIP NAME / CAMERA MAN a third smaller
      // than the cells they stand over — a heading is read first, so it is the
      // last thing on the sheet that may be made small.
      if (el.tagName === 'TH' && el.closest('.bl-grid')) return;
      const cs = getComputedStyle(el);
      // Offscreen the cell carries the screen padding, not the paper one: a
      // paper cell keeps about 2mm for its own padding, and a fit that forgets
      // it leaves the text touching the border on paper.
      const pad = probing ? 4 : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const inner = el.clientWidth - pad;
      const base = parseFloat(cs.fontSize);
      if (!inner || inner < 4 || !base) return;
      probe.font = `${cs.fontStyle} ${cs.fontWeight} ${base}px ${cs.fontFamily}`;
      const tokens = (el.textContent || '').trim().split(/\s+/)
        .flatMap((t) => t.split(/(?<=-)/)).filter(Boolean);
      const widest = tokens.reduce((m, t) => Math.max(m, probe.measureText(t).width), 0);
      if (!widest) return;
      // A hair of room, not just "not over": text that ends on the border reads
      // as cut on paper even when every letter is there.
      let size = base;
      let guard = 0;
      while (widest * (size / base) > inner - 1.5 && size > 4.2 && guard < 60) {
        size = Math.round((size - 0.15) * 100) / 100;
        guard++;
      }
      if (size < base) el.style.fontSize = size + 'px';
    });
  // The hotel name is the one cell whose whole string has to sit on one line:
  // "Grand Waterworld Makadi" wraps to two lines, every row on the sheet grows
  // with it, and twenty guests then spill onto a second page. Every word fits
  // on its own, so the pass above leaves it alone; this one measures the whole
  // name and shrinks the type until the row is one line again. There is a floor,
  // and a name too long even for that still wraps rather than being cut.
  root.querySelectorAll('.bl-grid tbody td.bl-hotel').forEach((el) => {
    const cs = getComputedStyle(el);
    const pad = probing ? 4 : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const inner = el.clientWidth - pad;
    const base = parseFloat(el.style.fontSize || cs.fontSize);
    const text = (el.textContent || '').trim();
    if (!inner || !base || !text) return;
    probe.font = `${cs.fontStyle} ${cs.fontWeight} ${base}px ${cs.fontFamily}`;
    const whole = probe.measureText(text).width;
    if (whole <= inner - 1.5) return;
    let size = base;
    let guard = 0;
    while (whole * (size / base) > inner - 1.5 && size > 6.4 && guard < 80) {
      size = Math.round((size - 0.1) * 100) / 100;
      guard++;
    }
    if (size < base) el.style.fontSize = size + 'px';
  });
  // A hotel name that fits word by word still wraps as a whole — «Sunrise Arabian
  // Beach Resort» put two lines in one cell and made every row of that boat
  // taller, and twenty guests then spill onto a second page. This pass measures
  // the whole name and shrinks the type until the cell is one line again, with a
  // floor, so a name too long even for that wraps rather than being cut.
  root.querySelectorAll('.bl-grid tbody td.bl-hotel, .sf-table tbody td.sf-hotel').forEach((el) => {
    const cs = getComputedStyle(el);
    const pad = probing ? 4 : parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const inner = el.clientWidth - pad;
    const base = parseFloat(el.style.fontSize || cs.fontSize);
    const text = (el.textContent || '').trim();
    if (!inner || !base || !text) return;
    probe.font = `${cs.fontStyle} ${cs.fontWeight} ${base}px ${cs.fontFamily}`;
    const whole = probe.measureText(text).width;
    if (whole <= inner - 1.5) return;
    let size = base;
    let guard = 0;
    const floor = el.classList.contains('sf-hotel') ? 6.2 : 6.4;
    while (whole * (size / base) > inner - 1.5 && size > floor && guard < 80) {
      size = Math.round((size - 0.1) * 100) / 100;
      guard++;
    }
    if (size < base) el.style.fontSize = size + 'px';
  });

}
// A boat name for a printed field. A boat has one name now, so the field
// prints exactly what he typed and nothing rides on a second line.
function boatField(name) {
  return `<b class="bfit">${esc(String(name || ''))}</b>`;
}

// The papers carry the centre's own logo from settings and nothing else: the
// app ships no brand mark, so there is nothing to load or decode here. A centre
// that has not uploaded a logo yet prints an empty frame instead, which is
// honest, where another company's mark would not be.
const printLogoReady = Promise.resolve();

// The first letter of the centre's name, in its own script. It is what a sheet
// shows when the centre has uploaded no logo, and what it swaps in if the logo
// it does carry will not decode: a paper handed to a guest must never carry the
// browser's broken-image box.
function monoLetter(name) {
  return (String(name || '').match(/[\p{L}\p{N}]/u) || [''])[0];
}

// An empty framed box, the size the logo prints at, for a centre that has not
// uploaded one. The sheet is obviously waiting for its own mark.
function emptyLogoBox(w, h) {
  // No logo is no logo: the space stays so the head keeps its shape, and nothing
  // is printed in it. The word «LOGO» used to be printed there, and a paper that
  // goes to a guest or to the coast guard must not carry a placeholder.
  return `<span class="doc-logo doc-logo-empty" style="width:${Number(w) || 120}px;height:${Number(h) || 40}px;border:0"></span>`;
}

// The company identity on the papers that leave the office: the logo and the
// name at the top of the sheet. The centre's own logo when he uploaded one,
// the app's asset otherwise, sized so it prints inside the A4 margin.
// What goes at the BOTTOM of every paper: the centre's phone and address, so a
// sheet found on a boat or a desk says who to ring. Empty fields print nothing
// at all — a label with no number under it reads as a fault on the paper.
// Emoji do not print. The A4 faces carry no glyph for them, so every one comes
// out as an empty box on the paper while the screen shows it fine. They are
// dropped from the PAPER only — the record keeps the name exactly as typed.
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}\u{2B00}-\u{2BFF}]/gu;
function paperName(s) {
  return String(s == null ? '' : s).replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
}

function contactLine(centre = {}) {
  const phone = String(centre.phone || '').trim();
  // The centre's website, printed exactly as he typed it — no https:// added,
  // no path stripped. An old record that still holds the postal address under
  // `location` keeps printing it rather than losing the line silently.
  const site = String(centre.website || centre.location || '').trim();
  // The email on paper is the centre's own, set by its manager, and nothing
  // else: the address a centre stores there can be the owner's own, and it did —
  // the app owner's personal address sat in a centre's email field and printed
  // on every sheet a guest is handed. His mailbox is refused here, whatever the
  // centre's record says. A centre with an address of its own prints it; one
  // without falls back to its website; one with neither carries the company site
  // alone, so the line is never empty of a way to write.
  const email = centreEmailOf(centre);
  // The same thing twice on one line reads as a fault: a centre whose website
  // is our own domain, or whose email is its website, prints each once.
  const parts = [phone, site, email, site || email ? '' : 'octode.net']
    .filter(Boolean)
    .filter((v, i, all) => all.findIndex((x) => String(x).trim().toLowerCase() === String(v).trim().toLowerCase()) === i);
  if (!parts.length) return '';
  // Each part is its own left-to-right run, with the direction stated on the
  // element as well as in the stylesheet: a phone number printed beside an
  // Arabic name came out with its digits reversed («4567 123 100 20+»), and a
  // guest cannot ring a number written backwards.
  //
  // A part is never broken across two lines. The line breaks between the parts,
  // at the separator, so a website or a mailbox stays one word on the paper: the
  // foot used to print «desk@bluereef-» over «hurghada.com», which is not the
  // centre's address. A mailbox too long for the zone breaks once, after its
  // «@», because that is the one place a reader still reads it as one address.
  return `<span class="doc-contact" dir="ltr" style="unicode-bidi:isolate">${parts
    .map((p) => (/@/.test(p)
      ? (() => { const [box, host] = p.split('@'); return `<span class="cf-mail" dir="ltr" style="unicode-bidi:isolate"><span class="cf-part">${esc(box)}@</span><wbr><span class="cf-part">${esc(host)}</span></span>`; })()
      : `<span class="cf-part" dir="ltr" style="unicode-bidi:isolate">${esc(p)}</span>`))
    .join(' <span class="cf-sep">·</span> ')}</span>`;
}

function brandHead(centre = {}) {
  // The head of a sheet is the centre's own identity. Nothing of the app's own
  // branding goes on paper: the maker is named once, in the footer.
  const own = String(centre.logo || '').trim();
  const name = String(centre.name || '').trim();
  // The centre's own mark and its own name, or an empty frame and a rule where
  // they go. A paper is never given a name or a logo that is not the centre's:
  // a sheet in a guest's hand has to say which centre sold it.
  return `<div class="doc-brand-head">
    ${own ? `<img class="doc-logo" src="${esc(own)}" alt="" data-mono="${esc(monoLetter(name))}" decoding="sync" width="120" height="40">` : emptyLogoBox(120, 40)}
    <div class="doc-brand-text">${
      name ? `<div class="doc-brand-centre">${esc(name)}</div>` : '<span class="doc-name-empty"><i>CENTRE NAME</i></span>'
    }</div>
  </div>`;
}

// The logo on a sheet. A centre that set its own shows it; a centre that set
// none shows nothing rather than somebody else's wordmark, except the app's own
// install (no name, or the name it ships with), which keeps the printed mark.
// The ticket's mark: the centre's logo when it has one, and when it has not, a
// monogram in the app's own colours. An empty frame reads as a broken image on a
// sheet he is about to hand to a guest.
function centreMark(centre = {}, w = 120, h = 40) {
  const name = String(centre.name || '').trim();
  const own = String(centre.logo || '').trim();
  if (own) return `<div class="dt-logo"><img src="${esc(own)}" alt="" data-mono="${esc(monoLetter(name) || 'O')}" width="${w}" height="${h}"></div>`;
  const letter = (monoLetter(name) || 'O').toUpperCase();
  return `<div class="dt-mono" aria-label="${esc(name)}">${esc(letter)}</div>`;
}

// The centre's mark on the letterhead. Its own logo when it has one; otherwise
// its initial, drawn as a monogram the same size as the logo would be — a
// centre that has not uploaded one yet gets a letterhead, not a gap where a
// mark should be.
function logoFor(centre = {}, w = 150, h = 50) {
  const name = String(centre.name || '').trim();
  const own = String(centre.logo || '').trim();
  if (own) return `<img class="doc-logo" src="${esc(own)}" alt="" data-mono="${esc(monoLetter(name))}" decoding="sync" width="${w}" height="${h}">`;
  const letter = monoLetter(name);
  if (!letter) return emptyLogoBox(w, h);
  return `<span class="doc-logo doc-mono" aria-hidden="true"><b>${esc(letter)}</b></span>`;
}

function header(centre, title, sub) {
  return `<header class="doc-head">
    ${brandHead(centre)}
    <div class="doc-title">${esc(title)}</div>
    ${sub ? `<div class="doc-sub">${esc(sub)}</div>` : ''}
  </header>`;
}

// The time a guest was scanned onto the boat, in 24h, or blank.
function boardTime(b) {
  if (!b || !b.boardedAt) return '';
  const d = new Date(b.boardedAt);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// The box a guide ticks at the gangway. It is a character, so its size is a
// font size, and on the portrait sheets — where the row is tall and the box sat
// small in it — it is drawn larger. He asked for a bigger square on the papers
// that print upright, not a bigger table.
const tick = '<span class="tk">☐</span>';
const ticked = '<span class="tk">☑</span>';

// Who is actually on the boat for one booking: the people written on it, and
// never fewer than the number the seller sold. A booking sold as three with one
// name on it is three people; a booking sold as one with a second name added is
// two. Every paper counts from here, so the day sheet, the boat list and the
// CDWS notice cannot disagree about who is on the boat.
function namedPeople(b) {
  const named = (g) => !!(g && (g.firstName || g.lastName || g.passportNumber));
  return 1
    + (Array.isArray(b && b.guests) ? b.guests.filter(named).length : 0)
    + (Array.isArray(b && b.infantGuests) ? b.infantGuests.filter(named).length : 0);
}
function infantsOf(b) {
  const named = (g) => !!(g && (g.firstName || g.lastName || g.passportNumber));
  const written = Array.isArray(b && b.infantGuests) ? b.infantGuests.filter(named).length : 0;
  return Math.max(written, Number((b && b.infants) || 0) || 0);
}
function headsOf(b) {
  const declared = (Number((b && b.pax) || 1) || 1) + (Number((b && b.infants) || 0) || 0);
  return Math.max(namedPeople(b), declared);
}

// A snorkel booking carries no kit and no dive level. The paper tells the two
// apart by the booking's own flag, and by a trip that is a snorkel trip even
// when the ticket was written before the flag existed.
const isSnorkelBooking = (b) => !!b && (b.snorkelOnly || tripIsSnorkel(b.tripName));

function ageAt(dob, onISO) {
  if (!dob || !onISO) return '';
  const [y1, m1, d1] = dob.split('-').map(Number);
  const [y2, m2, d2] = onISO.split('-').map(Number);
  if (!y1 || !y2) return '';
  let age = y2 - y1;
  if (m2 < m1 || (m2 === m1 && d2 < d1)) age -= 1;
  return age >= 0 && age < 130 ? String(age) : '';
}

// --- the shared frame --------------------------------------------------
//
// One shape for every sheet the centre prints: the mark, the sheet's title in
// Arabic, the centre, the date with its Arabic weekday, the print time, a gold
// rule under it, and a footer that names the centre, the form and the page. The
// day close was built this way first and he asked for the rest to match it, so
// the frame lives here once and every sheet calls it.
// Every fixed word on a paper carries both languages now: the Arabic reads
// first and the English sits under it in the lighter weight. What a person
// typed — a guest, a hotel, a boat, a seller — is never touched.
// One paper, one language. The pair used to print both at once — Arabic then
// the English in its own span — and a paper he signs came out reading «رقم
// التكت / Ticket No.». The language asked for is the language printed; the
// other one is not on the sheet at all.
const BI = (ar, en) => (arNow() ? esc(ar) : esc(en));
// A note under a table is a sentence in two languages, so each language gets its
// own line: the Arabic first, the English under it in the lighter type. Passing
// markup through BI inside running text printed the two over each other.
// One note in one language, the paper's own. It printed the Arabic paragraph
// and the English one under it, which is the same fault as a label printed
// twice: the sheet he signs reads in one language.
const noteLines = (ar, en) => `<div class="sr-note"><div>${arNow() ? ar : en}</div></div>`;
const AR_WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MO = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// Latin digits on the paper too, for the reason arDigits gives in app.js: one
// system on the screen and on the sheet.
const arD = (v) => String(v == null ? '' : v);

// «السبت 19 ديسمبر 2026» — the paper is Arabic whatever the app language is.
export function arabicDay(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  // One run, so the year stays at the end of the day instead of jumping into the
  // middle of it: «31 ديسمبر 2026», never «31 2026 ديسمبر».
  return `\u2066${AR_WD[new Date(y, m - 1, d).getDay()]} ${arD(d)} ${AR_MO[m - 1]} ${arD(y)}\u2069`;
}

// The phone's own day, never the UTC one: see dayOf() in app.js.
function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function clockNow() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// The head of every sheet: title, centre, date, print time, gold rule, footer.
// The form number a paper carries: the centre's own four letters, then the
// form's code, so two centres' papers are told apart at a glance — «MRZT-DS-01».
// The letters are the centre's to set (بيانات السنتر); when they are empty the
// paper prints the bare code («DS-01») rather than somebody else's initials.
function centreCode(centre = {}) {
  // Only the letters the centre set for itself. No initials taken from its
  // name, and never anybody else's: a centre that has not set its four letters
  // prints the bare form number («DS-01»), which is the same paper without a
  // claim on it.
  return String(centre.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}
export function formNo(centre, base) {
  const c = centreCode(centre);
  return c ? `${c}-${base}` : base;
}

function sheetFrame({ centre = {}, title, titleHtml = '', sub = '', subHtml = '', dateLabel = '', printTime = '', form = '', rev = '01', body = '', pages = 1, pageNo = 1, extraClass = '', frameLang = 'en', footEn = false }) {
  // The centre's own papers were Arabic before the app spoke English, and one
  // of them still is: the reception sheet prints with its own Arabic frame, so
  // a paper is never half Arabic and half English.
  const arFrame = frameLang === 'ar';
  const centreName = String(centre.name || '');
  return `<div class="sf${extraClass ? ' ' + extraClass : ''}">
    <div class="sf-head">
      <div class="sf-brand">
        ${logoFor(centre, 150, 50)}
        <div class="sf-centre">${esc(centreName)}</div>
      </div>
      <div class="sf-titles">
        <div class="sf-title">${titleHtml || esc(title)}</div>
        ${subHtml || (sub ? `<div class="sf-sub">${esc(sub)}</div>` : '')}
      </div>
      <div class="sf-meta">
        ${dateLabel ? `<div><span>${arFrame ? 'التاريخ' : 'Date'}</span><b>${esc(dateLabel)}</b></div>` : ''}
        ${printTime ? `<div><span>${arFrame ? 'وقت الطباعة' : 'Printed'}</span><b dir="ltr">${esc(printTime)}</b></div>` : ''}
      </div>
    </div>
    <div class="sf-rule"></div>
    ${body}
    <div class="sf-foot">
      ${(() => {
        // The footer reads in the direction of the sheet: the page number closes
        // the line on the side the eye ends. An English sheet puts the maker and
        // the site first, then the centre and the form number, then the page.
        // The code is the one thing on this line an inspector reads off the
        // paper, so it is never the part that gets shortened: the centre's name
        // wraps, the code and the revision stay whole.
        const nameSpan = `<span class="sf-name"><span class="sf-cn" dir="auto">${esc(centreName)}</span>${form ? `<span class="sf-code"> &nbsp;·&nbsp; ${esc(form)}</span>` : ''}${rev ? `<span class="sf-code"> &nbsp;·&nbsp; ${arFrame ? 'مراجعة' : 'Rev.'} ${esc(rev)}</span>` : ''}</span>`;
        const contact = `<span class="sf-contact">${contactLine(centre)}</span>`;
        // Three zones, three cells: who and which form, how to reach them, and
        // the maker with the page number under it on its own line. As one
        // nowrap row the three ran into each other, and the centre's email was
        // printed over by «Octode Page 1 of 2».
        const page = pages ? `<span class="sf-page">${BI(`صفحة ${arD(pageNo)} من ${arD(pages)}`, `Page ${arD(pageNo)} of ${arD(pages)}`)}</span>` : '';
        return `<span class="sf-zone sf-zone-a">${nameSpan}</span><span class="sf-zone sf-zone-b">${contact}</span><span class="sf-zone sf-zone-c"><span class="sf-od">Octode</span>${page}</span>`;
      })()}
    </div>
  </div>`;
}

// The head every paper shares: the centre's mark and its name on the left, the
// paper's own name big and centred, the date and the print time on the right,
// then the rule. The forms that lay themselves out page by page (the medical
// declaration, the release, the check-in, the nitrox log) ask for this instead
// of building a head of their own, so a sheet handed to a guest and a sheet
// handed to a guide read as the same company's paper.
function familyHead(centre = {}, title = '', sub = '', { dateLabel = '', printTime = '', ar = false } = {}) {
  return `<div class="sf-head">
      <div class="sf-brand">
        ${logoFor(centre, 150, 50)}
        <div class="sf-centre">${esc(String(centre.name || ''))}</div>
      </div>
      <div class="sf-titles">
        ${title ? `<div class="sf-title">${esc(title)}</div>` : ''}
        ${sub ? `<div class="sf-sub">${esc(sub)}</div>` : ''}
      </div>
      <div class="sf-meta">
        ${dateLabel ? `<div><span>${ar ? 'التاريخ' : 'Date'}</span><b>${esc(dateLabel)}</b></div>` : ''}
        ${printTime ? `<div><span>${ar ? 'وقت الطباعة' : 'Printed'}</span><b dir="ltr">${esc(printTime)}</b></div>` : ''}
      </div>
    </div>
    <div class="sf-rule"></div>`;
}

// The foot every paper shares, and the only place the maker's name is printed.
function familyFoot(centre = {}, form = '', { rev = '01', pageNo = 0, pages = 0, ar = false, ru = false, de = false, doc = '' } = {}) {
  const name = String(centre.name || '');
  // The same three zones as the frame's foot, for the papers that build their
  // own pages: name and code, contact, then the maker with the page number on
  // its own line. The code is never the part that gets shortened.
  return `<div class="sf-foot">
      <span class="sf-zone sf-zone-a"><span class="sf-name"><span class="sf-cn">${esc(name)}</span>${form ? `<span class="sf-code"> &nbsp;·&nbsp; ${esc(form)}</span>` : ''}${rev ? `<span class="sf-code"> &nbsp;·&nbsp; ${ar ? 'مراجعة' : 'Rev.'} ${esc(rev)}</span>` : ''}</span></span>
      <span class="sf-zone sf-zone-b"><span class="sf-contact">${contactLine(centre)}</span></span>
      <span class="sf-zone sf-zone-c"><span class="sf-od">Octode</span>${pages ? `<span class="sf-page">${doc ? `${esc(doc)} &nbsp;·&nbsp; ` : ''}${ar ? `صفحة ${arD(pageNo)} من ${arD(pages)}` : ru ? `Страница ${arD(pageNo)} из ${arD(pages)}` : de ? `Seite ${arD(pageNo)} von ${arD(pages)}` : `Page ${arD(pageNo)} of ${arD(pages)}`}</span>` : ''}</span>
    </div>`;
}

// One row per ROOM, not per booking. Reception hands out keys and towels by
// room: a family of four in 412 is one line saying 412 and four. The names are
// on the boat list, which carries every passport as well. Two bookings in the
// same room collapse into that room's line, guests and money added together.
function roomsOf(list, currency = 'EUR') {
  const map = new Map();
  for (const r of list || []) {
    const key = String(r.room || '').trim() || '—';
    const cur = r.currency || currency;
    const row = map.get(key) || { room: key, guests: 0, paid: new Map(), due: new Map(), arrived: 0, count: 0 };
    row.guests += headsOf(r);
    row.count += 1;
    row.paid.set(cur, Math.round(((row.paid.get(cur) || 0) + Number(r.amountPaid || 0)) * 100) / 100);
    const due = r.writtenOff ? 0 : Math.max(0, Math.round((Number(r.price || 0) - Number(r.amountPaid || 0)) * 100) / 100);
    row.due.set(cur, Math.round(((row.due.get(cur) || 0) + due) * 100) / 100);
    if (r.boardedAt) row.arrived += 1;
    map.set(key, row);
  }
  return [...map.values()];
}

// The name the desk says out loud: the ticket holder. guests[] holds the
// ADDITIONAL guests only — the holder is the booking itself — so reading
// guests[0] printed a family member's name on the paper the desk uses to find
// the guest. The holder first, then the party, as the app's guestList() orders
// them.
function firstGuestName(r) {
  const extra = (r && r.guests && r.guests[0]) || null;
  const first = (r && r.firstName) || (extra && extra.firstName) || '';
  const last = (r && r.lastName) || (extra && extra.lastName) || '';
  return paperName(stripEmoji(first + ' ' + last));
}

// --- ورقة اليوم DS-01 ----------------------------------------------
//
// Arabic first: this sheet is read by the boat master and the guide at the
// gangway, not by an inspector. Only the form number stays in Latin, because
// that is the number the office files it under.
function dailySheetHtml({ centre = {}, date, groups, currency = 'EUR' }) {
  // One table for the whole day, divers and snorkellers together: the desk
  // reads a line, finds the ticket, and the type is a column instead of a
  // second table's heading. The boat is a column too, so the sheet is the day
  // in the order the boats load, and the numbers run on down the paper.
  const childrenOf = (b) =>
    Array.isArray(b && b.guests) ? b.guests.filter((g) => g && g.paxType === 'child').length : 0;
  const adultsOf = (b) => Math.max(0, headsOf(b) - infantsOf(b) - childrenOf(b));
  const balanceOf = (b) =>
    b.writtenOff ? 0 : Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
  // What was written off is the amount the manager wrote off, not what the
  // ticket happened to owe: the record holds the figure he signed.
  const writtenOffAmount = (b) => {
    const w = b && b.writtenOff;
    if (w && typeof w === 'object' && w.amount != null) return Math.round(Number(w.amount) * 100) / 100;
    return Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
  };
  const nameOf = (b) => stripEmoji(`${String(b.firstName || '').trim()} ${String(b.lastName || '').trim()}`).trim();

  const rows = [];
  (groups || []).forEach((g) => {
    (g.rows || []).forEach((r) => rows.push({ r, g, kind: isSnorkelBooking(r) ? 'snorkel' : 'dive' }));
  });
  if (!rows.length) return '';
  // The day as the boats load it: the boat first, then the tickets in the order
  // they were written. Two boats on one paper still read as two runs of lines.
  rows.sort((a, b) => {
    const ab = String((a.g && a.g.boatName) || '');
    const bb = String((b.g && b.g.boatName) || '');
    if (ab !== bb) return ab < bb ? -1 : 1;
    const as = String(a.r.serial || '');
    const bs = String(b.r.serial || '');
    return as < bs ? -1 : as > bs ? 1 : 0;
  });

  // How many lines a row takes, from the words it carries: a hotel name wraps
  // in its 17% column at about twenty letters a line, a trip name at about
  // fifteen. The tallest of the three decides the row.
  // A cell wraps on its words, not every N letters, so «Sunrise Arabian Beach
  // Resort & Spa» is three lines and not two: count the words the way the column
  // breaks them. The letters a line holds come from the printed sheet.
  const wrapLines = (txt, per) => {
    const words = String(txt == null ? '' : txt).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 1;
    let lines = 1;
    let cur = 0;
    for (const w of words) {
      if (!cur) {
        cur = w.length;
        while (cur > per) { lines += 1; cur -= per; }
      } else if (cur + 1 + w.length <= per) {
        cur += 1 + w.length;
      } else {
        lines += 1;
        cur = w.length;
        while (cur > per) { lines += 1; cur -= per; }
      }
    }
    return lines;
  };
  const linesOf = (x) => Math.max(
    wrapLines(x.r.hotel, 16),
    wrapLines((x.g && x.g.boatName) || '', 12),
    wrapLines((x.g && x.g.tripName) || '', 14),
    wrapLines(x.r.room, 7)
  );
  // The rows are packed until the table would run past the paper, not by a
  // count: he decided the sheet prints another page rather than shrinking a row,
  // and a row of long names is taller than a row of short ones. Measured on the
  // printed sheet: a row is 46px and holds three lines of these cells (the name
  // columns wrap at about 16, 14 and 12 letters), then each line past that adds
  // about 12px. An A4 holds a little over 830px of table once the head, the
  // legend and the foot are on it; the budget stops short of that edge so the
  // foot line keeps its room at the bottom of the paper.
  const ROW_BASE = 46;
  const ROW_LINE = 12.2;
  const TABLE_BUDGET = 790;
  const pages = [];
  let page = [];
  let used = 0;
  for (const row of rows) {
    const h = Math.max(ROW_BASE, 9 + ROW_LINE * linesOf(row));
    if (page.length && used + h > TABLE_BUDGET) { pages.push(page); page = []; used = 0; }
    page.push(row); used += h;
  }
  if (page.length) pages.push(page);
  const total = pages.length;

  // What the day is still owed, each ticket in its own currency: a day written
  // in two currencies is two figures, never one pretending to be the other.
  const owed = (() => {
    const m = new Map();
    for (const x of rows) {
      const c = x.r.currency || currency;
      m.set(c, Math.round(((m.get(c) || 0) + balanceOf(x.r)) * 100) / 100);
    }
    // The paper's own currency rule, not the screen's: moneyP() prints the
    // Egyptian pound as «ج.م», which at 6.8pt in a Latin cell reads as one
    // strange letter — the manager read it as a broken euro sign. An English
    // sheet says EGP, an Arabic sheet keeps ج.م.
    const cash = (v, c) => (arNow() ? moneyP(v, c) : moneyEn(v, c));
    return [...m.entries()].filter(([, v]) => v).map(([c, v]) => cash(v, c)).join(' + ') || cash(0, currency);
  })();

  const guests = rows.reduce((n, x) => n + headsOf(x.r), 0);
  // The eleven columns add up to the sheet, not past it: a column that runs
  // off the right edge is a balance nobody can read.
  // The heads stand on end now, so the columns are sized for their contents: the
  // name and the hotel are the two that wrap, and the counters behind them are
  // one digit wide.
  // The ticket number he reads on his own sheet: the fixed prefix once, in the
  // legend, and two digits on the row. The prefix is whatever the day's serials
  // have in common, so a centre whose serials read differently still prints
  // whole numbers instead of losing a digit to a prefix that is not theirs.
  const serials = rows.map((x) => padSerial(x.r.serial)).filter(Boolean);
  const serialPrefix = (() => {
    if (!serials.length) return '';
    let p = serials[0].slice(0, -2);
    for (const ser of serials) while (p && !ser.startsWith(p)) p = p.slice(0, -1);
    return p;
  })();
  const noOf = (r) => {
    const ser = padSerial(r.serial);
    if (!ser) return '—';
    return serialPrefix && ser.startsWith(serialPrefix) ? ser.slice(serialPrefix.length) : ser;
  };
  // The widths come from his sheet, measured column by column, with his two
  // changes on top: the ticket number wider, the balance narrower.
  // The guest's name is on the row, as he specified: the desk reads a line,
  // finds the person, then the ticket. The room and the hotel are still there,
  // the hotel narrower now that a name shares the width with it.
  // Twelve columns that add up to the sheet and no more: they used to add up to
  // 110%, so the browser squeezed every one of them and «Boat Four» printed on
  // top of «DIV». The boat and the type are the two that carry words rather
  // than a digit, so they hold the most of it, paid for by the number, the name,
  // the hotel, the balance and the arrival box.
  // Thirteen columns, each with its width written here, adding up to exactly
  // 100% under table-layout: fixed — so the browser never divides the sheet its
  // own way and no cell can grow into its neighbour. The boat and the trip are
  // two columns now: stacked in one cell they printed as «Boat FourDive Four»,
  // and a real name is longer than that.
  // The hotel and the boat are the two cells a centre fills with long words:
  // «Sunrise Arabian Beach Resort & Spa» and «Sea Wolf II». They get the width
  // to wrap onto a second line, and the room keeps enough for «114, 112» so it
  // never runs into the hotel beside it.
  // No name column: he asked for it twice (26 Dec, 08:35 and 08:57 — «شيل
  // الاسم و حط رقم الغرفة»). The room finds the guest on the boat list, and the
  // width the name took is what the hotel and the trip now use to wrap.
  const colgroup = `<colgroup>
      <col style="width:5.0%"><col style="width:12.5%"><col style="width:7.2%"><col style="width:12.8%">
      <col style="width:11.0%"><col style="width:13.3%"><col style="width:7.0%"><col style="width:5.0%">
      <col style="width:5.0%"><col style="width:5.0%"><col style="width:9.0%"><col style="width:7.2%">
    </colgroup>`;
  const thead = `<thead><tr>
      <th class="c">#</th>
      <th class="c">${P('رقم', 'No.')}</th>
      <th class="c">${P('الأوضة', 'Room')}</th>
      <th>${P('الفندق', 'Hotel')}</th>
      <th>${P('المركب', 'Boat')}</th>
      <th>${P('الرحلة', 'Trip')}</th>
      <th class="c">${P('النوع', 'Type')}</th>
      <th class="c">${P('كبار', 'Adl')}</th>
      <th class="c">${P('صغار', 'Chd')}</th>
      <th class="c">${P('رضّع', 'Inf')}</th>
      <th class="num">${P('الباقي', 'Bal.')}</th>
      <th class="c">${P('نزل', 'In')}</th>
    </tr></thead>`;

  const rowHtml = (x, n) => {
    const r = x.r;
    const bal = balanceOf(r);
    return `<tr>
        <td class="c ds-no">${arD(n)}</td>
        <td class="c ltr ds-fullserial" style="white-space:nowrap">${esc(r.serial || '')}</td>
        <td class="c">${esc(r.room || '\u2014')}</td>
        <td>${esc(r.hotel || '\u2014')}</td>
        <td>${esc((x.g && x.g.boatName) || '')}</td>
        <td>${esc((x.g && x.g.tripName) || '')}</td>
        <td class="c">${x.kind === 'snorkel' ? P('سنركل', 'SNK') : P('غطس', 'DIV')}</td>
        <td class="c">${esc(adultsOf(r))}</td>
        <td class="c">${esc(childrenOf(r))}</td>
        <td class="c">${esc(infantsOf(r))}</td>
        <td class="num">${esc(arNow() ? moneyP(bal, r.currency || currency) : moneyEn(bal, r.currency || currency))}</td>
        <td class="c ds-arr">${r.boardedAt ? '<b>&#9745;</b>' : '&#9744;'}</td>
      </tr>`;
  };

  const pageHtml = (pageRows, pageIdx, first) => {
    const body = pageRows.map((x, i) => rowHtml(x, first + i + 1)).join('');
    // The day's total is one figure, under the last line of the day: a total on
    // every page would read as that page's own money, and the desk adds it up
    // twice.
    const foot =
      pageIdx === total - 1
        ? `<tfoot><tr class="ds-tfoot">
            <td colspan="10">${P('إجمالي الباقي', 'Total remaining')} <span class="ds-foot-count">${P(
              `${arCount(rows.length, ['حجز', 'حجزان', 'حجوزات', 'حجزاً'])} · ${arCount(guests, ['ضيف', 'ضيفان', 'ضيوف', 'ضيفاً'])}`,
              `${enPlural(rows.length, 'booking', 'bookings')} &nbsp;·&nbsp; ${enPlural(guests, 'guest', 'guests')}`,
            )}</span></td>
            <td class="num">${owed}</td><td></td>
          </tr></tfoot>`
        : '';
    return `<div class="ds-page">
      ${sheetFrame({
        centre,
        title: P('ورقة اليوم', 'Day Sheet'),
        sub: P('الرحلات / المراكب / الفلوس', 'Boarding / Boats / Money'),
        dateLabel: paperDate(date),
        printTime: clockNow(),
        form: formNo(centre, 'DS-01'),
        frameLang: arNow() ? 'ar' : 'en',
        pages: total,
        pageNo: pageIdx + 1,
        body: `<div class="ds-legend">${P(
          `غطس · سنركل &nbsp;|&nbsp; كبار · صغار · رضّع &nbsp;|&nbsp; الباقي = لسه ما اتدفعش`,
          `DIV = Dive · SNK = Snorkel &nbsp;|&nbsp; Adl · Chd · Inf &nbsp;|&nbsp; Balance = still unpaid`,
        )}</div>
        ${pageIdx === 0
          ? `<div class="ds-note">${P('الصفوف: تاريخ الرحلة اللي فوق. الفلوس: باقي كل تكت لوحده، مش كاش اليوم.', 'Rows: the trip date above. Money: each ticket’s own balance, not the day’s cash.')}</div>`
          : ''}
        <table class="ds-table">${colgroup}${thead}<tbody>${body}</tbody>${foot}</table>`,
      })}
    </div>`;
  };
  let seen = 0;
  return pages.map((p, i) => { const html = pageHtml(p, i, seen); seen += p.length; return html; }).join('');
}

export function printDailyBoatSheet(opts = {}) {
  usePaperLang(opts.lang);
  printDoc(dailySheetHtml(opts), { page: 'page-ds', dir: arNow() ? 'rtl' : 'ltr' });
}

// --- BL-01 Boat List / Bootsliste ----------------------------------

// The heads in the app's language. The English is the form's own words; the
// Arabic is the same column for a centre reading the app in Arabic.
const BL_AR = {
  '# Nr.': 'م',
  'First Name': 'الاسم',
  'Last Name': 'اسم العائلة',
  'Birth Date': 'تاريخ الميلاد',
  'Country': 'البلد',
  'Sex': 'النوع',
  'Passport No.': 'رقم الباسبور',
  'Hotel Name': 'الفندق',
  'Room': 'الأوضة',
  'S1': 'م١',
  'S2': 'م٢',
  'S3': 'م٣',
};
const BL_COLS = [
  // A4 portrait inside a 12mm margin is 186mm of table. Every column has its
  // width here and the widths add up to exactly that, so nothing has to be
  // squeezed by the browser and no header can slide under its neighbour.
  //
  // The two name columns are the widest of the text columns on purpose: "Anna"
  // broke into "Ann" and "a" at 21mm, which is the sort of thing a guest reads
  // as a broken paper. The passport and hotel columns give up a little to pay
  // for it, and anything that still cannot fit shrinks its own cell's type.
  // Percentages of the sheet, not millimetres: the widths then add up to
  // exactly 100% of whatever the printer gives, so a narrower page box narrows
  // the columns instead of pushing the first ones off the left edge.
  // The last two columns (Boarded / An Bord and Waiver Signed / Erkl. unterz.)
  // are gone: he ticks those on the paper, and the room they took was what
  // squeezed the names. Their width went to the two name columns and to the
  // hotel, which is the one that used to wrap onto a second line.
  // Two digits need the room: at 3.4% «10» wrapped onto a second line and
  // doubled the height of every row past the ninth, which is what pushed the
  // last rows of a full boat onto a page of their own.
  ['# Nr.', 'c', '5.2%'],
  // He read the sheet and said the names had far more room than they need and
  // the hotel far less. The two name columns give up nineteen points between
  // them — enough left for the longest family name on one line — and the hotel
  // takes almost all of it, because a real hotel name is three or four words
  // long and it is the one thing on this sheet a driver has to read.
  // He read this sheet too: the names and the rest of the cells were cramped.
  // The two name columns take five points more between them, paid for by the
  // number, the date, the country, the sex, the room and the three site boxes —
  // every one of them holds a word or a digit, while a family name is the thing
  // a driver reads out loud.
  ['First Name', '', '15.4%'],
  ['Last Name', '', '18.4%'],
  // He asked for the room to sit right after the names: at the gangway the room
  // is what the desk asks for first, and it was three columns away.
  ['Room', 'c', '5.0%'],
  // He asked for the hotel right beside the room: together they are the one
  // fact the desk asks for at the gangway.
  ['Hotel Name', '', '14.7%'],
  ['Birth Date', 'c', '8.8%'],
  ['Country', 'c', '7.6%'],
  ['Sex', 'c', '4.6%'],
  ['Passport No.', 'c', '11.6%'],
  // He asked for the flag chips off this sheet entirely: they were read as
  // noise at the gangway and the paper is not where a minor is flagged. Their
  // width went to the hotel, which is the longest real text here, and a point
  // to the family name, which was the tightest after the last change.

  // S1/S2/S3 keep the width the heading needs to be read whole and the pen
  // needs to tick.
  ['S1', 'c', '2.9%'],
  ['S2', 'c', '2.9%'],
  ['S3', 'c', '2.9%'],
];

function boatListHtml({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
  // Twenty rows to an A4 landscape sheet, measured on the printed page. Twenty
  // was what he asked for and twenty is what fits now that the two trailing
  // columns are gone: the room they took is what used to push the last rows of
  // every sheet onto a page of their own. A bigger boat does not lose anybody:
  // the names carry on to the next sheet with the same columns, the same header
  // and the trip and date repeated, marked as a continuation, and every sheet
  // says which page it is.
  // The sheet says what kind of trip it is: a dive boat with a snorkeling
  // heading on it is a paper the guide has to explain at the gangway.
  const snorkel = rows.length ? rows.every((r) => r && r.snorkelOnly) : false;
  const PER_SHEET = 20;
  // Twenty numbered lines on every sheet, whatever the boat holds: that is the
  // paper the guide carries, and the empty lines are where a walk-in is written
  // at the gangway. Guests fill from row one; a boat bigger than twenty carries
  // on to a second sheet with the same head and its own page number.
  const total = Math.max(1, Math.ceil(Math.max(rows.length, 1) / PER_SHEET));
  // The sheet has a column for the first name and a column for the rest. A
  // guest written into one box ("Ahmed Mohamed Hassan") is split here: the
  // first word goes in the first column, everything after it in the second, so
  // a long family name sits in its own wide column instead of pushing the row
  // onto a second line.
  const nameParts = (r) => {
    if (!r) return { first: '', last: '' };
    const all = stripEmoji(`${String(r.firstName || '').trim()} ${String(r.lastName || '').trim()}`);
    if (!all) return { first: '', last: '' };
    const bits = all.split(/\s+/);
    return { first: bits[0] || '', last: bits.slice(1).join(' ') };
  };
  const rowHtml = (r, number) => `<tr>
      <td dir="auto" class="c">${number}</td>
      <td dir="auto"><span class="bl-first">${r ? esc(nameParts(r).first) : ''}</span></td>
      <td dir="auto">${r ? esc(nameParts(r).last) : ''}</td>
      <td dir="auto" class="c">${r ? esc(r.room || '') : ''}</td>
      <td dir="auto" class="bl-hotel">${r ? esc(r.hotel || '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(fmtDate(r.dob)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(iso3(r.nationality)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? (r.sex === 'F' ? 'F' : r.sex === 'M' ? 'M' : '') : ''}</td>
      <td dir="auto" class="c ltr">${ppCell(r)}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
    </tr>`;
  const headHtml = () => `
      <table class="hdr">
        <tr>
          <td dir="auto"><span>${P('التاريخ', 'Date')}</span><b>${esc(paperDate(date))}</b></td>
          <td dir="auto"><span>${P('المركب', 'Boat Name')}</span>${boatField(boatName)}</td>
          <td dir="auto"><span>${P('الرحلة', 'Trip Name')}</span><b>${esc(tripName || '')}</b></td>
          <td dir="auto"><span>${P('الكاميرا مان', 'Camera Man')}</span><b>${esc(setup.cameraMan || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>${P('جايد ١', 'Guide 1')}</span><b>${esc(setup.guide1 || '')}</b></td>
          <td dir="auto"><span>${P('جايد ٢', 'Guide 2')}</span><b>${esc(setup.guide2 || '')}</b></td>
          <td dir="auto"><span>${P('جايد ٣', 'Guide 3')}</span><b>${esc(setup.guide3 || '')}</b></td>
          <td dir="auto"><span>${P('الموقع ١', 'Site 1')}</span><b>${esc(setup.site1 || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>${P('الموقع ٢', 'Site 2')}</span><b>${esc(setup.site2 || '')}</b></td>
          <td dir="auto"><span>${P('الموقع ٣', 'Site 3')}</span><b>${esc(setup.site3 || '')}</b></td>
          <td dir="auto" colspan="2"></td>
        </tr>
      </table>`;
  const tailHtml = `<div class="form-note">${P('م١ / م٢ / م٣: علّم ✓ لو الضيف نزل الماية في الموقع ١ / ٢ / ٣.', 'S1 / S2 / S3: tick ✓ if the guest entered the water at Site 1 / 2 / 3.')}</div>`;
  const sheets = [];
  for (let p = 0; p < total; p++) {
    const chunk = rows.slice(p * PER_SHEET, p * PER_SHEET + PER_SHEET);
    const body = [];
    const onThisSheet = PER_SHEET;
    for (let i = 0; i < onThisSheet; i++) body.push(rowHtml(chunk[i], p * PER_SHEET + i + 1));
    sheets.push(sheetFrame({
      centre,
      title: P('قايمة المركب', 'Boat List'),
      // The first sheet is the sheet, not a continuation of one: «continued»
      // belongs on the sheets that carry a boat's names on past the first.
      // No trip line under the title: he read the sheet and asked for the one
      // under «Boat List» to go. What stays is the marker a second sheet needs,
      // so a sheet that carries the names on is still named as a continuation.
      sub: total > 1 && p > 0 ? P('تكمله', 'continued') : '',
      // The date is on this paper twice otherwise: once in the head above
      // «Printed» and again as the first cell of the trip block, which is the
      // paper's own date field. The rule is one date per paper: where the body
      // has its own date field the head carries only the print time, and where
      // it has none the head carries the date.
      printTime: clockNow(),
      form: formNo(centre, 'BL-01'),
      pages: total,
      pageNo: p + 1,
      extraClass: 'bl bl-sheet',
      body: `${headHtml()}
      <table class="grid bl-grid">
        <thead><tr>${BL_COLS.map(([label, cls, w]) => `<th class="${cls}" ${w ? `style="width:${w}"` : ''}>${P(BL_AR[label] || label, label)}</th>`).join('')}</tr></thead>
        <tbody>${body.join('')}</tbody>
      </table>
      ${tailHtml}`,
    }));
  }
  return sheets.join('');
}

export function printBoatList(opts) {
  printDoc(boatListHtml(opts), { page: 'page-bl', landscape: true, paper: 'landscape', dir: P('rtl', 'ltr') });
}

// One document, one list per boat: what «قائمة المركب» prints when no boat has
// been chosen. Printing the first boat and dropping the rest put guests on no
// paper at all.
export function printBoatLists({ centre = {}, sheets = [] }) {
  const html = (sheets || [])
    .map((s) => `<div class="bl-doc">${boatListHtml({ centre, date: s.date, boatName: s.boatName, tripName: s.tripName, setup: s.setup, rows: s.rows })}</div>`)
    .join('');
  printDoc(html, { page: 'page-bl', landscape: true, paper: 'landscape' });
}

// --- الدايف لست DL-01 -----------------------------------------------
//
// The guide's own paper for a trip that dives: one sheet per boat per trip,
// twenty divers to a sheet, and a second sheet with the same head when the boat
// is fuller than that. The names, the level and the logged dives come off the
// day's tickets; the gas, the blend, the tank number, the times, the depths and
// the diver's own signature are all written on the boat by hand, so the paper
// asks for none of them and those boxes leave the printer empty.
const DL_FILL = (w) => `<i class="dl-fill" style="width:${w}"></i>`;

// «24 Dec 2026», the way the centre's paper writes a date. The month in words
// because 12/24 and 24/12 are the same seven characters and two different days,
// and this sheet is read at a glance on a boat.
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function paperDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return String(iso || '');
  // An Arabic paper writes its month in Arabic, with the same Latin figures:
  // «28 ديسمبر 2026». An English month under an Arabic head reads as a paper
  // that was translated word by word.
  // The month is isolated as an Arabic run of its own, so the day stays in front
  // of it and the year behind it: «31 \u062f\u064a\u0633\u0645\u0628\u0631 2026», never «31 2026 \u062f\u064a\u0633\u0645\u0628\u0631».
  if (arNow()) return `${d} \u2067${AR_MO[m - 1]}\u2069 ${y}`;
  return `${d} ${MON_EN[m - 1]} ${y}`;
}

function diveListHtml({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
  const PER_SHEET = 20;
  const total = Math.max(1, Math.ceil(Math.max(rows.length, 1) / PER_SHEET));
  // The same rule the boat list uses: a guest written into one box is split at
  // the first space, so the family name gets its own column.
  const nameParts = (r) => {
    const all = `${String((r && r.first) || '').trim()} ${String((r && r.last) || '').trim()}`.trim();
    if (!all) return { first: '', last: '' };
    const bits = all.split(/\s+/);
    return { first: bits[0] || '', last: bits.slice(1).join(' ') };
  };
  const cell = (v) => esc(String(v == null ? '' : v));
  const rowHtml = (r, number) => `<tr>
      <td class="c">${number}</td>
      <td dir="auto"><span class="bl-first">${r ? cell(nameParts(r).first) : ''}</span></td>
      <td dir="auto">${r ? cell(nameParts(r).last) : ''}</td>
      <td class="c">${r ? cell(r.room) : ''}</td>
      <td dir="auto">${r ? cell(r.cert) : ''}</td>
      <td></td><td></td><td></td>
      <td></td><td></td><td></td>
      <td></td><td></td><td></td>
      <td></td>
      <td dir="auto">${r ? cell(r.notes) : ''}</td>
    </tr>`;
  // The head is the boat list's head, cell for cell, because the two sheets are
  // filled in by the same desk on the same morning: date, boat, trip and camera
  // man on the first row, then three names and the sites. The one word that
  // differs is the names: they are the guides on the boat list and the divers
  // here. The trip times (departure and return) are off this sheet — he asked
  // for the two papers to carry the same block, and the boat list has no times.
  const headHtml = () => `
        <table class="hdr dl-hdr">
        <colgroup><col style="width:24%"><col style="width:26%"><col style="width:25%"><col style="width:25%"></colgroup>
        <tr>
          <td dir="auto"><span>${P('التاريخ', 'Date')}</span><b>${esc(paperDate(date))}</b></td>
          <td dir="auto"><span>${P('المركب', 'Boat Name')}</span>${boatField(boatName)}</td>
          <td dir="auto"><span>${P('الرحلة', 'Trip Name')}</span><b>${esc(tripName || '')}</b></td>
          <td dir="auto"><span>${P('الكاميرا مان', 'Camera Man')}</span><b>${esc(setup.cameraMan || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>${P('غطاس ١', 'Diver 1')}</span><b>${esc(setup.diver1 || '')}</b></td>
          <td dir="auto"><span>${P('غطاس ٢', 'Diver 2')}</span><b>${esc(setup.diver2 || '')}</b></td>
          <td dir="auto"><span>${P('غطاس ٣', 'Diver 3')}</span><b>${esc(setup.diver3 || '')}</b></td>
          <td dir="auto"><span>${P('الموقع ١', 'Site 1')}</span><b>${esc(setup.site1 || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>${P('الموقع ٢', 'Site 2')}</span><b>${esc(setup.site2 || '')}</b></td>
          <td dir="auto"><span>${P('الموقع ٣', 'Site 3')}</span><b>${esc(setup.site3 || '')}</b></td>
          <td dir="auto" colspan="2"></td>
        </tr>
      </table>`;
  const tailHtml = () => `<div class="dl-strip">
        <span>${P('فاصل السطح', 'Surface interval')} ${DL_FILL('12mm')} ${P('دقيقة', 'min')}</span>
        <span>${P('رجوع المركب', 'Boat back')} ${DL_FILL('14mm')}</span>
        <span>${P('أسطوانات: هواء', 'Tanks: air')} ${DL_FILL('8mm')} ${P('نايتروكس', 'nx')} ${DL_FILL('8mm')}</span>
        <span>${P('شنطة أكسجين', 'O2 kit')} ${tick}</span>
        <span>${P('شنطة إسعافات', 'Medical box')} ${tick}</span>
        <span>${P('توقيع الجايد', 'Guide signature')} ${DL_FILL('26mm')}</span>
      </div>
      <div class="dl-count"><span class="dl-count-lead">${P('عدّ الرؤوس، الكل رجع المركب:', 'Head count, everybody back on board:')}</span>
        <span>${P('غطسة ١', 'Dive 1')} ${P('دخول', 'in')} ${DL_FILL('7mm')} ${P('خروج', 'out')} ${DL_FILL('7mm')}</span>
        <span>${P('غطسة ٢', 'Dive 2')} ${P('دخول', 'in')} ${DL_FILL('7mm')} ${P('خروج', 'out')} ${DL_FILL('7mm')}</span>
        <span>${P('غطسة ٣', 'Dive 3')} ${P('دخول', 'in')} ${DL_FILL('7mm')} ${P('خروج', 'out')} ${DL_FILL('7mm')}</span>
      </div>
      <div class="form-note">${P('الجايد شايلها على المركب وبيكتبها وهو ماشي: وقت الدخول، ووقت الخروج، وأعمق نقطة في كل غطسة، لكل غطاس. الأوقات ٢٤ ساعة، والأعماق بالمتر. الغطسة التالتة نفس التلات خانات؛ والرابعة محتاجة ورقة تانية. السنوركل اللي راكب معانا ليه سطر كمان: السطر بيقول SN في خانة الشهادة، واملا الدخول والخروج بس. كل غطاس بيوقّع في سطره مرة واحدة، في آخر اليوم.', 'The guide carries this on the boat and writes it as the day goes: time in, time out and the deepest point of each dive, for every diver. Times 24 h, depths in metres. A third dive uses the same three boxes; a fourth needs a second sheet. Snorkellers travelling on the boat get a line too: the line reads SN in the cert column, and you fill in and out only. Each diver signs in their own line once, at the end of the day.')}</div>
      `;
  const sheets = [];
  for (let p = 0; p < total; p++) {
    const chunk = rows.slice(p * PER_SHEET, p * PER_SHEET + PER_SHEET);
    const body = [];
    for (let i = 0; i < PER_SHEET; i++) body.push(rowHtml(chunk[i], p * PER_SHEET + i + 1));
    const dlBody = `${headHtml()}
      <table class="grid bl-grid dl-grid">
        <thead>
          <tr>
            <th rowspan="2" class="c" style="width:3.2%">#</th>
            <th rowspan="2" style="width:13.2%">${P('الاسم', 'First name')}</th>
            <th rowspan="2" style="width:13.8%">${P('اسم العائلة', 'Last name')}</th>
            <th rowspan="2" class="c" style="width:5.6%">${P('الأوضة', 'Room')}</th>
            <th rowspan="2" style="width:10.8%">${P('الشهادة / الغطسات', 'Cert / dives')}</th>
            <th colspan="3" class="c dl-grp">${P('غطسة ١', 'DIVE 1')}</th>
            <th colspan="3" class="c dl-grp">${P('غطسة ٢', 'DIVE 2')}</th>
            <th colspan="3" class="c dl-grp">${P('غطسة ٣', 'DIVE 3')}</th>
            <th rowspan="2" class="c" style="width:13%">${P('توقيع الغطاس', 'Diver sign')}</th>
            <th rowspan="2" style="width:8.8%">${P('ملاحظات', 'Notes')}</th>
          </tr>
          <tr>
            <th class="c" style="width:4%">${P('دخول', 'In')}</th><th class="c" style="width:4%">${P('خروج', 'Out')}</th><th class="c" style="width:3.6%">${P('م', 'm')}</th>
            <th class="c" style="width:4%">${P('دخول', 'In')}</th><th class="c" style="width:4%">${P('خروج', 'Out')}</th><th class="c" style="width:3.6%">${P('م', 'm')}</th>
            <th class="c" style="width:4%">${P('دخول', 'In')}</th><th class="c" style="width:4%">${P('خروج', 'Out')}</th><th class="c" style="width:3.6%">${P('م', 'm')}</th>
          </tr>
        </thead>
        <tbody>${body.join('')}</tbody>
      </table>
      ${tailHtml()}`;
    sheets.push(sheetFrame({
      centre,
      title: P('قايمة الغطس', 'Diving List'),
      sub: P('مانيفست المركب · ورقة لكل مركب في الرحلة · الجايد بيكتبها وهو ماشي', 'Boat manifest · one per boat per trip · the guide writes it as the day goes'),
      // The date is in this paper's own DATE cell in the trip block, so the
      // head carries the print time only: one date per paper.
      
      printTime: clockNow(),
      form: formNo(centre, 'DL-01'),
      pages: total,
      pageNo: p + 1,
      extraClass: 'bl bl-sheet dl-sheet',
      body: dlBody,
    }));
  }
  return sheets.join('');
}

export function printDiveList(opts) {
  printDoc(diveListHtml(opts), { page: 'page-bl page-dl', landscape: true, paper: 'landscape', dir: P('rtl', 'ltr') });
}

// --- الإقرار الطبي MD-01 --------------------------------------------
//
// The centre's own paper, word for word from the form he approved: the ten
// questions a diver answers before he boards, the statement he signs, and the
// doctor's half for the diver who answered YES. Reception prints it blank, as
// he asked: the guest writes his own name and answers, so not one box on the
// sheet carries a value the app put there. Copies: a boat of twenty needs
// twenty, and the desk says how many before it prints.
const MD_LANGS = {
  en: {
    title: 'DIVER MEDICAL DECLARATION',
    sub: 'Diver Medical Participant Questionnaire \u00b7 every diver, every trip',
    date: 'Date', boat: 'Boat', trip: 'Trip', guide: 'Guide',
    hash: '#', question: 'Question', yes: 'YES', no: 'NO',
    statementLead: 'Participant statement.',
    statement: 'I have answered all questions honestly, and I understand that I accept responsibility for any consequences resulting from any questions I may have answered inaccurately or for my failure to disclose any existing or past health conditions.',
    signature: 'SIGNATURE', name: 'NAME', born: 'BORN', guardian: 'GUARDIAN',
    physician: 'PHYSICIAN \u2014 ONLY IF A QUESTION WAS ANSWERED YES',
    doctor: 'DOCTOR', approved: 'Approved to dive', notApproved: 'Not approved', stamp: 'Doctor stamp', remarks: 'REMARKS', footDoc: 'Declaration',
    note: 'The Diver Medical Participant Questionnaire. A YES sends the diver to the doctor before the dive list prints his name. Signed per trip, not once per guest.',
    intro:
      'Recreational scuba diving and freediving requires good physical and mental health. There are a few medical conditions which can be hazardous while diving, listed below. Those who have, or are predisposed to, any of these conditions, should be evaluated by a physician. This questionnaire gives a basis to decide whether you should seek that evaluation. If you are feeling ill, avoid diving.',
    pregNote: 'Note to women: if you are pregnant, or trying to become pregnant, do not dive.',
    box: 'BOX',
    referral:
      'A YES to any question means a physician must evaluate you before you dive. Questions 1, 2, 4, 6, 7, 8 and 9 send you to the follow-up box beside them (A to G); questions 3, 5 and 10 are the ones the Chamber marks with an asterisk.',
    questions: [      'I have had problems with my lungs, breathing, heart or blood affecting my normal physical or mental performance.',      'I am over 45 years of age.',
      'I struggle to perform moderate exercise (for example, walk 1.6 km in 14 minutes, or swim 200 m without resting), or I have been unable to take part in normal physical activity in the past 12 months for fitness or health reasons.',      'I have had problems with my eyes, ears, nasal passages or sinuses.',      'I have had surgery in the last 12 months, or ongoing problems from past surgery.',      'I have lost consciousness, had migraine headaches, seizures, stroke, significant head injury, or a persistent neurological condition.',      'I am having, or have had in the last five years, treatment for psychological problems, panic attacks, addiction, or I have a learning or developmental disability.',      'I have had back problems, hernia, ulcers or diabetes.',      'I have had stomach or intestine problems, including recent diarrhoea.',      'I am taking prescription medication (except birth control, or anti-malarial other than mefloquine).',
    ],
  },
  de: {
    title: 'TAUCHER \u2014 GESUNDHEITSERKL\u00c4RUNG',
    sub: 'Fragebogen f\u00fcr Taucher \u00b7 jeder Taucher, jede Fahrt',
    date: 'Datum', boat: 'Boot', trip: 'Fahrt', guide: 'Guide',
    hash: '#', question: 'Frage', yes: 'JA', no: 'NEIN',
    statementLead: 'Erkl\u00e4rung des Teilnehmers.',
    statement: 'Ich habe alle Fragen wahrheitsgem\u00e4\u00df beantwortet und verstehe, dass ich die Verantwortung f\u00fcr alle Folgen trage, die sich aus einer ungenauen Antwort oder aus der Nichtangabe einer bestehenden oder fr\u00fcheren Erkrankung ergeben.',
    signature: 'UNTERSCHRIFT', name: 'NAME', born: 'GEBOREN', guardian: 'ERZIEHUNGSBERECHTIGTE(R)',
    physician: 'ARZT \u2014 NUR WENN EINE FRAGE MIT JA BEANTWORTET WURDE',
    doctor: 'ARZT', approved: 'Zum Tauchen geeignet', notApproved: 'Nicht geeignet', stamp: 'Arztstempel', remarks: 'BEMERKUNGEN', footDoc: 'Erkl\u00e4rung',
    note: 'Fragebogen f\u00fcr Taucher. Ein JA schickt den Taucher zum Arzt, bevor sein Name auf der Tauchliste steht. Pro Fahrt unterschrieben, nicht einmal pro Gast.',
    intro:      'Sporttauchen und Apnoetauchen erfordern eine gute k\u00f6rperliche und geistige Gesundheit. Einige Erkrankungen k\u00f6nnen beim Tauchen gef\u00e4hrlich werden; sie sind unten aufgef\u00fchrt. Wer an einer dieser Erkrankungen leidet oder daf\u00fcr anf\u00e4llig ist, sollte \u00e4rztlich untersucht werden. Dieser Fragebogen hilft festzustellen, ob eine solche Untersuchung n\u00f6tig ist. Wenn Sie sich krank f\u00fchlen, tauchen Sie nicht.',
    pregNote: 'Hinweis f\u00fcr Frauen: Wenn Sie schwanger sind oder eine Schwangerschaft planen, tauchen Sie nicht.',
    box: 'KASTEN',
    referral:      'Ein JA bei einer Frage bedeutet, dass ein Arzt Sie vor dem Tauchen untersuchen muss. Die Fragen 1, 2, 4, 6, 7, 8 und 9 verweisen auf das zugeh\u00f6rige K\u00e4stchen (A bis G); die Fragen 3, 5 und 10 sind die, die die Kammer mit einem Sternchen markiert.',
    questions: [      'Ich hatte Probleme mit Lunge, Atmung, Herz oder Blut, die meine normale k\u00f6rperliche oder geistige Leistungsf\u00e4higkeit beeinflussen.',      'Ich bin \u00fcber 45 Jahre alt.',
      'Ich habe M\u00fche mit m\u00e4\u00dfiger k\u00f6rperlicher Belastung (zum Beispiel 1,6 km in 14 Minuten gehen oder 200 m ohne Pause schwimmen), oder ich konnte in den letzten 12 Monaten aus Gesundheits- oder Fitnessgr\u00fcnden nicht normal aktiv sein.',      'Ich hatte Probleme mit Augen, Ohren, Naseng\u00e4ngen oder Nebenh\u00f6hlen.',      'Ich wurde in den letzten 12 Monaten operiert oder habe anhaltende Probleme nach einer Operation.',      'Ich habe das Bewusstsein verloren, hatte Migr\u00e4neattacken, Kr\u00e4mpfe, einen Schlaganfall, eine schwere Kopfverletzung oder eine anhaltende neurologische Erkrankung.',      'Ich bin in Behandlung oder war in den letzten f\u00fcnf Jahren in Behandlung wegen psychischer Probleme, Panikattacken oder Sucht, oder ich habe eine Lern- oder Entwicklungsbeeintr\u00e4chtigung.',      'Ich hatte R\u00fcckenprobleme, eine Hernie, Geschw\u00fcre oder Diabetes.',      'Ich hatte Magen- oder Darmprobleme, auch k\u00fcrzlich Durchfall.',      'Ich nehme verschreibungspflichtige Medikamente (au\u00dfer Verh\u00fctungsmitteln oder Malariaprophylaxe, ausgenommen Mefloquin).',
    ],
  },
  ru: {
    title: '\u041c\u0415\u0414\u0418\u0426\u0418\u041d\u0421\u041a\u0410\u042f \u0414\u0415\u041a\u041b\u0410\u0420\u0410\u0426\u0418\u042f \u0414\u0410\u0419\u0412\u0415\u0420\u0410',
    sub: '\u041e\u043f\u0440\u043e\u0441\u043d\u0438\u043a \u0434\u043b\u044f \u0434\u0430\u0439\u0432\u0435\u0440\u0430 \u00b7 \u043a\u0430\u0436\u0434\u044b\u0439 \u0434\u0430\u0439\u0432\u0435\u0440, \u043a\u0430\u0436\u0434\u044b\u0439 \u0432\u044b\u0435\u0437\u0434',
    date: '\u0414\u0430\u0442\u0430', boat: '\u041a\u0430\u0442\u0435\u0440', trip: '\u0412\u044b\u0435\u0437\u0434', guide: '\u0413\u0438\u0434',
    hash: '\u2116', question: '\u0412\u043e\u043f\u0440\u043e\u0441', yes: '\u0414\u0410', no: '\u041d\u0415\u0422',
    statementLead: '\u0417\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u0435 \u0443\u0447\u0430\u0441\u0442\u043d\u0438\u043a\u0430.',
    statement: '\u042f \u043e\u0442\u0432\u0435\u0442\u0438\u043b \u043d\u0430 \u0432\u0441\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b \u0447\u0435\u0441\u0442\u043d\u043e \u0438 \u043f\u043e\u043d\u0438\u043c\u0430\u044e, \u0447\u0442\u043e \u043d\u0435\u0441\u0443 \u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043d\u043d\u043e\u0441\u0442\u044c \u0437\u0430 \u043b\u044e\u0431\u044b\u0435 \u043f\u043e\u0441\u043b\u0435\u0434\u0441\u0442\u0432\u0438\u044f \u043d\u0435\u0442\u043e\u0447\u043d\u043e\u0433\u043e \u043e\u0442\u0432\u0435\u0442\u0430 \u0438\u043b\u0438 \u0441\u043a\u0440\u044b\u0442\u0438\u044f \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044e\u0449\u0435\u0433\u043e \u0438\u043b\u0438 \u043f\u0435\u0440\u0435\u043d\u0435\u0441\u0435\u043d\u043d\u043e\u0433\u043e \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u044f.',
    signature: '\u041f\u041e\u0414\u041f\u0418\u0421\u042c', name: '\u0418\u041c\u042f', born: '\u0414\u0410\u0422\u0410 \u0420\u041e\u0416\u0414\u0415\u041d\u0418\u042f', guardian: '\u0417\u0410\u041a\u041e\u041d\u041d\u042b\u0419 \u041f\u0420\u0415\u0414\u0421\u0422\u0410\u0412\u0418\u0422\u0415\u041b\u042c',
    physician: '\u0412\u0420\u0410\u0427 \u2014 \u0422\u041e\u041b\u042c\u041a\u041e \u0415\u0421\u041b\u0418 \u041d\u0410 \u0412\u041e\u041f\u0420\u041e\u0421 \u041e\u0422\u0412\u0415\u0427\u0415\u041d\u041e \u00ab\u0414\u0410\u00bb',
    doctor: '\u0412\u0420\u0410\u0427', approved: '\u0414\u043e\u043f\u0443\u0449\u0435\u043d \u043a \u043f\u043e\u0433\u0440\u0443\u0436\u0435\u043d\u0438\u044e', notApproved: '\u041d\u0435 \u0434\u043e\u043f\u0443\u0449\u0435\u043d', stamp: '\u041f\u0435\u0447\u0430\u0442\u044c \u0432\u0440\u0430\u0447\u0430', remarks: '\u0417\u0410\u041c\u0415\u0427\u0410\u041d\u0418\u042f', footDoc: '\u0414\u0435\u043a\u043b\u0430\u0440\u0430\u0446\u0438\u044f',
    note: '\u041e\u043f\u0440\u043e\u0441\u043d\u0438\u043a \u0434\u043b\u044f \u0434\u0430\u0439\u0432\u0435\u0440\u0430. \u041e\u0442\u0432\u0435\u0442 \u00ab\u0414\u0410\u00bb \u043d\u0430\u043f\u0440\u0430\u0432\u043b\u044f\u0435\u0442 \u0434\u0430\u0439\u0432\u0435\u0440\u0430 \u043a \u0432\u0440\u0430\u0447\u0443 \u0434\u043e \u0442\u043e\u0433\u043e, \u043a\u0430\u043a \u0435\u0433\u043e \u0438\u043c\u044f \u043f\u043e\u044f\u0432\u0438\u0442\u0441\u044f \u0432 \u0441\u043f\u0438\u0441\u043a\u0435 \u043f\u043e\u0433\u0440\u0443\u0436\u0435\u043d\u0438\u0439. \u041f\u043e\u0434\u043f\u0438\u0441\u044b\u0432\u0430\u0435\u0442\u0441\u044f \u043d\u0430 \u043a\u0430\u0436\u0434\u044b\u0439 \u0432\u044b\u0435\u0437\u0434, \u0430 \u043d\u0435 \u043e\u0434\u0438\u043d \u0440\u0430\u0437 \u043d\u0430 \u0433\u043e\u0441\u0442\u044f.',
    intro:      '\u041b\u044e\u0431\u0438\u0442\u0435\u043b\u044c\u0441\u043a\u0438\u0439 \u0434\u0430\u0439\u0432\u0438\u043d\u0433 \u0438 \u0444\u0440\u0438\u0434\u0430\u0439\u0432\u0438\u043d\u0433 \u0442\u0440\u0435\u0431\u0443\u044e\u0442 \u0445\u043e\u0440\u043e\u0448\u0435\u0433\u043e \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u043e\u0433\u043e \u0438 \u043f\u0441\u0438\u0445\u0438\u0447\u0435\u0441\u043a\u043e\u0433\u043e \u0437\u0434\u043e\u0440\u043e\u0432\u044c\u044f. \u0415\u0441\u0442\u044c \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u044f, \u043a\u043e\u0442\u043e\u0440\u044b\u0435 \u043c\u043e\u0433\u0443\u0442 \u0431\u044b\u0442\u044c \u043e\u043f\u0430\u0441\u043d\u044b \u043f\u0440\u0438 \u043f\u043e\u0433\u0440\u0443\u0436\u0435\u043d\u0438\u0438; \u043e\u043d\u0438 \u043f\u0435\u0440\u0435\u0447\u0438\u0441\u043b\u0435\u043d\u044b \u043d\u0438\u0436\u0435. \u0422\u0435\u043c, \u0443 \u043a\u043e\u0433\u043e \u0435\u0441\u0442\u044c \u0442\u0430\u043a\u0438\u0435 \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u044f \u0438\u043b\u0438 \u043f\u0440\u0435\u0434\u0440\u0430\u0441\u043f\u043e\u043b\u043e\u0436\u0435\u043d\u043d\u043e\u0441\u0442\u044c \u043a \u043d\u0438\u043c, \u0441\u043b\u0435\u0434\u0443\u0435\u0442 \u043f\u0440\u043e\u0439\u0442\u0438 \u043e\u0431\u0441\u043b\u0435\u0434\u043e\u0432\u0430\u043d\u0438\u0435 \u0443 \u0432\u0440\u0430\u0447\u0430. \u042d\u0442\u043e\u0442 \u043e\u043f\u0440\u043e\u0441\u043d\u0438\u043a \u043f\u043e\u043c\u043e\u0433\u0430\u0435\u0442 \u043f\u043e\u043d\u044f\u0442\u044c, \u043d\u0443\u0436\u043d\u043e \u043b\u0438 \u0442\u0430\u043a\u043e\u0435 \u043e\u0431\u0441\u043b\u0435\u0434\u043e\u0432\u0430\u043d\u0438\u0435. \u0415\u0441\u043b\u0438 \u0432\u044b \u043f\u043b\u043e\u0445\u043e \u0441\u0435\u0431\u044f \u0447\u0443\u0432\u0441\u0442\u0432\u0443\u0435\u0442\u0435, \u043d\u0435 \u043f\u043e\u0433\u0440\u0443\u0436\u0430\u0439\u0442\u0435\u0441\u044c.',
    pregNote: '\u041f\u0440\u0438\u043c\u0435\u0447\u0430\u043d\u0438\u0435 \u0434\u043b\u044f \u0436\u0435\u043d\u0449\u0438\u043d: \u0435\u0441\u043b\u0438 \u0432\u044b \u0431\u0435\u0440\u0435\u043c\u0435\u043d\u043d\u044b \u0438\u043b\u0438 \u043f\u043b\u0430\u043d\u0438\u0440\u0443\u0435\u0442\u0435 \u0431\u0435\u0440\u0435\u043c\u0435\u043d\u043d\u043e\u0441\u0442\u044c, \u043d\u0435 \u043f\u043e\u0433\u0440\u0443\u0436\u0430\u0439\u0442\u0435\u0441\u044c.',
    box: '\u0411\u041b\u041e\u041a',
    referral:      '\u041e\u0442\u0432\u0435\u0442 \u0414\u0410 \u043d\u0430 \u043b\u044e\u0431\u043e\u0439 \u0432\u043e\u043f\u0440\u043e\u0441 \u043e\u0437\u043d\u0430\u0447\u0430\u0435\u0442, \u0447\u0442\u043e \u043f\u0435\u0440\u0435\u0434 \u043f\u043e\u0433\u0440\u0443\u0436\u0435\u043d\u0438\u0435\u043c \u0432\u0430\u0441 \u0434\u043e\u043b\u0436\u0435\u043d \u043e\u0441\u043c\u043e\u0442\u0440\u0435\u0442\u044c \u0432\u0440\u0430\u0447. \u0412\u043e\u043f\u0440\u043e\u0441\u044b 1, 2, 4, 6, 7, 8 \u0438 9 \u043e\u0442\u0441\u044b\u043b\u0430\u044e\u0442 \u043a \u0441\u043e\u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0443\u044e\u0449\u0435\u043c\u0443 \u0431\u043b\u043e\u043a\u0443 (A\u2013G), \u0430 \u0432\u043e\u043f\u0440\u043e\u0441\u044b 3, 5 \u0438 10 \u2014 \u0442\u0435, \u0447\u0442\u043e \u041f\u0430\u043b\u0430\u0442\u0430 \u043f\u043e\u043c\u0435\u0447\u0430\u0435\u0442 \u0437\u0432\u0451\u0437\u0434\u043e\u0447\u043a\u043e\u0439.',
    questions: [      '\u0423 \u043c\u0435\u043d\u044f \u0431\u044b\u043b\u0438 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u0441 \u043b\u0451\u0433\u043a\u0438\u043c\u0438, \u0434\u044b\u0445\u0430\u043d\u0438\u0435\u043c, \u0441\u0435\u0440\u0434\u0446\u0435\u043c \u0438\u043b\u0438 \u043a\u0440\u043e\u0432\u044c\u044e, \u0432\u043b\u0438\u044f\u044e\u0449\u0438\u0435 \u043d\u0430 \u043c\u043e\u044e \u043e\u0431\u044b\u0447\u043d\u0443\u044e \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u0443\u044e \u0438\u043b\u0438 \u0443\u043c\u0441\u0442\u0432\u0435\u043d\u043d\u0443\u044e \u0440\u0430\u0431\u043e\u0442\u043e\u0441\u043f\u043e\u0441\u043e\u0431\u043d\u043e\u0441\u0442\u044c.',      '\u041c\u043d\u0435 \u0431\u043e\u043b\u044c\u0448\u0435 45 \u043b\u0435\u0442.',
      '\u041c\u043d\u0435 \u0442\u044f\u0436\u0435\u043b\u043e \u0434\u0430\u0451\u0442\u0441\u044f \u0443\u043c\u0435\u0440\u0435\u043d\u043d\u0430\u044f \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u0430\u044f \u043d\u0430\u0433\u0440\u0443\u0437\u043a\u0430 (\u043d\u0430\u043f\u0440\u0438\u043c\u0435\u0440, \u043f\u0440\u043e\u0439\u0442\u0438 1,6 \u043a\u043c \u0437\u0430 14 \u043c\u0438\u043d\u0443\u0442 \u0438\u043b\u0438 \u043f\u0440\u043e\u043f\u043b\u044b\u0442\u044c 200 \u043c \u0431\u0435\u0437 \u043e\u0442\u0434\u044b\u0445\u0430), \u0438\u043b\u0438 \u044f \u043d\u0435 \u043c\u043e\u0433 \u0437\u0430\u043d\u0438\u043c\u0430\u0442\u044c\u0441\u044f \u043e\u0431\u044b\u0447\u043d\u043e\u0439 \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u043e\u0439 \u0430\u043a\u0442\u0438\u0432\u043d\u043e\u0441\u0442\u044c\u044e \u0432 \u043f\u043e\u0441\u043b\u0435\u0434\u043d\u0438\u0435 12 \u043c\u0435\u0441\u044f\u0446\u0435\u0432 \u043f\u043e \u0441\u043e\u0441\u0442\u043e\u044f\u043d\u0438\u044e \u0437\u0434\u043e\u0440\u043e\u0432\u044c\u044f \u0438\u043b\u0438 \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u043e\u0439 \u0444\u043e\u0440\u043c\u044b.',      '\u0423 \u043c\u0435\u043d\u044f \u0431\u044b\u043b\u0438 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u0441 \u0433\u043b\u0430\u0437\u0430\u043c\u0438, \u0443\u0448\u0430\u043c\u0438, \u043d\u043e\u0441\u043e\u0432\u044b\u043c\u0438 \u0445\u043e\u0434\u0430\u043c\u0438 \u0438\u043b\u0438 \u043f\u0430\u0437\u0443\u0445\u0430\u043c\u0438.',      '\u041c\u0435\u043d\u044f \u043e\u043f\u0435\u0440\u0438\u0440\u043e\u0432\u0430\u043b\u0438 \u0437\u0430 \u043f\u043e\u0441\u043b\u0435\u0434\u043d\u0438\u0435 12 \u043c\u0435\u0441\u044f\u0446\u0435\u0432, \u0438\u043b\u0438 \u0443 \u043c\u0435\u043d\u044f \u0435\u0441\u0442\u044c \u043d\u0435\u0437\u0430\u0436\u0438\u0432\u0430\u044e\u0449\u0438\u0435 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u043f\u043e\u0441\u043b\u0435 \u043e\u043f\u0435\u0440\u0430\u0446\u0438\u0438.',      '\u042f \u0442\u0435\u0440\u044f\u043b \u0441\u043e\u0437\u043d\u0430\u043d\u0438\u0435, \u0443 \u043c\u0435\u043d\u044f \u0431\u044b\u043b\u0438 \u043c\u0438\u0433\u0440\u0435\u043d\u043e\u0437\u043d\u044b\u0435 \u043f\u0440\u0438\u0441\u0442\u0443\u043f\u044b, \u0441\u0443\u0434\u043e\u0440\u043e\u0433\u0438, \u0438\u043d\u0441\u0443\u043b\u044c\u0442, \u0441\u0435\u0440\u044c\u0451\u0437\u043d\u0430\u044f \u0442\u0440\u0430\u0432\u043c\u0430 \u0433\u043e\u043b\u043e\u0432\u044b \u0438\u043b\u0438 \u0445\u0440\u043e\u043d\u0438\u0447\u0435\u0441\u043a\u043e\u0435 \u043d\u0435\u0432\u0440\u043e\u043b\u043e\u0433\u0438\u0447\u0435\u0441\u043a\u043e\u0435 \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u0435.',      '\u042f \u043f\u0440\u043e\u0445\u043e\u0436\u0443 \u0438\u043b\u0438 \u043f\u0440\u043e\u0445\u043e\u0434\u0438\u043b \u0437\u0430 \u043f\u043e\u0441\u043b\u0435\u0434\u043d\u0438\u0435 \u043f\u044f\u0442\u044c \u043b\u0435\u0442 \u043b\u0435\u0447\u0435\u043d\u0438\u0435 \u043f\u0441\u0438\u0445\u0438\u0447\u0435\u0441\u043a\u0438\u0445 \u0440\u0430\u0441\u0441\u0442\u0440\u043e\u0439\u0441\u0442\u0432, \u043f\u0430\u043d\u0438\u0447\u0435\u0441\u043a\u0438\u0445 \u0430\u0442\u0430\u043a \u0438\u043b\u0438 \u0437\u0430\u0432\u0438\u0441\u0438\u043c\u043e\u0441\u0442\u0438, \u0438\u043b\u0438 \u0443 \u043c\u0435\u043d\u044f \u0435\u0441\u0442\u044c \u043e\u0441\u043e\u0431\u0435\u043d\u043d\u043e\u0441\u0442\u0438 \u043e\u0431\u0443\u0447\u0435\u043d\u0438\u044f \u0438\u043b\u0438 \u0440\u0430\u0437\u0432\u0438\u0442\u0438\u044f.',      '\u0423 \u043c\u0435\u043d\u044f \u0431\u044b\u043b\u0438 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u0441\u043e \u0441\u043f\u0438\u043d\u043e\u0439, \u0433\u0440\u044b\u0436\u0430, \u044f\u0437\u0432\u0430 \u0438\u043b\u0438 \u0434\u0438\u0430\u0431\u0435\u0442.',      '\u0423 \u043c\u0435\u043d\u044f \u0431\u044b\u043b\u0438 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u0441 \u0436\u0435\u043b\u0443\u0434\u043a\u043e\u043c \u0438\u043b\u0438 \u043a\u0438\u0448\u0435\u0447\u043d\u0438\u043a\u043e\u043c, \u0432\u043a\u043b\u044e\u0447\u0430\u044f \u043d\u0435\u0434\u0430\u0432\u043d\u0438\u0439 \u043f\u043e\u043d\u043e\u0441.',      '\u042f \u043f\u0440\u0438\u043d\u0438\u043c\u0430\u044e \u043b\u0435\u043a\u0430\u0440\u0441\u0442\u0432\u0430 \u043f\u043e \u0440\u0435\u0446\u0435\u043f\u0442\u0443 (\u043a\u0440\u043e\u043c\u0435 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u0437\u0430\u0447\u0430\u0442\u043e\u0447\u043d\u044b\u0445 \u0438 \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u043c\u0430\u043b\u044f\u0440\u0438\u0439\u043d\u044b\u0445 \u043f\u0440\u0435\u043f\u0430\u0440\u0430\u0442\u043e\u0432, \u043a\u0440\u043e\u043c\u0435 \u043c\u0435\u0444\u043b\u043e\u0445\u0438\u043d\u0430).',
    ],
  },
};

// The Chamber's page two: the boxes behind a YES on page one. It prints on its
// own sheet, so the guest's questionnaire stays one page and the doctor gets the
// questions he is being asked to answer.
function physicianPage(centre, lang) {
  const L = MD_LANGS[lang] || MD_LANGS.en;
  const P = MD_PAGE2[lang] || MD_PAGE2.en;
  const boxes = MD_BOXES[lang] || MD_BOXES.en;
  const tick = '<i class="rl-box"></i>';
  const row = (item) =>
    `<tr><td class="md-q">${esc(item)}</td><td class="c md-tick">${tick}</td><td class="c md-tick">${tick}</td></tr>`;
  const cut = Math.max(1, boxes.findIndex((b) => String(b.k).toUpperCase() === 'E'));
  const firstBoxes = boxes.slice(0, cut > 0 ? cut : Math.ceil(boxes.length / 2));
  const restBoxes = boxes.slice(firstBoxes.length);
  // How the boxes are cut into sheets is the paper's decision, not Chrome's: a
  // sheet that ran over used to spill a box onto a bare page with no head and no
  // foot, while the foot still said «of 2». German and Russian run longer than
  // English in the same boxes, so they take three sheets, and every sheet counts
  // itself against the number that language actually prints.
  // One sheet, every box, every language. He read the two- and three-sheet
  // version and said it looked wrong: a page carrying only E, F and G with half
  // the paper empty under it. The boxes sit in two columns at a smaller type, and
  // the whole A to G fits one A4 in English, German and Russian alike.
  // Two sheets, and the numbering counts them: A–D on the first, E–G on the
  // second. One sheet holding all seven overflowed by a line, and the overflow
  // carried the sheet's own footer onto a page of its own — a fourth sheet with
  // nothing on it but «Page 3 of 3».
  const PLAN = {
    en: [['A', 'B', 'C', 'D'], ['E', 'F', 'G']],
    de: [['A', 'B', 'C', 'D'], ['E', 'F', 'G']],
    ru: [['A', 'B', 'C', 'D'], ['E', 'F', 'G']],
  };
  const plan = (PLAN[lang] || PLAN.en)
    .map((keys) => keys.map((k) => boxes.find((b) => String(b.k).toUpperCase() === k)).filter(Boolean))
    .filter((g) => g.length);
  const groups = plan.length ? plan : [firstBoxes, restBoxes];
  const sheetCount = groups.length;
  const sheet = (list, pageNo) => `<div class="md-sheet md-page2 md-lang-${esc(lang)}${pageNo === sheetCount ? ' md-page2-last' : ''}${sheetCount === 1 ? ' md-one' : ''}" dir="ltr">
    ${familyHead(centre, P.title, P.sub, { printTime: clockNow() })}
    <table class="hdr md-hdr">
      <colgroup><col style="width:16%"><col style="width:34%"><col style="width:16%"><col style="width:34%"></colgroup>
      <tr>
        <td><span>${esc(P.name)}</span><b></b></td>
        <td><b></b></td>
        <td><span>${esc(P.born)}</span><b></b></td>
        <td><b></b></td>
      </tr>
    </table>
    <div class="md-bcols md-bcols-one">${list
      .map(
        (b) => `<div class="md-bsec">
      <table class="grid md-grid md-bgrid">
        <colgroup><col><col class="md-yesno"><col class="md-yesno"></colgroup>
        <thead><tr><th class="md-bhead">${esc(L.box)} ${esc(b.k)} — ${esc(b.head)}</th><th class="c md-yesno-h">${esc(P.yes)}</th><th class="c md-yesno-h">${esc(P.no)}</th></tr></thead>
        <tbody>${b.items.map(row).join('')}</tbody>
      </table>
    </div>`,
      )
      .join('')}</div>
    ${familyFoot(centre, formNo(centre, 'MD-01'), { rev: '02', pageNo: pageNo + 2, pages: sheetCount + 2, doc: P.footDoc || '', ru: lang === 'ru', de: lang === 'de' })}
  </div>`;
  return groups.map((g, i) => sheet(g, i + 1)).join('');
}

// Which follow-up box each of the ten questions opens, and which three the
// Chamber marks with an asterisk instead.
const MD_BOX = ['A', 'B', '*', 'C', '*', 'D', 'E', 'F', 'G', '*'];


// The Chamber's page two: the follow-up questions behind each answer on page
// one. Box A to box G, in the paper's own language.
const MD_BOXES = {
  en: [
    { k: "A", head: "I have / have had:", items: [
      "Chest surgery, heart surgery, heart valve surgery, an implantable medical device (for example a stent, a pacemaker or a neurostimulator), pneumothorax, and/or chronic lung disease.",
      "Asthma, wheezing, severe allergies, hay fever or congested airways within the last 12 months that limits my physical activity or exercise.",
      "A problem or illness involving my heart such as angina, chest pain on exertion, heart failure, immersion pulmonary oedema, heart attack or stroke, or I am taking medication for any heart condition.",
      "Recurrent bronchitis and currently coughing within the past 12 months, or I have been diagnosed with emphysema.",
      "Symptoms affecting my lungs, breathing, heart and/or blood in the last 30 days that impair my physical or mental performance.",
    ] },
    { k: "B", head: "I am over 45 years of age and:", items: [
      "I currently smoke or inhale nicotine by other means.",
      "I have a high cholesterol level.",
      "I have high blood pressure.",
      "A close blood relative died suddenly or of cardiac disease or stroke before the age of 50, or I have a family history of heart disease before the age of 50, including abnormal heart rhythms, coronary artery disease or cardiomyopathy.",
    ] },
    { k: "C", head: "I have / have had:", items: [
      "Sinus surgery within the last 6 months.",
      "Ear disease or ear surgery, hearing loss, or problems with balance.",
      "Recurrent sinusitis within the past 12 months.",
      "Eye surgery within the past 3 months.",
    ] },
    { k: "D", head: "I have / have had:", items: [
      "Head injury with loss of consciousness within the past 5 years.",
      "Persistent neurologic injury or disease.",
      "Recurring migraine headaches within the past 12 months, or I take medication to prevent them.",
      "Blackouts or fainting, full or partial loss of consciousness, within the last 5 years.",
      "Epilepsy, seizures or convulsions, or I take medication to prevent them.",
    ] },
    { k: "E", head: "I have / have had:", items: [
      "Behavioural health, mental or psychological problems requiring medical or psychiatric treatment.",
      "Major depression, suicidal thoughts, panic attacks, or uncontrolled bipolar disorder requiring medication or psychiatric treatment.",
      "A diagnosed mental health condition, or a learning or developmental disorder, that requires ongoing care or special accommodation.",
      "An addiction to drugs or alcohol requiring treatment within the last 5 years.",
    ] },
    { k: "F", head: "I have / have had:", items: [
      "Recurrent back problems in the last 6 months that limit my everyday activity.",
      "Back or spinal surgery within the last 12 months.",
      "Diabetes, controlled by diet or medication, or gestational diabetes within the last 12 months.",
      "An uncorrected hernia that limits my physical abilities.",
      "Active or untreated ulcers, problem wounds, or ulcer surgery within the last 6 months.",
    ] },
    { k: "G", head: "I have had:", items: [
      "Ostomy surgery and I do not have medical clearance to swim or take physical activity.",
      "Dehydration requiring medical treatment within the last 7 days.",
      "Active or untreated stomach or intestinal ulcers, or ulcer surgery within the last 6 months.",
      "Frequent heartburn, regurgitation, or gastro-oesophageal reflux disease (GERD).",
      "Active or uncontrolled ulcerative colitis or Crohn’s disease.",
      "Bariatric surgery within the last 12 months.",
    ] },
  ],
  de: [
    { k: "A", head: "Ich hatte / habe:", items: [
      "Operation an Brustkorb oder Herz, Herzklappenoperation, ein implantierbares medizinisches Gerät (zum Beispiel Stent, Herzschrittmacher oder Neurostimulator), Pneumothorax und/oder chronische Lungenerkrankung.",
      "Asthma, pfeifende Atmung, schwere Allergien, Heuschnupfen oder verstopfte Atemwege innerhalb der letzten 12 Monate, die meine körperliche Belastbarkeit einschränken.",
      "Ein Problem oder eine Erkrankung des Herzens wie Angina pectoris, Brustschmerz bei Belastung, Herzschwäche, Lungenödem beim Tauchen, Herzinfarkt oder Schlaganfall, oder ich nehme Medikamente für eine Herzerkrankung.",
      "Wiederkehrende Bronchitis und aktuell Husten innerhalb der letzten 12 Monate, oder bei mir wurde ein Emphysem festgestellt.",
      "Beschwerden an Lunge, Atmung, Herz und/oder Blut in den letzten 30 Tagen, die meine körperliche oder geistige Leistungsfähigkeit beeinträchtigen.",
    ] },
    { k: "B", head: "Ich bin über 45 Jahre alt und:", items: [
      "Ich rauche derzeit oder nehme Nikotin auf andere Weise auf.",
      "Ich habe einen hohen Cholesterinwert.",
      "Ich habe hohen Blutdruck.",
      "Ein naher Blutsverwandter ist plötzlich oder an einer Herzerkrankung oder einem Schlaganfall vor dem 50. Lebensjahr gestorben, oder es gibt in meiner Familie Herzerkrankungen vor dem 50. Lebensjahr, einschließlich Herzrhythmusstörungen, koronarer Herzkrankheit oder Kardiomyopathie.",
    ] },
    { k: "C", head: "Ich hatte / habe:", items: [
      "Nasennebenhöhlen-Operation innerhalb der letzten 6 Monate.",
      "Ohrenerkrankung oder Ohrenoperation, Hörverlust oder Gleichgewichtsstörungen.",
      "Wiederkehrende Nasennebenhöhlenentzündung innerhalb der letzten 12 Monate.",
      "Augenoperation innerhalb der letzten 3 Monate.",
    ] },
    { k: "D", head: "Ich hatte / habe:", items: [
      "Kopfverletzung mit Bewusstlosigkeit innerhalb der letzten 5 Jahre.",
      "Andauernde neurologische Verletzung oder Erkrankung.",
      "Wiederkehrende Migräne innerhalb der letzten 12 Monate, oder ich nehme Medikamente dagegen.",
      "Ohnmacht oder Bewusstlosigkeit, vollständig oder teilweise, innerhalb der letzten 5 Jahre.",
      "Epilepsie, Anfälle oder Krämpfe, oder ich nehme Medikamente dagegen.",
    ] },
    { k: "E", head: "Ich hatte / habe:", items: [
      "Psychische oder seelische Probleme, die ärztliche oder psychiatrische Behandlung erfordern.",
      "Schwere Depression, Suizidgedanken, Panikattacken oder eine unbehandelte bipolare Störung, die Medikamente oder psychiatrische Behandlung erfordert.",
      "Eine diagnostizierte psychische Erkrankung oder eine Lern- oder Entwicklungsstörung, die laufende Betreuung oder besondere Rücksicht erfordert.",
      "Eine Sucht nach Drogen oder Alkohol, die innerhalb der letzten 5 Jahre behandelt werden musste.",
    ] },
    { k: "F", head: "Ich hatte / habe:", items: [
      "Wiederkehrende Rückenprobleme in den letzten 6 Monaten, die meinen Alltag einschränken.",
      "Rücken- oder Wirbelsäulenoperation innerhalb der letzten 12 Monate.",
      "Diabetes, mit Diät oder Medikamenten eingestellt, oder Schwangerschaftsdiabetes innerhalb der letzten 12 Monate.",
      "Einen nicht korrigierten Leistenbruch, der meine körperliche Belastbarkeit einschränkt.",
      "Aktive oder unbehandelte Geschwüre, schlecht heilende Wunden oder eine Magenoperation innerhalb der letzten 6 Monate.",
    ] },
    { k: "G", head: "Ich hatte:", items: [
      "Eine künstliche Darmöffnung (Stoma) und keine ärztliche Freigabe zum Schwimmen oder für körperliche Belastung.",
      "Flüssigkeitsmangel, der innerhalb der letzten 7 Tage ärztlich behandelt werden musste.",
      "Aktive oder unbehandelte Magen- oder Darmgeschwüre oder eine Magenoperation innerhalb der letzten 6 Monate.",
      "Häufiges Sodbrennen, Aufstoßen oder Refluxkrankheit (GERD).",
      "Aktive oder unbehandelte Colitis ulcerosa oder Morbus Crohn.",
      "Eine Adipositas-Operation innerhalb der letzten 12 Monate.",
    ] },
  ],
  ru: [
    { k: "A", head: "У меня было / есть:", items: [
      "Операция на грудной клетке или сердце, операция на клапане сердца, имплантируемое устройство (например стент, кардиостимулятор или нейростимулятор), пневмоторакс и/или хроническое заболевание легких.",
      "Астма, свистящее дыхание, тяжёлые аллергии, сенная лихорадка или заложенные дыхательные пути в течение последних 12 месяцев, что ограничивает мою физическую нагрузку.",
      "Проблема или заболевание сердца: стенокардия, боль в груди при нагрузке, сердечная недостаточность, отёк лёгких при погружении, инфаркт или инсульт, или я принимаю лекарства от заболевания сердца.",
      "Хронический бронхит и кашель в течение последних 12 месяцев, или мне поставили диагноз эмфизема.",
      "Симптомы, затрагивающие лёгкие, дыхание, сердце и/или кровь в последние 30 дней, которые мешают мне физически или умственно.",
    ] },
    { k: "B", head: "Мне больше 45 лет и:", items: [
      "Я курю или употребляю никотин другим способом.",
      "У меня высокий уровень холестерина.",
      "У меня высокое давление.",
      "Близкий кровный родственник умер внезапно или от болезни сердца либо инсульта до 50 лет, или в моей семье были болезни сердца до 50 лет, включая нарушения ритма, ишемическую болезнь сердца или кардиомиопатию.",
    ] },
    { k: "C", head: "У меня было / есть:", items: [
      "Операция на носовых пазухах в течение последних 6 месяцев.",
      "Заболевание ушей или операция на ушах, потеря слуха или проблемы с равновесием.",
      "Хронический синусит в течение последних 12 месяцев.",
      "Операция на глазах в течение последних 3 месяцев.",
    ] },
    { k: "D", head: "У меня было / есть:", items: [
      "Травма головы с потерей сознания в течение последних 5 лет.",
      "Стойкое неврологическое повреждение или заболевание.",
      "Повторяющаяся мигрень в течение последних 12 месяцев, или я принимаю лекарства от неё.",
      "Обмороки или потеря сознания, полная или частичная, в течение последних 5 лет.",
      "Эпилепсия, приступы или судороги, или я принимаю лекарства от них.",
    ] },
    { k: "E", head: "У меня было / есть:", items: [
      "Психические или психологические проблемы, требующие врачебного или психиатрического лечения.",
      "Тяжёлая депрессия, мысли о суициде, панические атаки или неконтролируемое биполярное расстройство, требующие лекарств или психиатрического лечения.",
      "Диагностированное психическое заболевание или нарушение обучения или развития, требующее постоянного наблюдения или особых условий.",
      "Зависимость от наркотиков или алкоголя, требовавшая лечения в течение последних 5 лет.",
    ] },
    { k: "F", head: "У меня было / есть:", items: [
      "Повторяющиеся проблемы со спиной в последние 6 месяцев, ограничивающие мою повседневную активность.",
      "Операция на спине в течение последних 12 месяцев.",
      "Диабет, компенсированный диетой или лекарствами, или гестационный диабет в течение последних 12 месяцев.",
      "Некорректированная грыжа, ограничивающая мою физическую активность.",
      "Активная или нелеченая язва, плохо заживающие раны, или операция по поводу язвы в течение последних 6 месяцев.",
    ] },
    { k: "G", head: "У меня было:", items: [
      "Операция с наложением стомы и нет медицинского допуска к плаванию или физической нагрузке.",
      "Обезвоживание, требовавшее медицинской помощи в течение последних 7 дней.",
      "Активная или нелеченая язва желудка или кишечника или операция по поводу язвы в течение последних 6 месяцев.",
      "Частая изжога, отрыжка или гастроэзофагеальный рефлюкс (GERD).",
      "Активный или неконтролируемый язвенный колит или болезнь Крона.",
      "Операция по снижению веса (бариатрическая) в течение последних 12 месяцев.",
    ] },
  ],
};


// What the physician's page says about itself, in the paper's language.
const MD_PAGE2 = {
  "en": {
    "title": "DIVER MEDICAL — PHYSICIAN'S PAGE", "footDoc": "Physician's Page",
    "sub": "The follow-up questions behind the answers on page 1",
    "name": "PARTICIPANT NAME",
    "born": "BIRTHDATE",
    "date": "DATE",
    "yes": "YES",
    "no": "NO"
  },
  "de": {
    "title": "TAUCHER — SEITE DES ARZTES",
    "sub": "Die Nachfragen zu den Antworten auf Seite 1",
    "name": "NAME DES TEILNEHMERS",
    "born": "GEBURTSDATUM",
    "date": "DATUM",
    "yes": "JA",
    "no": "NEIN"
  },
  "ru": {
    "title": "ДАЙВЕР — СТРАНИЦА ВРАЧА",
    "sub": "Уточняющие вопросы к ответам на первой странице",
    "name": "ИМЯ УЧАСТНИКА",
    "born": "ДАТА РОЖДЕНИЯ",
    "date": "ДАТА",
    "yes": "ДА",
    "no": "НЕТ"
  }
};

function medicalFormHtml({ centre = {}, lang = 'en' }) {
  const L = MD_LANGS[lang] || MD_LANGS.en;
  return `<div class="md-sheet md-lang-${esc(lang)}" dir="ltr">
    ${familyHead(centre, L.title, L.sub, { printTime: clockNow() })}
    <table class="hdr md-hdr">
      <colgroup><col style="width:24%"><col style="width:26%"><col style="width:25%"><col style="width:25%"></colgroup>
      <tr>
        <td><span>${esc(L.date)}</span><b></b></td>
        <td><span>${esc(L.boat)}</span><b></b></td>
        <td><span>${esc(L.trip)}</span><b></b></td>
        <td><span>${esc(L.guide)}</span><b></b></td>
      </tr>
    </table>
    <p class="md-statement md-intro">${esc(L.intro)}</p>
    <p class="md-statement md-preg"><b>${esc(L.pregNote)}</b></p>
    <table class="grid md-grid">
      <thead><tr>
        <th class="c" style="width:5%">${esc(L.hash)}</th>
        <th style="width:70%">${esc(L.question)}</th>
        <th class="c" style="width:9%">${esc(L.box)}</th>
        <th class="c" style="width:8%">${esc(L.yes)}</th>
        <th class="c" style="width:8%">${esc(L.no)}</th>
      </tr></thead>
      <tbody>${L.questions.map((q, i) => `<tr>
        <td class="c md-n">${i + 1}</td>
        <td class="md-q">${esc(q)}</td>
        <td class="c md-boxmark">${esc(MD_BOX[i] || '')}</td>
        <td class="c md-tick">${tick}</td>
        <td class="c md-tick">${tick}</td>
      </tr>`).join('')}</tbody>
    </table>
    <p class="md-statement md-ref">${esc(L.referral)}</p>
    <p class="md-statement"><b>${esc(L.statementLead)}</b> ${esc(L.statement)}</p>
    <table class="md-sign">
      <colgroup><col style="width:13%"><col style="width:36%"><col style="width:11%"><col style="width:40%"></colgroup>
      <tr>
        <td class="md-lab">${esc(L.signature)}</td><td class="md-line"></td>
        <td class="md-lab">${esc(L.date)}</td><td class="md-line"></td>
      </tr>
      <tr>
        <td class="md-lab">${esc(L.name)}</td><td class="md-line"></td>
        <td class="md-lab">${esc(L.born)}</td><td class="md-line"></td>
      </tr>
      <tr>
        <td class="md-lab">${esc(L.guardian)}</td><td class="md-line"></td>
        <td class="md-lab">${esc(L.date)}</td><td class="md-line"></td>
      </tr>
    </table>
    ${familyFoot(centre, formNo(centre, 'MD-01'), { rev: '02', pageNo: 1, pages: 4, doc: L.footDoc || '', ru: lang === 'ru', de: lang === 'de' })}
  </div>
  <div class="md-sheet md-lang-${esc(lang)} md-doc-half" dir="ltr">
    ${familyHead(centre, L.title, L.sub, { printTime: clockNow() })}
    <div class="md-phys">${esc(L.physician)}</div>
    <table class="md-sign md-sign-doc">
      <colgroup><col style="width:13%"><col style="width:36%"><col style="width:11%"><col style="width:40%"></colgroup>
      <tr>
        <td class="md-lab">${esc(L.doctor)}</td><td class="md-line"></td>
        <td class="md-lab">${esc(L.date)}</td><td class="md-line"></td>
      </tr>
    </table>
    <div class="md-boxes">
      <div class="md-box"><span>${esc(L.approved)} ${tick}</span><span>${esc(L.notApproved)} ${tick}</span></div>
      <div class="md-box md-stamp">${esc(L.stamp)}</div>
    </div>
    <div class="md-remarks"><div class="md-remarks-h">${esc(L.remarks || 'REMARKS')}</div>${'<i></i>'.repeat(7)}</div>
    <div class="form-note">${esc(L.note)}</div>
    ${familyFoot(centre, formNo(centre, 'MD-01'), { rev: '02', pageNo: 2, pages: 4, doc: L.footDoc || '', ru: lang === 'ru', de: lang === 'de' })}
  </div>
  ${physicianPage(centre, lang)}`;
}

export function printMedicalForm({ centre = {}, copies = 1, lang = 'en' } = {}) {
  printBlankPaper('MD-01', { centre, copies, lang });
}

// --- the blank papers: RL-01, DR-01, NX-01 ---------------------
//
// Three more of the centre's own forms, printed blank from the same place as
// the medical declaration and on the same frame: the release a diver signs
// before his first dive, the check-in sheet the desk fills for each guest, and
// the nitrox log the station signs for every cylinder. None of them is filled
// from the app: they are paper the desk hands out, and the app's job is to put
// the right sheet in the printer with the centre's mark on it.
//
// They share one entry point — printBlankPaper(code, { copies }) — so the list
// of papers in the app is a list of codes, and the next form is one more case
// here and one more row there.

// The release, in the three languages the centre prints. Same rule as the
// medical declaration: the sheet is entirely in the language the desk chose
// before it printed, because a guest signs what he can read, and a release he
// cannot read is not a release. English is what the form was approved in; the
// German and Russian are translations of it, word for word.
// The Chamber's own release, not ours. RL-01 follows the wording of the
// CDWS «Liability Release & Assumption of Risk Agreement» — the form the
// Chamber publishes for diving, safari and snorkelling — section for section:
// the statement, the warning, and the exclusion of liability with its five
// affirmations. The English is the Chamber's own; the German and Russian are
// translations of that English, because the Chamber publishes no German and its
// own Russian is the English text again with the spaces lost in the export.
const RL_LANGS = {
  en: {
    title: 'LIABILITY RELEASE & ASSUMPTION OF RISK AGREEMENT',
    sub: 'Diving, safari and snorkelling \u00b7 CDWS form',
    date: 'DATE', boat: 'BOAT', sites: 'DESTINATION / DIVE SITES', guide: 'MAIN GUIDE',
    medicalBox: 'MEDICAL BOX', o2: 'O2 TANK PRESSURE', timeIn: 'TIME IN', timeOut: 'TIME OUT',
    diver: 'DIVER', nat: 'NAT.', hotel: 'HOTEL', room: 'ROOM NO.', idNo: 'PASSPORT / ID NO.',
    statementHead: 'STATEMENT',
    statement:
      'This is a statement in which you are informed of the risks of snorkelling and skin diving. The statement also sets out the circumstances in which you participate in the snorkelling / skin diving programme at your own risk. Your signature on this statement is required as proof that you have received and read this statement. It is important that you read the contents of this statement before signing it. If you do not understand anything contained in this statement then please discuss it with your dive professional. If you are a minor, this form must also be signed by a parent or guardian.',
    warningHead: 'WARNING',
    warning:
      'Snorkelling and skin diving have inherent risks which may result in serious injury or death. Snorkelling and skin diving are physically strenuous activities and you will be exerting yourself during this programme. You must advise truthfully and fully inform the dive professionals and the facility through which this programme is offered of your medical history.',
    exclusionHead: 'EXCLUSION OF LIABILITY',
    exclusionLead:
      'Past or present medical conditions may be contraindicative to my participation in the programme.',
    affirmations: [
      'I affirm that I am not currently suffering from a cold or congestion or have an ear infection.',
      'I affirm that I do not have a history of seizures, dizziness or fainting.',
      'I affirm that I do not have a history of heart condition (e.g. cardiovascular disease, angina, heart attack).',
      'I further affirm that I do not have a history of respiratory problems such as asthma, emphysema or tuberculosis.',
      'I affirm that I am not currently taking medication that carries a warning about any impairment of my physical or mental abilities.',
    ],
    yes: 'YES', no: 'NO',
    signature: 'DIVER SIGNATURE', parent: 'PARENT / GUARDIAN SIGNATURE', guideSign: 'GUIDE',
    name: 'NAME', time: 'TIME',
    note: 'The wording follows the CDWS Liability Release & Assumption of Risk Agreement for diving, safari and snorkelling. One per guest, signed before the first dive.',
  },
  de: {
    title: 'HAFTUNGSVERZICHT UND RISIKO\u00dcBERNAHME',
    sub: 'Tauchen, Safari und Schnorcheln \u00b7 CDWS-Formular',
    date: 'DATUM', boat: 'BOOT', sites: 'ZIEL / TAUCHPL\u00c4TZE', guide: 'HAUPTGUIDE',
    medicalBox: 'MEDIZINISCHER KASTEN', o2: 'O2-FLASCHENDRUCK', timeIn: 'EINSTIEG', timeOut: 'AUSSTIEG',
    diver: 'TAUCHER', nat: 'STAAT', hotel: 'HOTEL', room: 'ZIMMER-NR.', idNo: 'REISEPASS / AUSWEIS-NR.',
    statementHead: 'ERKL\u00c4RUNG',
    statement:
      'Dies ist eine Erkl\u00e4rung, in der Sie \u00fcber die Risiken des Schnorchelns und des Freitauchens unterrichtet werden. Die Erkl\u00e4rung legt au\u00dferdem die Umst\u00e4nde dar, unter denen Sie am Schnorchel- bzw. Freitauchprogramm auf eigene Gefahr teilnehmen. Ihre Unterschrift auf dieser Erkl\u00e4rung ist der Nachweis, dass Sie diese Erkl\u00e4rung erhalten und gelesen haben. Lesen Sie den Inhalt dieser Erkl\u00e4rung bitte vor der Unterschrift. Wenn Sie etwas in dieser Erkl\u00e4rung nicht verstehen, besprechen Sie es bitte mit Ihrem Tauchlehrer. Minderj\u00e4hrige m\u00fcssen dieses Formular zus\u00e4tzlich von einem Elternteil oder Erziehungsberechtigten unterschreiben lassen.',
    warningHead: 'WARNUNG',
    warning:
      'Schnorcheln und Freitauchen bergen Risiken, die zu schweren Verletzungen oder zum Tod f\u00fchren k\u00f6nnen. Schnorcheln und Freitauchen sind k\u00f6rperlich anstrengende T\u00e4tigkeiten, und Sie werden sich in diesem Programm anstrengen. Sie m\u00fcssen die Tauchlehrer und die Einrichtung, \u00fcber die dieses Programm angeboten wird, wahrheitsgem\u00e4\u00df und vollst\u00e4ndig \u00fcber Ihre Krankengeschichte informieren.',
    exclusionHead: 'HAFTUNGSAUSSCHLUSS',
    exclusionLead:
      'Fr\u00fchere oder bestehende Erkrankungen k\u00f6nnen gegen meine Teilnahme am Programm sprechen.',
    affirmations: [
      'Ich versichere, dass ich derzeit weder an einer Erk\u00e4ltung noch an verstopfter Nase leide und keine Ohrenentz\u00fcndung habe.',
      'Ich versichere, dass ich keine Vorgeschichte von Kr\u00e4mpfen, Schwindel oder Ohnmacht habe.',
      'Ich versichere, dass ich keine Vorgeschichte einer Herzerkrankung habe (z. B. Herz-Kreislauf-Erkrankung, Angina pectoris, Herzinfarkt).',
      'Ich versichere weiter, dass ich keine Vorgeschichte von Atemwegserkrankungen wie Asthma, Emphysem oder Tuberkulose habe.',
      'Ich versichere, dass ich derzeit keine Medikamente einnehme, die einen Warnhinweis auf eine Beeintr\u00e4chtigung meiner k\u00f6rperlichen oder geistigen F\u00e4higkeiten tragen.',
    ],
    yes: 'JA', no: 'NEIN',
    signature: 'UNTERSCHRIFT TAUCHER', parent: 'ERZIEHUNGSBERECHTIGTE(R)', guideSign: 'GUIDE',
    name: 'NAME', time: 'ZEIT',
    note: 'Der Wortlaut folgt dem CDWS Liability Release & Assumption of Risk Agreement f\u00fcr Tauchen, Safari und Schnorcheln. Eines pro Gast, unterschrieben vor dem ersten Tauchgang.',
  },
  ru: {
    title: '\u041e\u0422\u041a\u0410\u0417 \u041e\u0422 \u041e\u0422\u0412\u0415\u0422\u0421\u0422\u0412\u0415\u041d\u041d\u041e\u0421\u0422\u0418 \u0418 \u041f\u0420\u0418\u041d\u042f\u0422\u0418\u0415 \u0420\u0418\u0421\u041a\u0410',
    sub: '\u0414\u0430\u0439\u0432\u0438\u043d\u0433, \u0441\u0430\u0444\u0430\u0440\u0438 \u0438 \u0441\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433 \u00b7 \u0444\u043e\u0440\u043c\u0430 CDWS',
    date: '\u0414\u0410\u0422\u0410', boat: '\u041a\u0410\u0422\u0415\u0420', sites: '\u041c\u0415\u0421\u0422\u041e / \u0421\u0410\u0419\u0422\u042b', guide: '\u0413\u041b\u0410\u0412\u041d\u042b\u0419 \u0413\u0418\u0414',
    medicalBox: '\u041c\u0415\u0414\u0418\u0426\u0418\u041d\u0421\u041a\u0410\u042f \u0410\u041f\u0422\u0415\u0427\u041a\u0410', o2: '\u0414\u0410\u0412\u041b\u0415\u041d\u0418\u0415 \u0412 \u0411\u0410\u041b\u041b\u041e\u041d\u0415 O2', timeIn: '\u0412\u0425\u041e\u0414 \u0412 \u0412\u041e\u0414\u0423', timeOut: '\u0412\u042b\u0425\u041e\u0414 \u0418\u0417 \u0412\u041e\u0414\u042b',
    diver: '\u0414\u0410\u0419\u0412\u0415\u0420', nat: '\u0413\u0420\u0410\u0416\u0414\u0410\u041d\u0421\u0422\u0412\u041e', hotel: '\u041e\u0422\u0415\u041b\u042c', room: '\u041d\u041e\u041c\u0415\u0420', idNo: '\u041f\u0410\u0421\u041f\u041e\u0420\u0422 / \u0423\u0414\u041e\u0421\u0422\u041e\u0412\u0415\u0420\u0415\u041d\u0418\u0415',
    statementHead: '\u0417\u0410\u042f\u0412\u041b\u0415\u041d\u0418\u0415',
    statement:
      '\u042d\u0442\u043e \u0437\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u0435, \u0432 \u043a\u043e\u0442\u043e\u0440\u043e\u043c \u0432\u0430\u0441 \u0438\u043d\u0444\u043e\u0440\u043c\u0438\u0440\u0443\u044e\u0442 \u043e \u0440\u0438\u0441\u043a\u0430\u0445 \u0441\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433\u0430 \u0438 \u043f\u043e\u0434\u0432\u043e\u0434\u043d\u043e\u0433\u043e \u043f\u043b\u0430\u0432\u0430\u043d\u0438\u044f \u0441 \u043c\u0430\u0441\u043a\u043e\u0439. \u0412 \u0437\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u0438 \u0442\u0430\u043a\u0436\u0435 \u0438\u0437\u043b\u043e\u0436\u0435\u043d\u044b \u043e\u0431\u0441\u0442\u043e\u044f\u0442\u0435\u043b\u044c\u0441\u0442\u0432\u0430, \u043f\u0440\u0438 \u043a\u043e\u0442\u043e\u0440\u044b\u0445 \u0432\u044b \u0443\u0447\u0430\u0441\u0442\u0432\u0443\u0435\u0442\u0435 \u0432 \u043f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0435 \u0441\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433\u0430 / \u043f\u043e\u0434\u0432\u043e\u0434\u043d\u043e\u0433\u043e \u043f\u043b\u0430\u0432\u0430\u043d\u0438\u044f \u043d\u0430 \u0441\u0432\u043e\u0439 \u0441\u0442\u0440\u0430\u0445 \u0438 \u0440\u0438\u0441\u043a. \u0412\u0430\u0448\u0430 \u043f\u043e\u0434\u043f\u0438\u0441\u044c \u043f\u043e\u0434 \u044d\u0442\u0438\u043c \u0437\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u0435\u043c \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044f \u043a\u0430\u043a \u0434\u043e\u043a\u0430\u0437\u0430\u0442\u0435\u043b\u044c\u0441\u0442\u0432\u043e \u0442\u043e\u0433\u043e, \u0447\u0442\u043e \u0432\u044b \u043f\u043e\u043b\u0443\u0447\u0438\u043b\u0438 \u0438 \u043f\u0440\u043e\u0447\u0438\u0442\u0430\u043b\u0438 \u044d\u0442\u043e \u0437\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u0435. \u0412\u0430\u0436\u043d\u043e \u043f\u0440\u043e\u0447\u0438\u0442\u0430\u0442\u044c \u0441\u043e\u0434\u0435\u0440\u0436\u0430\u043d\u0438\u0435 \u0437\u0430\u044f\u0432\u043b\u0435\u043d\u0438\u044f \u0434\u043e \u043f\u043e\u0434\u043f\u0438\u0441\u0438. \u0415\u0441\u043b\u0438 \u0432\u0430\u043c \u0447\u0442\u043e-\u0442\u043e \u043d\u0435\u043f\u043e\u043d\u044f\u0442\u043d\u043e, \u043e\u0431\u0441\u0443\u0434\u0438\u0442\u0435 \u044d\u0442\u043e \u0441 \u0432\u0430\u0448\u0438\u043c \u0438\u043d\u0441\u0442\u0440\u0443\u043a\u0442\u043e\u0440\u043e\u043c. \u0415\u0441\u043b\u0438 \u0432\u044b \u043d\u0435\u0441\u043e\u0432\u0435\u0440\u0448\u0435\u043d\u043d\u043e\u043b\u0435\u0442\u043d\u0438\u0439, \u0444\u043e\u0440\u043c\u0443 \u0434\u043e\u043b\u0436\u0435\u043d \u0442\u0430\u043a\u0436\u0435 \u043f\u043e\u0434\u043f\u0438\u0441\u0430\u0442\u044c \u0440\u043e\u0434\u0438\u0442\u0435\u043b\u044c \u0438\u043b\u0438 \u043e\u043f\u0435\u043a\u0443\u043d.',
    warningHead: '\u041f\u0420\u0415\u0414\u0423\u041f\u0420\u0415\u0416\u0414\u0415\u041d\u0418\u0415',
    warning:
      '\u0421\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433 \u0438 \u043f\u043e\u0434\u0432\u043e\u0434\u043d\u043e\u0435 \u043f\u043b\u0430\u0432\u0430\u043d\u0438\u0435 \u0441 \u043c\u0430\u0441\u043a\u043e\u0439 \u0441\u0432\u044f\u0437\u0430\u043d\u044b \u0441 \u0440\u0438\u0441\u043a\u0430\u043c\u0438, \u043a\u043e\u0442\u043e\u0440\u044b\u0435 \u043c\u043e\u0433\u0443\u0442 \u043f\u0440\u0438\u0432\u0435\u0441\u0442\u0438 \u043a \u0441\u0435\u0440\u044c\u0451\u0437\u043d\u043e\u0439 \u0442\u0440\u0430\u0432\u043c\u0435 \u0438\u043b\u0438 \u0441\u043c\u0435\u0440\u0442\u0438. \u0421\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433 \u0438 \u043f\u043e\u0434\u0432\u043e\u0434\u043d\u043e\u0435 \u043f\u043b\u0430\u0432\u0430\u043d\u0438\u0435 \u2014 \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u0438 \u0442\u044f\u0436\u0451\u043b\u044b\u0435 \u0437\u0430\u043d\u044f\u0442\u0438\u044f, \u0438 \u0432 \u044d\u0442\u043e\u0439 \u043f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0435 \u0432\u044b \u0431\u0443\u0434\u0435\u0442\u0435 \u043d\u0430\u0433\u0440\u0443\u0436\u0430\u0442\u044c \u0441\u0435\u0431\u044f. \u0412\u044b \u043e\u0431\u044f\u0437\u0430\u043d\u044b \u043f\u0440\u0430\u0432\u0434\u0438\u0432\u043e \u0438 \u043f\u043e\u043b\u043d\u043e\u0441\u0442\u044c\u044e \u0441\u043e\u043e\u0431\u0449\u0438\u0442\u044c \u0438\u043d\u0441\u0442\u0440\u0443\u043a\u0442\u043e\u0440\u0430\u043c \u0438 \u0446\u0435\u043d\u0442\u0440\u0443, \u0447\u0435\u0440\u0435\u0437 \u043a\u043e\u0442\u043e\u0440\u044b\u0439 \u043f\u0440\u0435\u0434\u043b\u0430\u0433\u0430\u0435\u0442\u0441\u044f \u044d\u0442\u0430 \u043f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0430, \u0441\u0432\u0435\u0434\u0435\u043d\u0438\u044f \u043e \u0441\u0432\u043e\u0435\u043c \u0437\u0434\u043e\u0440\u043e\u0432\u044c\u0435.',
    exclusionHead: '\u0418\u0421\u041a\u041b\u042e\u0427\u0415\u041d\u0418\u0415 \u041e\u0422\u0412\u0415\u0422\u0421\u0422\u0412\u0415\u041d\u041d\u041e\u0421\u0422\u0418',
    exclusionLead:
      '\u041f\u0440\u043e\u0448\u043b\u044b\u0435 \u0438\u043b\u0438 \u043d\u0430\u0441\u0442\u043e\u044f\u0449\u0438\u0435 \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u044f \u043c\u043e\u0433\u0443\u0442 \u0431\u044b\u0442\u044c \u043f\u0440\u043e\u0442\u0438\u0432\u043e\u043f\u043e\u043a\u0430\u0437\u0430\u043d\u0438\u0435\u043c \u0434\u043b\u044f \u043c\u043e\u0435\u0433\u043e \u0443\u0447\u0430\u0441\u0442\u0438\u044f \u0432 \u043f\u0440\u043e\u0433\u0440\u0430\u043c\u043c\u0435.',
    affirmations: [
      '\u042f \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e, \u0447\u0442\u043e \u0432 \u043d\u0430\u0441\u0442\u043e\u044f\u0449\u0435\u0435 \u0432\u0440\u0435\u043c\u044f \u043d\u0435 \u0441\u0442\u0440\u0430\u0434\u0430\u044e \u043f\u0440\u043e\u0441\u0442\u0443\u0434\u043e\u0439, \u0437\u0430\u043b\u043e\u0436\u0435\u043d\u043d\u043e\u0441\u0442\u044c\u044e \u043d\u043e\u0441\u0430 \u0438\u043b\u0438 \u0438\u043d\u0444\u0435\u043a\u0446\u0438\u0435\u0439 \u0443\u0445\u0430.',
      '\u042f \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e, \u0447\u0442\u043e \u0443 \u043c\u0435\u043d\u044f \u043d\u0435 \u0431\u044b\u043b\u043e \u0441\u0443\u0434\u043e\u0440\u043e\u0433, \u0433\u043e\u043b\u043e\u0432\u043e\u043a\u0440\u0443\u0436\u0435\u043d\u0438\u0439 \u0438\u043b\u0438 \u043e\u0431\u043c\u043e\u0440\u043e\u043a\u043e\u0432.',
      '\u042f \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e, \u0447\u0442\u043e \u0443 \u043c\u0435\u043d\u044f \u043d\u0435 \u0431\u044b\u043b\u043e \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u0439 \u0441\u0435\u0440\u0434\u0446\u0430 (\u043d\u0430\u043f\u0440\u0438\u043c\u0435\u0440, \u0441\u0435\u0440\u0434\u0435\u0447\u043d\u043e-\u0441\u043e\u0441\u0443\u0434\u0438\u0441\u0442\u044b\u0445 \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u0439, \u0441\u0442\u0435\u043d\u043e\u043a\u0430\u0440\u0434\u0438\u0438, \u0441\u0435\u0440\u0434\u0435\u0447\u043d\u043e\u0433\u043e \u043f\u0440\u0438\u0441\u0442\u0443\u043f\u0430).',
      '\u042f \u0442\u0430\u043a\u0436\u0435 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e, \u0447\u0442\u043e \u0443 \u043c\u0435\u043d\u044f \u043d\u0435 \u0431\u044b\u043b\u043e \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u0439 \u0434\u044b\u0445\u0430\u0442\u0435\u043b\u044c\u043d\u044b\u0445 \u043f\u0443\u0442\u0435\u0439, \u0442\u0430\u043a\u0438\u0445 \u043a\u0430\u043a \u0430\u0441\u0442\u043c\u0430, \u044d\u043c\u0444\u0438\u0437\u0435\u043c\u0430 \u0438\u043b\u0438 \u0442\u0443\u0431\u0435\u0440\u043a\u0443\u043b\u0451\u0437.',
      '\u042f \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e, \u0447\u0442\u043e \u0432 \u043d\u0430\u0441\u0442\u043e\u044f\u0449\u0435\u0435 \u0432\u0440\u0435\u043c\u044f \u043d\u0435 \u043f\u0440\u0438\u043d\u0438\u043c\u0430\u044e \u043b\u0435\u043a\u0430\u0440\u0441\u0442\u0432, \u043d\u0430 \u043a\u043e\u0442\u043e\u0440\u044b\u0445 \u0435\u0441\u0442\u044c \u043f\u0440\u0435\u0434\u0443\u043f\u0440\u0435\u0436\u0434\u0435\u043d\u0438\u0435 \u043e \u0432\u043b\u0438\u044f\u043d\u0438\u0438 \u043d\u0430 \u043c\u043e\u0438 \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u0438\u0435 \u0438\u043b\u0438 \u0443\u043c\u0441\u0442\u0432\u0435\u043d\u043d\u044b\u0435 \u0441\u043f\u043e\u0441\u043e\u0431\u043d\u043e\u0441\u0442\u0438.',
    ],
    yes: '\u0414\u0410', no: '\u041d\u0415\u0422',
    signature: '\u041f\u041e\u0414\u041f\u0418\u0421\u042c \u0414\u0410\u0419\u0412\u0415\u0420\u0410', parent: '\u041f\u041e\u0414\u041f\u0418\u0421\u042c \u0417\u0410\u041a\u041e\u041d\u041d\u041e\u0413\u041e \u041f\u0420\u0415\u0414\u0421\u0422\u0410\u0412\u0418\u0422\u0415\u041b\u042f', guideSign: '\u0413\u0418\u0414',
    name: '\u0418\u041c\u042f', time: '\u0412\u0420\u0415\u041c\u042f',
    note: '\u0422\u0435\u043a\u0441\u0442 \u0441\u043e\u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0443\u0435\u0442 CDWS Liability Release & Assumption of Risk Agreement \u0434\u043b\u044f \u0434\u0430\u0439\u0432\u0438\u043d\u0433\u0430, \u0441\u0430\u0444\u0430\u0440\u0438 \u0438 \u0441\u043d\u043e\u0440\u043a\u0435\u043b\u0438\u043d\u0433\u0430. \u041e\u0434\u0438\u043d \u043d\u0430 \u0433\u043e\u0441\u0442\u044f, \u043f\u043e\u0434\u043f\u0438\u0441\u044b\u0432\u0430\u0435\u0442\u0441\u044f \u0434\u043e \u043f\u0435\u0440\u0432\u043e\u0433\u043e \u043f\u043e\u0433\u0440\u0443\u0436\u0435\u043d\u0438\u044f.',
  },
};

// Two pieces the Chamber's form carries in Arabic only: a medical question with
// a yes/no answer, and the acknowledgement the guest signs under. The English and
// Russian sides of their sheet have neither, so a guest reading one of those signs
// a shorter document than a guest reading the Arabic. Both are here, in all three
// languages, so the paper says the same thing whichever one the guest is handed.
const RL_EXTRA = {
  en: {
    medQ:
      'Have you previously had problems with your lungs, breathing, heart or blood, or been diagnosed with COVID-19?',
    ackHead: 'ACKNOWLEDGEMENT',
    ack:
      'By signing this release we acknowledge that we know everything about this trip, its physical demands and the problems that may arise. We undertake to follow the instructions and guidance of the guide in charge. We acknowledge that we make this trip at our own responsibility, and that we must consult a doctor in the case of pregnancy, if we take medication regularly, or if we are over 45 and smoke or have high cholesterol, or if at any time we suffer a heart attack, asthma, wheezing, any kind of lung disease, or any previous chest surgery.',
  },
  de: {
    medQ:
      'Hatten Sie fr\u00fcher Probleme mit Lunge, Atmung, Herz oder Blut, oder wurde bei Ihnen COVID-19 diagnostiziert?',
    ackHead: 'BEST\u00c4TIGUNG',
    ack:
      'Mit der Unterzeichnung dieses Haftungsverzichts best\u00e4tigen wir, dass wir alles \u00fcber diese Fahrt, ihre k\u00f6rperlichen Anforderungen und die m\u00f6glichen Probleme wissen. Wir verpflichten uns, die Anweisungen und Hinweise des verantwortlichen Guides zu befolgen. Wir best\u00e4tigen, dass wir diese Fahrt auf eigene Verantwortung unternehmen und dass wir einen Arzt aufsuchen m\u00fcssen bei Schwangerschaft, bei regelm\u00e4\u00dfiger Medikamenteneinnahme, wenn wir \u00fcber 45 Jahre alt sind und rauchen oder einen erh\u00f6hten Cholesterinwert haben, oder wenn wir jederzeit einen Herzinfarkt, Asthma, pfeifende Atmung, irgendeine Lungenerkrankung oder eine fr\u00fchere Brustoperation erleiden.',
  },
  ru: {
    medQ:
      '\u0411\u044b\u043b\u0438 \u043b\u0438 \u0443 \u0432\u0430\u0441 \u0440\u0430\u043d\u044c\u0448\u0435 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u044b \u0441 \u043b\u0435\u0433\u043a\u0438\u043c\u0438, \u0434\u044b\u0445\u0430\u043d\u0438\u0435\u043c, \u0441\u0435\u0440\u0434\u0446\u0435\u043c \u0438\u043b\u0438 \u043a\u0440\u043e\u0432\u044c\u044e, \u0438\u043b\u0438 \u0432\u0430\u043c \u0434\u0438\u0430\u0433\u043d\u043e\u0441\u0442\u0438\u0440\u043e\u0432\u0430\u043b\u0438 COVID-19?',
    ackHead: '\u041f\u041e\u0414\u0422\u0412\u0415\u0420\u0416\u0414\u0415\u041d\u0418\u0415',
    ack:
      '\u041f\u043e\u0434\u043f\u0438\u0441\u044b\u0432\u0430\u044f \u0434\u0430\u043d\u043d\u044b\u0439 \u043e\u0442\u043a\u0430\u0437 \u043e\u0442 \u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043d\u043d\u043e\u0441\u0442\u0438, \u043c\u044b \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u043c, \u0447\u0442\u043e \u0437\u043d\u0430\u0435\u043c \u0432\u0441\u0451 \u043e\u0431 \u044d\u0442\u043e\u0439 \u043f\u043e\u0435\u0437\u0434\u043a\u0435, \u0435\u0451 \u0444\u0438\u0437\u0438\u0447\u0435\u0441\u043a\u0438\u0445 \u0442\u0440\u0435\u0431\u043e\u0432\u0430\u043d\u0438\u044f\u0445 \u0438 \u0432\u043e\u0437\u043c\u043e\u0436\u043d\u044b\u0445 \u043f\u0440\u043e\u0431\u043b\u0435\u043c\u0430\u0445. \u041c\u044b \u043e\u0431\u044f\u0437\u0443\u0435\u043c\u0441\u044f \u0441\u043b\u0435\u0434\u043e\u0432\u0430\u0442\u044c \u0443\u043a\u0430\u0437\u0430\u043d\u0438\u044f\u043c \u0438 \u0440\u0435\u043a\u043e\u043c\u0435\u043d\u0434\u0430\u0446\u0438\u044f\u043c \u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043d\u043d\u043e\u0433\u043e \u0433\u0438\u0434\u0430. \u041c\u044b \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u043c, \u0447\u0442\u043e \u0441\u043e\u0432\u0435\u0440\u0448\u0430\u0435\u043c \u044d\u0442\u0443 \u043f\u043e\u0435\u0437\u0434\u043a\u0443 \u043d\u0430 \u0441\u0432\u043e\u044e \u043e\u0442\u0432\u0435\u0442\u0441\u0442\u0432\u0435\u043d\u043d\u043e\u0441\u0442\u044c, \u0438 \u0447\u0442\u043e \u043c\u044b \u043e\u0431\u044f\u0437\u0430\u043d\u044b \u043e\u0431\u0440\u0430\u0442\u0438\u0442\u044c\u0441\u044f \u043a \u0432\u0440\u0430\u0447\u0443 \u0432 \u0441\u043b\u0443\u0447\u0430\u0435 \u0431\u0435\u0440\u0435\u043c\u0435\u043d\u043d\u043e\u0441\u0442\u0438, \u043f\u0440\u0438 \u0440\u0435\u0433\u0443\u043b\u044f\u0440\u043d\u043e\u043c \u043f\u0440\u0438\u0451\u043c\u0435 \u043b\u0435\u043a\u0430\u0440\u0441\u0442\u0432, \u0435\u0441\u043b\u0438 \u043d\u0430\u043c \u0431\u043e\u043b\u044c\u0448\u0435 45 \u043b\u0435\u0442 \u0438 \u043c\u044b \u043a\u0443\u0440\u0438\u043c \u0438\u043b\u0438 \u0443 \u043d\u0430\u0441 \u043f\u043e\u0432\u044b\u0448\u0435\u043d\u043d\u044b\u0439 \u0445\u043e\u043b\u0435\u0441\u0442\u0435\u0440\u0438\u043d, \u0438\u043b\u0438 \u0435\u0441\u043b\u0438 \u0432 \u043b\u044e\u0431\u043e\u0435 \u0432\u0440\u0435\u043c\u044f \u043c\u044b \u043f\u0435\u0440\u0435\u043d\u043e\u0441\u0438\u043c \u0441\u0435\u0440\u0434\u0435\u0447\u043d\u044b\u0439 \u043f\u0440\u0438\u0441\u0442\u0443\u043f, \u0430\u0441\u0442\u043c\u0443, \u0441\u0432\u0438\u0441\u0442\u044f\u0449\u0435\u0435 \u0434\u044b\u0445\u0430\u043d\u0438\u0435, \u043b\u044e\u0431\u043e\u0435 \u0437\u0430\u0431\u043e\u043b\u0435\u0432\u0430\u043d\u0438\u0435 \u043b\u0435\u0433\u043a\u0438\u0445 \u0438\u043b\u0438 \u043f\u0435\u0440\u0435\u043d\u0435\u0441\u043b\u0438 \u043e\u043f\u0435\u0440\u0430\u0446\u0438\u044e \u043d\u0430 \u0433\u0440\u0443\u0434\u043d\u043e\u0439 \u043a\u043b\u0435\u0442\u043a\u0435.',
  },
};

function releaseHtml({ centre = {}, lang = 'en' } = {}) {
  const L = RL_LANGS[lang] || RL_LANGS.en;
  const X = RL_EXTRA[lang] || RL_EXTRA.en;
  const tick = '<i class="rl-box"></i>';
  const sign = (cells) =>
    `<tr>${cells
      .map(([lab, w]) =>
        lab ? `<td class="md-lab" style="width:${w}">${esc(lab)}</td>` : `<td class="md-line" style="width:${w}"></td>`,
      )
      .join('')}</tr>`;
  // The release is two sheets of its own, cut where the paper says it is cut,
  // and each carries the head and the foot. One block that Chrome split left
  // the first sheet with no foot at all and the second with no head.
  const headAndHdr = () => `${paperHead(centre, L.title, L.sub, [
      [[L.date], [L.boat], [L.sites], [L.guide]],
      [[L.medicalBox], [L.o2], [L.timeIn], [L.timeOut]],
    ])}
    <table class="hdr">
      <colgroup><col style="width:22%"><col style="width:23%"><col style="width:12%"><col style="width:18%"><col style="width:25%"></colgroup>
      <tr>
        <td><span>${esc(L.diver)}</span><b></b></td>
        <td><span>${esc(L.hotel)}</span><b></b></td>
        <td><span>${esc(L.room)}</span><b></b></td>
        <td><span>${esc(L.nat)}</span><b></b></td>
        <td><span>${esc(L.idNo)}</span><b></b></td>
      </tr>
    </table>`;
  // Two sheets, each its own block, each carrying the head and its own foot.
  // One block with a cut inside let Chrome spill the first half onto a second
  // page while its foot still said «Seite 1 von 2».
  const cls = `rl-sheet md-lang-${esc(lang)}`;
  return `<div class="${cls}" dir="ltr">
    ${headAndHdr()}
    <div class="rl-sec"><b>${esc(L.statementHead)}</b><p>${esc(L.statement)}</p></div>
    <div class="rl-sec"><b>${esc(L.warningHead)}</b><p>${esc(L.warning)}</p></div>
    <div class="rl-sec">
      <b>${esc(L.exclusionHead)}</b>
      <p>${esc(L.exclusionLead)}</p>
      <table class="grid rl-aff">
        <colgroup><col style="width:5%"><col style="width:77%"><col style="width:9%"><col style="width:9%"></colgroup>
        <thead><tr>
          <th class="c">#</th><th>${esc(L.exclusionHead)}</th>
          <th class="c">${esc(L.yes)}</th><th class="c">${esc(L.no)}</th>
        </tr></thead>
        <tbody>${L.affirmations
          .map(
            (a, i) => `<tr>
          <td class="c">${i + 1}</td>
          <td>${esc(a)}</td>
          <td class="c">${tick}</td>
          <td class="c">${tick}</td>
        </tr>`,
          )
          .join('')}</tbody>
      </table>
    </div>
    <div class="rl-sec rl-sec-fill">
      <b>${esc(X.ackHead)}</b>
      <table class="grid rl-aff">
        <colgroup><col style="width:82%"><col style="width:9%"><col style="width:9%"></colgroup>
        <thead><tr><th></th><th class="c">${esc(L.yes)}</th><th class="c">${esc(L.no)}</th></tr></thead>
        <tbody><tr><td>${esc(X.medQ)}</td><td class="c">${tick}</td><td class="c">${tick}</td></tr></tbody>
      </table>
    </div>
    ${familyFoot(centre, formNo(centre, 'RL-01'), { rev: '02', pageNo: 1, pages: 2, ru: lang === 'ru', de: lang === 'de' })}
  </div>
  <div class="${cls}" dir="ltr">
    ${headAndHdr()}
    <div class="rl-sec"><p>${esc(X.ack)}</p></div>
    <table class="grid rl-sign">
      <colgroup><col style="width:24%"><col style="width:34%"><col style="width:8%"><col style="width:34%"></colgroup>
      ${sign([[L.signature, '24%'], ['', '34%'], [L.date, '8%'], ['', '34%']])}
      ${sign([[L.parent, '24%'], ['', '34%'], [L.date, '8%'], ['', '34%']])}
      ${sign([[L.guideSign, '24%'], ['', '34%'], [L.time, '8%'], ['', '34%']])}
    </table>
    <div class="form-note">${esc(L.note)}</div>
    ${familyFoot(centre, formNo(centre, 'RL-01'), { rev: '02', pageNo: 2, pages: 2, ru: lang === 'ru', de: lang === 'de' })}
  </div>`;
}

// The centre's identity at the top of every paper in the papers list: its own
// mark, its name, and the details the manager typed once in settings — address,
// phone, website, licence number. One component, so the next paper wears the
// same head without being told. A field he never filled prints nothing at all:
// a label with no answer under it reads as a fault on the paper. Octode is the
// maker and not the centre, so it stays in the footer beside the form code.
function centreDetails(centre = {}) {
  const out = [];
  const addr = String(centre.address || '').trim();
  const phone = String(centre.phone || '').trim();
  const site = String(centre.website || centre.location || '').trim();
  const email = centreEmailOf(centre);
  if (addr) out.push(`<span>${esc(addr)}</span>`);
  if (phone) out.push(`<span dir="ltr">${esc(phone)}</span>`);
  if (site) out.push(`<span dir="ltr">${esc(site)}</span>`);
  if (email) out.push(`<span dir="ltr">${esc(email)}</span>`);
  return out;
}

function centreHead(centre = {}) {
  const own = String(centre.logo || '').trim();
  const name = String(centre.name || '').trim();
  // The centre's own mark, its own name and the details it filled in. What it
  // has not filled in yet is an empty frame and a rule, so the paper says it is
  // waiting for them instead of borrowing somebody else's identity.
  const bits = centreDetails(centre);
  return `<div class="doc-brand-head paper-brand">
    ${own ? `<img class="doc-logo" src="${esc(own)}" alt="" data-mono="${esc(monoLetter(name))}" decoding="sync" width="120" height="40">` : emptyLogoBox(120, 40)}
    <div class="doc-brand-text">
      ${name ? `<div class="doc-brand-centre">${esc(name)}</div>` : '<span class="doc-name-empty"><i>CENTRE NAME</i></span>'}
      ${bits.length ? `<div class="doc-brand-meta">${bits.join('<i class="psep">\u00b7</i>')}</div>` : ''}
    </div>
  </div>`;
}

// The head every one of these papers wears: the mark, the title, and the four
// boxes the desk fills in or leaves empty. Blank means blank — the same rule the
// medical declaration follows, so a paper found in a file is honest about what
// the app wrote on it.
function paperHead(centre, title, sub, rows) {
  const cells = (list) =>
    list
      .map(([label, span]) =>
        span
          ? `<td colspan="${span}"><span>${esc(label)}</span><b></b></td>`
          : `<td><span>${esc(label)}</span><b></b></td>`,
      )
      .join('');
  return `${familyHead(centre, title, sub, { printTime: clockNow() })}
    <table class="hdr">
      <colgroup><col style="width:24%"><col style="width:26%"><col style="width:25%"><col style="width:25%"></colgroup>
      ${(rows || [[['Date'], ['Boat'], ['Trip'], ['Guide']]])
        .map((r) => `<tr>${cells(r)}</tr>`)
        .join('')}
    </table>`;
}

// One guest block: the six facts the Chamber wants, the guest's signature, and
// the office's four ticks. Two to a sheet, cut down the dashed line, so a family
// of four is two sheets and not four.
// The same twelve boxes in the app's language: the hotel desk reads Arabic, and
// the form is the centre's own paper, not a prescribed official one.
const DR_AR = {
  'FIRST NAME': 'الاسم',
  'FAMILY NAME': 'اسم العائلة',
  'NATIONALITY': 'الجنسية',
  'DATE OF BIRTH': 'تاريخ الميلاد',
  'PASSPORT / ID NO.': 'الباسبور / الرقم القومي',
  'HOTEL': 'الفندق',
  'ROOM': 'الأوضة',
  'ARRIVAL \u2014 DEPARTURE': 'الوصول \u2014 المغادرة',
  'CERTIFICATION LEVEL': 'مستوى الشهادة',
  'ISSUED BY': 'صادرة من',
  'DIVES LOGGED': 'عدد الغطسات',
  'DATE OF LAST DIVE': 'تاريخ آخر غطسة',
};
const DR_CELLS = [
  ['FIRST NAME', 'FAMILY NAME', 'NATIONALITY', 'DATE OF BIRTH'],
  ['PASSPORT / ID NO.', 'HOTEL', 'ROOM', 'ARRIVAL \u2014 DEPARTURE'],
  ['CERTIFICATION LEVEL', 'ISSUED BY', 'DIVES LOGGED', 'DATE OF LAST DIVE'],
];

function checkInGuest(n) {
  return `<div class="dr-guest">
    <div class="dr-guest-head"><b>${P('الضيف', 'GUEST')} ${n}</b><span>${P('رقم القايمة', 'list no.')} <i class="dl-fill" style="width:26mm"></i></span></div>
    <table class="grid dr-grid">
      <colgroup><col style="width:25%"><col style="width:25%"><col style="width:25%"><col style="width:25%"></colgroup>
      ${DR_CELLS.map((row) => `<tr>${row.map((label) => `<td><span>${esc(P(DR_AR[label] || label, label))}</span></td>`).join('')}</tr>`).join('')}
    </table>
    <table class="md-sign dr-sign">
      <colgroup><col style="width:14%"><col style="width:36%"><col style="width:8%"><col style="width:42%"></colgroup>
      <tr>
        <td class="md-lab">${P('التوقيع', 'SIGNATURE')}</td><td class="md-line"></td>
        <td class="md-lab">${P('التاريخ', 'DATE')}</td><td class="md-line"></td>
      </tr>
    </table>
    <div class="dr-office"><b>${P('المكتب', 'OFFICE')}</b><span>${tick} ${P('الكارنيه اتشاف', 'card sighted')}</span><span>${tick} ${P('الباسبور اتصور', 'passport copied')}</span><span>${tick} ${P('إخلاء المسؤولية', 'release')}</span><span>${tick} ${P('نايتروكس', 'nitrox certified')}</span></div>
  </div>`;
}

function checkInHtml({ centre = {} }) {
  return `<div class="dr-sheet" dir="${P('rtl', 'ltr')}">
    ${paperHead(centre, P('تشيك إن الضيف', 'GUEST CHECK-IN'), P('غوص \u00b7 ورقة لكل ضيف', 'Diving \u00b7 one per guest'))}
    ${checkInGuest(1)}
    <div class="dr-cut"><i></i><span>${P('قطع', 'CUT')}</span><i></i></div>
    ${checkInGuest(2)}
    <div class="dr-checked"><span>${P('اتشاف على الريسبشن', 'CHECKED AT THE DESK')}</span><span>${P('بواسطة', 'by')} <i class="dl-fill" style="width:34mm"></i></span><span>${P('الساعة', 'time')} <i class="dl-fill" style="width:20mm"></i></span></div>
    <div class="form-note">${P('اللي الغرفة بتطلبه ورقة التشيك إن: الاسم، والوصول والمغادرة، والفندق والأوضة، ومستوى الشهادة والجهة اللي صادرتها، وعدد الغطسات، وتاريخ آخر غطسة، والجنسية. ومفيش غير كده على الورقة.', 'What the Chamber asks a check-in form to carry: name, arrival and departure, hotel and room, certification level and organisation, number of dives, date of last dive, nationality. Nothing else is on it.')}</div>
    ${familyFoot(centre, formNo(centre, 'DR-01'), { rev: '01', pageNo: 1, pages: 1 })}
  </div>`;
}

// The station's own log. One line per fill, twenty to a landscape sheet, and
// the diver's own two readings side by side: what the blender wrote and what he
// read himself. A blank form carries none of it.
// The nitrox log is signed by the diver, so it prints in the language he reads:
// English, German or Russian, chosen at the desk.
const NX_LANGS = {
  en: {
    title: 'NITROX FILL LOG', sub: 'Every cylinder analysed and signed before it leaves the station',
    date: 'Date', boat: 'Boat', trip: 'Trip', guide: 'Guide',
    analyser: 'Analyser', blender: 'Blender', onBoard: 'Nitrox on board', oxygen: 'Oxygen kit',
    rule: 'I analysed this cylinder myself, it holds the mix written beside my name, and I will not go deeper than the MOD shown. A reading more than 1 % away from the fill: do not dive it, re-analyse or refill, and write what was done.',
    note: 'One line per fill, signed by the diver who analyses the cylinder. Nitrox is filled only against an enriched-air card seen at the desk.',
    cols: ['#', 'Tank no.', 'Mix', 'Bar', "Blender's %", "Diver's %", 'MOD m', 'Diver name', 'Cert no.', 'Diver signature', 'Filled by'],
  },
  de: {
    title: 'NITROX-FÜLLPROTOKOLL', sub: 'Jede Flasche wird analysiert und unterschrieben, bevor sie die Station verlässt',
    date: 'Datum', boat: 'Boot', trip: 'Fahrt', guide: 'Guide',
    analyser: 'Analysator', blender: 'Mischer', onBoard: 'Nitrox an Bord', oxygen: 'Sauerstoffkoffer',
    rule: 'Ich habe diese Flasche selbst analysiert, sie enthält das neben meinem Namen eingetragene Gemisch, und ich tauche nicht tiefer als die angegebene MOD. Bei einer Abweichung von mehr als 1 % gegenüber der Füllung: nicht tauchen, erneut analysieren oder nachfüllen und das Vorgehen eintragen.',
    note: 'Eine Zeile pro Füllung, unterschrieben von dem Taucher, der die Flasche analysiert. Nitrox wird nur gegen eine an der Rezeption vorgelegte Nitrox-Karte gefüllt.',
    cols: ['#', 'Flasche Nr.', 'Gemisch', 'Bar', 'Anteil Mischer', 'Anteil Taucher', 'MOD m', 'Name des Tauchers', 'Zert.-Nr.', 'Unterschrift Taucher', 'Gefüllt von'],
  },
  ru: {
    title: 'ЖУРНАЛ ЗАПРАВКИ НАЙТРОКСОМ', sub: 'Каждый баллон анализируется и подписывается перед выдачей со станции',
    date: 'Дата', boat: 'Катер', trip: 'Выезд', guide: 'Гид',
    analyser: 'Анализатор', blender: 'Оператор смеси', onBoard: 'Найтрокс на борту', oxygen: 'Кислородный набор',
    rule: 'Я сам проанализировал этот баллон, в нём смесь, указанная рядом с моим именем, и я не буду погружаться глубже указанного MOD. Если показание отличается от заправки более чем на 1 %: не погружаться, повторно проанализировать или перезаправить и записать, что было сделано.',
    note: 'Одна строка на одну заправку, подписывает дайвер, который анализирует баллон. Найтрокс заправляется только по карте найтрокса, предъявленной на ресепшене.',
    cols: ['#', 'Баллон №', 'Смесь', 'Бар', '% оператора', '% дайвера', 'MOD, м', 'Имя дайвера', '№ сертификата', 'Подпись дайвера', 'Заправил'],
  },
};

const NX_COLS = [
  ['#', 'c', '3%'],
  ['Tank no.', 'c', '7%'],
  ['Mix', 'c', '6.5%'],
  ['Bar', 'c', '5%'],
  ["Blender's %", 'c', '7%'],
  ["Diver's %", 'c', '7%'],
  ['MOD m', 'c', '5.5%'],
  ['Diver name', '', '20%'],
  ['Cert no.', 'c', '9%'],
  ['Diver signature', '', '17%'],
  ['Filled by', '', '13%'],
];

function nitroxLogHtml({ centre = {}, lang = 'en' }) {
  const L = NX_LANGS[lang] || NX_LANGS.en;
  const rows = Array.from({ length: 20 }, (_, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td></td><td></td><td></td><td></td><td></td><td></td>
      <td></td><td></td><td></td><td></td>
    </tr>`).join('');
  return `<div class="bl bl-sheet nx-sheet">
    ${paperHead(centre, L.title, L.sub, [
      [[L.date], [L.boat], [L.trip], [L.guide]],
      [[L.analyser], [L.blender], [L.onBoard], [L.oxygen]],
    ])}
    <div class="form-note nx-rule">${esc(L.rule)}</div>
    <table class="grid bl-grid nx-grid">
      <thead><tr>${NX_COLS.map(([label, cls, w], i) => `<th class="${cls}" style="width:${w}">${esc(L.cols[i] || label)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="form-note">${esc(L.note)}</div>
    ${familyFoot(centre, formNo(centre, 'NX-01'), { rev: '01', pageNo: 1, pages: 1 })}
  </div>`;
}

// One door for every blank paper: the code says which sheet and which way up,
// and the desk only ever says how many.
const BLANK_PAPERS = {
  'MD-01': { landscape: false, page: 'page-md', html: (o) => medicalFormHtml(o) },
  'RL-01': { landscape: false, page: 'page-md page-rl', html: (o) => releaseHtml(o) },
  'DR-01': { landscape: false, page: 'page-md page-dr', html: (o) => checkInHtml(o) },
  'NX-01': { landscape: true, page: 'page-bl page-nx', html: (o) => nitroxLogHtml(o) },
};

export function printBlankPaper(code, { centre = {}, copies = 1, lang = 'en' } = {}) {
  const paper = BLANK_PAPERS[code];
  if (!paper) throw new Error('Unknown paper: ' + code);
  const n = Math.max(1, Math.min(40, Math.round(Number(copies) || 1)));
  const html = Array.from({ length: n }, () => paper.html({ centre, lang })).join('');
  printDoc(html, { page: paper.page, landscape: paper.landscape, paper: paper.landscape ? 'landscape' : 'portrait' });
}

// --- the dive ticket, DT-01 -----------------------------------------
//
// The guest's own ticket for a diving trip: one A4 portrait sheet carrying two
// copies of the same ticket, the guest's above the cut and the office's below.
// Everything on it is what the seller wrote on the booking — the level, the
// gas, the kit and the box number are the desk's record of what the diver
// actually took to the water, so the paper and the app cannot disagree.
// Money on a paper that is English only. moneyP() in ui.js prints the Egyptian
// pound as «ج.م», which is right on an Arabic screen and wrong on the ticket the
// guest keeps: the ticket is English, so its currency is the Latin code.
const LATIN_CUR = { EUR: '\u20ac', USD: '$', GBP: '\u00a3', EGP: 'EGP' };
const ARABIC_CUR = { EUR: '\u20ac', USD: '$', GBP: '\u00a3', EGP: '\u062c.\u0645' };
// Grouped from a thousand up, so a figure is read at a glance rather than counted
// digit by digit: «EGP 1,900», never «EGP 1900».
const grouped = (n) => (Math.abs(n) >= 1000 ? n.toLocaleString('en-US') : String(n));
// A figure is a run of its own. On an Arabic sheet the pound sign, the digits and
// the separator between two currencies are three directions in one line, and
// without the isolate pair the reader sees «ج.م € 120 · 2,000» — the number wearing the
// other currency's sign. Each figure is wrapped so it always prints as written.
const ISO = (s) => `\u2066${s}\u2069`;
// A formatter never invents a currency. With none named it takes the app's own;
// with none known either, it prints the amount and no symbol — never a euro.
// An unknown code prints as the code itself, not as another country's symbol,
// and «undefined 40» cannot happen any more: the lookup is guarded.
function curCode(currency) {
  return String(currency || currentCurrency() || '').trim().toUpperCase();
}
function moneyEn(amount, currency) {
  const n = Number(amount || 0);
  const s = n % 1 === 0 ? grouped(n) : n.toFixed(2);
  const code = curCode(currency);
  if (!code) return ISO(s);
  return ISO(`${LATIN_CUR[code] || code}\u00a0${s}`);
}
function moneyAr(amount, currency) {
  const n = Number(amount || 0);
  const s = n % 1 === 0 ? grouped(n) : n.toFixed(2);
  const code = curCode(currency);
  if (!code) return ISO(s);
  return ISO(`${ARABIC_CUR[code] || code}\u00a0${s}`);
}
// The money on a paper, in the paper's language: the app's own moneyP() reads the
// screen's language, which is how an English day close printed «EGP 1900» beside
// a sales report printing «1,900 \u062c.\u0645» for the same money on the same day.
const moneyP = (amount, currency) => (arNow() ? moneyAr(amount, currency) : moneyEn(amount, currency));

const GAS_LABEL = {
  air: 'Air',
  nx32: 'Nitrox 32 \u00b7 analysed and signed at the fill station',
  nx36: 'Nitrox 36 \u00b7 analysed and signed at the fill station',
};
const KIT_LABEL = {
  bcd: 'BCD',
  reg: 'regulator',
  wetsuit: '5 mm suit',
  computer: 'computer',
  mask: 'mask and fins',
  torch: 'torch',
};

// The booking ticket is the guest's paper and it is not signed: it prints in the
// language the desk picked, English by default, and German or Russian for the
// two nationalities that fill the boats. Field labels only — the legal weight is
// in the medical and the release, not here.
const TICKET_LANGS = {
  en: {
    kind: 'DIVING', guestCopy: 'GUEST COPY', officeCopy: 'OFFICE COPY', cut: 'CUT',
    guest: 'Guest', trip: 'Trip', date: 'Date', boat: 'Boat', time: 'Time',
    hotelRoom: 'Hotel / Room', pax: 'Pax', adult: 'adult', child: 'child', infant: 'infant',
    dob: 'Date of birth', passport: 'Passport / ID',
    seller: 'Seller', level: 'Level', certifiedBy: 'Certified by', divesSoFar: 'Dives so far',
    lastDive: 'Last dive', gas: 'Gas', boxNo: 'Box no.', price: 'Price', paid: 'Paid', balance: 'Balance',
    note: 'Show this ticket at the desk and on the boat. Each dive and depth goes on the diving list. Not a medical or a release.',
    air: 'Air', nx32: 'Nitrox 32', nx36: 'Nitrox 36',
  },
  ar: {
    kind: 'غوص', guestCopy: 'نسخة الضيف', officeCopy: 'نسخة المكتب', cut: 'قص',
    guest: 'الضيف', trip: 'الرحلة', date: 'التاريخ', boat: 'المركب', time: 'الميعاد',
    hotelRoom: 'الفندق / الأوضة', pax: 'أفراد', adult: 'فرد', child: 'طفل', infant: 'رضيع',
    dob: 'تاريخ الميلاد', passport: 'الباسبور / الهوية',
    seller: 'البائع', level: 'المستوى', certifiedBy: 'معتمد من', divesSoFar: 'عدد الغوصات',
    lastDive: 'آخر غوصة', gas: 'الهوا', boxNo: 'رقم البوكس', price: 'السعر', paid: 'المدفوع', balance: 'الباقي',
    note: 'ورّي التكت ده على الريسيبشن وعلى المركب. كل غوصة وعمقها بيتكتبوا في الدايف لست. الورقة دي مش إقرار طبي ومش إخلاء مسؤولية.',
    air: 'هوا', nx32: 'نيتروكس 32', nx36: 'نيتروكس 36',
  },
  de: {
    kind: 'TAUCHEN', guestCopy: 'GASTKOPIE', officeCopy: 'BÜROKOPIE', cut: 'SCHNITT',
    guest: 'Gast', trip: 'Fahrt', date: 'Datum', boat: 'Boot', time: 'Uhrzeit',
    hotelRoom: 'Hotel / Zimmer', pax: 'Personen', adult: 'Erwachsener', child: 'Kind', infant: 'Kleinkind',
    dob: 'Geburtsdatum', passport: 'Reisepass / Ausweis',
    seller: 'Verkäufer', level: 'Stufe', certifiedBy: 'Zertifiziert von', divesSoFar: 'Bisherige Tauchgänge',
    lastDive: 'Letzter Tauchgang', gas: 'Gas', boxNo: 'Box-Nr.', price: 'Preis', paid: 'Bezahlt', balance: 'Restbetrag',
    note: 'Zeigen Sie diesen Beleg an der Rezeption und auf dem Boot. Jeder Tauchgang und jede Tiefe werden in die Tauchliste eingetragen. Dies ist weder ein medizinisches Formular noch ein Haftungsverzicht.',
    air: 'Luft', nx32: 'Nitrox 32', nx36: 'Nitrox 36',
  },
  ru: {
    kind: 'ДАЙВИНГ', guestCopy: 'ЭКЗЕМПЛЯР ГОСТЯ', officeCopy: 'ЭКЗЕМПЛЯР ОФИСА', cut: 'РАЗРЕЗ',
    guest: 'Гость', trip: 'Выезд', date: 'Дата', boat: 'Катер', time: 'Время',
    hotelRoom: 'Отель / номер', pax: 'Человек', adult: 'взрослый', child: 'ребёнок', infant: 'младенец',
    dob: 'Дата рождения', passport: 'Паспорт / ID',
    seller: 'Продавец', level: 'Уровень', certifiedBy: 'Сертификат выдан', divesSoFar: 'Всего погружений',
    lastDive: 'Последнее погружение', gas: 'Газ', boxNo: 'Номер бокса', price: 'Цена', paid: 'Оплачено', balance: 'Остаток',
    note: 'Покажите этот бланк на ресепшене и на катере. Каждое погружение и его глубина записываются в список погружений. Это не медицинская справка и не отказ от ответственности.',
    air: 'Воздух', nx32: 'Найтрокс 32', nx36: 'Найтрокс 36',
  },
};

// The language the desk prints a signed form in, from the guest's passport:
// a German passport gets German, a Russian one Russian, everything else English.
export function langForCountry(code) {
  const c = String(code || '').trim().toUpperCase();
  if (c === 'DE' || c === 'DEU' || c === 'GERMANY' || c === 'DEUTSCHLAND') return 'de';
  if (c === 'RU' || c === 'RUS' || c === 'RUSSIA' || c === 'РОССИЯ') return 'ru';
  return 'en';
}

function gasLabel(b, lang = 'en') {
  const L = TICKET_LANGS[lang] || TICKET_LANGS.en;
  const k = b && b.gas;
  if (k === 'nx32') return L.nx32;
  if (k === 'nx36') return L.nx36;
  return L.air;
}

function kitLabel(b) {
  const list = Array.isArray(b && b.kit) ? b.kit : [];
  const words = list.map((k) => KIT_LABEL[k]).filter(Boolean);
  return words.length ? words.join(' \u00b7 ') : 'none';
}

// --- the barcode on the ticket -------------------------------------------
// A Code 39 barcode of the serial, not a QR: he tried the QR on the paper and
// rejected it, and the serial is the only thing the paper has to carry. Code 39
// needs no arithmetic beyond its own structure, and every gangway scanner reads
// it. The wide-to-narrow ratio is 2.6, inside the 2:1 to 3:1 the symbology asks
// for, and the start and stop characters are added here.
const CODE39 = {
  '0': '000110100', '1': '100100001', '2': '001100001', '3': '101100000', '4': '000110001',
  '5': '100110000', '6': '001110000', '7': '000100101', '8': '100100100', '9': '001100100',
  A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000',
  F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100',
  K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010',
  P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110',
  U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000',
  Z: '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100',
};
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// «30 December 2026» on the ticket, the way he drew it. Built from the stored
// day parts rather than from a Date, so a ticket printed at midnight in Cairo
// never shows the day before.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The diver line keeps the short month for the same reason the page does: the
// whole line has to sit on one line.
function shortDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return paperDate(iso);
  const month = MONTHS_SHORT[Number(m[2]) - 1] || '';
  return month ? `${Number(m[3])} ${month} ${m[1]}` : paperDate(iso);
}
function longDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return paperDate(iso);
  const day = Number(m[3]);
  const month = MONTHS_LONG[Number(m[2]) - 1] || '';
  return month ? `${day} ${month} ${m[1]}` : paperDate(iso);
}

export function barcodeSvg(text, { height = 46, unit = 1.5 } = {}) {
  const raw = String(text || '').toUpperCase().replace(/[^0-9A-Z\-. ]/g, '').trim();
  if (!raw) return '';
  const wide = unit * 2.6;
  let x = 0;
  const bars = [];
  for (const ch of ('*' + raw + '*').split('')) {
    const pat = CODE39[ch];
    if (!pat) continue;
    for (let i = 0; i < 9; i++) {
      const w = pat[i] === '1' ? wide : unit;
      if (i % 2 === 0) bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}"/>`);
      x += w;
    }
    x += unit;
  }
  const width = Math.max(1, x - unit);
  return `<svg class="tk-barcode" viewBox="0 0 ${width.toFixed(2)} ${height}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(raw)}">${bars.join('')}</svg>`;
}

// One order for money on paper, the same rule the screens use: the centre's own
// currency leads every list and the rest follow it in a stable order. Alphabetical
// order put a euro above the pound, and on a dollar centre it put the pound above
// the dollar: the paper and the screen then disagreed about which money is the
// centre's own.
function byCurOwn(own) {
  const o = String(own || '').toUpperCase();
  const rank = (c) => (String(c || '').toUpperCase() === o ? 0 : 1);
  return (a, b) => rank(a.cur) - rank(b.cur) || String(a.cur).localeCompare(String(b.cur));
}

export function ticketCopy({ centre = {}, b = {}, copy = 'guest', currency = 'EUR', lang = 'en' }) {
  const paid = Number(b.amountPaid || 0);
  const price = Number(b.price || 0);
  const balance = Math.max(0, Math.round((price - paid) * 100) / 100);
  // A booking with no currency named is not a euro booking: it takes the one the
  // caller resolved for it (the trip's, then the centre's), and only then the
  // old euro default. An empty string used to fall straight through to «€» on a
  // guest's ticket while the centre's own report printed the booking in dollars.
  const cur = String(b.currency || '').trim() || String(currency || '').trim() || 'EUR';
  const snorkel = !!b.snorkelOnly;
  const heads = Number(b.pax || 1) || 1;
  // One word, and the party word agrees with it: «1 diver · Dive», «3 guests ·
  // Snorkel». Never «2 dives» — the ticket is one trip whatever the head count.
  const kindWord = snorkel ? 'Snorkel' : 'Dive';
  const party = snorkel ? (heads === 1 ? 'guest' : 'guests') : (heads === 1 ? 'diver' : 'divers');
  const guestName = stripEmoji(`${b.firstName || ''} ${b.lastName || ''}`.trim());
  const value = (v) => {
    const t = v == null ? '' : String(v).trim();
    return t && t !== '\u2014' ? t : '';
  };
  const cell = (label, v) => {
    const t = value(v);
    if (!t) return '';
    return `<div class="tk-cell"><span>${esc(label)}</span><b dir="auto">${esc(t)}</b></div>`;
  };
  // The divers on the ticket, in the order the seller typed them. A snorkel
  // ticket has no divers card at all, and a guest with nothing known about his
  // diving still gets his name and whatever the centre does know.
  // The count of dives is the one diving fact the seller already types on the
  // booking, and the ticket never showed it. It rides beside the certificate,
  // and a diver with a count and no certificate is still a diver.
  const divesWord = (n) => (String(n) === '1' ? '1 dive' : `${n} dives`);
  const divers = [];
  if (!snorkel) {
    if (value(b.certLevel) || value(b.certOrg) || value(b.lastDiveDate) || value(b.loggedDives)) {
      divers.push({ name: guestName, level: value(b.certLevel), org: value(b.certOrg), dives: value(b.loggedDives), last: value(b.lastDiveDate) });
    }
    for (const g of Array.isArray(b.guests) ? b.guests : []) {
      const nm = `${(g && g.firstName) || ''} ${(g && g.lastName) || ''}`.trim();
      if (!nm) continue;
      if (g.paxType === 'child' || g.paxType === 'infant') continue;
      // The lead guest is the first name on the ticket already, and the booking
      // keeps him in the guest list as well: he was printed twice.
      if (nm === guestName) continue;
      divers.push({ name: stripEmoji(nm), level: value(g.certLevel), org: value(g.certOrg), dives: value(g.loggedDives), last: value(g.lastDiveDate) });
    }
  }
  const diverLine = (d) => {
    const bits = [];
    if (d.level) bits.push(`<i class="tk-lvl">${esc(d.level)}</i>`);
    if (d.org) bits.push(esc(d.org));
    // No number typed means no line: never «0 dives» and never a dash for a
    // diver the seller said nothing about.
    if (d.dives) bits.push(esc(divesWord(d.dives)));
    if (d.last) bits.push(`last dive ${esc(shortDate(d.last))}`);
    return `<div class="tk-diver"><b dir="auto">${esc(d.name)}</b>${bits.length ? `<span>${bits.join(' <i class="tk-dot">\u00b7</i> ')}</span>` : ''}</div>`;
  };
  const grid = cell('Boat', b.boatName) + cell('Date', longDate(b.tripDate)) +
    cell('Time', b.tripTime) + cell('Seller', b.sellerName) +
    cell('Hotel', b.hotel) + cell('Room', b.room);
  return `<div class="tk-copy" dir="ltr">
    <div class="tk-head">
      ${centreMark(centre, 108, 36)}
      <div class="tk-who">
        <b>${centre.name ? esc(String(centre.name)) : '<span class="doc-name-empty"><i>CENTRE NAME</i></span>'}</b>
        <span>Sea trip ticket</span>
      </div>
    </div>
    <div class="tk-card">
      <div class="tk-top">
        <span class="tk-serial" dir="ltr">${esc(padSerial(b.serial))}</span>
        <span class="tk-pill">${esc(`${heads} ${party}`)}</span>
      </div>
      <div class="tk-name" dir="auto">${esc(guestName)}</div>
      <div class="tk-route">
        <div class="tk-end"><b>HRG</b><span>Hurghada</span></div>
        <div class="tk-mid"><i></i><b class="tk-type">${esc(kindWord)}</b><i></i></div>
        <div class="tk-end tk-end-b"><b>SEA</b><span>Red Sea</span></div>
      </div>
      <div class="tk-grid">${grid}</div>
    </div>
    ${divers.length ? `<div class="tk-notch"></div>
    <div class="tk-card tk-card-divers">
      <div class="tk-h">DIVERS</div>
      ${divers.map(diverLine).join('')}
    </div>` : ''}
    <div class="tk-notch"></div>
    <div class="tk-card tk-card-money">
      <div class="tk-money">
        <div class="tk-fig"><span>Price</span><b>${esc(moneyEn(price, cur))}</b></div>
        <div class="tk-fig tk-fig-c"><span>Paid</span><b>${esc(moneyEn(paid, cur))}</b></div>
        <div class="tk-fig tk-fig-b"><span>Balance</span><b>${esc(moneyEn(balance, cur))}</b></div>
      </div>
      <div class="tk-bartile">${b.serial ? barcodeSvg(padSerial(b.serial)) : ''}</div>
      <div class="tk-show">Show at boarding</div>
    </div>
    <div class="tk-foot">Octode</div>
  </div>`;
}

export function printDiveTicket({ centre = {}, b = {}, currency = 'EUR', lang = 'en' }) {
  usePaperLang(lang);
  const html = `<div class="dt-sheet">
    ${ticketCopy({ centre, b, copy: 'guest', currency, lang })}
    <div class="dt-cut"><i></i><span>${(TICKET_LANGS[lang] || TICKET_LANGS.en).cut}</span><i></i></div>
    ${ticketCopy({ centre, b, copy: 'office', currency, lang })}
  </div>`;
  printDoc(html, { page: 'page-dt', landscape: false, paper: 'portrait' });
}

// --- manager sales report ---------------------------------------------

// A name stored as one unbroken run of letters — a boat typed as
// "MakadiExplorerRoyalMarineDivingCenterBoat" — cannot wrap and gets clipped by
// the column edge. Break points are added for the paper only: the record keeps
// exactly what was typed, and the sheet reads in two lines instead of losing
// half the name.
function softBreak(text, every = 12) {
  const s = String(text || '');
  return s
    .split(/(\s+)/)
    .map((word) => {
      if (word.length <= 18 || !/^[A-Za-z0-9._-]+$/.test(word)) return word;
      // Break where the words were fused: before every capital that follows a
      // lower-case letter, so "…DivingCenterBoat" reads as "…Diving|Center|Boat"
      // rather than being cut mid-syllable. A run with no capitals falls back to
      // an even split.
      const marks = [];
      for (let i = 1; i < word.length; i++) {
        if (/[A-Z]/.test(word[i]) && /[a-z]/.test(word[i - 1])) marks.push(i);
      }
      if (marks.length >= 1) {
        let out = '';
        let last = 0;
        for (const m of marks) {
          out += word.slice(last, m) + '\u200b';
          last = m;
        }
        return out + word.slice(last);
      }
      const out = [];
      for (let i = 0; i < word.length; i += every) out.push(word.slice(i, i + every));
      return out.join('\u200b');
    })
    .join('');
}

export function printSalesReport({ centre, sellerName, from, to, rows, currency, lang = '' }) {
  usePaperLang(lang);
  // The shape of this sheet: today's, or the one this report had before the
  // papers were restyled. Both print the same tickets out of the same data, so
  // the two can be put side by side and chosen between. The old shape is reached
  // only for that comparison (window.__srShape = 'old'), never by the app itself.
  const shape = typeof window !== 'undefined' && window.__srShape === 'old' ? 'old' : 'new';
  // One paper, two languages, chosen by the language the app is in: the sales
  // report is the manager's own sheet, so it is Arabic for an Arabic manager
  // and English all the way through for an English one. Never half and half.
  const ar = arNow(lang);
  const W = (a, e) => (ar ? a : e);
  // «6 تذاكر», never «6 تذكرة»: the count carries its own plural, and the
  // number is printed once.
  // His word for it is «تكت», in one set: تكت، تكتان، 3 تكتات، 6 تكتات.
  // Whether this run is the whole shop or one seller's page.
  const allSellers = !sellerName || /^(all sellers|كل البائعين)$/i.test(String(sellerName).trim());
  const ticketsWord = (n) =>
    ar ? arCount(n, ['تكت', 'تكتان', 'تكتات', 'تكت']) : `${n} ${n === 1 ? 'ticket' : 'tickets'}`;
  // One line per ticket, the way the manager reads a seller's day: the serial he
  // can find the ticket by, who the guest was, what the trip and boat were, and
  // the three money figures side by side. A cancelled ticket keeps its line and
  // says so, so the paper and the screen agree about what was sold.
  const live = rows.filter((r) => !r.cancelled);
  const curOf = (r) => r.currency || currency;
  const sums = new Map();
  const addTo = (cur, k, v) => {
    const row = sums.get(cur) || { rev: 0, paid: 0, due: 0, over: 0, wo: 0 };
    row[k] = Math.round((row[k] + Number(v || 0)) * 100) / 100;
    sums.set(cur, row);
  };
  for (const r of live) {
    const cur = curOf(r);
    const price = Number(r.price || 0);
    const paid = Number(r.amountPaid || 0);
    addTo(cur, 'rev', price);
    addTo(cur, 'paid', paid);
    // A balance the manager wrote off is not owed any more. It is named on its
    // own line, the way the screen names it, instead of inflating الباقي on a
    // paper the trainer signs.
    const due = Math.max(0, Math.round((price - paid) * 100) / 100);
    if (r.writtenOff) addTo(cur, 'wo', due);
    else addTo(cur, 'due', due);
    addTo(cur, 'over', Math.max(0, Math.round((paid - price) * 100) / 100));
  }
  const moneyList = (k) => {
    // A zero surplus in a currency that never had one is not a figure: it prints
    // as «زيادة $ 0» on a euro-only report.
    const list = [...sums.entries()].filter(([, v]) => (k !== 'over' && k !== 'due') || Number(v[k] || 0) !== 0);
    if (!list.length) return k === 'over' ? '' : moneyP(0, currency);
    return list.map(([cur, v]) => moneyP(v[k], cur)).join('\u00a0·\u00a0');
  };
  const nameOf = (r) => partyOf(r).map(fullName).filter(Boolean).join(' · ') || '—';
  // The same short form the ticket, the boat list and the day close print: the
  // lead guest and how many are with him. Listing every name ran out of the
  // column and printed over the price.
  const guestShort = (r) => {
    const list = partyOf(r).map(fullName).filter(Boolean);
    if (!list.length) return '—';
    return list.length > 1 ? `${list[0]} +${list.length - 1}` : list[0];
  };
  // The three figures the manager reads first, printed on the sheet instead of
  // only on the screen. Sales basis: a cancelled ticket is out of all three.
  // The three boxes at the head of the sheet carried the currencies in whatever
  // order the map was filled, so a pound centre's own money could sit second
  // behind a forty dollar card payment. Same rule as the screen: the centre's
  // currency leads.
  const figList = (k) => [...sums.entries()].map(([cur, v]) => ({ cur, total: v[k] })).sort(byCurOwn(currency));
  const refunds = new Map();
  for (const r of rows) {
    const c = r.cancelled || {};
    if (!c || c.money !== 'refunded') continue;
    const cur = c.moneyCurrency || curOf(r);
    refunds.set(cur, Math.round(((refunds.get(cur) || 0) + Number(c.moneyAmount || 0)) * 100) / 100);
  }
  const backList = [...refunds.entries()].map(([cur, total]) => ({ cur, total })).sort(byCurOwn(currency));
  const woList = [...sums.entries()].filter(([, v]) => Number(v.wo || 0) !== 0).map(([cur, v]) => ({ cur, total: v.wo })).sort(byCurOwn(currency));
  const figs = (list) => {
    // A currency with nothing in it is not a figure: «$ 0» next to a real euro
    // balance reads as a dollar debt.
    const use = list.filter((r) => Number(r.total || 0) !== 0);
    const show = use.length ? use : list.length ? [list[0]] : [{ cur: currency, total: 0 }];
    return show.map((r) => `<b dir="ltr">${esc(moneyP(r.total, r.cur))}</b>`).join(' · ');
  };
  const head = `
    <div class="dc-band sr-band">
      <div class="dc-box dc-box-money"><b>${figs(figList('rev'))}</b><span>${BI('إيراد الرحلات', 'Trip revenue')}</span></div>
      <div class="dc-box dc-box-money"><b>${figs(figList('paid'))}</b><span>${BI('التحصيل', 'Collected')}</span></div>
      <div class="dc-box dc-box-money"><b>${figs(figList('due'))}</b><span>${BI('الباقي', 'Balance due')}</span></div>
    </div>
    ${backList.length ? noteLines(
      `${shape === 'old' ? 'رجع (نقدي)' : 'رجع'}: <b dir="ltr">${figs(backList)}</b> — مش جزء من إيراد الرحلات.`,
      `Refunded${shape === 'old' ? ' (cash)' : ''}: <b dir="ltr">${figs(backList)}</b> — not part of the trip revenue.`,
    ) : ''}
    ${woList.length ? noteLines(
      `مشطوب: <b dir="ltr">${figs(woList)}</b> — مش جزء من الباقي.`,
      `Written off: <b dir="ltr">${figs(woList)}</b> — not part of the balance.`,
    ) : ''}`;
  // The report cuts its own pages: the browser's own pagination put the total
  // row on top of the foot of the sheet (a total printed over the centre's
  // phone number), and it could not say which page was which. Each page is a
  // sheet of its own with the table's head repeated, the totals under the last
  // line of the report, and its own foot with its page number.
  const rowOf = (r) => `<tr class="${r.cancelled ? 'cancelled-row' : ''}">
        <td dir="ltr" class="num nowrap">${esc(padSerial(r.serial) || '—')}${r.cancelled ? ` <span class="cxl-tag">${BI('ملغي', 'Cancelled')}</span>` : r.writtenOff ? ` <span class="cxl-tag">${BI('مشطوب', 'Written off')}</span>` : ''}</td>
        <td dir="auto" class="nowrap">${paperDate(r.tripDate)}</td>
        <td dir="auto">${esc(r.tripName || '—')}</td>
        <td dir="auto" class="boat-cell">${esc(softBreak(boatPair(r.boatName) || '—'))}</td>
        <td dir="auto" class="num">${esc(r.pax || 1)}</td>
        <td dir="auto" class="cell-main${shape === 'old' ? '' : ' nowrap'}">${esc(shape === 'old' ? nameOf(r) : guestShort(r))}</td>
        <td dir="auto" class="num nowrap">${moneyP(r.price, curOf(r))}</td>
        <td dir="auto" class="num nowrap">${moneyP(r.amountPaid, curOf(r))}</td>
        <td dir="auto" class="num nowrap">${
          r.cancelled
            ? '—'
            : r.writtenOff && shape === 'old'
              ? `<span class="cxl-tag">${BI('مشطوب', 'Written off')}</span>`
              : moneyP(r.writtenOff ? 0 : Math.max(0, Math.round((Number(r.price || 0) - Number(r.amountPaid || 0)) * 100) / 100), curOf(r))
        }</td>
        <td dir="auto" class="nowrap">${esc([r.hotel, r.room].filter(Boolean).join(' / ') || '—')}</td>
        <td dir="auto">${esc(r.sellerName || '—')}</td>
      </tr>`;
  const thead = `<thead><tr>
        <th class="num">${BI('السيريال', 'Serial')}</th><th>${BI('التاريخ', 'Date')}</th><th>${BI('الرحلة', 'Trip')}</th><th>${BI('المركب', 'Boat')}</th><th class="num">${BI('أفراد', 'Guests')}</th>
        <th>${BI('اسم الضيف', 'Guest')}</th><th class="num">${BI('السعر', 'Price')}</th><th class="num">${BI('المدفوع', 'Paid')}</th><th class="num">${BI('الباقي', 'Due')}</th>
        <th>${BI('الفندق / الأوضة', 'Hotel / room')}</th><th>${BI('البائع', 'Seller')}</th>
      </tr></thead>`;
  // A subtotal that is the sum of the lines printed above it, and a day total
  // that is the sum of every line: the two figures a man adds up by hand. The
  // due of a line is the figure printed in its own Due column, so a cancelled
  // or a written-off ticket adds nothing to it.
  const dueOfRow = (r) =>
    r.cancelled || r.writtenOff ? 0 : Math.max(0, Math.round((Number(r.price || 0) - Number(r.amountPaid || 0)) * 100) / 100);
  const sumOfRows = (list, pick) => {
    const m = new Map();
    for (const r of list) {
      const cur = curOf(r);
      m.set(cur, Math.round(((m.get(cur) || 0) + Number(pick(r) || 0)) * 100) / 100);
    }
    return [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCurOwn(currency));
  };
  const figsOf = (list) => (list.length ? list.map((r) => moneyP(r.total, r.cur)).join('\u00a0·\u00a0') : moneyP(0, currency));
  // The report's own total, across the full width of the sheet. Inside the money
  // columns it did not fit: two currencies in a column five characters wide broke
  // over two lines, or printed over the label beside it. One line, one row, the
  // three figures named — the same three the head of the report opens with.
  const srPair = (lab, figs) => `<span style="display:inline-block;white-space:nowrap;margin:0 7px"><b>${lab}:</b> ${figs}</span>`;
  const totalBand = (list, label) => `<tr class="sr-day-total"><td colspan="11" dir="auto" style="white-space:nowrap;word-break:keep-all;overflow-wrap:normal;text-align:center;font-size:8.6pt;padding:3px 4px">
        <b>${label}</b> — ${srPair(BI('السعر', 'Price'), `<b>${esc(figsOf(sumOfRows(list, (r) => r.price)))}</b>`)}${srPair(BI('المدفوع', 'Paid'), `<b>${esc(figsOf(sumOfRows(list, (r) => r.amountPaid)))}</b>`)}${srPair(BI('الباقي', 'Due'), `<b>${esc(figsOf(sumOfRows(list, dueOfRow)))}</b>`)}</td></tr>`;
  const totalRow = (list, label, cls) => `<tr class="${cls || ''}"><td dir="auto" colspan="6">${label}</td><td dir="auto" class="num nowrap" style="white-space:nowrap;word-break:keep-all;overflow-wrap:normal;font-size:7pt;letter-spacing:-.2px;padding-left:1px;padding-right:1px">${esc(figsOf(sumOfRows(list, (r) => r.price)))}</td><td dir="auto" class="num nowrap" style="white-space:nowrap;word-break:keep-all;overflow-wrap:normal;font-size:7pt;letter-spacing:-.2px;padding-left:1px;padding-right:1px">${esc(figsOf(sumOfRows(list, (r) => r.amountPaid)))}</td><td dir="auto" class="num nowrap" style="white-space:nowrap;word-break:keep-all;overflow-wrap:normal;font-size:7pt;letter-spacing:-.2px;padding-left:1px;padding-right:1px">${esc(figsOf(sumOfRows(list, dueOfRow)))}</td><td dir="auto" class="num" colspan="2"></td></tr>`;
  // The widths of his own sheet, measured column by column off the PDF he sent:
  // the guest column gives up seven points of the sheet to the hotel / room
  // column, which is what lets a hotel and a room sit on one line together.
  const colgroup = shape === 'old'
    ? `<colgroup>
        <col style="width:13%"><col style="width:7%"><col style="width:10%"><col style="width:11%"><col style="width:4%">
        <col style="width:16%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:12%"><col style="width:6%">
      </colgroup>`
    : `<colgroup>
        <col style="width:11.5%"><col style="width:8.3%"><col style="width:10.3%"><col style="width:7.8%"><col style="width:5.2%">
        <col style="width:14.6%"><col style="width:6.4%"><col style="width:6.4%"><col style="width:6.4%"><col style="width:18.1%"><col style="width:5.0%">
      </colgroup>`;
  const build = (chunks) => chunks
    .map((chunk, i) => {
      const last = i === chunks.length - 1;
      const bodyRows = chunk.length
        ? chunk.map(rowOf).join('')
        : `<tr><td dir="auto" colspan="11" class="empty">${W('لا توجد حجوزات في هذه الفترة', 'No bookings in this period')}</td></tr>`;
      return `<div class="sr-page">${sheetFrame({
        centre,
        // One seller's report says «بائع»; the whole shop's says «البائعين». The
        // paper is run for all sellers as often as for one.
        title: allSellers ? W('تقرير مبيعات البائعين', 'Sellers sales report') : W('تقرير مبيعات بائع', 'Seller sales report'),
        titleHtml: allSellers
          ? BI('تقرير مبيعات البائعين', 'Sellers sales report')
          : BI('تقرير مبيعات بائع', 'Seller sales report'),
        sub: ar
          ? `${sellerName || 'الكل'} — من ${paperDate(from)} إلى ${paperDate(to)}`
          : `${sellerName && sellerName !== 'كل البائعين' ? sellerName : 'All'} — from ${paperDate(from)} to ${paperDate(to)}`,
        dateLabel: ar ? arabicDay(to) : englishDay(to),
        printTime: clockNow(),
        form: shape === 'old' ? 'SW-SR-01' : formNo(centre, 'SR-01'),
        frameLang: ar ? 'ar' : 'en',
        // The old sheet let the browser paginate and printed no page number
        // rather than a false «1 of 1». That is part of its shape.
        pages: shape === 'old' ? 0 : chunks.length,
        pageNo: i + 1,
        extraClass: 'sr',
        body: `${i === 0 ? head : ''}
          <table class="doc-table rf-grid report-lines">${colgroup}${thead}<tbody>${bodyRows}</tbody><tfoot>${
            // One total, under the last line of the report, and nowhere else: a
            // total repeated at the foot of every page reads as that page's own
            // money and gets added up twice. It sums exactly the rows it counts:
            // a cancelled ticket has its own line on the paper, and folding it
            // into the money columns made the page disagree with its headline.
            last
              ? totalBand(
                  live,
                  BI(`الإجمالي (${arCount(live.length, ['تكت', 'تكتان', 'تكتات', 'تكت'])})`, `Total (${ticketsWord(live.length)})`),
                )
              : ''
          }</tfoot></table>${last ? defsFoot(W) : ''}`,
      })}</div>`;
    })
    .join('');
  // Where the pages break, measured off a print of this very sheet: on A4
  // landscape, with every heading in both languages, the first page holds eleven
  // of these rows - the bilingual head, the money band and the two notes sit
  // above them - and every page after it seventeen, because the frame's head is
  // repeated on it and the band is not. A row of long hotel names is taller than
  // a row of short ones, so each row is counted at the height it will print, and
  // a page is filled before another starts. A row is 30px, 12px more for every
  // line past the first; both page counts are row counts off a real print, and
  // the pagination follows the headings: when the type grows, the numbers here
  // are measured again rather than assumed.
  const ROW_BASE = 30;
  const ROW_LINE = 12;
  const ROOM_FIRST = 9 * ROW_BASE;
  const ROOM_NEXT = 16 * ROW_BASE;
  const linesOf = (r) => Math.max(
    1,
    Math.ceil(String(shape === 'old' ? nameOf(r) : guestShort(r)).length / (shape === 'old' ? 26 : 30)),
    Math.ceil(String([r.hotel, r.room].filter(Boolean).join(' / ')).length / 38),
    Math.ceil(String(r.tripName || '').length / 22),
  );
  const rowHeight = (r) => ROW_BASE + ROW_LINE * (linesOf(r) - 1);
  const chunks = [];
  let cur = [];
  let used = 0;
  let room = ROOM_FIRST;
  for (const r of rows) {
    const h = rowHeight(r);
    if (cur.length && used + h > room) {
      chunks.push(cur);
      cur = [];
      used = 0;
      room = ROOM_NEXT;
    }
    cur.push(r);
    used += h;
  }
  if (cur.length) chunks.push(cur);
  const opts = { landscape: true, paper: 'landscape', page: 'page-sr', dir: ar ? 'rtl' : 'ltr' };
  // Where the pages break is measured on the sheet itself, the way the day close
  // already does it: the sheet is laid out at the width it prints at, every row
  // is measured at the height it will take, and the break falls where the paper
  // ends. The row counts above are only the estimate the first pass is built
  // with, and the old shape keeps them because its shape is a reproduction of a
  // sheet that let the browser paginate. The new shape does not guess: a heading
  // that grew a second language, or a hotel that wrapped to a second line, is
  // counted by the browser instead of by a number in this file that would have
  // to be measured again every time the type changes.
  if (shape === 'old' || rows.length < 2) {
    printDoc(build(chunks.length ? chunks : [[]]), opts);
    return;
  }
  printDoc(build([rows]), {
    ...opts,
    after: (area) => {
      const packed = packByHeightFit(area, {
        pageSel: '.sr-page',
        tableSel: 'table.report-lines',
        landscape: true,
        rebuild: (pages) => build(pages.map((page) => page.map((i) => rows[i]))),
      });
      if (packed && packed.length) area.innerHTML = build(packed.map((page) => page.map((i) => rows[i])));
    },
  });
}

// A plain text sheet on A4 portrait — the CDWS notice printed as it reads on
// the screen, so the morning pack has paper for it too.
function textPageHtml({ centre, date, title, subtitle, text }) {
  return `${header(centre, title, subtitle || fmtDate(date))}
    <pre class="cdws-text">${esc(text || '')}</pre>
    <footer class="doc-foot"><div>${esc(centre.name || '')}${contactLine(centre) ? ' &nbsp;·&nbsp; ' + contactLine(centre) : ''}</div><div>${esc(paperDate(date))} &nbsp;·&nbsp; Octode</div></footer>`;
}

export function printTextPage(opts) {
  printDoc(textPageHtml(opts), { dir: 'rtl' });
}

// --- إشعار الرحلة اليومي (CDWS) ----------------------------------------
//
// The paper the coast guard asks for. Arabic first, like every other sheet: the
// English that used to fill it was the app's own field names, and the block that
// listed what the app does not know was a debug readout printed onto a paper
// that goes to an inspector. A field the app does not hold is an empty ruled
// cell he writes in with a pen, never the word "—" and never an instruction.
// Is this trip a snorkel trip? The trip's own name says so, and a guest can
// also be marked snorkel on his own line. One rule, used by the notice and by
// the badge on the home screen, so the two can never disagree.
export function tripIsSnorkel(tripName) {
  return /سنوركل|snorkel/i.test(String(tripName || ''));
}

function cdwsNoticeHtml({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
  // Dive or snorkel comes from the trip and from the guest's own line. The old
  // sheet defaulted everything to Dive, so a snorkel boat went out with
  // «Divers: 5» on its notice.
  const tripSnorkel = tripIsSnorkel(tripName);
  const isSnorkel = (r) => !!r.snorkelOnly || tripSnorkel;
  // The head count is the bookings', not the written lines': a booking sold for
  // three with one name on it is three people on the coast guard's notice, the
  // same three the day sheet counts. Counting the lines here is what made the
  // notice say 28 while the day sheet said 24 for the same boat.
  const perBooking = new Map();
  for (const r of rows) {
    const key = r.id || r.serial || `${r.firstName || ''}|${r.lastName || ''}|${r.room || ''}`;
    if (!perBooking.has(key)) perBooking.set(key, { heads: headsOf(r), snorkel: isSnorkel(r) });
  }
  let divers = 0;
  let snork = 0;
  for (const v of perBooking.values()) {
    if (v.snorkel) snork += v.heads;
    else divers += v.heads;
  }
  const heads = divers + snork;
  // A guest the seller sold but never named is still on the boat: the notice
  // says how many of those there are instead of quietly leaving them off.
  const unnamed = Math.max(0, heads - rows.length);
  const sites = [setup.site1, setup.site2, setup.site3].filter(Boolean).join(' / ');
  const guides = [setup.guide1, setup.guide2, setup.guide3].filter(Boolean).join(' / ');
  // A departure with no hour used to print «AM»: the slot was read as the time.
  // A slot alone is not a time, and an empty time prints nothing.
  const time = timeText(rows.map((r) => r.tripTime).filter(Boolean)[0] || '', '');
  const blank = '<span class="sf-blank"></span>';
  const cell = (v) => (String(v == null ? '' : v).trim() ? esc(String(v).trim()) : blank);
  const rowHtml = (r, i) => {
    const name = stripEmoji(`${r.firstName || ''} ${r.lastName || ''}`);
    const sn = isSnorkel(r);
    return `<tr>
        <td class="c">${arD(i + 1)}</td>
        <td class="sf-name">${cell(name)}</td>
        <td class="c">${cell(r.nationality)}</td>
        <td class="c ltr">${ppCell(r)}</td>
        <td class="sf-hotel">${cell(r.hotel)}</td>
        <td class="c">${cell(r.room)}</td>
        <td class="c">${sn ? 'Snorkel' : 'Dive'}</td>
        <td class="c">${sn ? blank : cell(r.certLevel)}</td>
        <td class="c">${sn ? blank : cell(r.certOrg)}</td>
        <td class="c">${sn ? blank : cell(r.loggedDives)}</td>
        <td class="c">${sn ? blank : cell(r.lastDiveDate ? paperDate(r.lastDiveDate) : '')}</td>
      </tr>`;
  };
  const info = `<table class="sf-info"><tr>
      <td><span>Boat</span><b>${esc(boatPair(boatName) || boatName || '')}</b></td>
      <td><span>Trip</span><b>${esc(tripName || '')}</b></td>
      <td><span>Time</span><b dir="ltr">${esc(time || '')}</b></td>
    </tr><tr>
      <td colspan="2"><span>Sites</span><b>${esc(sites)}</b></td>
      <td><span>Guides</span><b>${esc(guides)}</b></td>
    </tr></table>
    <div class="sf-counts">
      <div class="sf-count"><b>${arD(divers)}</b><span>Divers</span></div>
      <div class="sf-count"><b>${arD(snork)}</b><span>Snorkel</span></div>
      <div class="sf-count"><b>${arD(heads)}</b><span>Total</span></div>
    </div>
    ${unnamed ? `<div class="sf-unnamed">${arD(unnamed)} of them are on the ticket with no name on this list — the head count comes from the ticket</div>` : ''}`;
  // A boat of thirty spills onto a second page. That page used to print
  // «Page 1 of 1» and carry no boat, trip or date at all, so a sheet found on a
  // desk could not be placed. The notice paginates itself: every page says
  // which page it is, repeats the boat, the trip and the date, and carries the
  // same head count.
  // Twelve rows to a page: nine millimetres a row is a box a coast-guard clerk
  // can write in, and the notice paginates itself when a boat carries more.
  const PER_PAGE = 12;
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const head = `<colgroup><col style="width:4%"><col style="width:15%"><col style="width:12%"><col style="width:10%"><col style="width:10%"><col style="width:7%"><col style="width:9%"><col style="width:9%"><col style="width:8%"><col style="width:7%"><col style="width:9%"></colgroup>
        <thead><tr>
          <th class="c">#</th><th>Name</th><th class="c">Nationality</th><th class="c">Passport</th><th>Hotel</th><th class="c">Room</th>
          <th class="c">Dive / Snorkel</th><th class="c">Cert. level</th><th class="c">Cert. org.</th><th class="c">Dives</th><th class="c">Last dive</th>
        </tr></thead>`;
  const out = [];
  for (let p = 0; p < pages; p++) {
    const list = rows.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
    out.push(`<div class="cdws-sheet">${sheetFrame({
      centre,
      title: 'Daily Trip Notice',
      sub: p ? 'CDWS — Coast Guard · continued' : 'CDWS — Coast Guard',
      dateLabel: paperDate(date),
      printTime: clockNow(),
      form: 'CDWS',
      pages,
      pageNo: p + 1,
      body: `${info}
      <table class="sf-table cdws-table">${head}
        <tbody>${list.map((r, i) => rowHtml(r, p * PER_PAGE + i)).join('')}</tbody>
      </table>`,
    })}</div>`);
  }
  return out.join('');
}

export function printCdwsNotice(opts) {
  printDoc(cdwsNoticeHtml(opts), { page: 'page-cdws', dir: 'ltr' });
}

// --- the whole morning, as one print job ------------------------------
//
// The day sheet, a boat list for every boat that goes out, and the CDWS notice
// for every one of those boats: one document, one tap, one print dialog. Four
// dialogs 1.6 seconds apart let one sheet land on top of another, and the
// notices were the paper that went missing.
//
// Two different papers — the day sheet and the notice are A4 portrait, the boat
// list is A4 landscape — carried in the same document by CSS named pages: every
// section names the page rule it belongs to and the print service switches
// paper between them. Proved on the rendered PDF, not assumed.
// The reception sheet: who is on the boat today, for the desk that hands out
// towels and checks a name against a passport. This is the centre's own paper,
// the one it has printed since the first week: Arabic, right to left,
// «ورقة الرسابشن» over «الأسماء والمراكب والأوض — من غير فلوس», the centre's name
// under it, then one block per boat and trip with «المركب / الرحلة» and the
// columns # / الاسم / الأوضة / الفندق / أفراد/رضّع / الباسبور / وصل؟. No money on
// it at all: the desk that checks a name is not the desk that counts the cash.
//
// Two changes were asked for on top of that paper and nothing else. The divers
// and the snorkelers of a boat print in their own table, each with its own
// count, because the desk hands kit to the divers and nothing to the
// snorkelers. And the divers' table carries the kit — read from the ticket the
// seller filled, in Arabic, blank for a guest he ticked nothing for. The
// snorkelers' table has no equipment column at all: an empty column is a column
// of dashes to read past.
const KIT_WORDS = {
  bcd: 'BCD',
  reg: 'Regulator',
  wetsuit: 'Wetsuit 5 mm',
  computer: 'Computer',
  mask: 'Mask and fins',
  torch: 'Torch',
};

// The kit the seller ticked on the ticket, written out. The Day Sheet is an
// English paper, so its column is English; a booking with nothing ticked prints
// an empty cell, never «none».
function kitWordsEn(b) {
  const list = Array.isArray(b && b.kit) ? b.kit : [];
  return list.map((k) => KIT_WORDS[k]).filter(Boolean).join(', ');
}

const KIT_AR = {
  bcd: 'بي سي دي',
  reg: 'منظم',
  wetsuit: 'بدلة 5 مم',
  computer: 'كمبيوتر',
  mask: 'ماسك وزعانف',
  torch: 'كشاف',
};

// The words are the ticket's own ticks, in the order the seller ticked them.
// Nothing is typed at print time and nothing is carried from the guest before:
// a booking with no kit prints an empty cell.
function kitWordsAr(b) {
  const list = Array.isArray(b && b.kit) ? b.kit : [];
  return list.map((k) => KIT_AR[k]).filter(Boolean).join('، ');
}

// 1 «حجز», 2 «حجزان», 3-10 «4 حجوزات», 11+ «21 حجزاً»: the paper never writes
// «1 حجوزات».
// The same day the Arabic label says, in the words an English sheet uses:
// «Friday 25 December 2026».
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function paperDay(iso, lang) {
  // The date on a paper follows the paper: an Arabic sheet has an Arabic day,
  // an English sheet an English one, whatever language the app is in.
  return arNow(lang) ? arabicDay(iso) : englishDay(iso);
}
function englishDay(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${EN_DAYS[dt.getUTCDay()]} ${d} ${EN_MONTHS[m - 1]} ${y}`;
}

function arWord(n, [one, two, few, many]) {
  const v = Math.abs(Number(n) || 0);
  if (v <= 1) return one;
  if (v === 2) return two;
  if (v <= 10) return few;
  return many;
}
function arCount(n, words) {
  const v = Math.abs(Number(n) || 0);
  if (v <= 1) return words[0];
  if (v === 2) return words[1];
  return `${arD(v)} ${arWord(n, words)}`;
}

export function printMorningPack({ centre = {}, date, groups = [], currency = 'EUR', boats = [], notices = [], onFinished = null, lang = '' }) {
  usePaperLang(lang);
  // Two documents, not one. A single document carrying both papers does not lay
  // out: Chrome gives every page its own sheet size but lays the whole document
  // out at the width of the first page rule, so a landscape boat list inside a
  // portrait document came out clipped on the left with its cells shifted — the
  // PDF pages were the right sizes, the content inside them was not. Measured on
  // the rendered PDF, not guessed.
  //
  // So the pack is two jobs, one per paper, and the second starts when the first
  // dialog has closed (afterprint), never on a bare timer: the day sheet and
  // every CDWS notice in one portrait document, then every boat list in one
  // landscape document. Two dialogs instead of four, and no sheet lands on
  // another.
  const portrait = [`<section class="a4 page-ds">${dailySheetHtml({ centre, date, groups, currency })}</section>`];
  for (const n of notices) {
    portrait.push(`<section class="a4 page-cdws" dir="rtl">${cdwsNoticeHtml({ centre, date, ...n })}</section>`);
  }
  const landscape = boats.map((b) => `<section class="a4 page-bl">${boatListHtml({ centre, date, ...b })}</section>`);
  // The last paper of the pack is the one that reports back: the screen says
  // what came out only when the browser is finished with both documents, so a
  // staffer cannot press the button again while the dialog is still open.
  const finished = typeof onFinished === 'function' ? onFinished : null;
  printDoc(portrait.join(''), {
    page: 'page-pack',
    paper: 'portrait',
    onDone: landscape.length
      ? () => printDoc(landscape.join(''), { page: 'page-pack', paper: 'landscape', landscape: true, onDone: finished })
      : finished,
  });
}

// --- the day-close sheet (A4 portrait) ---------------------------------
//
// What a seller hands over at the end of his day: the tickets themselves, line
// by line, not five numbers on an empty page. A summary band on top, then the
// detail, then what was cancelled and what went back, then the two signatures
// and the cash count. When the detail does not fit one page the table runs on
// and the column heads repeat, and every page says which page of how many it
// is. Nothing is shrunk to squeeze the last line in: the type is the paper's
// own and a long day is a second page.
const DC_METHOD = { cash: 'Cash', transfer: 'Transfer', card: 'Card' };
// The same agreement the screen uses: 1 «حجز واحد», 2 «حجزان», 3-10 «4 حجوزات»,
// 11+ «21 حجزاً». The paper never writes «1 حجوزات».
const DC_COUNT = {
  booking: ['booking', 'bookings'],
  trip: ['trip', 'trips'],
  guest: ['guest', 'guests'],
  cancel: ['cancelled', 'cancelled'],
};
function dcCount(n, kind) {
  const v = Math.abs(Number(n) || 0);
  const f = DC_COUNT[kind] || DC_COUNT.booking;
  return `${v} ${v === 1 ? f[0] : f[1]}`;
}
// A band box is always the same shape: the numeral big, its word under it, both
// of them, so «1» and «26» are the same card.
function dcBox(n, kind) {
  const v = Math.abs(Number(n) || 0);
  const f = DC_COUNT[kind] || DC_COUNT.booking;
  return `<div class="dc-box"><b>${v}</b><span>${esc(v === 1 ? f[0] : f[1])}</span></div>`;
}
const dcAr = (s) => String(s == null ? '' : s);
const dcMethod = (v) => DC_METHOD[v] || '';

// One figure per currency, each on its own line: euros and dollars are never
// added together, and a figure is never broken across a line.
function dcFigs(list, empty = '') {
  if (!list || !list.length) return `<div class="dc-fig dc-fig-zero">${esc(empty || moneyEn(0, 'EUR'))}</div>`;
  return list.map((r) => `<div class="dc-fig">${esc(moneyEn(r.total, r.cur))}</div>`).join('');
}

// The sheet itself. Every figure is handed in already worked out by the screen
// that shows the same day, so the paper and the screen cannot disagree.
// A passport number the reader could not stand behind, and that no person has
// confirmed against the passport, is not printed: the paper carries «— ?» and
// the footer explains it. A number that is on no passport is worse than a blank.
// A guest with no number is simply blank: the column is a passport column, and
// the words «NO PASSPORT» on a guest's paper were a mark he did not want printed.
function ppCell(r) {
  if (!r) return '';
  const c = r.check || null;
  const doubtful = c && (c.docNumber === false || c.composite === false) && !r.ppCheckedAt;
  const num = String(r.passportNumber || '').trim();
  if (doubtful) return '<b class="npb">— ?</b>';
  // A number longer than a passport's — a national ID's fourteen digits, or a
  // passport with a prefix — wraps in this column and prints as two numbers. It
  // is printed plainly like any other number, only shrunk enough to stay whole:
  // a number broken across two lines is a number the boat master reads wrong.
  if (num.length > 9) return `<span class="pp-long">${esc(num)}</span>`;
  return esc(num);
}

// The moment the day was closed, on the paper's own terms: an Arabic sheet
// carries an Arabic date, whichever language the phone is in.
function paperStamp(value) {
  const raw = String(value || '');
  if (!raw) return '';
  // Read as a moment, then printed on the phone's own clock — the same clock the
  // print header beside it uses. Formatting the stored string as it stands put a
  // close saved at 11:13 on the paper as 09:13, three hours early.
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return `${paperDate(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  const m = raw.match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (m) return `${paperDate(`${m[1]}-${m[2]}-${m[3]}`)} ${m[4]}:${m[5]}`;
  return raw;
}
export function printDayClose({ centre = {}, dateLabel = '', dayAr = '', dayEn = '', lang = '', sellerName = '', printTime = '', live = [], cancelled = [], refunds = [], writtenOff = [], sums = {}, cash = [], counted = null, countCur = '', diff = null, reason = '', expected = null, amendments = [], closedBy = '', closedAt = '', after = null, currency = 'EUR' }) {
  // The day close is the centre's own paper: a seller and a manager sign it
  // against the cash, so it is Arabic for an Arabic manager and English all the
  // way through for an English one — the same rule as the sales report, and the
  // one switch governs both.
  // The sheet prints in the language picked on the print action; with nothing
  // picked it stays English, which is the rule the papers were printed under
  // before there was a choice.
  usePaperLang(lang);
  const ar = arNow(lang);
  // One paper in two languages, like the sales report: the Arabic leads and the
  // English sits under it in the quieter type, whichever language the screen is
  // in. Every label on this sheet goes through W, so the whole paper turns at
  // once; what a person typed - a guest, a hotel, a boat, a seller - never goes
  // through it and is never translated or printed twice.
  const W = (a, e) => BI(a, e);
  // One word for written off on this paper, taken from one place: the counter,
  // the block heading and the row tag cannot drift apart into three forms.
  const WO = ar ? 'مشطوب' : 'written off';
  const money1 = (v, cur) => (ar ? moneyP(v, cur) : moneyEn(v, cur));
  // Every figure on the sheet is in the day's own money, the zeros included. A
  // euro day that prints «EGP 0» beside «€20» reads as two currencies on one
  // cash sheet, and the manager signs the cash line under it. The day's money is
  // the one its tickets were written in; a day that really took two keeps each
  // figure's own code, and only the empty boxes fall back to the centre's.
  const sheetCur = (() => {
    const seen = [];
    for (const r of [...(live || []), ...(refunds || []), ...(writtenOff || [])]) {
      const c = r && (r.cur || r.currency);
      if (c && !seen.includes(c)) seen.push(c);
    }
    return seen.length === 1 ? seen[0] : currency;
  })();
  const DC_COUNT_AR = {
    booking: ['حجز', 'حجزان', 'حجوزات', 'حجزاً'],
    trip: ['رحلة', 'رحلتان', 'رحلات', 'رحلة'],
    guest: ['ضيف', 'ضيفان', 'ضيوف', 'ضيفاً'],
    cancel: ['ملغي', 'ملغيان', 'ملغيين', 'ملغياً'],
  };
  const countWord = (n, kind) => {
    if (!ar) {
      const f = DC_COUNT[kind] || DC_COUNT.booking;
      return `${Math.abs(Number(n) || 0)} ${Number(n) === 1 ? f[0] : f[1]}`;
    }
    return arCount(n, DC_COUNT_AR[kind] || DC_COUNT_AR.booking);
  };
  const dcBox = (n, kind) => {
    const v = Math.abs(Number(n) || 0);
    const word = ar ? arWord(n, DC_COUNT_AR[kind] || DC_COUNT_AR.booking) : (v === 1 ? (DC_COUNT[kind] || DC_COUNT.booking)[0] : (DC_COUNT[kind] || DC_COUNT.booking)[1]);
    // «حجزان» is already two: an Arabic counter does not write «2 حجزان», the
    // way it does write «4 حجوزات». The numeral stays for every other count.
    const num = ar && v === 2 ? '' : `<b>${v}</b>`;
    return `<div class="dc-box">${num}<span>${esc(word)}</span></div>`;
  };
  const DC_METHOD_AR = { cash: 'كاش', transfer: 'تحويل', card: 'فيزا' };
  const dcMethod = (v) => (ar ? DC_METHOD_AR[v] || '' : DC_METHOD[v] || '');
  const dcFigs = (list, empty = '') => {
    if (!list || !list.length) return `<div class="dc-fig dc-fig-zero">${esc(empty || money1(0, 'EUR'))}</div>`;
    return list.map((r) => `<div class="dc-fig">${esc(money1(r.total, r.cur))}</div>`).join('');
  };
  // «All sellers» is the caller's English for the whole shop; an Arabic sheet
  // says «كل البائعين», and a real seller's name is never touched.
  // The seller line is one plain phrase in the paper's own language. It used to
  // be built as a two-language string and then escaped, so a signed sheet came
  // out with the markup printed on it, and an Arabic phone printed «كل البائعين»
  // on an English paper.
  const whoName = /^(all sellers|كل البائعين)$/i.test(String(sellerName || '').trim())
    ? (ar ? 'كل البائعين' : 'All sellers')
    : sellerName;

  const moneyCells = (list) => `<td class="dc-money">${dcFigs(list, money1(0, sheetCur))}</td>`;
  // The day's total, across the width of the sheet: inside the money columns a
  // second currency broke the figure over two lines, and the row's label ran
  // over the columns beside it. One line, the three figures named.
  const dcSumOf = (list, key) => {
    const m = new Map();
    for (const r of list) {
      const cur = r.cur || sheetCur;
      m.set(cur, Math.round(((m.get(cur) || 0) + Number(r[key] || 0)) * 100) / 100);
    }
    const parts = [...m.entries()].filter(([, v]) => v).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return parts.length ? parts.map(([cur, v]) => money1(v, cur)).join('\u00a0·\u00a0') : money1(0, sheetCur);
  };
  // Each figure is boxed with its own label. On one long Arabic line the label
  // and the figure beside it are read in opposite directions, and «السعر» ends
  // up looking as if it belonged to the balance's figures. A box cannot be read
  // apart from the figure inside it.
  const dcPair = (lab, figs) => `<span style="display:inline-block;white-space:nowrap;margin:0 7px"><b>${lab}:</b> ${figs}</span>`;
  const dcBand = (list, label, cls) => `<tr class="${cls}"><td colspan="10" dir="auto" style="white-space:nowrap;word-break:keep-all;overflow-wrap:normal;text-align:center;font-size:8.6pt;padding:3px 4px"><b>${label}</b> — ${dcPair(W('السعر', 'Total'), `<b>${esc(dcSumOf(list, 'total'))}</b>`)}${dcPair(W('المدفوع', 'Paid'), `<b>${esc(dcSumOf(list, 'paid'))}</b>`)}${dcPair(W('الباقي', 'Balance'), `<b>${esc(dcSumOf(list, 'due'))}</b>`)}</td></tr>`;
  const rowList = live
    .map(
      (r) => `<tr>
        <td class="dc-ser" dir="ltr" style="white-space:nowrap">${esc(padSerial(r.serial) || '—')}${r.after ? ` <span class="dc-after">${W('بعد التقفيل', 'after the close')}</span>` : ''}</td>
        <td class="dc-guest">${esc(paperName(r.guest) || '—')}</td>
        <td>${esc(r.trip || '—')}</td>
        <td class="dc-boat">${esc(softBreak(r.boat) || '—')}</td>
        <td>${esc(r.place || '—')}</td>
        <td class="dc-num" dir="ltr">${esc(r.pax || 1)}</td>
        <td class="dc-money" dir="ltr">${esc(money1(r.total, r.cur))}</td>
        <td class="dc-money" dir="ltr">${esc(money1(r.paid, r.cur))}</td>
        <td class="dc-money" dir="ltr">${r.wo ? `<span class="cxl-tag">${WO}</span>` : esc(money1(r.due, r.cur))}</td>
        <td class="dc-method">${esc(dcMethod(r.method) || W('مش مسجل', 'not recorded'))}</td>
      </tr>`,
    );
  const body = rowList.join('');
  const cxlBody = cancelled.length
    ? cancelled
        .map(
          (r) => `<tr>
        <td class="dc-ser" dir="ltr" style="white-space:nowrap">${esc(padSerial(r.serial) || '—')}${r.after ? ` <span class="dc-after">${W('بعد التقفيل', 'after the close')}</span>` : ''}</td>
        <td class="dc-guest">${esc(paperName(r.guest) || '—')}</td>
        <td class="dc-money" dir="ltr">${esc(money1(r.amount, r.cur))}</td>
        <td>${esc(r.by || '—')}</td>
        <td>${esc(ar ? (r.reason || r.reasonEn || '—') : (r.reasonEn || r.reason || '—'))}</td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="dc-empty">${W('مفيش إلغاءات في اليوم ده', 'No cancellations on this day')}</td></tr>`;
  // A balance the manager wrote off never arrived, so it is not in the drawer
  // and not in «still unpaid» either. Left off the paper it was money the sheet
  // could not account for: a €90 ticket reading «nothing paid, nothing owed»
  // with no line anywhere saying why. It gets its own table, beside the
  // cancellations and the refunds, with the reason and the name of whoever
  // signed it off.
  const woBody = writtenOff.length
    ? writtenOff
        .map(
          (r) => `<tr>
        <td class="dc-ser" dir="ltr" style="white-space:nowrap">${esc(padSerial(r.serial) || '—')}${r.after ? ` <span class="dc-after">${W('بعد التقفيل', 'after the close')}</span>` : ''}</td>
        <td class="dc-guest">${esc(paperName(r.guest) || '—')}</td>
        <td class="dc-money" dir="ltr">${esc(money1(r.amount, r.cur))}</td>
        <td>${esc(r.by || '—')}</td>
        <td>${esc(ar ? (r.reason || r.reasonEn || '—') : (r.reasonEn || r.reason || '—'))}</td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="dc-empty">${W('مفيش مبالغ مشطوبة في اليوم ده', 'Nothing written off on this day')}</td></tr>`;
  const backBody = refunds.length
    ? refunds
        .map(
          (r) => `<tr>
        <td class="dc-ser" dir="ltr" style="white-space:nowrap">${esc(padSerial(r.serial) || '—')}${r.after ? ` <span class="dc-after">${W('بعد التقفيل', 'after the close')}</span>` : ''}</td>
        <td class="dc-guest">${esc(paperName(r.guest) || '—')}</td>
        <td class="dc-money" dir="ltr">${esc(money1(r.amount, r.cur))}</td>
        <td class="dc-method">${esc(dcMethod(r.method) || W('مش مسجل', 'not recorded'))}</td>
        <td>${esc(ar ? (r.reason || r.reasonEn || '—') : (r.reasonEn || r.reason || '—'))}</td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="5" class="dc-empty">${W('مفيش مرتجعات في اليوم ده', 'No refunds on this day')}</td></tr>`;

  // Money taken above the ticket's price: two phones collecting the same balance
  // offline is the one way this app can produce it. It is not a balance and it
  // must not vanish, so it gets its own box, and only when it is there.
  const surplus = (live || []).reduce((acc, r) => {
    const over = Math.round((Number(r.paid || 0) - Number(r.total || 0)) * 100) / 100;
    if (over > 0.004) {
      const cur = r.cur || currency;
      const hit = acc.find((x) => x.cur === cur);
      if (hit) hit.total = Math.round((hit.total + over) * 100) / 100;
      else acc.push({ cur, total: over });
    }
    return acc;
  }, []);
  const surplusBox = surplus.length
    ? `<div class="dc-box dc-box-money"><b>${dcFigs(surplus, money1(0, sheetCur))}</b><span>${W('زيادة', 'overpaid')}</span></div>`
    : '';
  // What came in today on any ticket, and how much of it belongs to another
  // day's ticket. The band above counts today's trips; this is the drawer, and
  // the sheet is signed against the cash he hands over, so it has to be here.
  const cashFigs = (list) => list.map((r) => `<b dir="ltr">${esc(money1(r.total, r.cur))}</b>`).join(' · ');
  // The line above the signature is the box, and the box is counted in cash:
  // card, transfer and «no method written» money are named beside it, never
  // added into it. A manager counting the drawer against a figure that carried
  // a card payment can never make it match, and the paper is what the office
  // keeps.
  const byKind = (k) =>
    (cash || [])
      .map((r) => ({ cur: r.cur, total: Number((r.m && r.m[k]) || 0), old: Number((r.oldM && r.oldM[k]) || 0) }))
      .filter((r) => r.total > 0.004);
  const cashOnly = byKind('cash');
  const cashOlder = cashOnly.filter((r) => r.old > 0).map((r) => ({ cur: r.cur, total: r.old }));
  const otherWays = [
    ['card', W('فيزا', 'Card')],
    ['transfer', W('تحويل', 'Transfer')],
    ['none', W('مش مسجّل', 'Not recorded')],
  ]
    .map(([k, lb]) => {
      const f = byKind(k);
      return f.length ? `<span class="dc-cash-m"><i>${esc(lb)}</i> <span dir="ltr">${cashFigs(f)}</span></span>` : '';
    })
    .join('');
  // The drawer is cash in minus cash out. A refund paid in cash leaves the box,
  // so a line that promises «the drawer» and prints only what came in is €90
  // out on a day with one cash refund, and the receptionist counting against it
  // believes the shortfall is hers. Card refunds never touch the box.
  const cashOutList = (() => {
    const m = new Map();
    for (const r of refunds || []) {
      if (!r || (r.method || 'cash') !== 'cash') continue;
      const cur = r.cur || currency;
      m.set(cur, Math.round(((m.get(cur) || 0) + Number(r.amount || 0)) * 100) / 100);
    }
    return [...m.entries()].map(([cur, total]) => ({ cur, total })).filter((r) => r.total > 0);
  })();
  // The cash the day took in before anything went back. cashOnly is already net
  // of the refunds (the collection rows carry them as minus amounts), so the
  // gross is that net plus what went back, and the drawer is the net itself.
  // Subtracting the refunds from the net as well is how this paper printed €170
  // over a drawer holding €225.
  const cashGrossList = (() => {
    const m = new Map();
    for (const r of cashOnly) m.set(r.cur, Number(r.total || 0));
    for (const r of cashOutList) m.set(r.cur, Math.round(((m.get(r.cur) || 0) + Number(r.total || 0)) * 100) / 100);
    return [...m.entries()].map(([cur, total]) => ({ cur, total })).filter((r) => r.total !== 0);
  })();
  const drawerList = cashOnly;
  // Three numbers, in the order a man closes a drawer: what came in, what went
  // back, what is left. The first is the gross (the collection rows are already
  // net of the refunds, so the gross is the net plus what went back), the third
  // is the first minus the second, and the note about other days qualifies the
  // first, never the card.
  const cashLine = cash && cash.length
    ? `<div class="dc-cashline"><span class="dc-cash-lb">${dayAr ? W(`كاش داخل ${dayAr}، على أي تكت`, `Cash in on ${dayEn}, on any ticket`) : W('كاش داخل النهاردة، على أي تكت', 'Cash in today, on any ticket')}</span><span class="dc-cash-figs" dir="ltr">${
        cashGrossList.length ? cashFigs(cashGrossList) : `<b dir="ltr">${esc(money1(0, sheetCur))}</b>`
      }</span>${
        cashOlder.length ? `<span class="dc-cash-old">${W('منها', 'of which')} <span dir="ltr">${cashFigs(cashOlder)}</span> ${W('على تكتات من أيام تانية', 'is on tickets from other days')}</span>` : ''
      }${
        cashOutList.length
          ? `<span class="dc-cash-old">${W('رجع للضيوف كاش', 'Cash back to guests')} <span dir="ltr">${cashFigs(cashOutList)}</span></span>`
          : ''
      }<span class="dc-cash-old">${dayAr ? W(`اللي في إيدك ${dayAr}`, `In your hand on ${dayEn}`) : W('اللي في إيدك النهاردة', 'In your hand today')} <span dir="ltr">${cashFigs(drawerList)}</span></span></div>`
    : '';
  // The count he wrote down, on the same paper the drawer figure is on: the
  // sheet he hands over carries what the box should hold and what he counted,
  // and if the two differ, the gap and the line he gave for it. A close printed
  // before he counted prints the drawer alone — never a zero standing in for a
  // number nobody wrote.
  const countLine =
    counted !== null && counted !== undefined && isFinite(Number(counted))
      ? `<div class="dc-countline"><span class="dc-cash-lb">${W('اللي عدّيته وسلّمته', 'Counted and handed over')}</span><span class="dc-cash-figs" dir="ltr"><b>${esc(
          money1(Number(counted), countCur || currency),
        )}</b></span>${
          diff !== null && diff !== undefined && Math.abs(Number(diff)) >= 0.005
            ? `<span class="dc-cash-old">${W('فرق', 'Difference')} <span dir="ltr">${esc(
                (Number(diff) > 0 ? '+' : '−') + money1(Math.abs(Number(diff)), countCur || currency),
              )}</span></span><span class="dc-cash-old">${W('ليه الفرق؟', 'Why the difference?')} ${esc(reason || '—')}</span>`
            : ''
        }${
          expected !== null && expected !== undefined && isFinite(Number(expected))
            ? `<span class="dc-cash-old">${W('المتوقع', 'Expected')} <span dir="ltr">${esc(money1(Number(expected), countCur || currency))}</span></span>`
            : ''
        }</div>`
      : '';
  // The close as it was recorded, on the paper he signs: who closed the day and
  // when, and every amendment since, with who made it, when, and from what to
  // what. A sheet that recomputed the day from its tickets could never agree
  // with the close it was signed against once one more ticket landed.
  const amendList = (Array.isArray(amendments) ? amendments : []).filter(Boolean);
  const closeRecord =
    closedBy || closedAt || amendList.length
      ? `<div class="dc-countline dc-closerec"><span class="dc-cash-lb">${W('التقفيل', 'The close')}</span><span class="dc-cash-figs"><span dir="auto">${esc(
          closedBy || '',
        )}</span>${closedAt ? ` <span dir="auto">${esc(paperStamp(closedAt))}</span>` : ''}</span>${amendList
          .map(
            (a) =>
              `<span class="dc-cash-old">${W('تعديل', 'Amendment')} ${esc(a.byName || '')}${a.when ? ' · ' + esc(a.when) : ''} · <span dir="ltr">${esc(
                money1(Number(a.from || 0), countCur || currency),
              )} → ${esc(money1(Number(a.to || 0), countCur || currency))}</span>${a.reason ? ' · ' + esc(a.reason) : ''}</span>`,
          )
          .join('')}</div>`
      : '';
  // A ticket written after the close is not folded into the figures above it:
  // it is named here, with its count and its money, so the sheet a manager signs
  // carries the close's numbers and still says what came later.
  // Everything written after the close, named one by one in its own block with
  // its own subtotal. A heading with a count and a figure over a table that
  // belongs to the close read as the paper contradicting itself: two tickets and
  // EGP 75 in the heading, one ticket and EGP 50 in the total under it.
  const afterRows = (after && Array.isArray(after.rows) ? after.rows : []).filter(Boolean);
  const afterBlock =
    after && (afterRows.length || Number(after.count || 0) > 0)
      ? `<div class="dc-after-block">
          <div class="dc-after-head">${W('مكتوب بعد التقفيل', 'Written after the close')} — ${ar
            ? arCount(afterRows.length || Number(after.count || 0), ['تكت', 'تكتان', 'تكتات', 'تكتاً'])
            : `${esc(String(afterRows.length || Number(after.count || 0)))} ${(afterRows.length || Number(after.count || 0)) === 1 ? 'ticket' : 'tickets'}`} · ${
            (after.money || []).length
              ? after.money.map((x) => `<b dir="ltr">${esc(money1(Number(x.total || 0), x.cur || currency))}</b>`).join(' · ')
              : esc(money1(0, currency))
          }</div>
          <table class="dc-mini dc-after-table">
            <colgroup><col style="width:22%"><col style="width:34%"><col style="width:20%"><col style="width:24%"></colgroup>
            <thead><tr><th>${W('رقم التكت', 'Ticket No.')}</th><th>${W('الضيف', 'Guest')}</th><th class="dc-money">${W('المبلغ', 'Amount')}</th><th>${W('اللي كتبه', 'Taken by')}</th></tr></thead>
            <tbody>${
              afterRows.length
                ? afterRows
                    .map(
                      (r) => `<tr><td dir="ltr">${esc(r.serial || '')}</td><td dir="auto">${esc(r.guest || '')}</td><td class="dc-money" dir="ltr">${esc(
                        money1(Number(r.total || 0), r.cur || currency),
                      )}</td><td dir="auto">${esc(r.by || '')}</td></tr>`,
                    )
                    .join('')
                : `<tr><td colspan="4" class="dc-empty">${W('مفيش تفاصيل محفوظة للتكتات دي', 'No details kept for those tickets')}</td></tr>`
            }</tbody>
            <tfoot><tr><td colspan="2">${W('إجمالي اللي بعد التقفيل', 'Total after the close')}</td><td class="dc-money" dir="ltr">${esc(
              (after.money || []).length
                ? after.money.map((x) => money1(Number(x.total || 0), x.cur || currency)).join(' · ')
                : money1(0, currency),
            )}</td><td></td></tr></tfoot>
          </table>
        </div>`
      : '';
  const centreName = String(centre.name || '');
  // The day close cuts its own pages. Left to the browser it printed twenty-one
  // rows on page 1 while its total row said twenty-six, and repeated four
  // tickets that were already above: a sheet the counter works from cannot have
  // a row twice or a total that is not the sum of the rows in front of it. Each
  // page carries its own subtotal of the rows printed on it, the last page
  // carries the day's total, and every page has the same foot with its number.
  // The rows a page holds are measured on the paper, never counted: eighteen to
  // a sheet left a page half empty whenever the tickets were short, and the rest
  // of the day was pushed onto a second one. The sheet is built once with the
  // whole day on it, measured, and split where the paper ends.
  const sumOf = (list, key) => {
    const m = new Map();
    for (const r of list) {
      const cur = r.cur || currency;
      m.set(cur, Math.round(((m.get(cur) || 0) + Number(r[key] || 0)) * 100) / 100);
    }
    return [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCurOwn(currency));
  };
  const paxOf = (list) => list.reduce((n, r) => n + Number(r.pax || 1), 0);
  const tickets = (n) => (ar ? arCount(n, ['تكت', 'تكتان', 'تكتات', 'تكتاً']) : enPlural(n, 'ticket', 'tickets'));
  const totalRow = (list, label, cls) => `<tr class="${cls || ''}">
        <td colspan="5">${label}</td>
        <td class="dc-num" dir="ltr">${esc(paxOf(list))}</td>
        ${moneyCells(sumOf(list, 'total'))}
        ${moneyCells(sumOf(list, 'paid'))}
        ${moneyCells(sumOf(list, 'due'))}
        <td></td>
      </tr>`;
  // The paperwork page: cancelled, refunds, notes and the three signatures. It
  // is its own sheet on a busy day so the signatures never land on top of a
  // table, and it shares page 1 on a quiet one.
  const paperwork = `    <table class="dc-mini dc-block">
      <colgroup><col style="width:22%"><col style="width:26%"><col style="width:15%"><col style="width:15%"><col style="width:22%"></colgroup>
      <thead><tr><th colspan="5" class="dc-mini-head">${W('ملغي', 'Cancelled')} — ${esc(cancelled.length)}</th></tr></thead>
      <thead><tr><th>${W('رقم التكت', 'Ticket No.')}</th><th>${W('الضيف', 'Guest')}</th><th class="dc-money">${W('المبلغ', 'Amount')}</th><th>${W('ألغاه', 'Cancelled by')}</th><th>${W('السبب', 'Reason')}</th></tr></thead>
      <tbody>${cxlBody}</tbody>
    </table>
    <table class="dc-mini dc-block">
      <colgroup><col style="width:22%"><col style="width:26%"><col style="width:15%"><col style="width:15%"><col style="width:22%"></colgroup>
      <thead><tr><th colspan="5" class="dc-mini-head">${W('مرتجع', 'Refunds')} — ${esc(refunds.length)}</th></tr></thead>
      <thead><tr><th>${W('رقم التكت', 'Ticket No.')}</th><th>${W('الضيف', 'Guest')}</th><th class="dc-money">${W('المبلغ', 'Amount')}</th><th>${W('الطريقة', 'Method')}</th><th>${W('السبب', 'Reason')}</th></tr></thead>
      <tbody>${backBody}</tbody>
    </table>
    <table class="dc-mini dc-block">
      <colgroup><col style="width:22%"><col style="width:26%"><col style="width:15%"><col style="width:15%"><col style="width:22%"></colgroup>
      <thead><tr><th colspan="5" class="dc-mini-head">${WO} — ${esc(writtenOff.length)}</th></tr></thead>
      <thead><tr><th>${W('رقم التكت', 'Ticket No.')}</th><th>${W('الضيف', 'Guest')}</th><th class="dc-money">${W('المبلغ', 'Amount')}</th><th>${W('اللي شطبه', 'Written off by')}</th><th>${W('السبب', 'Reason')}</th></tr></thead>
      <tbody>${woBody}</tbody>
    </table>
    <div class="dc-notes dc-block">
      <div class="dc-notes-head">${W('ملاحظات', 'Notes')}</div>
      <div class="dc-notes-line"></div>
      <div class="dc-notes-line"></div>
    </div>
    <div class="dc-sign dc-block">
      <div class="dc-sign-box"><span>${W('توقيع البائع', 'Seller signature')}</span><i></i></div>
      <div class="dc-sign-box"><span>${W('توقيع المدير', 'Manager signature')}</span><i></i></div>
      <div class="dc-sign-box dc-cash"><span>${W('فرق الكاش', 'Cash difference')}</span><i></i></div>
    </div>
`;
  const buildPages = (chunks, { probe = false } = {}) => {
  const pages = [];
  chunks.forEach((chunk, i) => {
    const first = i === 0;
    const last = i === chunks.length - 1;
    const rowsHere = chunk.map((r) => rowList[live.indexOf(r)]);
    const rowsHtml = rowsHere.length
      ? rowsHere.join('')
      : `<tr><td colspan="10" class="dc-empty">${W('مفيش تكتات بالاسم ده في اليوم ده', 'No tickets under this name on this day')}</td></tr>`;
    const many = chunks.length > 1;
    pages.push(`<div class="dc-page">
      ${sheetFrame({
        centre,
        title: 'تقفيل اليوم',
        titleHtml: BI('تقفيل اليوم', 'Day Close'),
        subHtml: `<div class="sf-sub">${BI('البائع', 'Seller')}: ${esc(whoName || '—')}</div>`,
        dateLabel: dateLabel || '',
        printTime: printTime || '',
        form: formNo(centre, 'DC-01'),
        frameLang: ar ? 'ar' : 'en',
        pages: chunks.length + (chunks.length > 1 ? 1 : 0),
        pageNo: i + 1,
        extraClass: 'dc-flow',
        body: `${first ? `    <div class="dc-band">
      ${dcBox(sums.bookings || 0, 'booking')}
      ${dcBox(sums.guests || 0, 'guest')}
      ${dcBox((cancelled || []).length, 'cancel')}
      ${surplusBox}
      <div class="dc-box dc-box-money"><b>${dcFigs(sums.taken && sums.taken.length ? sums.taken : sums.paid, money1(0, sheetCur))}</b><span>${W('اتحصّل النهاردة', 'collected today')}</span></div>
      <div class="dc-box dc-box-money"><b>${dcFigs(sums.back, money1(0, sheetCur))}</b><span>${W('رجع للضيوف', 'went back to guests')}</span></div>
      <div class="dc-box dc-box-money"><b>${dcFigs(sums.wo, money1(0, sheetCur))}</b><span>${WO}</span></div>
      <div class="dc-box dc-box-money"><b>${dcFigs(sums.due, money1(0, sheetCur))}</b><span>${W('لسه ما اتدفعش', 'still owed')}</span></div>
    </div>
    ${noteLines(
      'الأرقام دي مش طرح بعض: التحصيل اللي دخل في اليوم ده على تكتات اليوم، والمرتجع اللي رجع للضيوف، والمشطوب اللي اتشطب، والباقي اللي لسه ما اتدفعش. الكاش هو السطر اللي تحت.',
      'These figures do not subtract into each other: what was collected on this day on this day\u2019s tickets, what went back to guests, what was written off from the balance, and what guests still owe. The drawer is below: cash in less cash out.',
    )}
    ${(() => {
      // Only when it explains something: a cancelled ticket that had money on it
      // is in Paid and not in the totals, and a man adding the column up would
      // otherwise find the paper wrong.
      const took = (cancelled || []).filter((r) => Number((r.cancelled && r.cancelled.moneyAmount) || 0) > 0);
      if (!took.length) return '';
      const by = new Map();
      for (const r of took) {
        const cur = (r.cancelled && r.cancelled.moneyCurrency) || r.currency || currency;
        by.set(cur, Math.round(((by.get(cur) || 0) + Number(r.cancelled.moneyAmount || 0)) * 100) / 100);
      }
      const figs = [...by.entries()].map(([cur, v]) => `<b dir="ltr">${esc(money1(v, cur))}</b>`).join(' + ');
      return noteLines(
        `تكتات ملغية: ${figs} اتاخد منها وهي في المدفوع. التكت الملغي مش بيع، فمش في الإجماليات.`,
        `Cancelled tickets: ${figs} was taken and is in Paid. A cancelled ticket is not a sale, so it is not in the totals.`,
      );
    })()}
` + cashLine + countLine + closeRecord + afterBlock : ''}
          ${live.length ? `<table class="dc-table">
            <colgroup>
              <col style="width:14%"><col style="width:14.5%"><col style="width:11.5%"><col style="width:10.5%"><col style="width:10.5%">
              <col style="width:4.5%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:8.5%"><col style="width:9%">
            </colgroup>
      <thead><tr>
        <th>${W('رقم التكت', 'Ticket No.')}</th><th>${W('الضيف', 'Guest')}</th><th>${W('الرحلة', 'Trip')}</th><th>${W('المركب', 'Boat')}</th><th>${W('الفندق / الأوضة', 'Hotel / Room')}</th>
        <th class="dc-num">${W('أفراد', 'Pax')}</th><th class="dc-money">${W('السعر', 'Total')}</th><th class="dc-money">${W('المدفوع', 'Paid')}</th><th class="dc-money">${W('الباقي', 'Balance')}</th><th class="dc-method">${W('دفع بـ', 'Paid by')}</th>
      </tr></thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              ${many ? dcBand(chunk, `${W('إجمالي الصفحة دي', 'This page')} — ${tickets(chunk.length)}`, 'dc-page-total') : ''}
              ${last ? dcBand(live, `${W('الإجمالي وقت التقفيل', 'Total at the close')} — ${tickets(live.length)}`, 'dc-day-total') : ''}
            </tfoot>
          </table>` : ''}
          ${!probe && !many && last ? paperwork : ''}
          ${last ? defsFoot(W) : ''}`,
      })}
    </div>`);
  });
  if (chunks.length > 1) {
    pages.push(`<div class="dc-page">
      ${sheetFrame({
        centre,
        title: 'تقفيل اليوم',
        titleHtml: BI('تقفيل اليوم', 'Day Close'),
        subHtml: `<div class="sf-sub">${BI('البائع', 'Seller')}: ${esc(whoName || '—')}</div>`,
        dateLabel: dateLabel || '',
        printTime: printTime || '',
        form: formNo(centre, 'DC-01'),
        frameLang: ar ? 'ar' : 'en',
        pages: chunks.length + 1,
        pageNo: chunks.length + 1,
        extraClass: 'dc-flow',
        body: paperwork,
      })}
    </div>`);
  }
  return pages.join('');
  };
  const opts = { page: 'page-dc', paper: 'portrait', dir: ar ? 'rtl' : 'ltr' };
  if (live.length < 2) {
    printDoc(buildPages(live.length ? [live] : [[]]), opts);
    return;
  }
  printDoc(buildPages([live], { probe: true }), {
    ...opts,
    after: (area) => {
      const packed = packByHeightFit(area, {
        pageSel: '.dc-page',
        tableSel: 'table.dc-table',
        landscape: false,
        // Measured with the sheet builder the print itself uses: a probe build
        // without the band and the foot measured shorter than the paper it was
        // measuring, and a day that overran stayed on one page.
        rebuild: (pages) => buildPages(pages.map((pageRows) => pageRows.map((i) => live[i]))),
      });
      // The measured split is the answer, one page or ten: the sheet builder adds
      // the paperwork page by itself when the whole day fits on one, so a day of
      // fifteen tickets that overran the paper was the one case that fell through
      // here and printed a single page taller than the sheet.
      if (!packed || !packed.length) {
        area.innerHTML = buildPages([live]);
        return;
      }
      area.innerHTML = buildPages(packed.map((pageRows) => pageRows.map((i) => live[i])));
    },
  });
}

// --- the ticket as an A4 sheet ----------------------------------------

// A passport that has run out, or runs out inside six months, is marked on the
// guest's own ticket as well as on the boat list: the paper he carries is the
// one that gets checked at the gangway.
function ticketExpiryTag(b) {
  const all = [
    { passportExpiry: b && b.passportExpiry },
    ...(b && Array.isArray(b.guests) ? b.guests : []),
    ...(b && Array.isArray(b.infantGuests) ? b.infantGuests : []),
  ].filter(Boolean);
  const tags = all.map((g) => expiryTag(g, b && b.tripDate)).filter(Boolean);
  if (tags.some((x) => x.includes('EXPIRED'))) return ' <span class="u18">PASSPORT EXPIRED</span>';
  if (tags.length) return ' <span class="u18">PASSPORT &lt; 6M</span>';
  return '';
}

// The handover slip: cash leaves the seller's hand and lands with a person, and
// this is the paper that says so. The money never goes to a «drawer» — it goes
// to the person named on the slip, with their role, and that person signs it.
// One slip per handover: a seller who hands over twice in a day gets two.
//
// One paper in two languages: every line carries its Arabic and its English, so
// the sheet is the same sheet whoever prints it and nothing has to be chosen
// before printing. The Arabic leads and the English sits under it in the
// quieter type; the figures and the serials stay Latin either way.
export function handoverSlipHtml({
  centre = {},
  date = '',
  dateLabel = '',
  printTime = '',
  trip = '',
  boat = '',
  sellerName = '',
  receiverName = '',
  receiverRole = '',
  tickets = [],
  totals = [],
} = {}) {
  const B = (ar, en) => `${ar} <i class="hs-en">${en}</i>`;
  const money1 = (v, cur) => moneyEn(v, cur);
  // The date is written by the sheet, in the sheet's own language. A caller
  // that has only a string can still pass it.
  const dateText = date ? paperDate(date) : dateLabel;
  // The slip IS the handover: every ticket on it is handed by definition, and a
  // ticket whose money is not being handed does not belong on the sheet. So the
  // rows are the handed ones and the total is their sum, computed here and never
  // passed in — the paper can then never say one figure and list another.
  const handed = tickets.filter((t) => t.handed !== false);
  const byCur = new Map();
  for (const t of handed) {
    const cur = t.cur || 'EUR';
    byCur.set(cur, Math.round(((byCur.get(cur) || 0) + Number(t.amount || 0)) * 100) / 100);
  }
  const curList = [...byCur.entries()].map(([cur, total]) => ({ cur, total }));
  const shown = curList.length ? curList : totals;
  const curLine = shown.length
    ? shown.map((r) => `<span class="hs-cur" dir="ltr">${esc(money1(r.total, r.cur))}</span>`).join('')
    : `<span class="hs-cur" dir="ltr">${esc(money1(0, 'EUR'))}</span>`;
  const rows = handed.length
    ? handed
        .map(
          (t) => `<tr>
        <td class="hs-ser" dir="ltr">${esc(padSerial(t.serial) || '—')}</td>
        <td class="hs-guest">${esc(paperName(t.guest) || '—')}</td>
        <td class="hs-money" dir="ltr">${esc(money1(t.amount, t.cur || 'EUR'))}</td>
        <td class="hs-flag">${B('اتسلّم', 'handed')}</td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="4" class="hs-empty">${B('مفيش تكتات على الورقة دي', 'No tickets on this slip')}</td></tr>`;
  const field = (label, value, cls = '') =>
    `<div class="hs-f${cls ? ' ' + cls : ''}"><span>${label}</span><b dir="auto">${esc(value || '—')}</b></div>`;
  const body = `
    <div class="hs-info">
      ${field(B('التاريخ', 'Date'), dateText)}
      ${field(B('الرحلة', 'Trip'), trip)}
      ${field(B('المركب', 'Boat'), boat)}
      ${field(B('السيلر', 'Seller'), sellerName)}
      ${field(B('عدد التكتات', 'Tickets'), String(handed.length))}
      ${field(B('المستلم', 'Received by'), receiverName + (receiverRole ? ' — ' + receiverRole : ''))}
    </div>
    <div class="hs-total">
      <span>${B('المبلغ المسلَّم', 'Amount handed over')}</span>
      <div class="hs-curs">${curLine}</div>
    </div>
    <table class="hs-table">
      <thead><tr>
        <th class="hs-ser">${B('السيريال', 'Serial')}</th>
        <th class="hs-guest">${B('الضيف', 'Guest')}</th>
        <th class="hs-money">${B('المبلغ', 'Amount')}</th>
        <th class="hs-flag">${B('الحالة', 'Status')}</th>
      </tr></thead>
      <tbody>${rows}${Array.from({ length: Math.max(0, 12 - handed.length) }, () => '<tr class="hs-blank"><td></td><td></td><td></td><td></td></tr>').join('')}</tbody>
    </table>
    <div class="hs-hand">
      <div class="hs-hand-line"><span>سلّمت لـ</span><b dir="auto">الشخص المذكور فوق</b></div>
      <div class="hs-hand-en">Handed to the person named above.</div>
      <div class="hs-hand-note">المبلغ اللي فوق اتسلّم للشخص المكتوب فوق، وهو اللي بيوقّع تحت.</div>
      <div class="hs-hand-en">The amount above was handed to the person named above, who signs below.</div>
    </div>
    <div class="hs-sign">
      <div class="hs-sign-box"><span>${B('السيلر', 'Seller')}</span><div class="hs-sign-line"></div><b dir="auto">${esc(sellerName || '')}</b></div>
      <div class="hs-sign-box"><span>${B('المستلم', 'Received by')}</span><div class="hs-sign-line"></div><b dir="auto">${esc(receiverName || '')}${receiverRole ? ` — ${esc(receiverRole)}` : ''}</b></div>
    </div>`;
  const sheet = sheetFrame({
    centre,
    title: 'ورقة تسليم نقدية',
    sub: 'Cash Handover Slip',
    dateLabel: '',
    printTime,
    form: 'HO-01',
    rev: '01',
    body,
    pages: 1,
    pageNo: 1,
    extraClass: 'hs-sheet',
    frameLang: 'ar',
  });
  return `<div class="hs-dir" dir="rtl">${sheet}</div>`;
}

export function printHandoverSlip(opts = {}) {
  // A portrait A4 like the app's other papers, printed through the same path so
  // it gets the same page rule, the same measurement and the same cleanup.
  usePaperLang('ar');
  printDoc(handoverSlipHtml(opts), { page: 'page-ho', paper: 'portrait', dir: 'rtl' });
}

// Every slip of a day in one job: one page each, the same paper repeated, so the
// office prints the day's handovers with one button instead of five dialogs.
export function printHandoverSlips(list = []) {
  const slips = (list || []).filter(Boolean);
  if (!slips.length) return;
  usePaperLang('ar');
  const pages = slips.map((o) => `<div class="hs-page">${handoverSlipHtml(o)}</div>`).join('');
  printDoc(pages, { page: 'page-ho', paper: 'portrait', dir: 'rtl' });
}

export function printTicketPlaceholder({ centre, b, currency, lang = '' }) {
  // The paper ticket follows the language picked on the print action: English
  // unless the desk asked for Arabic, because the guest's copy is the guest's.
  usePaperLang(lang);
  const ar = arNow(lang);
  const L = ar
    ? {
        name: 'الضيف', guests: 'الضيوف', trip: 'الرحلة', boat: 'المركب', date: 'التاريخ', time: 'الوقت',
        room: 'الأوضة', hotel: 'الفندق', adults: 'أفراد', infants: 'رضّع', seller: 'السيلر', price: 'السعر',
        paid: 'المدفوع', balance: 'الباقي', overpaid: 'زيادة', dive: 'غوص', snorkel: 'سنركل', cut: 'قص',
      }
    : {
        name: 'Name', guests: 'Guests', trip: 'Trip', boat: 'Boat', date: 'Date', time: 'Time',
        room: 'Room', hotel: 'Hotel', adults: 'Pax', infants: 'Inf', seller: 'Seller', price: 'Price',
        paid: 'Paid', balance: 'Balance', overpaid: 'Overpaid', dive: 'DIVE', snorkel: 'SNORKEL', cut: 'CUT',
      };
  const hasMoney = b.price != null && b.price !== '';
  const overpaid = hasMoney ? Math.max(0, Math.round((Number(b.amountPaid || 0) - Number(b.price || 0)) * 100) / 100) : 0;
  const due = hasMoney ? Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100) : null;
  // The money is written the Latin way on both tickets: the currency code and
  // Latin figures, so a figure is read the same way on either language.
  const ticketCur = String(b.currency || '').trim() || String(currency || '').trim() || 'EUR';
  const cash = (v) => (v == null || v === '' ? '—' : moneyEn(v, ticketCur));
  const party = partyOf(b);
  // Two tickets on one sheet, cut down the middle: the guest takes one and the
  // office keeps the other, and each carries its own QR so either can be
  // scanned at the gangway without the pair being torn apart first.
  const card = `
    <div class="print-ticket-card">
      <div class="print-ticket-head">
        ${brandHead(centre)}
        <div class="print-ticket-badge">${b.snorkelOnly ? L.snorkel : L.dive}</div>
      </div>
      ${contactLine(centre) ? `<div class="print-ticket-contact">${contactLine(centre)}</div>` : ''}
      <div class="print-ticket-grid">
        <div><span>${party.length > 1 ? `${L.guests} (${party.length})` : L.name}</span><b>${esc(party.map(fullName).filter(Boolean).join(' · '))}${ticketExpiryTag(b)}</b></div>
        <div><span>${L.trip}</span><b>${esc(b.tripName)}</b></div>
        <div><span>${L.boat}</span>${boatField(b.boatName)}</div>
        <div><span>${L.date}</span><b>${esc(paperDate(b.tripDate))}</b></div>
        <div><span>${L.time}</span><b>${esc(b.tripTime ? timeText(b.tripTime, b.slot) : '—')}</b></div>
        <div><span>${L.room}</span><b>${esc(b.room)}</b></div>
        <div><span>${L.hotel}</span><b>${esc(b.hotel || '—')}</b></div>
        <div><span>${L.adults}</span><b>${esc(b.pax || 1)}</b></div>
        <div><span>${L.infants}</span><b>${esc(b.infants || 0)}</b></div>
        <div><span>${L.seller}</span><b>${esc(b.sellerName || '')}</b></div>
      </div>
      <div class="print-ticket-qr">
        ${b.serial ? `<div class="print-ticket-bar" dir="ltr">${barcodeSvg(padSerial(b.serial))}</div>` : ''}
        <div class="print-ticket-money">
          <div class="ptm-row"><span>${L.price}</span><b>${esc(cash(hasMoney ? b.price : null))}</b></div>
          <div class="ptm-row"><span>${L.paid}</span><b>${esc(cash(hasMoney ? b.amountPaid : null))}</b></div>
          <div class="ptm-row due"><span>${L.balance}</span><b>${esc(cash(due))}</b></div>
          ${overpaid > 0 ? `<div class="ptm-row"><span>${L.overpaid}</span><b>${esc(cash(overpaid))}</b></div>` : ''}
          <div class="print-ticket-serial" dir="ltr">${esc(padSerial(b.serial))}</div>
        </div>
      </div>
      <div class="print-ticket-foot">Powered by Octode</div>
    </div>`;
  printDoc(
    `<div class="ticket-pair"${ar ? ' dir="rtl"' : ''}>${card}<div class="ticket-cut"><span>${L.cut}</span></div>${card}</div>`,
    { dir: ar ? 'rtl' : 'ltr', page: 'page-ticket-pair' },
  );
}

// --- the guest ticket is English, and only English ------------------------
//
// The ticket travels to a guest who may speak anything, and a slip carrying
// three languages at once reads like a form, not like a ticket. English is the
// one language every desk and every guest can act on, and it is the rule the
// centre has kept since 16 December: English on screen, on WhatsApp and in
// print. No Arabic, no German.
const TICKET_TEXT = {
  name: 'Guest',
  guests: 'Guests',
  trip: 'Trip',
  boat: 'Boat',
  date: 'Date',
  room: 'Room',
  hotel: 'Hotel',
  pax: 'Pax',
  price: 'Price',
  paid: 'Paid',
  due: 'Balance',
  dive: 'DIVING',
  snorkel: 'SNORKEL',
};

// The party on a ticket, guest 1 first. A booking with no guests array is one
// guest, which is every ticket written before the party existed.
function partyOf(b) {
  const own = { firstName: (b && b.firstName) || '', lastName: (b && b.lastName) || '' };
  const extra = (Array.isArray(b && b.guests) ? b.guests : []).filter((g) => g && (g.firstName || g.lastName));
  // An infant is a person on the boat and on the guest's copy. Leaving them out
  // printed "Guests (2)" for a ticket the screen counted as three.
  const infants = (Array.isArray(b && b.infantGuests) ? b.infantGuests : []).filter((g) => g && (g.firstName || g.lastName));
  return [own, ...extra, ...infants];
}

function fullName(g) {
  return [g && g.firstName, g && g.lastName]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');
}

// Under 18 on the trip date: a parent or guardian must sign. A flag, not a block.
export function isMinor(b) {
  const age = ageAt(b && b.dob, (b && b.tripDate) || todayLocal());
  return age !== '' && Number(age) < 18;
}

// A passport that has run out, or runs out within six months of the trip, is
// marked on the boat list: it is the one thing at a checkpoint that stops a
// guest, and it was being printed as a plain date nobody compares.
function expiryTag(r, tripDate) {
  const e = String((r && r.passportExpiry) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(tripDate || '')) ? String(tripDate) : todayLocal();
  if (e < day) return '<span class="u18">EXPIRED</span>';
  const d = new Date(day);
  d.setMonth(d.getMonth() + 6);
  const soon = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return e < soon ? '<span class="u18">EXP 6M</span>' : '';
}

const minorTag = '<span class="u18">U18</span> ';

// --- the ticket image for the customer --------------------------------

// The centre's logo, loaded once and cached for the canvas.
let logoPromise = null;
export function loadLogo(src) {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
  return logoPromise;
}

// The ticket picture, drawn to his own reference: one continuous card with the
// tear notches cut into its edges at every dashed rule, the money and the
// barcode in the same last section, and the page behind it finished with the
// wave, the sailboat and the fish. It is a phone screen, not a cropped card.
export async function ticketCanvas(b, centre) {
  const logo = centre.logo ? await loadLogo(centre.logo) : null;
  const snorkel = !!b.snorkelOnly;
  const kindWord = snorkel ? 'Snorkel' : 'Dive';
  const heads = Number(b.pax || 1) || 1;
  const party = snorkel ? (heads === 1 ? 'guest' : 'guests') : (heads === 1 ? 'diver' : 'divers');
  const cur = b.currency || 'EUR';
  const paid = Number(b.amountPaid || 0);
  const price = Number(b.price || 0);
  const balance = Math.max(0, Math.round((price - paid) * 100) / 100);
  const name = stripEmoji(`${b.firstName || ''} ${b.lastName || ''}`.trim());
  const value = (v) => {
    const t = v == null ? '' : String(v).trim();
    return t && t !== '\u2014' ? t : '';
  };
  const divesWord = (n) => (String(n) === '1' ? '1 dive' : `${n} dives`);
  const divers = [];
  if (!snorkel) {
    if (value(b.certLevel) || value(b.certOrg) || value(b.lastDiveDate) || value(b.loggedDives)) divers.push({ name, level: value(b.certLevel), org: value(b.certOrg), dives: value(b.loggedDives), last: value(b.lastDiveDate) });
    for (const g of Array.isArray(b.guests) ? b.guests : []) {
      const nm = `${(g && g.firstName) || ''} ${(g && g.lastName) || ''}`.trim();
      if (!nm || nm === name) continue;
      if (g.paxType === 'child' || g.paxType === 'infant') continue;
      divers.push({ name: stripEmoji(nm), level: value(g.certLevel), org: value(g.certOrg), dives: value(g.loggedDives), last: value(g.lastDiveDate) });
    }
  }
  const grid = [
    ['Boat', value(b.boatName)],
    ['Date', b.tripDate ? longDate(b.tripDate) : ''],
    ['Time', b.tripTime ? timeText(b.tripTime, b.slot) : ''],
    ['Seller', value(b.sellerName)],
    ['Hotel', value(b.hotel)],
    ['Room', value(b.room)],
  ].filter(([, v]) => v);

  // One screen, one size: the picture is what the guest opens on a phone.
  const W = 900;
  const WAVE_H = 170;
  const M = 46;              // the card's distance from the page edge
  const P = 34;              // the card's own padding
  const CW = W - M * 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = 200; // the real height is known once the card is measured
  const x = c.getContext('2d');
  const font = (weight, size) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const BG = '#06182c';
  const CARD = '#0d2b47';
  const LINE = '#17395a';
  const MUTED = '#93b0c6';
  const AMBER = '#e9b94a';
  const TEXT = '#eaf4fb';
  const round = (x0, y0, w, h, r, fill, stroke) => {
    x.beginPath();
    x.moveTo(x0 + r, y0);
    x.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
    x.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
    x.arcTo(x0, y0 + h, x0, y0, r);
    x.arcTo(x0, y0, x0 + w, y0, r);
    x.closePath();
    if (fill) {
      x.fillStyle = fill;
      x.fill();
    }
    if (stroke) {
      x.strokeStyle = stroke;
      x.lineWidth = 2;
      x.stroke();
    }
  };
  const fit = (text, weight, size, maxW, floor = 18) => {
    let s = size;
    x.font = font(weight, s);
    while (s > floor && x.measureText(text).width > maxW) {
      s -= 2;
      x.font = font(weight, s);
    }
    return s;
  };

  // ── measure the card first, so the notches land on the rules they belong to
  const headH = 118;
  const serialH = 78;
  const nameH = 86;
  const routeH = 96;
  // Each section's height is the sum of the steps the drawing code below
  // actually takes, so a section can never end before its own content.
  const gridRows = Math.ceil(grid.length / 2);
  const gridH = (gridRows - 1) * 74 + 78;
  // serialH twice: the band is opened before the serial is drawn and closed
  // after it, exactly as the drawing code below walks it.
  const sec1H = P + headH + serialH * 2 + nameH + routeH + gridH + P;
  const diverRowH = 90;
  const sec2H = divers.length ? P + 8 + 34 + divers.length * diverRowH + 14 : 0;
  const barPlateH = 128;
  const sec3H = P + 4 + 92 + barPlateH + 40 + 40;
  const cardH = sec1H + sec2H + sec3H;
  const cardTop = 40;
  const cardBottom = cardTop + cardH;

  // ── the page ─────────────────────────────────────────────────────────────
  const H = cardBottom + 44 + WAVE_H;
  c.height = H;
  x.fillStyle = BG;
  x.fillRect(0, 0, W, H);


  round(M, cardTop, CW, cardH, 30, CARD, LINE);

  // A dashed rule with the two half-circle tears cut into the card's edges.
  const tear = (yy) => {
    x.strokeStyle = LINE;
    x.lineWidth = 2;
    x.setLineDash([8, 8]);
    x.beginPath();
    x.moveTo(M + 20, yy);
    x.lineTo(M + CW - 20, yy);
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = BG;
    for (const cx of [M, M + CW]) {
      x.beginPath();
      x.arc(cx, yy, 15, 0, Math.PI * 2);
      x.fill();
    }
  };

  let y = cardTop;
  let cy = y + P;

  // ── header: the mark and the centre's own name ───────────────────────────
  let logoRight = M + P;
  const box = 74;
  if (logo) {
    const ratio = Math.min(240 / logo.width, box / logo.height);
    const lw = logo.width * ratio;
    const lh = logo.height * ratio;
    x.drawImage(logo, M + P, cy + (box - lh) / 2, lw, lh);
    logoRight = M + P + lw;
  } else {
    round(M + P, cy, box, box, 16, '#12304c', 'rgba(233,185,74,.55)');
    const letter = (String(centre.name || '').trim().match(/[\p{L}\p{N}]/u) || ['O'])[0].toUpperCase();
    x.fillStyle = AMBER;
    x.font = font('bold', 38);
    x.textAlign = 'center';
    x.fillText(letter, M + P + box / 2, cy + box / 2 + 13);
    x.textAlign = 'left';
    logoRight = M + P + box;
  }
  const centreName = String(centre.name || '').trim();
  const nameX = logoRight + 22;
  if (centreName) {
    fit(centreName, 'bold', 40, W - M - P - nameX, 22);
    x.fillStyle = '#ffffff';
    x.fillText(centreName, nameX, cy + 36);
  }
  x.fillStyle = MUTED;
  x.font = font('normal', 21);
  x.fillText('Sea trip ticket', nameX, cy + 68);
  cy += headH;
  tear(cy);
  cy += serialH;

  // ── the serial and the party ─────────────────────────────────────────────
  const serialTxt = padSerial(b.serial || '');
  x.fillStyle = MUTED;
  x.font = font('normal', 25);
  x.fillText(serialTxt, M + P, cy + 22);
  // The pill counts the party only: the word Dive is on the route row, and a
  // ticket that says it twice says it in two places that can disagree.
  const pillTxt = `${heads} ${party}`;
  x.font = font('bold', 23);
  const pillW = x.measureText(pillTxt).width + 38;
  round(M + CW - P - pillW, cy - 12, pillW, 44, 22, '#0f3252', '#1d4363');
  x.fillStyle = '#19c3d2';
  x.textAlign = 'center';
  x.fillText(pillTxt, M + CW - P - pillW / 2, cy + 18);
  x.textAlign = 'left';
  cy += serialH;

  // ── the guest's name, the biggest thing on the card ──────────────────────
  const ns = fit(name || '—', 'bold', 56, CW - P * 2, 28);
  x.fillStyle = '#ffffff';
  x.font = font('bold', ns);
  x.fillText(name || '—', M + P, cy + 46);
  cy += nameH;

  // ── the route: HRG, the trip word, SEA ───────────────────────────────────
  const midX = M + CW / 2;
  const routeY = cy + 34;
  x.fillStyle = '#ffffff';
  x.font = font('bold', 33);
  x.textAlign = 'left';
  x.fillText('HRG', M + P, routeY);
  x.fillStyle = MUTED;
  x.font = font('normal', 19);
  x.fillText('Hurghada', M + P, routeY + 25);
  x.textAlign = 'right';
  x.fillStyle = '#ffffff';
  x.font = font('bold', 33);
  x.fillText('SEA', M + CW - P, routeY);
  x.fillStyle = MUTED;
  x.font = font('normal', 19);
  x.fillText('Red Sea', M + CW - P, routeY + 25);
  x.textAlign = 'center';
  x.font = font('bold', 27);
  const kindW = x.measureText(kindWord).width;
  x.fillStyle = AMBER;
  x.fillText(kindWord, midX, routeY + 6);
  x.strokeStyle = '#2a4f70';
  x.lineWidth = 2;
  x.setLineDash([2, 7]);
  x.beginPath();
  x.moveTo(M + P + 86, routeY - 4);
  x.lineTo(midX - kindW / 2 - 12, routeY - 4);
  x.moveTo(midX + kindW / 2 + 12, routeY - 4);
  x.lineTo(M + CW - P - 86, routeY - 4);
  x.stroke();
  x.setLineDash([]);
  x.textAlign = 'left';
  cy += routeH;

  // ── Boat | Date, Time | Seller, Hotel | Room ─────────────────────────────
  const colW = (CW - P * 2) / 2;
  grid.forEach(([k, v], i) => {
    const gx = M + P + (i % 2) * colW;
    const gy = cy + Math.floor(i / 2) * 74;
    x.textAlign = 'left';
    x.fillStyle = MUTED;
    x.font = font('normal', 19);
    x.fillText(k, gx, gy + 18);
    const vs = fit(String(v), 'bold', 29, colW - 12, 17);
    x.fillStyle = TEXT;
    x.font = font('bold', vs);
    x.fillText(String(v), gx, gy + 50);
  });
  cy = cardTop + sec1H;

  // ── DIVERS, with a hairline between one diver and the next ───────────────
  if (divers.length) {
    tear(cy);
    cy += P + 8;
    x.fillStyle = MUTED;
    x.font = font('bold', 19);
    x.fillText('DIVERS', M + P, cy + 8);
    cy += 34;
    divers.forEach((d, i) => {
      if (i) {
        x.strokeStyle = '#16344f';
        x.lineWidth = 1.5;
        x.beginPath();
        x.moveTo(M + P, cy - 16);
        x.lineTo(M + CW - P, cy - 16);
        x.stroke();
      }
      const ds = fit(d.name, 'bold', 29, CW - P * 2, 18);
      x.fillStyle = '#ffffff';
      x.font = font('bold', ds);
      x.fillText(d.name, M + P, cy + 16);
      const bits = [];
      if (d.level) bits.push(d.level);
      if (d.org) bits.push(d.org);
      if (d.dives) bits.push(divesWord(d.dives));
      if (d.last) bits.push(`last dive ${shortDate(d.last)}`);
      if (bits.length) {
        const line = bits.join(' \u00b7 ');
        const ls = fit(line, 'normal', 21, CW - P * 2, 15);
        x.fillStyle = AMBER;
        x.font = font('normal', ls);
        x.fillText(line, M + P, cy + 44);
      }
      cy += diverRowH + 12;
    });
    cy = cardTop + sec1H + sec2H;
  }

  // ── the last section: the money across one row, then the barcode ─────────
  tear(cy);
  cy += P + 4;
  const money = (v) => moneyEn(v, cur);
  const figs = [
    ['Price', moneyP(price), TEXT, 'left'],
    ['Paid', moneyP(paid), TEXT, 'center'],
    ['Balance', moneyP(balance), AMBER, 'right'],
  ];
  const third = CW / 3;
  figs.forEach(([k, v, col, align], i) => {
    const cx = M + third * i + (align === 'left' ? P : align === 'right' ? third - P : third / 2);
    x.textAlign = align;
    x.fillStyle = MUTED;
    x.font = font('normal', 19);
    x.fillText(k, cx, cy + 16);
    x.fillStyle = col;
    x.font = font('bold', 32);
    x.fillText(v, cx, cy + 54);
  });
  x.textAlign = 'left';
  cy += 92;
  if (serialTxt) {
    round(M + P, cy, CW - P * 2, barPlateH, 16, '#ffffff');
    drawBarcode(x, serialTxt, M + P + 26, cy + 20, barPlateH - 40, CW - P * 2 - 52);
  }
  cy += barPlateH + 40;
  x.textAlign = 'center';
  x.fillStyle = MUTED;
  x.font = font('normal', 23);
  x.fillText('Show at boarding', W / 2, cy);
  x.textAlign = 'left';

  // ── under the card, only the product's name ──────────────────────────────
  x.textAlign = 'center';
  x.fillStyle = '#6f92a3';
  x.font = font('normal', 20);
  x.fillText('Octode', W / 2, cardBottom + 44);

  // ── the page's foot: the wave, the sailboat and the fish ─────────────────
  drawSeabed(x, W, H, { deep: '#04121f', mid: '#0b2237', top: '#12304c', sail: AMBER, fish: '#19c3d2' });
  x.textAlign = 'left';
  return c;
}

// The wave that closes the page: two bands of water, a small sailboat riding
// the crest and a fish under it, drawn rather than pasted so the picture holds
// at any size.
function drawSeabed(ctx, W, H, col) {
  const top = H - 170;
  const crest = (i) => top + 40 + Math.sin((i / W) * Math.PI * 2.4) * 20;
  ctx.fillStyle = col.mid;
  ctx.beginPath();
  ctx.moveTo(0, crest(0));
  for (let i = 0; i <= W; i += 8) ctx.lineTo(i, crest(i));
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = col.deep;
  ctx.beginPath();
  ctx.moveTo(0, top + 96);
  for (let i = 0; i <= W; i += 8) ctx.lineTo(i, top + 96 + Math.sin((i / W) * Math.PI * 2.1 + 1.6) * 14);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  // the boat, riding the first crest
  const bx = W * 0.72;
  const by = crest(bx) - 2;
  ctx.fillStyle = col.sail;
  ctx.beginPath();
  ctx.moveTo(bx, by - 58);
  ctx.lineTo(bx, by - 4);
  ctx.lineTo(bx - 30, by - 4);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx + 6, by - 52);
  ctx.lineTo(bx + 6, by - 4);
  ctx.lineTo(bx + 34, by - 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = col.sail;
  ctx.beginPath();
  ctx.moveTo(bx - 44, by);
  ctx.lineTo(bx + 44, by);
  ctx.lineTo(bx + 30, by + 20);
  ctx.lineTo(bx - 30, by + 20);
  ctx.closePath();
  ctx.fill();
  // the fish
  const fx = W * 0.22;
  const fy = H - 44;
  ctx.fillStyle = col.fish;
  ctx.beginPath();
  ctx.ellipse(fx, fy, 26, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(fx - 24, fy);
  ctx.lineTo(fx - 44, fy - 13);
  ctx.lineTo(fx - 44, fy + 13);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = col.deep;
  ctx.beginPath();
  ctx.arc(fx + 12, fy - 4, 3, 0, Math.PI * 2);
  ctx.fill();
}

// The Code 39 bars, drawn straight onto the canvas: the same encoding the
// paper prints, so the desk's reader sees one pattern whatever it is holding.
function drawBarcode(ctx, text, x0, y0, height, maxWidth) {
  const raw = String(text || '').toUpperCase().replace(/[^0-9A-Z\-. ]/g, '').trim();
  if (!raw) return;
  const chars = ('*' + raw + '*').split('').filter((ch) => CODE39[ch]);
  let units = 0;
  for (const ch of chars) for (const p of CODE39[ch]) units += p === '1' ? 2.6 : 1;
  units += chars.length; // one gap after each character
  // The last gap is counted but never drawn, so the bars end exactly at the
  // plate's edge.
  const unit = Math.max(0.8, maxWidth / Math.max(1, units - 1));
  const wide = unit * 2.6;
  let x = x0;
  ctx.fillStyle = '#0b1220';
  for (const ch of chars) {
    const pat = CODE39[ch];
    for (let i = 0; i < 9; i++) {
      const w = pat[i] === '1' ? wide : unit;
      if (i % 2 === 0) ctx.fillRect(x, y0, w, height);
      x += w;
    }
    x += unit;
  }
}

// The picture the guest gets, drawn once. What happens to it is the screen's
// call: it is saved to the phone and WhatsApp opens on the guest's own chat, or
// it goes to the share sheet when there is no number to open.
export async function ticketFile(b, centre) {
  const canvas = await ticketCanvas(b, centre);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  const filename = `ticket-${b.serial}.png`;
  return { blob, filename, file: new File([blob], filename, { type: 'image/png' }) };
}

// The picture on the phone's own storage, so he can attach it in the chat
// WhatsApp just opened. Returns whether the save was handed to the browser.
export function saveTicketFile({ blob, filename }) {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
    return true;
  } catch (e) {
    return false;
  }
}

// The share sheet: the one route where the picture itself travels with the tap,
// and the seller picks the chat inside WhatsApp.
export async function shareTicket(b, centre, opts = {}) {
  const caption = String(opts.caption || '');
  const { blob, file } = await ticketFile(b, centre);
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: caption, title: `Ticket ${b.serial}` });
      return 'shared';
    } catch (e) {
      // The seller closed the sheet: nothing was sent, and nothing should be
      // saved behind his back either.
      if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) return 'cancelled';
    }
  }
  // No file sharing on this phone (a desktop browser, or an old WebView): the
  // picture is saved to the phone and WhatsApp opens on the guest's chat with
  // the same words, so the seller only has to attach the file it just saved.
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ticket-${b.serial}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return { how: 'saved', caption, filename: `ticket-${b.serial}.png` };
}
