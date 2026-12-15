// Dive centre booking app: state, routing, screens.
import { openDb, meta, store, local, setCentreKey, randomB64, keyToCode, codeToKey, newPinRecord, verifyPin, requestPersistent, storageEstimate } from './db.js';
import { syncNow, setSyncUrl, startAutoSync } from './sync.js';
import { MrzScanner, interpret, verifyRaw, checkField } from './mrz.js';
import { $, $$, esc, on, money, todayISO, fmtDate, monthLabel, thisMonth, toast, sheet, busy, sum, roomCount, uid } from './ui.js';
import { DEFAULT_SYNC_URL } from './config.js';
import { printSalesReport, printRoomSheetPlaceholder, printManifestPlaceholder, printTicketPlaceholder, shareTicket, ticketCanvas } from './print.js';

const state = {
  accounts: [],
  account: null,
  bookings: [],
  captures: [],
  centre: { name: '', phone: '' },
  scan: null,
  syncStatus: '',
};

const scanner = new MrzScanner({ base: './' });

const isManager = () => state.account && state.account.role === 'manager';
const isSeller = () => state.account && state.account.role === 'seller';
const canEdit = (b) => isSeller() && b && b.sellerId === state.account.id;
const visibleBookings = () => (isManager() ? state.bookings : state.bookings.filter((b) => b.sellerId === state.account.id));
const currency = () => state.centre.currency || 'EUR';

async function reload() {
  state.accounts = (await store.list('account')).sort((a, b) => a.name.localeCompare(b.name));
  state.bookings = (await store.list('booking')).sort((a, b) => (a.tripDate < b.tripDate ? 1 : -1));
  state.captures = (await store.list('capture')).sort((a, b) => (a.at < b.at ? 1 : -1));
}

// --- boot --------------------------------------------------------------

export async function boot() {
  await openDb();
  await requestPersistent();
  const centreKey = await meta.get('centreKey');
  if (!centreKey) {
    renderSetup();
    return;
  }
  await setCentreKey(centreKey);
  state.centre = (await meta.get('centre')) || state.centre;
  await reload();
  if (state.accounts.length === 0) {
    // Nothing synced yet on this device.
    renderJoin();
    return;
  }
  startAutoSync((r) => {
    state.syncStatus = r.error ? 'تعذر المزامنة' : r.offline ? 'بدون نت' : 'متزامن';
    const el = $('#sync-chip');
    if (el) el.textContent = state.syncStatus;
  });
  route(location.hash || '#/login');
}

function route(hash) {
  const [path, arg] = hash.replace(/^#\/?/, '').split('/');
  const routes = {
    '': renderLogin,
    login: renderLogin,
    home: renderHome,
    new: renderNew,
    review: renderReview,
    booking: (id) => renderBooking(arg),
    list: renderList,
    month: renderMonth,
    manager: renderManager,
    report: renderReport,
    quality: renderQuality,
    settings: renderSettings,
    setup: renderSetup,
    join: renderJoin,
  };
  const fn = routes[path] || renderLogin;
  if (!['setup', 'join'].includes(path) && !state.account && !['login'].includes(path)) {
    location.hash = '#/login';
    return;
  }
  fn(arg);
}

window.addEventListener('hashchange', () => route(location.hash));

function app(html) {
  document.querySelectorAll('.sheet-back').forEach((e) => e.remove());
  const root = $('#app');
  root.innerHTML = html;
  window.scrollTo(0, 0);
}

function topbar(title, { back = null, actions = '' } = {}) {
  return `<header class="topbar">
    ${back ? `<button class="icon-btn" data-back="${back}">→</button>` : '<span class="icon-btn ghost"></span>'}
    <div class="topbar-title">${esc(title)}</div>
    <div class="topbar-actions">${actions}</div>
  </header>`;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-back]');
  if (b) {
    location.hash = b.dataset.back;
  }
  const go = e.target.closest('[data-go]');
  if (go) {
    location.hash = go.dataset.go;
  }
});

// --- setup / join / login ---------------------------------------------

function renderSetup() {
  app(`<div class="screen center">
    <h1 class="brand">سنتر الغوص</h1>
    <p class="muted">أول تشغيل على هذا الجهاز. اعمل حساب المدير الأول.</p>
    <form id="setup-form" class="card form">
      <label>اسم السنتر<input name="centre" required placeholder="مثال: سنتر الغوص — الغردقة"></label>
      <label>رقم التليفون (يظهر على التكت)<input name="phone" inputmode="tel" placeholder="+20..."></label>
      <label>عملة البيع
        <select name="currency">
          <option value="EUR">EUR €</option>
          <option value="USD">USD $</option>
          <option value="EGP">EGP ج.م</option>
          <option value="GBP">GBP £</option>
        </select>
      </label>
      <label>اسم المدير<input name="mname" required placeholder="اسمك"></label>
      <label>رقم سري للمدير (٤ أرقام أو أكتر)<input name="mpin" type="password" inputmode="numeric" required minlength="4"></label>
      <button class="primary" type="submit">ابدأ</button>
    </form>
    <button class="ghost" data-go="#/join">عندي كود السنتر — جهاز تاني</button>
  </div>`);
  $('#setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const centreKey = randomB64(20);
    await meta.set('centreKey', centreKey);
    await setCentreKey(centreKey);
    state.centre = { name: f.get('centre'), phone: f.get('phone'), currency: f.get('currency') };
    await meta.set('centre', state.centre);
    const pin = await newPinRecord(String(f.get('mpin')));
    await store.put('account', { name: f.get('mname'), role: 'manager', active: true, createdAt: new Date().toISOString(), ...pin });
    await reload();
    renderRecovery(centreKey);
  });
}

function renderRecovery(centreKey) {
  const code = keyToCode(centreKey);
  app(`<div class="screen center">
    <h1 class="brand">كود الجهاز التاني</h1>
    <p class="muted">الكود ده بيفتح نفس البيانات على تليفون المدير. صوّره أو ابعته لنفسك. محدش تاني يقدر يفتح البيانات من غيره.</p>
    <div class="recovery-code">${esc(code)}</div>
    <button class="primary" id="copy-code">انسخ الكود</button>
    <button class="ghost" id="to-login">تمام، كمّل</button>
  </div>`);
  $('#copy-code').onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast('تم النسخ');
    } catch (e) {
      toast('انسخه باليد', 'warn');
    }
  };
  $('#to-login').onclick = () => {
    location.hash = '#/login';
  };
}

