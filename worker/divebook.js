var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.v3.js
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
var CONFIG_KINDS = ["list", "trip", "centre"];
// The licence server runs on its own worker. It is served from this host as
// well, so a phone never has to reach a workers.dev address: some networks
// block or reset that domain, and a licence check that never answers leaves a
// centre reading yesterday's date. Same paths, same answers, one hop.
var LICENCE_UPSTREAM = "https://divebook-licence.youssef-muhammed.workers.dev";
var LICENCE_PATHS = ["/v1/licence", "/v1/centre", "/v1/invite", "/v1/health", "/v1/admin"];
async function licenceProxy(request) {
  const u = new URL(request.url);
  const init = { method: request.method, headers: request.headers };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = request.body;
  const res = await fetch(LICENCE_UPSTREAM + u.pathname + u.search, init);
  const out = new Response(res.body, { status: res.status, headers: res.headers });
  out.headers.set("access-control-allow-origin", "*");
  return out;
}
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
      if (url.pathname === "/v1/brevo-hook" && request.method === "POST")
        return await brevoHookRoute(request, env);
      if (url.pathname === "/v1/rating" && request.method === "POST")
        return await ratingPostRoute(request, env);
      if (url.pathname === "/v1/ratings" && request.method === "POST")
        return await ratingsListRoute(request, env);
      if (url.pathname.startsWith("/t/") && request.method === "GET")
        return await guestPageRoute(request, env);
      return cors(new Response("not found", { status: 404 }));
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
  const centre = body.centre;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const auth = body.auth;
  if (!isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const authHash = await sha256Hex(auth);
  const tkey = "join:" + centre;
  const held = await throttleHeld(env, tkey);
  if (held)
    return tooManyTries(held);
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  // A centre the database has never heard of is not a wrong guess: it is a
  // centre whose first phone has not created its account yet, and the app's own
  // path for that is to ask the licence server and go into setup. Counting those
  // answers against the throttle locked a brand-new centre out of its own join
  // for a minute, then two, then up to half an hour — a manager setting up his
  // first phone, or a second one the same afternoon, met «the server is busy»
  // over a centre that was simply new. Only a real centre with the wrong auth is
  // a guess, and only that is throttled.
  if (!row) return cors(new Response("unauthorized", { status: 401 }));
  if (row.auth_hash !== authHash) {
    await throttleFail(env, tkey);
    return cors(new Response("unauthorized", { status: 401 }));
  }
  await throttleClear(env, tkey);
  const { results } = await env.DB.prepare(
    "SELECT id, name, role, active FROM accounts WHERE centre_id = ? ORDER BY created_at"
  ).bind(centre).all();
  return cors(json({ accounts: (results || []).map((a) => ({ id: a.id, name: a.name, role: a.role, active: a.active !== 0 })) }));
}
__name(joinRoute, "joinRoute");
__name2(joinRoute, "joinRoute");
var schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady)
    return;
  try {
    await env.DB.prepare("ALTER TABLE records ADD COLUMN server_at TEXT").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS centre_serial (centre_id TEXT NOT NULL, day TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (centre_id, day))"
    ).run();
  } catch (e) {
  }
  // One row per account that has been tried, and one per centre for the
  // centre key at join. A four-digit PIN is ten thousand tries; five free
  // attempts and then a wait that doubles is the whole defence.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS auth_throttle (key TEXT PRIMARY KEY, fails INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_at TEXT)"
    ).run();
  } catch (e) {
  }
  // One row per letter the server has agreed to send. The app refuses a second
  // tap on its own, but the app is not the only way in: a retried request, a
  // second phone on the same ticket, or a build that predates the guard all
  // arrive here as an ordinary letter. This is the row that makes the second
  // one a refusal instead of a second letter to the guest.
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_once (key TEXT PRIMARY KEY, at TEXT NOT NULL)").run();
  } catch (e) {
  }
  // The one value that lets a phone ask "is this still his PIN?" without the
  // PIN ever leaving the phone: PBKDF2 of the PIN and the account id.
  try {
    await env.DB.prepare("ALTER TABLE accounts ADD COLUMN pinv TEXT").run();
  } catch (e) {
  }
  // One row per letter the service accepted, so a bounce or a complaint can be
  // traced back to the centre that caused it: the service reports on the
  // message id, and the centre is only known here.
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_log (message_id TEXT PRIMARY KEY, centre TEXT NOT NULL, at TEXT NOT NULL)").run();
  } catch (e) {
  }
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS mail_events (centre TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, message_id TEXT)").run();
  } catch (e) {
  }
  // What the licence server last said about this centre, so a batch of changes
  // does not cost a question every time. Ten minutes is short enough that a
  // suspension bites the same morning.
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS licence_gate (centre TEXT PRIMARY KEY, state TEXT NOT NULL DEFAULT '', paid_until TEXT NOT NULL DEFAULT '', checked_at TEXT NOT NULL DEFAULT '')").run();
  } catch (e) {
  }
  schemaReady = true;
}
__name(ensureSchema, "ensureSchema");
__name2(ensureSchema, "ensureSchema");
// The licence, judged on the server as well as on the phone. A phone can be
// modified; the gate cannot. It refuses only what his own rule refuses: a
// centre he suspended, and a centre past twenty days after its paid date. The
// ten days of grace and the twenty-day window where the seller keeps recording
// are allowed through, because refusing those would lose a paying centre's work.
// One minute, not ten: a centre he switches off at nine must stop taking
// writes by nine-oh-one, and the check is one small request from a worker that
// is already writing to this database.
const GATE_CACHE_MINUTES = 1;
const GATE_STOP_DAYS = 20;
async function licenceGate(env, centre) {
  try {
    const cached = await env.DB.prepare("SELECT state, paid_until, checked_at FROM licence_gate WHERE centre = ?").bind(centre).first();
    if (cached && cached.checked_at && Date.now() - Date.parse(cached.checked_at) < GATE_CACHE_MINUTES * 60 * 1000) {
      return gateVerdict(cached.state, cached.paid_until);
    }
    const base = String(env.LICENCE_URL || "");
    const key = String(env.LICENCE_LOOKUP_KEY || "");
    if (!base || !key)
      return null; // the gate is not switched on in this deployment
    let state = "";
    let paidUntil = "";
    try {
      // A worker cannot fetch another worker on the same zone (Cloudflare
      // answers 1042), so the call goes through a service binding when the
      // deployment has one, and falls back to a plain fetch when it does not.
      const target = "https://licence.internal/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre;
      const res = env.LICENCE ? await env.LICENCE.fetch(target) : await fetch(base.replace(/\/$/, "") + "/v1/licence-by-sync?k=" + encodeURIComponent(key) + "&sync=" + centre);
      if (res.ok) {
        const row = await res.json();
        // A centre the owner deleted answers «suspended» with a flag: the
        // refusal says «deleted», because that is what happened and it is what
        // a log line and a support call have to be able to tell apart.
        state = row && row.deleted ? "deleted" : String((row && row.state) || "");
        paidUntil = String((row && row.paidUntil) || "");
      } else if (res.status === 404) {
        // The licence server has never heard of this centre. A centre that was
        // never written up keeps working (his rule: a paying centre's morning is
        // never stopped by paperwork). A centre he deleted answers «suspended»
        // from the tombstone and never reaches this line.
        state = "";
        paidUntil = "";
      } else {
        // No answer is not a refusal, but it is written down so a broken
        // lookup can be seen instead of guessed at.
        await env.DB.prepare("INSERT INTO licence_gate (centre, state, paid_until, checked_at) VALUES (?, ?, '', ?) ON CONFLICT(centre) DO UPDATE SET state=excluded.state, checked_at=excluded.checked_at").bind(centre, "http:" + res.status, new Date().toISOString()).run().catch(() => null);
        return null;
      }
    } catch (e) {
      return null;
    }
    await env.DB.prepare("INSERT INTO licence_gate (centre, state, paid_until, checked_at) VALUES (?, ?, ?, ?) ON CONFLICT(centre) DO UPDATE SET state=excluded.state, paid_until=excluded.paid_until, checked_at=excluded.checked_at").bind(centre, state, paidUntil, new Date().toISOString()).run().catch(() => null);
    return gateVerdict(state, paidUntil);
  } catch (e) {
    return null;
  }
}
__name(licenceGate, "licenceGate");

