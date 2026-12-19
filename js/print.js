// Printable documents.
//
// Two of them are Youssef's own paper forms, reproduced column for column and
// word for word from the .docx he sent:
//   SW-DS-01  Daily Boat Sheet — Pick-up / Boats / Payments
//   SW-BL-01  Boat List / Bootsliste — Snorkeling Trip
// Plus the manager's sales report and the customer ticket image.
//
// Everything prints black on white, on A4, in the orientation its own paper
// wants: the ticket and the day sheet are portrait, the boat list and the sales
// report are landscape. The two @page rules live in index.html and this file
// switches on the one that matches the sheet, so the dialog opens on A4 in the
// right direction by itself and nothing has to be changed by hand. The medical
// declaration is not printed from here at all: the guests sign the centre's own
// paper, and the app keeps only what the seller typed in the guest's notes.

import { esc, money, fmtDate } from './ui.js';
import { qrSvg, qrMatrix, ticketPayload } from './qr.js';
import { boatPair } from './seed-boats.js';
import { iso3 } from './iso.js';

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
  const portrait = document.getElementById('pg-portrait');
  const land = document.getElementById('pg-landscape');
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

async function printDoc(inner, { landscape = false, page = '', paper = 'portrait', dir = '' } = {}) {
  clearPrintArea();
  const area = document.createElement('div');
  area.id = 'print-area';
  area.className = (landscape ? 'a4 landscape' : 'a4') + (page ? ' ' + page : '');
  // A sheet that is written in English is laid out left to right even when the
  // app around it is Arabic: the guest holding the paper reads it, not the app.
  if (dir) area.setAttribute('dir', dir);
  // The page rule for this sheet is switched on before the print starts, and
  // the class on the sheet is what the stylesheet measures it by.
  setPaper(landscape);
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
      el.style.fontSize = (el.tagName === 'TH' ? (el.closest('.bl-grid') ? 8.5 : 6.4) : 10.4) + 'px';
    });
  }
  // The header's mark is swapped for the decoded copy here, after the sheet
  // exists: a sheet built a moment ago may still carry the file path.
  await printLogoReady.catch(() => {});
  if (printLogoData) {
    area.querySelectorAll('img.doc-logo').forEach((img) => {
      if (!String(img.getAttribute('src') || '').startsWith('data:')) img.src = printLogoData;
    });
  }
  await Promise.all([...area.querySelectorAll('img')].map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
  fitBoats(area);
  fitCells(area, hidden);
  if (hidden) area.classList.remove('probe');
  const keep = window.__keepPrint === true;
  const cleanup = () => {
    if (keep) return; // inspection hook: leave the print layout in place
    document.body.classList.remove('printing');
    area.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  // Kept for the browser's own Print menu: a print started there never calls
  // this function, and without the sheet on the page it would print the screen
  // instead. Rebuilt only while it is the thing he just printed.
  lastSheet = { inner, opts: { landscape, page, paper, dir }, at: Date.now() };
  window.print();
  setTimeout(cleanup, 1500);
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
}
// A boat name for a printed field. A boat has one name now, so the field
// prints exactly what he typed and nothing rides on a second line.
function boatField(name) {
  return `<b class="bfit">${esc(String(name || ''))}</b>`;
}

// The mark on the paper, inlined. A phone that starts printing before the file
// has decoded draws the header without it — his Boat List came out with the
// words «Scuba World» and no whale — so the file is read once, turned into a
// data URI, and decoded before any sheet is drawn.
let printLogoData = '';
const printLogoReady = (async () => {
  try {
    const r = await fetch('assets/logo-print.png', { cache: 'force-cache' });
    const blob = await r.blob();
    printLogoData = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ''));
      fr.onerror = rej;
      fr.readAsDataURL(blob);
    });
    const img = new Image();
    img.src = printLogoData;
    if (img.decode) await img.decode().catch(() => {});
  } catch (e) {
    printLogoData = '';
    if (typeof window !== 'undefined') window.__printLogoErr = String(e && e.message || e);
  }
  if (typeof window !== 'undefined') window.__printLogoLen = printLogoData.length;
})();

