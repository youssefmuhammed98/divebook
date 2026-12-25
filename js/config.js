// Address of the sync server. Set this once when the app is deployed so a new
// device only needs the centre code; it can still be overridden in settings.
export const DEFAULT_SYNC_URL = 'https://divebook.youssef-muhammed.workers.dev';

// Licence server. Empty means the gate is not switched on: the app behaves
// exactly as it does today. A build that turns the gate on sets this address.
//
// It is empty on purpose, and it stays empty until the licence service can
// issue a licence to a centre. The gate was switched on while the licence table
// was still empty, and a centre the server does not know is answered 404, which
// the app reads as «no licence» and refuses every write — a new booking, an
// edit, a cancel, a collection, a refund. A build that will not take a booking
// is worse than one with no gate at all.
//
// Everything behind the gate is still here and still tested: licence-core.js
// decides, licence.js caches and speaks to the server, and licenceLock() guards
// the writes. Turning it back on is this one value, once there is a licence for
// his own centre to test against.
export const LICENCE_URL = '';
