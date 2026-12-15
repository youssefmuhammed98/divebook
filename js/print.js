// Printable documents and the customer ticket image.
//
// The ticket and the two A4 sheets (room/payment sheet, boat manifest) are
// placeholders until Youssef sends the paper forms he uses today. They print
// the real data so the fields are proven, with a plain layout that will be
// replaced. The manager's sales report is a finished layout.

import { esc, money, fmtDate } from './ui.js';

function printDoc(inner, { landscape = false } = {}) {
  let area = document.getElementById('print-area');
  if (area) area.remove();
  area = document.createElement('div');
  area.id = 'print-area';
  area.className = landscape ? 'a4 landscape' : 'a4';
  area.innerHTML = inner;
  document.body.appendChild(area);
  document.body.classList.add('printing');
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

const draftBadge = `<div class="draft-badge">تصميم مبدئي — بانتظار الفورمة الورقية</div>`;

function header(centre, title, sub) {
  return `<header class="doc-head">
    <div class="doc-centre">${esc(centre.name || 'سنتر الغوص')}</div>
    <div class="doc-title">${esc(title)}</div>
    ${sub ? `<div class="doc-sub">${esc(sub)}</div>` : ''}
  </header>`;
}

// --- manager sales report (finished) ----------------------------------

export function printSalesReport({ centre, sellerName, from, to, rows, currency }) {
  const total = rows.reduce((a, r) => a + Number(r.amountPaid || 0), 0);
  const body = rows
    .map(
      (r) => `<tr>
        <td>${fmtDate(r.tripDate)}</td>
        <td>${esc(r.tripName)}</td>
        <td>${esc(r.room)}</td>
        <td>${esc(r.hotel)}</td>
        <td class="num">${money(r.amountPaid, r.currency || currency)}</td>
      </tr>`,
    )
    .join('');
  const html = `
    ${header(centre, 'تقرير مبيعات', `${sellerName} — من ${fmtDate(from)} إلى ${fmtDate(to)}`)}
    <table class="doc-table">
      <thead><tr><th>التاريخ</th><th>الرحلة</th><th>الغرفة</th><th>الفندق</th><th class="num">المبلغ</th></tr></thead>
      <tbody>${body || '<tr><td colspan="5" class="empty">لا توجد حجوزات في هذه الفترة</td></tr>'}</tbody>
      <tfoot><tr><td colspan="4">الإجمالي (${rows.length} حجز)</td><td class="num">${money(total, currency)}</td></tr></tfoot>
    </table>
    <footer class="doc-foot">
      <div>طُبع في ${new Date().toLocaleString('ar-EG')}</div>
      <div>${esc(centre.name || '')}</div>
    </footer>`;
  printDoc(html);
}

// --- placeholders waiting on the paper forms ---------------------------

export function printRoomSheetPlaceholder({ centre, tripDate, tripName, boatName, rows, currency }) {
  const html = `
    ${draftBadge}
    ${header(centre, 'ورقة الغرفة والدفع', `${fmtDate(tripDate)} — ${tripName} — ${boatName}`)}
    <table class="doc-table">
      <thead><tr><th>رقم الغرفة</th><th>سريل التكت</th><th>الفندق</th><th>العميل</th><th class="num">عليه كام</th></tr></thead>
      <tbody>${rows
        .map(
          (r) => `<tr><td>${esc(r.room)}</td><td>${esc(r.serial)}</td><td>${esc(r.hotel)}</td>
          <td>${esc(r.lastName)} ${esc(r.firstName)}</td><td class="num">${money(r.amountPaid, r.currency || currency)}</td></tr>`,
        )
        .join('')}</tbody>
      <tfoot><tr><td colspan="4">الإجمالي</td><td class="num">${money(
        rows.reduce((a, r) => a + Number(r.amountPaid || 0), 0),
        currency,
      )}</td></tr></tfoot>
    </table>
    <div class="placeholder-note">هذه البيانات هي المطلوبة للورقة. الشكل النهائي هيتظبط على الفورمة اللي هتبعتها.</div>`;
  printDoc(html);
}

export function printManifestPlaceholder({ centre, tripDate, tripName, boatName, rows }) {
  const html = `
    ${draftBadge}
    ${header(centre, 'قائمة المركب', `${fmtDate(tripDate)} — ${tripName} — ${boatName}`)}
    <table class="doc-table compact">
      <thead><tr><th>#</th><th>الاسم الأول</th><th>الاسم الأخير</th><th>تاريخ الميلاد</th><th>البلد</th><th>ذكر/أنثى</th><th>رقم الجواز</th><th>الغرفة</th><th>الفندق</th></tr></thead>
      <tbody>${rows
        .map(
          (r, i) => `<tr><td>${i + 1}</td><td>${esc(r.firstName)}</td><td>${esc(r.lastName)}</td>
          <td>${fmtDate(r.dob)}</td><td>${esc(r.nationality)}</td><td>${r.sex === 'F' ? 'أنثى' : r.sex === 'M' ? 'ذكر' : '—'}</td>
          <td class="ltr">${esc(r.passportNumber)}</td><td>${esc(r.room)}</td><td>${esc(r.hotel)}</td></tr>`,
        )
        .join('')}</tbody>
    </table>
    <div class="placeholder-note">البيانات كاملة؛ الشكل النهائي هيتبني على فورمة البوت ليست بتاعتك.</div>`;
  printDoc(html, { landscape: true });
}

export function printTicketPlaceholder({ centre, b, currency }) {
  const html = `
    ${draftBadge}
    ${header(centre, 'تكت حجز', `سريل ${b.serial}`)}
    <div class="ticket-grid">
      <div><span>التاريخ</span><b>${fmtDate(b.tripDate)}</b></div>
      <div><span>الرحلة</span><b>${esc(b.tripName)}</b></div>
      <div><span>المركب</span><b>${esc(b.boatName)}</b></div>
      <div><span>الفندق</span><b>${esc(b.hotel)}</b></div>
      <div><span>الغرفة</span><b>${esc(b.room)}</b></div>
      <div><span>البائع</span><b>${esc(b.sellerName)}</b></div>
      <div><span>العميل</span><b>${esc(b.firstName)} ${esc(b.lastName)}</b></div>
      <div><span>الجواز</span><b class="ltr">${esc(b.passportNumber)}</b></div>
      <div><span>السعر</span><b>${money(b.price, b.currency || currency)}</b></div>
      <div><span>المدفوع</span><b>${money(b.amountPaid, b.currency || currency)}</b></div>
    </div>
    <div class="placeholder-note">الشكل النهائي للتكت هيتبني على فورمة التكت اللي بتبعتها.</div>`;
  printDoc(html);
}

// --- ticket image for the customer -------------------------------------

export function ticketCanvas(b, centre) {
  const W = 900;
  const H = 1240;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#0b4a5a';
  x.fillRect(0, 0, W, 190);
  x.fillStyle = '#ffffff';
  x.direction = 'rtl';
  x.textAlign = 'right';
  let nameSize = 44;
  x.font = `bold ${nameSize}px system-ui, sans-serif`;
  while (x.measureText(centre.name || '').width > W - 120 && nameSize > 22) {
    nameSize -= 2;
    x.font = `bold ${nameSize}px system-ui, sans-serif`;
  }
  x.fillText(centre.name || 'Dive Centre', W - 60, 88);
  x.textAlign = 'left';
  x.direction = 'ltr';
  x.font = '28px system-ui, sans-serif';
  x.fillText('Booking ticket', 60, 140);
  x.textAlign = 'right';
  x.font = 'bold 34px system-ui, sans-serif';
  x.fillText(b.serial, W - 60, 140);

  const rows = [
    ['Trip date', fmtDate(b.tripDate)],
    ['Trip', b.tripName],
    ['Boat', b.boatName],
    ['Hotel', b.hotel],
    ['Room', b.room],
    ['Guest', `${b.firstName} ${b.lastName}`],
    ['Passport', b.passportNumber],
    ['Price', money(b.price, b.currency)],
    ['Paid', money(b.amountPaid, b.currency)],
    ['Seller', b.sellerName],
  ];
  let y = 280;
  x.textAlign = 'left';
  for (const [k, v] of rows) {
    x.fillStyle = '#5b6b74';
    x.font = '26px system-ui, sans-serif';
    x.fillText(k, 60, y);
    x.fillStyle = '#10262e';
    x.font = 'bold 34px system-ui, sans-serif';
    x.fillText(String(v || ''), 340, y);
    x.strokeStyle = '#e3e8ea';
    x.beginPath();
    x.moveTo(60, y + 26);
    x.lineTo(W - 60, y + 26);
    x.stroke();
    y += 82;
  }
  x.fillStyle = '#0b4a5a';
  x.fillRect(0, H - 110, W, 110);
  x.fillStyle = '#ffffff';
  x.font = '26px system-ui, sans-serif';
  x.textAlign = 'center';
  x.fillText(centre.phone || '', W / 2, H - 60);
  return c;
}

export async function shareTicket(b, centre) {
  const canvas = ticketCanvas(b, centre);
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
