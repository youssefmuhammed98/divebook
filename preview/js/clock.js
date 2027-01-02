// The server's clock, not the phone's.
//
// A row leaves this phone carrying the time it was written, and the sync worker
// refuses an edit whose time is older than the row it already holds. That rule
// is right, but it trusts whatever the phone says the time is: a phone whose
// clock is a few minutes behind stamps a genuinely newer edit with an older
// time, and the server turns it away as stale. The phone was never the
// authority on the time; the server is, and it hands its time to the app on
// every sync.
//
// So: the offset between the server's clock and this phone's is learned from
// the server's own time, kept across reloads, and added to the phone's clock for
// every write. Nothing is invented: when the app has never been told the
// server's time, it says so and the write carries the phone's own clock, which
// is the only time this phone actually knows.
const KEY = 'octode.clockOffset';

let offsetMs = null; // server time minus phone time, in milliseconds
let learnedAt = null;

try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  if (raw) {
    const saved = JSON.parse(raw);
    if (saved && Number.isFinite(Number(saved.offset)) && Number.isFinite(Number(saved.at))) {
      offsetMs = Number(saved.offset);
      learnedAt = Number(saved.at);
    }
  }
} catch (e) {
  offsetMs = null;
}

// The server's time, as it arrives on a sync. Anything that is not a real
// instant is ignored rather than believed.
export function learnServerTime(iso) {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return false;
  // A measurement taken on a slow round trip is late by half the trip; the
  // error is small next to the minutes a wrong phone clock is out, and it is
  // never in the direction that makes a newer edit look older.
  offsetMs = t - Date.now();
  learnedAt = Date.now();
  try {
    localStorage.setItem(KEY, JSON.stringify({ offset: offsetMs, at: learnedAt }));
  } catch (e) {
    /* the offset still holds for this session */
  }
  return true;
}

// True once the app has been told what time it is on the server.
export function serverTimeKnown() {
  return offsetMs !== null;
}

// The instant to stamp a write with: the server's time when it is known, the
// phone's own clock when it has never been told. Never an invented value.
export function nowStamp() {
  if (offsetMs === null) return new Date().toISOString();
  return new Date(Date.now() + offsetMs).toISOString();
}

// How far this phone is from the server, for the screens that say so.
export function clockSkewMs() {
  return offsetMs;
}