async function renderJoin() {
  app(`<div class="screen center">
    <h1 class="brand">جهاز جديد</h1>
    <p class="muted">اكتب كود السنتر اللي ظهر على تليفون البيع.</p>
    <form id="join-form" class="card form">
      <label>كود السنتر<input name="code" required autocomplete="off" placeholder="XXXX-XXXX-XXXX-…"></label>
      <label>عنوان المزامنة<input name="url" dir="ltr" value="${esc(await meta.get('syncUrl', DEFAULT_SYNC_URL))}"></label>
      <button class="primary" type="submit">افتح البيانات</button>
    </form>
  </div>`);
  $('#join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const key = codeToKey(form.get('code'));
    if (!key) return toast('الكود مش مظبوط', 'err');
    await setSyncUrl(form.get('url') || '');
    await meta.set('centreKey', key);
    await setCentreKey(key);
    const r = await syncNow({ force: true });
    await reload();
    if (!state.accounts.length) return toast('مفيش بيانات — اتأكد من الكود والنت', 'err');
    state.centre = (await meta.get('centre')) || state.centre;
    location.hash = '#/login';
  });
}

function renderLogin() {
  if (state.account) return (location.hash = '#/home');
  app(`<div class="screen">
    <h1 class="brand center">${esc(state.centre.name || 'سنتر الغوص')}</h1>
    <p class="muted center">اختار اسمك واكتب الرقم السري</p>
    <div class="accounts">
      ${state.accounts
        .filter((a) => a.active !== false)
        .map(
          (a) => `<button class="account" data-account="${a.id}">
            <span class="avatar">${esc((a.name || '?').slice(0, 1))}</span>
            <span>${esc(a.name)}</span>
            <span class="role">${a.role === 'manager' ? 'مدير' : 'بائع'}</span>
          </button>`,
        )
        .join('')}
    </div>
    <div class="center" style="margin-top:24px"><button class="ghost small" data-go="#/join">جهاز جديد؟ ادخل كود السنتر</button></div>
  </div>`);
  $('#app').onclick = (e) => {
    const t = e.target.closest('[data-account]');
    if (t) pinSheet(state.accounts.find((a) => a.id === t.dataset.account));
  };
}

function pinSheet(account) {
  if (!account) return;
  const s = sheet(`<div class="pin-head">${esc(account.name)}</div>
    <div class="pin-dots" id="pin-dots"></div>
    <div class="keypad" id="keypad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
      <button data-k="del">⌫</button><button data-k="0">0</button><button data-k="ok">✓</button>
    </div>`);
  let pin = '';
  const dots = $('#pin-dots', s.el);
  const paint = () => (dots.innerHTML = pin.replace(/./g, '●').padEnd(Math.max(4, pin.length), '·'));
  paint();
  $('#keypad', s.el).addEventListener('click', async (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (k === 'del') pin = pin.slice(0, -1);
    else if (k === 'ok') {
      const ok = await verifyPin(account, pin);
      if (!ok) {
        pin = '';
        paint();
        toast('الرقم السري غلط', 'err');
        return;
      }
      state.account = account;
      await meta.set('lastAccount', account.id);
      s.close();
      location.hash = '#/home';
      return;
    } else if (pin.length < 8) pin += k;
    paint();
  });
}

// --- home --------------------------------------------------------------

function renderHome() {
  const mine = visibleBookings();
  const today = mine.filter((b) => b.tripDate === todayISO());
  const month = thisMonth();
  const monthRows = mine.filter((b) => (b.tripDate || '').startsWith(month));
  app(`<div class="screen">
    ${topbar(state.account.name, {
      actions: `<button class="icon-btn" data-go="#/settings">⚙</button>`,
    })}
    <div class="hero">
      <div class="hero-row"><span>النهاردة</span><b>${today.length} حجز</b></div>
      <div class="hero-row"><span>تحصيل النهاردة</span><b>${money(sum(today, (b) => b.amountPaid), currency())}</b></div>
      <div class="hero-row"><span>${monthLabel(month)}</span><b>${monthRows.length} حجز · ${money(sum(monthRows, (b) => b.amountPaid), currency())}</b></div>
    </div>
    <div class="grid2">
      ${isSeller() ? '<button class="tile primary" data-go="#/new"><span>＋</span>بيع جديد</button>' : ''}
      <button class="tile" data-go="#/list"><span>📋</span>${isManager() ? 'كل الحجوزات' : 'حجوزاتي'}</button>
      ${isSeller() ? '<button class="tile" data-go="#/month"><span>📈</span>شهري</button>' : ''}
      ${isManager() ? '<button class="tile" data-go="#/manager"><span>📊</span>لوحة المدير</button>' : ''}
      ${isManager() ? '<button class="tile" data-go="#/report"><span>🖨</span>تقرير مبيعات</button>' : ''}
    </div>
    <h2 class="section">رحلات النهاردة</h2>
    ${today.length ? today.map(bookingRow).join('') : '<div class="empty">مفيش حجوزات النهاردة</div>'}
    <div class="sync-row"><span id="sync-chip">${esc(state.syncStatus || '…')}</span><button class="ghost small" id="sync-now">مزامنة دلوقتي</button></div>
  </div>`);
  $('#sync-now').onclick = async () => {
    const r = await syncNow({ force: true });
    toast(r.error ? 'المزامنة فشلت' : r.offline ? 'مفيش نت' : `تم (${r.pushed || 0}↑ ${r.pulled || 0}↓)`, r.error ? 'err' : 'ok');
    await reload();
    renderHome();
  };
}

function bookingRow(b) {
  return `<a class="row" href="#/booking/${b.id}">
    <div class="row-main">
      <div class="row-title">${esc(b.firstName)} ${esc(b.lastName)} <span class="serial">${esc(b.serial)}</span></div>
      <div class="row-sub">${fmtDate(b.tripDate)} · ${esc(b.tripName)} · ${esc(b.boatName)} · غرفة ${esc(b.room)}</div>
      <div class="row-sub">${esc(b.hotel)}${isManager() ? ' · ' + esc(b.sellerName) : ''}</div>
    </div>
    <div class="row-amount">${money(b.amountPaid, b.currency)}</div>
  </a>`;
}

// --- new booking: capture ---------------------------------------------

function renderNew() {
  app(`<div class="screen">
    ${topbar('بيع جديد', { back: '#/home' })}
    <div class="capture-choices">
      <button class="tile primary big" id="cam-btn"><span>📷</span>صوّر الجواز</button>
      <button class="tile" id="file-btn"><span>🖼️</span>من صورة في الجهاز</button>
      <button class="tile" id="type-btn"><span>⌨️</span>اكتب سطور الجواز</button>
    </div>
    <p class="hint">القراءة من سطرين الـ MRZ اللي تحت في صفحة الجواز. لو القراءة مش مظبوطة، التطبيق هيقولك أنهي خانة غلط ويخليك تكتبها.</p>
    <input type="file" id="file-input" accept="image/*" hidden>
  </div>`);

  $('#cam-btn').onclick = openCamera;
  $('#file-btn').onclick = () => $('#file-input').click();
  $('#file-input').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (readInFlight) return; // a second tap while a read is running changes nothing
    await runRead((onProgress) => scanner.readImage(file, onProgress));
  };
  $('#type-btn').onclick = manualMrzSheet;
}

