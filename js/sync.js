// Sync client. Local-first: selling never waits for the network. When a
// connection exists the app pushes what changed and pulls what is new.
//
// The server holds ciphertext only. Auth is the centre key itself (hashed), so
// there is no account to create on the server and nothing to reset.

import { meta, store, markAllDirty, deviceId } from './db.js';
import { DEFAULT_SYNC_URL, LEGACY_SYNC_URL } from './config.js';
import { learnServerTime } from './clock.js';

// A request that cannot hang. Without this, one stalled fetch leaves the
// module's "running" flag set and every later sync returns the same dead
// promise: the phone looks connected and silently stops catching up.
const REQUEST_TIMEOUT_MS = 12000;
async function fetchT(url, opts = {}, ms = REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The centre id and the sync secret are both derived from the centre key, so
// they are the same on every device without anything to register.
// The guest's page for one ticket, published to the sync worker under its own
// random token. Fire and forget: a ticket is never held up by this, and the QR
// falls back to the text payload when the publish did not happen.
export async function publishGuestTicket(token, snapshot) {
  const url = (await meta.get('syncUrl', '')) || DEFAULT_SYNC_URL;
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey || !token) return { skipped: true };
  try {
    const r = await fetch(String(url).replace(/\/$/, '') + '/v1/guest-ticket', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        centre: await centreIdFor(centreKey),
        auth: await authFor(centreKey),
        token,
        // Who is publishing. The server refuses a page from a centre secret
        // alone, so the account that is signed in travels with it.
        ...(session ? { accountKey: session.accountKey, accountId: session.accountId } : {}),
        ticket: snapshot,
      }),
    });
    return r.ok ? await r.json() : { error: r.status };
  } catch (e) {
    return { error: 'offline' };
  }
}

// The id a code hashes to. It is what a phone with nothing but a code sends to
// ask where that code's centre lives; it is no longer necessarily the id the
// records are kept under.
export async function codeIdFor(centreKeyB64) {
  const raw = atob(centreKeyB64);
  return sha256Hex(raw + '|divebook-centre');
}

// The id this phone's centre lives under on the server. A centre that has been
// sealed has an identity of its own, kept here when the phone learns it, and a
// code that is later changed does not move it. A centre that has never been
// sealed answers with the code's own hash, exactly as before.
export async function centreIdFor(centreKeyB64) {
  try {
    const held = await meta.get('centreId', '');
    // The remembered id belongs to the centre this phone is on. A key that is
    // not that centre's — a code typed on the join screen, a second centre he
    // was given — must be answered by its own hash. Answering it with the
    // remembered id sent a seller who had held another centre before to «no
    // such centre» and then to «make the first manager account» on a centre
    // that already had one.
    const heldKey = await meta.get('centreKey', '');
    const sameCentre = !heldKey || heldKey === centreKeyB64;
    if (sameCentre && held && /^[0-9a-f]{64}$/.test(String(held))) return String(held);
  } catch (e) {}
  return codeIdFor(centreKeyB64);
}

// Where a code points, and the sealed records key that travels with it.
export async function centreLookup(centreKeyB64) {
  const url = await syncConfig();
  if (!url || !centreKeyB64) return { error: 'no-url' };
  try {
    const res = await fetchT(url + '/v1/lookup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: await codeIdFor(centreKeyB64) }),
    });
    const text = await res.text().catch(() => '');
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {}
    if (!res.ok || !data) return { error: res.status || 'bad-answer' };
    return data;
  } catch (e) {
    return { error: 'network' };
  }
}

// Seal this centre's records key so that a phone holding only a code can open
// it. The server answers with what is already stored and never overwrites it,
// so the second phone to ask cannot replace the key the first one sealed.
export async function centreAdopt(centreKeyB64, dekWrapped) {
  const url = await syncConfig();
  if (!url || !centreKeyB64) return { error: 'no-url' };
  try {
    const res = await fetchT(url + '/v1/adopt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        centre: await codeIdFor(centreKeyB64),
        auth: await authFor(centreKeyB64),
        dekWrapped,
      }),
    });
    const text = await res.text().catch(() => '');
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {}
    if (!res.ok || !data) return { error: res.status || 'bad-answer' };
    return data;
  } catch (e) {
    return { error: 'network' };
  }
}

export async function authFor(centreKeyB64) {
  const raw = atob(centreKeyB64);
  return sha256Hex(raw + '|divebook-auth');
}

export async function syncConfig() {
  const set = await meta.get('syncUrl', '');
  // A phone that saved the old default takes the new one by itself: the address
  // is the product's, and a centre reading its own settings must not see the
  // maker's name. An address somebody typed is theirs and is left alone.
  if (set && LEGACY_SYNC_URL && String(set).replace(/\/$/, '') === LEGACY_SYNC_URL) {
    await meta.set('syncUrl', DEFAULT_SYNC_URL);
    return DEFAULT_SYNC_URL;
  }
  return set || DEFAULT_SYNC_URL || '';
}

export async function setSyncUrl(url) {
  return meta.set('syncUrl', String(url || '').trim().replace(/\/$/, ''));
}

// Who this device is signed in as. Set on a successful PIN entry; without it
// the client falls back to the legacy centre-key path, which the server only
// accepts until the centre has its first account.
let session = null;
export function setSession(s) {
  session = s || null;
  // The session outlives the page and the phone: he signs in once and stays
  // signed in until he signs out himself. It is stored beside the data it
  // unlocks, on this device only, and it is the only thing that ends it.
  meta.set('session', session ? { accountId: session.accountId, accountKey: session.accountKey } : null).catch(() => {});
}
export function getSession() {
  return session;
}

