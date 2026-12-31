// Storage, encryption and accounts.
//
// Everything the app keeps is a record: { id, kind, updatedAt, deleted, data }.
// Records are stored in IndexedDB with their payload encrypted (AES-GCM) by a
// key derived from the centre key. The same encrypted blob is what sync sends,
// so the server only ever holds ciphertext.

// Every write is stamped with the server's time when the app knows it, never
// with a phone clock that may be behind the server's.
import { nowStamp } from './clock.js';

const DB_NAME = 'divebook';
const DB_VERSION = 1;
// Rows of this kind are not records: each one is the list of fields somebody
// changed on another record, and it is applied field by field on arrival.
const PATCH_KIND = '__patch';
const textEnc = new TextEncoder();
const textDec = new TextDecoder();

let dbp = null;

export function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'id' });
        s.createIndex('kind', 'kind');
        s.createIndex('dirty', 'dirty');
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('local')) db.createObjectStore('local', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try {
      out = fn(s);
    } catch (e) {
      reject(e);
      return;
    }
    // A request resolves with its own result, and a request for a key that is
    // not there has no result at all: undefined, not the request object. Handing
    // back the request made a missing row look like a row, and the next put
    // failed with "key path did not yield a value" — which is how a second
    // phone's first write died with no message on screen.
    t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const meta = {
  async get(k, dflt = null) {
    const row = await tx('meta', 'readonly', (s) => s.get(k));
    return row ? row.v : dflt;
  },
  async set(k, v) {
    await tx('meta', 'readwrite', (s) => s.put({ k, v }));
    return v;
  },
  async all() {
    return tx('meta', 'readonly', (s) => s.getAll());
  },
};

// Put a whole backup back in one transaction: either everything in the file
// lands or nothing does, so a restore can never leave half the data behind.
export async function replaceAll({ records = [], meta: metaRows = [] } = {}) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const t = db.transaction(['records', 'meta', 'local'], 'readwrite');
    const rs = t.objectStore('records');
    const ms = t.objectStore('meta');
    rs.clear();
    ms.clear();
    t.objectStore('local').clear();
    for (const r of records) if (r && r.id) rs.put(r);
    for (const m of metaRows) if (m && m.k) ms.put(m);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  tombCache = null;
}

// --- crypto ------------------------------------------------------------

const b64 = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))),
  dec: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};

export function randomB64(bytes = 32) {
  return b64.enc(crypto.getRandomValues(new Uint8Array(bytes)));
}

let recordKey = null;

// The centre key is 32 random bytes generated on the first device. It is the
// one thing that can decrypt the synced data, so it is shown once as a
// recovery code and typed into any other device (the manager's phone).
export async function setCentreKey(centreKeyB64) {
  const raw = b64.dec(centreKeyB64);
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  recordKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: textEnc.encode('divebook-v1'), info: textEnc.encode('records') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  return recordKey;
}

// --- the records key that is not the code ------------------------------
//
// The code used to BE the records key: HKDF over the code bytes, and nothing
// else. A code that changed therefore orphaned every row written under the old
// one. The records now have a key of their own. It is sealed with a key derived
// from the code and kept beside the centre on the server, so a new phone opens
// it with the code it was given, and a rotation re-seals the same key under the
// new code instead of replacing it. A centre that has not been sealed yet keeps
// working exactly as before: the key is then the one the code derives, and the
// first phone to open it seals that key as it stands.
const KEK_INFO = 'divebook-dek';
const RECORD_INFO = 'records';

export async function codeKeyBytes(centreKeyB64) {
  const raw = b64.dec(centreKeyB64);
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: textEnc.encode('divebook-v1'), info: textEnc.encode(RECORD_INFO) },
    base,
    256,
  );
  return b64.enc(bits);
}

export async function setDataKeyB64(b64key) {
  const raw = b64.dec(b64key);
  recordKey = await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return recordKey;
}

// The key a sealed package is opened with: derived from the code, used for
// nothing but sealing and opening that one package.
export async function codeKek(centreKeyB64) {
  const raw = b64.dec(centreKeyB64);
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: textEnc.encode('divebook-v1'), info: textEnc.encode(KEK_INFO) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function sealWithKek(kek, b64bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, b64.dec(b64bytes));
  return b64.enc(iv) + '.' + b64.enc(ct);
}

export async function openWithKek(kek, sealed) {
  const parts = String(sealed || '').split('.');
  if (parts.length !== 2) throw new Error('bad package');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.dec(parts[0]) }, kek, b64.dec(parts[1]));
  return b64.enc(pt);
}

export function newKeySalt() {
  return randomB64(16);
}

export async function encryptJson(obj) {
  if (!recordKey) throw new Error('locked');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, recordKey, textEnc.encode(JSON.stringify(obj)));
  return { iv: b64.enc(iv), ct: b64.enc(ct) };
}

export async function decryptJson(blob) {
  if (!recordKey) throw new Error('locked');
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64.dec(blob.iv) },
    recordKey,
    b64.dec(blob.ct),
  );
  return JSON.parse(textDec.decode(pt));
}

// Recovery code: the 20-byte centre key as 32 base32 characters, in groups of 4.
//
// Every code a person reads or types starts with the product's own name, OCTODE.
// It is a fixed literal, not the centre's name and not part of the key: it comes
// off the front before the groups are decoded, so the same key reads as
// OCTODE-062M-GS2T-… and the older 062M-GS2T-… still opens the same data.
const CODE_PREFIX = 'OCTODE';
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function keyToCode(b64key) {
  const bytes = b64.dec(b64key);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out.match(/.{1,4}/g).join('-');
}