function stepText(s) {
  const map = {
    'loading-engine': 'تحميل قارئ الجواز…',
    'reading:band': 'قراءة سطر الجواز…',
    'reading:lower-half': 'قراءة تانية…',
    'reading:bottom-third': 'قراءة تالتة…',
    'reading:bottom-fifth': 'قراءة رابعة…',
    'reading:sweep-70': 'قراءة خامسة…',
    'reading:sweep-82': 'قراءة سادسة…',
  };
  return map[s] || 'جارٍ القراءة…';
}

// One read at a time. A second tap on the camera or the file picker while a
// read is running is ignored instead of starting a second read over the top of
// the first, and the busy overlay is cleared on every exit path.
let readInFlight = false;

async function runRead(reader) {
  if (readInFlight) return null;
  readInFlight = true;
  const handle = busy('تحميل قارئ الجواز…');
  try {
    const out = await reader((st) => handle.text(stepText(st)));
    handle.done();
    if (out && out.fields) {
      state.scan = { ...out, source: out.source || 'ocr', at: new Date().toISOString() };
      location.hash = '#/review';
      return out;
    }
    sheet(`<div class="pad">
        <h3>مقدرتش أقرأ الجواز</h3>
        <p class="muted">جرّب تاني وإيدك ثابتة، والنور على السطرين اللي تحت. أو اكتب السطرين بنفسك.</p>
        <button class="primary" data-close>تمام</button>
        <button class="ghost" id="type-now">اكتب السطرين</button>
      </div>`);
    setTimeout(() => {
      const t = document.getElementById('type-now');
      if (t) t.onclick = manualMrzSheet;
    }, 0);
    return null;
  } catch (e) {
    toast('حصل خطأ في القراءة: ' + (e.message || e), 'err');
    return null;
  } finally {
    handle.done();
    readInFlight = false;
  }
}

async function openCamera() {
  const s = sheet(`<div class="cam-wrap" id="cam-wrap">
      <video id="cam" playsinline autoplay muted></video>
      <div class="cam-guide" id="cam-guide"></div>
      <div class="cam-hint">خلّي السطرين اللي تحت الجواز جوه الإطار</div>
      <div class="cam-actions">
        <button class="ghost" data-close>إلغاء</button>
        <button class="primary" id="shoot">التقط</button>
      </div>
    </div>`);
  const video = $('#cam', s.el);
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (e) {
    s.close();
    return toast('الكاميرا مش متاحة — استخدم صورة من الجهاز', 'err');
  }
  video.srcObject = stream;
  await video.play();
  const wrap = $('#cam-wrap', s.el);
  const ratio = video.videoWidth / video.videoHeight;
  wrap.style.aspectRatio = String(ratio);
  const guide = { left: 0.03, top: 0.52, width: 0.94, height: 0.4 };
  const g = $('#cam-guide', s.el);
  g.style.left = guide.left * 100 + '%';
  g.style.top = guide.top * 100 + '%';
  g.style.width = guide.width * 100 + '%';
  g.style.height = guide.height * 100 + '%';
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  s.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || e.target === s.el) stop();
  });
  const shoot = $('#shoot', s.el);
  shoot.onclick = async () => {
    if (readInFlight || shoot.disabled) return;
    shoot.disabled = true;
    await runRead(async () => {
      const r = await scanner.readFrame(video, guide);
      return { ...r, source: 'camera' };
    });
    stop();
    s.close();
  };
}

function manualMrzSheet() {
  const s = sheet(`<div class="pad">
    <h3>اكتب سطرين الـ MRZ</h3>
    <p class="muted">السطرين اللي تحت في صفحة الجواز، 44 حرف كل سطر. التطبيق هيتحقق من الأرقام.</p>
    <textarea id="mrz-text" rows="4" dir="ltr" spellcheck="false" placeholder="P<EGY...&#10;A1234567..."></textarea>
    <button class="primary" id="mrz-go">تحقق</button>
    <div id="mrz-out" class="check-out"></div>
  </div>`);
  $('#mrz-go', s.el).onclick = () => {
    const out = interpret($('#mrz-text', s.el).value);
    const box = $('#mrz-out', s.el);
    if (!out || !out.fields) {
      box.innerHTML = `<div class="err">السطرين مش مفهومين. اتأكد إن كل سطر 44 حرف.</div>`;
      return;
    }
    const fails = fieldFailures(out.check);
    box.innerHTML = fails.length
      ? `<div class="err">التحقق فشل في: ${fails.map(fieldLabel).join('، ')}</div>`
      : `<div class="ok">كل الأرقام مطابقة ✓</div>`;
    if (!fails.length) {
      state.scan = { ...out, source: 'typed', at: new Date().toISOString() };
      s.close();
      location.hash = '#/review';
    }
  };
}

function fieldFailures(check) {
  if (!check || check.error) return ['mrz'];
  const map = { docNumber: 'passportNumber', dob: 'dob', expiry: 'passportExpiry', personal: 'personal', composite: 'composite' };
  return Object.entries(map)
    .filter(([k]) => check[k] === false)
    .map(([, v]) => v);
}

function fieldLabel(f) {
  return (
    {
      passportNumber: 'رقم الجواز',
      dob: 'تاريخ الميلاد',
      passportExpiry: 'تاريخ انتهاء الجواز',
      personal: 'الرقم الشخصي',
      composite: 'الرقم الشامل',
      mrz: 'السطور',
    }[f] || f
  );
}

// --- review and save ---------------------------------------------------

