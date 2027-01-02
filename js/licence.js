// The licence on this phone.
//
// The app asks the licence server once at boot and keeps the answer here, on
// the device, beside the data it unlocks. Nothing about selling waits for that
// answer: a centre that is offline keeps working on the last answer it had, and
// the rules for how long are in licence-core.js.
import { meta } from './db.js';
import { authFor } from './sync.js';
import { LICENCE_URL } from './config.js';
// The build this phone is actually running, from the one place the build stamp
// lives — the same value the foot of every screen shows. It travels with the
// licence check so the panel can say which build each phone is on; reading it
// from anywhere else is how the two could disagree.
import { keyToCode, displayCode } from './db.js';
import { decideLicence, EXPIRY_GRACE_DAYS, EXPIRY_BLIND_DAYS } from './licence-core.js';
import { t, getLang } from './lang.js';
import { BUILD } from './version.js';

// The build this file is, written by the release script with the others. The
// page can come up with a new app.js and an old licence.js out of the worker's
// cache, and the app then throws at import time and never draws a screen: the
// boot guard compares this with its own stamp and reloads once, whole.
export const LICENCE_BUILD = 'divebook-v934';

const KEY = 'licence';
// A centre the licence server has never heard of still gets to work for this
// long from its first check: a mistyped or re-issued code must not stop a
// paying centre's morning. Suspension is a different answer and has no grace.
const TRIAL_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;
const daysSinceIso = (iso) => {
  const t = new Date(String(iso || '')).getTime();
  return Number.isFinite(t) ? (Date.now() - t) / DAY : Infinity;
};

// The centre's id on the licence server: its own code, hashed. The code is what
// the centre knows and can read off its recovery screen; the sync key never
// leaves the phone for this.
export async function centreHash(centreKey) {
  const code = String(keyToCode(centreKey) || '').toUpperCase().replace(/[^A-Z2-9]/g, '');
  return code ? sha256Hex(code) : '';
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
// Which phone is asking. A random id made here, once, and kept with the app's
// own data: nothing about the phone itself ever leaves it. The licence server
// counts these so one licence is not quietly used by the whole marina.
const DEVICE_KEY = 'deviceId';

async function deviceId() {
  let id = await meta.get(DEVICE_KEY, '');
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    const b = new Uint8Array(16);
    if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
    else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
    id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    await meta.set(DEVICE_KEY, id);
  }
  return id;
}

export const licenceConfigured = () => !!LICENCE_URL;

async function cached() {
  return (await meta.get(KEY, null)) || null;
}

// The centre this phone is bound to right now, hashed the same way the licence
// question hashes it. The answer on file is an answer about one centre, and the
// phone may be on another: this is what that answer is checked against.
let boundMemo = { key: null, hash: '' };
async function boundCentre() {
  try {
    const key = await meta.get('centreKey');
    if (!key) return '';
    // Read on every licence question, and a screen asks more than once: the
    // hash is kept for the key it was made from and made again only when the
    // phone's centre changes.
    if (boundMemo.key === key) return boundMemo.hash;
    const hash = await centreHash(key);
    boundMemo = { key, hash };
    return hash;
  } catch (e) {
    return '';
  }
}

// What this phone believes right now, without touching the network.
// The answer the server gave last time, kept in plain text on the phone so a
// cold start does not open on «بنأكد الاشتراك مع السرفر…» for the second or two
// before the first read. It is replaced by the real answer the moment that
// arrives, and a stop that came from the server is never softened by it: only a
// good answer is remembered here.
// A phone that moves to another centre must not carry the answer for the one it
// left. The licence on file is the answer for the centre key the phone held when
// it was asked, and after a switch it was still being read for a quarter of a
// minute: a phone moved onto a centre whose subscription had stopped read
// «ok, paid 2027-01-31» and would have sold on it. The stored answer is dropped
// the moment the key changes, so the first question of the new centre is the
// first answer the screen sees.
export async function forgetLicence() {
  try {
    await meta.set(KEY, null);
  } catch (e) {
    /* the next question overwrites it anyway */
  }
  try {
    localStorage.removeItem('licenceLast');
  } catch (e) {
    /* nothing to clear */
  }
}