async function sha256HexLocal(text) {
  return sha256Hex(text);
}

// Tell the server about a staff account (create, PIN change, deactivate). Only
// the manager's session may do this; the server enforces it.
export async function pushAccount({ accountId, name, role, verifier, pinv, active }) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey || !session) return { skipped: true };
  const body = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey), // only used to set up the first accounts
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    accounts: [{ id: accountId, name, role, verifier, ...(pinv ? { pinv } : {}), active: active !== false }],
  };
  try {
    const res = await fetchT(url + '/v1/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { error: res.status };
    const json = await res.json().catch(() => null);
    // The server can take the request and still not write the row: it says so
    // nowhere except in the list it hands back. A row of mine that is not in
    // that list was refused, and the phone has to hear it as a refusal.
    if (json && Array.isArray(json.accounts) && !json.accounts.some((a) => a && a.id === accountId)) {
      return { ...json, error: 'refused', refused: [accountId] };
    }
    return json || {};
  } catch (e) {
    return { error: 'network' };
  }
}

// The verifier the server keeps: SHA-256 of the account key, nothing reversible.
export async function verifierFor(accountKey) {
  return sha256HexLocal(accountKey);
}

// Push every account's verifier in one request. The manager's device does this
// after a PIN sign-in, so accounts made before the server URL existed still
// reach it. If the server has account rows it cannot authenticate, the request
// is retried once with the repair flag, which the server accepts only for a
// centre created by this same centre credential and only until it is sealed.
export async function pushAllAccounts(accounts) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  // A phone at the front door has no session, and that is exactly the phone that
  // has to push: a centre whose accounts never reached the server cannot list a
  // name to sign in with, so waiting for a sign-in first is waiting forever. The
  // centre key is the credential for this one call, which is the window the
  // server opens until the centre has its first account.
  if (!url || !centreKey) return { skipped: true };
  const list = (accounts || [])
    .filter((a) => a && a.id && a.verifier)
    .map((a) => ({ id: a.id, name: a.name, role: a.role, verifier: a.verifier, ...(a.pinv ? { pinv: a.pinv } : {}), active: a.active !== false }));
  if (!list.length) return { skipped: true };
  const base = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey),
    recovery: (await meta.get('recoverySecret')) || undefined,
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    accounts: list,
  };
  const post = async (body) => {
    try {
      const res = await fetchT(url + '/v1/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await res.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(text);
      } catch (e) {}
      return { status: res.status, ok: res.ok, json, text: text.slice(0, 200) };
    } catch (e) {
      return { error: 'network' };
    }
  };
  // A 200 is not a receipt. The worker writes only the rows it can check and
  // answers ok for the rest, so the phone believed a seat was on the server
  // while the server had never heard of it. The answer is read row by row now,
  // and a row that did not come back is a failure this phone reports.
  const missingPart = (res) => {
    const back = res && res.ok && res.json && Array.isArray(res.json.accounts) ? res.json.accounts : null;
    if (!back) return { accepted: null, missing: null };
    const ids = new Set(back.map((a) => a && a.id));
    const accepted = list.filter((a) => ids.has(a.id));
    const missing = list.filter((a) => !ids.has(a.id));
    return { accepted, missing };
  };
  let r = await post(base);
  if (!r.ok && (r.status === 401 || r.status === 403)) {
    // A repair puts an account row back on the server. The account verifier is
    // what the server checks on every request; the PIN verifier is what the
    // phone checks at the door. A repair that carries only the first creates a
    // seat the server trusts and nobody can sign in to — so the repair carries
    // both or it does not run at all.
    const withPin = list.filter((a) => a.pinv);
    const managerWithPin = withPin.some((a) => a.role === 'manager');
    if (!managerWithPin) return { ...r, repairRefused: 'no-pin-verifier' };
    const repair = await post({ ...base, accounts: withPin, repair: true });
    if (repair.ok) return { ...repair, repaired: true };
    return repair;
  }
  const shortfall = missingPart(r);
  if (shortfall.missing && shortfall.missing.length) {
    // The same repair door, for a row the server took the request for and then
    // left out. Only rows that carry both verifiers may go through it.
    const withPin = shortfall.missing.filter((a) => a.pinv);
    if (withPin.length === shortfall.missing.length && withPin.some((a) => a.role === 'manager')) {
      const repair = await post({ ...base, accounts: withPin, repair: true });
      const after = missingPart(repair);
      if (repair.ok && (!after.missing || !after.missing.length)) {
        return { ...repair, repaired: true, accepted: shortfall.accepted };
      }
      if (repair.ok) return { ...repair, repaired: true, ...after };
    }
    return { ...r, ...shortfall };
  }
  return { ...r, ...shortfall };
}