// The company identity on the papers that leave the office: the logo and the
// name at the top of the sheet. The centre's own logo when he uploaded one,
// the app's asset otherwise, sized so it prints inside the A4 margin.
function brandHead(centre = {}) {
  // On paper the mark has to be dark: the logo he approved is a white whale on
  // a blue field, and printed as it is the white half disappears into the
  // sheet. assets/logo-print.png is that mark lifted off the blue, drawn in the
  // sheets' own navy, and cut down to the whale alone — at the 24px height the
  // landscape sheets give it, the wordmark under the whale prints as a smudge,
  // so it is not on the paper. A logo he uploads himself is used as it is,
  // unless it is the blue one the app ships, which has this dark twin.
  const uploaded = centre.logo || '';
  const shipped = /logo-(mark-white|print)\.png$/.test(uploaded);
  const src = !uploaded || shipped ? printLogoData || 'assets/logo-print.png' : uploaded;
  // The logo carries the wordmark. When the centre is Scubaworld itself there
  // is nothing to add; any other centre name prints once, beside the logo.
  const name = String(centre.name || '').trim();
  const sameAsWordmark = !name || name.toLowerCase() === 'scubaworld';
  return `<div class="doc-brand-head">
    <img class="doc-logo" src="${esc(src)}" alt="Scubaworld" decoding="sync" width="120" height="40">
    ${sameAsWordmark ? '' : `<div class="doc-brand-text"><div class="doc-brand-centre">${esc(name)}</div></div>`}
  </div>`;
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

const tick = '☐';
const ticked = '☑';

function ageAt(dob, onISO) {
  if (!dob || !onISO) return '';
  const [y1, m1, d1] = dob.split('-').map(Number);
  const [y2, m2, d2] = onISO.split('-').map(Number);
  if (!y1 || !y2) return '';
  let age = y2 - y1;
  if (m2 < m1 || (m2 === m1 && d2 < d1)) age -= 1;
  return age >= 0 && age < 130 ? String(age) : '';
}

// --- SW-DS-01 Daily Boat Sheet ----------------------------------------

export function printDailyBoatSheet({ centre = {}, date, groups, currency = 'EUR' }) {
  const PER_BOAT = 8;
  // A boat with more than eight bookings used to lose the rest silently: the
  // sheet cut at eight and padded to eight. It now runs on to a continuation
  // section for the same boat, marked, and the head of every section says how
  // many guests the boat has in all, so nothing disappears without a trace.
  const block = (g, i, part = 0, parts = 1) => {
    const all = [...g.rows];
    // The head used to count tickets and call them pax: three tickets of 1, 1 and
    // 25 guests read "3 pax" over a Pax column of 1, 1, 25, which at the gangway
    // reads as three people aboard.
    const paxTotal = all.reduce((n, r) => n + (Number(r.pax || 1) || 1) + (Number(r.infants || 0) || 0), 0);
    const rows = all.slice(part * PER_BOAT, part * PER_BOAT + PER_BOAT);
    const filled = rows.map((r) => {
      // One booking, one answer: rest is what is still owed, paid is what was
      // taken. Both are printed as numbers, so a row can never read "rest 80"
      // and "paid 80" side by side.
      const price = Number(r.price || 0);
      const paid = Number(r.amountPaid || 0);
      const rest = Math.max(price - paid, 0);
      return `<tr>
        <td dir="auto" class="c"></td>
        <td dir="auto" class="ltr">${esc(r.serial || '')}${boardTime(r) ? `<br><span class="boarded">${boardTime(r)}</span>` : ''}</td>
        <td dir="auto" class="c">${esc(r.room || '')}</td>
        <td dir="auto">${esc(r.hotel || '')}</td>
        <td dir="auto" class="c">${esc(r.pax || 1)}</td>
        <td dir="auto" class="c">${esc(r.infants || 0)}</td>
        <td dir="auto" class="num">${esc(money(rest, r.currency || currency))}</td>
        <td dir="auto" class="num">${esc(money(paid, r.currency || currency))}</td>
        <td dir="auto"></td>
      </tr>`;
    });
    while (filled.length < PER_BOAT) filled.push('<tr><td dir="auto" class="c"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td></tr>');
    filled.forEach((row, n) => {
      filled[n] = row.replace('<td dir="auto" class="c">', `<td dir="auto" class="c">${n + 1}`);
    });
    const slot = String(g.slot || '').toUpperCase();
    const am = slot === 'AM' ? ticked : tick;
    const pm = slot === 'PM' ? ticked : tick;
    return `<section class="ds-boat">
      <div class="ds-boat-head">
        <span class="ds-num">${i + 1}</span>
        <span class="ds-k">Boat</span> ${boatField(g.boatName)}
        <span class="ds-k">Trip</span> <b>${esc(g.tripName || '')}</b>
        <span class="ds-slot">${am} AM &nbsp;&nbsp; ${pm} PM</span>
        <span class="ds-total">${all.length} booking${all.length === 1 ? '' : 's'} &nbsp;·&nbsp; ${paxTotal} pax${
          parts > 1 ? ` &nbsp;·&nbsp; ${part + 1}/${parts}` : ''
        }</span>
      </div>
      <table class="ds-table">
        <thead><tr>
          <th class="c" style="width:6mm">#</th>
          <th style="width:27mm">Ticket Nr.</th>
          <th class="c" style="width:16mm">Room Nr.</th>
          <th>Hotel</th>
          <th class="c" style="width:10mm">Pax</th>
          <th class="c" style="width:10mm">Inf.</th>
          <th class="num" style="width:22mm">Rest to pay</th>
          <th class="num" style="width:20mm">Paid</th>
          <th style="width:21mm">Notes</th>
        </tr></thead>
        <tbody>${filled.join('')}</tbody>
      </table>
    </section>`;
  };

  // The form holds four boats a page. A day with more prints another sheet, and
  // a boat that needs a second section takes a slot of its own, so a seventh
  // boat or a ninth guest is never dropped.
  const sections = [];
  for (const g of groups) {
    const parts = Math.max(1, Math.ceil((g.rows || []).length / PER_BOAT));
    for (let p = 0; p < parts; p++) sections.push({ g, p, parts });
  }
  const pages = [];
  for (let i = 0; i < sections.length; i += 4) pages.push(sections.slice(i, i + 4));
  if (!pages.length) pages.push([]);
  const pageHtml = (pageSections, pageIndex) => {
    const slots = [...pageSections];
    while (slots.length < 4) slots.push(null);
    return `<div class="ds-page">
      ${brandHead(centre)}
      <div class="ds-title"><b>DAILY BOAT SHEET</b> &nbsp; Pick-up / Boats / Payments${
        pages.length > 1 ? ` &nbsp;<span class="ds-page-no">Sheet ${pageIndex + 1} of ${pages.length}</span>` : ''
      }</div>
      <table class="ds-meta"><tr>
        <td dir="auto" class="ds-meta-date"><b>Date</b> ${esc(fmtDate(date))}</td>
        <td dir="auto" class="ds-meta-note">Pax = guests (adults) &nbsp;|&nbsp; Inf. = infants &nbsp;|&nbsp; Rest = balance to collect (write amount + currency: \u2066€ / ج.م / $\u2069)</td>
      </tr></table>
      ${slots
        .map((sl, i) =>
          sl
            ? block(sl.g, i, sl.p, sl.parts)
            : block({ boatName: '', tripName: '', slot: '', rows: [] }, i, 0, 1),
        )
        .join('')}
      <div class="form-foot">${esc((centre && centre.name) || 'Scubaworld')} &nbsp;|&nbsp; Form SW-DS-01 &nbsp;|&nbsp; Rev. 01</div>
    </div>`;
  };
  printDoc(pages.map(pageHtml).join(''), { page: 'page-ds' });
}

// --- SW-BL-01 Boat List / Bootsliste ----------------------------------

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
  ['# Nr.', 'c', '3.2%'],
  ['First Name<br>Vorname', '', '15.2%'],
  ['Last Name<br>Nachname', '', '18.0%'],
  // The flags had no column of their own and printed inside the first-name
  // cell, jammed against the name: "U18NO PPLISA". They have a column now, and
  // the width comes out of the columns whose data is short.
  ['Flags<br>Hinweis', 'c', '4.4%'],
  ['Birth Date<br>Geburtsdat.', 'c', '9.2%'],
  // Two headers had to say less to be read whole at 160mm: "Nationalität"
  // clipped to "Nationali" and "Geschl. M / W" was squeezed out of its cell.
  // The data is a three-letter country code and an M or an F, so the header
  // says that, in both languages, and the column gets the width to say it.
  ['Country<br>Land', 'c', '8.0%'],
  // "Geschl." and "Zimmer" were clipped at a 28mm margin: the two columns are
  // narrow because their data is an M or an F and a room number, so the width
  // they need for the heading comes from the hotel and passport columns, whose
  // data is also short.
  ['Sex<br>Geschl.', 'c', '5.4%'],
  ['Passport No.<br>Reisepass-Nr.', 'c', '10.6%'],
  ['Hotel Name<br>Hotel', '', '11.2%'],
  ['Room<br>Zimmer', 'c', '5.8%'],
  // "S1" in 2.4% of a 154mm sheet is 3.7mm, and the heading alone needs 2.1mm
  // of it after the cell's own padding: the site columns get a little more.
  ['S1', 'c', '3.0%'],
  ['S2', 'c', '3.0%'],
  ['S3', 'c', '3.0%'],
];

