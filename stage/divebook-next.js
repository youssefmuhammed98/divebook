var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
// divebook.js
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
var __defProp22 = Object.defineProperty;
var __name22 = /* @__PURE__ */ __name2((target, value) => __defProp22(target, "name", { value, configurable: true }), "__name");
var CONFIG_KINDS = ["list", "trip", "centre"];
var LICENCE_UPSTREAM = "https://divebook-licence.youssef-muhammed.workers.dev";
var LICENCE_PATHS = ["/v1/licence", "/v1/centre", "/v1/invite", "/v1/health", "/v1/admin"];
async function licenceProxy(request) {
  const u = new URL(request.url);
  const init = { method: request.method, headers: request.headers };
  if (request.method !== "GET" && request.method !== "HEAD")
    init.body = request.body;
  const res = await fetch(LICENCE_UPSTREAM + u.pathname + u.search, init);
  const out = new Response(res.body, { status: res.status, headers: res.headers });
  out.headers.set("access-control-allow-origin", "*");
  return out;
}
__name(licenceProxy, "licenceProxy");
var cloudflare_worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS")
      return cors(new Response(null, { status: 204 }));
    if (url.pathname === "/health")
      return cors(new Response("ok"));
    if (LICENCE_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(p + "/")))
      return await licenceProxy(request);
    try {
      if (url.pathname === "/v1/accounts" && request.method === "POST")
        return await accountsRoute(request, env);
      if (url.pathname === "/v1/join" && request.method === "POST")
        return await joinRoute(request, env);
      if (url.pathname === "/v1/sync" && request.method === "POST")
        return await syncRoute(request, env);
      if (url.pathname === "/v1/serial" && request.method === "POST")
        return await serialRoute(request, env);
      if (url.pathname === "/v1/mail" && request.method === "POST")
        return await mailRoute(request, env);
      if (url.pathname === "/v1/guest-ticket" && request.method === "POST")
        return await guestTicketRoute(request, env);
      if (url.pathname === "/v1/pin-check" && request.method === "POST")
        return await pinCheckRoute(request, env);
      if (url.pathname === "/v1/lookup" && request.method === "POST")
        return await lookupRoute(request, env);
      if (url.pathname === "/v1/adopt" && request.method === "POST")
        return await adoptRoute(request, env);
      if (url.pathname === "/v1/rotate" && request.method === "POST")
        return await rotateRoute(request, env);
      if (url.pathname === "/v1/rotate-check" && request.method === "POST")
        return await rotateCheckRoute(request, env);
      if (url.pathname === "/v1/brevo-hook" && request.method === "POST")
        return await brevoHookRoute(request, env);
      if (url.pathname === "/v1/rating" && request.method === "POST")
        return await ratingPostRoute(request, env);
      if (url.pathname === "/v1/unseal" && request.method === "POST")
        return await unsealRoute(request, env);
      if (url.pathname === "/v1/centre-alive" && request.method === "POST")
        return await centreAliveRoute(request, env);
      if (url.pathname === "/v1/centre-auth" && request.method === "POST")
        return await centreAuthRoute(request, env);
      if (url.pathname === "/v1/ratings" && request.method === "POST")
        return await ratingsListRoute(request, env);
      if (url.pathname.startsWith("/t/") && request.method === "GET")
        return await guestPageRoute(request, env);
      return expiredGuestPage();
    } catch (e) {
      console.error("worker error", e && e.stack || e);
      return cors(new Response(JSON.stringify({ error: "server error" }), { status: 500, headers: { "content-type": "application/json" } }));
    }
  }
};
async function joinRoute(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const codeCentre = body.centre;
  if (!isHex64(codeCentre))
    return cors(new Response("unauthorized", { status: 401 }));
  // The code a phone holds may be a newer code for an older centre: the alias
  // table says which centre it opens, and everything below works on that id.
  const centre = await aliasToCentre(env, codeCentre);
  const auth = body.auth;
  if (!isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const authHash = await sha256Hex(auth);
  const tkey = "join:" + centre;
  const held = await throttleHeld(env, tkey);
  if (held)
    return tooManyTries(held);
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  if (row.auth_hash !== authHash) {
    await throttleFail(env, tkey);
    return cors(new Response("unauthorized", { status: 401 }));
  }
  await throttleClear(env, tkey);
  const { results } = await env.DB.prepare(
    "SELECT id, name, role, active, key_salt FROM accounts WHERE centre_id = ? ORDER BY created_at"
  ).bind(centre).all();
  const list = (results || []).map((a) => ({ id: a.id, name: a.name, role: a.role, active: a.active !== 0, keySalt: a.key_salt || "" }));
  // A centre with no accounts yet has nothing to list, and the app reads that as
  // "not provisioned": it asks the licence next and, when the licence is active,
  // carries the phone into setup to make the first manager. Answering 200 with an
  // empty list sent that phone down the «no manager» path instead, so a centre
  // the owner created in his panel could never get its first manager from a phone.
  if (!list.length)
    return cors(new Response(JSON.stringify({ error: "no_accounts_yet" }), { status: 404, headers: { "content-type": "application/json" } }));
  const centreRec = await env.DB.prepare(
    "SELECT updated_at FROM records WHERE centre_id = ? AND kind = 'centre' ORDER BY updated_at DESC LIMIT 1"
  ).bind(centre).first().catch(() => null);
  const centreRecord = centreRec ? { has: true, updatedAt: String(centreRec.updated_at || '') } : { has: false, updatedAt: '' };
  // The sealed records key travels with the staff list: a phone at the front
  // door has only the code, and the package is sealed with a key derived from
  // exactly that code, so it can open it and nothing else can.
  const seal = await env.DB.prepare("SELECT dek_wrapped, dek_version FROM centres WHERE id = ?").bind(centre).first().catch(() => null);
  const dekWrapped = (seal && seal.dek_wrapped) || null;
  return cors(json({ accounts: list, centreRecord, centreId: centre, dekWrapped, dekVersion: Number((seal && seal.dek_version) || 0) }));
}
__name(joinRoute, "joinRoute");
__name2(joinRoute, "joinRoute");
__name22(joinRoute, "joinRoute");
var schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady)
    return;
  try {
    await env.DB.prepare("ALTER TABLE records ADD COLUMN server_at TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE records ADD COLUMN device TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS sweeps (at TEXT NOT NULL, centre TEXT NOT NULL, reason TEXT NOT NULL, accounts INTEGER NOT NULL DEFAULT 0, records INTEGER NOT NULL DEFAULT 0)").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS centre_serial (centre_id TEXT NOT NULL, day TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (centre_id, day))"
    ).run();
  } catch (e) {
  }
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS auth_throttle (key TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_at TEXT)"
    ).run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_once (key TEXT PRIMARY KEY, at TEXT NOT NULL)").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE accounts ADD COLUMN pinv TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_log (message_id TEXT PRIMARY KEY, centre TEXT NOT NULL, at TEXT NOT NULL)").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_events (centre TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, message_id TEXT)").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS licence_gate (centre TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT '', paid_until TEXT NOT NULL DEFAULT '', checked_at TEXT NOT NULL DEFAULT '')").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE centres ADD COLUMN dek_wrapped TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE centres ADD COLUMN dek_version INTEGER NOT NULL DEFAULT 0").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE centres ADD COLUMN adopted_at TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE centres ADD COLUMN rotated_at TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("ALTER TABLE accounts ADD COLUMN key_salt TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS centre_codes (code_id TEXT PRIMARY KEY, centre_id TEXT NOT NULL, auth_hash TEXT NOT NULL, wrapped_dek TEXT, dek_version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, retired_at TEXT)"
    ).run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS centre_codes_centre ON centre_codes (centre_id)").run();
  } catch (e) {
  }
  schemaReady = true;
}
__name(ensureSchema, "ensureSchema");
__name2(ensureSchema, "ensureSchema");
__name22(ensureSchema, "ensureSchema");