export function lastKnownLicence() {
  try {
    const raw = localStorage.getItem('licenceLast');
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch (e) {
    return null;
  }
}
function rememberLicence(st) {
  try {
    if (!st) return;
    if (st.mode === 'ok' || st.mode === 'warn') {
      localStorage.setItem(
        'licenceLast',
        JSON.stringify({
          mode: st.mode,
          reason: st.reason,
          paidUntil: st.paidUntil || '',
          daysLeft: st.daysLeft == null ? null : st.daysLeft,
          // The plan the centre is on — monthly or yearly, as the owner set it
          // on the panel — and the moment this answer was read. Both are new
          // with the subscription card: the app has always known the date it
          // ends and never what it bought, and a card that prints a date has to
          // be able to say how old the date is.
          plan: st.plan || '',
          at: new Date().toISOString(),
        }),
      );
    } else {
      localStorage.removeItem('licenceLast');
    }
  } catch (e) {}
}

// The owner's contact, as the licence server last sent it. Kept in memory for
// the screens that draw synchronously, and read straight off the cached row so
// a cold start has it before the network answers.
let ownerNow = null;

export function ownerContactNow() {
  const o = ownerNow || null;
  const raw = String((o && o.contact) || '').trim();
  const digits = raw.replace(/[^0-9]/g, '');
  // No number, no way to call: the caller draws nothing. An empty string is the
  // owner saying «no button», not a number to dial.
  if (!digits) return null;
  const method = o && o.method === 'whatsapp' ? 'whatsapp' : 'call';
  return {
    phone: raw,
    method,
    href: method === 'whatsapp' ? `https://wa.me/${digits}` : `tel:${raw.replace(/[^0-9+]/g, '')}`,
  };
}

// A centre writing to the owner when the app has stopped for it. One message,
// composed on the phone and sent as it stands; the centre id is the same hash
// the licence question uses, so the worker knows this is a real centre without
// any account and cannot be talked into anything else by it.
export async function sendCentreMessage(text) {
  try {
    const centreKey = await meta.get('centreKey').catch(() => null);
    if (!centreKey) return { ok: false, error: 'no centre' };
    const centre = await centreHash(centreKey);
    if (!centre) return { ok: false, error: 'no centre' };
    // The same auth hash every sync call carries: the centre id says which
    // centre, and the hash proves the caller holds its key. A centre id alone
    // can be read off a paper.
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/centre/message`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ centre, auth: await authFor(centreKey), text: String(text || '').slice(0, 1000) }),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, ...body };
  } catch (e) {
    return { ok: false, error: 'offline' };
  }
}

async function licenceStateInner() {
  const c = await cached();
  // The licence is read for the centre this phone is actually bound to, not the
  // one it remembers. A phone whose last centre was deleted kept that centre's
  // row — «السنتر ده مقفول» — and went on reading it as the verdict for the live
  // centre it had since been pointed at, until somebody typed the centre code
  // again. The row was not wrong; it was about another centre. An answer issued
  // for a different centre is thrown away here and asked again, and until the
  // answer comes back the phone is at its first check, which works, rather than
  // closed for something it is not on.
  const bound = await boundCentre();
  if (c && bound && String(c.centre || '') !== bound) {
    await forgetLicence();
    ownerNow = null;
    return {
      mode: 'warn',
      reason: 'first-check',
      paidUntil: '',
      daysLeft: null,
      detail: 'لسه ما اتأكدش من الاشتراك — شغال عادي',
    };
  }
  ownerNow = (c && c.row && c.row.owner) || null;
  // A phone the owner took off the centre's device list, and that answered
  // back anyway. Removal used to be one row deleted from a list, and the phone
  // put itself straight back on its next check: the panel said two of eight and
  // the centre had three. The server keeps the removal now, and answers it on
  // the licence itself; this is the phone reading that answer. It stops, and it
  // says which phone and who to ask, instead of quietly re-registering.
  if (c && c.row && (c.row.blocked === true || c.row.deviceBlocked === true || String(c.row.deviceState || '') === 'blocked')) {
    return {
      mode: 'readonly',
      reason: 'device-blocked',
      paidUntil: (c.row && c.row.paidUntil) || '',
      daysLeft: null,
      detail: 'التليفون ده اتشال من السنتر — كلّم المدير',
    };
  }
  // A phone the cap turned away, and that has no licence of its own to fall
  // back on: it says so plainly instead of pretending the centre has none.
  if (c && c.limit && !c.row) {
    return { mode: 'readonly', reason: 'device-limit', paidUntil: '', daysLeft: null, cap: c.limit.cap || 0, detail: `الاشتراك متسجل على ${c.limit.cap || 0} أجهزة` };
  }
  const st = decideLicence({
    licence: (c && c.row) || null,
    lastCheckAt: (c && c.lastCheckAt) || '',
    // Whether this phone has ever finished a question to the licence server,
    // answered or not. A strip that says «بيأكد الاشتراك…» for ever is a lie: a
    // phone that cannot reach the server at all never writes lastCheckAt.
    lastTryAt: (c && c.lastTryAt) || '',
    configured: licenceConfigured(),
  });
  // The plan the owner put the centre on — monthly or yearly, set on the panel —
  // comes back on the licence answer as `plan`, proved against the live worker
  // on a monthly centre and a yearly one. It is still read defensively, because
  // a phone holding an answer from before this field existed must say «مش محددة»
  // rather than invent a plan.
  st.plan = String((c && c.row && (c.row.plan || c.row.billing)) || st.plan || '');
  rememberLicence(st);
  if (!licenceConfigured() || !c) return st;
  // The server does not know this centre. A phone that is selling keeps
  // selling: an unknown id is a warning, never a stop. A phone that never had
  // a licence gets one window of TRIAL_DAYS from its first check, and only the
  // end of that window stops it. Revoking a centre is «suspended», which still
  // stops on the next check with no grace at all.
  if (!c.row && (c.missing || c.firstMissingAt)) {
    const first = c.firstMissingAt || c.lastCheckAt || '';
    const days = daysSinceIso(first);
    if (days <= TRIAL_DAYS) {
      return { mode: 'warn', reason: 'unregistered', paidUntil: '', daysLeft: Math.max(0, Math.ceil(TRIAL_DAYS - days)), detail: 'الاشتراك لسه متسجلش' };
    }
    return { mode: 'readonly', reason: 'no-licence', paidUntil: '', daysLeft: 0, detail: 'مفيش اشتراك متسجل للسنتر ده' };
  }
  // A licence in hand and a server that has answered 404 for it, check after
  // check. This used to stop the pen outright, and it printed the licence's own
  // paidUntil beside a daysLeft of zero and the words «no licence» — a centre
  // paid six months ahead told to renew, and a desk that stopped selling on one
  // failed lookup. A lookup that cannot answer is not a cancellation: a licence
  // still paid for the future stays a warning until the paid date itself
  // passes, and only a licence that has actually run out stops the pen. The
  // figure and the sentence never disagree again, because the stop carries no
  // paidUntil at all.
  if (c.row && Number(c.misses || 0) >= LICENCE_MISS_STOP && st.mode !== 'readonly') {
    const paidLeft = st.daysLeft;
    if (paidLeft != null && paidLeft > 0) {
      return { ...st, mode: 'warn', reason: 'unknown-centre', detail: 'السيرفر مش عارف السنتر ده' };
    }
    return { mode: 'readonly', reason: 'no-licence', paidUntil: '', daysLeft: 0, detail: 'مفيش اشتراك متسجل للسنتر ده' };
  }
  // A licence in hand that the server no longer recognises: still a warning.
  if (c.row && c.unknown && st.mode === 'ok') {
    return { ...st, mode: 'warn', reason: 'unknown-centre', detail: 'السيرفر مش عارف السنتر ده' };
  }
  return st;
}

// The phone's answer, plus one fact the screens need: when the server has not
// been reachable since the last good answer. A phone that cannot ask is not
// lying about the licence — it is running on what it was last told — and the
// screen has to say which of the two it is looking at instead of showing a
// verdict it cannot vouch for.
export async function licenceState() {
  const st = await licenceStateInner();
  try {
    const c = await cached();
    const last = Date.parse(String((c && c.lastCheckAt) || ''));
    const tried = Date.parse(String((c && c.lastTryAt) || ''));
    // A day of failed questions, not one bad minute: a lift shaft and a dead
    // battery are not news, and a line that appears every time the network
    // hiccups is a line nobody reads.
    if (Number.isFinite(last) && Number.isFinite(tried) && tried - last > 24 * 60 * 60 * 1000) {
      return { ...st, staleFrom: String(c.lastCheckAt) };
    }
  } catch (e) {}
  return st;
}

// Asked before a write, the licence must not be the answer the app woke up
// with: a centre suspended at nine in the morning was still taking tickets at
// four on a phone that had been open since the morning. The question goes to
// the server, at most once a minute, and a failed question keeps the last
// answer — being offline is not a reason to stop a dive centre's day.
let inFlight = null;
// Never confirmed: the phone has not once heard the licence server say what it
// is. That is not the same as being offline after a good answer, and it is not
// a licence. It may read and print what it has; it does not write.
export async function licenceConfirmed() {
  const st = await licenceState();
  return !(st && st.reason === 'first-check');
}

export async function licenceReadonly({ fresh = false, manager = true } = {}) {
  if (fresh) {
    // Every write asks. A booking save already waits on the network, and the
    // question is one small request with a short cap: a centre switched off on
    // the server must be refused on the very next ticket, not at the next
    // start. Two writes in the same breath share the one answer.
    if (!inFlight) {
      inFlight = refreshLicence().catch(() => null).finally(() => {
        inFlight = null;
      });
    }
    try {
      await inFlight;
    } catch (e) {
      /* no answer, keep the last one */
    }
  }
  const st = await licenceState();
  // The middle state and the full stop both refuse a write in the app: the
  // centre must hear it here, in his own sentence, and not discover it when the
  // server answers 403 after the guest has been typed in.
  // The middle state is the manager's alone. The owner's rule of 26 December:
  // past the grace the MANAGER is stopped and the seller and the assistant keep
  // recording, because the centre is still trading while he sorts the renewal.
  // This answer used to ignore who was asking, so a seller whose phone had not
  // yet seen the middle state was refused a ticket he was allowed to write —
  // eleven days in, with a boat going out in the morning.
  if (st.mode === 'held' && !manager) return false;
  return st.mode === 'readonly' || st.mode === 'held' || st.mode === 'locked';
}

// The phone's own check while the app sits open: the strip on the home screen
// follows the server without anyone having to close and open the app.
export async function licenceTick() {
  const before = (await licenceState()).mode;
  let after = before;
  try {
    const st = await refreshLicence();
    after = (st && st.mode) || before;
  } catch (e) {
    /* offline: nothing changes */
  }
  return { before, after };
}

// The licence a centre has, by the id its code hashes to. Asked when the sync
// worker has never heard of the centre, which is exactly what a centre the
// owner created in his panel looks like until the manager's phone makes its
// first account.
export async function licenceRow(centre) {
  if (!licenceConfigured() || !centre) return null;
  try {
    const device = await deviceId();
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/licence?centre=${encodeURIComponent(centre)}&device=${encodeURIComponent(device)}&ver=${encodeURIComponent(BUILD)}`);
    if (!res.ok) return null;
    const row = await res.json();
    return row && row.centre ? row : null;
  } catch {
    return null;
  }
}