// One letter to the guest, sent as the centre and never as anybody else. The
// address on it is the centre's own, from its own settings; the app has no
// other address to give, and the server refuses a letter without one. What
// comes back is the server's plain answer, not a code: the caller turns it
// into words the man at the counter can read.
export async function mailGuest({ to, replyTo, fromName, subject, text, html, attachment, booking }) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { error: 'no-url' };
  if (!session) return { error: 'signed-out' };
  const body = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey),
    token: session.accountKey,
    accountId: session.accountId,
    to,
    // The centre's own address is the letter's reply-to: the sender is the
    // app's own address, which the mail service has verified, so the guest can
    // answer the centre and the letter still lands. The worker refuses a letter
    // with no reply-to, because a guest with no one to answer has no one.
    ...(replyTo ? { replyTo } : {}),
    ...(fromName ? { fromName } : {}),
    subject,
    text,
    // Which ticket this letter is. The server keeps one letter per ticket, and
    // without this it can only tell letters apart by the subject.
    ...(booking ? { booking } : {}),
    ...(html ? { html } : {}),
    ...(attachment ? { attachment } : {}),
  };
  try {
    const res = await fetchT(url + '/v1/mail', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const raw = await res.text().catch(() => '');
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch (e) {}
    if (!res.ok) return { error: (data && data.error) || 'failed', status: res.status };
    return { ok: true, messageId: (data && data.messageId) || null };
  } catch (e) {
    return { error: 'network' };
  }
}

// A new device: the centre code is all it has, so it asks for the staff list.
// Nothing else is readable with the centre credential.
// The one call that makes a centre exist on the server. A centre the owner
// made in his panel has a licence and a code but no row on the sync side, and
// every push answers 401 until that row exists. The centre key alone is enough
// here — no account and no session — because the server creates the row on this
// call and only refuses the key alone once accounts exist.
export async function bootstrapCentre(accounts) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { error: 'no-url' };
  const body = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey),
    accounts: Array.isArray(accounts) ? accounts : [],
  };
  try {
    const res = await fetchT(url + '/v1/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await res.text().catch(() => '');
    return { ok: res.ok, status: res.status, text: text.slice(0, 200) };
  } catch (e) {
    return { error: 'network' };
  }
}

export async function fetchAccounts(centreKeyB64) {
  const url = await syncConfig();
  if (!url || !centreKeyB64) return { error: 'no-url' };
  try {
    const res = await fetchT(url + '/v1/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ centre: await centreIdFor(centreKeyB64), auth: await authFor(centreKeyB64) }),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) return { error: res.status, text: text.slice(0, 120) };
    // The server answered. What it said may still be unreadable — a proxy page,
    // a half-written body, a shape this build does not know — and that is not a
    // network fault: calling it one put «cannot reach the server» on a phone
    // whose sync loop was getting 200s every fifteen seconds, and locked the
    // person out of an app that was working underneath. The two are said apart.
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { error: 'bad-answer', text: text.slice(0, 120) };
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.accounts)) {
      return { error: 'bad-answer', text: text.slice(0, 120) };
    }
    return { accounts: data.accounts };
  } catch (e) {
    return { error: 'network' };
  }
}

// One account, telling the server the two things only it can know: the
// fingerprint of its PIN, and the key it now presents, which is made from that
// PIN and a salt of its own. Two doors, in this order: an account the server
// has no fingerprint for proves itself with the key it already holds; an account
// it does know proves itself with the PIN. Neither door can create an account,
// change a name or a role, or touch anybody else's row.
export async function pushOwnKey({ accountId, verifier, pinv, keySalt, pin }) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey || !accountId || !verifier) return { skipped: true };
  const base = { centre: await centreIdFor(centreKey), auth: await authFor(centreKey), accountId };
  const row = { id: accountId, verifier, ...(pinv ? { pinv } : {}), ...(keySalt ? { keySalt } : {}) };
  const session = getSession();
  const post = async (body) => {
    try {
      const res = await fetchT(url + '/v1/accounts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await res.text().catch(() => '');
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (e) {}
      return { ok: res.ok, status: res.status, data };
    } catch (e) {
      return { error: 'network' };
    }
  };
  const first = await post({ ...base, ...(session && session.accountKey ? { token: session.accountKey } : {}), accounts: [row] });
  if (first && first.ok) return first;
  if (!pin) return first;
  return await post({ ...base, accounts: [row], pin: String(pin) });
}

// The ratings the guests wrote on their own ticket pages, read back for the
// centre. The server decides what comes back: a seller's account gets only the
// ratings on his own tickets, the manager's gets the centre's.
export async function fetchRatings(centreKeyB64, accountId, accountKey) {
  const url = await syncConfig();
  if (!url || !centreKeyB64) return { error: 'no-url' };
  try {
    const res = await fetchT(url + '/v1/ratings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        centre: await centreIdFor(centreKeyB64),
        auth: await authFor(centreKeyB64),
        accountId: accountId || undefined,
        accountKey: accountKey || undefined,
      }),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) return { error: res.status, text: text.slice(0, 120) };
    const data = JSON.parse(text);
    return { ratings: Array.isArray(data.ratings) ? data.ratings : [], scope: data.scope || '' };
  } catch (e) {
    return { error: 'network' };
  }
}

// Ask the server whether this PIN is still the one it holds for the account.
// Only the verifier travels, never the PIN. The manager can change a seller's
// PIN from the manager's phone, and this is how that seller's phone finds out.
export async function pinCheck(centreKeyB64, accountId, pinv) {
  const url = await syncConfig();
  if (!url || !centreKeyB64) return { error: 'no-url' };
  try {
    const res = await fetchT(url + '/v1/pin-check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        centre: await centreIdFor(centreKeyB64),
        auth: await authFor(centreKeyB64),
        accountId,
        pinv,
      }),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) return { error: res.status };
    const data = JSON.parse(text);
    return { match: data && data.match === true, known: !(data && data.known === false) };
  } catch (e) {
    return { error: 'network' };
  }
}

