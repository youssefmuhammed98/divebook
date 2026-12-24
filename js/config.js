// Address of the sync server. Set this once when the app is deployed so a new
// device only needs the centre code; it can still be overridden in settings.
export const DEFAULT_SYNC_URL = 'https://divebook.youssef-muhammed.workers.dev';

// Web Push: the public half of the VAPID key pair. The private half lives in
// the sync server's environment and never in this file or this repo. A phone
// hands this key to the browser when it subscribes, so the server's pushes can
// be proved to come from this app.
export const VAPID_PUBLIC = 'BDaPsnlTxLcw4DRYoJGytbqS9yGqRhc_5lPsBLSLa_Z5-oSUSmbWA9IgbXV7EJWOX7RR2ylFxKGR2yQg4Jcp0vA';

// Licence server. Empty means the gate is not switched on: the app behaves
// exactly as it does today. A build that turns the gate on sets this address.
// Staging address, kept here so switching the gate on later is one value:
export const LICENCE_URL = 'https://divebook-licence.youssef-muhammed.workers.dev';