function gateVerdict(state, paidUntil) {
  if (String(state) === "deleted")
    return { stop: true, why: "deleted" };
  if (String(state) === "suspended")
    return { stop: true, why: "suspended" };
  const paid = Date.parse(String(paidUntil || ""));
  if (Number.isFinite(paid) && Date.now() > paid + GATE_STOP_DAYS * 24 * 60 * 60 * 1000)
    return { stop: true, why: "expired" };
  return { stop: false };
}
__name(gateVerdict, "gateVerdict");

// The same refusal for every endpoint that writes on a centre's behalf. Sync
// was the only one that asked, so a suspended centre could still publish a
// guest page, send a letter and take a serial number.
async function licenceRefusal(env, centre) {
  const gate = await licenceGate(env, centre);
  if (gate && gate.stop) {
    return cors(new Response(JSON.stringify({ error: "licence stopped", why: gate.why }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  return null;
}
__name(licenceRefusal, "licenceRefusal");

async function syncRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { centre, since, sinceSeq, changes } = body;
  // The cursor is a pair, not a number. Every record written in one request
  // shares one seq, so `seq > cursor` cannot say "the rest of that batch": a
  // response cut at the 1000 boundary left rows below the cut unreachable
  // forever. An id beside the seq makes the boundary exact.
  const sinceId = typeof body.sinceId === "string" && body.sinceId ? body.sinceId : null;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  if (changes != null && !Array.isArray(changes))
    return cors(new Response("changes must be an array", { status: 400 }));
  if (since != null && typeof since !== "string")
    return cors(new Response("since must be a string", { status: 400 }));
  if (sinceSeq != null && (typeof sinceSeq !== "number" || !Number.isFinite(sinceSeq) || sinceSeq < 0))
    return cors(new Response("sinceSeq must be a number", { status: 400 }));
  const who = await identify(env, centre, body);
  if (who.error)
    return authError(who);
  // The server's own check of the subscription, before anything is written. A
  // read is always allowed: a phone that cannot read loses what it already has.
  if (Array.isArray(changes) && changes.length) {
    const gate = await licenceGate(env, centre);
    if (gate && gate.stop)
      return cors(new Response(JSON.stringify({ error: "licence stopped", why: gate.why }), { status: 403, headers: { "content-type": "application/json" } }));
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const writes = [];
  for (const c of changes || []) {
    if (!c || typeof c.id !== "string")
      continue;
    const kind = String(c.kind || "booking");
    if (!who.canWrite(kind))
      continue;
    const owner = CONFIG_KINDS.includes(kind) ? null : who.role === "seller" ? who.accountId : c.ownerId || who.accountId || null;
    writes.push({ c, kind, owner });
  }
  if (writes.length) {
    const seenSeq = typeof sinceSeq === "number" ? sinceSeq : null;
    const bump = /* @__PURE__ */ __name(() => env.DB.prepare("INSERT INTO centre_seq (centre_id, seq) VALUES (?, 1) ON CONFLICT DO UPDATE SET seq = seq + 1").bind(centre), "bump");
    const stmts = [bump()];
    for (const { c, kind, owner } of writes) {
      const guard = seenSeq === null ? "" : " AND (records.seq <= ? OR records.owner_id = ?)";
      const binds = [centre, c.id, kind, c.updatedAt, c.deleted ? 1 : 0, c.iv || null, c.ct || null, owner, centre, now, who.role];
      if (seenSeq !== null) {
        binds.push(seenSeq, who.accountId);
      }
      stmts.push(
        env.DB.prepare(
          `INSERT INTO records (centre_id, id, kind, updated_at, deleted, iv, ct, owner_id, seq, server_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT seq FROM centre_seq WHERE centre_id = ?), ?)
           ON CONFLICT (centre_id, id) DO UPDATE SET kind=excluded.kind, updated_at=excluded.updated_at,
             deleted=excluded.deleted, iv=excluded.iv, ct=excluded.ct, owner_id=excluded.owner_id, seq=excluded.seq,
             server_at=excluded.server_at
           WHERE (records.owner_id IS NULL OR records.owner_id = excluded.owner_id OR ? = 'manager')${guard}`
        ).bind(...binds)
      );
    }
    const results2 = await env.DB.batch(stmts);
    const lost = [];
    for (let i = 0; i < writes.length; i++) {
      const res = results2[i + 1];
      const changed = res && res.meta && typeof res.meta.changes === "number" ? res.meta.changes : 1;
      if (!changed)
        lost.push(writes[i]);
    }
    if (lost.length) {
      const extra = [bump()];
      const stamp = Date.now();
      for (const { c, kind } of lost) {
        extra.push(
          env.DB.prepare(
            `INSERT INTO records (centre_id, id, kind, updated_at, deleted, iv, ct, owner_id, seq, server_at)
             VALUES (?, ?, 'conflict', ?, 0, ?, ?, NULL, (SELECT seq FROM centre_seq WHERE centre_id = ?), ?)
             ON CONFLICT (centre_id, id) DO NOTHING`
          ).bind(centre, "conflict:" + c.id + ":" + stamp, c.updatedAt, c.iv || null, c.ct || null, centre, now)
        );
      }
      await env.DB.batch(extra);
    }
  }
  const configList = CONFIG_KINDS.map((k) => `'${k}'`).join(",");
  const cols = "id, kind, updated_at, deleted, iv, ct, owner_id, seq, centre_id";
  const bySeq = typeof sinceSeq === "number";
  const seller = who.role === "seller";
  const ownFilter = seller ? ` AND (owner_id = ? OR kind IN (${configList}))` : "";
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
  }
  else if (!bySeq) {
    const top = await env.DB.prepare("SELECT seq FROM centre_seq WHERE centre_id = ?").bind(centre).first();
    cursor = top && typeof top.seq === "number" ? top.seq : null;
  }
  return cors(
    json({
      now,
      role: who.role || "centre",
      cursor,
      cursorId,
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
async function serialRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { centre } = body;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const day = typeof body.day === "string" ? body.day.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
    return cors(new Response("day must be YYYY-MM-DD", { status: 400 }));
  const size = Number(body.size);
  if (!Number.isInteger(size) || size < 1 || size > 50)
    return cors(new Response("size must be an integer 1..50", { status: 400 }));
  const floorRaw = body.floor == null ? 0 : Number(body.floor);
  if (!Number.isInteger(floorRaw) || floorRaw < 0 || floorRaw > 1e9)
    return cors(new Response("floor must be an integer", { status: 400 }));
  const who = await identify(env, centre, body);
  if (who.error)
    return authError(who);
  // A number that will be printed on a ticket belongs to a centre that may
  // still sell: a suspended or deleted one is refused here.
  const stoppedSerial = await licenceRefusal(env, centre);
  if (stoppedSerial) return stoppedSerial;
  const alloc = /* @__PURE__ */ __name(() => env.DB.prepare(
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

// Mail goes out as the centre, never as the account that holds the key. The
// provider only lets a verified address be the sender, so the centre's own
// address has to be verified there before a single letter leaves: until it is,
// this route refuses and the app says so. Nothing falls back to another
// address, because a guest reading the reply-to would answer the wrong shop.
var senderCache = { at: 0, list: null };

async function brevoSenders(env) {
  if (senderCache.list && Date.now() - senderCache.at < 600000)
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
  const list = ((data && data.senders) || [])
    .filter((s) => s && s.email && s.active !== false)
    .map((s) => ({ email: String(s.email).trim().toLowerCase(), name: String(s.name || "").trim() }));
  senderCache = { at: Date.now(), list };
  return { list };
}
__name(brevoSenders, "brevoSenders");

function badRequest(message) {
  return cors(new Response(JSON.stringify({ error: message }), { status: 400, headers: { "content-type": "application/json" } }));
}
__name(badRequest, "badRequest");

function isEmail(s) {
  return typeof s === "string" && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}
__name(isEmail, "isEmail");

// A centre that has been broken into should not be able to use us as a way to
// post thousands of letters. Two hundred an hour is far past a busy shop and
// far short of a problem.
async function mailBudget(env, centre) {
  const hour = new Date().toISOString().slice(0, 13);
  const key = "mail:" + centre + ":" + hour;
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO auth_throttle (key, fails, locked_until, last_at) VALUES (?, 1, NULL, ?) ON CONFLICT(key) DO UPDATE SET fails = auth_throttle.fails + 1, last_at = ?"
  ).bind(key, now, now).run();
  const row = await env.DB.prepare("SELECT fails FROM auth_throttle WHERE key = ?").bind(key).first();
  const used = row ? Number(row.fails) || 0 : 1;
  return { used, ok: used <= 200 };
}
__name(mailBudget, "mailBudget");

// How long a letter counts as already sent. Long enough to swallow a double tap,
// a retry and a second phone sending the same ticket; short enough that a seller
// told the guest did not get it can send it again while the guest is still there.
const MAIL_ONCE_MS = 10 * 60 * 1000;

// What makes two letters the same letter: the centre, the booking, the guest and
// the subject, which carries the ticket's serial. A resend of the same ticket is
// the same letter; another ticket is another one.
async function mailOnceKey(centre, booking, to, subject) {
  return sha256Hex([centre, booking || "", to, subject].join("|"));
}
__name(mailOnceKey, "mailOnceKey");
__name2(mailOnceKey, "mailOnceKey");

// Claim first, then send. Two requests that arrive together cannot both read
// "not sent" and both go out: the INSERT OR IGNORE is the decision, and only the
// request that changed the row goes on to send. A claim whose letter failed is
// given back, so a refusal is never the reason a guest goes without.
async function claimMailOnce(env, key, now) {
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO mail_once (key, at) VALUES (?, ?)").bind(key, now).run();
  const changes = ins && ins.meta && typeof ins.meta.changes === "number" ? ins.meta.changes : typeof (ins && ins.changes) === "number" ? ins.changes : 1;
  if (changes > 0) return { ok: true };
  const row = await env.DB.prepare("SELECT at FROM mail_once WHERE key = ?").bind(key).first();
  const at = row && row.at ? Date.parse(row.at) : 0;
  if (at && Date.now() - at < MAIL_ONCE_MS) return { ok: false, at: row.at };
  await env.DB.prepare("UPDATE mail_once SET at = ? WHERE key = ?").bind(now, key).run();
  return { ok: true };
}
__name(claimMailOnce, "claimMailOnce");
__name2(claimMailOnce, "claimMailOnce");

async function releaseMailOnce(env, key) {
  try {
    await env.DB.prepare("DELETE FROM mail_once WHERE key = ?").bind(key).run();
  } catch (e) {
  }
}
__name(releaseMailOnce, "releaseMailOnce");
__name2(releaseMailOnce, "releaseMailOnce");

// A cancelled ticket's page is kept for one month and then goes by itself: long
// enough that a guest who opens his link on the way home still sees the plain
// truth, short enough that the centre's guest list does not sit on the public
// internet for ever. Live tickets are never touched.
const CANCELLED_PAGE_DAYS = 30;
async function pruneGuestTickets(env) {
  try {
    const cutoff = new Date(Date.now() - CANCELLED_PAGE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "DELETE FROM guest_tickets WHERE updated_at < ? AND snapshot LIKE '%\"cancelled\":true%'"
    ).bind(cutoff).run();
  } catch (e) {
  }
}
__name(pruneGuestTickets, "pruneGuestTickets");

async function pruneMailOnce(env) {
  try {
    await env.DB.prepare("DELETE FROM mail_once WHERE at < ?").bind(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).run();
  } catch (e) {
  }
}
__name(pruneMailOnce, "pruneMailOnce");
__name2(pruneMailOnce, "pruneMailOnce");

// Who the letter comes from. One place, so the payload and the check that
// guards it can never disagree about the address.
const MAIL_SENDER_EMAIL = "tickets@tickets-mail.octode.net";
const MAIL_SENDER_NAME = "Octode Tickets";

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
  // A letter is sent by a person, not by a centre secret: a centre that this
  // very request created, or a caller with no account of its own, is refused.
  // Without this the endpoint is an open relay for anyone with two random
  // values: mail from his verified domain, on his quota, to anybody.
  if (who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  // A stopped centre does not send letters on his domain either.
  const stoppedMail = await licenceRefusal(env, centre);
  if (stoppedMail) return stoppedMail;
  // The guard: a centre whose letters bounce or get marked as spam stops
  // sending by itself, before it can damage the address every other centre
  // sends from. Three complaints, or a bounce rate over five percent in the
  // last seven days. Nothing else about the letter changes.
  const stopped = await mailStopped(env, centre);
  if (stopped)
    return cors(new Response(JSON.stringify({ error: "mail stopped for this centre", why: stopped.why, count: stopped.count }), { status: 403, headers: { "content-type": "application/json" } }));
  const to = typeof body.to === "string" ? body.to.trim() : "";
  const replyTo = typeof body.replyTo === "string" ? body.replyTo.trim().toLowerCase() : "";
  const fromName = typeof body.fromName === "string" ? body.fromName.trim().slice(0, 120) : "";
  const subject = typeof body.subject === "string" ? body.subject.trim().slice(0, 200) : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 20000) : "";
  const html = typeof body.html === "string" ? body.html.slice(0, 40000) : "";
  // One picture, the ticket. The guest gets a ticket he can show, not a note
  // saying he has one. Anything bigger than a few megabytes is not a ticket and
  // is refused rather than passed on.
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
  // The provider is the authority on which addresses may send: a key without
  // permission to list senders is not a reason to refuse, because the send
  // itself will be refused if the address is not verified there. The list is
  // only a shortcut that turns that refusal into a plain answer.
  const senders = await brevoSenders(env);
  if (senders.list && !senders.list.some((s) => s.email === MAIL_SENDER_EMAIL))
    return cors(new Response(JSON.stringify({ error: "sender not verified", sender: MAIL_SENDER_EMAIL }), { status: 409, headers: { "content-type": "application/json" } }));
  const budget = await mailBudget(env, centre);
  if (!budget.ok)
    return tooManyTries(3600);
  // One letter per ticket. The claim is taken before the send and given back if
  // the send fails.
  const booking = typeof body.booking === "string" ? body.booking.slice(0, 120) : "";
  const onceKey = await mailOnceKey(centre, booking, to, subject);
  const claimed = await claimMailOnce(env, onceKey, new Date().toISOString());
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
      replyTo: { email: replyTo, name: fromName || undefined },
      to: [{ email: to }],
      subject,
      textContent: text,
      ...(html ? { htmlContent: html } : {}),
      ...(attachment ? { attachment: [attachment] } : {})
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
    const why = String((data && data.message) || "");
    if (res.status === 400 && /sender/i.test(why)) {
      return cors(new Response(JSON.stringify({ error: "sender not verified", sender: MAIL_SENDER_EMAIL, detail: why.slice(0, 200) }), { status: 409, headers: { "content-type": "application/json" } }));
    }
    return cors(new Response(JSON.stringify({ error: "mail rejected", providerStatus: res.status, detail: why.slice(0, 200) }), { status: 502, headers: { "content-type": "application/json" } }));
  }
  await pruneMailOnce(env);
  const messageId = (data && data.messageId) || null;
  // Kept so a bounce or a complaint can be traced to the centre that sent it.
  if (messageId) {
    try {
      await env.DB.prepare("INSERT INTO mail_log (message_id, centre, at) VALUES (?, ?, ?)").bind(String(messageId), centre, new Date().toISOString()).run();
    } catch (e) {
    }
  }
  return cors(json({ ok: true, messageId }));
}
__name(mailRoute, "mailRoute");
__name2(mailRoute, "mailRoute");
// The manager can change a seller's PIN from the manager's own phone. Nothing
// used to tell that seller's phone, so the old PIN kept opening the app on his
// device: the copy on the phone was the only judge. A phone that is online asks
// here first. The PIN never leaves the phone; the phone sends the verifier it
// already computes for that PIN, and the server answers yes or no.
// How bad a centre's sending has been in the last week. Complaints trip on
// their own count; a bounce rate needs enough letters behind it to mean
// something, so it is only judged from twenty sends in the window.
const MAIL_WINDOW_DAYS = 7;
const MAIL_SPAM_LIMIT = 3;
const MAIL_BOUNCE_RATE = 0.05;
const MAIL_RATE_MIN_SENDS = 20;
async function mailStopped(env, centre) {
  try {
    const since = new Date(Date.now() - MAIL_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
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

// The mail service calls this on every bounce and every spam complaint. The
// service knows the message id and nothing else about us, so the id is what
// ties the event back to the centre that sent the letter.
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
    // Brevo's own names: a complaint is "complaint" on the marketing side and
    // "spam" on the transactional one; a bounce is "hard_bounce" or
    // "soft_bounce". Both spellings of each are read, because a hook that
    // silently ignores the real name is worse than no hook.
    const kind = raw.includes("complaint") || raw.includes("spam")
      ? "spam"
      : raw.includes("bounce") || raw.includes("blocked")
        ? "bounce"
        : raw.includes("delivered") || raw.includes("opened") || raw.includes("click") || raw.includes("request")
          ? "ok"
          : "";
    if (!kind || kind === "ok")
      continue;
    const messageId = String(ev["message-id"] || ev.messageId || ev["MessageId"] || "");
    if (!messageId)
      continue;
    const row = await env.DB.prepare("SELECT centre FROM mail_log WHERE message_id = ?").bind(messageId).first();
    if (!row || !row.centre)
      continue;
    await env.DB.prepare("INSERT INTO mail_events (centre, kind, at, message_id) VALUES (?, ?, ?, ?)").bind(row.centre, kind, new Date().toISOString(), messageId).run();
    stored += 1;
    // The moment a centre crosses the line, one alert row is written: that is
    // what the owner's side watches, so nobody has to go looking for it.
    const trip = await mailStopped(env, row.centre);
    if (trip) {
      const recent = await env.DB.prepare("SELECT count(*) n FROM mail_events WHERE centre = ? AND kind = 'alert' AND at >= ?").bind(row.centre, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()).first();
      if (!Number(recent && recent.n)) {
        await env.DB.prepare("INSERT INTO mail_events (centre, kind, at, message_id) VALUES (?, 'alert', ?, ?)").bind(row.centre, new Date().toISOString(), messageId).run();
      }
    }
  }
  return cors(json({ ok: true, stored }));
}
__name(brevoHookRoute, "brevoHookRoute");

async function pinCheckRoute(request, env) {
  await ensureSchema(env);
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  const auth = body.auth;
  if (!isHex64(auth))
    return cors(new Response("unauthorized", { status: 401 }));
  const accountId = typeof body.accountId === "string" ? body.accountId.slice(0, 80) : "";
  const pinv = typeof body.pinv === "string" ? body.pinv.toLowerCase() : "";
  if (!accountId || !/^[0-9a-f]{64}$/.test(pinv))
    return cors(new Response("bad request", { status: 400 }));
  const tkey = "pincheck:" + centre + ":" + accountId;
  const held = await throttleHeld(env, tkey);
  if (held)
    return tooManyTries(held);
  const authHash = await sha256Hex(auth);
  const c = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!c || c.auth_hash !== authHash) {
    await throttleFail(env, tkey);
    return cors(new Response("unauthorized", { status: 401 }));
  }
  const row = await env.DB.prepare("SELECT pinv FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, accountId).first();
  if (!row || !row.pinv)
    return cors(json({ match: false, known: false }));
  const match = String(row.pinv).toLowerCase() === pinv;
  if (match)
    await throttleClear(env, tkey);
  else
    await throttleFail(env, tkey);
  return cors(json({ match }));
}
__name(pinCheckRoute, "pinCheckRoute");
async function accountsRoute(request, env) {
  const body = await readJson(request);
  if (!body)
    return cors(new Response("bad json", { status: 400 }));
  const { centre, accounts } = body;
  if (!isHex64(centre))
    return cors(new Response("unauthorized", { status: 401 }));
  if (accounts != null && !Array.isArray(accounts))
    return cors(new Response("accounts must be an array", { status: 400 }));
  const who = await repairCheck(env, centre, body) || await identify(env, centre, body, { create: true });
  if (who.error)
    return authError(who);
  const bootstrap = who.role === "centre" && who.bootstrap;
  const repair = who.role === "centre" && who.repair;
  if (who.role !== "manager" && !bootstrap && !repair)
    return cors(new Response("forbidden", { status: 403 }));
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const stmts = [];
  for (const a of accounts || []) {
    if (!a || typeof a.id !== "string" || !a.verifier)
      continue;
    // Every seat the app can create has to exist here. The accountant was added
    // to the app and skipped here in silence, so his phone presented an account
    // the server had never heard of and every sync answered 401.
    if (!["manager", "assistant", "seller", "accountant"].includes(a.role))
      continue;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO accounts (centre_id, id, name, role, verifier, pinv, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (centre_id, id) DO UPDATE SET name=excluded.name, role=excluded.role,
           verifier=excluded.verifier, pinv=COALESCE(excluded.pinv, accounts.pinv),
           active=excluded.active`
      ).bind(centre, a.id, String(a.name || ""), a.role, String(a.verifier), typeof a.pinv === "string" && /^[0-9a-f]{64}$/.test(a.pinv) ? a.pinv : null, a.active === false ? 0 : 1, now)
    );
  }
  if (stmts.length)
    await env.DB.batch(stmts);
  if (repair)
    await env.DB.prepare("UPDATE centres SET verifiers_sealed = 1 WHERE id = ?").bind(centre).run();
  const { results } = await env.DB.prepare(
    "SELECT id, name, role, active, created_at FROM accounts WHERE centre_id = ? ORDER BY created_at"
  ).bind(centre).all();
  return cors(json({ now, accounts: results || [] }));
}
__name(accountsRoute, "accountsRoute");
__name2(accountsRoute, "accountsRoute");
// Five wrong tries are free — a man who mistypes his own PIN on a wet boat is
// not an attacker. From the fifth the account waits: a minute, then two, four,
// and so on, never more than half an hour. A right PIN clears the row, so a
// shop that had a bad morning is not carrying the wait into the afternoon.
var THROTTLE_FREE = 5;
var THROTTLE_BASE = 60;
var THROTTLE_MAX = 1800;

function throttleSeconds(fails) {
  return Math.min(THROTTLE_BASE * Math.pow(2, Math.max(0, fails - THROTTLE_FREE)), THROTTLE_MAX);
}

async function throttleHeld(env, key) {
  const row = await env.DB.prepare("SELECT locked_until FROM auth_throttle WHERE key = ?").bind(key).first();
  if (!row || !row.locked_until)
    return 0;
  const until = Date.parse(row.locked_until);
  if (!Number.isFinite(until))
    return 0;
  const left = Math.ceil((until - Date.now()) / 1000);
  return left > 0 ? left : 0;
}
__name(throttleHeld, "throttleHeld");

async function throttleFail(env, key) {
  const now = new Date().toISOString();
  const row = await env.DB.prepare("SELECT fails FROM auth_throttle WHERE key = ?").bind(key).first();
  const fails = (row ? Number(row.fails) || 0 : 0) + 1;
  const wait = fails >= THROTTLE_FREE ? throttleSeconds(fails) : 0;
  const lockedUntil = wait ? new Date(Date.now() + wait * 1000).toISOString() : null;
  await env.DB.prepare(
    "INSERT INTO auth_throttle (key, fails, locked_until, last_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET fails = ?, locked_until = ?, last_at = ?"
  ).bind(key, fails, lockedUntil, now, fails, lockedUntil, now).run();
  return wait;
}
__name(throttleFail, "throttleFail");

async function throttleClear(env, key) {
  await env.DB.prepare("DELETE FROM auth_throttle WHERE key = ?").bind(key).run();
}
__name(throttleClear, "throttleClear");

// A 429 that says how long to wait, in the header a browser already understands
// and in the body for the app to read out loud.
function tooManyTries(seconds) {
  const res = json({ error: "too many tries", retryAfter: seconds });
  res.headers.set("retry-after", String(seconds));
  return cors(new Response(res.body, { status: 429, headers: res.headers }));
}
__name(tooManyTries, "tooManyTries");

function authError(who) {
  if (who.status === 429)
    return tooManyTries(who.retryAfter || THROTTLE_BASE);
  return cors(new Response(who.error, { status: who.status }));
}
__name(authError, "authError");

async function identify(env, centre, body, opts = {}) {
  // The throttle reads a table, and this is the first thing on this path that
  // touches the database: without the schema the first wrong PIN is a 500
  // instead of a 401, and a 500 is not a refusal.
  await ensureSchema(env);
  const token = body && body.token;
  const allowCreate = opts && opts.create === true;
  const fresh = await bootstrapCheck(env, centre, body, allowCreate);
  if (fresh)
    return fresh;
  if (isHex64(token)) {
    const verifier = await sha256Hex(token);
    const accountId = typeof body.accountId === "string" ? body.accountId : null;
    // The wait is checked before the PIN is looked at, so a locked account
    // answers the same way whether the guess was right or wrong: the guess is
    // never told it was right.
    const tkey = "pin:" + centre + ":" + (accountId || "any");
    const held = await throttleHeld(env, tkey);
    if (held)
      return { error: "too many tries", status: 429, retryAfter: held };
    const row = accountId ? await env.DB.prepare("SELECT id, role, active, verifier FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, accountId).first() : await env.DB.prepare("SELECT id, role, active, verifier FROM accounts WHERE centre_id = ? AND verifier = ?").bind(centre, verifier).first();
    if (!row) {
      await throttleFail(env, tkey);
      return { error: "unauthorized", status: 401 };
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
          return kind === "formprint";
        if (role === "seller")
          return !CONFIG_KINDS.includes(kind) && kind !== "account";
        // The accountant reconciles the cash: the day close and the log line
        // that says who changed what. He writes no ticket, no price, no account.
        if (role === "accountant")
          return kind === "dayclose" || kind === "log";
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
      return { error: "unauthorized", status: 401 };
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
async function bootstrapCheck(env, centre, body, allowCreate = false) {
  const auth = body && body.auth;
  if (!isHex64(auth))
    return null;
  const authHash = await sha256Hex(auth);
  const existing = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (existing && existing.auth_hash !== authHash)
    return { error: "unauthorized", status: 401 };
  // A centre row is created by the accounts endpoint only: that is the one call
  // a brand-new centre's own phone has to make before anything else exists.
  // Everywhere else a centre that does not exist is simply not authorised, which
  // is what stops a stranger's two made-up values from becoming a centre, a
  // mailbox and a public page.
  if (!existing && !allowCreate)
    return null;
  const anyAccount = await env.DB.prepare("SELECT id FROM accounts WHERE centre_id = ? LIMIT 1").bind(centre).first();
  if (anyAccount)
    return null;
  const recoveryHash = typeof body.recovery === "string" && body.recovery.length >= 16 ? await sha256Hex(body.recovery) : null;
  if (!existing) {
    await env.DB.prepare("INSERT INTO centres (id, auth_hash, created_at, recovery_hash) VALUES (?, ?, ?, ?)").bind(centre, authHash, (/* @__PURE__ */ new Date()).toISOString(), recoveryHash).run();
  } else if (recoveryHash) {
    await env.DB.prepare("UPDATE centres SET recovery_hash = COALESCE(recovery_hash, ?) WHERE id = ?").bind(recoveryHash, centre).run();
  }
  return { role: "centre", accountId: null, bootstrap: true, canWrite: () => true };
}
__name(bootstrapCheck, "bootstrapCheck");
__name2(bootstrapCheck, "bootstrapCheck");
function json(obj) {
  return new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } });
}
__name(json, "json");
__name2(json, "json");
// A guest's own ticket, behind a random link. The QR on the paper carries this
// address, so a tourist points his own camera at it and reads his ticket with no
// app and no login. The token is the only key: it is 32 random bytes, it is not
// the serial and not the booking id, and nothing lists it.
async function guestTable(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS guest_tickets (token TEXT PRIMARY KEY, centre TEXT NOT NULL, snapshot TEXT NOT NULL, updated_at TEXT NOT NULL)"
  ).run();
}
function cleanText(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max || 80);
}
function cleanLogo(v) {
  const s2 = String(v == null ? "" : v).trim();
  if (/^https:\/\/[^\s"'<>]{1,400}$/.test(s2)) return s2;
  // The app stores the centre's logo on the phone as a data URL, so that is what
  // arrives here. A picture, and only a picture: anything else is dropped, and
  // so is anything too big to sit in a page a guest opens on a boat.
  if (/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(s2) && s2.length <= 200000) return s2;
  return "";
}
async function guestTicketRoute(request, env) {
  const body = await readJson(request);
  if (!body) return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  const auth = body.auth;
  if (!isHex64(centre) || !isHex64(auth)) return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!row || row.auth_hash !== (await sha256Hex(auth))) return cors(new Response("unauthorized", { status: 401 }));
  // Same rule as the letter: a page is published by a person who has signed in.
  // The account key travels with the request and is checked against the centre's
  // own accounts, so a centre secret on its own no longer puts a page on his
  // domain.
  const who = await identify(env, centre, { token: body.accountKey, accountId: body.accountId });
  if (who.error || who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  // A guest page is a write: a stopped or deleted centre publishes nothing new.
  const stoppedPage = await licenceRefusal(env, centre);
  if (stoppedPage) return stoppedPage;
  const token = String(body.token || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return cors(new Response("bad token", { status: 400 }));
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
    ).bind(token, centre, JSON.stringify(gone), new Date().toISOString()).run();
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
    // feedback card opens at one in the afternoon on that day and not before.
    tripDate: /^\d{4}-\d{2}-\d{2}$/.test(String(t.tripDate || "")) ? String(t.tripDate) : "",
    // The divers on the ticket, in the seller's order: a name and what the
    // centre knows about his diving. Never a certificate number and never the
    // kit, and a snorkel ticket carries none of this at all.
    divers: Array.isArray(t.divers)
      ? t.divers.slice(0, 12).map((d) => ({
          name: cleanText(d && d.name, 60),
          level: cleanText(d && d.level, 40),
          org: cleanText(d && d.org, 20),
          last: cleanText(d && d.last, 20)
        })).filter((d) => d.name)
      : []
  };
  await guestTable(env);
  await env.DB.prepare(
    "INSERT INTO guest_tickets (token, centre, snapshot, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(token) DO UPDATE SET snapshot = excluded.snapshot, updated_at = excluded.updated_at"
  ).bind(token, centre, JSON.stringify(snap), new Date().toISOString()).run();
  return cors(json({ ok: true, url: "https://divebook.youssef-muhammed.workers.dev/t/" + token }));
}
__name(guestTicketRoute, "guestTicketRoute");
__name2(guestTicketRoute, "guestTicketRoute");

// The money on the guest's page, in one place: his answer switches it.
var GUEST_SHOW_MONEY = true;

function escHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
__name(escHtml, "escHtml");
export function guestPageHtml(snap, rating = null) {
  // The money is its own card now, not a tail on the trip card: the three
  // figures are what the guest checks at the desk, and the balance is the one
  // that wears the amber.
  const money = GUEST_SHOW_MONEY
    ? `<div class="card money-card">
      <div class="mrow"><span>Price</span><b>${escHtml(snap.price || "—")}</b></div>
      <div class="mrow"><span>Paid</span><b>${escHtml(snap.paid || "—")}</b></div>
      <div class="mrow due"><span>Balance</span><b>${escHtml(snap.balance || "—")}</b></div>
    </div>`
    : "";
  // The divers card: one row per diver, the level in amber, then the
  // organisation and the last dive. A snorkel ticket has no such card.
  // «3 Nov 2026», not «3 November 2026»: the line has to hold on one line at
  // 390 wide, and the short month is the difference between a line that fits and
  // a name that ends in an ellipsis.
  const shortDay = (v) => {
    const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(v || "");
    const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${Number(m[3])} ${M[Number(m[2]) - 1] || ""} ${m[1]}`;
  };
  const diverRows = (Array.isArray(snap.divers) ? snap.divers : []).map((d) => {
    const bits = [];
    if (d.level) bits.push(`<i class="lvl">${escHtml(d.level)}</i>`);
    if (d.org) bits.push(escHtml(d.org));
    if (d.last) bits.push(`last dive ${escHtml(shortDay(d.last))}`);
    return `<div class="diver"><b>${escHtml(d.name)}</b>${bits.length ? `<span>${bits.join(' <i class="dot">\u00b7</i> ')}</span>` : ""}</div>`;
  }).join("");
  const diversCard = diverRows ? `<div class="card divers-card"><div class="dh">DIVERS</div>${diverRows}</div>` : "";
  // The guest's own rating. It is in the page only from one in the afternoon on
  // the trip day, and once it is sent the form never comes back: the same card
  // says thank you and stays that way.
  const face = (n, size) => {
    const big = size === "big";
    const r = big ? 15 : 11;
    const cx = big ? 16 : 12;
    const cy = big ? 16 : 12;
    // The mouth is the score: five positions from a frown to a smile, drawn as
    // a curve whose middle sits below its ends for a smile and above them for a
    // frown. Two eyes make it a face rather than a dial.
    const off = { 1: -5.2, 2: -2.6, 3: 0, 4: 2.6, 5: 5.2 }[n];
    const hw = big ? 6.4 : 4.6;
    const my = big ? 19.4 : 14.6;
    const k = big ? 1 : 0.72;
    const mouth = `M${(cx - hw).toFixed(2)},${my} Q${cx},${(my + off * k).toFixed(2)} ${(cx + hw).toFixed(2)},${my}`;
    const eye = big ? 1.5 : 1.1;
    const ex = big ? 4.6 : 3.4;
    const ey = big ? 11.6 : 8.8;
    return `<svg viewBox="0 0 ${cx * 2} ${cy * 2}" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" /><circle class="eye" cx="${cx - ex}" cy="${ey}" r="${eye}" /><circle class="eye" cx="${cx + ex}" cy="${ey}" r="${eye}" /><path d="${mouth}" /></svg>`;
  };
  const CATS = [["boat", "The boat"], ["guide", "The guide"], ["service", "The service"], ["food", "Food & drink"], ["clean", "Cleanliness"]];
  const CHIPS = ["Friendly crew", "Great food", "Clean boat", "Good value", "The reef", "On time"];
  const fbCard = !rating || !rating.open
    ? ""
    : rating.rated
      ? `<div class="card fb-card"><b class="fb-q">Thank you</b><span class="fb-sub">Your rating is with the centre.</span></div>`
      : `<div class="card fb-card" id="fb">
    <b class="fb-q">How was your day?</b>
    <span class="fb-sub">${escHtml(snap.boat || "")} \u00b7 ${escHtml(snap.date || "")}</span>
    <div class="fb-faces" id="fb-faces">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="fb-face" data-score="${n}" aria-label="${n} of 5">${face(n, "big")}</button>`).join("")}</div>
    <div id="fb-more" hidden>
      <div class="fb-h">Nice! What made it good?</div>
      ${CATS.map(([k, label]) => `<div class="fb-row"><span>${label}</span><div class="fb-mini" data-cat="${k}">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="fb-face sm" data-score="${n}" aria-label="${n} of 5">${face(n, "small")}</button>`).join("")}</div></div>`).join("")}
      <div class="fb-h">What stood out</div>
      <div class="fb-chips" id="fb-chips">${CHIPS.map((c) => `<button type="button" class="fb-chip" data-chip="${escHtml(c)}">${escHtml(c)}</button>`).join("")}</div>
      <textarea id="fb-comment" class="fb-comment" rows="3" placeholder="Anything you want to tell us? (optional)"></textarea>
      <button type="button" class="fb-send" id="fb-send">Send</button>
      <div class="fb-err" id="fb-err"></div>
    </div>
  </div>`;
  // The centre's own mark and name head the page. A centre with no logo gets the
  // first letter of its name in the app's own frame, never an empty square.
  const letter = (String(snap.centreName || "O").match(/[\p{L}\p{N}]/u) || ["O"])[0].toUpperCase();
  const mark = snap.logo
    ? `<img src="${escHtml(snap.logo)}" alt="">`
    : `<span class="mono" aria-hidden="true">${escHtml(letter)}</span>`;
  // A cancelled ticket keeps its link but nothing else: the guest's name, hotel
  // and room are gone from the page the moment it is cancelled, and what is left
  // says plainly that the ticket is not valid.
  if (snap.cancelled === true) {
    return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>Cancelled — ${escHtml(snap.serial || "Ticket")}</title>
<meta name="theme-color" content="#0b1a2b">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0b1a2b; color: #e8f1f8; min-height: 100vh;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 18px 16px calc(190px + env(safe-area-inset-bottom)); display: flex; align-items: center; }
  .wrap { max-width: 460px; margin: 0 auto; width: 100%; position: relative; z-index: 2; }
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .top b { font-size: 18px; font-weight: 800; }
  .card { background: #10233b; border-radius: 18px; padding: 20px 16px; text-align: center; }
  .card b { display: block; font-size: 19px; margin-bottom: 6px; }
  .card span { display: block; color: #8fa8bd; font-size: 14px; }
  .sea { position: fixed; left: 0; right: 0; bottom: 0; height: 150px; pointer-events: none; z-index: 1; }
  .sea svg { display: block; width: 100%; height: 100%; }
  .sea .w1 { fill: #10314f; } .sea .w2 { fill: #0e2b45; }
  .sea .hull { fill: #e9b94a; } .sea .mast { fill: #8fa8bd; } .sea .sail { fill: #e8f1f8; }
  .sea .fish { fill: #19c3d2; } .sea .tail { fill: #19c3d2; opacity: .85; } .sea .eye { fill: #0b1a2b; }
  /* Light motion, and only that: the waves drift a few pixels and the boat
     breathes, both on the compositor (transform only, no layout, no timers),
     so a weak connection and a cheap phone pay nothing for it. The words never
     move. A phone that asks for reduced motion gets the still page. */
  .sea { width: calc(100% + 24px); margin-left: -12px; }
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
    <span>${escHtml(snap.serial || "")} — it is not valid for travel. Please speak to the centre if you think this is a mistake.</span>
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
  // Who is on the ticket, and what they are doing on the water. Older tickets
  // were published before this was written, so both fall back to nothing rather
  // than to a guess.
  const pax = Number(snap.pax || 0);
  // The party word follows the trip: a dive ticket carries divers, a snorkel
  // ticket carries guests, and one of either is written in the singular.
  const paxWord = snap.snorkel === true ? (pax === 1 ? "guest" : "guests") : (pax === 1 ? "diver" : "divers");
  const chips = [
    pax > 0 ? `<span class="chip">${pax} ${paxWord}</span>` : "",
    snap.snorkel === true ? `<span class="chip sn">Snorkel</span>` : snap.snorkel === false ? `<span class="chip dv">Dive</span>` : "",
  ].filter(Boolean).join("");
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${escHtml(snap.serial || "Ticket")} — ${escHtml(snap.centreName || "Ticket")}</title>
<meta name="theme-color" content="#0b1a2b">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b1a2b; color: #e8f1f8; min-height: 100vh;
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    padding: 18px 16px calc(190px + env(safe-area-inset-bottom)); }
  .wrap { max-width: 460px; margin: 0 auto; position: relative; z-index: 2; }
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .top img { width: 48px; height: 48px; border-radius: 14px; object-fit: cover; background: #10233b; }
  .top .mono { width: 48px; height: 48px; border-radius: 14px; background: #10233b; border: 1px solid #1d3a58;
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
  .grid2 .cell span { display: block; color: #8fa8bd; font-size: 12.5px; }
  .grid2 .cell b { display: block; font-weight: 700; font-size: 14.5px; }
  .money-card { margin-top: 12px; }
  .money-card .mrow { padding: 8px 0; }
  .money-card .mrow + .mrow { border-top: 1px solid #1d3a58; }
  .divers-card { margin-top: 12px; }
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
  .sea { position: fixed; left: 0; right: 0; bottom: 0; height: 150px; pointer-events: none; z-index: 1; }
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
  .sea { width: calc(100% + 24px); margin-left: -12px; }
  .sea .w1 { animation: sea-drift 15s ease-in-out infinite alternate; }
  .sea .w2 { animation: sea-drift 21s ease-in-out infinite alternate-reverse; }
  .sea .boat { animation: sea-bob 6s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100%; }
  @keyframes sea-drift { from { transform: translateX(-10px); } to { transform: translateX(10px); } }
  @keyframes sea-bob { 0%, 100% { transform: translateY(0) rotate(-1.4deg); } 50% { transform: translateY(-4px) rotate(1.4deg); } }
  @media (prefers-reduced-motion: reduce) { .sea * { animation: none !important; } }
</style></head>
<body><div class="wrap">
  <div class="top">
    ${mark}
    <div><b>${escHtml(snap.centreName || "Your ticket")}</b><span class="sub">Sea trip ticket</span></div>
  </div>
  <div class="card">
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
      <div class="cell"><span>Boat</span><b>${escHtml(snap.boat || "—")}</b></div>
      <div class="cell"><span>Date</span><b>${escHtml(snap.date || "—")}</b></div>
      <div class="cell"><span>Time</span><b>${escHtml(snap.time || "—")}</b></div>
      <div class="cell"><span>Seller</span><b>${escHtml(snap.seller || "—")}</b></div>
      <div class="cell"><span>Hotel</span><b>${escHtml(snap.hotel || "—")}</b></div>
      <div class="cell"><span>Room</span><b>${escHtml(snap.room || "—")}</b></div>
    </div>
  </div>
  ${money}
  ${diversCard}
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
</script>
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

// --- the guest's rating ---------------------------------------------------
// One row per ticket, and the ticket's own token is the key: a second
// submission from the same page hits the primary key and changes nothing. The
// guest is not signed in, so the token is the only credential there is, and it
// is the same token that opened the page.
async function ratingsTable(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS ratings (token TEXT PRIMARY KEY, centre TEXT NOT NULL, serial TEXT NOT NULL, seller TEXT NOT NULL DEFAULT '', boat TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, overall INTEGER NOT NULL DEFAULT 0, boat_s INTEGER NOT NULL DEFAULT 0, guide_s INTEGER NOT NULL DEFAULT 0, service_s INTEGER NOT NULL DEFAULT 0, food_s INTEGER NOT NULL DEFAULT 0, clean_s INTEGER NOT NULL DEFAULT 0, chips TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL DEFAULT ', guest TEXT NOT NULL DEFAULT '')"
  ).run();
  // A table made before the guest name was kept gets the column here, so a
  // rating already stored is not lost and the list can show who wrote it.
  try {
    await env.DB.prepare("ALTER TABLE ratings ADD COLUMN guest TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
  }
}
function cairoClock() {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false }).formatToParts(new Date());
    const get = (t) => (parts.find((x) => x.type === t) || {}).value || "";
    return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
  } catch (e) {
    const d = new Date();
    return { day: d.toISOString().slice(0, 10), hour: d.getHours() };
  }
}
// The card is on the page from one in the afternoon on the trip day, in the
// centre's own time. Before that it is not in the page at all.
function ratingOpen(day) {
  const now = cairoClock();
  if (!day) return false;
  if (day < now.day) return true;
  return day === now.day && now.hour >= 13;
}
function scoreOf(v) {
  const n = Math.round(Number(v) || 0);
  return n >= 1 && n <= 5 ? n : 0;
}
const RATING_CHIPS = ["Friendly crew", "Great food", "Clean boat", "Good value", "The reef", "On time"];
async function ratingPostRoute(request, env) {
  const body = await readJson(request);
  if (!body) return cors(new Response("bad json", { status: 400 }));
  const token = String(body.token || "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return cors(new Response("bad token", { status: 400 }));
  await guestTable(env);
  const row = await env.DB.prepare("SELECT snapshot, centre FROM guest_tickets WHERE token = ?").bind(token).first();
  if (!row) return cors(new Response("not found", { status: 404 }));
  let snap = {};
  try {
    snap = JSON.parse(row.snapshot) || {};
  } catch (e) {
    snap = {};
  }
  if (!ratingOpen(snap.tripDate)) return cors(new Response(JSON.stringify({ error: "not yet" }), { status: 403, headers: { "content-type": "application/json" } }));
  const overall = scoreOf(body.overall);
  if (!overall) return cors(new Response(JSON.stringify({ error: "no score" }), { status: 400, headers: { "content-type": "application/json" } }));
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
    new Date().toISOString(),
    overall,
    scoreOf(body.boat),
    scoreOf(body.guide),
    scoreOf(body.service),
    scoreOf(body.food),
    scoreOf(body.clean),
    chips.join("|"),
    cleanText(body.comment, 600)
  ).run();
  const changed = Number((res && res.meta && res.meta.changes) || 0);
  return cors(json({ ok: true, saved: changed > 0, already: changed === 0 }));
}
async function ratingsListRoute(request, env) {
  const body = await readJson(request);
  if (!body) return cors(new Response("bad json", { status: 400 }));
  const centre = body.centre;
  const auth = body.auth;
  if (!isHex64(centre) || !isHex64(auth)) return cors(new Response("unauthorized", { status: 401 }));
  const row = await env.DB.prepare("SELECT auth_hash FROM centres WHERE id = ?").bind(centre).first();
  if (!row || row.auth_hash !== (await sha256Hex(auth))) return cors(new Response("unauthorized", { status: 401 }));
  const who = await identify(env, centre, { token: body.accountKey, accountId: body.accountId });
  if (who.error || who.bootstrap || !who.accountId)
    return cors(new Response(JSON.stringify({ error: "a signed-in account is required" }), { status: 403, headers: { "content-type": "application/json" } }));
  await ratingsTable(env);
  // A seller reads the ratings written on his own tickets and nothing else: the
  // filter is here, on the server, so a phone that asks for everything still
  // gets only his. The manager and the owner read the centre's.
  const acct = await env.DB.prepare("SELECT name, role FROM accounts WHERE centre_id = ? AND id = ?").bind(centre, who.accountId).first();
  const role = (who.role || (acct && acct.role) || "").toString();
  const seller = ((acct && acct.name) || "").toString();
  const scoped = role !== "manager" && role !== "owner";
  const q = scoped
    ? "SELECT token, serial, guest, seller, boat, day, at, overall, boat_s, guide_s, service_s, food_s, clean_s, chips, comment FROM ratings WHERE centre = ? AND seller = ? ORDER BY day DESC, at DESC LIMIT 500"
    : "SELECT token, serial, guest, seller, boat, day, at, overall, boat_s, guide_s, service_s, food_s, clean_s, chips, comment FROM ratings WHERE centre = ? ORDER BY day DESC, at DESC LIMIT 500";
  const stmt = env.DB.prepare(q);
  const { results } = await (scoped ? stmt.bind(centre, seller) : stmt.bind(centre)).all();
  return cors(json({ count: (results || []).length, scope: scoped ? "seller" : "centre", ratings: results || [] }));
}
async function guestPageRoute(request, env) {
  const url = new URL(request.url);
  const token = url.pathname.slice(3);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
    return new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  let row = null;
  try {
    await guestTable(env);
    await pruneGuestTickets(env);
    row = await env.DB.prepare("SELECT snapshot FROM guest_tickets WHERE token = ?").bind(token).first();
  } catch (e) {
    row = null;
  }
  if (!row)
    return new Response("<!doctype html><meta charset=utf-8><title>Ticket</title><p style=\"font:16px system-ui;padding:24px;color:#8fa8bd;background:#0b1a2b;min-height:100vh;margin:0\">This ticket link is not active. Ask the dive centre for your ticket.</p>", {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }
    });
  let snap = {};
  try {
    snap = JSON.parse(row.snapshot) || {};
  } catch (e) {
    snap = {};
  }
  // The rating card's own state: open from one in the afternoon on the trip day,
  // and never again once it is sent.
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

function cors(res) {
  res.headers.set("access-control-allow-origin", "*");
  res.headers.set("access-control-allow-headers", "content-type");
  res.headers.set("access-control-allow-methods", "POST, OPTIONS");
  return res;
}
__name(cors, "cors");
__name2(cors, "cors");
async function readJson(request) {
  try {
    return await request.json();
  } catch (e) {
    return null;
  }
}
__name(readJson, "readJson");
__name2(readJson, "readJson");
function isHex64(s) {
  return typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
}
__name(isHex64, "isHex64");
__name2(isHex64, "isHex64");
async function sha256Hex(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(sha256Hex, "sha256Hex");
__name2(sha256Hex, "sha256Hex");
export {
  cloudflare_worker_default as default
};
//# sourceMappingURL=worker.v3.js.map