function renderReview() {
  const scan = state.scan;
  if (!scan) return (location.hash = '#/new');
  const f = scan.fields;
  const digits = scan.digits;
  const trips = [...new Set(state.bookings.map((x) => x.tripName).filter(Boolean))];
  const boats = [...new Set(state.bookings.map((x) => x.boatName).filter(Boolean))];
  const hotels = [...new Set(state.bookings.map((x) => x.hotel).filter(Boolean))];

  app(`<div class="screen">
    ${topbar('بيانات الجواز', { back: '#/new' })}
    ${scan.namesMissing ? '<div class="warn">السطر الأول (الأسماء) مقروءش — اكتب الاسم الأول والأخير من الجواز.</div>' : ''}
    ${!digits ? '<div class="warn">مفيش أرقام تحقق — راجع كل خانة بعينك.</div>' : ''}
    <form id="review-form" class="form">
      <div class="field-grid">
        ${textField('lastName', 'الاسم الأخير (Surname)', f.lastName, { ltr: true, required: true })}
        ${textField('firstName', 'الاسم الأول', f.firstName, { ltr: true, required: true })}
        ${textField('passportNumber', 'رقم الجواز', f.passportNumber, { ltr: true, required: true, check: 'passportNumber', digits })}
        ${textField('dob', 'تاريخ الميلاد', f.dob, { type: 'date', required: true, check: 'dob', digits })}
        ${selectField('sex', 'النوع', f.sex, [['M', 'ذكر M'], ['F', 'أنثى F'], ['X', 'غير محدد X']])}
        ${textField('nationality', 'الجنسية (٣ حروف)', f.nationality, { ltr: true, maxlength: 3 })}
        ${textField('passportExpiry', 'انتهاء الجواز', f.passportExpiry, { type: 'date', check: 'passportExpiry', digits })}
        ${textField('issuingCountry', 'بلد الإصدار', f.issuingCountry, { ltr: true, maxlength: 3 })}
      </div>
      <label class="check">
        <input type="checkbox" name="namesVerified" id="names-verified">
        <span>راجعت الاسم والجنسية والنوع على صورة الجواز (دول مش محميين برقم تحقق)</span>
      </label>

      <h2 class="section">بيانات الغوص (ملف الضيف — CDWS)</h2>
      <label class="check">
        <input type="checkbox" name="snorkelOnly" id="snorkel-only">
        <span>سنوركل فقط — مش محتاج شهادة غوص</span>
      </label>
      <div class="field-grid" id="dive-fields">
        ${textField('certLevel', 'مستوى الشهادة', '', { list: 'cert-list', required: true, ltr: true })}
        ${textField('certOrg', 'جهة الإصدار', '', { list: 'org-list', required: true, ltr: true })}
        ${textField('loggedDives', 'عدد الغطسات المسجلة', '', { type: 'number', step: '1' })}
        ${textField('lastDiveDate', 'تاريخ آخر غطسة', '', { type: 'date' })}
      </div>
      <datalist id="cert-list">${['Open Water', 'Advanced Open Water', 'Rescue', 'Divemaster', 'Instructor'].map((t) => `<option value="${t}">`).join('')}</datalist>
      <datalist id="org-list">${['PADI', 'SSI', 'CMAS', 'NAUI', 'SDI/TDI', 'BSAC'].map((t) => `<option value="${t}">`).join('')}</datalist>

      <h2 class="section">الرحلة</h2>
      <div class="field-grid">
        ${textField('tripDate', 'تاريخ الرحلة', todayISO(), { type: 'date', required: true })}
        ${textField('tripName', 'الرحلة', '', { required: true, list: 'trip-list' })}
        ${textField('boatName', 'المركب', '', { required: true, list: 'boat-list' })}
        ${textField('hotel', 'الفندق', '', { required: true, list: 'hotel-list' })}
        ${textField('room', 'رقم الغرفة', '', { required: true, hint: 'لو أكتر من غرفة: 112, 114' })}
        ${textField('price', 'السعر', '', { type: 'number', required: true, step: '0.01' })}
        ${textField('amountPaid', 'المدفوع', '', { type: 'number', step: '0.01' })}
        ${selectField('currency', 'العملة', currency(), Object.keys({ EUR: 1, USD: 1, EGP: 1, GBP: 1 }).map((c) => [c, c]))}
      </div>
      <datalist id="trip-list">${trips.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
      <datalist id="boat-list">${boats.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
      <datalist id="hotel-list">${hotels.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
      <label>ملاحظات<input name="notes"></label>
      <button class="primary big" type="submit">احفظ التكت</button>
      <div id="review-err" class="err"></div>
    </form>
  </div>`);

  const form = $('#review-form');
  const recheck = () => {
    for (const field of ['passportNumber', 'dob', 'passportExpiry']) {
      const input = form.querySelector(`[name="${field}"]`);
      const chip = form.querySelector(`[data-chip="${field}"]`);
      if (!chip) continue;
      const r = checkField(field, input.value, digits);
      if (!r.checked) {
        chip.className = 'chip';
        chip.textContent = 'مش محمي';
        continue;
      }
      chip.className = 'chip ' + (r.ok ? 'ok' : 'bad');
      chip.textContent = r.ok ? 'مطابق ✓' : 'مش مطابق ✗';
    }
  };
  recheck();
  const snorkelBox = $('#snorkel-only');
  const diveFields = $('#dive-fields');
  const syncSnorkel = () => {
    const on = snorkelBox.checked;
    diveFields.style.opacity = on ? '0.45' : '1';
    for (const el of diveFields.querySelectorAll('input')) {
      el.disabled = on;
      if (on) el.value = '';
    }
  };
  snorkelBox.addEventListener('change', syncSnorkel);
  form.addEventListener('input', (e) => {
    if (['passportNumber', 'dob', 'passportExpiry'].includes(e.target.name)) recheck();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    const errBox = $('#review-err');
    const problems = [];
    for (const field of ['lastName', 'firstName', 'passportNumber', 'dob', 'tripDate', 'tripName', 'boatName', 'hotel', 'room', 'price']) {
      if (!String(v[field] || '').trim()) problems.push(fieldLabel(field) + ' ناقص');
    }
    for (const field of ['passportNumber', 'dob', 'passportExpiry']) {
      const r = checkField(field, v[field], digits);
      if (r.checked && !r.ok) problems.push(`${fieldLabel(field)} مش مطابق لرقم التحقق — اكتبه صح من الجواز`);
    }
    if (!v.namesVerified) problems.push('علّم إنك راجعت الاسم والجنسية والنوع');
    if (!v.snorkelOnly) {
      if (!String(v.certLevel || '').trim()) problems.push('مستوى الشهادة ناقص');
      if (!String(v.certOrg || '').trim()) problems.push('جهة إصدار الشهادة ناقصة');
    }
    if (problems.length) {
      errBox.innerHTML = problems.map((p) => `<div>• ${esc(p)}</div>`).join('');
      toast('لسه فيه حاجات ناقصة', 'err');
      return;
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'بيتحفظ…';
    try {
      const saved = await saveBooking(v);
      state.scan = null;
      location.hash = '#/booking/' + saved.id;
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'احفظ التكت';
      toast('مقدرتش أحفظ: ' + (err.message || err), 'err');
    }
  });
}

function textField(name, label, value, opts = {}) {
  return `<label><span class="lbl-row">${esc(label)}${opts.check ? `<span class="chip" data-chip="${opts.check}"></span>` : ''}</span>
    <span class="input-wrap">
      <input name="${name}" value="${esc(value || '')}" ${opts.type ? `type="${opts.type}"` : ''} ${opts.required ? 'required' : ''}
        ${opts.ltr ? 'dir="ltr" class="ltr"' : ''} ${opts.maxlength ? `maxlength="${opts.maxlength}"` : ''}
        ${opts.step ? `step="${opts.step}"` : ''} ${opts.list ? `list="${opts.list}"` : ''} ${opts.type === 'number' ? 'inputmode="decimal"' : ''}>
    </span>
    ${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}
  </label>`;
}

function selectField(name, label, value, options) {
  return `<label>${esc(label)}
    <select name="${name}">
      ${options.map(([val, text]) => `<option value="${esc(val)}" ${String(value) === String(val) ? 'selected' : ''}>${esc(text)}</option>`).join('')}
    </select>
  </label>`;
}

async function nextSerial(tripDate) {
  const day = (tripDate || todayISO()).slice(2).replace(/-/g, '');
  const prefix = state.centre.serialPrefix || 'HRG';
  const sameDay = state.bookings.filter((x) => (x.serial || '').startsWith(`${prefix}-${day}`)).length;
  let n = sameDay + 1;
  let serial = `${prefix}-${day}-${String(n).padStart(3, '0')}`;
  while (state.bookings.some((x) => x.serial === serial)) {
    n++;
    serial = `${prefix}-${day}-${String(n).padStart(3, '0')}`;
  }
  return serial;
}

async function saveBooking(v) {
  const scan = state.scan;
  const id = uid();
  const serial = await nextSerial(v.tripDate);
  const record = {
    id,
    serial,
    tripDate: v.tripDate,
    tripName: v.tripName.trim(),
    boatName: v.boatName.trim(),
    hotel: v.hotel.trim(),
    room: v.room.trim(),
    roomsCount: roomCount(v.room),
    price: Number(v.price || 0),
    amountPaid: Number(v.amountPaid || 0) || 0,
    currency: v.currency,
    sellerId: state.account.id,
    sellerName: state.account.name,
    firstName: v.firstName.trim(),
    lastName: v.lastName.trim(),
    dob: v.dob,
    sex: v.sex,
    nationality: v.nationality.toUpperCase().trim(),
    issuingCountry: v.issuingCountry.toUpperCase().trim(),
    passportExpiry: v.passportExpiry,
    passportNumber: v.passportNumber.toUpperCase().trim(),
    mrzRaw: scan.raw || '',
    mrzDigits: scan.digits || null,
    check: scan.check || null,
    namesVerified: !!v.namesVerified,
    snorkelOnly: !!v.snorkelOnly,
    certLevel: v.snorkelOnly ? '' : (v.certLevel || '').trim(),
    certOrg: v.snorkelOnly ? '' : (v.certOrg || '').trim(),
    loggedDives: v.snorkelOnly ? null : v.loggedDives === '' ? null : Number(v.loggedDives),
    lastDiveDate: v.snorkelOnly ? '' : v.lastDiveDate || '',
    notes: (v.notes || '').trim(),
    source: scan.source,
    createdAt: new Date().toISOString(),
  };
  await store.put('booking', record, id);

  const failed = fieldFailures(scan.check);
  const capture = {
    id: uid(),
    at: new Date().toISOString(),
    sellerId: state.account.id,
    sellerName: state.account.name,
    bookingId: id,
    source: scan.source,
    attempts: (scan.attempts || []).length,
    ms: (scan.attempts || []).reduce((a, x) => a + (x.ms || 0), 0),
    allDigitsPassed: failed.length === 0,
    failedFields: failed,
    namesMissing: !!scan.namesMissing,
    firstTry: failed.length === 0 && !scan.namesMissing,
  };
  await store.put('capture', capture);
  await reload();
  syncNow();
  return record;
}

// --- booking detail ----------------------------------------------------

function renderBooking(id) {
  const bk = state.bookings.find((x) => x.id === id);
  if (!bk) return app(`<div class="screen">${topbar('الحجز', { back: '#/list' })}<div class="empty">الحجز مش موجود</div></div>`);
  const editable = canEdit(bk);
  app(`<div class="screen">
    ${topbar(bk.serial, { back: '#/list', actions: editable ? `<button class="icon-btn" id="del-btn">🗑</button>` : '' })}
    <div class="ticket-preview"><canvas id="ticket-canvas"></canvas></div>
    <div class="btn-row">
      <button class="primary" id="send-ticket">إرسال التكت للعميل</button>
      <button class="ghost" id="print-ticket">طباعة</button>
    </div>
    <h2 class="section">بيانات الحجز</h2>
    <div class="kv">
      ${kv('التاريخ', fmtDate(bk.tripDate))}
      ${kv('الرحلة', bk.tripName)}
      ${kv('المركب', bk.boatName)}
      ${kv('الفندق', bk.hotel)}
      ${kv('الغرفة', bk.room)}
      ${kv('السعر', money(bk.price, bk.currency))}
      ${kv('المدفوع', money(bk.amountPaid, bk.currency))}
      ${kv('البائع', bk.sellerName)}
    </div>
    <h2 class="section">بيانات الجواز</h2>
    <div class="kv">
      ${kv('الاسم', `${bk.firstName} ${bk.lastName}`)}
      ${kv('تاريخ الميلاد', fmtDate(bk.dob))}
      ${kv('الجنسية', bk.nationality)}
      ${kv('النوع', bk.sex === 'F' ? 'أنثى' : bk.sex === 'M' ? 'ذكر' : '—')}
      ${kv('رقم الجواز', bk.passportNumber, true)}
      ${kv('انتهاء الجواز', fmtDate(bk.passportExpiry))}
      ${kv('بلد الإصدار', bk.issuingCountry)}
    </div>
    <h2 class="section">بيانات الغوص (CDWS)</h2>
    <div class="kv">
      ${kv('نوع الرحلة', bk.snorkelOnly ? 'سنوركل فقط (معفي من الشهادة)' : 'غوص')}
      ${kv('مستوى الشهادة', bk.certLevel)}
      ${kv('جهة الإصدار', bk.certOrg)}
      ${kv('عدد الغطسات', bk.loggedDives == null ? '—' : String(bk.loggedDives))}
      ${kv('تاريخ آخر غطسة', bk.lastDiveDate ? fmtDate(bk.lastDiveDate) : '—')}
    </div>
    <h2 class="section">الأوراق</h2>
    <div class="stack">
      <button class="ghost" id="print-room">ورقة الغرفة والدفع (A4) <span class="badge">مبدئي</span></button>
      <button class="ghost" id="print-manifest">قائمة المركب (A4) <span class="badge">مبدئي</span></button>
    </div>
    ${bk.notes ? `<h2 class="section">ملاحظات</h2><div class="pad">${esc(bk.notes)}</div>` : ''}
  </div>`);

  const canvas = $('#ticket-canvas');
  const c = ticketCanvas(bk, state.centre);
  canvas.width = c.width;
  canvas.height = c.height;
  canvas.getContext('2d').drawImage(c, 0, 0);

  $('#send-ticket').onclick = async () => {
    try {
      const how = await shareTicket(bk, state.centre);
      toast(how === 'shared' ? 'التكت جاهز للإرسال' : 'اتنزّل كصورة — ابعته من واتساب', 'ok');
    } catch (e) {
      toast('مقدرتش أجهز الصورة', 'err');
    }
  };
  $('#print-ticket').onclick = () => printTicketPlaceholder({ centre: state.centre, b: bk, currency: currency() });
  $('#print-room').onclick = () =>
    printRoomSheetPlaceholder({ centre: state.centre, tripDate: bk.tripDate, tripName: bk.tripName, boatName: bk.boatName, rows: [bk], currency: currency() });
  $('#print-manifest').onclick = () =>
    printManifestPlaceholder({ centre: state.centre, tripDate: bk.tripDate, tripName: bk.tripName, boatName: bk.boatName, rows: [bk] });
  if (editable) {
    $('#del-btn').onclick = async () => {
      if (!confirm('تحذف الحجز؟')) return;
      await store.remove(bk.id);
      await reload();
      syncNow();
      location.hash = '#/list';
    };
  }
}

function kv(k, v, ltr) {
  return `<div class="kv-row"><span>${esc(k)}</span><b class="${ltr ? 'ltr' : ''}">${esc(v || '—')}</b></div>`;
}

// --- bookings list -----------------------------------------------------

function renderList() {
  const all = visibleBookings();
  const trips = [...new Set(all.map((x) => x.tripName).filter(Boolean))];
  const boats = [...new Set(all.map((x) => x.boatName).filter(Boolean))];
  app(`<div class="screen">
    ${topbar(isManager() ? 'كل الحجوزات' : 'حجوزاتي', { back: '#/home' })}
    <div class="filters">
      <input type="date" id="f-date" aria-label="التاريخ">
      <select id="f-trip"><option value="">كل الرحلات</option>${trips.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <select id="f-boat"><option value="">كل المراكب</option>${boats.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
      <input id="f-q" placeholder="اسم / رقم جواز / سريل">
    </div>
    <div id="list-body"></div>
  </div>`);
  const paint = () => {
    const date = $('#f-date').value;
    const trip = $('#f-trip').value;
    const boat = $('#f-boat').value;
    const q = $('#f-q').value.toLowerCase().trim();
    const rows = all.filter(
      (b) =>
        (!date || b.tripDate === date) &&
        (!trip || b.tripName === trip) &&
        (!boat || b.boatName === boat) &&
        (!q ||
          `${b.firstName} ${b.lastName}`.toLowerCase().includes(q) ||
          (b.passportNumber || '').toLowerCase().includes(q) ||
          (b.serial || '').toLowerCase().includes(q)),
    );
    const total = sum(rows, (x) => x.amountPaid);
    $('#list-body').innerHTML = `
      <div class="list-total">${rows.length} حجز · ${money(total, currency())}</div>
      ${rows.length ? rows.map(bookingRow).join('') : '<div class="empty">مفيش نتائج</div>'}
      <div class="btn-row"><button class="ghost" id="print-boat">طباعة قائمة المركب للفلتر ده</button></div>`;
    const pb = $('#print-boat');
    if (pb)
      pb.onclick = () =>
        printManifestPlaceholder({
          centre: state.centre,
          tripDate: date || (rows[0] && rows[0].tripDate) || todayISO(),
          tripName: trip || (rows[0] && rows[0].tripName) || '—',
          boatName: boat || (rows[0] && rows[0].boatName) || '—',
          rows,
        });
  };
  ['#f-date', '#f-trip', '#f-boat', '#f-q'].forEach((sel) => ($(sel).oninput = paint));
  paint();
}

// --- seller month ------------------------------------------------------

function renderMonth() {
  const month = thisMonth();
  app(`<div class="screen">
    ${topbar('شهري', { back: '#/home' })}
    <div class="filters"><input type="month" id="m-month" value="${month}"></div>
    <div id="month-body"></div>
  </div>`);
  const paint = () => {
    const m = $('#m-month').value || thisMonth();
    const rows = visibleBookings().filter((b) => (b.tripDate || '').startsWith(m));
    const byDay = {};
    const byTrip = {};
    const byHotel = {};
    for (const r of rows) {
      byDay[r.tripDate] = byDay[r.tripDate] || { count: 0, amount: 0 };
      byDay[r.tripDate].count++;
      byDay[r.tripDate].amount += Number(r.amountPaid || 0);
      byTrip[r.tripName] = byTrip[r.tripName] || { count: 0, amount: 0 };
      byTrip[r.tripName].count++;
      byTrip[r.tripName].amount += Number(r.amountPaid || 0);
      byHotel[r.hotel] = byHotel[r.hotel] || { count: 0, rooms: 0, amount: 0 };
      byHotel[r.hotel].count++;
      byHotel[r.hotel].rooms += Number(r.roomsCount || 0);
      byHotel[r.hotel].amount += Number(r.amountPaid || 0);
    }
    const rooms = sum(rows, (r) => r.roomsCount);
    $('#month-body').innerHTML = `
      <div class="hero">
        <div class="hero-row"><span>${monthLabel(m)}</span><b>${rows.length} حجز</b></div>
        <div class="hero-row"><span>التحصيل</span><b>${money(sum(rows, (r) => r.amountPaid), currency())}</b></div>
        <div class="hero-row"><span>عدد الغرف</span><b>${rooms}</b></div>
        <div class="hero-row"><span>أيام فيها شغل</span><b>${Object.keys(byDay).length}</b></div>
      </div>
      <h2 class="section">الرحلات</h2>
      <table class="mini"><thead><tr><th>الرحلة</th><th>عدد</th><th>المبلغ</th></tr></thead><tbody>
        ${Object.entries(byTrip).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.count}</td><td>${money(v.amount, currency())}</td></tr>`).join('') || '<tr><td colspan="3">—</td></tr>'}
      </tbody></table>
      <h2 class="section">الفنادق</h2>
      <table class="mini"><thead><tr><th>الفندق</th><th>حجوزات</th><th>غرف</th><th>المبلغ</th></tr></thead><tbody>
        ${Object.entries(byHotel).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.count}</td><td>${v.rooms}</td><td>${money(v.amount, currency())}</td></tr>`).join('') || '<tr><td colspan="4">—</td></tr>'}
      </tbody></table>
      <h2 class="section">بالتاريخ</h2>
      <table class="mini"><thead><tr><th>اليوم</th><th>حجوزات</th><th>المبلغ</th></tr></thead><tbody>
        ${Object.entries(byDay).sort().reverse().map(([k, v]) => `<tr><td>${fmtDate(k)}</td><td>${v.count}</td><td>${money(v.amount, currency())}</td></tr>`).join('') || '<tr><td colspan="3">—</td></tr>'}
      </tbody></table>`;
  };
  $('#m-month').oninput = paint;
  paint();
}

