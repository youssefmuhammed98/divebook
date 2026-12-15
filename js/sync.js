// Sync client. Local-first: selling never waits for the network. When a
// connection exists the app pushes what changed and pulls what is new.
//
// The server holds ciphertext only. Auth is the centre key itself (hashed), so
// there is no account to create on the server and nothing to reset.

import { meta, store } from './db.js';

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

export function syncConfig() {
  return meta.get('syncUrl', '');
}

export async function setSyncUrl(url) {
  return meta.set('syncUrl', String(url || '').trim().replace(/\/$/, ''));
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
