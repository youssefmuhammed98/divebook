# worker/

Two workers run this app's server side. Both live on Cloudflare (account
`040deca7a3e9fd3031ac9b6d2a75a7d9`) and neither is built from this directory by a
script yet: the `.js` files here are the exact scripts Cloudflare is serving,
exported from its API on 25 Dec 2026. The repo and production are the same
bytes, so a developer can read what actually runs.

## divebook.js — sync and mail

- Deployed 26 Dec 2026 (version `1c63891e-d419-40fa-8da5-25ab2c7ba356`).
  40202 bytes as the API returns it, sha256
  `ca9a680cf564434c4e524531441df28d6327527cd9e947dba0ce860082a3951b`.
- 26 Dec: the guest's letter now carries the centre's own name in the inbox
  line. The envelope address stays `tickets@octode.net` — that is the address
  the mail service delivers on — and the display name is the centre's record
  (`fromName` on the payload), falling back to the app's own name only for a
  centre that never wrote one. Replies already went to the centre.
- Bindings: `BREVO_API_KEY` (secret, set in Cloudflare, never in this repo) and
  `DB` → D1 `bea7bb3c-8945-4f75-b147-0af1231d2a38`. `compatibility_date`
  2026-12-01. The same settings are in `divebook.settings.json`, with secret
  values absent because Cloudflare does not return them.
- **Do not deploy a script without the `mail_once` guard.** One letter per
  ticket is a table in D1 plus the claim in `mailRoute`: the app refuses a second
  tap on its own, but a retry, a second phone on the same ticket, or an older
  build all arrive as an ordinary letter. A build without the guard sends the
  guest a second letter.
- The script before the 26 Dec deploy is
  `rollback/divebook-worker-2026-12-26-before-centre-sender.js`.

## divebook-licence.js — licences

- Deployed 26 Dec 2026, 04:39 UTC. 174,027 bytes, sha256
  `00171f5069e845b3807e22ad456268704219611f51ce09f1f692025b230dc91d`,
  built by `scripts/build-licence-worker.mjs` from `worker/admin.html` and
  `worker/divebook-licence.src.js`. The copy before it is
  `rollback/divebook-licence-2026-12-26-before-notes.js`.
- The repo's sources had drifted behind production: the panel deployed on the
  night of 25 Dec (Arabic placeholders, per-field errors) was never in
  `worker/admin.html`, so a rebuild would have served the older page. The page
  was recovered from the deployed script on 26 Dec and now lives in
  `worker/admin.html`; a rebuild reproduces production exactly.
- Bindings: `ADMIN_KEY` (secret) and `DB` → D1
  `0ee675dc-e3fd-4c7b-b13c-334a38bf0d74`. `compatibility_date` 2026-12-01. Settings
  in `divebook-licence.settings.json`.
- Until 25 Dec this worker existed only in Cloudflare; nothing in the repo
  could rebuild it.


### Deploying the licence worker: the trap

Uploading a script **replaces its bindings**. A `PUT` whose metadata carries no
bindings leaves the D1 binding gone: `/v1/health` still answers, and every route
that touches the database throws `error code: 1101` while the ones that only read
headers keep working. That looks like a code fault and is not one.

- Put the binding in the upload metadata itself:
  `-F 'metadata={"main_module":"divebook-licence.js","compatibility_date":"2026-12-01","bindings":[{"type":"d1","name":"DB","id":"0ee675dc-e3fd-4c7b-b13c-334a38bf0d74"}]};type=application/json'`
- Secrets survive an upload. `ADMIN_KEY` stays a `secret_text` binding and keeps
  its value; do not send it in the metadata, because the API refuses a
  `secret_text` binding with no `text` value (10021).
- `PUT .../settings` is not allowed with the deploy token (10405). The bindings
  have to come through the upload, not a second call.
- After any deploy, check `GET .../settings` lists both `ADMIN_KEY` and `DB`, and
  ask for one licence of a centre that does not exist: it must answer 404, not
  1101.
- The module part needs three things, and a deploy fails with `10021` if any is
  missing: the field name is `main_module`, the filename inside the part is the
  same `divebook-licence.js`, and the type is `application/javascript+module`
  (a plain `application/javascript` is read as a service-worker script and
  refused as "must be an ES module"). The working call, as run on 26 Dec:

  ```
  curl -X PUT "https://api.cloudflare.com/client/v4/accounts/$ACCT/workers/scripts/divebook-licence" \
    -H "authorization: Bearer $TOKEN" \
    -F 'metadata={"main_module":"divebook-licence.js","compatibility_date":"2026-12-01","bindings":[{"type":"d1","name":"DB","id":"0ee675dc-e3fd-4c7b-b13c-334a38bf0d74"}]};type=application/json' \
    -F "divebook-licence.js=@worker/divebook-licence.js;filename=divebook-licence.js;type=application/javascript+module"
  ```

## How a deploy happens

Not `wrangler deploy`: the deploy is a single `PUT` of the script to
`/accounts/<account>/workers/scripts/<name>` as `multipart/form-data`, with the
bindings in the metadata part. There is no second `settings` call — the deploy
token is not allowed to make one (10405) — so the bindings either travel in the
upload or are gone. The script is built, not hand-edited:
`node scripts/build-licence-worker.mjs` puts `worker/admin.html` into
`worker/divebook-licence.src.js` and writes `worker/divebook-licence.js`. After a
deploy the served module must be byte-identical to that file; if it is not, the
upload did not take.

Two staging workers exist beside these (`divebook-staging`,
`divebook-licence-staging`). They are not in this repo: they are deployed
experiments, and the licence staging one carries its own D1.