// --- one centre, one identity -------------------------------------------
//
// The centre code used to be the centre's identity: its id on this server, the
// key its records were encrypted with, and the seed of every account's key.
// Changing the code therefore changed the centre, and the data stayed behind
// under the old id. A centre now has an identity of its own (centres.id) and
// every code is only an alias pointing at it; the records key travels inside a
// small package sealed with the code, and a rotation re-seals that package
// instead of re-deriving it. Everything here is additive: a centre that has
// never been adopted behaves exactly as it did before.
async function aliasToCentre(env, centre) {
  if (!isHex64(centre)) return centre;
  try {
    const row = await env.DB.prepare("SELECT centre_id FROM centre_codes WHERE code_id = ?").bind(centre).first();
    if (row && row.centre_id) return String(row.centre_id);
  } catch (e) {
  }
  return centre;
}
// What a phone may ask with nothing but the code it was given. The answer holds
// no secret the code does not already open: the package is sealed with a key
// derived from that same code, and the id is what the code hashes to today.
async function lookupRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const code = typeof body.code === "string" ? body.code.toLowerCase() : "";
  if (!isHex64(code))
    return cors(new Response("unauthorized", { status: 401 }));
  const alias = await env.DB.prepare("SELECT centre_id, wrapped_dek, dek_version, retired_at FROM centre_codes WHERE code_id = ?").bind(code).first().catch(() => null);
  const centreId = alias && alias.centre_id ? String(alias.centre_id) : code;
  const row = await env.DB.prepare("SELECT id, dek_wrapped, dek_version, adopted_at, rotated_at FROM centres WHERE id = ?").bind(centreId).first().catch(() => null);
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 404, headers: { "content-type": "application/json" } }));
  const wrapped = (alias && alias.wrapped_dek) || row.dek_wrapped || null;
  const version = Number((alias && alias.dek_version) || row.dek_version || 0);
  return cors(json({
    centreId,
    adopted: !!wrapped,
    dekWrapped: wrapped,
    dekVersion: version,
    // A code that was replaced answers with where it points and the fact that it
    // is retired, so a phone holding the old one can say so instead of showing
    // an empty centre.
    retired: !!(alias && alias.retired_at),
  }));
}
// A centre born before any of this has no package yet. The first phone to open
// it seals one: the key it is already using for the records, sealed with the
// code. Nothing is re-encrypted, nothing moves, and a phone that never adopts
// goes on working exactly as before.
async function adoptRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = typeof body.centre === "string" ? body.centre.toLowerCase() : "";
  const auth = body.auth;
  const wrapped = typeof body.dekWrapped === "string" ? body.dekWrapped.slice(0, 8192) : "";
  if (!isHex64(centre) || !isHex64(auth) || !wrapped)
    return cors(new Response("bad request", { status: 400 }));
  const centreId = await aliasToCentre(env, centre);
  const row = await env.DB.prepare("SELECT id, auth_hash, dek_wrapped, dek_version FROM centres WHERE id = ?").bind(centreId).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  const authHash = await sha256Hex(auth);
  if (row.auth_hash !== authHash)
    return cors(new Response("unauthorized", { status: 401 }));
  // Already sealed: answer with what is stored and change nothing. A phone that
  // adopted once and then lost its copy must never be able to overwrite the
  // package that opens the centre's records.
  if (row.dek_wrapped)
    return cors(json({ ok: true, adopted: false, dekWrapped: row.dek_wrapped, dekVersion: Number(row.dek_version || 0) }));
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.prepare("UPDATE centres SET dek_wrapped = ?, dek_version = 1, adopted_at = ? WHERE id = ? AND (dek_wrapped IS NULL OR dek_wrapped = '')").bind(wrapped, now, centreId).run();
  await env.DB.prepare(
    "INSERT INTO centre_codes (code_id, centre_id, auth_hash, wrapped_dek, dek_version, created_at) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT (code_id) DO UPDATE SET wrapped_dek = COALESCE(centre_codes.wrapped_dek, excluded.wrapped_dek)"
  ).bind(centre, centreId, authHash, wrapped, now).run();
  const after = await env.DB.prepare("SELECT dek_wrapped, dek_version FROM centres WHERE id = ?").bind(centreId).first();
  return cors(json({ ok: true, adopted: true, dekWrapped: after && after.dek_wrapped, dekVersion: Number((after && after.dek_version) || 1) }));
}
// The one operation that must never orphan a centre's data. It is refused while
// any active account has no PIN fingerprint, because after a rotation the PIN is
// the only thing that can put a phone's key back; it is authenticated by the
// manager's own session, and it re-seals the same records key under the new code
// so that no row has to move.
// The centre code as bytes, the way the app reads it: OCTODE- off the front,
// base32 in, twenty bytes out.
function codeToRawKey(code) {
  const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let text = String(code || "").toUpperCase().replace(/\s+/g, "");
  if (text.startsWith("OCTODE-")) text = text.slice(7);
  else if (text.startsWith("OCTODE")) text = text.slice(6).replace(/^-/, "");
  const clean = text.replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length && bytes.length < 20; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  if (bytes.length !== 20) return null;
  return new Uint8Array(bytes);
}
function b64e(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
function b64d(text) {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}
async function hkdfBits(rawBytes, info) {
  const base = await crypto.subtle.importKey("raw", rawBytes, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("divebook-v1"), info: new TextEncoder().encode(info) },
    base,
    256,
  );
  return new Uint8Array(bits);
}
async function kekOf(rawBytes) {
  const bits = await hkdfBits(rawBytes, "divebook-dek");
  return crypto.subtle.importKey("raw", bits, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
// Open the centre's sealed key with the old code and close it again with the
// new one. The key itself never changes, which is why no stored row has to move.
async function resealUnderNewCode(env, centreId, oldCode, newCode) {
  const row = await env.DB.prepare("SELECT dek_wrapped FROM centres WHERE id = ?").bind(centreId).first();
  if (!row || !row.dek_wrapped)
    return { error: "centre_not_sealed", status: 409 };
  const oldRaw = codeToRawKey(oldCode);
  const newRaw = codeToRawKey(newCode);
  if (!oldRaw || !newRaw)
    return { error: "bad_code", status: 400 };
  try {
    const parts = String(row.dek_wrapped).split(".");
    if (parts.length !== 2) return { error: "bad_package", status: 409 };
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(parts[0]) }, await kekOf(oldRaw), b64d(parts[1]));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await kekOf(newRaw), plain);
    return { wrapped: b64e(iv) + "." + b64e(ct) };
  } catch (e) {
    // The old code does not open the package: either it is not the code the
    // centre was sealed with, or the package is damaged. Either way nothing is
    // written and the centre keeps working exactly as it was.
    return { error: "old_code_does_not_open_the_centre", status: 409 };
  }
}
// What the panel asks before it offers a new code: is this centre sealed, and
// does every account carry the PIN fingerprint that a rotation depends on?
async function rotateCheckRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body) return cors(new Response("bad json", { status: 400 }));
  const centre = typeof body.centre === "string" ? body.centre.toLowerCase() : "";
  if (!isHex64(centre)) return cors(new Response("unauthorized", { status: 401 }));
  const centreId = await aliasToCentre(env, centre);
  const row = await env.DB.prepare("SELECT id, dek_wrapped, dek_version, adopted_at FROM centres WHERE id = ?").bind(centreId).first().catch(() => null);
  if (!row) return cors(json({ centre: centreId, exists: false, safe: false, why: "centre_not_provisioned" }));
  const { results: nopins } = await env.DB.prepare("SELECT id, name, role FROM accounts WHERE centre_id = ? AND active != 0 AND (pinv IS NULL OR pinv = '')").bind(centreId).all();
  const { results: all } = await env.DB.prepare("SELECT count(*) AS n FROM accounts WHERE centre_id = ?").bind(centreId).all();
  const missing = (nopins || []).map((a) => ({ id: a.id, name: a.name, role: a.role }));
  const sealed = !!row.dek_wrapped;
  return cors(json({
    centre: centreId,
    exists: true,
    sealed,
    dekVersion: Number(row.dek_version || 0),
    accounts: Number((all && all[0] && all[0].n) || 0),
    accountsWithoutPin: missing,
    safe: sealed && missing.length === 0,
  }));
}
async function rotateRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const oldCentre = typeof body.centre === "string" ? body.centre.toLowerCase() : "";
  const newCentre = typeof body.newCentre === "string" ? body.newCentre.toLowerCase() : "";
  const oldAuth = body.auth;
  const newAuth = body.newAuth;
  let wrapped = typeof body.dekWrapped === "string" ? body.dekWrapped.slice(0, 8192) : "";
  // The owner's own panel holds both codes and no manager session, so it may
  // hand over the two codes instead of a sealed package. The re-seal happens
  // here, in one place, with the same derivation the app uses: the old code
  // opens the package, the new code closes it again around the same key.
  const ownerKey = String(env.LICENCE_LOOKUP_KEY || "");
  const ownerCall = !!ownerKey && (request.headers.get("x-owner-key") || "") === ownerKey;
  const oldCodeRaw = typeof body.oldCode === "string" ? body.oldCode : "";
  const newCodeRaw = typeof body.newCode === "string" ? body.newCode : "";
  if (!wrapped && ownerCall && oldCodeRaw && newCodeRaw) {
    const sealed = await resealUnderNewCode(env, oldCentre, oldCodeRaw, newCodeRaw);
    if (sealed.error)
      return cors(json({ error: sealed.error }), sealed.status || 400);
    wrapped = sealed.wrapped;
  }
  if (!isHex64(oldCentre) || !isHex64(newCentre) || !isHex64(oldAuth) || !isHex64(newAuth) || !wrapped)
    return cors(new Response("bad request", { status: 400 }));
  if (oldCentre === newCentre)
    return cors(new Response("the new code must be a different code", { status: 400 }));
  const centreId = await aliasToCentre(env, oldCentre);
  const row = await env.DB.prepare("SELECT id, auth_hash, dek_version FROM centres WHERE id = ?").bind(centreId).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  if (row.auth_hash !== await sha256Hex(oldAuth))
    return cors(new Response("unauthorized", { status: 401 }));
  if (!ownerCall) {
    const who = await identify(env, centreId, body);
    if (who.error)
      return authError(who);
    if (who.role !== "manager")
      return cors(new Response("forbidden", { status: 403 }));
  }
  // Nobody may be left holding a key the server cannot check. A rotation with an
  // account that has no PIN fingerprint on the server is exactly how a whole
  // staff was locked out, so it stops here and names them.
  const { results: nopins } = await env.DB.prepare("SELECT id, name, role FROM accounts WHERE centre_id = ? AND active != 0 AND (pinv IS NULL OR pinv = '')").bind(centreId).all();
  if (nopins && nopins.length) {
    return cors(json({
      error: "accounts_without_pin",
      accounts: nopins.map((a) => ({ id: a.id, name: a.name, role: a.role })),
    }), 409);
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const version = Number(row.dek_version || 0) + 1;
  const newHash = await sha256Hex(newAuth);
  await env.DB.batch([
    env.DB.prepare("UPDATE centres SET auth_hash = ?, dek_wrapped = ?, dek_version = ?, rotated_at = ? WHERE id = ?").bind(newHash, wrapped, version, now, centreId),
    env.DB.prepare(
      "INSERT INTO centre_codes (code_id, centre_id, auth_hash, wrapped_dek, dek_version, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (code_id) DO UPDATE SET centre_id = excluded.centre_id, auth_hash = excluded.auth_hash, wrapped_dek = excluded.wrapped_dek, dek_version = excluded.dek_version, retired_at = NULL"
    ).bind(newCentre, centreId, newHash, wrapped, version, now),
    // A code that is retired stops answering with the package as well as with
    // the credential: the key belongs to the centre that is still open, and a
    // retired code has no business handing it out.
    env.DB.prepare("UPDATE centre_codes SET retired_at = ?, wrapped_dek = NULL WHERE centre_id = ? AND code_id != ? AND retired_at IS NULL").bind(now, centreId, newCentre),
    // A key that was made out of the old code dies with the old code. Every
    // account whose key still comes from a code is left with no key at all and
    // gets a new one the next time its owner types the PIN, which the server can
    // check because the fingerprint is there (a rotation is refused otherwise).
    // An account whose key is already made of its PIN and a salt is untouched.
    env.DB.prepare("UPDATE accounts SET verifier = '' WHERE centre_id = ? AND (key_salt IS NULL OR key_salt = '')").bind(centreId),
  ]);
  return cors(json({ ok: true, centreId, dekVersion: version }));
}
var GATE_CACHE_MINUTES = 0;
var GATE_STOP_DAYS = 20;
async function licenceGate(env, centre, device) {
  try {
    const cached = await env.DB.prepare("SELECT state, paid_until, checked_at FROM licence_gate WHERE centre = ?").bind(centre).first();
    if (cached && cached.checked_at && Date.now() - Date.parse(cached.checked_at) < GATE_CACHE_MINUTES * 60 * 1e3) {
      return gateVerdict(cached.state, cached.paid_until);
    }
    const base = String(env.LICENCE_URL || LICENCE_UPSTREAM || "");
    const key = String(env.LICENCE_LOOKUP_KEY || "");
    if (!base || !key)
      return null;
    let state = "";
    let paidUntil = "";
    try {
      const dev = device ? "&device=" + encodeURIComponent(String(device).slice(0, 64)) : "";
      const target = "https://licence.internal/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre + dev;
      const res = env.LICENCE ? await env.LICENCE.fetch(target) : await fetch(base.replace(/\/$/, "") + "/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre + dev);
      if (res.ok) {
        const row = await res.json();
        state = row && row.deleted ? "deleted" : String(row && row.state || "");
        paidUntil = String(row && row.paidUntil || "");
        if (row && row.device === "limit")
          return { stop: true, why: "device limit" };
        if (row && row.device === "blocked")
          return { stop: true, why: "device blocked" };
      } else if (res.status === 404) {
        state = "no licence";
        paidUntil = "";
      } else {
        await env.DB.prepare("INSERT INTO licence_gate (centre, state, paid_until, checked_at) VALUES (?, ?, '', ?) ON CONFLICT(centre) DO UPDATE SET state=excluded.state, checked_at=excluded.checked_at").bind(centre, "http:" + res.status, (/* @__PURE__ */ new Date()).toISOString()).run().catch(() => null);
        return null;
      }
    } catch (e) {
      return null;
    }
    await env.DB.prepare("INSERT INTO licence_gate (centre, state, paid_until, checked_at) VALUES (?, ?, ?, ?) ON CONFLICT(centre) DO UPDATE SET state=excluded.state, paid_until=excluded.paid_until, checked_at=excluded.checked_at").bind(centre, state, paidUntil, (/* @__PURE__ */ new Date()).toISOString()).run().catch(() => null);
    return gateVerdict(state, paidUntil);
  } catch (e) {
    return null;
  }
}
__name(licenceGate, "licenceGate");
__name2(licenceGate, "licenceGate");
const GATE_OPEN_KINDS = ["account", "payment", "handover", "log", "centre"];
function gateVerdict(state, paidUntil) {
  if (String(state) === "no licence")
    return { stop: true, why: "no licence" };
  if (String(state) === "deleted")
    return { stop: true, why: "deleted" };
  if (String(state) === "suspended")
    return { stop: true, why: "suspended" };
  const paid = Date.parse(String(paidUntil || ""));
  if (Number.isFinite(paid) && Date.now() > paid + GATE_STOP_DAYS * 24 * 60 * 60 * 1e3)
    return { stop: true, why: "expired" };
  return { stop: false };
}
__name(gateVerdict, "gateVerdict");
__name2(gateVerdict, "gateVerdict");
async function licenceRefusal(env, centre, device) {
  const gate = await licenceGate(env, centre, device);
  if (gate && gate.stop) {
    if (gate.why === "no licence")
      return cors(new Response(JSON.stringify({ error: "licence_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
    if (gate.why === "device blocked")
      return cors(new Response(JSON.stringify({ error: "device_blocked", why: "removed by the owner" }), { status: 403, headers: { "content-type": "application/json" } }));
    return cors(new Response(JSON.stringify({ error: "licence stopped", why: gate.why }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  return null;
}
__name(licenceRefusal, "licenceRefusal");
__name2(licenceRefusal, "licenceRefusal");
async function syncRouteInner(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { since, sinceSeq, changes } = body;
  const licenceCentre = body.centre;
  const sinceId = typeof body.sinceId === "string" && body.sinceId ? body.sinceId : null;
  if (!isHex64(licenceCentre))
    return cors(new Response("unauthorized", { status: 401 }));
  const centre = await aliasToCentre(env, licenceCentre);
  if (changes != null && !Array.isArray(changes))
    return cors(new Response("changes must be an array", { status: 400 }));
  if (since != null && typeof since !== "string")
    return cors(new Response("since must be a string", { status: 400 }));
  if (sinceSeq != null && (typeof sinceSeq !== "number" || !Number.isFinite(sinceSeq) || sinceSeq < 0))
    return cors(new Response("sinceSeq must be a number", { status: 400 }));
  const who = await identify(env, centre, body);
  if (who.error)
    return authError(who);
  let gateStopped = false;
  let gateWhy = null;
  if (Array.isArray(changes) && changes.length) {
    const gate = await licenceGate(env, licenceCentre, body.dev || body.device);
    if (gate && gate.stop) {
      gateStopped = true;
      gateWhy = gate.why || "suspended";
      await pruneEmptyCentre(env, centre);
    }
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const writes = [];
  const refusedIds = /* @__PURE__ */ new Set();
  const skipped = [];
  let lost = [];
  for (const c of changes || []) {
    if (!c || typeof c.id !== "string")
      continue;
    // A row with no updatedAt used to reach the bind and throw, so the phone got
    // an opaque 500 with nothing to act on. It is a bad request, and it says so.
    if (typeof c.updatedAt !== "string" || !c.updatedAt)
      return cors(new Response(JSON.stringify({ error: "row_without_updated_at", id: String(c.id) }), { status: 400, headers: { "content-type": "application/json" } }));
    const kind = String(c.kind || "booking");
    if (!who.canWrite(kind)) {
      skipped.push({ id: String(c.id), kind, why: "role" });
      continue;
    }
    if (gateStopped && !GATE_OPEN_KINDS.includes(kind)) {
      skipped.push({ id: String(c.id), kind, why: "licence" });
      continue;
    }
    const owner = CONFIG_KINDS.includes(kind) ? null : who.role === "seller" ? who.accountId : c.ownerId || who.accountId || null;
    writes.push({ c, kind, owner });
  }
  if (writes.length) {
    const seenSeq = typeof sinceSeq === "number" ? sinceSeq : null;
    const bump = /* @__PURE__ */ __name2(() => env.DB.prepare("INSERT INTO centre_seq (centre_id, seq) VALUES (?, 1) ON CONFLICT DO UPDATE SET seq = seq + 1").bind(centre), "bump");
    const stmts = [bump()];
    for (const { c, kind, owner } of writes) {
      const guard = seenSeq === null ? "" : " AND (records.seq <= ? OR records.owner_id = ? OR ? <> 'seller')";
      const dev = typeof body.dev === "string" ? body.dev.slice(0, 64) : typeof body.device === "string" ? body.device.slice(0, 64) : null;
      const binds = [centre, c.id, kind, c.updatedAt, c.deleted ? 1 : 0, c.iv || null, c.ct || null, owner, centre, now, dev, who.role];
      if (seenSeq !== null) {
        binds.push(seenSeq, who.accountId, who.role);
      }
      stmts.push(
        env.DB.prepare(
          `INSERT INTO records (centre_id, id, kind, updated_at, deleted, iv, ct, owner_id, seq, server_at, device)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT seq FROM centre_seq WHERE centre_id = ?), ?, ?)
           ON CONFLICT (centre_id, id) DO UPDATE SET kind=excluded.kind, updated_at=excluded.updated_at,
             deleted=excluded.deleted, iv=excluded.iv, ct=excluded.ct,
             owner_id=COALESCE(records.owner_id, excluded.owner_id), seq=excluded.seq,
             server_at=excluded.server_at, device=COALESCE(records.device, excluded.device)
           WHERE (records.owner_id IS NULL OR records.owner_id = excluded.owner_id OR ? = 'manager' OR excluded.kind = 'handover') AND (records.updated_at IS NULL OR records.updated_at = '' OR excluded.updated_at >= records.updated_at)${guard}`
        ).bind(...binds)
      );
    }
    const results2 = await env.DB.batch(stmts);
    for (let i = 0; i < writes.length; i++) {
      const res = results2[i + 1];
      const changed = res && res.meta && typeof res.meta.changes === "number" ? res.meta.changes : 1;
      if (!changed)
        lost.push(writes[i]);
    }
    for (const w of lost) refusedIds.add(String(w.c.id));
    // A row that lost used to leave a conflict row behind, one per attempt: a
    // phone that kept retrying a row it could never win filled the database and
    // its own storage with dead rows, 96 of them for every real one. The phone
    // is told which rows lost, in the answer, and keeps the sentence on the
    // ticket it concerns. Nothing is stored for it.
  }
  const configList = CONFIG_KINDS.map((k) => `'${k}'`).join(",");
  const cols = "id, kind, updated_at, deleted, iv, ct, owner_id, seq, centre_id";
  const bySeq = typeof sinceSeq === "number";
  const seller = who.role === "seller";
  const sellerKinds = `${configList},'handover'`;
  const ownFilter = seller ? ` AND (owner_id = ? OR kind IN (${sellerKinds}))` : "";
  const ownBind = seller ? [who.accountId] : [];
  const STALE_MS = 30 * 60 * 1e3;
  const nowMs = Date.parse(now);
  const sinceMs = since ? Date.parse(since) : NaN;
  const stale = !since || !Number.isFinite(sinceMs) || !Number.isFinite(nowMs) || nowMs - sinceMs > STALE_MS;
  let sql;
  let bind;
  if (bySeq) {
    if (sinceId) {
      sql = `SELECT ${cols} FROM records WHERE centre_id = ? AND (seq > ? OR (seq = ? AND id > ?))${ownFilter} ORDER BY seq, id LIMIT 1000`;
      bind = [centre, sinceSeq, sinceSeq, sinceId, ...ownBind];
    } else {
      sql = `SELECT ${cols} FROM records WHERE centre_id = ? AND seq > ?${ownFilter} ORDER BY seq LIMIT 1000`;
      bind = [centre, sinceSeq, ...ownBind];
    }
  } else if (stale) {
    sql = `SELECT ${cols} FROM records WHERE centre_id = ? AND kind IN (${configList}) ORDER BY seq LIMIT 1000`;
    bind = [centre];
  } else {
    sql = `SELECT ${cols} FROM records WHERE centre_id = ? AND COALESCE(server_at, updated_at) > ?${ownFilter} ORDER BY seq LIMIT 1000`;
    bind = [centre, since, ...ownBind];
  }
  const { results } = await env.DB.prepare(sql).bind(...bind).all();
  const rows = results || [];
  let cursor = null;
  let cursorId = null;
  if (rows.length) {
    cursor = Number(rows[rows.length - 1].seq);
    cursorId = rows[rows.length - 1].id;
  } else if (!bySeq) {
    const top = await env.DB.prepare("SELECT seq FROM centre_seq WHERE centre_id = ?").bind(centre).first();
    cursor = top && typeof top.seq === "number" ? top.seq : null;
  }
  // Does this centre already carry its own record on the server? A phone set up
  // before the record moved to the server holds one only in its own storage, and
  // it used to seed that copy on its first sync with a fresh timestamp, which
  // could put an old name back over a rename the server already had. The answer
  // says what the server holds, so the phone only seeds when this is empty.
  const centreRec = await env.DB.prepare(
    "SELECT updated_at FROM records WHERE centre_id = ? AND kind = 'centre' ORDER BY updated_at DESC LIMIT 1"
  ).bind(centre).first().catch(() => null);
  const centreRecord = centreRec ? { has: true, updatedAt: String(centreRec.updated_at || '') } : { has: false, updatedAt: '' };
  // Whether this centre's records key is sealed: the key the records are
  // encrypted under, wrapped so that a phone holding only the code can open it.
  // Every sync answer carries it, so the manager's phone seals the first time it
  // hears "no" and stops asking once it hears "yes". It is the sealed key that
  // makes a code rotation a re-wrap instead of a re-encrypt.
  const dekRow = await env.DB.prepare("SELECT dek_wrapped, dek_version FROM centres WHERE id = ?").bind(centre).first().catch(() => null);
  const sealed = !!(dekRow && dekRow.dek_wrapped);
  const dekVersion = Number((dekRow && dekRow.dek_version) || 0);
  return cors(
    json({
      now,
      role: who.role || "centre",
      sealed,
      dekVersion,
      // Which of the rows this phone just sent were actually written. A row the
      // role may not write was skipped here without a word, and the phone marked
      // it sent because the request answered 200: the confirmation showed on the
      // device that made it and never reached the other phone, and no later sync
      // ever tried again. The phone keeps every id that is not on this list
      // dirty and sends it with the next tick.
      accepted: writes.filter((w) => !refusedIds.has(String(w.c.id))).map((w) => w.c.id),
      refused: [...refusedIds],
      lost: lost.map((w) => String(w.c.id)),
      refusedDetail: [...[...refusedIds].map((id) => ({ id, kind: ((changes || []).find((x) => String(x && x.id) === id) || {}).kind || "booking", why: "conflict" })), ...skipped],
      cursor,
      cursorId,
      centreRecord,
      changes: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        updatedAt: r.updated_at,
        deleted: r.deleted,
        iv: r.iv,
        ct: r.ct,
        ownerId: r.owner_id,
        seq: r.seq,
        centre_id: r.centre_id
      }))
    })
  );
}
__name(syncRoute, "syncRoute");
__name2(syncRoute, "syncRoute");
__name22(syncRoute, "syncRoute");
async function pruneEmptyCentre(env, centre) {
  // The one rule that matters: a centre with a licence is never swept, however
  // empty or young it looks. A phone that could not register is exactly the
  // centre that must survive, because its retry is how it comes back.
  try {
    const base = String(env.LICENCE_URL || LICENCE_UPSTREAM || "");
    const key = String(env.LICENCE_LOOKUP_KEY || "");
    if (!base || !key) return false;
    let licensed = null;
    try {
      const res = await env.LICENCE
        ? await env.LICENCE.fetch("https://licence.internal/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre)
        : await fetch(base.replace(/\/$/, "") + "/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre);
      if (res.ok) licensed = true;
      else if (res.status === 404) licensed = false;
    } catch (e) {
      licensed = null;
    }
    // Unknown is not a reason to delete anything.
    if (licensed !== false) return false;
    const c = await env.DB.prepare("SELECT created_at FROM centres WHERE id = ?").bind(centre).first();
    if (!c) return false;
    const age = Date.now() - Date.parse(c.created_at || "");
    if (!Number.isFinite(age) || age < 60 * 60 * 1000) return false;
    const n = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM records WHERE centre_id = ?) AS r, (SELECT COUNT(*) FROM accounts WHERE centre_id = ?) AS a").bind(centre, centre).first();
    if (n && (Number(n.r) > 0 || Number(n.a) > 0)) return false;
    await env.DB.prepare("INSERT INTO sweeps (at, centre, reason, accounts, records) VALUES (?, ?, ?, ?, ?)").bind((/* @__PURE__ */ new Date()).toISOString(), centre, "no licence, no phone ever seen, over an hour old", 0, 0).run().catch(() => null);
    await env.DB.prepare("DELETE FROM centres WHERE id = ?").bind(centre).run();
    await env.DB.prepare("DELETE FROM licence_gate WHERE centre = ?").bind(centre).run().catch(() => null);
    return true;
  } catch (e) {
    return false;
  }
}
async function serialRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { centre } = body;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  // Who is asking comes first: a stranger gets the same answer whether his
  // parameters were shaped right or not.
  const who = await identify(env, centre, body);
  if (who.error)
    return authError(who);
  const stoppedSerial = await licenceRefusal(env, centre, body.dev || body.device);
  if (stoppedSerial)
    return stoppedSerial;
  const day = typeof body.day === "string" ? body.day.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
    return cors(new Response("day must be YYYY-MM-DD", { status: 400 }));
  const size = Number(body.size);
  if (!Number.isInteger(size) || size < 1 || size > 50)
    return cors(new Response("size must be an integer 1..50", { status: 400 }));
  const floorRaw = body.floor == null ? 0 : Number(body.floor);
  if (!Number.isInteger(floorRaw) || floorRaw < 0 || floorRaw > 1e9)
    return cors(new Response("floor must be an integer", { status: 400 }));
  const alloc = /* @__PURE__ */ __name2(() => env.DB.prepare(
    `INSERT INTO centre_serial (centre_id, day, seq) VALUES (?, ?, ?)
     ON CONFLICT (centre_id, day) DO UPDATE SET seq = MAX(centre_serial.seq, ?) + ?
     RETURNING seq`
  ).bind(centre, day, Math.max(0, floorRaw) + size, floorRaw, size).first(), "alloc");
  let row = null;
  for (let attempt = 0; attempt < 4 && !row; attempt++) {
    try {
      row = await alloc();
    } catch (e) {
      if (attempt === 3)
        throw e;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
  const to = row && typeof row.seq === "number" ? row.seq : null;
  if (to == null)
    return cors(new Response(JSON.stringify({ error: "serial allocation failed" }), { status: 500, headers: { "content-type": "application/json" } }));
  return cors(json({ from: to - size + 1, to }));
}
__name(serialRoute, "serialRoute");
__name2(serialRoute, "serialRoute");
__name22(serialRoute, "serialRoute");
var senderCache = { at: 0, list: null };
async function brevoSenders(env) {
  if (senderCache.list && Date.now() - senderCache.at < 6e5)
    return { list: senderCache.list };
  let res;
  try {
    res = await fetch("https://api.brevo.com/v3/senders", {
      headers: { "api-key": env.BREVO_API_KEY, accept: "application/json" }
    });
  } catch (e) {
    return { error: "network", status: 0 };
  }
  if (!res.ok) {
    let why = "";
    try {
      why = (await res.text()).slice(0, 200);
    } catch (e) {
      why = "";
    }
    return { error: "provider", status: res.status, detail: why };
  }
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    return { error: "provider", status: res.status };
  }
  const list = (data && data.senders || []).filter((s) => s && s.email && s.active !== false).map((s) => ({ email: String(s.email).trim().toLowerCase(), name: String(s.name || "").trim() }));
  senderCache = { at: Date.now(), list };
  return { list };
}
__name(brevoSenders, "brevoSenders");
__name2(brevoSenders, "brevoSenders");
function badRequest(message) {
  return cors(new Response(JSON.stringify({ error: message }), { status: 400, headers: { "content-type": "application/json" } }));
}
__name(badRequest, "badRequest");
__name2(badRequest, "badRequest");
function isEmail(s) {
  return typeof s === "string" && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}
__name(isEmail, "isEmail");
__name2(isEmail, "isEmail");
async function mailBudget(env, centre, accountId) {
  const hour = (/* @__PURE__ */ new Date()).toISOString().slice(0, 13);
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const bump = async (key) => {
    await env.DB.prepare(
      "INSERT INTO auth_throttle (key, fails, locked_until, last_at) VALUES (?, 1, NULL, ?) ON CONFLICT(key) DO UPDATE SET fails = auth_throttle.fails + 1, last_at = ?"
    ).bind(key, now, now).run();
    const row = await env.DB.prepare("SELECT fails FROM auth_throttle WHERE key = ?").bind(key).first();
    return row ? Number(row.fails) || 0 : 1;
  };
  const used = await bump("mail:" + centre + ":" + hour);
  // One account cannot spend the centre's whole budget: a ticket is a letter per
  // guest, and a seller sends a handful an hour, never forty.
  const mine = accountId ? await bump("mailacct:" + centre + ":" + String(accountId).slice(0, 80) + ":" + hour) : 0;
  return { used, mine, ok: used <= 200 && mine <= 40 };
}
__name(mailBudget, "mailBudget");
__name2(mailBudget, "mailBudget");
var MAIL_ONCE_MS = 10 * 60 * 1e3;
async function mailOnceKey(centre, booking, to, subject) {
  return sha256Hex([centre, booking || "", to, subject].join("|"));
}
__name(mailOnceKey, "mailOnceKey");
__name2(mailOnceKey, "mailOnceKey");
__name22(mailOnceKey, "mailOnceKey");
async function claimMailOnce(env, key, now) {
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO mail_once (key, at) VALUES (?, ?)").bind(key, now).run();
  const changes = ins && ins.meta && typeof ins.meta.changes === "number" ? ins.meta.changes : typeof (ins && ins.changes) === "number" ? ins.changes : 1;
  if (changes > 0)
    return { ok: true };
  const row = await env.DB.prepare("SELECT at FROM mail_once WHERE key = ?").bind(key).first();
  const at = row && row.at ? Date.parse(row.at) : 0;
  if (at && Date.now() - at < MAIL_ONCE_MS)
    return { ok: false, at: row.at };
  await env.DB.prepare("UPDATE mail_once SET at = ? WHERE key = ?").bind(now, key).run();
  return { ok: true };
}
__name(claimMailOnce, "claimMailOnce");
__name2(claimMailOnce, "claimMailOnce");
__name22(claimMailOnce, "claimMailOnce");
async function releaseMailOnce(env, key) {
  try {
    await env.DB.prepare("DELETE FROM mail_once WHERE key = ?").bind(key).run();
  } catch (e) {
  }
}
__name(releaseMailOnce, "releaseMailOnce");
__name2(releaseMailOnce, "releaseMailOnce");
__name22(releaseMailOnce, "releaseMailOnce");
var CANCELLED_PAGE_DAYS = 30;
var GUEST_PAGE_DAYS = 30;
var GUEST_PAGE_NO_DATE_DAYS = 90;
async function pruneGuestTickets(env) {
  try {
    const day = 24 * 60 * 60 * 1e3;
    const cutoff = new Date(Date.now() - CANCELLED_PAGE_DAYS * day).toISOString();
    const tripCut = new Date(Date.now() - GUEST_PAGE_DAYS * day).toISOString().slice(0, 10);
    const oldCut = new Date(Date.now() - GUEST_PAGE_NO_DATE_DAYS * day).toISOString();
    await env.DB.prepare(
      `DELETE FROM guest_tickets WHERE
         (updated_at < ? AND snapshot LIKE '%"cancelled":true%')
         OR (COALESCE(json_extract(snapshot, '$.tripDate'), '') <> '' AND json_extract(snapshot, '$.tripDate') < ?)
         OR (COALESCE(json_extract(snapshot, '$.tripDate'), '') = '' AND updated_at < ?)`
    ).bind(cutoff, tripCut, oldCut).run();
  } catch (e) {
  }
}
__name(pruneGuestTickets, "pruneGuestTickets");
__name2(pruneGuestTickets, "pruneGuestTickets");
async function pruneMailOnce(env) {
  try {
    await env.DB.prepare("DELETE FROM mail_once WHERE at < ?").bind(new Date(Date.now() - 24 * 60 * 60 * 1e3).toISOString()).run();
  } catch (e) {
  }
}
__name(pruneMailOnce, "pruneMailOnce");
__name2(pruneMailOnce, "pruneMailOnce");
__name22(pruneMailOnce, "pruneMailOnce");
var MAIL_SENDER_EMAIL = "tickets@tickets-mail.octode.net";
var MAIL_SENDER_NAME = "Octode Tickets";
async function mailRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const who = await identify(env, centre, body);
  if (who.error)
    return authError(who);
  if (who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  const stoppedMail = await licenceRefusal(env, centre, body.dev || body.device);
  if (stoppedMail)
    return stoppedMail;
  const stopped = await mailStopped(env, centre);
  if (stopped)
    return cors(new Response(JSON.stringify({ error: "mail stopped for this centre", why: stopped.why, count: stopped.count }), { status: 403, headers: { "content-type": "application/json" } }));
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const replyTo = typeof body.replyTo === "string" ? body.replyTo.trim().toLowerCase() : "";
  const fromName = typeof body.fromName === "string" ? body.fromName.trim().slice(0, 120) : "";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 200) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 2e4) : "";
  const html = typeof body.html === "string" ? body.html.slice(0, 4e4) : "";
  let attachment = null;
  if (body.attachment && typeof body.attachment === "object") {
    const name = typeof body.attachment.name === "string" ? body.attachment.name.trim().slice(0, 80) : "";
    const content = typeof body.attachment.content === "string" ? body.attachment.content : "";
    if (!/^[A-Za-z0-9+/=]+$/.test(content) || content.length > 8e6)
      return badRequest("attachment must be base64 and under 6MB");
    attachment = { name: name || "ticket.png", content };
  }
  if (!isEmail(to))
    return badRequest("to must be an email address");
  if (!isEmail(replyTo))
    return badRequest("replyTo must be the centre's own email address");
  if (!subject)
    return badRequest("subject is required");
  if (!text.trim())
    return badRequest("text is required");
  if (!env.BREVO_API_KEY)
    return cors(new Response(JSON.stringify({ error: "mail not configured" }), { status: 503, headers: { "content-type": "application/json" } }));
  const senders = await brevoSenders(env);
  if (senders.list && !senders.list.some((s) => s.email === MAIL_SENDER_EMAIL))
    return cors(new Response(JSON.stringify({ error: "sender not verified", sender: MAIL_SENDER_EMAIL }), { status: 409, headers: { "content-type": "application/json" } }));
  const budget = await mailBudget(env, centre, who.accountId);
  if (!budget.ok)
    return tooManyTries(3600);
  const booking = typeof body.booking === "string" ? body.booking.slice(0, 120) : "";
  // A letter is the centre's letter, so it may not leave from any signed-in
  // phone to any address: a seller writes to a guest about a booking, and the
  // booking has to be one they can see. The manager and the accountant keep the
  // free hand, because they write to suppliers and to guests by hand.
  if (who.role !== "manager" && who.role !== "accountant") {
    if (!booking)
      return cors(new Response(JSON.stringify({ error: "a booking is required to send from this account" }), { status: 403, headers: { "content-type": "application/json" } }));
    const rec = await env.DB.prepare("SELECT kind, owner_id, deleted FROM records WHERE centre_id = ? AND id = ?").bind(centre, booking).first().catch(() => null);
    if (!rec || rec.deleted || rec.kind !== "booking" || (rec.owner_id && rec.owner_id !== who.accountId))
      return cors(new Response(JSON.stringify({ error: "that booking is not yours" }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  const onceKey = await mailOnceKey(centre, booking, to, subject);
  const claimed = await claimMailOnce(env, onceKey, (/* @__PURE__ */ new Date()).toISOString());
  if (!claimed.ok)
    return cors(new Response(JSON.stringify({ error: "already-sent", at: claimed.at || null }), { status: 409, headers: { "content-type": "application/json" } }));
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      // The envelope sender is the authenticated domain address: octode.net has
      // DKIM and DMARC, and a letter from a verified domain lands in the inbox
      // where one from a personal Gmail address lands in spam. The guest still
      // answers the centre, because reply-to is the centre's own address.
      // The guest's inbox line is the centre's own name, the same rule as the
      // letter, the paper and the ticket: the guest must never read the app
      // maker's name where the centre's belongs. The address stays the app's
      // own verified one, because that is what the mail service delivers on.
      sender: { email: MAIL_SENDER_EMAIL, name: fromName || MAIL_SENDER_NAME },
      replyTo: { email: replyTo, name: fromName || void 0 },
      to: [{ email: to }],
      subject,
      textContent: text,
      ...html ? { htmlContent: html } : {},
      ...attachment ? { attachment: [attachment] } : {}
    })
  });
  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    data = {};
  }
  if (!res.ok) {
    await releaseMailOnce(env, onceKey);
    const why = String(data && data.message || "");
    if (res.status === 400 && /sender/i.test(why)) {
      return cors(new Response(JSON.stringify({ error: "sender not verified", sender: MAIL_SENDER_EMAIL, detail: why.slice(0, 200) }), { status: 409, headers: { "content-type": "application/json" } }));
    }
    return cors(new Response(JSON.stringify({ error: "mail rejected", providerStatus: res.status, detail: why.slice(0, 200) }), { status: 502, headers: { "content-type": "application/json" } }));
  }
  await pruneMailOnce(env);
  const messageId = data && data.messageId || null;
  if (messageId) {
    try {
      await env.DB.prepare("INSERT INTO mail_log (message_id, centre, at) VALUES (?, ?, ?)").bind(String(messageId), centre, (/* @__PURE__ */ new Date()).toISOString()).run();
    } catch (e) {
    }
  }
  return cors(json({ ok: true, messageId }));
}
__name(mailRoute, "mailRoute");
__name2(mailRoute, "mailRoute");
__name22(mailRoute, "mailRoute");
var MAIL_WINDOW_DAYS = 7;
var MAIL_SPAM_LIMIT = 3;
var MAIL_BOUNCE_RATE = 0.05;
var MAIL_RATE_MIN_SENDS = 20;
async function mailStopped(env, centre) {
  try {
    const since = new Date(Date.now() - MAIL_WINDOW_DAYS * 24 * 60 * 60 * 1e3).toISOString();
    const spam = await env.DB.prepare("SELECT count(*) n FROM mail_events WHERE centre = ? AND kind = 'spam' AND at >= ?").bind(centre, since).first();
    const bounces = await env.DB.prepare("SELECT count(*) n FROM mail_events WHERE centre = ? AND kind = 'bounce' AND at >= ?").bind(centre, since).first();
    const sends = await env.DB.prepare("SELECT count(*) n FROM mail_log WHERE centre = ? AND at >= ?").bind(centre, since).first();
    const spamN = Number(spam && spam.n) || 0;
    const bounceN = Number(bounces && bounces.n) || 0;
    const sendN = Number(sends && sends.n) || 0;
    if (spamN >= MAIL_SPAM_LIMIT)
      return { why: "complaints", count: spamN };
    if (sendN >= MAIL_RATE_MIN_SENDS && bounceN / sendN > MAIL_BOUNCE_RATE)
      return { why: "bounces", count: bounceN, sends: sendN };
    return null;
  } catch (e) {
    return null;
  }
}
__name(mailStopped, "mailStopped");
__name2(mailStopped, "mailStopped");
async function brevoHookRoute(request, env) {
  await ensureSchema(env);
  const url = new URL(request.url);
  const key = env.MAIL_HOOK_KEY || "";
  if (!key)
    return cors(new Response(JSON.stringify({ error: "hook not configured" }), { status: 503, headers: { "content-type": "application/json" } }));
  if ((url.searchParams.get("k") || "") !== key)
    return cors(new Response("unauthorized", { status: 401 }));
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const events = Array.isArray(body) ? body : [body];
  let stored = 0;
  for (const ev of events) {
    if (!ev || typeof ev !== "object")
      continue;
    const raw = String(ev.event || ev["event-type"] || "").toLowerCase();
    const kind = raw.includes("complaint") || raw.includes("spam") ? "spam" : raw.includes("bounce") || raw.includes("blocked") ? "bounce" : raw.includes("delivered") || raw.includes("opened") || raw.includes("click") || raw.includes("request") ? "ok" : "";
    if (!kind || kind === "ok")
      continue;
    const messageId = String(ev["message-id"] || ev.messageId || ev["MessageId"] || "");
    if (!messageId)
      continue;
    const row = await env.DB.prepare("SELECT centre FROM mail_log WHERE message_id = ?").bind(messageId).first();
    if (!row || !row.centre)
      continue;
    await env.DB.prepare("INSERT INTO mail_events (centre, kind, at, message_id) VALUES (?, ?, ?, ?)").bind(row.centre, kind, (/* @__PURE__ */ new Date()).toISOString(), messageId).run();
    stored += 1;
    const trip = await mailStopped(env, row.centre);
    if (trip) {
      const recent = await env.DB.prepare("SELECT count(*) n FROM mail_events WHERE centre = ? AND kind = 'alert' AND at >= ?").bind(row.centre, new Date(Date.now() - 24 * 60 * 60 * 1e3).toISOString()).first();
      if (!Number(recent && recent.n)) {
        await env.DB.prepare("INSERT INTO mail_events (centre, kind, at, message_id) VALUES (?, 'alert', ?, ?)").bind(row.centre, (/* @__PURE__ */ new Date()).toISOString(), messageId).run();
      }
    }
  }
  return cors(json({ ok: true, stored }));
}
__name(brevoHookRoute, "brevoHookRoute");
__name2(brevoHookRoute, "brevoHookRoute");
// A PIN is four digits, so one round of sha256 is a lookup table away from the
// PIN itself. New rows are stored as pbkdf2-sha256 with a per-account salt; old
// rows are still one sha256 and keep working. A phone that sends the PIN itself
// upgrades its own row on the first sign-in that matches, so nobody is reset.
var PIN_ITER = 60000;
function hexToBytesLocal(hex) {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function bytesToHexLocal(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function pbkdf2Hex(pin, saltHex, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: hexToBytesLocal(saltHex), iterations: iter || PIN_ITER, hash: "SHA-256" }, key, 256);
  return bytesToHexLocal(bits);
}
function newPinRecord(pin) {
  const salt = bytesToHexLocal(crypto.getRandomValues(new Uint8Array(16)));
  return pbkdf2Hex(pin, salt, PIN_ITER).then((h) => `pbkdf2$${PIN_ITER}$${salt}$${h}`);
}
async function pinRecordMatches(stored, pinv, pin) {
  const s = String(stored || "").toLowerCase();
  if (s.startsWith("pbkdf2$")) {
    const parts = s.split("$");
    const iter = Number(parts[1]) || PIN_ITER;
    const salt = parts[2] || "";
    const hash = parts[3] || "";
    if (!pin) return false;
    const got = await pbkdf2Hex(pin, salt, iter).catch(() => "");
    return !!got && got === hash;
  }
  if (/^[0-9a-f]{64}$/.test(pinv)) {
    if (s === pinv) return true;
  }
  if (pin) {
    const got = await sha256Hex(String(pin));
    if (got === s) return true;
  }
  return false;
}
async function pinUpgrade(env, centre, accountId, stored, pin) {
  if (!pin || String(stored || "").toLowerCase().startsWith("pbkdf2$")) return false;
  try {
    const rec = await newPinRecord(pin);
    await env.DB.prepare("UPDATE accounts SET pinv = ? WHERE centre_id = ? AND id = ?").bind(rec, centre, accountId).run();
    return true;
  } catch (e) {
    return false;
  }
}
async function pinCheckRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  if (!isHex64(body.centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const centre = await aliasToCentre(env, body.centre);
  const auth = body.auth;
  if (!isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const accountId = typeof body.accountId === "string" ? body.accountId.slice(0, 80) : "";
  const pinv = typeof body.pinv === "string" ? body.pinv.toLowerCase() : "";
  const pin = typeof body.pin === "string" ? body.pin.slice(0, 12) : "";
  if (!accountId || (!/^[0-9a-f]{64}$/.test(pinv) && !pin))
    return cors(new Response("bad request", { status: 400 }));
  const tkey = "pincheck:" + centre + ":" + accountId;
  const held = await throttleHeld(env, tkey);
  if (held)
    return tooManyTries(held);
  const authHash = await sha256Hex(auth);
  const c = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!c)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  if (c.auth_hash !== authHash) {
    await throttleFail(env, tkey);
    return cors(new Response("unauthorized", { status: 401 }));
  }
  const row = await env.DB.prepare("SELECT pinv FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, accountId).first();
  if (!row || !row.pinv)
    return cors(json({ match: false, known: false }));
  const match = await pinRecordMatches(row.pinv, pinv, pin);
  let upgraded = false;
  if (match) {
    await throttleClear(env, tkey);
    upgraded = await pinUpgrade(env, centre, accountId, row.pinv, pin);
  } else {
    await throttleFail(env, tkey);
  }
  return cors(json({ match, upgraded }));
}
__name(pinCheckRoute, "pinCheckRoute");
__name2(pinCheckRoute, "pinCheckRoute");
async function pinSignIn(env, centre, body, accounts) {
  if (isHex64(body.token))
    return null;
  if (body.repair === true)
    return null;
  if (!Array.isArray(accounts) || accounts.length !== 1)
    return null;
  const a = accounts[0];
  if (!a || typeof a.id !== "string" || !a.id || !a.verifier)
    return null;
  const pinv = typeof a.pinv === "string" ? a.pinv.toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(pinv))
    return null;
  const auth = body.auth;
  if (!isHex64(auth))
    return null;
  const tkey = "pincheck:" + centre + ":" + a.id;
  const held = await throttleHeld(env, tkey);
  if (held)
    return { error: "too many tries", status: 429, retryAfter: held };
  const c = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!c || c.auth_hash !== await sha256Hex(auth))
    return { error: "unauthorized", status: 401 };
  const row = await env.DB.prepare("SELECT id, active, pinv FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, a.id).first();
  if (!row || !row.pinv)
    return { error: "no pin on server", status: 401 };
  if (!row.active)
    return { error: "account disabled", status: 403 };
  const pin = typeof body.pin === "string" ? body.pin.slice(0, 12) : "";
  if (!(await pinRecordMatches(row.pinv, pinv, pin))) {
    await throttleFail(env, tkey);
    return { error: "pin mismatch", status: 401 };
  }
  await throttleClear(env, tkey);
  await pinUpgrade(env, centre, row.id, row.pinv, pin);
  return { ok: true, accountId: row.id };
}
__name(pinSignIn, "pinSignIn");
__name2(pinSignIn, "pinSignIn");
__name22(pinSignIn, "pinSignIn");

// An account writing its own PIN fingerprint, and nothing else. It must hold the
// account key (the token the server already checks on every push), the row must
// have no fingerprint yet, and the fingerprint must be the 64-hex shape the app
// computes. It cannot create an account, change a name, a role or a verifier.
async function pinBackfill(env, centre, body, accounts) {
  if (!isHex64(body.token)) return null;
  if (body.repair === true) return null;
  if (!Array.isArray(accounts) || accounts.length !== 1) return null;
  const a = accounts[0];
  if (!a || typeof a.id !== "string" || !a.id) return null;
  const pinv = typeof a.pinv === "string" ? a.pinv.toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(pinv)) return null;
  const row = await env.DB.prepare("SELECT id, active, verifier, pinv FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, a.id).first();
  if (!row) return null;
  if (row.pinv) return null;
  if (!row.active) return { error: "account disabled", status: 403 };
  const verifier = await sha256Hex(body.token);
  if (!row.verifier || row.verifier !== verifier) return { error: "unauthorized", status: 401 };
  await env.DB.prepare("UPDATE accounts SET pinv = ? WHERE centre_id = ? AND id = ? AND (pinv IS NULL OR pinv = '')").bind(pinv, centre, a.id).run();
  return { ok: true, accountId: a.id };
}
async function centreAuthRoute(request, env) {
  const key = String(env.LICENCE_LOOKUP_KEY || "");
  const got = request.headers.get("x-unseal-key") || "";
  if (!key || got !== key)
    return cors(new Response("unauthorized", { status: 401 }));
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  const auth = body.auth;
  if (!isHex64(centre) || !isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first().catch(() => null);
  if (!row) return cors(json({ ok: false, why: "no centre" }));
  const hash = await sha256Hex(String(auth));
  return cors(json({ ok: row.auth_hash === hash }));
}
async function centreAliveRoute(request, env) {
  const key = String(env.LICENCE_LOOKUP_KEY || "");
  const got = request.headers.get("x-unseal-key") || "";
  if (!key || got !== key)
    return cors(new Response("unauthorized", { status: 401 }));
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT id FROM centres WHERE id = ?").bind(centre).first().catch(() => null);
  return cors(json({ alive: !!row }));
}
async function unsealRoute(request, env) {
  const key = String(env.LICENCE_LOOKUP_KEY || "");
  const got = request.headers.get("x-unseal-key") || "";
  if (!key || got !== key)
    return cors(new Response("unauthorized", { status: 401 }));
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT verifiers_sealed FROM centres WHERE id = ?").bind(centre).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "no centre" }), { status: 404, headers: { "content-type": "application/json" } }));
  const wasSealed = !!row.verifiers_sealed;
  await env.DB.prepare("UPDATE centres SET verifiers_sealed = 0 WHERE id = ?").bind(centre).run();
  return cors(json({ ok: true, wasSealed }));
}
__name(unsealRoute, "unsealRoute");
__name2(unsealRoute, "unsealRoute");
__name22(unsealRoute, "unsealRoute");
async function accountsRouteInner(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { accounts } = body;
  if (!isHex64(body.centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const licenceCentre = body.centre;
  const centre = await aliasToCentre(env, licenceCentre);
  if (accounts != null && !Array.isArray(accounts))
    return cors(new Response("accounts must be an array", { status: 400 }));
  // A phone signing in again: no session, one account, and the PIN verifier the
  // server already holds for that same account. It may replace that account's
  // key and nothing else. A wrong PIN changes nothing and says so.
  // An account with no PIN fingerprint on the server can write its own, once,
  // while it can still prove it holds the account key. This is the door that
  // ends «four of six accounts could never sign in from a fresh phone», and it
  // needs no manager and no reset: the proof is the key itself.
  const backfill = await pinBackfill(env, centre, body, accounts);
  if (backfill && backfill.error)
    return authError(backfill);
  if (backfill && backfill.ok) {
    const { results: afterFill } = await env.DB.prepare(
      "SELECT id, name, role, active, created_at, key_salt FROM accounts WHERE centre_id = ? ORDER BY created_at"
    ).bind(centre).all();
    return cors(json({ now: (/* @__PURE__ */ new Date()).toISOString(), accounts: (afterFill || []).map((a) => ({ ...a, keySalt: a.key_salt || "" })), backfilled: true }));
  }
  const pinDoor = await pinSignIn(env, centre, body, accounts);
  if (pinDoor && pinDoor.error)
    return authError(pinDoor);
  if (pinDoor && pinDoor.ok) {
    // The phone proved it knows the PIN and hands over the key it will use from
    // now on. That key is derived from the PIN and a salt of its own, not from
    // the centre code, so the next rotation of the code cannot touch it.
    const salt = typeof accounts[0].keySalt === "string" && /^[A-Za-z0-9+/=]{8,64}$/.test(accounts[0].keySalt) ? accounts[0].keySalt : null;
    await env.DB.prepare("UPDATE accounts SET verifier = ?, key_salt = COALESCE(?, key_salt) WHERE centre_id = ? AND id = ?").bind(String(accounts[0].verifier), salt, centre, pinDoor.accountId).run();
    const { results: after } = await env.DB.prepare(
      "SELECT id, name, role, active, created_at, key_salt FROM accounts WHERE centre_id = ? ORDER BY created_at"
    ).bind(centre).all();
    return cors(json({ now: (/* @__PURE__ */ new Date()).toISOString(), accounts: after || [], signIn: true }));
  }
  const who = await repairCheck(env, centre, body) || await identify(env, centre, body, { create: true });
  if (who.error)
    return authError(who);
  const bootstrap = who.role === "centre" && who.bootstrap;
  const repair = who.role === "centre" && who.repair;
  if (who.role !== "manager" && !bootstrap && !repair)
    return cors(new Response("forbidden", { status: 403 }));
  if (who.role === "manager") {
    const gate = await licenceRefusal(env, licenceCentre, body.dev || body.device);
    if (gate)
      return gate;
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const stmts = [];
  for (const a of accounts || []) {
    if (!a || typeof a.id !== "string" || !a.verifier)
      continue;
    if (!["manager", "assistant", "seller", "accountant"].includes(a.role))
      continue;
    stmts.push(
      env.DB.prepare(
        repair
          ? `INSERT INTO accounts (centre_id, id, name, role, verifier, pinv, active, created_at, key_salt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (centre_id, id) DO UPDATE SET name=excluded.name, role=excluded.role,
               verifier=CASE WHEN accounts.role = 'manager' THEN accounts.verifier ELSE excluded.verifier END,
               pinv=COALESCE(excluded.pinv, accounts.pinv),
               key_salt=COALESCE(excluded.key_salt, accounts.key_salt),
               active=CASE WHEN accounts.role = 'manager' THEN accounts.active ELSE excluded.active END`
          : `INSERT INTO accounts (centre_id, id, name, role, verifier, pinv, active, created_at, key_salt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (centre_id, id) DO UPDATE SET name=excluded.name, role=excluded.role,
               verifier=excluded.verifier, pinv=COALESCE(excluded.pinv, accounts.pinv),
               key_salt=COALESCE(excluded.key_salt, accounts.key_salt),
               active=excluded.active`
      ).bind(centre, a.id, String(a.name || ""), a.role, String(a.verifier), typeof a.pinv === "string" && /^[0-9a-f]{64}$/.test(a.pinv) ? a.pinv : null, a.active === false ? 0 : 1, now, typeof a.keySalt === "string" && /^[A-Za-z0-9+/=]{8,64}$/.test(a.keySalt) ? a.keySalt : null)
    );
  }
  if (stmts.length)
    await env.DB.batch(stmts);
  let sealed = null;
  if (repair) {
    const c = await env.DB.prepare("SELECT recovery_hash FROM centres WHERE id = ?").bind(centre).first();
    sealed = !!(c && c.recovery_hash);
    await env.DB.prepare("UPDATE centres SET verifiers_sealed = ? WHERE id = ?").bind(sealed ? 1 : 0, centre).run();
  }
  const { results } = await env.DB.prepare(
    "SELECT id, name, role, active, created_at, key_salt FROM accounts WHERE centre_id = ? ORDER BY created_at"
  ).bind(centre).all();
  return cors(json({ now, accounts: (results || []).map((a) => ({ ...a, keySalt: a.key_salt || "" })), sealed, sealNeedsRecovery: sealed === false }));
}
__name(accountsRoute, "accountsRoute");
__name2(accountsRoute, "accountsRoute");
__name22(accountsRoute, "accountsRoute");
async function logPush(env, route, request, info, status, ms) {
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS push_log (ts TEXT, route TEXT, centre TEXT, n INTEGER, tok INTEGER, dev TEXT, ua TEXT, status TEXT, ms INTEGER)").run();
    await env.DB.prepare("INSERT INTO push_log (ts, route, centre, n, tok, dev, ua, status, ms) VALUES (?,?,?,?,?,?,?,?,?)").bind((/* @__PURE__ */ new Date()).toISOString(), route, info.centre, info.n, info.tok, info.dev, info.ua, status, ms).run();
  } catch (e) {}
}
__name(logPush, "logPush");
__name2(logPush, "logPush");
function reqInfo(request) {
  return { centre: "", n: -1, tok: 0, dev: "", ua: String(request.headers.get("user-agent") || "").slice(0, 70) };
}
__name(reqInfo, "reqInfo");
async function readInfo(request, info) {
  try {
    const b = await request.clone().json();
    info.centre = String(b && b.centre || "").slice(0, 10);
    info.n = b && Array.isArray(b.changes) ? b.changes.length : -1;
    info.tok = b && b.token ? 1 : 0;
    info.dev = String((b && (b.dev || b.device)) || "").slice(0, 40);
  } catch (e) {}
  return info;
}
__name(readInfo, "readInfo");
async function syncRoute(request, env) {
  const started = Date.now();
  const info = await readInfo(request, reqInfo(request));
  let res = null, err = null;
  try { res = await syncRouteInner(request, env); } catch (e) { err = e; }
  await logPush(env, "sync", request, info, res ? String(res.status) : "throw:" + String(err && err.message || err).slice(0, 60), Date.now() - started);
  if (err) throw err;
  return res;
}
__name(syncRoute, "syncRoute");
__name2(syncRoute, "syncRoute");
async function accountsRoute(request, env) {
  const started = Date.now();
  const info = await readInfo(request, reqInfo(request));
  let res = null, err = null;
  try { res = await accountsRouteInner(request, env); } catch (e) { err = e; }
  await logPush(env, "accounts", request, info, res ? String(res.status) : "throw:" + String(err && err.message || err).slice(0, 60), Date.now() - started);
  if (err) throw err;
  return res;
}
__name(accountsRoute, "accountsRoute");
__name2(accountsRoute, "accountsRoute");

var THROTTLE_FREE = 5;
var THROTTLE_BASE = 60;
var THROTTLE_MAX = 1800;
function throttleSeconds(fails) {
  return Math.min(THROTTLE_BASE * Math.pow(2, Math.max(0, fails - THROTTLE_FREE)), THROTTLE_MAX);
}
__name(throttleSeconds, "throttleSeconds");
async function throttleHeld(env, key) {
  const row = await env.DB.prepare("SELECT locked_until FROM auth_throttle WHERE key = ?").bind(key).first();
  if (!row || !row.locked_until)
    return 0;
  const until = Date.parse(row.locked_until);
  if (!Number.isFinite(until))
    return 0;
  const left = Math.ceil((until - Date.now()) / 1e3);
  return left > 0 ? left : 0;
}
__name(throttleHeld, "throttleHeld");
__name2(throttleHeld, "throttleHeld");
async function throttleFail(env, key) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const row = await env.DB.prepare("SELECT fails FROM auth_throttle WHERE key = ?").bind(key).first();
  const fails = (row ? Number(row.fails) || 0 : 0) + 1;
  const wait = fails >= THROTTLE_FREE ? throttleSeconds(fails) : 0;
  const lockedUntil = wait ? new Date(Date.now() + wait * 1e3).toISOString() : null;
  await env.DB.prepare(
    "INSERT INTO auth_throttle (key, fails, locked_until, last_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET fails = ?, locked_until = ?, last_at = ?"
  ).bind(key, fails, lockedUntil, now, fails, lockedUntil, now).run();
  return wait;
}
__name(throttleFail, "throttleFail");
__name2(throttleFail, "throttleFail");
async function throttleClear(env, key) {
  await env.DB.prepare("DELETE FROM auth_throttle WHERE key = ?").bind(key).run();
}
__name(throttleClear, "throttleClear");
__name2(throttleClear, "throttleClear");
function tooManyTries(seconds) {
  const res = json({ error: "too many tries", retryAfter: seconds });
  res.headers.set("retry-after", String(seconds));
  return cors(new Response(res.body, { status: 429, headers: res.headers }));
}
__name(tooManyTries, "tooManyTries");
__name2(tooManyTries, "tooManyTries");
function authError(who) {
  if (who.status === 429)
    return tooManyTries(who.retryAfter || THROTTLE_BASE);
  if (who.status === 409)
    return cors(new Response(JSON.stringify({ error: who.error }), { status: 409, headers: { "content-type": "application/json" } }));
  return cors(new Response(who.error, { status: who.status }));
}
__name(authError, "authError");
__name2(authError, "authError");
async function identify(env, centre, body, opts = {}) {
  await ensureSchema(env);
  const token = body && body.token;
  const allowCreate = opts && opts.create === true;
  const fresh = await bootstrapCheck(env, centre, body, allowCreate);
  if (fresh)
    return fresh;
  if (isHex64(token)) {
    const verifier = await sha256Hex(token);
    const accountId = typeof body.accountId === "string" ? body.accountId : null;
    const tkey = "pin:" + centre + ":" + (accountId || "any");
    const held = await throttleHeld(env, tkey);
    if (held)
      return { error: "too many tries", status: 429, retryAfter: held };
    const row = accountId ? await env.DB.prepare("SELECT id, role, active, verifier FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, accountId).first() : await env.DB.prepare("SELECT id, role, active, verifier FROM accounts WHERE centre_id = ? AND verifier = ?").bind(centre, verifier).first();
    if (!row) {
      const anyCentre = await env.DB.prepare("SELECT id FROM centres WHERE id = ?").bind(centre).first();
      if (!anyCentre)
        return { error: "centre_not_provisioned", status: 409 };
      return { error: "account_not_provisioned", status: 409 };
    }
    if (row.verifier !== verifier) {
      await throttleFail(env, tkey);
      return { error: "unauthorized", status: 401 };
    }
    await throttleClear(env, tkey);
    if (!row.active)
      return { error: "account disabled", status: 403 };
    const role = row.role;
    return {
      role,
      accountId: row.id,
      canWrite: (kind) => {
        if (role === "manager")
          return true;
        if (role === "assistant")
          return kind === "formprint" || kind === "boarding" || kind === "log";
        if (role === "seller")
          return !CONFIG_KINDS.includes(kind) && kind !== "account";
        if (role === "accountant")
          return kind === "dayclose" || kind === "log" || kind === "handover" || kind === "__patch";
        return false;
      }
    };
  }
  const auth = body && body.auth;
  if (!isHex64(auth))
    return { error: "unauthorized", status: 401 };
  const authHash = await sha256Hex(auth);
  const existing = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!existing) {
    if (!opts || opts.create !== true)
      return { error: "centre_not_provisioned", status: 409 };
    await env.DB.prepare("INSERT INTO centres (id, auth_hash, created_at) VALUES (?, ?, ?)").bind(centre, authHash, (/* @__PURE__ */ new Date()).toISOString()).run();
  } else if (existing.auth_hash !== authHash) {
    return { error: "unauthorized", status: 401 };
  }
  const anyAccount = await env.DB.prepare("SELECT id FROM accounts WHERE centre_id = ? LIMIT 1").bind(centre).first();
  if (anyAccount)
    return { error: "centre key alone is not accepted once accounts exist", status: 403 };
  return { role: "centre", accountId: null, bootstrap: true, canWrite: () => true };
}
__name(identify, "identify");
__name2(identify, "identify");
__name22(identify, "identify");
async function repairCheck(env, centre, body) {
  if (!body || body.repair !== true)
    return null;
  const auth = body.auth;
  if (!isHex64(auth))
    return null;
  const authHash = await sha256Hex(auth);
  const c = await env.DB.prepare("SELECT auth_hash, verifiers_sealed, recovery_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!c)
    return null;
  const recoveryOk = typeof body.recovery === "string" && body.recovery.length >= 16 && c.recovery_hash && await sha256Hex(body.recovery) === c.recovery_hash;
  if (c.auth_hash !== authHash && !recoveryOk)
    return { error: "unauthorized", status: 401 };
  const anyManager = await env.DB.prepare("SELECT id FROM accounts WHERE centre_id = ? AND role = 'manager' LIMIT 1").bind(centre).first();
  if (anyManager && !recoveryOk)
    return { error: "this centre already has a manager", status: 403 };
  if (c.verifiers_sealed && !recoveryOk)
    return { error: "verifiers already sealed for this centre", status: 403 };
  const anyAccount = await env.DB.prepare("SELECT id FROM accounts WHERE centre_id = ? LIMIT 1").bind(centre).first();
  if (!anyAccount)
    return null;
  const list = body.accounts || [];
  if (!list.some((a) => a && a.role === "manager" && a.verifier)) {
    return { error: "a repair must carry the manager account", status: 400 };
  }
  return { role: "centre", repair: true, canWrite: () => true };
}
__name(repairCheck, "repairCheck");
__name2(repairCheck, "repairCheck");
__name22(repairCheck, "repairCheck");
async function bootstrapCheck(env, centre, body, allowCreate = false) {
  const auth = body && body.auth;
  if (!isHex64(auth))
    return null;
  const authHash = await sha256Hex(auth);
  const existing = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (existing && existing.auth_hash !== authHash)
    return { error: "unauthorized", status: 401 };
  if (!existing && !allowCreate)
    return null;
  const anyAccount = await env.DB.prepare("SELECT id FROM accounts WHERE centre_id = ? LIMIT 1").bind(centre).first();
  if (anyAccount)
    return null;
  const recoveryHash = typeof body.recovery === "string" && body.recovery.length >= 16 ? await sha256Hex(body.recovery) : null;
  if (!existing) {
    // A centre is born only while its subscription can be found. A phone that
    // still holds a dead code used to recreate an empty centre every time it
    // woke; now it is refused and nothing is written.
    const gate = await licenceGate(env, centre);
    if (gate && gate.stop)
      return gate.why === "no licence" ? { error: "licence_not_provisioned", status: 409 } : { error: "licence stopped", status: 403, why: gate.why || "no licence" };
    await env.DB.prepare("INSERT INTO centres (id, auth_hash, created_at, recovery_hash) VALUES (?, ?, ?, ?)").bind(centre, authHash, (/* @__PURE__ */ new Date()).toISOString(), recoveryHash).run();
  } else if (recoveryHash) {
    await env.DB.prepare("UPDATE centres SET recovery_hash = COALESCE(recovery_hash, ?) WHERE id = ?").bind(recoveryHash, centre).run();
  }
  return { role: "centre", accountId: null, bootstrap: true, canWrite: () => true };
}
__name(bootstrapCheck, "bootstrapCheck");
__name2(bootstrapCheck, "bootstrapCheck");
__name22(bootstrapCheck, "bootstrapCheck");
function json(obj) {
  return new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } });
}
__name(json, "json");
__name2(json, "json");
__name22(json, "json");
async function guestTable(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS guest_tickets (token TEXT PRIMARY KEY, centre TEXT NOT NULL, snapshot TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
}
__name(guestTable, "guestTable");
function cleanText(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max || 80);
}
__name(cleanText, "cleanText");
function cleanLogo(v) {
  const s2 = String(v == null ? "" : v).trim();
  if (/^https:\/\/[^\s"'<>]{1,400}$/.test(s2))
    return s2;
  if (/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(s2) && s2.length <= 2e5)
    return s2;
  return "";
}
__name(cleanLogo, "cleanLogo");
async function guestTicketRoute(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  const auth = body.auth;
  if (!isHex64(centre) || !isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  if (row.auth_hash !== await sha256Hex(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const who = await identify(env, centre, { token: body.accountKey, accountId: body.accountId });
  if (who.error || who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  const stoppedPage = await licenceRefusal(env, centre, body.dev || body.device);
  if (stoppedPage)
    return stoppedPage;
  const token = String(body.token || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
    return cors(new Response("bad token", { status: 400 }));
  const t = body.ticket || {};
  if (t.cancelled === true) {
    const gone = {
      cancelled: true,
      centreName: cleanText(t.centreName, 80),
      serial: cleanText(t.serial, 40)
    };
    await guestTable(env);
    await env.DB.prepare(
      "INSERT INTO guest_tickets (token, centre, snapshot, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(token) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at"
    ).bind(token, centre, JSON.stringify(gone), (/* @__PURE__ */ new Date()).toISOString()).run();
    return cors(json({ ok: true, cancelled: true }));
  }
  const snap = {
    centreName: cleanText(t.centreName, 80),
    logo: cleanLogo(t.logo),
    guest: cleanText(t.guest, 80),
    trip: cleanText(t.trip, 80),
    boat: cleanText(t.boat, 80),
    date: cleanText(t.date, 40),
    time: cleanText(t.time, 20),
    room: cleanText(t.room, 20),
    hotel: cleanText(t.hotel, 80),
    serial: cleanText(t.serial, 40),
    // Who is on the ticket and what they are doing on the water. Two values,
    // both from the booking: a count and a flag, never free text.
    pax: Math.max(0, Math.min(99, Number(t.pax) || 0)),
    snorkel: t.snorkel === true ? true : t.snorkel === false ? false : null,
    price: cleanText(t.price, 24),
    paid: cleanText(t.paid, 24),
    balance: cleanText(t.balance, 24),
    seller: cleanText(t.seller, 60),
    // The trip day as a date, not as the words printed on the ticket: the
    // feedback card opens at nine in the morning on that day and not before.
    tripDate: /^\d{4}-\d{2}-\d{2}$/.test(String(t.tripDate || "")) ? String(t.tripDate) : "",
    // The divers on the ticket, in the seller's order: a name and what the
    // centre knows about his diving. Never a certificate number and never the
    // kit, and a snorkel ticket carries none of this at all.
    divers: Array.isArray(t.divers) ? t.divers.slice(0, 12).map((d) => ({
      name: cleanText(d && d.name, 60),
      level: cleanText(d && d.level, 40),
      org: cleanText(d && d.org, 20),
      // The count of dives the seller typed on the booking. A short string,
      // and empty when he typed nothing.
      dives: cleanText(d && d.dives, 8),
      last: cleanText(d && d.last, 20)
    })).filter((d) => d.name) : []
  };
  await guestTable(env);
  await env.DB.prepare(
    "INSERT INTO guest_tickets (token, centre, snapshot, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(token) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at"
  ).bind(token, centre, JSON.stringify(snap), (/* @__PURE__ */ new Date()).toISOString()).run();
  return cors(json({ ok: true, url: "https://divebook.youssef-muhammed.workers.dev/t/" + token }));
}
__name(guestTicketRoute, "guestTicketRoute");
__name2(guestTicketRoute, "guestTicketRoute");
__name22(guestTicketRoute, "guestTicketRoute");
var GUEST_SHOW_MONEY = true;
function escHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
__name(escHtml, "escHtml");
__name2(escHtml, "escHtml");
var CODE39 = {
  "0": "000110100",
  "1": "100100001",
  "2": "001100001",
  "3": "101100000",
  "4": "000110001",
  "5": "100110000",
  "6": "001110000",
  "7": "000100101",
  "8": "100100100",
  "9": "001100100",
  A: "100001001",
  B: "001001001",
  C: "101001000",
  D: "000011001",
  E: "100011000",
  F: "001011000",
  G: "000001101",
  H: "100001100",
  I: "001001100",
  J: "000011100",
  K: "100000011",
  L: "001000011",
  M: "101000010",
  N: "000010011",
  O: "100010010",
  P: "001010010",
  Q: "000000111",
  R: "100000110",
  S: "001000110",
  T: "000010110",
  U: "110000001",
  V: "011000001",
  W: "111000000",
  X: "010010001",
  Y: "110010000",
  Z: "011010000",
  "-": "010000101",
  ".": "110000100",
  " ": "011000100",
  "*": "010010100"
};
function barcodeSvg(text, height = 46, unit = 1.5) {
  const raw = String(text || "").toUpperCase().replace(/[^0-9A-Z\-. ]/g, "").trim();
  if (!raw)
    return "";
  const wide = unit * 2.6;
  let x = 0;
  const bars = [];
  for (const ch of ("*" + raw + "*").split("")) {
    const pat = CODE39[ch];
    if (!pat)
      continue;
    for (let i = 0; i < 9; i++) {
      const w = pat[i] === "1" ? wide : unit;
      if (i % 2 === 0)
        bars.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}"/>`);
      x += w;
    }
    x += unit;
  }
  const width = Math.max(1, x - unit);
  return `<svg viewBox="0 0 ${width.toFixed(2)} ${height}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escHtml(raw)}">${bars.join("")}</svg>`;
}
__name(barcodeSvg, "barcodeSvg");
function guestMoneyEn(v) {
  let s = String(v == null ? "" : v);
  s = s.replace(/[\u2066-\u2069\u200e\u200f\u061c\u202a-\u202e]/g, "");
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 1632));
  s = s.replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 1776));
  s = s.replace(/ج\.?\s?م\.?/g, "EGP").replace(/جنيه/g, "EGP").replace(/يورو/g, "EUR").replace(/دولار/g, "USD").replace(/ريال/g, "SAR").replace(/درهم/g, "AED");
  return s.replace(/\s+/g, " ").trim();
}
function guestTimeEn(v) {
  let s = guestMoneyEn(v);
  s = s.replace(/(\d)\s*ص(?=\s|$)/g, "$1 AM").replace(/(\d)\s*م(?=\s|$)/g, "$1 PM");
  return s.trim();
}
function guestPageHtml(snap, rating = null) {
  const money = GUEST_SHOW_MONEY ? `<div class="money-row">
      <div class="fig"><span>Price</span><b>${escHtml(guestMoneyEn(snap.price) || "\u2014")}</b></div>
      <div class="fig c"><span>Paid</span><b>${escHtml(guestMoneyEn(snap.paid) || "\u2014")}</b></div>
      <div class="fig b due"><span>Balance</span><b>${escHtml(guestMoneyEn(snap.balance) || "\u2014")}</b></div>
    </div>` : "";
  const shortDay = /* @__PURE__ */ __name((v) => {
    const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m)
      return String(v || "");
    const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${Number(m[3])} ${M[Number(m[2]) - 1] || ""} ${m[1]}`;
  }, "shortDay");
  const diverRows = (Array.isArray(snap.divers) ? snap.divers : []).map((d) => {
    const bits = [];
    if (d.level)
      bits.push(`<i class="lvl">${escHtml(d.level)}</i>`);
    if (d.org)
      bits.push(escHtml(d.org));
    if (d.dives)
      bits.push(escHtml(String(d.dives) === "1" ? "1 dive" : d.dives + " dives"));
    if (d.last)
      bits.push(`last dive ${escHtml(shortDay(d.last))}`);
    return `<div class="diver"><b>${escHtml(d.name)}</b>${bits.length ? `<span>${bits.join(' <i class="dot">\xB7</i> ')}</span>` : ""}</div>`;
  }).join("");
  const diversCard = diverRows ? `<div class="dh">DIVERS</div>${diverRows}` : "";
  const face = /* @__PURE__ */ __name((n, size) => {
    const big = size === "big";
    const r = big ? 15 : 11;
    const cx = big ? 16 : 12;
    const cy = big ? 16 : 12;
    const off = { 1: -5.2, 2: -2.6, 3: 0, 4: 2.6, 5: 5.2 }[n];
    const hw = big ? 6.4 : 4.6;
    const my = big ? 19.4 : 14.6;
    const k = big ? 1 : 0.72;
    const mouth = `M${(cx - hw).toFixed(2)},${my} Q${cx},${(my + off * k).toFixed(2)} ${(cx + hw).toFixed(2)},${my}`;
    const eye = big ? 1.5 : 1.1;
    const ex = big ? 4.6 : 3.4;
    const ey = big ? 11.6 : 8.8;
    return `<svg viewBox="0 0 ${cx * 2} ${cy * 2}" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" /><circle class="eye" cx="${cx - ex}" cy="${ey}" r="${eye}" /><circle class="eye" cx="${cx + ex}" cy="${ey}" r="${eye}" /><path d="${mouth}" /></svg>`;
  }, "face");
  // The ticket card stays English, always: that is his rule for the ticket on
  // screen, on paper and on WhatsApp. What follows the guest's language is the
  // page around it — the line under the centre's name, the rating card, and the
  // way to reach the centre — so an Egyptian guest is greeted in Arabic and a
  // German one in German, and the ticket itself still reads the same to
  // everyone who checks it at the boat.
  const L = {
    en: { sub: "Sea trip ticket", q: "How was your day?", thanks: "Thank you", withCentre: "Your rating is with the centre.", nice: "Nice! What made it good?", stood: "What stood out", comment: "Anything you want to tell us? (optional)", send: "Send", call: "Call the centre", wa: "WhatsApp the centre" },
    ar: { sub: "تذكرة رحلة بحرية", q: "يومك كان عامل إيه؟", thanks: "شكرًا", withCentre: "تقييمك وصل للسنتر.", nice: "حلو! إيه اللي عجبك؟", stood: "إيه اللي ميّزه", comment: "حاجة تحب تقولها؟ (اختياري)", send: "ابعت", call: "اتصل بالسنتر", wa: "واتساب السنتر" },
    de: { sub: "Ausflugsticket", q: "Wie war dein Tag?", thanks: "Danke", withCentre: "Deine Bewertung ist beim Zentrum.", nice: "Schön! Was war gut?", stood: "Was ist dir aufgefallen", comment: "Möchtest du uns etwas sagen? (optional)", send: "Senden", call: "Zentrum anrufen", wa: "WhatsApp ans Zentrum" },
    ru: { sub: "Билет на морскую прогулку", q: "Как прошёл день?", thanks: "Спасибо", withCentre: "Ваша оценка отправлена центру.", nice: "Отлично! Что понравилось?", stood: "Что запомнилось", comment: "Хотите что-то сказать? (необязательно)", send: "Отправить", call: "Позвонить в центр", wa: "WhatsApp центра" },
  };
  const LANG = Object.prototype.hasOwnProperty.call(L, String(snap.lang || "en")) ? String(snap.lang) : "en";
  const G = L[LANG];
  const RTL = LANG === "ar";
  const dir = RTL ? ' dir="rtl"' : "";
  // A guest holding a ticket with no way to ask a question calls the seller's
  // own mobile. The centre's own line is one tap away instead, and it is shown
  // only when the centre actually has one.
  const phoneDigits = String(snap.centrePhone || "").replace(/[^0-9+]/g, "");
  const waDigits = String(snap.centreWhatsApp || "").replace(/[^0-9]/g, "");
  const contactRow =
    phoneDigits || waDigits
      ? `<div class="card tk-contact"><b class="fb-q">${escHtml(snap.centreName || "")}</b>
      ${phoneDigits ? `<a class="tk-touch" href="tel:${escHtml(phoneDigits)}"${dir}>${escHtml(G.call)}</a>` : ""}
      ${waDigits ? `<a class="tk-touch" href="https://wa.me/${escHtml(waDigits)}" target="_blank" rel="noopener"${dir}>${escHtml(G.wa)}</a>` : ""}
    </div>`
      : "";
  const CATS = [["boat", "The boat"], ["guide", "The guide"], ["service", "The service"], ["food", "Food & drink"], ["clean", "Cleanliness"]];
  const CHIPS = ["Friendly crew", "Great food", "Clean boat", "Good value", "The reef", "On time"];
  const fbCard = !rating || !rating.open ? "" : rating.rated ? `<div class="card fb-card"><b class="fb-q"${dir}>${escHtml(G.thanks)}</b><span class="fb-sub"${dir}>${escHtml(G.withCentre)}</span></div>` : `<div class="card fb-card" id="fb">
    <b class="fb-q"${dir}>${escHtml(G.q)}</b>
    <span class="fb-sub">${escHtml(snap.boat || "")} \xB7 ${escHtml(snap.date || "")}</span>
    <div class="fb-faces" id="fb-faces">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="fb-face" data-score="${n}" aria-label="${n} of 5">${face(n, "big")}</button>`).join("")}</div>
    <div id="fb-more" hidden>
      <div class="fb-h"${dir}>${escHtml(G.nice)}</div>
      ${CATS.map(([k, label]) => `<div class="fb-row"><span>${label}</span><div class="fb-mini" data-cat="${k}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="fb-face sm" data-score="${n}" aria-label="${n} of 5">${face(n, "small")}</button>`).join("")}</div></div>`).join("")}
      <div class="fb-h"${dir}>${escHtml(G.stood)}</div>
      <div class="fb-chips" id="fb-chips">${CHIPS.map((c) => `<button type="button" class="fb-chip" data-chip="${escHtml(c)}">${escHtml(c)}</button>`).join("")}</div>
      <textarea id="fb-comment" class="fb-comment" rows="3" placeholder="${escHtml(G.comment)}"${dir}></textarea>
      <button type="button" class="fb-send" id="fb-send"${dir}>${escHtml(G.send)}</button>
      <div class="fb-err" id="fb-err"></div>
    </div>
  </div>`;
  const letter = (String(snap.centreName || "O").match(/[\p{L}\p{N}]/u) || ["O"])[0].toUpperCase();
  const mark = snap.logo ? `<img src="${escHtml(snap.logo)}" alt="">` : `<span class="mono" aria-hidden="true">${escHtml(letter)}</span>`;
  if (snap.cancelled === true) {
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Cancelled \u2014 ${escHtml(snap.serial || "Ticket")}</title>
<meta name="theme-color" content="#0b1a2b">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0b1a2b; color: #e8f1f8; min-height: 100vh;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 18px 16px env(safe-area-inset-bottom); display: flex; align-items: center; }
  .wrap { max-width: 460px; margin: 0 auto; width: 100%; position: relative; z-index: 2; }
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .top b { font-size: 18px; font-weight: 800; }
  .card { background: #10233b; border-radius: 18px; padding: 20px 16px; text-align: center; }
  .card b { display: block; font-size: 19px; margin-bottom: 6px; }
  .card span { display: block; color: #8fa8bd; font-size: 14px; }
  /* The sea is the foot of the page, not a layer over it: it sits after the
     last card in the flow, so it can never show through the gap between two
     cards and never covers a word. */
  .sea { position: relative; height: 150px; pointer-events: none; margin-top: 20px; }
  .sea svg { display: block; width: 100%; height: 100%; }
  .sea .w1 { fill: #10314f; } .sea .w2 { fill: #0e2b45; }
  .sea .hull { fill: #e9b94a; } .sea .mast { fill: #8fa8bd; } .sea .sail { fill: #e8f1f8; }
  .sea .fish { fill: #19c3d2; } .sea .tail { fill: #19c3d2; opacity: .85; } .sea .eye { fill: #0b1a2b; }
  /* Light motion, and only that: the waves drift a few pixels and the boat
     breathes, both on the compositor (transform only, no layout, no timers),
     so a weak connection and a cheap phone pay nothing for it. The words never
     move. A phone that asks for reduced motion gets the still page. */
  .sea { width: 100%; margin-left: 0; }
  .sea .w1 { animation: sea-drift 15s ease-in-out infinite alternate; }
  .sea .w2 { animation: sea-drift 21s ease-in-out infinite alternate-reverse; }
  .sea .boat { animation: sea-bob 6s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
  @keyframes sea-drift { from { transform: translateX(-10px); } to { transform: translateX(10px); } }
  @keyframes sea-bob { 0%, 100% { transform: translateY(0) rotate(-1.4deg); } 50% { transform: translateY(-4px) rotate(1.4deg); } }
  @media (prefers-reduced-motion: reduce) { .sea * { animation: none !important; } }
</style></head>
<body><div class="wrap">
  <div class="top"><div><b>${escHtml(snap.centreName || "Your centre")}</b></div></div>
  <div class="card">
    <b>This ticket is cancelled</b>
    <span>${escHtml(snap.serial || "")} \u2014 it is not valid for travel. Please speak to the centre if you think this is a mistake.</span>
  </div>
</div>
<div class="sea" aria-hidden="true"><svg viewBox="0 0 480 150" preserveAspectRatio="none">
  <path class="w1" d="M0,58 C60,38 120,78 180,58 C240,38 300,78 360,58 C420,38 460,62 480,54 L480,150 L0,150 Z"/>
  <path class="w2" d="M0,84 C70,64 140,104 210,84 C280,64 350,104 420,84 C450,75 468,82 480,78 L480,150 L0,150 Z"/>
  <g transform="translate(322,30)"><g class="boat"><path class="hull" d="M0,26 L64,26 L54,42 L10,42 Z"/><rect class="mast" x="30" y="2" width="3" height="24"/><path class="sail" d="M33,2 L33,24 L56,24 Z"/></g></g>
  <g transform="translate(120,88)"><path class="tail" d="M0,10 L-12,2 L-12,18 Z"/><ellipse class="fish" cx="16" cy="10" rx="16" ry="9"/><circle class="eye" cx="26" cy="7" r="2"/></g>
</svg></div>
</body></html>`;
  }
  const pax = Number(snap.pax || 0);
  const paxWord = snap.snorkel === true ? pax === 1 ? "guest" : "guests" : pax === 1 ? "diver" : "divers";
  const chips = [pax > 0 ? `<span class="chip">${pax} ${paxWord}</span>` : ""].filter(Boolean).join("");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${escHtml(snap.serial || "Ticket")} \u2014 ${escHtml(snap.centreName || "Ticket")}</title>
<meta name="theme-color" content="#0b1a2b">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b1a2b; color: #e8f1f8; min-height: 100vh;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 18px 16px env(safe-area-inset-bottom); }
  .wrap { max-width: 460px; margin: 0 auto; position: relative; z-index: 2; }
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .tk-head img, .top img { width: 48px; height: 48px; border-radius: 14px; object-fit: cover; background: #10233b; }
  .tk-head .mono, .top .mono { width: 48px; height: 48px; border-radius: 14px; background: #10233b; border: 1px solid #1d3a58;
    display: grid; place-items: center; font-weight: 800; font-size: 22px; color: #e9b94a; }
  .top b { display: block; font-size: 18px; font-weight: 800; }
  .top span.sub { display: block; font-size: 12.5px; color: #8fa8bd; }
  .card { background: #10233b; border-radius: 18px; padding: 16px; margin-bottom: 12px; }
  .serial { font: 600 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #8fa8bd; letter-spacing: .5px; }
  .guest { font-size: 22px; font-weight: 800; margin: 2px 0 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; }
  .chip { font-size: 12px; font-weight: 700; letter-spacing: .02em; padding: 4px 10px; border-radius: 999px;
    background: rgba(25, 195, 210, .14); color: #19c3d2; }
  .chip.sn { background: rgba(70, 211, 154, .14); color: #46d39a; }
  .chip.dv { background: rgba(25, 195, 210, .14); color: #19c3d2; }
  .row { display: flex; justify-content: space-between; gap: 14px; padding: 9px 0; border-bottom: 1px solid #1d3a58; }
  .row:last-child { border-bottom: 0; }
  .row span { color: #8fa8bd; font-size: 14px; }
  .row b { text-align: right; font-weight: 700; }
  .money { margin-top: 4px; }
  /* The same shape as the paper: serial and pill on one line, the name, the
     route between HRG and SEA with the trip word in amber, then the six facts
     in two columns. No site and no destination anywhere on the page. */
  .serialrow { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .serialrow .serial { margin: 0; }
  .serialrow .chips { margin: 0; }
  .route { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; margin: 14px 0 12px; }
  .rend b { display: block; font-size: 19px; font-weight: 800; letter-spacing: .5px; }
  .rend span { display: block; color: #8fa8bd; font-size: 12px; }
  .rend-b { text-align: right; }
  .rmid { display: flex; align-items: center; gap: 8px; }
  .rmid i { flex: 1 1 auto; border-top: 1px dotted #3d5f7d; }
  .rmid .rtype { color: #e9b94a; font-weight: 800; font-size: 15px; white-space: nowrap; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; }
  .grid2 .cell { min-width: 0; }
  .grid2 .cell span { display: block; color: #8fa8bd; font-size: 12.5px; }
  /* The date is one line on the ticket, and it stays one line here: a date that
     breaks in two reads as two facts. */
  .grid2 .cell b { display: block; font-weight: 700; font-size: 14px; white-space: nowrap; }
  /* One card, the ticket's own shape: a notch cut into both edges at every
     section break, the same cut-outs the paper and the picture have. The
     circles are the page's own colour, so they read as cut out of the card. */
  .tk { position: relative; background: #10233b; border-radius: 20px; margin-bottom: 14px; }
  .tk-head { display: flex; align-items: center; gap: 12px; padding: 18px 16px 16px; }
  .tk-who { flex: 1 1 auto; min-width: 0; }
  .tk-who b { display: block; font-size: 17px; font-weight: 800; }
  .tk-who .sub { display: block; color: #8fa8bd; font-size: 13px; margin-top: 2px; }
  .tk-sec { padding: 16px; }
  .sep { position: relative; height: 0; border-top: 1.5px dashed rgba(255, 255, 255, .12); }
  .sep::before, .sep::after {
    content: ''; position: absolute; top: -13px; width: 26px; height: 26px;
    border-radius: 50%; background: #0b1a2b;
  }
  .sep::before { left: -13px; }
  .sep::after { right: -13px; }
  /* Price, Paid and Balance across one row, the way the ticket draws them. */
  .money-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
  .money-row .fig span { display: block; color: #8fa8bd; font-size: 12.5px; }
  .money-row .fig b { display: block; font-weight: 800; font-size: 16px; margin-top: 3px; }
  .money-row .fig.c { text-align: center; }
  .money-row .fig.b { text-align: right; }
  .money-row .fig.due b { color: #e9b94a; }
  .tk-bar { background: #fff; border-radius: 10px; padding: 9px 11px; margin-top: 14px; }
  .grid2 { gap: 12px 14px; }
  .tk-bar svg { display: block; width: 100%; height: 46px; fill: #0b1220; }
  .tk-show { text-align: center; color: #8fa8bd; font-size: 12.5px; margin-top: 10px; }
  .dh { color: #8fa8bd; font-size: 11.5px; letter-spacing: 1.6px; font-weight: 700; margin-bottom: 6px; }
  .diver { padding: 9px 0; border-bottom: 1px solid #1d3a58; }
  .diver:last-child { border-bottom: 0; }
  .diver b { display: block; font-weight: 700; }
  .diver span { display: block; color: #8fa8bd; font-size: 12px; letter-spacing: -.15px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .diver .lvl { color: #e9b94a; font-style: normal; font-weight: 700; }
  .diver .dot { color: #5d7f97; font-style: normal; }
  /* The guest's rating. The faces are drawn, not emoji: a circle and a mouth
     whose curve is the score, so they render the same on every phone. */
  .fb-card { margin-top: 12px; }
  .fb-q { display: block; font-size: 19px; font-weight: 800; }
  .fb-sub { display: block; color: #8fa8bd; font-size: 13px; margin-top: 2px; }
  .fb-faces { display: flex; justify-content: space-between; gap: 6px; margin: 14px 0 4px; }
  .fb-face { background: none; border: 0; padding: 4px; line-height: 0; color: #3d5f7d; cursor: pointer; }
  .fb-face svg { width: 34px; height: 34px; }
  .fb-face svg circle, .fb-face svg path { fill: none; stroke: currentColor; stroke-width: 1.6; }
  .fb-face svg circle.eye { fill: currentColor; stroke: none; }
  .fb-face svg path { stroke-linecap: round; }
  .fb-face.on { color: #e9b94a; }
  .fb-face.sm { padding: 2px; }
  .fb-face.sm svg { width: 24px; height: 24px; }
  .fb-h { color: #8fa8bd; font-size: 13.5px; margin: 16px 0 8px; }
  .fb-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 0; }
  .fb-row > span { font-size: 14.5px; }
  .fb-mini { display: flex; gap: 2px; }
  .fb-chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .fb-chip { background: #10233b; color: #cfe0ee; border: 1px solid #1d3a58; border-radius: 999px; padding: 8px 14px; font: inherit; font-size: 14px; cursor: pointer; }
  .fb-chip.on { border-color: #e9b94a; color: #e9b94a; }
  .fb-comment { width: 100%; box-sizing: border-box; margin-top: 14px; background: #10233b; border: 1px solid #1d3a58; border-radius: 12px; color: #e8f1f8; font: inherit; font-size: 14.5px; padding: 12px; resize: vertical; }
  .fb-send { width: 100%; margin-top: 12px; background: #e9b94a; color: #12222e; border: 0; border-radius: 14px; padding: 15px; font: inherit; font-size: 16px; font-weight: 800; cursor: pointer; }
  .fb-send[disabled] { opacity: .6; }
  .fb-err { color: #ff7a6e; font-size: 13px; margin-top: 8px; min-height: 16px; }
  .mrow { display: flex; justify-content: space-between; padding: 7px 0; font-variant-numeric: tabular-nums; }
  .mrow span { color: #8fa8bd; font-size: 14px; }
  .mrow.due b { color: #e9b94a; }
  .foot { text-align: center; color: #5d7f97; font-size: 11.5px; margin-top: 18px; }
  /* The sea at the foot of the page: two waves, a small boat and a fish, drawn
     in the app's own colours. Decoration only, and it never covers the words:
     the body keeps a bottom padding taller than the band. */
  /* The sea is the foot of the page, not a layer over it: it sits after the
     last card in the flow, so it can never show through the gap between two
     cards and never covers a word. */
  .sea { position: relative; height: 150px; pointer-events: none; margin-top: 20px; }
  .sea svg { display: block; width: 100%; height: 100%; }
  .sea .w1 { fill: #10314f; }
  .sea .w2 { fill: #0e2b45; }
  .sea .hull { fill: #e9b94a; }
  .sea .mast { fill: #8fa8bd; }
  .sea .sail { fill: #e8f1f8; }
  .sea .fish { fill: #19c3d2; }
  .sea .tail { fill: #19c3d2; opacity: .85; }
  .sea .eye { fill: #0b1a2b; }
  /* Light motion, and only that: the waves drift a few pixels and the boat
     breathes, both on the compositor (transform only, no layout, no timers),
     so a weak connection and a cheap phone pay nothing for it. The words never
     move. A phone that asks for reduced motion gets the still page. */
  .sea { width: 100%; margin-left: 0; }
  .sea .w1 { animation: sea-drift 15s ease-in-out infinite alternate; }
  .sea .w2 { animation: sea-drift 21s ease-in-out infinite alternate-reverse; }
  .sea .boat { animation: sea-bob 6s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
  @keyframes sea-drift { from { transform: translateX(-10px); } to { transform: translateX(10px); } }
  @keyframes sea-bob { 0%, 100% { transform: translateY(0) rotate(-1.4deg); } 50% { transform: translateY(-4px) rotate(1.4deg); } }
  @media (prefers-reduced-motion: reduce) { .sea * { animation: none !important; } }
</style></head>
<body><div class="wrap">
  <div class="tk">
    <div class="tk-head">
      ${mark}
      <div class="tk-who"><b>${escHtml(snap.centreName || "Your ticket")}</b><span class="sub"${dir}>${escHtml(G.sub)}</span></div>
    </div>
    <div class="sep"></div>
    <div class="tk-sec">
      <div class="serialrow">
        <span class="serial">${escHtml(snap.serial || "")}</span>
        ${chips ? `<div class="chips">${chips}</div>` : ""}
      </div>
      <div class="guest">${escHtml(snap.guest || "")}</div>
      <div class="route">
        <div class="rend"><b>HRG</b><span>Hurghada</span></div>
        <div class="rmid"><i></i><b class="rtype">${snap.snorkel === true ? "Snorkel" : "Dive"}</b><i></i></div>
        <div class="rend rend-b"><b>SEA</b><span>Red Sea</span></div>
      </div>
      <div class="grid2">
        <div class="cell"><span>Boat</span><b>${escHtml(snap.boat || "\u2014")}</b></div>
        <div class="cell"><span>Date</span><b>${escHtml(snap.date || "\u2014")}</b></div>
        <div class="cell"><span>Time</span><b>${escHtml(guestTimeEn(snap.time) || "\u2014")}</b></div>
        <div class="cell"><span>Seller</span><b>${escHtml(snap.seller || "\u2014")}</b></div>
        <div class="cell"><span>Hotel</span><b>${escHtml(snap.hotel || "\u2014")}</b></div>
        <div class="cell"><span>Room</span><b>${escHtml(snap.room || "\u2014")}</b></div>
      </div>
    </div>
    ${diversCard ? `<div class="sep"></div><div class="tk-sec">${diversCard}</div>` : ""}
    <div class="sep"></div>
    <div class="tk-sec">
      ${money}
      ${snap.serial ? `<div class="tk-bar">${barcodeSvg(snap.serial)}</div>` : ""}
      <div class="tk-show">Show at boarding</div>
    </div>
  </div>
  ${contactRow}
  ${fbCard}
  <div class="foot">Octode</div>
</div>
<script>
(function () {
  var fb = document.getElementById('fb');
  if (!fb) return;
  var overall = 0, cats = {}, chips = [];
  var more = document.getElementById('fb-more');
  var faceRow = document.querySelectorAll('#fb-faces .fb-face');
  Array.prototype.forEach.call(faceRow, function (b) {
    b.onclick = function () {
      overall = Number(b.dataset.score);
      Array.prototype.forEach.call(faceRow, function (x) { x.classList.toggle('on', x === b); });
      more.hidden = false;
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll('.fb-mini'), function (row) {
    Array.prototype.forEach.call(row.querySelectorAll('.fb-face'), function (b) {
      b.onclick = function () {
        cats[row.dataset.cat] = Number(b.dataset.score);
        Array.prototype.forEach.call(row.querySelectorAll('.fb-face'), function (x) { x.classList.toggle('on', x === b); });
      };
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.fb-chip'), function (c) {
    c.onclick = function () {
      var v = c.dataset.chip, i = chips.indexOf(v);
      if (i >= 0) { chips.splice(i, 1); c.classList.remove('on'); }
      else { chips.push(v); c.classList.add('on'); }
    };
  });
  document.getElementById('fb-send').onclick = async function () {
    var btn = this, err = document.getElementById('fb-err');
    if (!overall) { err.textContent = 'Pick a face first.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      var res = await fetch('/v1/rating', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: location.pathname.split('/').pop(), overall: overall,
          boat: cats.boat || 0, guide: cats.guide || 0, service: cats.service || 0,
          food: cats.food || 0, clean: cats.clean || 0, chips: chips,
          comment: (document.getElementById('fb-comment') || {}).value || ''
        })
      });
      if (!res.ok) throw new Error('failed');
      fb.innerHTML = '<b class="fb-q">Thank you</b><span class="fb-sub">Your rating is with the centre.</span>';
    } catch (e) {
      btn.disabled = false;
      err.textContent = 'Could not send \u2014 try again.';
    }
  };
})();
<\/script>
<div class="sea" aria-hidden="true">
  <svg viewBox="0 0 480 150" preserveAspectRatio="none">
    <path class="w1" d="M0,58 C60,38 120,78 180,58 C240,38 300,78 360,58 C420,38 460,62 480,54 L480,150 L0,150 Z"/>
    <path class="w2" d="M0,84 C70,64 140,104 210,84 C280,64 350,104 420,84 C450,75 468,82 480,78 L480,150 L0,150 Z"/>
    <g transform="translate(322,30)"><g class="boat">
      <path class="hull" d="M0,26 L64,26 L54,42 L10,42 Z"/>
      <rect class="mast" x="30" y="2" width="3" height="24"/>
      <path class="sail" d="M33,2 L33,24 L56,24 Z"/>
    </g></g>
    <g transform="translate(120,88)">
      <path class="tail" d="M0,10 L-12,2 L-12,18 Z"/>
      <ellipse class="fish" cx="16" cy="10" rx="16" ry="9"/>
      <circle class="eye" cx="26" cy="7" r="2"/>
    </g>
  </svg>
</div>
</body></html>`;
}
__name(guestPageHtml, "guestPageHtml");
__name2(guestPageHtml, "guestPageHtml");
__name22(guestPageHtml, "guestPageHtml");
async function ratingsTable(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS ratings (token TEXT PRIMARY KEY, centre TEXT NOT NULL, serial TEXT NOT NULL, seller TEXT NOT NULL DEFAULT '', boat TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, overall INTEGER NOT NULL DEFAULT 0, boat_s INTEGER NOT NULL DEFAULT 0, guide_s INTEGER NOT NULL DEFAULT 0, service_s INTEGER NOT NULL DEFAULT 0, food_s INTEGER NOT NULL DEFAULT 0, clean_s INTEGER NOT NULL DEFAULT 0, chips TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL DEFAULT '', guest TEXT NOT NULL DEFAULT '')"
  ).run();
  try {
    await env.DB.prepare("ALTER TABLE ratings ADD COLUMN guest TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
  }
}
__name(ratingsTable, "ratingsTable");
function cairoClock() {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(/* @__PURE__ */ new Date());
    const get = /* @__PURE__ */ __name((t) => (parts.find((x) => x.type === t) || {}).value || "", "get");
    return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
  } catch (e) {
    const d = /* @__PURE__ */ new Date();
    return { day: d.toISOString().slice(0, 10), hour: d.getHours() };
  }
}
__name(cairoClock, "cairoClock");
function ratingOpen(day) {
  const now = cairoClock();
  if (!day)
    return false;
  if (day < now.day)
    return true;
  return day === now.day && now.hour >= 9;
}
__name(ratingOpen, "ratingOpen");
function scoreOf(v) {
  const n = Math.round(Number(v) || 0);
  return n >= 1 && n <= 5 ? n : 0;
}
__name(scoreOf, "scoreOf");
var RATING_CHIPS = ["Friendly crew", "Great food", "Clean boat", "Good value", "The reef", "On time"];
async function ratingPostRoute(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const token = String(body.token || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
    return cors(new Response("bad token", { status: 400 }));
  await guestTable(env);
  const row = await env.DB.prepare("SELECT snapshot, centre FROM guest_tickets WHERE token = ?").bind(token).first();
  if (!row)
    return cors(new Response("not found", { status: 404 }));
  let snap = {};
  try {
    snap = JSON.parse(row.snapshot) || {};
  } catch (e) {
    snap = {};
  }
  if (!ratingOpen(snap.tripDate))
    return cors(new Response(JSON.stringify({ error: "not yet" }), { status: 403, headers: { "content-type": "application/json" } }));
  const overall = scoreOf(body.overall);
  if (!overall)
    return cors(new Response(JSON.stringify({ error: "no score" }), { status: 400, headers: { "content-type": "application/json" } }));
  const chips = (Array.isArray(body.chips) ? body.chips : []).map((c) => cleanText(c, 40)).filter((c) => RATING_CHIPS.includes(c)).slice(0, 6);
  await ratingsTable(env);
  const res = await env.DB.prepare(
    "INSERT INTO ratings (token, centre, serial, guest, seller, boat, day, at, overall, boat_s, guide_s, service_s, food_s, clean_s, chips, comment) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(token) DO NOTHING"
  ).bind(
    token,
    cleanText(row.centre || "", 64),
    cleanText(snap.serial || "", 40),
    cleanText(snap.name || "", 80),
    cleanText(snap.seller || "", 60),
    cleanText(snap.boat || "", 80),
    cleanText(snap.tripDate || "", 10),
    (/* @__PURE__ */ new Date()).toISOString(),
    overall,
    scoreOf(body.boat),
    scoreOf(body.guide),
    scoreOf(body.service),
    scoreOf(body.food),
    scoreOf(body.clean),
    chips.join("|"),
    cleanText(body.comment, 600)
  ).run();
  const changed = Number(res && res.meta && res.meta.changes || 0);
  return cors(json({ ok: true, saved: changed > 0, already: changed === 0 }));
}
__name(ratingPostRoute, "ratingPostRoute");
async function ratingsListRoute(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  const auth = body.auth;
  if (!isHex64(centre) || !isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!row)
    return cors(new Response(JSON.stringify({ error: "centre_not_provisioned" }), { status: 409, headers: { "content-type": "application/json" } }));
  if (row.auth_hash !== await sha256Hex(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const who = await identify(env, centre, { token: body.accountKey, accountId: body.accountId });
  if (who.error || who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  await ratingsTable(env);
  const acct = await env.DB.prepare("SELECT name, role FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, who.accountId).first();
  const role = (who.role || acct && acct.role || "").toString();
  const seller = (acct && acct.name || "").toString();
  const scoped = role !== "manager" && role !== "owner";
  const q = scoped ? "SELECT token, serial, guest, seller, boat, day, at, overall, boat_s, guide_s, service_s, food_s, clean_s, chips, comment FROM ratings WHERE centre = ? AND seller = ? ORDER BY day DESC, at DESC LIMIT 500" : "SELECT token, serial, guest, seller, boat, day, at, overall, boat_s, guide_s, service_s, food_s, clean_s, chips, comment FROM ratings WHERE centre = ? ORDER BY day DESC, at DESC LIMIT 500";
  const stmt = env.DB.prepare(q);
  const { results } = await (scoped ? stmt.bind(centre, seller) : stmt.bind(centre)).all();
  return cors(json({ count: (results || []).length, scope: scoped ? "seller" : "centre", ratings: results || [] }));
}
__name(ratingsListRoute, "ratingsListRoute");
// A guest who opens an old link used to get a bare «not found» in plain text:
// no centre, no explanation, nothing to do next. The ticket page lives thirty
// days past the trip and a cancelled one thirty days past the cancellation, so
// an expired link is a normal thing, not an error — and it says so, in both
// languages the centre's guests speak, with what to do about it.
function expiredGuestPage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ticket link expired</title>
<style>
  html,body{margin:0;background:#06182c;color:#eaf4fb;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .wrap{max-width:520px;margin:0 auto;padding:28px 20px 40px}
  .card{background:#0c2438;border:1px solid #1c3a52;border-radius:16px;padding:20px;margin-bottom:14px}
  b{display:block;font-size:18px;margin-bottom:6px}
  span{color:#a9c2d4}
  .ar{direction:rtl;text-align:right}
</style></head><body><div class="wrap">
  <div class="card"><b>This ticket link has expired</b><span>The ticket itself is still with the centre that sent it. Ask them for a fresh link, or call them if you are travelling with them today.</span></div>
  <div class="card ar"><b>لينك التذكرة ده انتهت مدته</b><span>التذكرة نفسها لسه عند السنتر اللي بعتهالك. اطلب منه لينك جديد، أو كلّمه لو رايح معاه النهاردة.</span></div>
</div></body></html>`;
  return new Response(html, { status: 410, headers: { "content-type": "text/html; charset=utf-8" } });
}
__name(expiredGuestPage, "expiredGuestPage");
async function guestPageRoute(request, env) {
  const url = new URL(request.url);
  const token = url.pathname.slice(3);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
    return expiredGuestPage();
  let row = null;
  try {
    await guestTable(env);
    await pruneGuestTickets(env);
    row = await env.DB.prepare("SELECT snapshot FROM guest_tickets WHERE token = ?").bind(token).first();
  } catch (e) {
    row = null;
  }
  if (!row)
    return new Response('<!doctype html><meta charset=utf-8><title>Ticket</title><p style="font:16px system-ui;padding:24px;color:#8fa8bd;background:#0b1a2b;min-height:100vh;margin:0">This ticket link is not active. Ask the dive centre for your ticket.</p>', {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
    });
  let snap = {};
  try {
    snap = JSON.parse(row.snapshot) || {};
  } catch (e) {
    snap = {};
  }
  let rating = { open: false, rated: false };
  try {
    rating.open = ratingOpen(snap.tripDate);
    if (rating.open) {
      await ratingsTable(env);
      const had = await env.DB.prepare("SELECT overall FROM ratings WHERE token = ?").bind(token).first();
      rating.rated = !!had;
    }
  } catch (e) {
    rating = { open: false, rated: false };
  }
  return new Response(guestPageHtml(snap, rating), {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" }
  });
}
__name(guestPageRoute, "guestPageRoute");
__name2(guestPageRoute, "guestPageRoute");
__name22(guestPageRoute, "guestPageRoute");
function cors(res) {
  res.headers.set("access-control-allow-origin", "*");
  res.headers.set("access-control-allow-headers", "content-type");
  res.headers.set("access-control-allow-methods", "POST, OPTIONS");
  return res;
}
__name(cors, "cors");
__name2(cors, "cors");
__name22(cors, "cors");
async function readJson(request) {
  try {
    return await request.json();
  } catch (e) {
    return null;
  }
}
__name(readJson, "readJson");
__name2(readJson, "readJson");
__name22(readJson, "readJson");
function isHex64(s) {
  return typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
}
__name(isHex64, "isHex64");
__name2(isHex64, "isHex64");
__name22(isHex64, "isHex64");
async function sha256Hex(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
__name2(sha256Hex, "sha256Hex");
__name22(sha256Hex, "sha256Hex");
export {
  cloudflare_worker_default as default,
  guestPageHtml
};
//# sourceMappingURL=divebook.js.map
