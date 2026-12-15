// Sync client. Local-first: selling never waits for the network. When a
// connection exists the app pushes what changed and pulls what is new.
//
// The server holds ciphertext only. Auth is the centre key itself (hashed), so
// there is no account to create on the server and nothing to reset.

import { meta, store } from './db.js';
import { DEFAULT_SYNC_URL } from './config.js';

async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The centre id and the sync secret are both derived from the centre key, so
// they are the same on every device without anything to register.
export async function centreIdFor(centreKeyB64) {
  const raw = atob(centreKeyB64);
  return sha256Hex(raw + '|divebook-centre');
}

export async function authFor(centreKeyB64) {
  const raw = atob(centreKeyB64);
  return sha256Hex(raw + '|divebook-auth');
}

export async function syncConfig() {
  const set = await meta.get('syncUrl', '');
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
}
export function getSession() {
  return session;
}

async function sha256HexLocal(text) {
  return sha256Hex(text);
}

// Tell the server about a staff account (create, PIN change, deactivate). Only
// the manager's session may do this; the server enforces it.
export async function pushAccount({ accountId, name, role, verifier, active }) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey || !session) return { skipped: true };
  const body = {
    centre: await centreIdFor(centreKey),
    auth: await authFor(centreKey), // only used to set up the first accounts
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    accounts: [{ id: accountId, name, role, verifier, active: active !== false }],
  };
  try {
    const res = await fetch(url + '/v1/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { error: res.status };
    return await res.json();
  } catch (e) {
    return { error: 'network' };
  }
}

// The verifier the server keeps: SHA-256 of the account key, nothing reversible.
export async function verifierFor(accountKey) {
  return sha256HexLocal(accountKey);
}

let running = null;

export function syncNow({ force = false } = {}) {
  if (running) return running;
  running = run(force).finally(() => {
    running = null;
  });
  return running;
}

async function run(force) {
  const url = await syncConfig();
  const centreKey = await meta.get('centreKey');
  if (!url || !centreKey) return { skipped: true };
  if (!navigator.onLine && !force) return { offline: true };

  const centre = await centreIdFor(centreKey);
  const since = (await meta.get('lastSync')) || '1970-01-01T00:00:00.000Z';
  const dirty = await store.dirty();

  const body = {
    centre,
    auth: await authFor(centreKey),
    ...(session ? { token: session.accountKey, accountId: session.accountId } : {}),
    since,
    changes: dirty.map((r) => ({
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
    res = await fetch(url + '/v1/sync', {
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
    return { error: res.status };
  }
  const json = await res.json();
  await store.markClean(dirty.map((r) => r.id));
  const changed = await store.applyRemote(json.changes || []);
  await meta.set('lastSync', json.now || new Date().toISOString());
  await meta.set('lastSyncError', null);
  await meta.set('lastSyncAt', new Date().toISOString());
  return { pushed: dirty.length, pulled: (json.changes || []).length, changed };
}

export function startAutoSync(onStatus) {
  const tick = async () => {
    const r = await syncNow();
    onStatus && onStatus(r);
  };
  window.addEventListener('online', tick);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  const timer = setInterval(tick, 60000);
  setTimeout(tick, 1500);
  return () => clearInterval(timer);
}