// --- manager dashboard -------------------------------------------------

function renderManager() {
  if (!isManager()) return (location.hash = '#/home');
  const all = state.bookings;
  const today = all.filter((b) => b.tripDate === todayISO());
  const m = thisMonth();
  const monthRows = all.filter((b) => (b.tripDate || '').startsWith(m));
  const bySeller = {};
  for (const b of monthRows) {
    bySeller[b.sellerId] = bySeller[b.sellerId] || { name: b.sellerName, count: 0, amount: 0, rooms: 0 };
    bySeller[b.sellerId].count++;
    bySeller[b.sellerId].amount += Number(b.amountPaid || 0);
    bySeller[b.sellerId].rooms += Number(b.roomsCount || 0);
  }
  const byTrip = {};
  for (const b of today) {
    const k = `${b.tripName} · ${b.boatName}`;
    byTrip[k] = byTrip[k] || { count: 0, amount: 0, rooms: 0 };
    byTrip[k].count++;
    byTrip[k].amount += Number(b.amountPaid || 0);
    byTrip[k].rooms += Number(b.roomsCount || 0);
  }
  app(`<div class="screen">
    ${topbar('لوحة المدير', { back: '#/home' })}
    <div class="hero">
      <div class="hero-row"><span>رحلات النهاردة</span><b>${today.length} حجز · ${money(sum(today, (b) => b.amountPaid), currency())}</b></div>
      <div class="hero-row"><span>${monthLabel(m)}</span><b>${monthRows.length} حجز · ${money(sum(monthRows, (b) => b.amountPaid), currency())}</b></div>
    </div>
    <h2 class="section">الرحلات النهاردة</h2>
    <table class="mini"><thead><tr><th>الرحلة / المركب</th><th>حجوزات</th><th>غرف</th><th>المبلغ</th></tr></thead><tbody>
      ${Object.entries(byTrip).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.count}</td><td>${v.rooms}</td><td>${money(v.amount, currency())}</td></tr>`).join('') || '<tr><td colspan="4">مفيش حجوزات النهاردة</td></tr>'}
    </tbody></table>
    <h2 class="section">البائعين — ${monthLabel(m)}</h2>
    <table class="mini"><thead><tr><th>البائع</th><th>حجوزات</th><th>غرف</th><th>المبلغ</th></tr></thead><tbody>
      ${Object.entries(bySeller).map(([id, v]) => `<tr><td>${esc(v.name)}</td><td>${v.count}</td><td>${v.rooms}</td><td>${money(v.amount, currency())}</td></tr>`).join('') || '<tr><td colspan="4">—</td></tr>'}
    </tbody></table>
    <div class="btn-row">
      <button class="primary" data-go="#/report">تقرير مبيعات لـ A4</button>
      <button class="ghost" data-go="#/quality">جودة قراءة الجوازات</button>
    </div>
    <p class="hint">حساب المدير للقراءة فقط: مفيش تعديل ولا حذف في أي حجز.</p>
  </div>`);
}

// --- sales report ------------------------------------------------------

function renderReport() {
  if (!isManager()) return (location.hash = '#/home');
  const sellers = [...new Map(state.bookings.map((b) => [b.sellerId, b.sellerName])).entries()];
  const first = thisMonth() + '-01';
  app(`<div class="screen">
    ${topbar('تقرير مبيعات', { back: '#/manager' })}
    <div class="card form">
      <label>البائع
        <select id="r-seller"><option value="">كل البائعين</option>${sellers.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>
      </label>
      <div class="field-grid">
        ${textField('r-from', 'من', first, { type: 'date' })}
        ${textField('r-to', 'إلى', todayISO(), { type: 'date' })}
      </div>
      <button class="primary" id="r-print">طباعة التقرير (A4)</button>
    </div>
    <div id="r-preview"></div>
  </div>`);
  const paint = () => {
    const sellerId = $('#r-seller').value;
    const from = $('[name=r-from]').value;
    const to = $('[name=r-to]').value;
    const rows = state.bookings
      .filter((b) => (!sellerId || b.sellerId === sellerId) && b.tripDate >= from && b.tripDate <= to)
      .sort((a, b) => (a.tripDate < b.tripDate ? -1 : 1));
    const total = sum(rows, (r) => r.amountPaid);
    $('#r-preview').innerHTML = `
      <div class="list-total">${rows.length} حجز · الإجمالي ${money(total, currency())}</div>
      <table class="mini"><thead><tr><th>التاريخ</th><th>الرحلة</th><th>الغرفة</th><th>الفندق</th><th>المبلغ</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td>${fmtDate(r.tripDate)}</td><td>${esc(r.tripName)}</td><td>${esc(r.room)}</td><td>${esc(r.hotel)}</td><td>${money(r.amountPaid, r.currency)}</td></tr>`).join('') || '<tr><td colspan="5">مفيش حجوزات</td></tr>'}
      </tbody></table>`;
    $('#r-print').onclick = () =>
      printSalesReport({
        centre: state.centre,
        sellerName: sellerId ? (sellers.find(([id]) => id === sellerId) || [])[1] : 'كل البائعين',
        from,
        to,
        rows,
        currency: currency(),
      });
  };
  ['#r-seller', '[name=r-from]', '[name=r-to]'].forEach((s) => ($(s).oninput = paint));
  paint();
}

