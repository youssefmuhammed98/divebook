// Builds the deployable licence worker from its two sources: the worker logic in
// worker/divebook-licence.src.js and the panel's page in worker/admin.html.
//
// The page used to be one enormous escaped string inside the worker, and editing
// a form inside it broke the file three times in one evening. Here the page is a
// real HTML file and the only thing this script does is put it through
// JSON.stringify, which cannot produce an invalid JavaScript string.
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const src = readFileSync(new URL('worker/divebook-licence.src.js', root), 'utf8');
const html = readFileSync(new URL('worker/admin.html', root), 'utf8');
const marker = "/*__ADMIN_PAGE__*/''";
if (src.split(marker).length !== 2) throw new Error('the marker must appear exactly once in the worker source');
// A function replacer, not a string: the page contains «$'» and «$&» in its own
// JavaScript, and in a string replacement those mean «the rest of the file».
// The panel's own service worker caches /admin/ and would keep serving the page
// it cached the first time: a form added tonight would never reach his phone.
// The cache name carries a fingerprint of this page, so every deploy installs a
// fresh cache and drops the old one.
const { createHash } = await import('node:crypto');
const stamp = createHash('sha256').update(html).digest('hex').slice(0, 10);
const stamped = src.replace(/octode-admin-v\d+/g, `octode-admin-${stamp}`);
if (stamped === src) throw new Error('the admin cache name was not found in the worker source');
const out = stamped.replace(marker, () => JSON.stringify(html));
// A name declared twice at the top of the bundle is legal in a classic script
// and fatal in a module: Cloudflare reads this file as an ES module and refuses
// the whole upload with 10021, while `node --check` on a .js file says nothing.
// That is how a second sha256Hex shipped to a deploy. So the bundle is checked
// the way Cloudflare reads it, and the top-level names are counted here.
const decl = /^(?:export\s+)?(?:async\s+)?(function|const|let|var|class)\s+\*?\s*([A-Za-z_$][\w$]*)/gm;
const seen = new Map();
for (const m of out.matchAll(decl)) {
  const name = m[2];
  if (seen.has(name)) {
    throw new Error(`top-level «${name}» is declared twice (${seen.get(name)} and ${m[1]}) — a module refuses the whole file for this`);
  }
  seen.set(name, m[1]);
}
const { spawnSync } = await import('node:child_process');
const tmp = new URL('worker/.build-check.mjs', root);
writeFileSync(tmp, out);
const check = spawnSync(process.execPath, ['--check', tmp.pathname], { encoding: 'utf8' });
const { unlinkSync } = await import('node:fs');
try { unlinkSync(tmp); } catch (e) {}
if (check.status !== 0) throw new Error('the bundle does not parse as a module: ' + String(check.stderr || '').split('\n').slice(0, 4).join(' '));
writeFileSync(new URL('worker/divebook-licence.js', root), out);
console.log('built worker/divebook-licence.js', out.length, 'bytes; admin page', html.length, 'bytes; module check clean');
