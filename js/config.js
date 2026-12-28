// Address of the sync server. Set this once when the app is deployed so a new
// device only needs the centre code; it can still be overridden in settings.
// The sync address is the product's own domain, not the maker's: a centre opens
// its settings and reads a company address there, never a person's name. The
// old workers.dev address keeps serving forever, so a phone that still holds it
// is not left behind.
export const DEFAULT_SYNC_URL = 'https://sync.octode.net';
// The address the app used before the move. A phone that saved exactly this one
// adopts the new default; a phone that typed an address of its own keeps it.
export const LEGACY_SYNC_URL = 'https://divebook.youssef-muhammed.workers.dev';

// Licence server. Empty means the gate is not switched on: the app behaves
// exactly as it does today. A build that turns the gate on sets this address.
//
// Switched on 25 Dec 2026, with a licence in the table to test against: the
// gate was on before while the licence table was empty, and a centre the server
// does not know is answered 404, which the app reads as «no licence» and refuses
// every write — a new booking, an edit, a cancel, a collection, a refund. That
// build would have refused bookings at the door.
//
// Before turning it on again after any change here, check the table has a row
// for the centre you are testing with: GET /v1/licence?centre=<id> must answer
// 200, not 404.
// Served from the product's own host, not from workers.dev: some networks block
// or reset the workers.dev domain, and a licence check that never answers leaves
// a centre reading yesterday's date. sync.octode.net proxies the licence paths
// to the licence worker, and the old workers.dev address still answers for a
// phone that is running a build from before this change.
export const LICENCE_URL = 'https://sync.octode.net';
