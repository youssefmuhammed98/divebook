// Address of the sync server. Set this once when the app is deployed so a new
// device only needs the centre code; it can still be overridden in settings.
export const DEFAULT_SYNC_URL = 'https://divebook.youssef-muhammed.workers.dev';

// Licence server. Empty means the gate is not switched on: the app behaves
// exactly as it does today. A build that turns the gate on sets this address.
// Staging address, kept here so switching the gate on later is one value:
// export const LICENCE_URL = 'https://divebook-licence.youssef-muhammed.workers.dev';
export const LICENCE_URL = '';