// Rows per push. Small enough that a bad connection can still get one through.
const PUSH_CHUNK = 25;

let running = null;
let runningSince = 0;

export function syncNow({ force = false } = {}) {
  // A sync that has been "in flight" for longer than the request timeout is
  // not in flight: drop it rather than let it wedge the phone forever.
  if (running && Date.now() - runningSince > REQUEST_TIMEOUT_MS + 8000) {
    running = null;
  }
  if (running) return running;
  runningSince = Date.now();
  running = run(force).finally(() => {
    running = null;
    runningSince = 0;
  });
  return running;
}

// A sync that really runs now, even if one is in flight: the caller gets its
// own answer instead of the answer to somebody else's request. Sign-in needs
// this, because the tick that fired a moment earlier started before the session
// existed and answers "signed-out".
export async function syncNowFresh(opts = {}) {
  if (running) {
    try {
      await running;
    } catch (e) {
      /* the in-flight one failed; ours still runs */
    }
  }
  return syncNow(opts);
}

// A row the server would not overwrite is not sent again until it changes, and
// no two attempts sit closer together than this. A phone that retries a losing
// row every couple of seconds burns a customer's data and battery for nothing,
// and it is the shape that filled a database with dead rows this morning.
const RETRY_FLOOR_MS = 30000;
// A refused sign-in is not a slow network. The server answered «I do not know
// this account», and asking it again every thirty seconds cannot change that:
// only a fresh sign-in can. The phone stops asking for half an hour and lets
// the screen ask the person instead, so a dead session does not read as bad
// wifi and does not burn a customer's data retrying a closed door.
const AUTH_FLOOR_MS = 30 * 60 * 1000;
// The floor lives on the phone, not in a variable: a page that reloads, or a
// build that swaps itself in, used to start again with no floor at all.
const FLOOR_KEY = 'syncNotBefore';
async function floorLeft() {
  const until = Number((await meta.get(FLOOR_KEY, 0)) || 0);
  return Math.max(0, until - Date.now());
}
async function setFloor(ms) {
  await meta.set(FLOOR_KEY, ms > 0 ? Date.now() + ms : 0).catch(() => null);
}
export async function syncFloorLeft() {
  return floorLeft();
}

