// Printable documents.
//
// Three of them are Youssef's own paper forms, reproduced column for column and
// word for word from the .docx he sent:
//   SW-DS-01  Daily Boat Sheet — Pick-up / Boats / Payments
//   SW-BL-01  Boat List / Bootsliste — Snorkeling Trip
//   SW-RF-01  Registration & Medical Form / Anmeldung und Gesundheitserklärung
// Plus the manager's sales report and the customer ticket image.
//
// Everything prints black on white on A4, one page per form. The waiver text on
// SW-RF-01 is reproduced verbatim in both languages: do not edit it here.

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

function printDoc(inner, { landscape = false, page = '', paper = 'portrait' } = {}) {
  clearPrintArea();
  const area = document.createElement('div');
  area.id = 'print-area';
  area.className = (landscape ? 'a4 landscape' : 'a4') + (page ? ' ' + page : '');
  // Which way the paper goes is a property of the sheet, not of the app: the
  // boat list prints landscape and the medical form prints portrait.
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
    const land = paper === 'landscape';
    area.querySelectorAll('.bl-grid td, .bl-grid th, .rf-grid td, .rf-grid th').forEach((el) => {
      el.style.fontSize =
        (el.tagName === 'TH' ? (el.closest('.bl-grid') ? (land ? 8.5 : 7.5) : 6.4) : land ? 10.4 : 8.8) + 'px';
    });
  }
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
  window.print();
  setTimeout(cleanup, 1500);
}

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
}
// A boat name for a printed field. A boat has one name now, so the field
// prints exactly what he typed and nothing rides on a second line.
function boatField(name) {
  return `<b class="bfit">${esc(String(name || ''))}</b>`;
}

// The company identity on the papers that leave the office: the logo and the
// name at the top of the sheet. The centre's own logo when he uploaded one,
// the app's asset otherwise, sized so it prints inside the A4 margin.
function brandHead(centre = {}) {
  const src = centre.logo || 'assets/logo-scubaworld.png';
  // The logo carries the wordmark. When the centre is Scubaworld itself there
  // is nothing to add; any other centre name prints once, beside the logo.
  const name = String(centre.name || '').trim();
  const sameAsWordmark = !name || name.toLowerCase() === 'scubaworld';
  return `<div class="doc-brand-head">
    <img class="doc-logo" src="${esc(src)}" alt="Scubaworld">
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
  const block = (g, i) => {
    const rows = [...g.rows].slice(0, 8);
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
    while (filled.length < 8) filled.push('<tr><td dir="auto" class="c"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td><td dir="auto"></td></tr>');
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

  // The form holds four boats. A day with more prints another sheet, so a
  // seventh boat is never dropped; the form's own layout is untouched.
  const all = [...groups];
  const pages = [];
  for (let i = 0; i < all.length; i += 4) pages.push(all.slice(i, i + 4));
  if (!pages.length) pages.push([]);
  const pageHtml = (pageGroups, pageIndex) => {
    const boats = [...pageGroups];
    while (boats.length < 4) boats.push({ boatName: '', tripName: '', slot: '', rows: [] });
    const start = pageIndex * 4;
    return `<div class="ds-page">
      ${brandHead(centre)}
      <div class="ds-title"><b>DAILY BOAT SHEET</b> &nbsp; Pick-up / Boats / Payments${
        pages.length > 1 ? ` &nbsp;<span class="ds-page-no">Sheet ${pageIndex + 1} of ${pages.length}</span>` : ''
      }</div>
      <table class="ds-meta"><tr>
        <td dir="auto" class="ds-meta-date"><b>Date</b> ${esc(fmtDate(date))}</td>
        <td dir="auto" class="ds-meta-note">Pax = guests (adults) &nbsp;|&nbsp; Inf. = infants &nbsp;|&nbsp; Rest = balance to collect (write amount + currency: \u2066€ / ج.م / $\u2069)</td>
      </tr></table>
      ${boats.map((g, i) => block(g, start + i)).join('')}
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
  ['# Nr.', 'c', '3.2%'],
  ['First Name<br>Vorname', '', '12.6%'],
  ['Last Name<br>Nachname', '', '12.6%'],
  ['Birth Date<br>Geburtsdat.', 'c', '9.8%'],
  // Two headers had to say less to be read whole at 160mm: "Nationalität"
  // clipped to "Nationali" and "Geschl. M / W" was squeezed out of its cell.
  // The data is a three-letter country code and an M or an F, so the header
  // says that, in both languages, and the column gets the width to say it.
  ['Country<br>Land', 'c', '7.5%'],
  // "Geschl." and "Zimmer" were clipped at a 28mm margin: the two columns are
  // narrow because their data is an M or an F and a room number, so the width
  // they need for the heading comes from the hotel and passport columns, whose
  // data is also short.
  ['Sex<br>Geschl.', 'c', '6.4%'],
  ['Passport No.<br>Reisepass-Nr.', 'c', '9.9%'],
  ['Hotel Name<br>Hotel', '', '10.3%'],
  ['Room<br>Zimmer', 'c', '6.4%'],
  // "S1" in 2.4% of a 154mm sheet is 3.7mm, and the heading alone needs 2.1mm
  // of it after the cell's own padding: the site columns get a little more.
  ['S1', 'c', '3.0%'],
  ['S2', 'c', '3.0%'],
  ['S3', 'c', '3.0%'],
  ['Boarded<br>An Bord', 'c', '6.4%'],
  ['Waiver Signed<br>Erkl. unterz.', 'c', '5.9%'],
];

