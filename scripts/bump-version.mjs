// The one place a build number is written. sw.js and js/version.js must carry the
// same one: the service worker decides what to cache by its VERSION, and the app
// decides whether a phone is behind by comparing js/version.js with what the site
// serves. A build that moves one and not the other is invisible to every phone in
// the field, which is how v250 stayed live through five releases.
//
//   node scripts/bump-version.mjs v255      write v255 into both files
//   node scripts/bump-version.mjs --check   fail if they disagree or are behind
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const swPath = path.join(root, 'sw.js');
const verPath = path.join(root, 'js', 'version.js');
const appPath = path.join(root, 'js', 'app.js');
const licPath = path.join(root, 'js', 'licence.js');
const read = (f) => fs.readFileSync(f, 'utf8');

function current() {
  const sw = read(swPath).match(/const VERSION = '([^']+)'/);
  const ver = read(verPath).match(/export const BUILD = '([^']+)'/);
  const app = read(appPath).match(/export const APP_BUILD = '([^']+)'/);
  const lic = read(licPath).match(/export const LICENCE_BUILD = '([^']+)'/);
  if (!sw || !ver || !app || !lic) {
    console.error(
      'VERSION/BUILD not found: sw.js=' + (sw && sw[1]) + ' version.js=' + (ver && ver[1]) + ' app.js=' + (app && app[1]) + ' licence.js=' + (lic && lic[1]),
    );
    process.exit(1);
  }
  return { sw: sw[1], build: ver[1], app: app[1], lic: lic[1] };
}

const arg = process.argv[2] || '';
if (arg === '--check') {
  const { sw, build, app, lic } = current();
  if (sw !== build || sw !== app || sw !== lic) {
    console.error(
      'VERSION MISMATCH: sw.js says ' + sw + ', js/version.js says ' + build + ', js/app.js says ' + app + ', js/licence.js says ' + lic + '.\n' +
        'Every phone compares js/version.js with the site, so this build would be invisible to them.\n' +
        'Run: node scripts/bump-version.mjs ' + sw,
    );
    process.exit(1);
  }
  console.log('version ok: ' + sw);
  process.exit(0);
}

if (!/^v\d+$/.test(arg)) {
  console.error('usage: node scripts/bump-version.mjs v255   (or --check)');
  process.exit(2);
}
const tag = 'divebook-' + arg;
fs.writeFileSync(swPath, read(swPath).replace(/const VERSION = '[^']+'/, "const VERSION = '" + tag + "'"));
fs.writeFileSync(verPath, read(verPath).replace(/export const BUILD = '[^']+'/, "export const BUILD = '" + tag + "'"));
fs.writeFileSync(appPath, read(appPath).replace(/export const APP_BUILD = '[^']+'/, "export const APP_BUILD = '" + tag + "'"));
fs.writeFileSync(licPath, read(licPath).replace(/export const LICENCE_BUILD = '[^']+'/, "export const LICENCE_BUILD = '" + tag + "'"));
console.log('version set to ' + tag + ' in sw.js, js/version.js and js/app.js');