async function run(force, retriedAuth = false) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { skipped: true };
  if (!navigator.onLine && !force) return { offline: true };
  if (!force) {
    const left = await floorLeft();
    if (left > 0) {
      // A floor is for a closed door, not for work. While rows are waiting the
      // phone keeps trying on the short retry floor instead of sitting still for
      // half an hour: a brand-new centre's first booking used to wait out an
      // auth floor set before the centre existed, with nothing on the screen
      // saying so.
      const queued = await store.dirty().catch(() => null);
      const waiting = Array.isArray(queued) ? queued.length : 0;
      const sinceFloor = AUTH_FLOOR_MS - left;
      if (!waiting || sinceFloor < RETRY_FLOOR_MS) return { skipped: true, floorMs: left };
    }
  }
  // Nothing to sync as before a PIN is entered: the centre key alone is refused
  // once the centre has accounts, and a 403 in the log looks like a bug. A
  // forced sync is the exception, and only for a centre that has no accounts
  // yet — the server accepts the centre key alone exactly until then, and that
  // is how a phone holding the code can repair a centre whose accounts never
  // landed.
  if (!session && !force) return { skipped: 'signed-out' };

  const centre = await centreIdFor(centreKey);
  // Two cursors, because the server and the phones do not share a clock.
  //
  // sinceSeq is the one that matters: the server stamps every write with a
  // version number from a per-centre counter and this phone asks for everything
  // above the last version it saw. A booking can then never be written behind
  // the cursor, however wrong a phone's clock is and however exactly it lands
  // inside another phone's pull.
  //
  // since is the clock cursor the first builds used, kept so this phone still
  // works against a server that has not been updated: it re-reads the last five
  // minutes, and applyRemote keeps the newer copy of anything seen twice.
  // The cursor belongs to the account, not to the phone. A phone that signs in
  // as a seller for ten minutes and then goes back to the manager kept ONE
  // cursor, so the seller's pull advanced it past a window the manager never
  // received and no later manager sync ever asked for that window again: five
  // tickets and an account row stayed missing while everything made afterwards
  // arrived. Each account now has its own cursor, and each cursor carries the
  // role that answered with it, so a role that changes under the same account
  // starts again from zero instead of resuming on another role's scope.
  const cursors = (await meta.get('syncCursors')) || {};
  const cursorKey = (session && session.accountId) || 'centre';
  const legacySeq = Number((await meta.get('lastSeq')) || 0) || 0;
  // The old single cursor belongs to the phone, not to an account, so it may be
  // used exactly once: on a phone that has no per-account cursors at all, which
  // is a phone updating from a build that only ever kept one. Handing it to an
  // account that simply has no cursor yet is the bug this map was built to end:
  // the seller syncs first and the old cursor moves to her place, then the
  // manager signs in, is handed that same number, and asks only for what came
  // after it — so his tickets, written before it, are never asked for again and
  // home reads «مفيش رحلات النهارده» on a phone that joined a busy centre.
  const anyCursor = Object.keys(cursors).length > 0;
  let cur = cursors[cursorKey] || (!anyCursor && legacySeq ? { seq: legacySeq, id: null, role: null } : { seq: 0, id: null, role: null });
  // One read of the whole scope, once per phone, after this build. Until it, a
  // seller's pull carried only his own rows and the centre's lists, so the
  // manager's confirmation of his handover, the accountant's price and every
  // other role's edit on his tickets were filtered out of the answer while the
  // cursor moved past them. Those rows are inside the cursor now, and no later
  // sync would ever ask for them again. Reading from zero costs one answer per
  // phone and puts every phone back in agreement with the centre.
  const readScopeV = Number((await meta.get('readScopeV')) || 0) || 0;
  if (readScopeV < 2) cur = { seq: 0, id: null, role: cur.role };
  const lastSeq = Number(cur.seq) || 0;
  // The id that goes with the seq, so a batch cut at the page boundary is
  // resumed exactly where it stopped instead of past its tail.
  const lastSeqId = cur.id || null;
  const lastSync = (await meta.get('lastSync')) || '1970-01-01T00:00:00.000Z';
  const overlap = 5 * 60 * 1000;
  const since = new Date(new Date(lastSync).getTime() - overlap).toISOString();
  const dirty = await store.dirty();
  // A phone that sold for a week with no signal comes back with hundreds of
  // rows. Posting all of them in one request with a twelve-second timeout is how
  // a weak connection retries the same oversized batch forever: the rows stay
  // dirty and nothing ever leaves. The batch is bounded, and the rest stays in
  // the queue for the next tick, which this one schedules straight away.
  // A row that lost to a newer copy on the server is held back until its own
  // content changes: same id, same updatedAt means the same answer.
  const memo = (await meta.get('lostMemo')) || {};
  // A row the server would not take waits, and then asks again. It used to be
  // written off for good — one refusal and the row was never offered again
  // until its content changed — and a centre ended up with 182 rows parked on a
  // phone, some of them carrying money, with no way back. The memo now records
  // how many times the row has been refused and when it may be tried again, and
  // the wait grows: a refusal that has since cleared (a licence, a centre that
  // had not reached the server yet, a session that was the wrong account) goes
  // up on its own. A row the server keeps refusing is retried at most once a
  // day and stays on the phone and on the manager's screen until it is taken.
  const HOLD_STEPS_MS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000, 24 * 60 * 60 * 1000];
  const holdOf = (r) => {
    const v = memo[String(r.id)];
    if (v == null) return null;
    // An entry written by an older build is a bare version string: it becomes a
    // first-attempt entry, due now, so nothing that was parked is parked for
    // good by an upgrade.
    if (typeof v === 'string') return v === r.updatedAt ? { at: v, n: 1, next: 0 } : null;
    if (!v || v.at !== r.updatedAt) return null;
    return v;
  };
  const heldBack = (r) => {
    const h = holdOf(r);
    return !!(h && Number(h.next || 0) > Date.now());
  };
  const dead = dirty.filter((r) => heldBack(r));
  const live = dirty.filter((r) => !heldBack(r));
  const chunk = live.slice(0, PUSH_CHUNK);

  const body = {
    centre,
    auth: await authFor(centreKey),
    // Which phone is writing. The licence counts the devices a centre may use,
    // and a count taken only at boot let a ninth phone write all day; the server
    // can only count what each push tells it, so every push says who it is.
    dev: await deviceId(),
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    since,
    sinceSeq: lastSeq,
    ...(lastSeqId ? { sinceId: lastSeqId } : {}),
    changes: chunk.map((r) => ({
      id: r.id,
      kind: r.kind,
      updatedAt: r.updatedAt,
      deleted: r.deleted ? 1 : 0,
      iv: r.iv,
      ct: r.ct,
    })),
  };

  let res;
  try {
    res = await fetchT(url + '/v1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    await meta.set('lastSyncError', String(e.message || e));
    return { error: 'network' };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    await meta.set('lastSyncError', res.status + ' ' + text.slice(0, 200));
    // A 401 on a centre that has just been set up means «not provisioned yet»,
    // not «wrong token»: the accounts push is what creates the centre and its
    // accounts on the server, and until that has landed the sync is asking
    // about a centre the server has never heard of. So the phone provisions
    // first and asks once more straight away; only a refusal after that is a
    // real refusal, and only that sets the long floor.
    if ((res.status === 401 || res.status === 409 || res.status === 428) && !retriedAuth) {
      try {
        // The accounts on this phone, verifiers and all: this is the call that
        // creates the centre and its accounts on the server.
        await pushAllAccounts(await store.list('account'));
      } catch (e) {
        /* the retry below is what answers */
      }
      return run(force, true);
    }
    if (res.status === 401) await setFloor(AUTH_FLOOR_MS);
    return { error: res.status };
  }
  const json = await res.json();
  // Only the rows the server says it wrote are clean. A row it skipped (a kind
  // this role may not write, a licence that stopped between ticks) stays dirty
  // and goes up again, instead of being marked sent and lost on this phone.
  const acceptedIds = Array.isArray(json.accepted) ? new Set(json.accepted.map(String)) : null;
  const sent = acceptedIds ? chunk.map((r) => r.id).filter((id) => acceptedIds.has(String(id))) : chunk.map((r) => r.id);
  await store.markClean(sent);
  // Patches that are up have done their work: they are kept for a day in case a
  // phone that was off asks for them again, then dropped.
  store.dropCleanPatches().catch(() => {});
  // The phone's own centre id, so a row that names another centre can be
  // dropped before it is written (see applyRemote).
  const ownCentre = await centreIdFor(centreKey).catch(() => null);
  const applied = await store.applyRemote(json.changes || [], ownCentre);
  // What came in against what the phone kept. A row that is neither applied nor
  // deliberately skipped is the one case that must never be walked past: the
  // cursor is a promise that everything below it is on this phone.
  // applyRemote answers with counts now; `changed` is what it applied, and the
  // rest of this function (and its callers) still read it by that name. It was
  // left undefined for one build, which threw at the end of every sync and took
  // the loop down with it.
  const changed = applied && typeof applied === 'object' ? Number(applied.changed) || 0 : Number(applied) || 0;
  const recv = applied && typeof applied === 'object' ? Number(applied.received) || 0 : 0;
  const kept = applied && typeof applied === 'object' ? (Number(applied.changed) || 0) + (Number(applied.skipped) || 0) : 0;
  const gaps = applied && typeof applied === 'object' ? Math.max(0, recv - kept) : 0;
  if (readScopeV < 2) await meta.set('readScopeV', 2);
  // Only forward to a version we were actually handed rows for.
  if (!gaps && typeof json.cursor === 'number' && Number.isFinite(json.cursor)) {
    const answeredRole = json.role || cur.role || null;
    // A different role answering the same account is a different scope: the
    // cursor that was right for the old one says nothing about what this one
    // has seen, so it goes back to zero and the phone pulls its whole scope.
    const roleChanged = !!(cur.role && answeredRole && cur.role !== answeredRole);
    cursors[cursorKey] = roleChanged
      ? { seq: 0, id: null, role: answeredRole }
      : { seq: json.cursor, id: json.cursorId || null, role: answeredRole };
    await meta.set('syncCursors', cursors);
    // The old single cursor is still written for a phone that has not updated
    // its code yet; nothing in this build reads it.
    await meta.set('lastSeq', json.cursor);
    await meta.set('lastSeqId', json.cursorId || null);
  }
  if (gaps) {
    // The books did not balance, so the sync did not happen: the cursor stays
    // where it was and the phone says so, and the next tick asks for the same
    // window again instead of losing it.
    await meta.set('lastSyncError', 'partial: ' + gaps + ' of ' + recv + ' rows did not apply');
    return { error: 'partial', gaps, received: recv };
  }
  // The server tells the phone what time it is on every sync, and that time is
  // what every write is stamped with from now on: a phone whose clock is behind
  // stops having its genuinely newer edits refused as older than the row.
  if (json && json.now) learnServerTime(json.now);
  await meta.set('lastSync', json.now || new Date().toISOString());
  await meta.set('lastSyncError', null);
  await meta.set('lastSyncAt', new Date().toISOString());
  const queued = Math.max(0, dirty.length - chunk.length);
  // More waiting: keep going rather than wait a whole tick for each batch.
  if (queued) setTimeout(() => { syncNow().catch(() => {}); }, 800);
  // Rows the server would not take, by name. They stay in the queue (they are
  // not in `accepted`), so the phone keeps sending them, and the screen says how
  // many and why they are still here instead of blaming the server for being
  // down when it answered perfectly well.
  const refused = Array.isArray(json.refused) ? json.refused.length : 0;
  // Which rows, and the server's own reason for each. A count on its own told a
  // centre that something was stuck and never what, so nobody could act on it.
  const refusedDetail = Array.isArray(json.refusedDetail) ? json.refusedDetail.slice(0, 60) : [];
  const lost = Array.isArray(json.lost) ? json.lost.map(String) : [];
  // Every row the server named as not taken goes on the memo, whatever reason it
  // gave: a refused row is as dead as a lost one until its content changes.
  if (refusedDetail.length) {
    const m0 = (await meta.get('lostMemo')) || {};
    // Why each held row is held, kept beside the memo so the strip can say it
    // in the server's own terms instead of «مش هتطلع» with no reason.
    const w0 = (await meta.get('lostWhy')) || {};
    for (const d of refusedDetail) {
      const id = String((d && d.id) || '');
      const row = chunk.find((c) => String(c.id) === id);
      if (row) {
        const prev = m0[id];
        const n = (prev && typeof prev === 'object' && prev.at === row.updatedAt ? Number(prev.n) || 0 : 0) + 1;
        m0[id] = { at: row.updatedAt, n, next: Date.now() + HOLD_STEPS_MS[Math.min(n, HOLD_STEPS_MS.length) - 1] };
        w0[id] = String((d && d.why) || 'refused');
      }
    }
    await meta.set('lostMemo', m0).catch(() => null);
    await meta.set('lostWhy', w0).catch(() => null);
  }
  if (lost.length) {
    const memoNow = (await meta.get('lostMemo')) || {};
    const whyNow = (await meta.get('lostWhy')) || {};
    for (const id of lost) {
      const row = chunk.find((c) => String(c.id) === id);
      if (row) {
        const prev = memoNow[id];
        const n = (prev && typeof prev === 'object' && prev.at === row.updatedAt ? Number(prev.n) || 0 : 0) + 1;
        memoNow[id] = { at: row.updatedAt, n, next: Date.now() + HOLD_STEPS_MS[Math.min(n, HOLD_STEPS_MS.length) - 1] };
        whyNow[id] = 'lost';
      }
    }
    // The memo only ever needs the rows that are still waiting: an entry whose
    // row is gone or has changed since has done its work and is dropped, so the
    // list cannot grow for ever the way the conflict rows did.
    for (const id of Object.keys(memoNow)) {
      const still = dirty.find((r) => String(r.id) === id);
      const at = memoNow[id] && typeof memoNow[id] === 'object' ? memoNow[id].at : memoNow[id];
      if (!still || still.updatedAt !== at) {
        delete memoNow[id];
        delete whyNow[id];
      }
    }
    await meta.set('lostMemo', memoNow).catch(() => null);
    await meta.set('lostWhy', whyNow).catch(() => null);
  }
  // The server can hold a newer copy of the centre's own record than this phone
  // does: a restore, a repair made on the server, or another phone's rename that
  // this one was never handed. A phone that keeps its older copy goes on pushing
  // a row the server will not take, so the row never turns clean and the badge
  // sits on «شغل لسه مش طالع» for ever while everything else is synced.
  // The sync answer already says what the server holds and when. When its copy is
  // newer than this phone's, the server's copy is the one that governs, so the
  // row is marked sent and the badge settles; an edit made here afterwards is
  // stamped later than the server's and goes up normally.
  const srvCentre = json && json.centreRecord;
  let adoptedCentre = false;
  if (srvCentre && srvCentre.has && srvCentre.updatedAt) {
    const mine = await store.get('centre').catch(() => null);
    const mineAt = String((mine && mine.updatedAt) || '');
    if (mineAt && String(srvCentre.updatedAt) > mineAt) {
      await store.markClean(['centre']).catch(() => null);
      const memo0 = (await meta.get('lostMemo')) || {};
      const why0 = (await meta.get('lostWhy')) || {};
      if (memo0['centre'] || why0['centre']) {
        delete memo0['centre'];
        delete why0['centre'];
        await meta.set('lostMemo', memo0).catch(() => null);
        await meta.set('lostWhy', why0).catch(() => null);
      }
      adoptedCentre = true;
      // The queue this run counted still holds the row, so one more tick says
      // the truth to the badge instead of leaving it on «not out yet» until the
      // next scheduled one. It cannot loop: the row is clean by then.
      setTimeout(() => { syncNow().catch(() => {}); }, 500);
    }
  }
  // A floor is for a phone that made no progress at all. A queue that is moving
  // — even with one row held back — must not be slowed to a batch every thirty
  // seconds, or a centre stands still on its busiest morning.
  const noProgress = chunk.length > 0 && lost.length + refused >= chunk.length;
  await setFloor(noProgress ? RETRY_FLOOR_MS : 0);
  // The arithmetic of one batch, so the phone can say what happened to it.
  const batch = {
    attempted: chunk.length,
    accepted: sent.length,
    refused: refused,
    lost: lost.length,
    waiting: Math.max(0, dirty.length - chunk.length),
    dead: dead.length,
  };
  return { pushed: chunk.length, pulled: (json.changes || []).length, changed, cursor: json.cursor, cursorId: json.cursorId || null, role: json.role || null, queued, refused, refusedDetail, batch,
    // Whether the centre's records key is sealed, exactly as the server said it.
    // The answer has carried this since the sync answer learned to, but this
    // summary dropped it on the way, so the seal that waits for «not sealed»
    // never heard the word and no phone ever sealed. A null means the server
    // said nothing about it and the phone must not act on a guess.
    sealed: json.sealed === true ? true : json.sealed === false ? false : null,
    dekVersion: Number(json.dekVersion || 0),
    // The server's own answer about the centre's record: whether it holds one,
    // and the timestamp of the newest it holds. A phone decides whether to write
    // its own copy up from this, not from what it happens to have locally.
    centreRecord: (json && json.centreRecord) || null };
}