export function printBoatList({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
  const body = [];
  for (let i = 0; i < 20; i++) {
    const r = rows[i];
    body.push(`<tr>
      <td dir="auto" class="c">${i + 1}</td>
      <td dir="auto">${
        r
          ? `<span class="bl-name">${
              isMinor(r) || r.noPassport
                ? `<span class="bl-tags">${isMinor(r) ? minorTag.trim() : ''}${r.noPassport ? noPpTag.trim() : ''}</span>`
                : ''
            }<span class="bl-first">${esc(r.firstName || '')}</span></span>`
          : ''
      }</td>
      <td dir="auto">${r ? esc(r.lastName || '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(fmtDate(r.dob)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(iso3(r.nationality)) || (r.noPassport ? '—' : '') : ''}</td>
      <td dir="auto" class="c">${r ? (r.sex === 'F' ? 'F' : r.sex === 'M' ? 'M' : '') : ''}</td>
      <td dir="auto" class="c ltr">${r ? (r.noPassport ? '<b class="npb">NO PASSPORT</b>' : esc(r.passportNumber || '')) : ''}</td>
      <td dir="auto">${r ? esc(r.hotel || '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(r.room || '') : ''}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c ltr">${r ? esc(boardTime(r)) : ''}</td>
      <td dir="auto" class="c">${tick}</td>
    </tr>`);
  }
  printDoc(
    `<div class="bl">
      ${brandHead(centre)}
      <div class="form-title">
        <div class="ft-en">BOAT LIST</div><div class="ft-de">BOOTSLISTE</div>
        <div class="ft-sub">Snorkeling Trip &nbsp;|&nbsp; Schnorchelausflug</div>
      </div>
      <table class="hdr">
        <tr>
          <td dir="auto"><span>Date</span><i>Datum</i><b>${esc(fmtDate(date))}</b></td>
          <td dir="auto"><span>Boat Name</span><i>Bootsname</i>${boatField(boatName)}</td>
          <td dir="auto"><span>Trip Name</span><i>Ausflug</i><b>${esc(tripName || '')}</b></td>
          <td dir="auto"><span>Boat Master</span><i>Bootsmaster</i><b>${esc(setup.boatMaster || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>Guide 1</span><b>${esc(setup.guide1 || '')}</b></td>
          <td dir="auto"><span>Guide 2</span><b>${esc(setup.guide2 || '')}</b></td>
          <td dir="auto"><span>Guide 3</span><b>${esc(setup.guide3 || '')}</b></td>
          <td dir="auto"><span>Camera Man</span><i>Kameramann</i><b>${esc(setup.cameraMan || '')}</b></td>
        </tr>
        <tr>
          <td dir="auto"><span>Site 1</span><i>Schnorchelplatz 1</i><b>${esc(setup.site1 || '')}</b></td>
          <td dir="auto"><span>Site 2</span><i>Schnorchelplatz 2</i><b>${esc(setup.site2 || '')}</b></td>
          <td dir="auto"><span>Site 3</span><i>Schnorchelplatz 3</i><b>${esc(setup.site3 || '')}</b></td>
          <td dir="auto"></td>
        </tr>
      </table>
      <table class="grid bl-grid">
        <thead><tr>${BL_COLS.map(([label, cls, w]) => `<th class="${cls}" ${w ? `style="width:${w}"` : ''}>${label}</th>`).join('')}</tr></thead>
        <tbody>${body.join('')}</tbody>
      </table>
      <div class="form-note">S1 / S2 / S3: tick ✓ if the guest entered the water at Site 1 / 2 / 3. &nbsp;|&nbsp; ✓ ankreuzen, wenn der Gast an Schnorchelplatz 1 / 2 / 3 im Wasser war.<br>
        <b>NO PASSPORT</b> = the guest was booked without a passport and was not checked. &nbsp;|&nbsp; <b>NO PASSPORT</b> = ohne Reisepass gebucht, nicht geprüft.</div>
      <div class="form-foot">${esc((centre && centre.name) || 'Scubaworld')} &nbsp;|&nbsp; Form / Formular SW-BL-01 &nbsp;|&nbsp; Rev. 01</div>
    </div>`,
    { page: 'page-bl', paper: 'landscape' },
  );
}

// --- SW-RF-01 Registration & Medical Form -----------------------------

const RF_COLS = [
  // Percentages, like the boat list: a narrower page box narrows the columns
  // instead of pushing the last ones off the right edge of the paper.
  //
  // Every header keeps its full word in both languages, and the breaks in the
  // German ones are the ones the dictionary makes: Herz-er-kran-kung, Krampf-
  // anfälle, Blut-hoch-druck, Medi-ka-men-te. Only the breaks written here are
  // used, so the browser cannot put a seam where the language would not.
  //
  // The two name columns are the widest of the text columns on purpose: a guest
  // whose name is cut on a medical declaration is worse than a narrow tick box,
  // and a name must never lose a letter to fit a cell.
  ['# Nr.', 'c', '3.4%'],
  ['First Name<br><span lang="de">Vorname</span>', '', '10%'],
  ['Last Name<br><span lang="de">Nachname</span>', '', '10%'],
  ['Age<br><span lang="de">Alter</span>', 'c', '3.8%'],
  ['Seizures<br><span lang="de">Krampf&shy;anfälle</span>', 'c', '5.8%'],
  ['Dizzy / Fainting<br><span lang="de">Schwin&shy;del / Ohnmacht</span>', 'c', '6%'],
  ['Heart Condition<br><span lang="de">Herz&shy;er&shy;kran&shy;kung</span>', 'c', '7.2%'],
  ['Asthma', 'c', '6%'],
  ['High Blood Pressure<br><span lang="de">Blut&shy;hoch&shy;druck</span>', 'c', '6.2%'],
  ['Diabetes', 'c', '6%'],
  ['Back / Surgery<br><span lang="de">Rücken / OP</span>', 'c', '5.4%'],
  ['Ear / Sinus<br><span lang="de">Ohren / Sinus</span>', 'c', '4.8%'],
  ['Meds<br><span lang="de">Medi&shy;kamente</span>', 'c', '5.8%'],
  ['Smoker 45+<br><span lang="de">Raucher 45+</span>', 'c', '5.6%'],
  ['Pregnant<br><span lang="de">Schwan&shy;ger</span>', 'c', '6.4%'],
  ['Signature (guardian if under 18)<br><span lang="de">Unterschrift (Erziehungs&shy;berechtigte/r bei unter 18)</span>', 'c', '7.6%'],
];

export function printRegistrationForm({ centre = {}, date, boatName, tripName, setup = {}, rows = [] }) {
  const body = [];
  for (let i = 0; i < 10; i++) {
    const r = rows[i];
    body.push(`<tr>
      <td dir="auto" class="c">${i + 1}</td>
      <td dir="auto">${r ? (isMinor(r) ? minorTag : '') + esc(r.firstName || '') : ''}</td>
      <td dir="auto">${r ? esc(r.lastName || '') : ''}</td>
      <td dir="auto" class="c">${r ? esc(ageAt(r.dob, r.tripDate || date)) : ''}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto" class="c">${tick}</td>
      <td dir="auto"></td>
    </tr>`);
  }
  printDoc(
    `<div class="rf" lang="en">
      ${brandHead(centre)}
      <div class="form-title">
        <div class="ft-en">REGISTRATION &amp; MEDICAL FORM</div><div class="ft-de" lang="de">ANMELDUNG UND GESUNDHEITSERKLÄRUNG</div>
        <div class="ft-sub">Snorkelers and Boat Passengers &nbsp;|&nbsp; <span lang="de">Schnorchler und Bootspassagiere</span></div>
      </div>
      <table class="hdr">
        <tr>
          <td dir="auto"><span>Date</span><i>Datum</i><b>${esc(fmtDate(date))}</b></td>
          <td dir="auto"><span>Boat Name</span><i>Bootsname</i>${boatField(boatName)}</td>
          <td dir="auto"><span>Trip Name</span><i>Ausflug</i><b>${esc(tripName || '')}</b></td>
          <td dir="auto"><span>Boat Master</span><i>Bootsmaster</i><b>${esc(setup.boatMaster || '')}</b></td>
          <td dir="auto"><span>Guide</span><b>${esc(setup.guide1 || '')}</b></td>
        </tr>
      </table>
      <table class="waiver"><tr>
        <td dir="auto" class="waiver-col" lang="en">
          <div class="wv-h">WAIVER AND RELEASE OF LIABILITY</div>
          <p>Please read carefully before signing. Snorkeling has inherent risks that may result in serious injury or death and can be physically strenuous. You must advise the guide truthfully and fully of your medical history. If you do not understand anything, ask your guide before signing. Minors must also be signed for by a parent or guardian. I confirm that I have completed the medical declaration below and have been advised of the risks of snorkeling. I take part in this trip with Scubaworld at my own risk and release and hold harmless Scubaworld and its employees, officers, agents and assigns from any death, injury or loss suffered or caused by me, or resulting from my own conduct or any condition under my control. This document may be relied upon in any proceedings brought by me or my heirs, executors and assigns. Passengers are required to wear a life jacket during the whole trip. Passengers who do not wear it do so at their own risk and release Scubaworld from all responsibility.</p>
          <div class="wv-h">MEDICAL DECLARATION</div>
          <p>I declare that I am not, and have never been, subject to any condition ticked in the table below. If I tick any box, I must inform the guide and provide a doctor's approval before snorkeling. Tick ✓ = YES, blank = NO. Meds = prescribed medicine or drug with a warning about impaired physical or mental abilities. Smoker 45+ = over 45 and heavy smoker. Back / Surgery = history of back injury or operations. Pregnant = if applicable.</p>
        </td>
        <td dir="auto" class="waiver-col" lang="de">
          <div class="wv-h">HAFTUNGSAUSSCHLUSS UND FREISTELLUNGSERKLÄRUNG</div>
          <p>Bitte vor der Unterschrift sorgfältig lesen. Schnorcheln birgt Risiken, die zu schweren Verletzungen oder zum Tod führen können, und kann körperlich anstrengend sein. Sie müssen den Guide wahrheitsgemäß und vollständig über Ihre Krankengeschichte informieren. Wenn Sie etwas nicht verstehen, fragen Sie Ihren Guide vor der Unterschrift. Für Minderjährige muss zusätzlich ein Elternteil oder Erziehungsberechtigter unterschreiben. Ich bestätige, dass ich die untenstehende Gesundheitserklärung ausgefüllt habe und über die Risiken des Schnorchelns aufgeklärt wurde. Ich nehme auf eigenes Risiko an diesem Ausflug mit Scubaworld teil und stelle Scubaworld sowie deren Mitarbeiter, Führungskräfte, Beauftragte und Rechtsnachfolger von jeder Haftung für Tod, Verletzung oder Verlust frei, die ich erleide oder verursache oder die aus meinem eigenen Verhalten oder aus Umständen unter meiner Kontrolle entstehen. Dieses Dokument kann in Verfahren, die von mir oder meinen Erben, Testamentsvollstreckern und Rechtsnachfolgern angestrengt werden, herangezogen werden. Passagiere sind verpflichtet, während der gesamten Fahrt eine Schwimmweste zu tragen. Wer keine Schwimmweste trägt, handelt auf eigenes Risiko und entbindet Scubaworld von jeglicher Verantwortung.</p>
          <div class="wv-h">GESUNDHEITSERKLÄRUNG</div>
          <p>Ich erkläre, dass bei mir keine der in der Tabelle angekreuzten Erkrankungen vorliegt oder jemals vorlag. Wenn ich ein Feld ankreuze, muss ich den Guide informieren und vor dem Schnorcheln eine ärztliche Freigabe vorlegen. Ankreuzen ✓ = JA, leer = NEIN. Medikamente = verschreibungspflichtige Medikamente mit Warnhinweis zur Beeinträchtigung der körperlichen oder geistigen Fähigkeiten. Raucher 45+ = über 45 und starker Raucher. Rücken / OP = frühere Rückenverletzung oder Operationen. Schwanger = falls zutreffend.</p>
        </td>
      </tr></table>
      <table class="grid rf-grid">
        <thead><tr>${RF_COLS.map(([label, cls, w]) => `<th class="${cls}" ${w ? `style="width:${w}"` : ''}>${label}</th>`).join('')}</tr></thead>
        <tbody>${body.join('')}</tbody>
      </table>
      <table class="rf-notes"><tr>
        <td dir="auto" class="rf-notes-l">
          <b>Guide notes for guests who ticked ✓ &nbsp;|&nbsp; Hinweise des Guides für Gäste mit ✓</b>
          <div class="rf-notes-line">${tick} Doctor's approval / Ärztliche Freigabe &nbsp;&nbsp; ${tick} Life jacket + close supervision / Schwimmweste + enge Betreuung &nbsp;&nbsp; ${tick} Not allowed in the water / Kein Zutritt zum Wasser</div>
        </td>
        <td dir="auto" class="rf-sign">
          <span>Boat Master Guide &nbsp;|&nbsp; Bootsmaster</span>
          <div class="rf-sign-line"></div>
        </td>
      </tr></table>
      <div class="form-foot">${esc((centre && centre.name) || 'Scubaworld')} &nbsp;|&nbsp; Form / Formular SW-RF-01 &nbsp;|&nbsp; Rev. 01</div>
    </div>`,
    { page: 'page-rf' },
  );
}

// --- manager sales report ---------------------------------------------

export function printSalesReport({ centre, sellerName, from, to, rows, currency }) {
  const totals = new Map();
  for (const r of rows) {
    const cur = r.currency || currency;
    totals.set(cur, (totals.get(cur) || 0) + Number(r.amountPaid || 0));
  }
  const totalText = [...totals.entries()].map(([cur, t]) => money(t, cur)).join(' · ') || money(0, currency);
  const body = rows
    .map(
      (r) => `<tr>
        <td dir="auto">${fmtDate(r.tripDate)}</td>
        <td dir="auto">${esc(r.tripName)}</td>
        <td dir="auto">${esc(r.room)}</td>
        <td dir="auto">${esc(r.hotel)}</td>
        <td dir="auto" class="num">${money(r.amountPaid, r.currency || currency)}</td>
      </tr>`,
    )
    .join('');
  printDoc(`
    ${header(centre, 'تقرير مبيعات', `${sellerName} — من ${fmtDate(from)} إلى ${fmtDate(to)}`)}
    <table class="doc-table">
      <thead><tr><th>التاريخ</th><th>الرحلة</th><th>الغرفة</th><th>الفندق</th><th class="num">المبلغ</th></tr></thead>
      <tbody>${body || '<tr><td dir="auto" colspan="5" class="empty">لا توجد حجوزات في هذه الفترة</td></tr>'}</tbody>
      <tfoot><tr><td dir="auto" colspan="4">الإجمالي (${rows.length} حجز)</td><td dir="auto" class="num">${esc(totalText)}</td></tr></tfoot>
    </table>
    <footer class="doc-foot">
      <div>طُبع في ${new Date().toLocaleString('ar-EG')}</div>
      <div>${esc(centre.name || '')}</div>
    </footer>`);
}

// --- the ticket as an A4 sheet ----------------------------------------

export function printTicketPlaceholder({ centre, b, currency }) {
  const hasMoney = b.price != null && b.price !== '';
  const due = hasMoney ? Number(b.price || 0) - Number(b.amountPaid || 0) : null;
  const cash = (v) => (v == null || v === '' ? '—' : money(v, b.currency || currency));
  printDoc(`
    <div class="print-ticket-card">
      <div class="print-ticket-head">
        ${brandHead(centre)}
        <div class="print-ticket-badge">${b.snorkelOnly ? 'سنوركل' : 'غوص'}</div>
      </div>
      <div class="print-ticket-grid">
        <div><span>${partyOf(b).length > 1 ? `الضيوف (${partyOf(b).length})` : 'الاسم'}</span><b>${esc(partyOf(b).map(fullName).filter(Boolean).join(' · '))}</b></div>
        <div><span>الرحلة</span><b>${esc(b.tripName)}</b></div>
        <div><span>المركب</span>${boatField(b.boatName)}</div>
        <div><span>التاريخ</span><b>${esc(fmtDate(b.tripDate))}</b></div>
        <div><span>الوقت</span><b>${esc(b.tripTime ? `${b.tripTime}${b.slot ? ' ' + b.slot : ''}` : '—')}</b></div>
        <div><span>الغرفة</span><b>${esc(b.room)}</b></div>
        <div><span>الفندق</span><b>${esc(b.hotel || '—')}</b></div>
        <div><span>Pax / Inf</span><b>${esc(b.pax || 1)} / ${esc(b.infants || 0)}</b></div>
        <div><span>البائع</span><b>${esc(b.sellerName || '')}</b></div>
      </div>
      <div class="print-ticket-qr">
        ${qrSvg(ticketPayload(b), { size: 120 })}
        <div class="print-ticket-money">
          <div class="ptm-row"><span>السعر</span><b>${esc(cash(hasMoney ? b.price : null))}</b></div>
          <div class="ptm-row"><span>المدفوع</span><b>${esc(cash(hasMoney ? b.amountPaid : null))}</b></div>
          <div class="ptm-row due"><span>المتبقي</span><b>${esc(cash(due))}</b></div>
          <div class="print-ticket-serial" dir="ltr">${esc(b.serial)}</div>
        </div>
      </div>
    </div>`);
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
  return [own, ...extra];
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

  // header: centre name on the reading side, brand and trip type opposite
  if (logo) {
    // white mark on the navy card, exactly as the paper header has it
    const maxW = 360;
    const maxH = 96;
    const ratio = Math.min(maxW / logo.width, maxH / logo.height);
    const lw = logo.width * ratio;
    const lh = logo.height * ratio;
    x.drawImage(logo, 60, 24 + (maxH - lh) / 2, lw, lh);
  } else {
    x.fillStyle = '#ffffff';
    x.direction = 'ltr';
    x.textAlign = 'left';
    let nameSize = 46;
    x.font = `bold ${nameSize}px system-ui, sans-serif`;
    while (x.measureText(centre.name || '').width > W - 340 && nameSize > 22) {
      nameSize -= 2;
      x.font = `bold ${nameSize}px system-ui, sans-serif`;
    }
    x.fillText(centre.name || 'Dive Centre', 60, 92);
  }

  x.textAlign = rtl ? 'left' : 'right';
  x.font = '24px system-ui, sans-serif';
  x.fillStyle = '#93b0c6';
  x.fillText('Scubaworld', rtl ? 60 : W - 60, 60);
  x.fillStyle = '#e9b94a';
  x.font = 'bold 30px system-ui, sans-serif';
  x.fillText(b.snorkelOnly ? T.snorkel : T.dive, rtl ? 60 : W - 60, 100);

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

export async function shareTicket(b, centre) {
  const canvas = await ticketCanvas(b, centre);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  const file = new File([blob], `ticket-${b.serial}.png`, { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: `Ticket ${b.serial}` });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ticket-${b.serial}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return 'downloaded';
}
