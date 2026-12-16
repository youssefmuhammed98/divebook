// Country codes on the paper.
//
// A passport prints the three-letter code in its MRZ (DEU, GBR, USA) and that
// is what a coast guard or CDWS officer reads the manifest against. A guest
// typed by hand may be written the two-letter way, so the app stores and prints
// one form: the three-letter one. Nothing else about the record changes.

// The centre's own country list, two letters to three. Anything already three
// letters, or not on this list, is left exactly as it was typed.
const ALPHA2 = {
  EG: 'EGY', DE: 'DEU', GB: 'GBR', RU: 'RUS', UA: 'UKR', PL: 'POL', CZ: 'CZE', AT: 'AUT',
  CH: 'CHE', IT: 'ITA', FR: 'FRA', NL: 'NLD', BE: 'BEL', SA: 'SAU', AE: 'ARE', KW: 'KWT',
  QA: 'QAT', BH: 'BHR', OM: 'OMN', JO: 'JOR', LB: 'LBN', IL: 'ISR', US: 'USA', CA: 'CAN',
  AU: 'AUS', ES: 'ESP', PT: 'PRT', SE: 'SWE', NO: 'NOR', DK: 'DNK', FI: 'FIN', IE: 'IRL',
  RO: 'ROU', BG: 'BGR', HU: 'HUN', GR: 'GRC', TR: 'TUR', BR: 'BRA', AR: 'ARG', MX: 'MEX',
  ZA: 'ZAF', IN: 'IND', CN: 'CHN', JP: 'JPN', KR: 'KOR', KZ: 'KAZ', BY: 'BLR', LT: 'LTU',
  LV: 'LVA', EE: 'EST', SK: 'SVK', SI: 'SVN', HR: 'HRV', RS: 'SRB',
};

const ALPHA3 = new Set(Object.values(ALPHA2));

export function iso3(code) {
  const c = String(code == null ? '' : code).trim().toUpperCase();
  if (!c) return '';
  if (ALPHA3.has(c)) return c;
  return ALPHA2[c] || c;
}