let started = false;
export function startAutoSync(onStatus) {
  // One ticker per page. Called again after a sign-in so a device that started
  // empty (setup or join) gets its ticker too.
  if (started) return () => {};
  started = true;
  let retryTimer = null;
  let fails = 0;
  const tick = async () => {
    const r = await syncNow();
    const failed = !!(r && (r.error || r.offline));
    fails = failed ? fails + 1 : 0;
    onStatus && onStatus(r);
    // A dropped request is normal on a boat's wifi, and a deploy or a blip on
    // the server's side is over in seconds. Waiting the full beat left a phone
    // that had failed once showing a fault for fifteen seconds after the server
    // was answering again, so a failure is followed up in four seconds, then
    // ten, then the ordinary beat.
    if (retryTimer) clearTimeout(retryTimer);
    if (failed) {
      // A server that says it is busy asks for a wait, not for another try:
      // knocking again in four seconds just collects another 429.
      const wait = r && r.error === 429 ? 30000 : fails <= 2 ? 4000 : fails <= 4 ? 10000 : 30000;
      retryTimer = setTimeout(() => { tick().catch(() => {}); }, wait);
    }
  };
  // One tick at a time, whatever fires it. A flapping connection used to queue
  // a request per event on top of the ordinary beat.
  let ticking = false;
  const once = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await tick();
    } finally {
      ticking = false;
    }
  };
  window.addEventListener('online', once);
  window.addEventListener('focus', once);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) once();
  });
  // Short enough that a sale on one phone shows on the manager's within a few
  // seconds, and cheap: one small request per phone per tick.
  const timer = setInterval(tick, 15000);
  setTimeout(tick, 1500);
  return () => clearInterval(timer);
}