// One question to the licence server. Any answer that is not an answer (no
// signal, a 500, a captive portal) leaves the last good one in place: the phone
// is not punished for the network's bad day.
export async function refreshLicence() {
  if (!licenceConfigured()) return { mode: 'off', reason: 'off' };
  const centreKey = await meta.get('centreKey');
  if (!centreKey) return licenceState();
  // Which centre this phone belongs to, for the licence server: the centre's
  // own code, hashed. The code is what the centre knows and can read off its
  // recovery screen; the sync key never leaves the phone for this.
  let centre = '';
  try {
    centre = await centreHash(centreKey);
    if (!centre) return licenceState();
  } catch {
    return licenceState();
  }
  const prev = (await cached()) || {};
  // An answer is carried forward only when it is an answer about the centre the
  // phone is bound to now. This used to re-stamp the centre that had left onto
  // the row that had left with it — the deleted centre's row, written under the
  // live centre's hash on every failed question — so the closed screen looked
  // like the live centre's own verdict and stayed until the code was retyped.
  const sameCentre = String(prev.centre || '') === centre;
  const keep = () => ({
    row: sameCentre ? prev.row || null : null,
    centre,
    lastCheckAt: sameCentre ? prev.lastCheckAt || '' : '',
    lastTryAt: new Date().toISOString(),
    ...(sameCentre && prev.unknown ? { unknown: true } : {}),
    ...(sameCentre && Number(prev.misses) ? { misses: Number(prev.misses) } : {}),
    ...(sameCentre && prev.missing ? { missing: true, firstMissingAt: prev.firstMissingAt || '' } : {}),
    ...(sameCentre && prev.limit ? { limit: prev.limit } : {}),
  });
  try {
    const device = await deviceId();
    // A question that hangs must not hold up a ticket: the server answers in
    // milliseconds, and three and a half seconds is already a bad network.
    // A slow answer is better than a false «no answer»: nine seconds here, and
    // only here. A ticket action keeps its own shorter timeout, so the desk is
    // never slowed down by a licence question.
    const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = abort ? setTimeout(() => abort.abort(), 9000) : null;
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/licence?centre=${encodeURIComponent(centre)}&device=${encodeURIComponent(device)}&ver=${encodeURIComponent(BUILD)}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: abort ? abort.signal : undefined,
    }).finally(() => {
      if (timer) clearTimeout(timer);
    });
    const now = new Date().toISOString();
    if (res.ok) {
      const row = await res.json();
      await meta.set(KEY, { row, centre, lastCheckAt: now, lastTryAt: now });
    } else if (res.status === 409) {
      // The licence is on as many phones as it allows. A phone that already has
      // an answer keeps it: the cap keeps a new phone from joining, it does not
      // cut off a phone that is already selling. Nothing here shortens the
      // offline grace either, because a refusal is an answer, not silence.
      // A refusal is an answer, not silence. The licence is on as many phones as
      // it allows and this one is not among them: the phone stops selling and
      // says so. Keeping yesterday's «ok» here left a phone running on a centre
      // that had no room for it, and the only sign was a lastTryAt that moved.
      const body = await res.json().catch(() => ({}));
      await meta.set(KEY, { row: null, centre, lastCheckAt: now, lastTryAt: now, limit: { cap: body.cap || 0, count: body.count || 0 } });
    } else if (res.status === 404) {
      // The server does not know this centre. A phone holding a licence keeps
      // it and shows a warning; a phone with none starts its one window now and
      // keeps the first date, so a restart cannot start the fortnight again.
      const held = sameCentre ? prev.row : null;
      if (held) await meta.set(KEY, { ...keep(), unknown: true, misses: (Number(prev.misses) || 0) + 1 });
      else await meta.set(KEY, { row: null, centre, firstMissingAt: (sameCentre && prev.firstMissingAt) || now, lastCheckAt: now, lastTryAt: now, missing: true });
    } else {
      await meta.set(KEY, keep());
    }
  } catch {
    await meta.set(KEY, keep());
  }
  return licenceState();
}