// The code as he reads it out, with the product's name in front.
export function displayCode(b64key) {
  const bare = keyToCode(b64key);
  return bare ? `${CODE_PREFIX}-${bare}` : '';
}

export function codeToKey(code) {
  // The name comes off the front first. It has to: every letter of OCTODE is in
  // the base32 alphabet, so decoding the whole string would fold the brand into
  // the key and open nothing.
  let text = String(code || '').toUpperCase().replace(/\s+/g, '');
  if (text.startsWith(CODE_PREFIX + '-')) text = text.slice(CODE_PREFIX.length + 1);
  else if (text.startsWith(CODE_PREFIX)) text = text.slice(CODE_PREFIX.length).replace(/^-/, '');
  const clean = text.replace(/[^A-Z2-9]/g, '');
  let bits = '';
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length && bytes.length < 20; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  if (bytes.length !== 20) return null;
  return b64.enc(new Uint8Array(bytes));
}

// --- accounts ----------------------------------------------------------

const PBKDF2_ITERATIONS = 120000;

export async function hashPin(pin, saltB64, iterations = PBKDF2_ITERATIONS) {
  const salt = b64.dec(saltB64);
  const base = await crypto.subtle.importKey('raw', textEnc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, 256);
  return b64.enc(bits);
}

// This phone's own id, made once and kept. It rides on every patch so a change
// can be traced to the phone that made it instead of «some other device».
let deviceIdCache = null;
export async function deviceId() {
  if (deviceIdCache) return deviceIdCache;
  try {
    const held = await meta.get('deviceId');
    if (held) {
      deviceIdCache = String(held);
      return deviceIdCache;
    }
  } catch (e) {}
  const made = 'dev-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10));
  try {
    await meta.set('deviceId', made);
  } catch (e) {}
  deviceIdCache = made;
  return made;
}

export async function newPinRecord(pin) {
  const salt = randomB64(16);
  const hash = await hashPin(pin, salt);
  return { pinSalt: salt, pinHash: hash, iterations: PBKDF2_ITERATIONS };
}