// --- the day's ticket numbers -----------------------------------------
//
// A serial used to come from a counter on the phone. Two phones selling in the
// same minute both issued 001, and only the three-letter device tag told the two
// tickets apart: on paper, «تكت 001» was two tickets. The number now comes from
// the centre, which hands out a block of numbers to a device in one answer, so
// a phone that is offline can keep selling from its own block and still never
// meet another phone's numbers.
//
// The contract with the server, one request:
//   POST {url}/v1/serial  {centre, auth, token, accountId, day, size, floor}
//   → {from, to}            inclusive, reserved for this caller, never reused
// `floor` is the highest number this device has already seen for that day, so a
// server that has never counted before (a new deploy, an old centre) cannot hand
// out a number that is already on a ticket. size 1 is a single number, size 25 a
// block for the day. Nothing secret is in the request and the answer is two
// integers.
export async function reserveSerials({ day, size = 1, floor = 0 }) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { error: 'no-url' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { error: 'offline' };
  const body = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey),
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    day: String(day || ''),
    size: Math.max(1, Math.min(200, Number(size) || 1)),
    floor: Math.max(0, Math.floor(Number(floor) || 0)),
  };
  try {
    const res = await fetchT(url + '/v1/serial', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }, 8000);
    if (!res.ok) return { error: res.status };
    const j = await res.json();
    const from = Number(j && j.from);
    const to = Number(j && j.to);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 1 || to < from) return { error: 'bad-answer' };
    return { from, to };
  } catch (e) {
    return { error: 'network' };
  }
}