// The strip at the top of the screen. Silent while everything is fine.
//
// It sits above every screen, so it is the first sentence a manager reads: in
// English it has to be English from end to end. The days-left fragment used to
// be Arabic whatever the language, and it dropped Arabic into the middle of a
// translated line — «The subscription is not registered yet · باقي 14 يوم».
// Every piece here goes through t(), placeholders included.
// How many days are left, said the way each language says it. Arabic agrees the
// number with the noun — «يوم واحد», «يومين», «4 أيام», «15 يوم» — and «4 يوم»
// on a strip he reads line by line comes straight back as a fault.
function daysWord(n) {
  const v = Math.abs(Number(n) || 0);
  if (getLang() === 'en') return `${v} ${v === 1 ? 'day' : 'days'}`;
  if (v === 1) return 'يوم واحد';
  if (v === 2) return 'يومين';
  if (v >= 3 && v <= 10) return `${v} أيام`;
  return `${v} يوم`;
}
export function licenceBanner(st, opts = {}) {
  // The countdown is the manager's business: he is the one who pays it. A seller
  // reading «باقي 3 أيام» on the home screen is noise he cannot act on, and it
  // reads as a threat about his own job. Only the manager sees the warning.
  const manager = opts.manager !== false;
  if (!st || st.mode === 'off') return '';
  // Everything is fine, but the phone has not reached the server in a day: the
  // app keeps working on the last answer, and says so rather than pretending
  // the answer is today's.
  // A centre that has paid must never be told something is wrong with the
  // server: a licence check that did not get through is our problem, not the
  // manager's, and the app carries on silently on the last answer it has. The
  // connectivity state lives in the Octode manager panel, where it belongs.
  const stale = '';
  if (st.mode === 'ok') return manager ? stale : '';
  // Whole phrases, not dictionary fragments: «باقي» alone is the word for money
  // owed, and it must not be borrowed for days.
  const left = st.daysLeft == null
    ? ''
    : st.daysLeft >= 0
      ? ' · ' + (getLang() === 'en' ? `${daysWord(st.daysLeft)} left` : `باقي ${daysWord(st.daysLeft)}`)
      : ' · ' + (getLang() === 'en' ? `${daysWord(st.daysLeft)} over` : `خلص من ${daysWord(st.daysLeft)}`);
  // The grace he asked for, in his own numbers: the manager is told plainly
  // that he has ten days, and the app works exactly as before.
  if (st.mode === 'warn' && st.reason === 'grace') {
    const leftInGrace = Math.max(0, EXPIRY_GRACE_DAYS + (st.daysLeft == null ? 0 : st.daysLeft));
    if (!manager) return '';
    const line = getLang() === 'en'
      ? `The subscription has ended — ${daysWord(leftInGrace)} to renew`
      : `الاشتراك خلص — فاضل ${daysWord(leftInGrace)} للتجديد`;
    return `<div class="lic-strip warn">${line}</div>`;
  }
  // Past the grace: the manager's screens stop receiving, the seller keeps
  // selling. Said as what it is — stopped for now, nothing lost.
  if (st.mode === 'held') {
    // The middle state is the manager's, and only his. His own words on 26
    // December: «يظهر للمدير رساله مكتوبه أن التطبيق موقف مؤقتا و البائع يقدر
    // يسجل عليه» — the manager is stopped, the seller keeps recording. So a
    // seller or an assistant sees no strip at all: nothing on his side is wrong.
    if (!manager) return '';
    // One sentence for both roads into this state, the panel's stop and the
    // expired subscription: he used one phrase for both.
    return `<div class="lic-strip warn">${t('التطبيق موقف مؤقتًا — مش هينفع تسجل حجز جديد، وكل حاجه متسجلة موجودة وبتتطبع عادي. كلّم صاحب التطبيق عشان تجدد.')}</div>`;
  }
  if (st.mode === 'warn') {
    // An unregistered centre has nothing to count down: a day figure here read
    // «باقي 26653 يوم» — seventy-three years — which is not a fact about anything
    // he can act on. The sentence he needs is that the app works.
    // A phone that has not yet had one answer from the server is not a centre
    // with no licence: it is a centre whose question is still in the air, and
    // the line says exactly that instead of asking for a network that is fine.
    if (st.reason === 'first-check') {
    // A cold start is not a centre with no licence. The last answer the server
    // gave is on the phone, so the line is quiet until this check answers.
    const last = lastKnownLicence();
    if (last && last.mode === 'ok') return '';
    if (last && last.mode === 'warn' && last.reason === 'expiring') return '';
    // Silence while the first check runs: a line about a server is a line about
    // our problem, and a centre that has paid reads it as its own.
    return '';
  }
    // Not registered means nothing reaches the server, whatever the app can do
    // on this phone. Saying "works as usual" over that is the app telling a
    // two-phone centre its tickets are syncing when they are not.
    if (st.reason === 'unregistered')
      return `<div class="lic-strip warn">${t('الاشتراك لسه متسجلش')} — ${t('التطبيق شغال على التليفون ده بس، والبيانات مش بتوصل للسيرفر لحد ما الاشتراك يتسجل')}</div>`;
    // The same state as an unregistered centre, said the same way in both
    // languages: the server does not know it, and the app keeps working.
    if (st.reason === 'unknown-centre')
      return `<div class="lic-strip warn">${t('الاشتراك لسه متسجلش')} — ${t('التطبيق شغال على التليفون ده بس، والبيانات مش بتوصل للسيرفر لحد ما الاشتراك يتسجل')}</div>`;
    if (st.reason === 'expiring' && !manager) return '';
    // The subscription is the manager's business end to end: a seller cannot
    // renew it, cannot pay it, and cannot do anything with the warning. He
    // hears nothing about it — unless the app is actually stopped, where the
    // stop strip stays, because otherwise the pen would stop for no reason he
    // could see.
    if (!manager) return '';
    // Only a subscription that is actually running out says anything. A check
    // that could not reach the server is not the centre's business.
    if (st.reason !== 'expiring') return '';
    return `<div class="lic-strip warn">${t('الاشتراك هينتهي قريب')}${left}</div>`;
  }
  const why = st.reason === 'deleted'
    ? t('السنتر ده مقفول')
    : st.reason === 'device-blocked'
    ? t('التليفون ده اتشال من السنتر — كلّم المدير يرجّعه')
    : st.reason === 'device-limit'
    ? t('الاشتراك متسجل على {} أجهزة — كلمنا نزود العدد').replace('{}', String(st.cap || 0))
    : st.reason === 'suspended'
      ? t('الاشتراك موقوف')
      : st.reason === 'offline'
        ? t('مفيش اتصال بسرفر الاشتراك بقاله {} يوم').replace('{}', String(st.silentDays == null ? days : st.silentDays))
        : st.reason === 'no-licence'
          ? t('مفيش اشتراك متسجل للسنتر ده')
          : t('الاشتراك خلص');
  // At the lock the manager has to hear it plainly and know there is a way back,
  // not just that the app is quiet. A seller cannot renew anything, so he gets
  // the neutral line and the manager's name instead of a dead end.
  // A deleted centre is not coming back: no way-back sentence, and the number
  // to call instead. A suspended one still is, and says so.
  if (st.reason === 'deleted') {
    const call = SUPPORT_PHONE ? ` · ${t('كلمنا على {}').replace('{}', SUPPORT_PHONE)}` : ` · ${t('كلّم صاحب البرنامج')}`;
    return `<div class="lic-strip stop">${why}${call}</div>`;
  }
  // A phone that was taken off the centre's device list is not a centre whose
  // subscription stopped: renewing it would change nothing. Its own tail says
  // what actually happened and who can undo it.
  const blockedPhone = st.reason === 'device-blocked';
  const stopTail = blockedPhone
    ? manager
      ? `${t('التطبيق بيعرض ويطبع ويحصّل اللي عليه، ومش بيسجل حجز جديد ولا بيعدّل ولا بيرجّع')} · ${t('صاحب التطبيق بيرجّع التليفون من لوحة السناتر')}`
      : `${t('التطبيق بيعرض ويطبع ويحصّل اللي عليه، ومش بيسجل حجز جديد ولا بيعدّل ولا بيرجّع')} · ${t('كلّم المدير يرجّعه')}`
    : manager
      ? `${t('التطبيق بيعرض ويطبع ويحصّل اللي عليه، ومش بيسجل حجز جديد ولا بيعدّل ولا بيرجّع')} · ${t('الاشتراك وقف — كلمنا عشان نجدده')}`
      : `${t('التطبيق بيعرض ويطبع ويحصّل اللي عليه، ومش بيسجل حجز جديد ولا بيعدّل ولا بيرجّع')} · ${t('كلم المدير عشان يتجدد')}`;
  return `<div class="lic-strip stop">${why} — ${stopTail}</div>`;
}