// The key a phone presents to the sync server for one account. It is derived
// here, on the phone, from the centre key plus the account id and the PIN; the
// PIN itself never leaves the device and the server only ever stores a hash of
// this value.
export async function deriveAccountKey(centreKeyB64, accountId, pin, keySalt) {
  // A salt of the account's own: the key is then made of the PIN alone, and
  // changing the centre code cannot touch it. Accounts made before this carry
  // no salt and keep the old derivation until they sign in once, so nobody is
  // locked out in the middle of an upgrade.
  if (keySalt) {
    const base2 = await crypto.subtle.importKey('raw', textEnc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    const bits2 = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: b64.dec(keySalt), iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      base2,
      256,
    );
    return [...new Uint8Array(bits2)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const raw = b64.dec(centreKeyB64);
  const salt = new TextEncoder().encode('divebook-account|' + String(accountId));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    base,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// What the server keeps to answer "is this still his PIN?" without ever
// holding the PIN. It is derived from the PIN and the account id alone, so the
// seller's phone can compute the same value from what he types, and the server
// compares two hashes. Nothing here can be turned back into a PIN.
export async function pinVerifier(accountId, pin) {
  const salt = new TextEncoder().encode('divebook-pin|' + String(accountId));
  const base = await crypto.subtle.importKey('raw', textEnc.encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    base,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPin(account, pin) {
  if (!account || !account.pinHash) return false;
  const h = await hashPin(pin, account.pinSalt, account.iterations || PBKDF2_ITERATIONS);
  return timingSafeEqual(h, account.pinHash);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

// --- records -----------------------------------------------------------

// --- deletes are final -------------------------------------------------
//
// A record that was deleted must not come back. The store alone cannot promise
// that: a page that was opened before the delete still holds the old copy in
// memory, and one tap on it would write the whole record back: a hotel, a
// trip, a booking that was cancelled or wiped. So every delete is remembered
// here, on the device, and every write is checked against that list first.
//
// The list is a small map of id -> when it was deleted, kept beside the data
// in IndexedDB. It survives reloads, it is filled from this device's own
// deletes and from deletes that arrive from the server, and it is the reason a
// stale page or a retry cannot resurrect anything.
const TOMBSTONE_KEY = 'tombstones';
const TOMBSTONE_MAX = 4000;
let tombCache = null;

async function tombMap() {
  if (tombCache) return tombCache;
  const v = await meta.get(TOMBSTONE_KEY, {});
  tombCache = v && typeof v === 'object' ? v : {};
  return tombCache;
}

export async function isDeleted(id) {
  const t = await tombMap();
  return !!t[id];
}

async function rememberDeleted(id, at) {
  const t = await tombMap();
  if (!t[id]) t[id] = at || new Date().toISOString();
  const ids = Object.keys(t);
  if (ids.length > TOMBSTONE_MAX) {
    // Oldest go first. A delete only has to outlive the pages that were open
    // around it, and no phone keeps four thousand of those in one day.
    ids.sort((a, b) => String(t[a]).localeCompare(String(t[b])));
    for (const k of ids.slice(0, ids.length - TOMBSTONE_MAX)) delete t[k];
  }
  await meta.set(TOMBSTONE_KEY, t);
}

// Only a person adding the thing again clears the mark: a hotel deleted and
// then typed back in with the same name is a new hotel, not the old one.
export async function forgetDeleted(id) {
  const t = await tombMap();
  if (!t[id]) return false;
  delete t[id];
  await meta.set(TOMBSTONE_KEY, t);
  return true;
}

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now();
}

// A counter that is handed out once, across every tab on this phone. The read
// and the write happen inside one read-write transaction on the meta store, so
// two tabs cannot both read 4 and both write 5 — which is how two tickets made
// in the same second got one serial. Nothing here is a secret: a sequence number
// does not need the record key, so it can live in the clear.
export async function nextSeq(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction('meta', 'readwrite');
    const st = t.objectStore('meta');
    let out = 0;
    const g = st.get(key);
    g.onsuccess = () => {
      const row = g.result;
      out = Math.max(Number(row ? row.v : 0) || 0, 0) + 1;
      st.put({ k: key, v: out });
    };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// Every record back in the queue, for the one case where the phone believes it
// is in sync and the server does not have the rows: a cursor that is ahead of a
// server that was emptied or reset. Nothing is sent here; the next sync pushes
// the queue it finds.
// Everything this phone holds, marked to go up again. Not everything it can
// see: a row another account wrote cannot be overwritten by this one, and
// pushing it is a request that can only lose — which is how one phone filled a
// database with dead rows. `mine` is this account, `all` is for a phone that has
// never synced this centre (everything on it is its own) and for the manager,
// who may overwrite anything.
export async function markAllDirty({ mine = null, all = false } = {}) {
  const rows = await tx('records', 'readonly', (s) => s.getAll());
  let n = 0;
  await tx('records', 'readwrite', (s) => {
    for (const r of rows) {
      const owned = all || !r.ownerId || (mine && String(r.ownerId) === String(mine));
      if (!owned) continue;
      s.put({ ...r, dirty: 1 });
      n += 1;
    }
  });
  return n;
}

// The one place a write can be stopped. The app registers a guard here at
// start-up (the licence gate), and every record written to the phone goes
// through it: a screen added later cannot miss the check the way a button can.
let writeGuard = null;
export function setWriteGuard(fn) {
  writeGuard = typeof fn === 'function' ? fn : null;
}
const mayWrite = (kind, op) => {
  if (!writeGuard) return true;
  try {
    return writeGuard(kind, op) !== false;
  } catch (e) {
    return true;
  }
};

// Rows on this phone that cannot be read, by kind. Read by the screens that say
// so and by the export on the store screen.
export const unreadable = { byKind: new Map(), ids: [], seen: new Set() };
function noteUnreadable(row) {
  const k = String((row && row.kind) || 'record');
  if (row && row.id && unreadable.seen.has(row.id)) return;
  if (row && row.id) unreadable.seen.add(row.id);
  unreadable.byKind.set(k, (unreadable.byKind.get(k) || 0) + 1);
  if (row && row.id && !unreadable.ids.includes(row.id)) unreadable.ids.push(row.id);
}
export function unreadableCount() {
  let n = 0;
  for (const v of unreadable.byKind.values()) n += v;
  return n;
}

export const store = {
  async put(kind, data, id = null, opts = {}) {
    if (!mayWrite(kind, 'put')) return null;
    const key = id || data.id || uuid();
    // The record was deleted. Nothing an open page still holds may put it back;
    // only an explicit re-add (revive) starts it again.
    if (opts.revive) await forgetDeleted(key);
    else if (await isDeleted(key)) return null;
    const enc = await encryptJson(data);
    const row = {
      id: key,
      kind,
      // A rescue copy of a record that already existed is not a new edit: the
      // caller says what time it belongs to, so it can never outrank a change
      // somebody made since. Everything else is stamped now.
      updatedAt: opts.stamp || nowStamp(),
      deleted: 0,
      dirty: 1,
      iv: enc.iv,
      ct: enc.ct,
    };
    await tx('records', 'readwrite', (s) => s.put(row));
    return row.id;
  },

  // Change some fields of a record, not the whole thing. Every screen holds the
  // record it drew; if it wrote that copy back, it would also write back the
  // fields somebody else changed since (a cancellation, a payment, a no-show),
  // and that is how a deleted or cancelled booking came back. So a screen says
  // which fields it touched and the store reads the rest fresh, inside the
  // same transaction.
  // An edit does not travel as the whole record. Two phones editing one ticket
  // used to send two whole copies and the later one took everything, including
  // the field the other person had just changed. What goes up now is the list of
  // fields this person touched, as its own small row: two edits to different
  // fields both survive, and two edits to the same field resolve by the server's
  // order with a line on the ticket instead of a silent loss.
  async patch(kind, id, changes, opts = {}) {
    if (!id) return null;
    if (!mayWrite(kind, 'patch')) return null;
    if (!opts.revive && (await isDeleted(id))) return null;
    const row = await tx('records', 'readonly', (s) => s.get(id));
    // gone, or never here: a late edit cannot bring a record back, and a record
    // this device has never seen is a create, not a patch.
    if (!row || typeof row !== 'object' || row.deleted || !row.id) return null;
    let cur = {};
    try {
      cur = await decryptJson({ iv: row.iv, ct: row.ct });
    } catch (e) {
      cur = {};
    }
    const fields = Object.keys(changes || {});
    if (!fields.length) return id;
    // The server's time, not this phone's: an edit stamped behind the server's
    // clock is refused as older than the row it is changing.
    const at = nowStamp();
    // The fields this edit settles stop being in doubt.
    const conflicts = { ...(cur._conflicts || {}) };
    for (const f of fields) delete conflicts[f];
    const fieldAt = { ...(cur._fieldAt || {}) };
    for (const f of fields) fieldAt[f] = at;
    const enc = await encryptJson({
      ...cur,
      ...changes,
      _editedAt: at,
      _fieldAt: fieldAt,
      _conflicts: Object.keys(conflicts).length ? conflicts : undefined,
    });
    const patchId = 'patch-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + Math.random().toString(36).slice(2));
    // Which phone wrote this. Without it no one can ever say who changed a
    // field: the server keeps no device on a row, so a clash on a ticket can
    // only be reported as «حد تاني». The id is this phone's own, made once and
    // kept; it is not a name and not a person, just enough to answer «منين؟».
    const patchEnc = await encryptJson({ target: id, targetKind: kind, fields: changes, base: row.updatedAt || '', at, dev: await deviceId() });
    await tx('records', 'readwrite', (s) => {
      // The record itself is changed here, and what leaves this phone is the
      // patch row below, not the copy — but only a copy the server already has
      // may be marked sent. A record that has never gone up stays dirty: on a
      // centre the server has not heard of yet, an edit marked the ticket clean
      // and the patch travelled alone, so the ticket itself was never sent and
      // the phone believed it was safe.
      s.put({ ...row, updatedAt: at, dirty: row.dirty ? 1 : 0, iv: enc.iv, ct: enc.ct });
      s.put({ id: patchId, kind: PATCH_KIND, updatedAt: at, deleted: 0, dirty: 1, iv: patchEnc.iv, ct: patchEnc.ct });
    });
    return id;
  },

  // Patches still waiting to go up, newest last: used to keep a field this phone
  // has just changed from being overwritten by a slower phone's edit.
  async pendingPatches() {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const req = t.objectStore('records').index('kind').getAll(PATCH_KIND);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const out = [];
    for (const r of rows) {
      if (!r.dirty) continue;
      try {
        const body = await decryptJson({ iv: r.iv, ct: r.ct });
        out.push({ ...body, _id: r.id });
      } catch (e) {
        /* an unreadable patch is not a reason to stop */
      }
    }
    return out;
  },

  // A field this phone was about to push has been beaten by a later edit from
  // another phone. It is taken out of the patch, so the push cannot put the
  // older value back over the newer one.
  async dropPatchFields(entries) {
    if (!entries || !entries.length) return;
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const st = t.objectStore('records');
      for (const { id, fields } of entries) {
        const g = st.get(id);
        g.onsuccess = () => {
          const row = g.result;
          if (!row || !row.iv) return;
          decryptJson({ iv: row.iv, ct: row.ct })
            .then(async (body) => {
              const keep = { ...(body.fields || {}) };
              for (const f of fields) delete keep[f];
              if (!Object.keys(keep).length) { st.delete(id); return; }
              const enc = await encryptJson({ ...body, fields: keep });
              st.put({ ...row, iv: enc.iv, ct: enc.ct });
            })
            .catch(() => {});
        };
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  // Old patches are dropped once they are up: they have done their work, and a
  // phone that keeps every edit forever grows a second database.
  async dropCleanPatches(olderThanMs = 86400000) {
    const db = await openDb();
    const cut = new Date(Date.now() - olderThanMs).toISOString();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      const req = s.index('kind').getAll(PATCH_KIND);
      req.onsuccess = () => {
        for (const r of req.result) {
          if (!r.dirty && String(r.updatedAt || '') < cut) s.delete(r.id);
        }
      };
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  async get(id) {
    const row = await tx('records', 'readonly', (s) => s.get(id));
    if (!row || row.deleted) return null;
    return { ...(await decryptJson({ iv: row.iv, ct: row.ct })), id: row.id, updatedAt: row.updatedAt };
  },

  async list(kind) {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const idx = t.objectStore('records').index('kind');
      const req = idx.getAll(kind);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const out = [];
    for (const row of rows) {
      if (row.deleted) continue;
      try {
        out.push({ ...(await decryptJson({ iv: row.iv, ct: row.ct })), id: row.id, updatedAt: row.updatedAt });
      } catch (e) {
        // A row this phone holds and cannot read: damaged, or written by a build
        // that died half way. It is not deleted and it is not forgotten — it is
        // counted, so the screens can say how many and the export can still get
        // at them. A ticket that vanishes in silence is the one thing a seller
        // cannot forgive.
        console.warn('record could not be decrypted', row.id, e);
        noteUnreadable(row);
      }
    }
    return out;
  },

  async remove(id) {
    if (!id) return;
    const row0 = await tx('records', 'readonly', (s) => s.get(id));
    if (row0 && !mayWrite(row0.kind, 'remove')) return;
    await rememberDeleted(id);
    const row = await tx('records', 'readonly', (s) => s.get(id));
    if (!row) return;
    await tx('records', 'readwrite', (s) =>
      s.put({ ...row, deleted: 1, dirty: 1, updatedAt: nowStamp(), iv: null, ct: null }),
    );
  },

  async dirty() {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const req = t.objectStore('records').index('dirty').getAll(1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    // A delete travels; a live copy of something deleted does not. If one is
    // still dirty here it is the old version of a deleted record, and pushing
    // it is exactly what brought it back on the server.
    const t = await tombMap();
    return rows.filter((r) => !t[r.id] || r.deleted);
  },

  // Remove a row outright, with no tombstone. Only for the app's own housekeeping
  // (old log lines), never for something a person deleted.
  async drop(ids) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      for (const id of ids || []) s.delete(id);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  // The ids the server holds as deleted, written back onto the rows a restore
  // has just put on this phone. A file is the authority on what a ticket says,
  // but it is not the authority on whether that ticket still exists: a delete
  // made after the file was written leaves no trace in it, and the live row it
  // carries would overwrite the server's tombstone on the next push. Those rows
  // become tombstones here and go up as tombstones, so the delete stays deleted
  // on every phone. Returns how many rows it changed.
  async markDeletedIds(ids) {
    if (!ids || !ids.length) return 0;
    const db = await openDb();
    let n = 0;
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      for (const id of ids) {
        const g = s.get(id);
        g.onsuccess = () => {
          const row = g.result;
          if (!row || row.deleted) return;
          s.put({ ...row, deleted: 1, dirty: 1, updatedAt: nowStamp(), iv: null, ct: null });
          n += 1;
        };
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    for (const id of ids) await rememberDeleted(id);
    return n;
  },

  // A guest boarded, written as its own row so a reception phone can send it.
  // The id carries the time, so every mark is kept and two marks of the same
  // guest order by when they happened instead of one silently replacing the
  // other. The local ticket is updated here as well, so the phone that marked
  // it shows the tick without waiting for a round trip.
  async markBoarded(bookingId, index, on, at, by) {
    if (!bookingId) return null;
    const when = at || nowStamp();
    const id = `boarding:${bookingId}:${index}:${when}`;
    const enc = await encryptJson({ bookingId, index: Number(index) || 0, at: when, by: by || null, on: on !== false });
    await tx('records', 'readwrite', (s) => s.put({ id, kind: 'boarding', updatedAt: when, deleted: 0, dirty: 1, iv: enc.iv, ct: enc.ct }));
    await this.applyBoardingLocal(bookingId, index, on, when);
    return id;
  },

  async applyBoardingLocal(bookingId, index, on, at) {
    const row = await tx('records', 'readonly', (s) => s.get(bookingId));
    if (!row || row.deleted || !row.iv) return;
    let cur = null;
    try {
      cur = await decryptJson({ iv: row.iv, ct: row.ct });
    } catch (e) {
      return;
    }
    const when = at || nowStamp();
    const fieldAt = { ...(cur._fieldAt || {}) };
    if (Number(index) === 0) {
      if (String(fieldAt.boardedAt || '') > when) return;
      fieldAt.boardedAt = when;
      cur = { ...cur, boardedAt: on ? when : null, _fieldAt: fieldAt };
    } else {
      const gs = Array.isArray(cur.guests) ? cur.guests.map((g) => ({ ...g })) : [];
      const i = Number(index) - 1;
      if (gs[i] === undefined) return;
      if (String(gs[i].boardedAtAt || '') > when) return;
      gs[i].boardedAt = on ? when : null;
      gs[i].boardedAtAt = when;
      fieldAt.guests = when;
      cur = { ...cur, guests: gs, _fieldAt: fieldAt };
    }
    const enc2 = await encryptJson(cur);
    await tx('records', 'readwrite', (s) => s.put({ ...row, updatedAt: when, iv: enc2.iv, ct: enc2.ct }));
  },

  // Marks that already arrived and were filed away before the fix above: the
  // server will not send them again, because this phone has already taken that
  // version. They are replayed from the phone's own store, oldest first, so the
  // last mark on a guest is the one the sheet shows — a guest marked aboard and
  // then unmarked ends unmarked.
  async replayStoredBoarding() {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const rq = t.objectStore('records').getAll();
      rq.onsuccess = () => resolve(rq.result || []);
      rq.onerror = () => reject(rq.error);
    });
    const marks = rows.filter((r) => r && r.kind === 'boarding' && !r.deleted && r.iv);
    marks.sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')));
    let n = 0;
    for (const m of marks) {
      let p = null;
      try {
        p = await decryptJson({ iv: m.iv, ct: m.ct });
      } catch (e) {
        continue;
      }
      if (!p || !p.bookingId) continue;
      await this.applyBoardingLocal(p.bookingId, Number(p.index) || 0, p.on !== false, String(p.at || m.updatedAt || ''));
      n += 1;
    }
    return n;
  },

  // Marks made before boarding was its own kind are sitting on phones as patch
  // rows, and a reception phone may not write a patch: the server refuses them
  // and the guest stays ticked on one phone only. They are turned into boarding
  // rows here — the same fact in the shape that can travel — and the patch is
  // dropped, so nobody has to tick a guest twice.
  async convertBoardingPatches() {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const rq = t.objectStore('records').getAll();
      rq.onsuccess = () => resolve(rq.result || []);
      rq.onerror = () => reject(rq.error);
    });
    const patches = rows.filter((r) => r && r.kind === PATCH_KIND && r.dirty && r.iv);
    if (!patches.length) return 0;
    let made = 0;
    for (const pr of patches) {
      let p = null;
      try {
        p = await decryptJson({ iv: pr.iv, ct: pr.ct });
      } catch (e) {
        continue;
      }
      if (!p || !p.target || !p.fields) continue;
      if (p.targetKind && p.targetKind !== 'booking') continue;
      const keys = Object.keys(p.fields);
      if (!keys.length || keys.some((k) => k !== 'boardedAt' && k !== 'guests')) continue;
      const target = rows.find((r) => r && r.id === p.target);
      if (!target || target.deleted) continue;
      const out = [];
      if (keys.includes('boardedAt')) {
        const v = p.fields.boardedAt;
        out.push({ index: 0, on: !!v, at: String(v || p.at || '') });
      }
      if (keys.includes('guests') && Array.isArray(p.fields.guests)) {
        p.fields.guests.forEach((g, i) => {
          if (!g || typeof g !== 'object') return;
          out.push({ index: i + 1, on: !!g.boardedAt, at: String(g.boardedAt || p.at || '') });
        });
      }
      if (!out.length) continue;
      for (const b of out) {
        if (!b.at) continue;
        const enc = await encryptJson({ bookingId: p.target, index: b.index, at: b.at, by: (p.by || null), on: b.on });
        await tx('records', 'readwrite', (s) => s.put({
          id: `boarding:${p.target}:${b.index}:${b.at}`,
          kind: 'boarding',
          updatedAt: b.at,
          deleted: 0,
          dirty: 1,
          iv: enc.iv,
          ct: enc.ct,
        }));
        made += 1;
      }
      await tx('records', 'readwrite', (s) => s.delete(pr.id));
    }
    return made;
  },

  // Shadow copies of rows that lost a fight, left behind by an older worker
  // that wrote one per attempt. Nothing reads them, they hold encrypted copies
  // of real records, and they were never pruned: a phone filled with 2655 of
  // them for 29 real rows. Deleted by kind AND the key prefix, never by the id
  // inside the key, because that id is a real record's.
  async pruneConflictRows() {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readonly');
      const rq = t.objectStore('records').getAll();
      rq.onsuccess = () => resolve(rq.result || []);
      rq.onerror = () => reject(rq.error);
    });
    const doomed = rows.filter((r) => r && r.kind === 'conflict' && String(r.id || '').startsWith('conflict:'));
    if (!doomed.length) return 0;
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const st = t.objectStore('records');
      for (const r of doomed) st.delete(r.id);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    return doomed.length;
  },

  // Write fields onto a record on this phone without queueing a patch: used
  // where the server's own record already carries the fact (a handover the
  // receiver confirmed), so there is nothing to send, only something to catch up
  // with on a phone that threw the receipt away.
  async applyFieldsLocal(id, changes) {
    const row = await tx('records', 'readonly', (s) => s.get(id));
    if (!row || row.deleted || !row.iv) return false;
    let cur = null;
    try {
      cur = await decryptJson({ iv: row.iv, ct: row.ct });
    } catch (e) {
      return false;
    }
    let touched = false;
    const next = { ...cur };
    for (const [f, v] of Object.entries(changes || {})) {
      if (JSON.stringify(next[f] === undefined ? null : next[f]) === JSON.stringify(v === undefined ? null : v)) continue;
      next[f] = v;
      touched = true;
    }
    if (!touched) return false;
    const enc = await encryptJson(next);
    await tx('records', 'readwrite', (s) => s.put({ ...row, iv: enc.iv, ct: enc.ct }));
    return true;
  },

  // Drop rows the server has permanently refused, by id, and only those. The app
  // never deletes work because it could not be sent; this is the one deliberate
  // exception, and the caller passes ids the server itself named.
  async dropRows(ids) {
    const list = (ids || []).map(String).filter(Boolean);
    if (!list.length) return 0;
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      for (const id of list) s.delete(id);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    return list.length;
  },

  async markClean(ids) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      for (const id of ids) {
        const g = s.get(id);
        g.onsuccess = () => {
          const row = g.result;
          if (row) s.put({ ...row, dirty: 0 });
        };
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  // Apply records pulled from the server: last write wins per record, except
  // for a delete, which always wins. A delete is the one thing another phone
  // can be wrong about: a page that was open before it still holds the record
  // and will keep pushing it, so the tombstone has to be re-asserted until the
  // server agrees instead of being overwritten by the old copy.
  // Every field patch this phone holds, sent or not. A restore replaces the data
  // those patches describe, so they go with it.
  // Stamp the rows that came out of a backup, inside the row itself, so the
  // fact travels with the record to every phone that pulls it.
  async markRestored(ids, stamp) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const st = t.objectStore('records');
      for (const id of ids) {
        const g = st.get(id);
        g.onsuccess = () => {
          const row = g.result;
          if (!row || !row.iv) return;
          decryptJson({ iv: row.iv, ct: row.ct })
            .then((body) => {
              const enc = encryptJson({ ...body, _restoredAt: stamp });
              return enc;
            })
            .then((enc) => { st.put({ ...row, iv: enc.iv, ct: enc.ct, dirty: 1 }); })
            .catch(() => {});
        };
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  async clearPatches() {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      const req = s.index('kind').getAll(PATCH_KIND);
      req.onsuccess = () => { for (const r of req.result) s.delete(r.id); };
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
  },

  async applyRemote(rows, ownCentreId = null) {
    const db = await openDb();
    const tom = await tombMap();
    let changed = 0;
    // Every row that arrives is accounted for, one way or the other. A row that
    // is not applied and was not deliberately skipped is a row this phone would
    // otherwise walk past for ever: the sync asks for what is above its cursor,
    // so anything swallowed inside a batch is gone the moment the cursor moves.
    // The count goes back to the caller, which holds the cursor when the books
    // do not balance.
    let received = 0;
    let skipped = 0;
    const deletedNow = [];
    const reassert = [];
    // A field this phone has changed and not yet sent wins over a slower phone's
    // edit of the same field; the phone that loses it shows the line.
    const pending = new Map();
    for (const p of await this.pendingPatches()) {
      if (!p || !p.target) continue;
      const fields = pending.get(p.target) || new Map();
      for (const f of Object.keys(p.fields || {})) fields.set(f, { at: String(p.at || ''), id: p._id });
      pending.set(p.target, fields);
    }
    const beaten = [];
    const patchRows = [];
    await new Promise((resolve, reject) => {
      const t = db.transaction('records', 'readwrite');
      const s = t.objectStore('records');
      for (const r of rows) {
        if (!r || !r.id) continue;
        received++;
        // Two lines of defence, not one: the server already answers only for
        // the centre the caller proved, but a phone that writes whatever comes
        // back has nothing to catch a server that one day answers wrong. A row
        // that names another centre is dropped here, before it reaches the
        // database that holds a guest's passport. Rows with no centre named are
        // taken as this centre's, which is what every server answer has been
        // until now.
        if (r.centre_id && ownCentreId && String(r.centre_id) !== ownCentreId) {
          skipped++;
          continue;
        }
        // A boarding mark travels as its own kind, and it is applied like a
        // patch — not filed away as a record nobody reads. It used to fall
        // through to the plain copy below, so the row arrived on the second
        // phone, sat there with nothing dirty on it, and the sheet still showed
        // an empty box: the mark had landed but was never put on the ticket.
        if (r.kind === PATCH_KIND || r.kind === 'boarding') {
          patchRows.push(r);
          skipped++;
          continue;
        }
        if (!r.deleted && tom[r.id]) {
          // The old copy of something deleted, arriving live.
          reassert.push(r.id);
          skipped++;
          continue;
        }
        if (r.deleted) deletedNow.push(r.id);
        const g = s.get(r.id);
        g.onsuccess = () => {
          const local = g.result;
          // Which copy is newer is the server's call, not this phone's: every row
          // here came back above the last version this phone saw, in the server's
          // own order. Comparing the two phones' clocks instead is what split two
          // devices for good: a phone running two hours behind could never win the
          // comparison, so its edit stayed dirty, the other phone's copy arrived
          // with a later clock and took the row every time, and the two never
          // agreed on what the ticket said.
          // So an edit this phone has not pushed yet keeps its place — it goes up
          // with the next push and takes the server's next version — and anything
          // already pushed takes the server's copy.
          if (!r.deleted && local && local.dirty) {
            skipped++;
            return;
          }
          s.put({ id: r.id, kind: r.kind, updatedAt: r.updatedAt, deleted: r.deleted ? 1 : 0, dirty: 0, ownerId: r.ownerId || null, iv: r.iv, ct: r.ct });
          changed++;
        };
      }
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
    });
    // Each patch is applied field by field onto the copy this phone holds. Two
    // people editing two fields of one ticket both keep their work; two people
    // editing the same field end with the server's later patch, and the phone
    // that lost it says so on the ticket instead of quietly dropping it.
    for (const pr of patchRows) {
      let p = null;
      try {
        p = await decryptJson({ iv: pr.iv, ct: pr.ct });
      } catch (e) {
        continue;
      }
      if (!p) continue;
      // A boarding mark travels as its own kind, because a reception phone may
      // write that and may not write a patch — a patch is a whole field and the
      // server cannot tell a tick on the manifest from a change to the money.
      // It is applied here by the same rules a patch is, so the later mark wins
      // and the phone that lost it says so.
      if (pr.kind === 'boarding') {
        if (!p.bookingId) continue;
        p.target = p.bookingId;
        p.fields = {};
      } else if (!p.target || !p.fields) continue;
      const row = await tx('records', 'readonly', (s) => s.get(p.target));
      if (!row || row.deleted || !row.iv) continue;
      let cur = null;
      try {
        cur = await decryptJson({ iv: row.iv, ct: row.ct });
      } catch (e) {
        continue;
      }
      // A row that came back from a backup is the file's state as of the
      // restore. A patch written before that moment describes data that was
      // replaced, and applying it would walk the ticket backwards — the value
      // would disagree with the history printed under it. Anything newer is a
      // real edit and still lands.
      const restoredAt = String((cur && cur._restoredAt) || '');
      if (restoredAt && String(p.at || '') < restoredAt) continue;
      if (pr.kind === 'boarding') {
        const gs = Array.isArray(cur && cur.guests) ? cur.guests.map((g) => ({ ...g })) : [];
        if (Number(p.index) === 0) p.fields = { boardedAt: p.on ? p.at : null };
        else if (gs[Number(p.index) - 1] !== undefined) {
          gs[Number(p.index) - 1].boardedAt = p.on ? p.at : null;
          p.fields = { guests: gs };
        } else continue;
      }
      const held = pending.get(p.target) || new Map();
      const conflicts = { ...(cur._conflicts || {}) };
      const next = { ...cur };
      let touched = false;
      let flagged = false;
      for (const [f, v] of Object.entries(p.fields)) {
        // A receipt is not an edit. The seller writes `handover` when he hands
        // the money over; the accountant writes the same field when he confirms
        // he took it. The second one is always based on a copy older than the
        // request it answers, so the ordering rules below treated it as a losing
        // edit and threw it away: the seller's phone kept a pending handover for
        // ever and refused his next one. A handover written by anyone who is not
        // a seller is a receipt, and it lands.
        const receipt = f === 'handover' && v && typeof v === 'object' && v.byRole && String(v.byRole) !== 'seller';
        if (receipt) {
          // A receipt answers one request, not the field for ever: it lands only
          // when the request on this ticket is the one it answers, which is the
          // request that was there before it. A seller who hands over batch B
          // after the accountant confirmed batch A must not have B settled by
          // A's receipt.
          const here = next[f];
          const reqAt = here && here.at ? String(here.at) : '';
          const recAt = String(v.at || '');
          const alreadyReceipt = here && here.byRole && String(here.byRole) !== 'seller';
          const answers = alreadyReceipt ? recAt >= String(here.at || '') : !!reqAt && recAt > reqAt;
          if (answers) {
            const sameR = JSON.stringify(here === undefined ? null : here) === JSON.stringify(v);
            if (!sameR) {
              next[f] = v;
              touched = true;
            }
          }
          continue;
        }
        const mine = held.get(f);
        if (mine) {
          // The rule, written down: the later edit wins, whichever phone made
          // it. So a field this phone has not sent yet only stands if it was
          // written after the one arriving. If the arriving edit is the later
          // one, it is applied here and taken out of our unsent patch, so our
          // push cannot put the older value back on top of it.
          if (String(p.at || '') >= String(mine.at || '')) {
            beaten.push({ id: mine.id, fields: [f] });
            conflicts[f] = p.at || new Date().toISOString();
            flagged = true;
          } else {
            conflicts[f] = mine.at || new Date().toISOString();
            flagged = true;
            continue;
          }
        }
        const same = JSON.stringify(next[f] === undefined ? null : next[f]) === JSON.stringify(v === undefined ? null : v);
        if (same) continue;
        // The rule, in one line: the later edit wins, whichever phone made it.
        // A patch written before this phone's own last write of the same field
        // does not land, even when our write has already gone up and is no
        // longer waiting — otherwise an edit made offline an hour ago would beat
        // one made a minute ago just because it reached the server later.
        const mineAt = String((cur._fieldAt || {})[f] || '');
        if (mineAt && String(p.at || '') < mineAt) {
          conflicts[f] = p.at || new Date().toISOString();
          flagged = true;
          continue;
        }
        // Was THIS FIELD changed here after the patch's base? Then two people
        // touched the same field and this arrival is the winner, and the person
        // who lost it is told. A record that was edited in another field is not
        // a clash, and saying it was is how a line like this gets ignored.
        const touchedHere = mineAt > String(p.base || '');
        if (p.base && touchedHere) {
          conflicts[f] = p.at || new Date().toISOString();
          flagged = true;
        }
        next[f] = v;
        touched = true;
      }
      if (!touched && !flagged) continue;
      if (flagged) next._conflicts = conflicts;
      const enc = await encryptJson(next);
      await tx('records', 'readwrite', (s) => s.put({ ...row, updatedAt: nowStamp(), dirty: 0, iv: enc.iv, ct: enc.ct }));
      changed++;
    }
    // Fields our own unsent patch lost to a later edit are taken out of it, so
    // the push cannot walk the value back.
    if (beaten.length) await this.dropPatchFields(beaten).catch(() => {});
    for (const id of deletedNow) await rememberDeleted(id);
    // Put the delete back on the server: the next push carries it again.
    for (const id of reassert) {
      await rememberDeleted(id);
      await tx('records', 'readwrite', (s) => {
        const g = s.get(id);
        g.onsuccess = () => {
          const row = g.result;
          s.put({ id, kind: (row && row.kind) || 'record', updatedAt: nowStamp(), deleted: 1, dirty: 1, iv: null, ct: null });
        };
      });
    }
    return { changed, received, skipped };
  },
};

export const local = {
  async put(id, data) {
    await tx('local', 'readwrite', (s) => s.put({ id, data }));
  },
  async get(id) {
    const row = await tx('local', 'readonly', (s) => s.get(id));
    return row ? row.data : null;
  },
  async remove(id) {
    await tx('local', 'readwrite', (s) => s.delete(id));
  },
  async clear() {
    await tx('local', 'readwrite', (s) => s.clear());
  },
};

// --- more than one centre on one phone ---------------------------------
//
// The centre key is the centre: every row is encrypted with it and the sync id
// is derived from it. A second centre's rows are therefore unreadable until its
// own key is back in place, and two centres cannot share one set of rows — a
// phone that switched keys without this kept the old rows as undecryptable
// garbage and lost the old centre's key with them.
//
// So a switch is an archive and a restore: the centre that leaves the screen is
// written down whole, under the id of its own key, and the centre that arrives
// is put back from its copy. Nothing is deleted, and switching back brings the
// first centre's rows back exactly as they were.
export async function snapshotRecords() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction('records', 'readonly');
    const req = t.objectStore('records').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function clearRecords() {
  await tx('records', 'readwrite', (s) => s.clear());
}

export async function putRecords(rows) {
  if (!rows || !rows.length) return 0;
  await tx('records', 'readwrite', (s) => {
    for (const r of rows) if (r && r.id) s.put(r);
  });
  return rows.length;
}

// A restore puts a record back, and the tombstone of its deletion must go with
// it: a row that came back from a file was being dropped again on the next pull
// because this phone still remembered deleting it. The file is the authority.
export async function forgetDeletedMany(ids) {
  if (!ids || !ids.length) return 0;
  const t = await tombMap();
  let n = 0;
  for (const id of ids) {
    if (t[id]) {
      delete t[id];
      n++;
    }
  }
  if (n) await meta.set(TOMBSTONE_KEY, t);
  return n;
}

export const centreArchive = {
  async save(hash, payload) {
    if (!hash) return;
    await local.put('centre:' + hash, payload);
  },
  async load(hash) {
    if (!hash) return null;
    return local.get('centre:' + hash);
  },
  async drop(hash) {
    if (!hash) return;
    await local.remove('centre:' + hash);
  },
};

export async function requestPersistent() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch (e) {
    /* ignore */
  }
  return false;
}

export async function storageEstimate() {
  try {
    return await navigator.storage.estimate();
  } catch (e) {
    return null;
  }
}