// The phone believes it is in sync and the server does not have the rows. That
// happens when a centre's rows are gone from the server but this phone's cursor
// is already past them: every sync then sends nothing, pulls nothing, and comes
// back a clean 200 while the server stays empty. This puts the whole store back
// in the queue and rewinds the cursors, so the next sync is a full upload.
// The ids the server holds as deleted.
//
// A restore is the one moment this matters. The file it puts back may have been
// written before somebody deleted a ticket, and the file cannot know about a
// delete made after it: the row in the file is live, the restore pushes it, and
// the server's tombstone — the one thing that keeps that ticket off every other
// phone — is overwritten by a copy that is newer only because the restore
// stamped it. So the phone asks the server which ids it has as deleted, and
// those stay deleted here. It is the same rule the pull already applies: a
// delete always wins over a live copy.
//
// Asking deletes nothing: the answer is a list of ids and the caller decides.
// Null means the server could not be asked, and the restore carries on as it
// always did rather than stopping a manager who needs his data back.
export async function serverDeletedIds() {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const centre = await centreIdFor(centreKey);
  const auth = await authFor(centreKey);
  const gone = [];
  let sinceSeq = 0;
  let sinceId = null;
  for (let page = 0; page < 60; page++) {
    let json = null;
    try {
      const res = await fetchT(url + '/v1/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          centre,
          auth,
          ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
          since: '1970-01-01T00:00:00.000Z',
          sinceSeq,
          ...(sinceId ? { sinceId } : {}),
          changes: [],
        }),
      });
      if (!res.ok) return page === 0 ? null : gone;
      json = await res.json();
    } catch (e) {
      return page === 0 ? null : gone;
    }
    const rows = (json && json.changes) || [];
    for (const r of rows) if (r && r.deleted && r.id) gone.push(r.id);
    const cursor = json && typeof json.cursor === 'number' ? json.cursor : null;
    // Nothing came back, or the server did not move its cursor: the whole set
    // has been read, and asking again would loop for ever.
    if (!rows.length || cursor === null || cursor <= sinceSeq) break;
    sinceSeq = cursor;
    sinceId = json.cursorId || null;
  }
  return gone;
}

// Read the last few days again, once, without moving the cursor and without
// sending anything. Used where a phone is missing a fact the server already
// holds — a receipt it threw away — and its cursor is past the row that carries
// it, so no ordinary sync will ever look at it again.
export async function syncReapplyRecent(days = 2) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { error: 'no-url' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { error: 'offline' };
  const centre = await centreIdFor(centreKey);
  const auth = await authFor(centreKey);
  const since = new Date(Date.now() - Math.max(1, Math.min(2, days)) * 24 * 60 * 60 * 1000).toISOString();
  let res;
  try {
    res = await fetchT(url + '/v1/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        centre,
        auth,
        ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
        since,
        changes: [],
      }),
    }, 12000);
  } catch (e) {
    return { error: 'network' };
  }
  if (!res.ok) return { error: res.status };
  const json = await res.json().catch(() => null);
  if (!json || !Array.isArray(json.changes)) return { error: 'bad-answer' };
  const ownCentre = await centreIdFor(centreKey).catch(() => null);
  const applied = await store.applyRemote(json.changes, ownCentre).catch(() => null);
  // The cursor is deliberately not touched: this is a second look, not a sync.
  return { rows: json.changes.length, applied: applied && applied.changed ? applied.changed : 0 };
}

export async function reuploadEverything({ mine = null, all = false } = {}) {
  const n = await markAllDirty({ mine, all });
  await meta.set('lastSeq', 0);
  await meta.set('lastSync', '1970-01-01T00:00:00.000Z');
  const r = await syncNowFresh({ force: true });
  return { marked: n, result: r };
}