// What the centre calls itself, sent to the licence server so the owner sees a
// centre rather than a hex id in the admin list.
//
// The logo is redrawn at 96px before it goes: a 3 MB photo off a phone becomes
// a few kilobytes, and the server refuses anything over 120 KB outright. It is
// sent when the centre saves its details, and once a day at boot while the
// details are unchanged; offline it simply waits, because nothing here is worth
// a failed save on the centre's phone.
// A phone holding a licence that the server answers 404 for is given a few
// tries before it is stopped: a row removed without a tombstone (a hand-run
// delete, a restored backup) would otherwise leave it selling forever, and one
// bad minute on the server must not stop a centre. Three checks, then stop.
const LICENCE_MISS_STOP = 3;
// The number a closed centre is told to call. Empty prints no number rather
// than an invented one.
export const SUPPORT_PHONE = '';

const INFO_KEY = 'centreInfoSent';
const INFO_EVERY = 24 * 60 * 60 * 1000;

async function shrinkLogo(dataUrl) {
  const src = String(dataUrl || '');
  if (!src.startsWith('data:image/')) return '';
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const size = 96;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const side = Math.min(img.width, img.height);
    g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL('image/png');
  } catch (e) {
    return '';
  }
}

// The link the owner sent. It carries a token and nothing else: the centre's
// key is made on this phone at setup and never travels back, so nothing in the
// link could open a centre's records. It can only reserve a licence.
export async function inviteInfo(token) {
  if (!LICENCE_URL) return { ok: false, error: 'off' };
  try {
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/invite?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: body.error || String(res.status) };
    return body;
  } catch (e) {
    return { ok: false, error: 'offline' };
  }
}