// --- capture quality ---------------------------------------------------

function renderQuality() {
  if (!isManager()) return (location.hash = '#/home');
  const caps = state.captures;
  const total = caps.length;
  const firstTry = caps.filter((c) => c.firstTry).length;
  const pct = total ? Math.round((firstTry / total) * 100) : 0;
  const fieldCount = {};
  for (const c of caps) for (const f of c.failedFields || []) fieldCount[f] = (fieldCount[f] || 0) + 1;
  const typed = caps.filter((c) => c.source === 'typed').length;
  const namesMissing = caps.filter((c) => c.namesMissing).length;
  const avgMs = total ? Math.round(sum(caps, (c) => c.ms) / total) : 0;
  app(`<div class="screen">
    ${topbar('جودة قراءة الجوازات', { back: '#/manager' })}
    <div class="big-stat">
      <div class="big-num">${pct}%</div>
      <div class="muted">قراءات عدّت كل أرقام التحقق من أول مرة (${firstTry} من ${total})</div>
    </div>
    <table class="mini"><tbody>
      <tr><td>إجمالي القراءات</td><td>${total}</td></tr>
      <tr><td>عدّت من أول مرة</td><td>${firstTry}</td></tr>
      <tr><td>فيها خانة فشلت</td><td>${total - firstTry}</td></tr>
      <tr><td>اسم مقروءش (السطر الأول)</td><td>${namesMissing}</td></tr>
      <tr><td>كتبها البائع بنفسه</td><td>${typed}</td></tr>
      <tr><td>متوسط وقت القراءة</td><td>${avgMs} مللي ثانية</td></tr>
    </tbody></table>
    <h2 class="section">أنهي خانة فشلت</h2>
    <table class="mini"><thead><tr><th>الخانة</th><th>مرات</th></tr></thead><tbody>
      ${Object.entries(fieldCount).map(([k, v]) => `<tr><td>${esc(fieldLabel(k))}</td><td>${v}</td></tr>`).join('') || '<tr><td colspan="2">مفيش فشل</td></tr>'}
    </tbody></table>
    <h2 class="section">آخر القراءات</h2>
    ${caps.slice(0, 25).map((c) => `<div class="row"><div class="row-main">
      <div class="row-title">${c.firstTry ? '✓ عدّت' : '✗ ' + (c.failedFields || []).map(fieldLabel).join('، ')}</div>
      <div class="row-sub">${new Date(c.at).toLocaleString('ar-EG')} · ${esc(c.sellerName || '')} · ${c.source === 'typed' ? 'كتابة' : 'كاميرا/صورة'}</div>
    </div></div>`).join('') || '<div class="empty">مفيش قراءات لسه</div>'}
    <p class="hint">القراءة بتتسجل أول ما البائع يحفظ التكت. الرقم ده هو اللي بيقولنا إذا كان القارئ المجاني كافي ولا لازم SDK مدفوع.</p>
  </div>`);
}

