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
const out = src.replace(marker, () => JSON.stringify(html));
writeFileSync(new URL('worker/divebook-licence.js', root), out);
console.log('built worker/divebook-licence.js', out.length, 'bytes; admin page', html.length, 'bytes');