export async function claimInvite(token, centre = {}) {
  if (!LICENCE_URL) return { ok: false, error: 'off' };
  const centreKey = await meta.get('centreKey');
  const centreId = await centreHash(centreKey).catch(() => '');
  if (!centreId) return { ok: false, error: 'no centre key' };
  try {
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/invite/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token,
        centre: centreId,
        name: String(centre.name || '').slice(0, 80),
        phone: String(centre.phone || '').slice(0, 40),
        appVer: BUILD,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: body.error || String(res.status) };
    // The licence is attached now: take the server's answer as this phone's
    // own state instead of waiting for the next boot.
    await refreshLicence();
    return body;
  } catch (e) {
    return { ok: false, error: 'offline' };
  }
}

export async function reportCentreInfo(centre = {}) {
  if (!LICENCE_URL) return { skipped: 'gate off' };
  const centreKey = await meta.get('centreKey');
  const centreId = await centreHash(centreKey).catch(() => '');
  if (!centreId) return { skipped: 'no centre key' };
  const name = String(centre.name || '').slice(0, 80);
  const phone = String(centre.phone || '').slice(0, 40);
  // The code itself, not only its hash. A centre made from the owner's link is
  // born with a code this phone generated, and the panel had no way to learn it:
  // the row said «الكود مش متسجل على السيرفر», so the message he sends a new
  // centre carried no code and a second phone had nothing to type. The report is
  // already proved with the centre's key, so only the phone that holds the key
  // can put a code here.
  // The code exactly as the app shows it to its manager: OCTODE- plus the
  // dashed groups. The panel sends this same string to a new centre, so the two
  // places read alike; the parser on the other side drops the name and the
  // dashes, so either form opens the centre.
  const centreCode = String(displayCode(centreKey) || '').toUpperCase();
  const logo = await shrinkLogo(centre.logo);
  // Which build this phone runs: the one thing that tells him a centre is on an
  // old version without asking them.
  // The id this centre uses on the sync worker, so the server can judge the
  // subscription for a centre it knows by that id.
  const syncId = await (async () => {
    try {
      const sync = await import('./sync.js');
      return await sync.centreIdFor(centreKey);
    } catch (e) {
      return '';
    }
  })();
  // The owner's page shows a centre's whole identity in one block, so the phone
  // reports the rest of it too: the address, the email, and the four letters the
  // centre's papers carry. Empty values never wipe what the server already has.
  // The hash the sync worker already checks on every call: the centre id names
  // the centre, the hash proves this phone holds its key. Without it a centre id
  // read off a printed paper was enough to write to this record. If the key
  // cannot be read the write does not go out at all: the phone says it could not
  // write, which is honest, instead of the server quietly dropping a blank one.
  let auth = '';
  try {
    auth = await authFor(centreKey);
  } catch (e) {
    return { ok: false, error: 'no auth' };
  }
  if (!auth) return { ok: false, error: 'no auth' };
  const body = {
    centre: centreId,
    auth,
    name,
    phone,
    logo,
    appVer: BUILD,
    site: String(centre.website || ''),
    address: String(centre.address || '').slice(0, 160),
    email: String(centre.email || '').slice(0, 80),
    paperCode: String(centre.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4),
    ...(syncId ? { syncId } : {}),
    ...(centreCode ? { centreCode } : {}),
  };
  const stamp = await sha256Hex(JSON.stringify(body));
  const prev = (await meta.get(INFO_KEY, null)) || null;
  if (prev && prev.stamp === stamp && Date.now() - new Date(prev.at || 0).getTime() < INFO_EVERY) {
    return { skipped: 'unchanged' };
  }
  try {
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/centre`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    if (res.ok) {
      await meta.set(INFO_KEY, { stamp, at: new Date().toISOString() });
      return { ok: true };
    }
    return { error: res.status };
  } catch (e) {
    // Offline: keep it for the next boot. The phone is the source of truth for
    // its own name, so nothing is lost by waiting.
    return { offline: true };
  }
}