export function printBoatList({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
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
  const total = Math.max(1, Math.ceil(rows.length / PER_SHEET));
  // The sheet has a column for the first name and a column for the rest. A
  // guest written into one box ("Ahmed Mohamed Hassan") is split here: the
  // first word goes in the first column, everything after it in the second, so
  // a long family name sits in its own wide column instead of pushing the row
  // onto a second line.
  const nameParts = (r) => {
    if (!r) return { first: '', last: '' };
    const all = `${String(r.firstName || '').trim()} ${String(r.lastName || '').trim()}`.trim();
    if (!all) return { first: '', last: '' };
    const bits = all.split(/\s+/);
    return { first: bits[0] || '', last: bits.slice(1).join(' ') };
  };
  const rowHtml = (r, number) => `<tr>
      <td dir="auto" class="c">${number}</td>
      <td dir="auto"><span class="bl-first">${r ? esc(nameParts(r).first) : ''}</span></td>
      <td dir="auto">${r ? esc(nameParts(r).last) : ''}</td>
      <td dir="auto" class="c"><span class="bl-flags">${
        r && (r.infant || isMinor(r) || r.noPassport || expiryTag(r, date))
          ? `${r.infant ? '<span class="u18">INF</span>' : ''}${isMinor(r) ? '<span class="u18">U18</span>' : ''}${r.noPassport ? '<span class="u18">NO PP</span>' : ''}${expiryTag(r, date)}`
          : ''
      }</span></td>
      <td dir="auto" class="c">${r ? esc(fmtDate(r.dob)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(iso3(r.nationality)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? (r.sex === 'F' ? 'F' : r.sex === 'M' ? 'M' : '') : ''}</td>
      <td dir="auto" class="c ltr">${r ? (r.noPassport ? '<b class="npb">NO PASSPORT</b>' : esc(r.passportNumber || '')) : ''}</td>
      <td dir="auto" class="bl-hotel">${r ? esc(r.hotel || '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(r.room || '') : ''}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
    </tr>`;
  const headHtml = (pageNo) => `
      ${brandHead(centre)}
      <div class="form-title">
        <div class="ft-en">BOAT LIST</div><div class="ft-de">BOOTSLISTE</div>
        <div class="ft-sub">${snorkel ? 'Snorkeling Trip &nbsp;|&nbsp; Schnorchelausflug' : 'Diving Trip &nbsp;|&nbsp; Tauchausflug'}${
          total > 1 ? ` &nbsp;·&nbsp; <b>Page ${pageNo} of ${total} — continued / Fortsetzung</b>` : ''
        }</div>
      </div>
      <table class="hdr">
        <tr>
          <td dir="auto"><span>Date</span><i>Datum</i><b>${esc(fmtDate(date))}</b></td>
          <td dir="auto"><span>Boat Name</span><i>Bootsname</i>${boatField(boatName)}</td>
          <td dir="auto"><span>Trip Name</span><i>Ausflug</i><b>${esc(tripName || '')}</b></td>
          <td dir="auto"><span>Camera Man</span><i>Kameramann</i><b>${esc(setup.cameraMan || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>Guide 1</span><b>${esc(setup.guide1 || '')}</b></td>
          <td dir="auto"><span>Guide 2</span><b>${esc(setup.guide2 || '')}</b></td>
          <td dir="auto"><span>Guide 3</span><b>${esc(setup.guide3 || '')}</b></td>
          <td dir="auto"><span>Site 1</span><i>Schnorchelplatz 1</i><b>${esc(setup.site1 || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>Site 2</span><i>Schnorchelplatz 2</i><b>${esc(setup.site2 || '')}</b></td>
          <td dir="auto"><span>Site 3</span><i>Schnorchelplatz 3</i><b>${esc(setup.site3 || '')}</b></td>
          <td dir="auto" colspan="2"></td>
        </tr>
      </table>`;
  const tailHtml = `<div class="form-note">S1 / S2 / S3: tick ✓ if the guest entered the water at Site 1 / 2 / 3. &nbsp;|&nbsp; ✓ ankreuzen, wenn der Gast an Schnorchelplatz 1 / 2 / 3 im Wasser war.<br>
        <b>NO PASSPORT</b> = the guest was booked without a passport and was not checked. &nbsp;|&nbsp; <b>NO PASSPORT</b> = ohne Reisepass gebucht, nicht geprüft. &nbsp;|&nbsp; <b>INF</b> = infant / Kleinkind.</div>
      <div class="form-foot">${esc((centre && centre.name) || 'Scubaworld')} &nbsp;|&nbsp; Form / Formular SW-BL-01 &nbsp;|&nbsp; Rev. 01</div>`;
  const sheets = [];
  for (let p = 0; p < total; p++) {
    const chunk = rows.slice(p * PER_SHEET, p * PER_SHEET + PER_SHEET);
    const body = [];
    for (let i = 0; i < PER_SHEET; i++) body.push(rowHtml(chunk[i], p * PER_SHEET + i + 1));
    sheets.push(`<div class="bl bl-sheet">
      ${headHtml(p + 1)}
      <table class="grid bl-grid">
        <thead><tr>${BL_COLS.map(([label, cls, w]) => `<th class="${cls}" ${w ? `style="width:${w}"` : ''}>${label}</th>`).join('')}</tr></thead>
        <tbody>${body.join('')}</tbody>
      </table>
      ${tailHtml}
    </div>`);
  }
  printDoc(sheets.join(''), { page: 'page-bl', landscape: true, paper: 'landscape' });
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

export function printSalesReport({ centre, sellerName, from, to, rows, currency }) {
  // One line per ticket, the way the manager reads a seller's day: the serial he
  // can find the ticket by, who the guest was, what the trip and boat were, and
  // the three money figures side by side. A cancelled ticket keeps its line and
  // says so, so the paper and the screen agree about what was sold.
  const live = rows.filter((r) => !r.cancelled);
  const curOf = (r) => r.currency || currency;
  const sums = new Map();
  const addTo = (cur, k, v) => {
    const row = sums.get(cur) || { rev: 0, paid: 0, due: 0 };
    row[k] = Math.round((row[k] + Number(v || 0)) * 100) / 100;
    sums.set(cur, row);
  };
  for (const r of live) {
    const cur = curOf(r);
    const price = Number(r.price || 0);
    const paid = Number(r.amountPaid || 0);
    addTo(cur, 'rev', price);
    addTo(cur, 'paid', paid);
    addTo(cur, 'due', price - paid);
  }
  const moneyList = (k) => ([...sums.entries()].length ? [...sums.entries()].map(([cur, v]) => money(v[k], cur)).join(' · ') : money(0, currency));
  const nameOf = (r) => partyOf(r).map(fullName).filter(Boolean).join(' · ') || '—';
  const body = rows
    .map(
      // A cancelled ticket keeps every figure it was sold with and carries one
      // clear mark next to its serial. Hiding the money made the line unreadable
      // — he wants the detail, and the total is the only thing that leaves a
      // cancelled ticket out.
      (r) => `<tr class="${r.cancelled ? 'cancelled-row' : ''}">
        <td dir="ltr" class="num nowrap">${esc(r.serial || '—')}${r.cancelled ? ' <span class="cxl-tag">ملغي</span>' : ''}</td>
        <td dir="auto" class="nowrap">${fmtDate(r.tripDate)}</td>
        <td dir="auto">${esc(r.tripName || '—')}</td>
        <td dir="auto" class="boat-cell">${esc(softBreak(boatPair(r.boatName) || '—'))}</td>
        <td dir="auto" class="num">${esc(r.pax || 1)}</td>
        <td dir="auto" class="cell-main">${esc(nameOf(r))}</td>
        <td dir="auto" class="num nowrap">${money(r.price, curOf(r))}</td>
        <td dir="auto" class="num nowrap">${money(r.amountPaid, curOf(r))}</td>
        <td dir="auto" class="num nowrap">${money(Number(r.price || 0) - Number(r.amountPaid || 0), curOf(r))}</td>
        <td dir="auto">${esc([r.hotel, r.room].filter(Boolean).join(' / ') || '—')}</td>
        <td dir="auto">${esc(r.sellerName || '—')}</td>
      </tr>`,
    )
    .join('');
  printDoc(`
    ${header(centre, 'تقرير مبيعات بائع', `${sellerName || 'كل البائعين'} — من ${fmtDate(from)} إلى ${fmtDate(to)}`)}
    <table class="doc-table rf-grid report-lines">
      <colgroup>
        <col style="width:13%"><col style="width:7%"><col style="width:10%"><col style="width:11%"><col style="width:4%">
        <col style="width:16%"><col style="width:7%"><col style="width:7%"><col style="width:7%"><col style="width:12%"><col style="width:6%">
      </colgroup>
      <thead><tr>
        <th class="num">السيريال</th><th>التاريخ</th><th>الرحلة</th><th>المركب</th><th class="num">أفراد</th>
        <th>اسم الضيف</th><th class="num">السعر</th><th class="num">المدفوع</th><th class="num">المتبقي</th>
        <th>الفندق / الغرفة</th><th>البائع</th>
      </tr></thead>
      <tbody>${body || '<tr><td dir="auto" colspan="11" class="empty">لا توجد حجوزات في هذه الفترة</td></tr>'}</tbody>
      <tfoot>
        <tr><td dir="auto" colspan="6">الإجمالي (${live.length} تذكرة)</td><td dir="auto" class="num">${esc(moneyList('rev'))}</td><td dir="auto" class="num">${esc(moneyList('paid'))}</td><td dir="auto" class="num">${esc(moneyList('due'))}</td><td dir="auto" colspan="2"></td></tr>
      </tfoot>
    </table>
    <footer class="doc-foot">
      <div>طُبع في ${new Date().toLocaleString('ar-EG')}</div>
      <div>${esc(centre.name || '')}</div>
    </footer>`, { landscape: true, paper: 'landscape' });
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

export function printTicketPlaceholder({ centre, b, currency }) {
  // The paper ticket is English whatever the app language is: it is the guest's
  // copy, and the guest is not reading the seller's screen.
  const hasMoney = b.price != null && b.price !== '';
  const due = hasMoney ? Number(b.price || 0) - Number(b.amountPaid || 0) : null;
  const cash = (v) => (v == null || v === '' ? '—' : money(v, b.currency || currency));
  const party = partyOf(b);
  // Two tickets on one sheet, cut down the middle: the guest takes one and the
  // office keeps the other, and each carries its own QR so either can be
  // scanned at the gangway without the pair being torn apart first.
  const card = `
    <div class="print-ticket-card">
      <div class="print-ticket-head">
        ${brandHead(centre)}
        <div class="print-ticket-badge">${b.snorkelOnly ? 'SNORKEL' : 'DIVE'}</div>
      </div>
      <div class="print-ticket-grid">
        <div><span>${party.length > 1 ? `Guests (${party.length})` : 'Name'}</span><b>${esc(party.map(fullName).filter(Boolean).join(' · '))}${ticketExpiryTag(b)}</b></div>
        <div><span>Trip</span><b>${esc(b.tripName)}</b></div>
        <div><span>Boat</span>${boatField(b.boatName)}</div>
        <div><span>Date</span><b>${esc(fmtDate(b.tripDate))}</b></div>
        <div><span>Time</span><b>${esc(b.tripTime ? `${b.tripTime}${b.slot ? ' ' + b.slot : ''}` : '—')}</b></div>
        <div><span>Room</span><b>${esc(b.room)}</b></div>
        <div><span>Hotel</span><b>${esc(b.hotel || '—')}</b></div>
        <div><span>Pax / Inf</span><b>${esc(b.pax || 1)} / ${esc(b.infants || 0)}</b></div>
        <div><span>Seller</span><b>${esc(b.sellerName || '')}</b></div>
      </div>
      <div class="print-ticket-qr">
        ${qrSvg(ticketPayload(b), { size: 120 })}
        <div class="print-ticket-money">
          <div class="ptm-row"><span>Price</span><b>${esc(cash(hasMoney ? b.price : null))}</b></div>
          <div class="ptm-row"><span>Paid</span><b>${esc(cash(hasMoney ? b.amountPaid : null))}</b></div>
          <div class="ptm-row due"><span>Balance</span><b>${esc(cash(due))}</b></div>
          <div class="print-ticket-serial" dir="ltr">${esc(b.serial)}</div>
        </div>
      </div>
    </div>`;
  printDoc(
    `<div class="ticket-pair">${card}<div class="ticket-cut"><span>CUT / قص</span></div>${card}</div>`,
    { dir: 'ltr', page: 'page-ticket-pair' },
  );
}

// --- the guest ticket is bilingual: English and German on every ticket ----

// One ticket for every guest, in English and German together, the way the paper
// forms are. There is no Arabic ticket.
const TICKET_TEXT = {
  name: 'Guest / Gast',
  guests: 'Guests / Gäste',
  trip: 'Trip / Ausflug',
  boat: 'Boat / Boot',
  date: 'Date / Datum',
  room: 'Room / Zimmer',
  hotel: 'Hotel',
  pax: 'Pax / Inf',
  price: 'Price / Preis',
  paid: 'Paid / Bezahlt',
  due: 'Balance / Restbetrag',
  dive: 'DIVING / TAUCHEN',
  snorkel: 'SNORKEL / SCHNORCHELN',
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
  const age = ageAt(b && b.dob, (b && b.tripDate) || new Date().toISOString().slice(0, 10));
  return age !== '' && Number(age) < 18;
}

// A passport that has run out, or runs out within six months of the trip, is
// marked on the boat list: it is the one thing at a checkpoint that stops a
// guest, and it was being printed as a plain date nobody compares.
function expiryTag(r, tripDate) {
  const e = String((r && r.passportExpiry) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(tripDate || '')) ? String(tripDate) : new Date().toISOString().slice(0, 10);
  if (e < day) return '<span class="u18">EXPIRED</span>';
  const d = new Date(day);
  d.setMonth(d.getMonth() + 6);
  const soon = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return e < soon ? '<span class="u18">EXP 6M</span>' : '';
}

const minorTag = '<span class="u18">U18</span> ';
const noPpTag = '<span class="u18">NO PP</span> ';

// --- the ticket image for the customer --------------------------------

// The centre's logo, loaded once and cached for the canvas.
let logoPromise = null;
export function loadLogo(src) {
  if (!logoPromise) {
    logoPromise = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src || 'assets/logo-scubaworld.png';
    });
  }
  return logoPromise;
}

export async function ticketCanvas(b, centre) {
  const logo = await loadLogo(centre.logo || 'assets/logo-scubaworld.png');
  const T = TICKET_TEXT;
  const rtl = false;
  const W = 900;
  const H = 1320;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#0d2b47';
  x.fillRect(0, 0, W, H);

  // The header: the mark, then the centre's own name in bold beside it, and the
  // trip type under the name. The name is the point of this line — the guest
  // reads it on a phone at WhatsApp's size — so it is set as large as the
  // guest's name in the card, not as a small grey caption in the corner.
  const name = String(centre.name || 'Scubaworld').trim() || 'Scubaworld';
  let logoRight = 56;
  if (logo) {
    const maxW = 300;
    const maxH = 84;
    const ratio = Math.min(maxW / logo.width, maxH / logo.height);
    const lw = logo.width * ratio;
    const lh = logo.height * ratio;
    x.drawImage(logo, 56, 20 + (maxH - lh) / 2, lw, lh);
    logoRight = 56 + lw;
  }
  x.direction = 'ltr';
  x.textAlign = 'left';
  const nameX = logo ? logoRight + 26 : 56;
  let nameSize = 52;
  x.font = `bold ${nameSize}px system-ui, sans-serif`;
  while (x.measureText(name).width > W - 60 - nameX && nameSize > 26) {
    nameSize -= 2;
    x.font = `bold ${nameSize}px system-ui, sans-serif`;
  }
  x.fillStyle = '#ffffff';
  x.fillText(name, nameX, 70);
  x.fillStyle = '#e9b94a';
  x.font = 'bold 26px system-ui, sans-serif';
  x.fillText(b.snorkelOnly ? T.snorkel : T.dive, nameX, 110);

  x.strokeStyle = '#2b5476';
  x.lineWidth = 3;
  x.setLineDash([10, 8]);
  x.beginPath();
  x.moveTo(50, 132);
  x.lineTo(W - 50, 132);
  x.stroke();
  x.setLineDash([]);

  // Every guest on the ticket, in the order they were added. Six names fit; a
  // seventh and beyond would run into the QR panel, so the rest are counted.
  const names = partyOf(b).map(fullName).filter(Boolean);
  const shown = names.length > 6 ? names.slice(0, 6) : names;
  const nameRows = [
    [names.length > 1 ? T.guests : T.name, shown[0] || ''],
    ...shown.slice(1).map((n) => ['', n]),
  ];
  if (names.length > 6) nameRows.push(['', `+${names.length - 6} more`]);
  const rows = [
    ...nameRows,
    [T.trip, b.tripName],
    [T.boat, boatPair(b.boatName)],
    [T.date, `${fmtDate(b.tripDate)}${b.tripTime ? ` · ${b.tripTime}${b.slot ? ' ' + b.slot : ''}` : ''}`],
    [T.room, b.room],
    [T.hotel, b.hotel || '—'],
    [T.pax, `${b.pax || 1} / ${b.infants || 0}`],
    [T.price, money(b.price, b.currency)],
    [T.paid, money(b.amountPaid, b.currency)],
  ];
  // The rows share the card between the header and the QR panel; a party makes
  // the list longer, so the spacing gives way instead of the type running off.
  const spacing = Math.max(50, Math.min(76, Math.floor(700 / Math.max(rows.length, 1))));
  let y = 200;
  for (const [k, v] of rows) {
    x.textAlign = 'left';
    x.fillStyle = '#93b0c6';
    x.font = '22px system-ui, sans-serif';
    // A doubled label goes on two lines rather than crowding the value.
    if (x.measureText(k).width > 250 && k.includes(' / ')) {
      const [a, c] = k.split(' / ');
      x.fillText(a, 60, y - 13);
      x.font = '18px system-ui, sans-serif';
      x.fillText(c, 60, y + 14);
      x.font = '22px system-ui, sans-serif';
    } else {
      x.fillText(k, 60, y);
    }
    x.textAlign = rtl ? 'left' : 'right';
    x.fillStyle = '#eaf4fb';
    x.font = 'bold 32px system-ui, sans-serif';
    x.direction = 'ltr';
    // The boat line carries Arabic and English. If both will not fit beside the
    // label, the English bracket goes rather than the type shrinking.
    let val = String(v || '');
    if (x.measureText(val).width > W - 60 - 320 && val.includes(' (')) val = val.slice(0, val.indexOf(' ('));
    x.fillText(val, rtl ? 60 : W - 60, y);
    x.direction = rtl ? 'rtl' : 'ltr';
    y += spacing;
  }

  // QR + balance panel
  x.fillStyle = '#0a3157';
  x.fillRect(40, H - 400, W - 80, 300);
  const qrSize = 220;
  const qrX = rtl ? W - 90 - qrSize : 80;
  x.fillStyle = '#ffffff';
  x.fillRect(qrX - 10, H - 360, qrSize + 20, qrSize + 20);
  drawMatrix(x, ticketPayload(b), qrX, H - 350, qrSize);

  const hasMoney = b.price != null && b.price !== '';
  const due = hasMoney ? Number(b.price || 0) - Number(b.amountPaid || 0) : null;
  const cash = (v) => (v == null || v === '' ? '—' : money(v, b.currency));
  const tx = rtl ? 80 : W - 80;
  // The price and what was paid, small, above the balance the boat master reads.
  x.textAlign = rtl ? 'left' : 'right';
  x.fillStyle = '#9dbdd4';
  x.font = '22px system-ui, sans-serif';
  x.fillText(`${T.price} ${cash(hasMoney ? b.price : null)}   ·   ${T.paid} ${cash(hasMoney ? b.amountPaid : null)}`, tx, H - 330);
  x.textAlign = rtl ? 'left' : 'right';
  x.fillStyle = '#9dbdd4';
  x.font = '24px system-ui, sans-serif';
  x.fillText(T.due, tx, H - 300);
  x.fillStyle = '#e9b94a';
  x.font = 'bold 54px system-ui, sans-serif';
  x.direction = 'ltr';
  x.fillText(cash(due), tx, H - 240);
  x.direction = rtl ? 'rtl' : 'ltr';
  x.fillStyle = '#a8c6da';
  x.font = '24px system-ui, sans-serif';
  x.direction = 'ltr';
  x.fillText(b.serial, tx, H - 180);

  x.fillStyle = '#06182c';
  x.fillRect(0, H - 90, W, 90);
  x.fillStyle = '#ffffff';
  x.font = '26px system-ui, sans-serif';
  x.textAlign = 'center';
  x.direction = 'ltr';
  x.fillText(centre.phone || '', W / 2, H - 38);
  return c;
}

// Local copy of the module drawing so the canvas does not depend on the SVG.
function drawMatrix(ctx, text, x0, y0, size) {
  const rows = qrMatrix(text);
  const n = rows.length;
  const margin = 2;
  const total = n + margin * 2;
  const cell = size / total;
  ctx.fillStyle = '#06182c';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (rows[r][c] === '1') {
        const px = Math.round(x0 + (c + margin) * cell);
        const py = Math.round(y0 + (r + margin) * cell);
        const pw = Math.round(x0 + (c + margin + 1) * cell) - px;
        const ph = Math.round(y0 + (r + margin + 1) * cell) - py;
        ctx.fillRect(px, py, pw, ph);
      }
    }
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
