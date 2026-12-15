// The centre's nine boats, in the order he sent them.
//
// Each boat carries the Arabic name he uses and the English name that goes with
// it. Everywhere a boat is shown or printed the two travel together, Arabic
// first: "اسكوبا وولد (Scubaworld)". A printed field that cannot hold both drops
// the bracket rather than shrinking the type, which the print code does by
// measuring the line after layout.

export const BOATS = [
  { name: 'Scubaworld' },
  { name: 'Mr. O' },
  { name: 'Blue Diamond' },
  { name: 'Scubaworld Diver' },
  { name: 'Black Eye' },
  { name: 'Makadi Explorer' },
  { name: 'Scubaworld 1' },
  { name: 'Scubaworld 2' },
  { name: 'Scubaworld 5' },
];

// Lookups cover the seeded boats and any boat the manager adds in the lists
// screen during this session (app.js registers those here as they load).
const registry = new Map(BOATS.map((b) => [b.name, b.nameEn]));

export function registerBoats(items = []) {
  for (const it of items) {
    if (it && it.name && it.nameEn) registry.set(it.name, it.nameEn);
  }
}

export function boatEn(name) {
  return registry.get(String(name || '').trim()) || '';
}

// A boat carries one name now: whatever he types, Arabic or English. The
// English name stays in the seed only for the boats already on his centre, so
// an old export or a stored record can still be read; nothing shows it.
export function boatPair(name) {
  return String(name || '').trim();
}
