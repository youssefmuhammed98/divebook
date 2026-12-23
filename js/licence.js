// The licence on this phone.
//
// The app asks the licence server once at boot and keeps the answer here, on
// the device, beside the data it unlocks. Nothing about selling waits for that
// answer: a centre that is offline keeps working on the last answer it had, and
// the rules for how long are in licence-core.js.
import { meta } from './db.js';
import { LICENCE_URL } from './config.js';
import { keyToCode } from './db.js';
import { decideLicence } from './licence-core.js';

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

// What this phone believes right now, without touching the network.
export async function licenceState() {
  const c = await cached();
  // A phone the cap turned away, and that has no licence of its own to fall
  // back on: it says so plainly instead of pretending the centre has none.
  if (c && c.limit && !c.row) {
    return { mode: 'readonly', reason: 'device-limit', paidUntil: '', daysLeft: null, cap: c.limit.cap || 0, detail: `الاشتراك متسجل على ${c.limit.cap || 0} أجهزة` };
  }
  const st = decideLicence({
    licence: (c && c.row) || null,
    lastCheckAt: (c && c.lastCheckAt) || '',
    configured: licenceConfigured(),
  });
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
  // A licence in hand that the server no longer recognises: still a warning.
  if (c.row && c.unknown && st.mode === 'ok') {
    return { ...st, mode: 'warn', reason: 'unknown-centre', detail: 'السيرفر مش عارف السنتر ده' };
  }
  return st;
}

export async function licenceReadonly() {
  const st = await licenceState();
  return st.mode === 'readonly';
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
    const code = String(keyToCode(centreKey) || '').toUpperCase().replace(/[^A-Z2-9]/g, '');
    if (code) centre = await sha256Hex(code);
  } catch {
    return licenceState();
  }
  const prev = (await cached()) || {};
  const keep = () => ({ ...prev, centre, lastTryAt: new Date().toISOString() });
  try {
    const device = await deviceId();
    const res = await fetch(`${LICENCE_URL.replace(/\/$/, '')}/v1/licence?centre=${encodeURIComponent(centre)}&device=${encodeURIComponent(device)}`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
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
      const body = await res.json().catch(() => ({}));
      if (prev.row) await meta.set(KEY, keep());
      else await meta.set(KEY, { row: null, centre, lastCheckAt: now, lastTryAt: now, limit: { cap: body.cap || 0, count: body.count || 0 } });
    } else if (res.status === 404) {
      // The server does not know this centre. A phone holding a licence keeps
      // it and shows a warning; a phone with none starts its one window now and
      // keeps the first date, so a restart cannot start the fortnight again.
      if (prev.row) await meta.set(KEY, { ...keep(), unknown: true });
      else await meta.set(KEY, { row: null, centre, firstMissingAt: prev.firstMissingAt || now, lastCheckAt: now, lastTryAt: now, missing: true });
    } else {
      await meta.set(KEY, keep());
    }
  } catch {
    await meta.set(KEY, keep());
  }
  return licenceState();
}

// The strip at the top of the screen. Silent while everything is fine.
export function licenceBanner(st) {
  if (!st || st.mode === 'off' || st.mode === 'ok') return '';
  const left = st.daysLeft == null ? '' : st.daysLeft >= 0 ? ` · باقي ${st.daysLeft} يوم` : ` · خلص من ${Math.abs(st.daysLeft)} يوم`;
  if (st.mode === 'warn') {
    if (st.reason === 'unregistered') return `<div class="lic-strip warn">الاشتراك لسه متسجلش${left} — التطبيق شغال عادي</div>`;
    if (st.reason === 'unknown-centre') return `<div class="lic-strip warn">السيرفر مش عارف السنتر ده — التطبيق شغال عادي</div>`;
    return `<div class="lic-strip warn">${st.reason === 'expiring' ? `الاشتراك قرب يخلص${left}` : 'الاشتراك محتاج نت عشان يتأكد'}</div>`;
  }
  const why = st.reason === 'device-limit' ? `الاشتراك متسجل على ${st.cap || 0} أجهزة — كلمنا نزود العدد` : st.reason === 'suspended' ? 'الاشتراك موقوف' : st.reason === 'offline' ? st.detail : st.reason === 'no-licence' ? 'مفيش اشتراك متسجل للسنتر ده' : 'الاشتراك خلص';
  return `<div class="lic-strip stop">${why} — التطبيق بيعرض ويطبع اللي عنده، ومش بيسجل جديد</div>`;
}