// --- settings ----------------------------------------------------------

async function renderSettings() {
  const syncUrl = await meta.get('syncUrl', '');
  const centreCode = keyToCode(await meta.get('centreKey'));
  app(`<div class="screen">
    ${topbar('الإعدادات', { back: '#/home' })}
    <div class="card form">
      <label>اسم السنتر<input id="s-name" value="${esc(state.centre.name || '')}"></label>
      <label>التليفون<input id="s-phone" value="${esc(state.centre.phone || '')}"></label>
      <label>بادئة السريل<input id="s-prefix" value="${esc(state.centre.serialPrefix || 'HRG')}" dir="ltr"></label>
      <button class="primary" id="s-save">احفظ</button>
    </div>
    <div class="card form">
      <label>عنوان المزامنة (URL)<input id="s-sync" dir="ltr" placeholder="https://…" value="${esc(syncUrl || DEFAULT_SYNC_URL)}"></label>
      <div class="btn-row">
        <button class="ghost" id="s-sync-save">احفظ العنوان</button>
        <button class="ghost" id="s-sync-test">اختبر</button>
      </div>
      <div class="hint" id="s-sync-out">${esc(state.syncStatus || '')}</div>
    </div>
    ${isManager() ? `<div class="card form">
      <div class="muted">كود فتح البيانات على جهاز تاني</div>
      <div class="recovery-code small-code">${esc(centreCode)}</div>
      <button class="ghost" id="s-copy">انسخ الكود</button>
    </div>` : ''}
    <h2 class="section">الحسابات</h2>
    <div id="acc-list"></div>
    ${isManager() ? '<button class="ghost" id="acc-add">＋ بائع جديد</button>' : ''}
    <h2 class="section">البيانات</h2>
    <div class="btn-row">
      <button class="ghost" id="s-export">نسخة احتياطية</button>
      <button class="ghost" id="s-out">خروج</button>
    </div>
    <div class="hint" id="s-storage"></div>
  </div>`);

  $('#s-save').onclick = async () => {
    state.centre = {
      ...state.centre,
      name: $('#s-name').value.trim(),
      phone: $('#s-phone').value.trim(),
      serialPrefix: ($('#s-prefix').value.trim() || 'HRG').toUpperCase(),
    };
    await meta.set('centre', state.centre);
    toast('اتحفظ');
  };
  $('#s-sync-save').onclick = async () => {
    await setSyncUrl($('#s-sync').value);
    toast('اتحفظ عنوان المزامنة');
  };
  $('#s-sync-test').onclick = async () => {
    const r = await syncNow({ force: true });
    $('#s-sync-out').textContent = r.error
      ? 'فشل: ' + (await meta.get('lastSyncError', ''))
      : r.offline
        ? 'مفيش نت'
        : `تم — ${r.pushed || 0} رفع، ${r.pulled || 0} تنزيل`;
  };
  const copy = $('#s-copy');
  if (copy)
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(centreCode);
        toast('اتنسخ');
      } catch (e) {
        toast('انسخه باليد', 'warn');
      }
    };
  $('#s-out').onclick = () => {
    state.account = null;
    location.hash = '#/login';
  };
  $('#s-export').onclick = exportBackup;
  paintAccounts();
  storageEstimate().then((est) => {
    if (!est) return;
    $('#s-storage').textContent = `مستخدم ${(est.usage / 1048576).toFixed(1)} ميجا من ${(est.quota / 1048576).toFixed(0)} ميجا`;
  });
}

function paintAccounts() {
  const box = $('#acc-list');
  if (!box) return;
  box.innerHTML = state.accounts
    .map(
      (a) => `<div class="row"><div class="row-main">
        <div class="row-title">${esc(a.name)} <span class="badge">${a.role === 'manager' ? 'مدير' : 'بائع'}</span></div>
        <div class="row-sub">${a.active === false ? 'موقوف' : 'شغال'}</div>
      </div>
      ${isManager() ? `<button class="ghost small" data-reset="${a.id}">رقم سري جديد</button>` : ''}</div>`,
    )
    .join('');
  on(box, 'click', '[data-reset]', (e, t) => resetPinSheet(state.accounts.find((a) => a.id === t.dataset.reset)));
  const add = $('#acc-add');
  if (add) add.onclick = addAccountSheet;
}

function addAccountSheet() {
  const s = sheet(`<div class="pad form">
    <h3>بائع جديد</h3>
    <label>الاسم<input id="a-name" required></label>
    <label>الرقم السري<input id="a-pin" type="password" inputmode="numeric" minlength="4"></label>
    <button class="primary" id="a-save">احفظ</button>
  </div>`);
  $('#a-save', s.el).onclick = async () => {
    const name = $('#a-name', s.el).value.trim();
    const pin = $('#a-pin', s.el).value;
    if (!name || pin.length < 4) return toast('اسم ورقم سري ٤ أرقام على الأقل', 'err');
    const rec = await newPinRecord(pin);
    await store.put('account', { name, role: 'seller', active: true, createdAt: new Date().toISOString(), ...rec });
    await reload();
    syncNow();
    s.close();
    paintAccounts();
    toast('اتضاف');
  };
}

function resetPinSheet(account) {
  if (!account) return;
  const s = sheet(`<div class="pad form">
    <h3>رقم سري جديد — ${esc(account.name)}</h3>
    <label>الرقم الجديد<input id="r-pin" type="password" inputmode="numeric" minlength="4"></label>
    <button class="primary" id="r-save">احفظ</button>
  </div>`);
  $('#r-save', s.el).onclick = async () => {
    const pin = $('#r-pin', s.el).value;
    if (pin.length < 4) return toast('٤ أرقام على الأقل', 'err');
    const rec = await newPinRecord(pin);
    await store.put('account', { ...account, ...rec }, account.id);
    await reload();
    syncNow();
    s.close();
    toast('اتغير');
  };
}

async function exportBackup() {
  const records = await store.dirty().catch(() => []);
  const all = await new Promise((resolve) => {
    openDb().then((db) => {
      const t = db.transaction('records', 'readonly');
      const req = t.objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result);
    });
  });
  const centre = await meta.get('centre');
  const key = await meta.get('centreKey');
  const blob = new Blob([JSON.stringify({ version: 1, centre, centreCode: keyToCode(key), records: all }, null, 1)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `divebook-backup-${todayISO()}.json`;
  a.click();
  toast('النسخة فيها بيانات مشفرة + الكود — خد بالك');
}

// --- start -------------------------------------------------------------

boot().catch((e) => {
  console.error(e);
  app(`<div class="screen center"><h1>خطأ</h1><pre>${esc(String(e))}</pre></div>`);
});
