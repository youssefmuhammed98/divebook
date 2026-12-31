// Octode licence service.
//
// One row per centre: what it bought, until when, and whether it is switched on.
// The app asks this at boot and keeps the answer on the phone, so a centre that
// loses the network keeps working for a while instead of stopping at the door.
//
// The centre presents the id it derives from its own centre key (sha256 of the
// key material), which is unguessable without the key: holding the right id is
// the proof that this is that centre. Writing a licence needs the admin key,
// which never ships in the app.
//
//   GET  /v1/licence?centre=<hex>        -> the centre's licence, or 404
//   POST /v1/admin/licence               -> create or replace a licence
//   POST /v1/admin/state                 -> switch one centre on or off
//   GET  /v1/admin/list                  -> every centre and its state
//   GET  /v1/health                      -> { ok: true }

// The panel's page lives in admin.html beside this file and is pasted in by
// scripts/build-licence-worker.mjs. It used to be one escaped string in here, and
// editing a form inside it broke the file three times in one evening.
const ADMIN_PAGE = "<!doctype html>\n<html lang=\"ar\" dir=\"rtl\"><head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>Octode Manager</title>\n<meta name=\"description\" content=\"\u0645\u0641\u062a\u0627\u062d \u0627\u0634\u062a\u0631\u0627\u0643\u0627\u062a Octode: \u0627\u0644\u0633\u0646\u0627\u062a\u0631\u060c \u0627\u0644\u0644\u064a\u0646\u0643\u0627\u062a\u060c \u0627\u0644\u0623\u062c\u0647\u0632\u0629\u060c \u0648\u0627\u0644\u0633\u062c\u0644.\">\n<link rel=\"manifest\" href=\"/admin/manifest.webmanifest\">\n<meta name=\"theme-color\" content=\"#0b1a2b\">\n<meta name=\"mobile-web-app-capable\" content=\"yes\">\n<meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n<meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\">\n<meta name=\"apple-mobile-web-app-title\" content=\"Octode Manager\">\n<link rel=\"apple-touch-icon\" href=\"/admin/icon-180.png\">\n<link rel=\"icon\" href=\"/admin/icon-192.png\">\n<style>\n:root{\n  --navy:#0b1a2b; --navy2:#0e2135; --card:#10233b; --line:#1d3a58; --line2:#24486c;\n  --ink:#e8f1f8; --muted:#8fa8bd; --gold:#e9b94a; --gold-dim:rgba(233,185,74,.14);\n  --on:#3ddc97; --off:#ff9b93; color-scheme:dark;\n}\n*{box-sizing:border-box}\nhtml,body{height:100%}\nbody{\n  margin:0;background:var(--navy);color:var(--ink);\n  font:15px/1.6 system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;\n  -webkit-tap-highlight-color:transparent;\n  padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);\n}\n.wrap{max-width:520px;margin:0 auto;padding:0 16px}\nh1{font-size:19px;margin:0}\nh3{font-size:16px;margin:0 0 6px}\np.sub{color:var(--muted);font-size:13px;margin:0 0 14px}\np.hint{color:var(--muted);font-size:12.5px;margin:8px 0 0}\n.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;direction:ltr;unicode-bidi:isolate}\n#tab-msgs.hidden,#tab-alerts.hidden{display:none}\n.hidden{display:none !important}\n/* The badge is a number, and nothing at all when the number is zero: the pill\n   and the dot set their own display, so the attribute has to win. */\n[hidden]{display:none !important}\n\n/* ---------- the opening: the same sequence as the dive centre app ----------\n   The octopus cells fall in, the name rises letter by letter, the gold wave\n   draws under it, the tagline fades, the slots fill, and the whole thing takes\n   itself away on the beat of the last slot. Same beats, same easing, gold on\n   navy here instead of cyan on navy. */\n#splash{position:fixed;inset:0;z-index:60;background:var(--navy);color:var(--ink);\n  display:flex;align-items:center;justify-content:center;overflow:hidden;\n  transition:opacity .3s ease}\n#splash.gone{opacity:0;pointer-events:none}\n#splash .s-glow{position:absolute;inset:0;background:radial-gradient(circle at 50% 40%,#e9b94a26,transparent 60%);opacity:0}\n#splash.on .s-glow{animation:sgl 5s ease-in-out .3s infinite alternate}\n@keyframes sgl{from{opacity:.2}to{opacity:1}}\n#splash .s-in{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:20px;text-align:center}\n#s-icon{position:absolute;left:50%;top:50%;width:128px;height:128px;transform:translate(-50%,-50%);pointer-events:none}\n#s-icon .c{fill:#e9b94a}\n#s-icon .c.e{fill:#0b1a2b}\n#splash.on #s-icon{animation:siconout .18s ease forwards .15s}\n@keyframes siconout{to{opacity:0}}\n#s-oct{width:min(62vw,230px);height:auto;overflow:visible}\n#splash .c{fill:#e9b94a;transform-box:fill-box;transform-origin:center}\n#splash .c.e{fill:#0b1a2b}\n#splash .cw{opacity:0;transform-box:fill-box;transform-origin:center}\n#splash.on .cw{animation:sdrop .6s cubic-bezier(.3,1.6,.5,1) forwards;animation-delay:calc(var(--d) + .15s)}\n#splash.on .c.e{animation:sblink 3.2s ease-in-out infinite;animation-delay:2.8s}\n#splash.on .c.t{animation:swig 1.5s ease-in-out infinite alternate;animation-delay:2.6s}\n@keyframes sdrop{from{opacity:0;transform:translateY(-34px) scale(.3)}to{opacity:1;transform:none}}\n@keyframes sblink{0%,90%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}\n@keyframes swig{from{transform:translateX(0)}to{transform:translateX(var(--w))}}\n#s-wm{direction:ltr;margin:14px 0 0;font:800 clamp(40px,12vw,54px)/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:3px;display:flex}\n#s-wm span{opacity:0;display:inline-block}\n#s-wm .k{color:var(--gold)}\n#splash.on #s-wm span{animation:srise .5s cubic-bezier(.2,1.4,.4,1) forwards;animation-delay:calc(2.1s + var(--i)*.09s)}\n@keyframes srise{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}\n#s-wv path{stroke-dasharray:200;stroke-dashoffset:200}\n#splash.on #s-wv path{animation:sdr .8s ease forwards 2.9s}\n@keyframes sdr{to{stroke-dashoffset:0}}\n#splash .s-tag{margin:4px 0 14px;color:var(--muted);font-size:15px;opacity:0;direction:ltr}\n#splash.on .s-tag{animation:sfd .7s ease forwards 3.2s}\n@keyframes sfd{to{opacity:1}}\n#s-bar{display:flex;gap:5px;direction:ltr;opacity:0}\n#splash.on #s-bar{animation:sbarin .4s ease forwards 3.3s}\n@keyframes sbarin{to{opacity:1}}\n#s-bar i{width:20px;height:9px;border-radius:2px;background:#ffffff22}\n#splash.on #s-bar i{animation:sfill .25s forwards;animation-delay:calc(3.4s + var(--i)*.22s)}\n@keyframes sfill{to{background:var(--gold)}}\n#splash .b{position:absolute;bottom:-20px;background:var(--gold);opacity:0}\n#splash.on .b{animation:sup linear infinite}\n@keyframes sup{0%{transform:translateY(0);opacity:0}10%{opacity:.3}100%{transform:translateY(-115vh);opacity:0}}\n@keyframes sfade{from{opacity:0}to{opacity:1}}\n@media (prefers-reduced-motion:reduce){\n  #splash.on .cw{animation-name:sfade;animation-timing-function:linear}\n  #splash.on .c.e{animation:none}\n  #splash.on .c.t{animation:none}\n  #splash.on .s-glow{animation:none;opacity:.55}\n  #splash .b{display:none}\n}\n\n/* ---------- the gate: setup once, then a PIN ---------- */\n#gate{min-height:100vh;display:flex;flex-direction:column;justify-content:center;padding:28px 0}\n\n/* The unlock screen uses the whole phone: who this is at the top, the question\n   and the pad in the middle of what is left, the way out at the bottom. The\n   three blocks are spread, so a tall phone never leaves a dead navy half. */\n#unlock{\n  min-height:100dvh;display:flex;flex-direction:column;justify-content:space-between;\n  padding:calc(env(safe-area-inset-top) + 26px) 0 calc(env(safe-area-inset-bottom) + 20px);\n}\n#unlock .u-top{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}\n#unlock .u-top img{width:54px;height:54px;border-radius:15px}\n#unlock .u-name{font-size:15px;font-weight:800;letter-spacing:.4px}\n#unlock .u-name span{color:var(--gold)}\n#unlock .u-sub{font-size:12px;color:var(--muted);letter-spacing:.3px}\n#unlock .u-mid{display:flex;flex-direction:column;align-items:center;gap:2px}\n#unlock .u-title{font-size:19px;font-weight:800;margin:0 0 2px}\n#unlock .u-hint{font-size:12.5px;color:var(--muted);margin:0 0 6px}\n#unlock .pin-dots{margin:14px 0 4px}\n#unlock .pin-dots i{width:15px;height:15px}\n#unlock .pad{width:100%;max-width:330px;gap:12px;margin-top:18px}\n#unlock .pad button{padding:20px 0;font-size:23px;border-radius:18px}\n#unlock .pad button.wide{font-size:15px}\n#unlock .u-bot{display:flex;flex-direction:column;align-items:center;gap:10px}\n#unlock .u-foot{font-size:11.5px;color:#5c7186;letter-spacing:.6px}\n.brand{display:flex;align-items:center;gap:12px;margin-bottom:18px}\n.brand img{width:46px;height:46px;border-radius:13px}\n.brand b{display:block;font-size:17px}\n.brand span{display:block;font-size:12.5px;color:var(--muted)}\n.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin-bottom:12px}\nlabel{display:block;font-size:12.5px;color:var(--muted);margin:10px 0 5px}\ninput,select{\n  width:100%;padding:12px;border-radius:12px;border:1px solid var(--line2);\n  background:#0d1f33;color:var(--ink);font:inherit;\n}\ninput:focus,select:focus{outline:none;border-color:var(--gold)}\nbutton{\n  padding:13px 18px;border-radius:13px;border:0;background:var(--gold);color:#10233b;\n  font:inherit;font-weight:800;cursor:pointer;width:100%;margin-top:12px;\n}\nbutton:active{transform:translateY(1px)}\nbutton.ghost{background:transparent;border:1px solid var(--line2);color:var(--ink);font-weight:600}\nbutton.danger{background:#e5484d;color:#fff}\nbutton.link{background:none;border:0;color:var(--muted);font-weight:600;width:auto;margin:14px auto 0;padding:6px;text-decoration:underline;font-size:13px}\n.err{color:var(--off);font-size:13px;margin-top:10px;min-height:18px}\n.field-err{margin-top:5px;min-height:0;font-size:12.5px}\n.inp-bad{border-color:var(--off)}\n.ok{color:var(--on);font-size:13px;margin-top:10px}\n\n/* the PIN pad */\n.pin-dots{display:flex;justify-content:center;gap:14px;margin:22px 0 6px}\n.pin-dots i{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--line2);display:block;transition:.15s}\n.pin-dots i.on{background:var(--gold);border-color:var(--gold);transform:scale(1.1)}\n.pin-dots.bad i{border-color:var(--off);background:var(--off)}\n/* A field the panel refused is marked, not just described: he reads the sheet,\n   not the line under it. */\ninput.bad,select.bad{border-color:var(--off)!important;box-shadow:0 0 0 2px rgba(220,80,60,.18)}\n.shake{animation:shake .4s}\n@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}\n.pad{display:grid;grid-template-columns:repeat(3,1fr);direction:ltr;gap:10px;margin-top:16px;direction:ltr}\n.pad button{\n  margin:0;background:#12283f;border:1px solid var(--line);color:var(--ink);\n  font-size:21px;font-weight:700;padding:16px 0;border-radius:16px;\n}\n.pad button.wide{font-size:15px;font-weight:600;color:var(--muted)}\n\n/* ---------- the app ---------- */\n#app{padding-bottom:96px}\nheader.top{\n  position:sticky;top:0;z-index:20;background:rgba(11,26,43,.94);\n  backdrop-filter:blur(8px);border-bottom:1px solid var(--line);\n  padding:12px 0;\n}\nheader.top .wrap{display:flex;align-items:center;gap:10px}\n/* The Octode mark is drawn as cells, not a photograph: at 32px it has to keep\n   its squares instead of being smeared into a gold blob. */\nheader.top img{width:32px;height:32px;border-radius:9px;image-rendering:pixelated}\nheader.top b{font-size:16px}\nheader.top .who{flex:1;min-width:0}\nheader.top .who span{display:block;font-size:11.5px;color:var(--muted);margin-top:-2px}\n.iconbtn{\n  width:38px;height:38px;flex:none;padding:0;margin:0;border-radius:11px;\n  background:transparent;border:1px solid var(--line2);color:var(--muted);\n  display:flex;align-items:center;justify-content:center;\n}\n.iconbtn svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}\n\n.tabs{\n  position:fixed;bottom:0;left:0;right:0;z-index:30;display:flex;\n  background:rgba(14,33,53,.97);border-top:1px solid var(--line);\n  padding:6px 0 calc(6px + env(safe-area-inset-bottom));\n}\n.tabs button{\n  margin:0;flex:1;background:none;border:0;color:var(--muted);font-weight:600;\n  font-size:12.5px;padding:8px 0;display:flex;flex-direction:column;align-items:center;gap:3px;\n}\n.tabs button.on{color:var(--gold)}\n.tabs button svg{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}\n\n.centre{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;margin-bottom:12px}\n.centre .head{display:flex;align-items:flex-start;gap:10px;background:none;border:0;padding:0;margin:0;width:100%;text-align:start;color:inherit;font:inherit;cursor:pointer}\n.centre .logo{width:44px;height:44px;flex:none;border-radius:12px;object-fit:cover;background:#0d1f33;border:1px solid var(--line)}\n.centre .logo.none{display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:11px}\n.cp-head{display:flex;align-items:center;gap:12px;margin:4px 0 14px}\n/* The centre's own mark, big enough to be recognised at a glance: this page is\n   the owner looking at somebody's centre, and a 56px thumbnail read as an icon. */\n.cp-head .logo-big{width:92px;height:92px;border-radius:22px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#0d1f33;border:1px solid var(--line);flex:none}\n.cp-head .logo-big img{max-width:86px;max-height:86px;object-fit:contain;display:block}\n.cp-head img,.cp-head .logo{width:56px;height:56px;border-radius:16px;object-fit:cover;background:#0d1f33;border:1px solid var(--line);flex:none}\n.cp-head .who{flex:1;min-width:0}\n.cp-head .who b{display:block;font-size:17px}\n.cp-head .who span{display:block;font-size:11.5px;color:var(--muted);margin-top:2px}\n.kv{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);font-size:14px}\n.kv:last-child{border-bottom:0}\n.kv span{color:var(--muted);font-size:13px}\n.cap-edit{display:flex;align-items:center;gap:8px;margin-top:10px}\n.cap-edit input{width:80px;text-align:center;direction:ltr}\n.cap-edit button{width:auto;margin:0;padding:10px 14px;font-size:13px}\n.centre .who{flex:1;min-width:0}\n.centre .nm{font-size:15.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.centre .id{font-size:11.5px;color:var(--muted);margin-top:2px}\n.centre .meta{font-size:13px;margin-top:6px;color:var(--ink)}\n.centre .meta .dim{color:var(--muted)}\n.pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:800;flex:none}\n.pill.on{background:rgba(45,190,140,.16);color:var(--on)}\n.pill.off{background:rgba(255,123,114,.16);color:var(--off)}\n.acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}\n.acts button{\n  width:auto;margin:0;padding:11px 8px;font-size:13px;font-weight:700;white-space:nowrap;\n  background:#12283f;border:1px solid var(--line);color:var(--ink);border-radius:11px;\n}\n.acts button.gold{background:var(--gold-dim);border-color:rgba(233,185,74,.4);color:var(--gold)}\n.acts button.stop{color:var(--off);border-color:rgba(255,123,114,.35)}\n.acts button.start{color:var(--on);border-color:rgba(61,220,151,.35)}\n\n.sec-title{display:flex;align-items:center;justify-content:space-between;margin:18px 0 10px}\n.sec-title b{font-size:14px;color:var(--muted);font-weight:700}\n.sec-title button{width:auto;margin:0;padding:8px 12px;font-size:13px}\n\n.act{display:flex;gap:10px;padding:11px 0;border-bottom:1px solid var(--line)}\n.act:last-child{border-bottom:0}\n.act .who{flex:1;min-width:0}\n.act .what{font-size:13.5px}\n.act .who-sub{font-size:11.5px;color:var(--muted);margin-top:2px}\n.act .when{font-size:11.5px;color:var(--muted);flex:none;direction:ltr;unicode-bidi:isolate}\n.empty{color:var(--muted);font-size:13px;text-align:center;padding:26px 8px}\n.skel{height:96px;border-radius:16px;margin:0 0 12px;border:1px solid var(--line);\n  background:linear-gradient(100deg,var(--navy2) 20%,rgba(255,255,255,.06) 38%,var(--navy2) 56%);\n  background-size:220% 100%;animation:shimmer 1.15s linear infinite}\n@keyframes shimmer{from{background-position:120% 0}to{background-position:-120% 0}}\n\n/* ---------- sheets ---------- */\n#sheet{position:fixed;inset:0;z-index:50}\n.sheet-back{\n  position:absolute;inset:0;background:rgba(3,10,18,.62);\n  display:flex;align-items:flex-end;justify-content:center;\n}\n.sheet{\n  width:100%;max-width:520px;background:var(--navy2);border:1px solid var(--line);\n  /* The sheet's own edge has to be visible against the page behind it: on a dark\n     screen a rounded corner that does not separate reads as a panel cut off by\n     the side of the phone. */\n  box-shadow:0 -10px 28px rgba(0,0,0,.5);\n  border-radius:20px 20px 0 0;padding:18px 16px calc(26px + env(safe-area-inset-bottom, 0px));\n  max-height:88vh;overflow:auto;animation:up .22s ease-out;\n}\n@keyframes up{from{transform:translateY(24px);opacity:.6}to{transform:none;opacity:1}}\n.sheet:after{content:'';display:block;height:10px}\n.sheet .row{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line)}\n.sheet .row:last-of-type{border-bottom:0}\n.sheet .row .who{flex:1;min-width:0}\n.sheet .row .who-sub{font-size:11.5px;color:var(--muted);margin-top:2px}\n.sheet .row button{width:auto;margin:0;padding:8px 12px;font-size:12.5px}\n.sheet .copyrow{display:flex;gap:8px;align-items:center}\n.sheet .copyrow .val{\n  flex:1;min-width:0;background:#0d1f33;border:1px solid var(--line2);border-radius:11px;\n  padding:10px 12px;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;\n}\n.sheet .copyrow button{width:auto;margin:0;padding:10px 12px;font-size:12.5px}\n/* A centre code is read out loud and sent to the manager: it wraps so the whole\n   code is on the screen, never cut with an ellipsis. */\n.sheet .copyrow .val.wrap{white-space:normal;overflow-wrap:anywhere;line-height:1.55}\n.msg{background:#0d1f33;border:1px solid var(--line2);border-radius:12px;padding:12px;font-size:13px;line-height:1.7;white-space:pre-wrap}\n.datewrap{position:relative;display:block}\n.datewrap input{color:transparent}\n.datewrap .echo{position:absolute;inset-inline-start:12px;top:50%;transform:translateY(-50%);pointer-events:none;direction:ltr;font-size:15px}\n.datewrap .echo.empty{color:#6d879e}\n.toast{\n  /* At the top of the screen, not the bottom: \u00ab\u0627\u062a\u0645\u0633\u062d\u00bb used to sit over the\n     delete button in the danger zone, so the next tap landed on the toast\n     instead of on the page. */\n  position:fixed;top:calc(10px + env(safe-area-inset-top));bottom:auto;left:50%;transform:translateX(-50%);\n  background:#16293f;border:1px solid var(--line2);color:var(--ink);padding:10px 16px;border-radius:999px;\n  font-size:13px;z-index:70;box-shadow:0 8px 24px rgba(0,0,0,.35);opacity:0;transition:opacity .2s;\n}\n.toast.on{opacity:1}\n\n/* ---------- renewals, search, the money, the danger zone ---------- */\n.dev-name{font-size:13.5px;font-weight:700;color:var(--text)}\n.money-total{display:block;font-size:12px;color:var(--gold);font-weight:700;margin-top:2px}\n.meta.money-line{color:var(--text)}\n.logo-prev img{width:56px;height:56px;object-fit:contain;border-radius:12px;background:#fff;margin-top:6px}\n.rcpt{background:var(--card2,#0f2438);border:1px solid var(--line,#24405a);border-radius:14px;padding:14px;margin:10px 0;line-height:1.9}\n.rcpt-title{font-weight:800;font-size:15px;margin-bottom:6px}\n.rcpt-line{font-size:13.5px}\n.renew{background:linear-gradient(180deg,rgba(226,183,90,.14),rgba(226,183,90,.05));border:1px solid rgba(226,183,90,.35);border-radius:16px;padding:12px 14px;margin:0 0 14px}\n.renew h4{margin:0 0 8px;font-size:13px;color:var(--gold);font-weight:800}\n.renew .r{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-top:1px solid rgba(226,183,90,.16)}\n.renew .r:first-of-type{border-top:0}\n.renew .r b{font-size:13.5px;font-weight:700}\n.renew .r span{font-size:12.5px;color:var(--muted)}\n.renew .r.late b{color:#f0a5a5}\n.filters{display:flex;flex-direction:column;gap:9px;margin:2px 0 4px}\n.filters input{margin:0}\n.chips{display:flex;gap:7px;overflow-x:auto;padding-bottom:2px}\n.chips button{width:auto;margin:0;padding:7px 12px;font-size:12.5px;border-radius:999px;background:transparent;border:1px solid var(--line2);color:var(--muted);font-weight:600}\n.q-wrap{position:relative;display:block;flex:1}\n.q-wrap #q{width:100%;padding-left:34px}\n.q-clear{position:absolute;top:50%;left:6px;transform:translateY(-50%);width:26px;height:26px;border-radius:50%;\n  border:1px solid var(--line);background:var(--navy2);color:var(--muted);font-size:13px;line-height:1;padding:0}\n.chips button.on{background:rgba(226,183,90,.16);border-color:rgba(226,183,90,.5);color:var(--gold)}\n.fail{background:rgba(200,80,80,.1);border:1px solid rgba(200,80,80,.4);border-radius:16px;padding:14px;text-align:center}\n.fail p{margin:0 0 10px;font-size:13.5px;color:#f0b4b4}\n.note-line{font-size:12.5px;color:var(--gold);margin-top:6px}\n.ver-line{font-size:11.5px;color:var(--muted);margin-top:4px}\n.pay-row{display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-top:1px solid var(--line)}\n.pay-row:first-of-type{border-top:0}\n.pay-row b{font-size:14px}\n.pay-row span{font-size:12px;color:var(--muted)}\n.sum{display:flex;justify-content:space-between;align-items:center;background:rgba(255,255,255,.03);border-radius:12px;padding:10px 12px;margin:8px 0}\n.sum b{font-size:15px;color:var(--gold)}\n.danger-zone{border:1px solid rgba(200,80,80,.35);border-radius:16px;padding:14px;background:rgba(200,80,80,.06)}\n.danger-zone h3{color:#f0a5a5}\n.danger-zone p{font-size:12.5px;color:var(--muted);line-height:1.6}\n.typebox{margin-top:8px}\n.typebox input{text-align:center;letter-spacing:.08em}\na.tap{color:var(--gold);text-decoration:none;border-bottom:1px dotted rgba(226,183,90,.5);unicode-bidi:isolate}\na.tap:active{opacity:.7}\n.touch{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}\n.touch a{flex:1 1 45%;display:flex;align-items:center;justify-content:center;gap:6px;padding:10px;border-radius:12px;border:1px solid var(--line2);color:var(--ink);text-decoration:none;font-size:13px;font-weight:600;background:rgba(255,255,255,.02)}\n.touch a svg{width:15px;height:15px;stroke:var(--gold);fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}\n.sheet button[disabled]{opacity:.4}\n\n  /* The envelope in the header: same square as the padlock, with a count on it\n     when there is something new and nothing at all when there is not. */\n  #msgs{position:relative}\n  .msgs-badge{position:absolute;top:1px;inset-inline-start:1px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#e9b94a;color:#0b1a2b;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;line-height:1}\n  .inbox-row{border-top:1px solid #ffffff14;padding:12px 0}\n  .inbox-row.unread{background:#19c3d20f;border-radius:10px;padding:12px 10px}\n  .inbox-head{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-bottom:6px}\n  .inbox-text{margin:0 0 8px;line-height:1.6}\n  .inbox-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap}\n  .inbox-acts input{flex:1;min-width:140px}\n</style>\n</head><body>\n\n<div id=\"splash\" aria-hidden=\"true\">\n  <div class=\"s-glow\"></div>\n  <svg id=\"s-icon\" viewBox=\"14 14 71.2 71.2\" aria-hidden=\"true\"></svg>\n  <div class=\"s-in\">\n    <svg id=\"s-oct\" viewBox=\"8 8 84 84\" role=\"img\" aria-label=\"Octode\"></svg>\n    <h1 id=\"s-wm\"></h1>\n    <svg id=\"s-wv\" width=\"130\" height=\"14\" viewBox=\"0 0 130 14\" aria-hidden=\"true\"><path d=\"M4 8Q19 0 34 8T64 8T94 8T126 8\" stroke=\"#e9b94a\" stroke-width=\"4\" fill=\"none\" stroke-linecap=\"round\"/></svg>\n    <p class=\"s-tag\">Every centre, one screen.</p>\n    <div id=\"s-bar\" aria-hidden=\"true\"></div>\n  </div>\n</div>\n\n<!-- first run: paste the key once, choose a PIN -->\n<main id=\"setup\" class=\"hidden\">\n  <div class=\"wrap\">\n    <div class=\"brand\">\n      <img src=\"/admin/icon-192.png\" alt=\"\">\n      <div><b>Octode Manager</b><span>\u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629 \u0628\u0633\u060c \u0628\u0639\u062f \u0643\u062f\u0647 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631\u064a</span></div>\n    </div>\n    <div class=\"card\">\n      <p class=\"sub\">\u0627\u0644\u0635\u0642 \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u0623\u0648 \u0643\u0648\u062f \u0627\u0644\u0627\u0633\u062a\u0631\u062c\u0627\u0639\u060c \u0648\u0627\u062e\u062a\u0627\u0631 \u0631\u0642\u0645 \u0633\u0631\u064a \u0645\u0646 \u0664 \u0644\u0640 \u0666 \u0623\u0631\u0642\u0627\u0645. \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0628\u064a\u062a\u0634\u0641\u0631 \u0639\u0644\u0649 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647 \u0648\u0645\u0634 \u0628\u064a\u062a\u0628\u0639\u062a \u0644\u0623\u064a \u062d\u062f\u061b \u0627\u0644\u0631\u0642\u0645 \u0628\u064a\u0641\u062a\u062d\u0647.</p>\n      <label>\u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u0623\u0648 \u0643\u0648\u062f \u0627\u0644\u0627\u0633\u062a\u0631\u062c\u0627\u0639</label>\n      <input id=\"key\" type=\"password\" dir=\"ltr\" autocomplete=\"off\" placeholder=\"OCT-\u2026 \u0623\u0648 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0637\u0648\u064a\u0644\">\n      <div class=\"err field-err\" id=\"key-err\"></div>\n      <label>\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631\u064a</label>\n      <input id=\"pin1\" type=\"password\" dir=\"ltr\" inputmode=\"numeric\" maxlength=\"6\" autocomplete=\"new-password\" placeholder=\"\u0645\u0646 4 \u0644\u0640 6 \u0623\u0631\u0642\u0627\u0645\">\n      <div class=\"err field-err\" id=\"pin1-err\"></div>\n      <label>\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631\u064a \u062a\u0627\u0646\u064a</label>\n      <input id=\"pin2\" type=\"password\" dir=\"ltr\" inputmode=\"numeric\" maxlength=\"6\" autocomplete=\"new-password\" placeholder=\"\u0646\u0641\u0633 \u0627\u0644\u0631\u0642\u0645 \u062a\u0627\u0646\u064a\">\n      <div class=\"err field-err\" id=\"pin2-err\"></div>\n      <button id=\"setup-go\">\u0627\u0641\u062a\u062d</button>\n      <div class=\"err\" id=\"setup-err\"></div>\n    </div>\n    <p class=\"hint\">\u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0645\u062d\u0641\u0648\u0638 \u0641\u064a \u0627\u0644\u0640 vault \u0628\u0627\u0633\u0645 \u00abOctode licence admin key\u00bb. \u0644\u0648 \u0627\u0644\u0631\u0642\u0645 \u0636\u0627\u0639\u060c \u00ab\u0646\u0633\u064a\u062a \u0627\u0644\u0631\u0642\u0645\u061f\u00bb \u0628\u064a\u0645\u0633\u062d\u0647 \u0645\u0646 \u0627\u0644\u062c\u0647\u0627\u0632 \u0648\u062a\u0631\u062c\u0639 \u062a\u0644\u0635\u0642 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0623\u0648 \u0643\u0648\u062f \u0627\u0644\u0627\u0633\u062a\u0631\u062c\u0627\u0639 \u0648\u062a\u062e\u062a\u0627\u0631 \u0631\u0642\u0645 \u062c\u062f\u064a\u062f. \u0648\u0644\u0648 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0646\u0641\u0633\u0647 \u0636\u0627\u0639\u060c \u0643\u0648\u062f \u0627\u0644\u0627\u0633\u062a\u0631\u062c\u0627\u0639 \u0627\u0644\u0644\u064a \u0641\u064a \u062a\u0628\u0648\u064a\u0628 \u00ab\u0627\u0644\u0633\u062c\u0644\u00bb \u0628\u064a\u062f\u062e\u0644\u0643 \u0628\u062f\u0644 \u0627\u0644\u0645\u0641\u062a\u0627\u062d.</p>\n  </div>\n</main>\n\n<!-- every other time: the PIN -->\n<main id=\"unlock\" class=\"hidden\">\n  <div class=\"u-top\">\n    <img src=\"/admin/icon-192.png\" alt=\"\">\n    <div class=\"u-name\"><span>Octode Manager</span></div>\n    <div class=\"u-sub\">\u0644\u0648\u062d\u0629 \u0627\u0644\u0645\u0627\u0644\u0643</div>\n  </div>\n  <div class=\"u-mid\">\n    <h2 class=\"u-title\">\u0627\u062f\u062e\u0644 \u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0633\u0631\u064a</h2>\n    <p class=\"u-hint\">\u0627\u0644\u0631\u0642\u0645 \u0627\u0644\u0644\u064a \u0627\u062e\u062a\u0631\u062a\u0647 \u0623\u0648\u0644 \u0645\u0631\u0629 \u0639\u0644\u0649 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647</p>\n    <div class=\"pin-dots\" id=\"dots\"></div>\n    <div class=\"err\" id=\"unlock-err\" style=\"text-align:center;margin:0\"></div>\n    <div class=\"pad\" id=\"pad\"></div>\n  </div>\n  <div class=\"u-bot\">\n    <button class=\"link\" id=\"forgot\">\u0646\u0633\u064a\u062a \u0627\u0644\u0631\u0642\u0645\u061f</button>\n    <div class=\"u-foot\">OCTODE</div>\n  </div>\n</main>\n\n<!-- the app itself -->\n<main id=\"app\" class=\"hidden\">\n  <header class=\"top\">\n    <div class=\"wrap\">\n      <img src=\"/admin/icon-192.png\" alt=\"\">\n      <div class=\"who\"><b>Octode Manager</b><span id=\"counts\">\u2014</span><span id=\"money-total\" class=\"money-total\"></span></div>\n      <button class=\"iconbtn\" id=\"alerts\" style=\"position:relative\" title=\"\u0645\u062d\u062a\u0627\u062c \u0645\u062a\u0627\u0628\u0639\u0629\" aria-label=\"\u0645\u062d\u062a\u0627\u062c \u0645\u062a\u0627\u0628\u0639\u0629\">\n        <svg viewBox=\"0 0 24 24\"><path d=\"M12 4a5 5 0 0 1 5 5v3.5l1.6 3H5.4L7 12.5V9a5 5 0 0 1 5-5z\"/><path d=\"M10 18.5a2 2 0 0 0 4 0\"/></svg>\n        <span class=\"msgs-badge\" id=\"alerts-badge\" hidden></span>\n      </button>\n      <button class=\"iconbtn\" id=\"msgs\" title=\"\u0631\u0633\u0627\u064a\u0644 \u0627\u0644\u0633\u0646\u0627\u062a\u0631\" aria-label=\"\u0631\u0633\u0627\u064a\u0644 \u0627\u0644\u0633\u0646\u0627\u062a\u0631\">\n        <svg viewBox=\"0 0 24 24\"><rect x=\"3\" y=\"5.5\" width=\"18\" height=\"13\" rx=\"2.5\"/><path d=\"M3.6 7l8.4 6 8.4-6\"/></svg>\n        <span class=\"msgs-badge\" id=\"msgs-badge\" hidden></span>\n      </button>\n      <button class=\"iconbtn\" id=\"lock\" title=\"\u0627\u0642\u0641\u0644\">\n        <svg viewBox=\"0 0 24 24\"><rect x=\"5\" y=\"10.5\" width=\"14\" height=\"9.5\" rx=\"2.5\"/><path d=\"M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5\"/></svg>\n      </button>\n    </div>\n  </header>\n\n  <div class=\"wrap\">\n    <section id=\"tab-centres\">\n\n      <div class=\"filters\">\n        <span class=\"q-wrap\">\n          <input id=\"q\" placeholder=\"\u062f\u0648\u0651\u0631 \u0628\u0627\u0644\u0627\u0633\u0645 \u0623\u0648 \u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646 \u0623\u0648 \u0627\u0644\u0643\u0648\u062f\" autocomplete=\"off\">\n          <button class=\"q-clear\" id=\"q-clear\" type=\"button\" aria-label=\"\u0627\u0645\u0633\u062d \u0627\u0644\u0628\u062d\u062b\" hidden>\u2715</button>\n        </span>\n        <div class=\"chips\" id=\"chips\">\n          <button data-f=\"all\" class=\"on\">\u0627\u0644\u0643\u0644</button>\n          <button data-f=\"active\">\u0634\u063a\u0627\u0644</button>\n          <button data-f=\"suspended\">\u0645\u0648\u0642\u0648\u0641</button>\n          <button data-f=\"soon\">\u0642\u0631\u0628 \u064a\u062e\u0644\u0635</button>\n        </div>\n      </div>\n      <div class=\"sec-title\">\n        <b>\u0627\u0644\u0633\u0646\u0627\u062a\u0631</b>\n        <span style=\"display:flex;gap:8px\">\n          <button class=\"ghost\" id=\"export\">\u062a\u0635\u062f\u064a\u0631</button>\n          <button class=\"ghost\" id=\"add\">+ \u0627\u0634\u062a\u0631\u0627\u0643 \u062c\u062f\u064a\u062f</button>\n        </span>\n      </div>\n      <div class=\"hint\" id=\"exp-out\"></div>\n      <div id=\"list\"></div>\n      <div class=\"err\" id=\"listerr\"></div>\n    </section>\n\n    <section id=\"tab-alerts\" class=\"hidden\">\n      <div class=\"sec-title\">\n        <b>\u0627\u0644\u0625\u0634\u0639\u0627\u0631\u0627\u062a</b>\n        <button class=\"ghost\" id=\"alerts-reload\">\u062a\u062d\u062f\u064a\u062b</button>\n      </div>\n      <div id=\"renew\"></div>\n    </section>\n    <section id=\"tab-msgs\" class=\"hidden\">\n      <div class=\"sec-title\">\n        <b>\u0643\u0644 \u0627\u0644\u0631\u0633\u0627\u064a\u0644</b>\n        <button class=\"ghost\" id=\"msgs-unread\">\u0627\u0644\u062c\u062f\u064a\u062f \u0628\u0633</button>\n      </div>\n      <div class=\"card\" id=\"msgs-list\"><p class=\"hint\">\u0628\u062a\u062a\u062d\u062f\u0651\u062b \u0644\u0648\u062d\u062f\u0647\u0627 \u0643\u0644 \u062f\u0642\u064a\u0642\u0629.</p></div>\n    </section>\n    <section id=\"tab-log\" class=\"hidden\">\n      <div class=\"sec-title\">\n        <b>\u0627\u0644\u0633\u062c\u0644</b>\n        <button class=\"ghost\" id=\"actreload\">\u062a\u062d\u062f\u064a\u062b</button>\n      </div>\n      <div class=\"card nofill\">\n        <div class=\"field-grid\">\n          <label>\u0627\u0644\u0633\u0646\u062a\u0631<select id=\"log-centre\"><option value=\"\">\u0643\u0644 \u0627\u0644\u0633\u0646\u0627\u062a\u0631</option></select></label>\n          <label>\u0645\u0646<input type=\"date\" id=\"log-from\"></label>\n          <label>\u0625\u0644\u0649<input type=\"date\" id=\"log-to\"></label>\n        </div>\n        <div class=\"hint\" id=\"log-out\"></div>\n      </div>\n      <div class=\"card nofill\" id=\"activity\"></div>\n      <!-- His own way back into this panel. Not the long key, not Instinct: one\n           code, written down and kept away from the phone. -->\n      <div class=\"card\">\n        <h3>\u0627\u0644\u0648\u0635\u0648\u0644 \u0644\u0644\u0648\u062d\u0629</h3>\n        <p class=\"hint\" id=\"rec-state\">\u0628\u062a\u062a\u0623\u0643\u062f\u2026</p>\n        <button class=\"ghost\" id=\"rec-make\">\u0627\u0639\u0645\u0644 \u0643\u0648\u062f \u0627\u0633\u062a\u0631\u062c\u0627\u0639</button>\n        <div id=\"rec-out\"></div>\n      </div>\n    </section>\n  </div>\n\n  <nav class=\"tabs\">\n    <button id=\"tabbtn-centres\" class=\"on\">\n      <svg viewBox=\"0 0 24 24\"><path d=\"M4 20V9.5L12 4l8 5.5V20\"/><path d=\"M9.5 20v-6h5v6\"/></svg>\n      \u0627\u0644\u0633\u0646\u0627\u062a\u0631\n    </button>\n    <button id=\"tabbtn-log\">\n      <svg viewBox=\"0 0 24 24\"><path d=\"M4 6h16M4 12h16M4 18h10\"/></svg>\n      \u0627\u0644\u0633\u062c\u0644\n    </button>\n  </nav>\n</main>\n\n<main id=\"centrepage\" class=\"hidden\">\n  <header class=\"top\">\n    <div class=\"wrap\">\n      <button class=\"iconbtn\" id=\"cp-back\" title=\"\u0631\u062c\u0648\u0639\">\n        <svg viewBox=\"0 0 24 24\"><path d=\"M15 5l-7 7 7 7\"/></svg>\n      </button>\n      <div class=\"who\"><b>\u0627\u0644\u0633\u0646\u062a\u0631</b><span id=\"cp-sub\">\u2014</span></div>\n    </div>\n  </header>\n  <div class=\"wrap\" id=\"cp-body\"></div>\n</main>\n\n<div id=\"sheet\" class=\"hidden\"></div>\n\n<script>\n'use strict';\nconst $ = (id) => document.getElementById(id);\n// His settled price, in the one place a plan is chosen: no \u00ab\u0645\u0633\u0648\u062f\u0629\u00bb, nothing\n// provisional. Same three numbers wherever a plan is named.\nconst PLAN_LABEL = {\n  monthly: '\u0634\u0647\u0631\u064a \u2014 1,000 \u062c.\u0645/\u0634\u0647\u0631',\n  yearly: '\u0633\u0646\u0648\u064a \u2014 10,000 \u062c.\u0645/\u0633\u0646\u0629',\n  setup: '\u062a\u0623\u0633\u064a\u0633 \u2014 5,000 \u062c.\u0645 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629',\n};\n// One money format for the whole panel: the same number he charges in, with the\n// currency he charges in, wherever an amount is written.\n// What he typed as money, as a number. A man writes \u00ab1,000\u00bb with a comma and\n// \u00ab\u0661\u0660\u0660\u0660\u00bb in Arabic-Indic digits; both are the same thousand, and a field that\n// silently empties itself on a comma loses the payment he just recorded.\nfunction readMoney(v) {\n  let t = String(v == null ? '' : v).trim();\n  t = t.replace(/[\\u0660-\\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));\n  t = t.replace(/[\\u06f0-\\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));\n  t = t.replace(/[,\\s\\u066c\\u00a0]/g, '');\n  const n = Number(t);\n  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;\n}\n\n// An id shortened for a line on screen. A missing id used to be interpolated\n// straight into the label and printed \u00abundefined\u2026\u00bb, so a blank is the answer\n// here, never the word.\nfunction shortId(v, keep = 18) {\n  const s = String(v == null ? '' : v).trim();\n  if (!s || s === 'undefined' || s === 'null') return '';\n  return s.length > keep ? s.slice(0, keep) + '\u2026' : s;\n}\nconst egp = (n) => (Number(n || 0) ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0') + ' \u062c.\u0645';\nconst STATE_AR = { active: '\u0634\u063a\u0627\u0644', suspended: '\u0645\u0648\u0642\u0648\u0641', retired: '\u0645\u062a\u0634\u0627\u0644' };\nconst esc = (v) => String(v == null ? '' : v).replace(/[&<>\"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));\nconst VAULT = 'octode-admin-vault';\nconst APP_URL = 'https://octode.net/';\n\nlet KEY = '';            // in memory only, never on disk\nlet LICENCES = [];\nlet lockTimer = null;\n\n/* ---------------- crypto: the PIN is what opens the key ---------------- */\nconst b64e = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));\nconst b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));\n\nasync function derive(pin, salt) {\n  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);\n  return crypto.subtle.deriveKey(\n    { name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' },\n    base,\n    { name: 'AES-GCM', length: 256 },\n    false,\n    ['encrypt', 'decrypt'],\n  );\n}\n\nasync function saveVault(key, pin) {\n  const salt = crypto.getRandomValues(new Uint8Array(16));\n  const iv = crypto.getRandomValues(new Uint8Array(12));\n  const k = await derive(pin, salt);\n  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(key));\n  localStorage.setItem(VAULT, JSON.stringify({ v: 1, len: pin.length, salt: b64e(salt), iv: b64e(iv), ct: b64e(ct) }));\n}\n\nasync function openVault(pin) {\n  const raw = localStorage.getItem(VAULT);\n  if (!raw) return null;\n  const v = JSON.parse(raw);\n  try {\n    const k = await derive(pin, b64d(v.salt));\n    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(v.iv) }, k, b64d(v.ct));\n    return new TextDecoder().decode(plain);\n  } catch (e) {\n    return null;\n  }\n}\n\nconst vaultInfo = () => {\n  const raw = localStorage.getItem(VAULT);\n  return raw ? JSON.parse(raw) : null;\n};\n\n/* ---------------- talking to the worker ---------------- */\nasync function api(path, opts = {}) {\n  const r = await fetch(path, {\n    ...opts,\n    headers: { 'content-type': 'application/json', 'x-admin-key': KEY, ...(opts.headers || {}) },\n  });\n  // A 401 while the first-run form is open is the key he just pasted being\n  // wrong: it belongs on that field, not on the PIN pad he has not set yet.\n  if (r.status === 401 && !$('setup').classList.contains('hidden')) return r;\n  if (r.status === 401) {\n    lock('\u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0645\u0631\u0641\u0648\u0636 \u2014 \u0627\u062f\u062e\u0644 \u0627\u0644\u0631\u0642\u0645 \u062a\u0627\u0646\u064a');\n    throw new Error('unauthorized');\n  }\n  return r;\n}\n\n/* ---------------- screens ---------------- */\nfunction show(which) {\n  for (const id of ['setup', 'unlock', 'app', 'centrepage']) $(id).classList.toggle('hidden', id !== which);\n}\n\n// The opening sequence owns its own timing; anything that wants it gone early\n// calls this, and a tap does the same after 1.5s.\nfunction splashOff() {\n  if (window.__splashLeave) window.__splashLeave();\n}\n\nfunction lock(msg) {\n  KEY = '';\n  LICENCES = [];\n  clearTimeout(lockTimer);\n  paintDots(0);\n  $('unlock-err').textContent = msg || '';\n  show('unlock');\n  splashOff();\n}\n\nfunction startIdle() {\n  clearTimeout(lockTimer);\n  lockTimer = setTimeout(() => { if (KEY) lock('\u0642\u0641\u0644 \u0644\u0648\u062d\u062f\u0647 \u2014 \u0627\u062f\u062e\u0644 \u0627\u0644\u0631\u0642\u0645'); }, 10 * 60 * 1000);\n}\n['click', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { if (KEY) startIdle(); }, { passive: true }));\n\n/* ---------------- first run ---------------- */\nfunction fieldErr(id, msg) {\n  const f = $(id); const e = $(id + '-err');\n  if (f) { f.classList.add('inp-bad'); if (f.focus) f.focus(); }\n  if (e) e.textContent = msg;\n}\nfunction clearFieldErrs() {\n  ['key', 'pin1', 'pin2'].forEach((id) => {\n    const f = $(id); const e = $(id + '-err');\n    if (f) f.classList.remove('inp-bad');\n    if (e) e.textContent = '';\n  });\n  const se = $('setup-err'); if (se) se.textContent = '';\n}\n$('setup-go').onclick = async () => {\n  const key = $('key').value.trim();\n  const p1 = $('pin1').value.trim();\n  const p2 = $('pin2').value.trim();\n  const err = $('setup-err');\n  clearFieldErrs();\n  if (!key) { fieldErr('key', '\u0627\u0644\u0635\u0642 \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u0627\u0644\u0623\u0648\u0644'); return; }\n  if (!/^\\d{4,6}$/.test(p1)) { fieldErr('pin1', p1 ? '\u0623\u0631\u0642\u0627\u0645 \u0628\u0633\u060c \u0645\u0646 \u0664 \u0644\u0640 \u0666' : '\u0627\u0643\u062a\u0628 \u0631\u0642\u0645 \u0633\u0631\u064a \u0645\u0646 \u0664 \u0644\u0640 \u0666 \u0623\u0631\u0642\u0627\u0645'); return; }\n  if (p1 !== p2) { fieldErr('pin2', '\u0627\u0644\u0631\u0642\u0645\u064a\u0646 \u0645\u0634 \u0632\u064a \u0628\u0639\u0636'); return; }\n  KEY = key;\n  try {\n    const r = await api('/v1/admin/list');\n    if (!r.ok) { KEY = ''; fieldErr('key', '\u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0645\u0634 \u0645\u0642\u0628\u0648\u0644 \u2014 \u0627\u062a\u0623\u0643\u062f \u0625\u0646\u0643 \u0644\u0635\u0642\u062a \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0643\u0644\u0647'); return; }\n  } catch (e) {\n    KEY = '';\n    err.textContent = '\u0645\u0641\u064a\u0634 \u0646\u062a \u2014 \u062c\u0631\u0651\u0628 \u062a\u0627\u0646\u064a';\n    return;\n  }\n  await saveVault(key, p1);\n  $('key').value = ''; $('pin1').value = ''; $('pin2').value = '';\n  enterApp();\n};\n\n/* ---------------- the PIN pad ---------------- */\nlet typed = '';\nfunction paintDots(n, bad) {\n  const len = (vaultInfo() || {}).len || 4;\n  const dots = $('dots');\n  dots.className = 'pin-dots' + (bad ? ' bad' : '');\n  dots.innerHTML = Array.from({ length: len }, (_, i) => '<i class=\"' + (i < n ? 'on' : '') + '\"></i>').join('');\n}\nfunction buildPad() {\n  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];\n  $('pad').innerHTML = keys\n    .map((k) => {\n      if (k === 'del') return '<button class=\"wide\" data-k=\"del\">\u0645\u0633\u062d</button>';\n      if (k === 'ok') return '<button class=\"wide\" data-k=\"ok\">\u0627\u0641\u062a\u062d</button>';\n      return '<button data-k=\"' + k + '\">' + k + '</button>';\n    })\n    .join('');\n  $('pad').querySelectorAll('button').forEach((b) => {\n    b.onclick = () => press(b.dataset.k);\n  });\n}\nfunction press(k) {\n  const len = (vaultInfo() || {}).len || 4;\n  if (k === 'del') { typed = typed.slice(0, -1); paintDots(typed.length); return; }\n  if (k === 'ok') { submitPin(); return; }\n  if (typed.length >= len) return;\n  typed += k;\n  paintDots(typed.length);\n  if (typed.length === len) submitPin();\n}\nasync function submitPin() {\n  const len = (vaultInfo() || {}).len || 4;\n  if (typed.length !== len) {\n    $('unlock-err').textContent = typed.length ? '\u0627\u0644\u0631\u0642\u0645 ' + len + ' \u0623\u0631\u0642\u0627\u0645' : '\u0627\u0643\u062a\u0628 \u0627\u0644\u0631\u0642\u0645';\n    paintDots(typed.length, true);\n    setTimeout(() => paintDots(typed.length), 700);\n    return;\n  }\n  const pin = typed;\n  typed = '';\n  const key = await openVault(pin);\n  if (!key) {\n    paintDots(0, true);\n    $('dots').classList.add('shake');\n    $('unlock-err').textContent = '\u0627\u0644\u0631\u0642\u0645 \u063a\u0644\u0637';\n    setTimeout(() => $('dots').classList.remove('shake'), 420);\n    return;\n  }\n  $('unlock-err').textContent = '';\n  KEY = key;\n  paintDots(0);\n  enterApp();\n}\n$('forgot').onclick = () => {\n  ask({\n    title: '\u062a\u0645\u0633\u062d \u0627\u0644\u0631\u0642\u0645 \u0648\u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0645\u0646 \u0627\u0644\u062c\u0647\u0627\u0632\u061f',\n    body: '\u0647\u062a\u0631\u062c\u0639 \u062a\u0644\u0635\u0642 \u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u062a\u0627\u0646\u064a \u0648\u062a\u062e\u062a\u0627\u0631 \u0631\u0642\u0645 \u062c\u062f\u064a\u062f. \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0639\u0644\u0649 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u0645\u0634 \u0628\u062a\u062a\u0623\u062b\u0631.',\n    ok: '\u0627\u0645\u0633\u062d',\n    danger: true,\n  }).then((yes) => {\n    if (!yes) return;\n    localStorage.removeItem(VAULT);\n    typed = '';\n    $('key').value = ''; $('pin1').value = ''; $('pin2').value = '';\n    show('setup');\n  });\n};\n\n/* ---------------- the app ---------------- */\nfunction enterApp() {\n  show('app');\n  splashOff();\n  startIdle();\n  load();\n  // The panel only asks about the recovery code once the key is open: a call\n  // before that is a call with no credential behind it.\n  if (typeof paintRecovery === 'function') paintRecovery();\n  loadActivity();\n}\n$('lock').onclick = () => lock('');\n\n/* ---------------- the owner's inbox ---------------- */\n// A row is a letter: who, when, what, and the two things he can do about it.\n// A centre that cannot get in writes one message from its lock screen. It lands\n// here as it was sent, newest first, and this is where it is answered: mark it\n// read, and reply on the centre's own WhatsApp if the panel has its number.\nfunction inboxWhen(iso) {\n  const d = new Date(String(iso || ''));\n  if (!Number.isFinite(d.getTime())) return '';\n  const mins = Math.round((Date.now() - d.getTime()) / 60000);\n  if (mins < 1) return '\u062f\u0644\u0648\u0642\u062a\u064a';\n  if (mins < 60) return `\u0645\u0646 ${mins} \u062f\u0642\u064a\u0642\u0629`;\n  if (mins < 60 * 24) return `\u0645\u0646 ${Math.round(mins / 60)} \u0633\u0627\u0639\u0629`;\n  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });\n}\n// One row per letter, drawn on the messages page the envelope opens: who,\n// when, what, and the two things he can do about it.\nfunction inboxRowsHtml(rows) {\n  return rows\n    .map(\n      (m) => `<div class=\"inbox-row${m.read_at ? '' : ' unread'}\" data-id=\"${m.id}\">\n          <div class=\"inbox-head\"><b>${esc(m.name || '\u0633\u0646\u062a\u0631')}</b>\n            ${m.code ? `<span class=\"muted\" dir=\"ltr\">${esc(m.code)}</span>` : ''}\n            <span class=\"muted\">${esc(inboxWhen(m.at))}</span></div>\n          <p class=\"inbox-text\">${esc(m.text)}</p>\n          ${m.reply ? `<p class=\"hint\">\u0631\u062f\u0651\u0643: ${esc(m.reply)}</p>` : ''}\n          <div class=\"inbox-acts\">\n            ${m.read_at ? '' : `<button class=\"link\" data-read=\"${m.id}\">\u0639\u0644\u0651\u0645\u0647 \u0645\u0642\u0631\u0648\u0621</button>`}\n            <input data-reply-in=\"${m.id}\" placeholder=\"\u0631\u062f \u0642\u0635\u064a\u0631\u2026\">\n            <button class=\"ghost\" data-reply=\"${m.id}\" data-phone=\"${esc(m.phone || '')}\">\u0627\u0628\u0639\u062a \u0627\u0644\u0631\u062f</button>\n          </div>\n        </div>`,\n    )\n    .join('');\n}\n\n// The count on the envelope: the number of unread letters, and nothing at all\n// when there are none \u2014 the same rule as the app's badge.\nasync function refreshUnread() {\n  try {\n    const r = await api('/v1/admin/messages?limit=1');\n    if (!r.ok) return;\n    const d = await r.json();\n    const b = $('msgs-badge');\n    if (!b) return;\n    b.textContent = d.unread > 99 ? '99+' : String(d.unread || '');\n    b.hidden = !d.unread;\n  } catch (e) {}\n}\n\n// Every letter across every centre, newest first, with a switch for the new\n// ones only. This is the only place messages live: the envelope at the top\n// opens it, and the centres tab shows centres.\nlet MSGS_UNREAD = false;\nasync function loadMsgs() {\n  const list = $('msgs-list');\n  if (!list) return;\n  try {\n    const r = await api('/v1/admin/messages?limit=200');\n    if (!r.ok) return;\n    const d = await r.json();\n    const rows = (d.rows || []).filter((m) => (MSGS_UNREAD ? !m.read_at : true));\n    const b = $('msgs-badge');\n    if (b) {\n      b.textContent = d.unread > 99 ? '99+' : String(d.unread || '');\n      b.hidden = !d.unread;\n    }\n    list.innerHTML =\n      '<h3>\u0631\u0633\u0627\u064a\u0644 \u0627\u0644\u0633\u0646\u0627\u062a\u0631 <span class=\"pill\"' + (d.unread ? '' : ' hidden') + '>' + (d.unread || 0) + ' \u062c\u062f\u064a\u062f</span></h3>' +\n      (rows.length ? inboxRowsHtml(rows) : '<p class=\"hint\">\u0645\u0641\u064a\u0634 \u0631\u0633\u0627\u064a\u0644' + (MSGS_UNREAD ? ' \u062c\u062f\u064a\u062f\u0629' : '') + '.</p>') +\n      '<button class=\"ghost\" id=\"msgs-refresh\">\u062d\u062f\u0651\u062b</button>';\n    const rf = $('msgs-refresh');\n    if (rf) rf.onclick = () => loadMsgs();\n  } catch (e) {}\n  if (!$('tab-msgs').classList.contains('hidden')) fillPage();\n}\n$('msgs').onclick = () => { tab('msgs'); loadMsgs(); };\n$('alerts').onclick = () => { tab('alerts'); paintRenew(); paintAlerts(); };\n$('alerts-reload').onclick = () => { load(); };\n$('msgs-unread').onclick = () => { MSGS_UNREAD = !MSGS_UNREAD; $('msgs-unread').classList.toggle('on', MSGS_UNREAD); loadMsgs(); };\ndocument.addEventListener('click', async (e) => {\n  const readBtn = e.target.closest('[data-read]');\n  if (readBtn) {\n    try {\n      const r = await api('/v1/admin/messages/read', { method: 'POST', body: JSON.stringify({ id: Number(readBtn.dataset.read) }) });\n      if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0639\u0644\u0651\u0645\u0647 \u0645\u0642\u0631\u0648\u0621');\n      await loadMsgs();\n    } catch (err) {}\n    return;\n  }\n  const replyBtn = e.target.closest('[data-reply]');\n  if (replyBtn) {\n    const id = Number(replyBtn.dataset.reply);\n    const input = document.querySelector(`[data-reply-in=\"${id}\"]`);\n    const text = String((input && input.value) || '').trim();\n    if (!text) return toast('\u0627\u0643\u062a\u0628 \u0627\u0644\u0631\u062f \u0627\u0644\u0623\u0648\u0644');\n    try {\n      const r = await api('/v1/admin/messages/reply', { method: 'POST', body: JSON.stringify({ id, text }) });\n      if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u062d\u0641\u0638 \u0627\u0644\u0631\u062f');\n      // The reply has to reach the centre, not only the record: it goes out on\n      // the centre's own WhatsApp when the panel has a number for it.\n      const digits = String(replyBtn.dataset.phone || '').replace(/[^0-9]/g, '');\n      if (digits) window.open(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');\n      else toast('\u0627\u062a\u062d\u0641\u0638 \u0627\u0644\u0631\u062f \u2014 \u0627\u0644\u0633\u0646\u062a\u0631 \u0645\u0644\u0648\u0634 \u0631\u0642\u0645 \u0641\u064a \u0627\u0644\u0628\u0627\u0646\u0644');\n      await loadMsgs();\n    } catch (err) {}\n  }\n});\nsetInterval(() => { refreshUnread(); }, 60000);\n\nlet FILTER = 'all';\nlet QUERY = '';\nlet LISTFAIL = '';\nlet LOADING = false;\n\nconst daysLeft = (iso) => {\n  if (!iso) return null;\n  const d = new Date(String(iso) + 'T00:00:00');\n  if (!isFinite(d.getTime())) return null;\n  const now = new Date();\n  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());\n  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());\n  return Math.round((a - b) / 86400000);\n};\n\nasync function load() {\n  LOADING = !LICENCES.length;\n  if (LOADING) paint();\n  refreshUnread();\n  $('listerr').textContent = '';\n  LISTFAIL = '';\n  let data;\n  try {\n    const r = await api('/v1/admin/list');\n    if (!r.ok) throw new Error('list ' + r.status);\n    data = await r.json();\n    if (!data || !Array.isArray(data.licences)) throw new Error('bad list');\n  } catch (e) {\n    // A failed call is not an empty list. Never say \u00ab\u0645\u0641\u064a\u0634 \u0633\u0646\u0627\u062a\u0631\u00bb for a failure:\n    // he would read that as his centres being gone.\n    LISTFAIL = '\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u062c\u064a\u0628 \u0627\u0644\u0633\u0646\u0627\u062a\u0631';\n    LOADING = false;\n    paint();\n    return;\n  }\n  // A rotated centre lives on as its replacement; the retired row is history.\n  LICENCES = (data.licences || []).filter((l) => l.state !== 'retired');\n  LOADING = false;\n  paint();\n  loadMoney();\n}\n\n// The money the whole panel has taken, not only one centre: the month and the\n// year, at the top where he looks first. It used to be nowhere at all.\nasync function loadMoney() {\n  const el = $('money-total');\n  if (!el) return;\n  let d;\n  try {\n    const r = await api('/v1/admin/payments');\n    if (!r.ok) throw new Error('pay');\n    d = await r.json();\n  } catch (e) { el.textContent = ''; return; }\n  // The server answers with a list of {month,total}; an object was assumed here,\n  // so every lookup missed and the header read zero over a centre that had paid.\n  const raw = d.months || [];\n  const months = Array.isArray(raw)\n    ? raw.reduce((m, x) => { if (x && x.month) m[String(x.month)] = Number(x.total || 0); return m; }, {})\n    : raw;\n  const month = new Date().toISOString().slice(0, 7);\n  const year = month.slice(0, 4);\n  const mTotal = Number(months[month] || 0);\n  const yTotal = Object.keys(months).filter((k) => k.startsWith(year)).reduce((n, k) => n + Number(months[k] || 0), 0);\n  el.textContent = '\u062a\u062d\u0635\u064a\u0644 \u0627\u0644\u0634\u0647\u0631 ' + egp(mTotal) + ' \u00b7 \u0627\u0644\u0633\u0646\u0629 ' + egp(yTotal);\n}\n\nfunction paint() {\n  const on = LICENCES.filter((l) => phaseOf(l) === 'ok').length;\n  const off = LICENCES.length - on;\n  $('counts').textContent = LISTFAIL\n    ? '\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u062c\u064a\u0628 \u0627\u0644\u0633\u0646\u0627\u062a\u0631'\n    : LOADING\n      ? '\u0628\u0646\u062c\u064a\u0628 \u0627\u0644\u0633\u0646\u0627\u062a\u0631\u2026'\n      : LICENCES.length\n        ? LICENCES.length + ' \u0633\u0646\u062a\u0631 \u00b7 ' + on + ' \u0634\u063a\u0627\u0644' + (off ? ' \u00b7 ' + off + ' \u0645\u0648\u0642\u0641' : '')\n        : '\u0645\u0641\u064a\u0634 \u0633\u0646\u0627\u062a\u0631 \u0644\u0633\u0647';\n  if (LOADING) {\n    $('list').innerHTML = '<div class=\"skel\"></div><div class=\"skel\"></div><div class=\"skel\"></div>';\n    $('renew').innerHTML = '';\n    paintAlerts(0);\n    return;\n  }\n  paintRenew();\n  if (LISTFAIL) {\n    $('list').innerHTML =\n      '<div class=\"fail\"><p>' + esc(LISTFAIL) + ' \u2014 \u064a\u0645\u0643\u0646 \u0627\u0644\u0646\u062a \u0642\u0637\u0639. \u0627\u0644\u0633\u0646\u0627\u062a\u0631 \u0639\u0644\u0649 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u0632\u064a \u0645\u0627 \u0647\u064a.</p>' +\n      '<button id=\"retry\">\u062c\u0631\u0651\u0628 \u062a\u0627\u0646\u064a</button></div>';\n    $('retry').onclick = () => load();\n    return;\n  }\n  const rows = LICENCES.filter(matches);\n  $('list').innerHTML = LICENCES.length\n    ? rows.length\n      ? rows.map(cardHTML).join('')\n      : '<div class=\"card empty\">\u0645\u0641\u064a\u0634 \u0633\u0646\u062a\u0631 \u0645\u0637\u0627\u0628\u0642 \u0644\u0644\u0641\u0644\u062a\u0631 \u062f\u0647.</div>'\n    : '<div class=\"card empty\">\u0645\u0641\u064a\u0634 \u0633\u0646\u0627\u062a\u0631 \u0645\u062a\u0633\u062c\u0644\u0629. \u00ab+ \u0627\u0634\u062a\u0631\u0627\u0643 \u062c\u062f\u064a\u062f\u00bb \u0628\u064a\u0641\u062a\u062d \u0627\u0634\u062a\u0631\u0627\u0643 \u0644\u0633\u0646\u062a\u0631.</div>';\n  $('list').querySelectorAll('[data-open]').forEach((b) => {\n    b.onclick = () => openCentre(b.dataset.open);\n  });\n  $('list').querySelectorAll('[data-act]').forEach((b) => {\n    b.onclick = () => {\n      const l = LICENCES.find((x) => x.centre === b.dataset.centre);\n      const act = b.dataset.act;\n      if (act === 'link') return openLink(l);\n      if (act === 'devices') return openDevices(l);\n      if (act === 'renew') return openRenew(l);\n      if (act === 'state') return toggleState(l);\n    };\n  });\n}\n\nfunction matches(l) {\n  const phase = phaseOf(l);\n  if (FILTER === 'active' && phase !== 'ok') return false;\n  if (FILTER === 'suspended' && !(phase === 'held' || phase === 'locked')) return false;\n  if (FILTER === 'soon' && !(phase === 'expiring' || phase === 'grace')) return false;\n  const q = QUERY.trim().toLowerCase();\n  if (!q) return true;\n  return [l.name, l.phone, l.code, l.centre].some((v) => String(v || '').toLowerCase().includes(q));\n}\n\n// Who to chase today: stopped centres, and licences that end within a week or\n// have already ended. At most five, the most urgent first.\nfunction paintRenew() {\n  const box = $('renew');\n  if (LISTFAIL) { box.innerHTML = ''; return; }\n  const late = LICENCES.filter((l) => l.state !== 'active' || (daysLeft(l.paidUntil) !== null && daysLeft(l.paidUntil) < 0));\n  const soon = LICENCES.filter((l) => l.state === 'active' && daysLeft(l.paidUntil) !== null && daysLeft(l.paidUntil) >= 0 && daysLeft(l.paidUntil) <= 7);\n  const items = late.concat(soon).slice(0, 5);\n  if (!items.length) { box.innerHTML = '<div class=\"card\"><p class=\"hint\">\u0643\u0644 \u062d\u0627\u062c\u0629 \u062a\u0645\u0627\u0645 \u2014 \u0645\u0641\u064a\u0634 \u0633\u0646\u062a\u0631 \u0645\u062d\u062a\u0627\u062c \u0645\u062a\u0627\u0628\u0639\u0629.</p></div>'; paintAlerts(0); return; }\n  box.innerHTML =\n    '<div class=\"card renew\"><h4>' + (late.length ? '\u0645\u062d\u062a\u0627\u062c\u064a\u0646 \u0645\u062a\u0627\u0628\u0639\u0629' : '\u0642\u0631\u0628\u0648\u0627 \u064a\u062e\u0644\u0635\u0648\u0627') + '</h4>' +\n    items.map((l) => {\n      const d = daysLeft(l.paidUntil);\n      const label = l.state !== 'active' ? '\u0645\u0648\u0642\u0648\u0641' : d === null ? '\u0645\u0641\u064a\u0634 \u062a\u0627\u0631\u064a\u062e' : d < 0 ? '\u062e\u0644\u0635 \u0645\u0646 ' + Math.abs(d) + ' \u064a\u0648\u0645' : d === 0 ? '\u0628\u064a\u062e\u0644\u0635 \u0627\u0644\u0646\u0647\u0627\u0631\u062f\u0647' : '\u0628\u0627\u0642\u064a ' + d + ' \u064a\u0648\u0645';\n      return '<div class=\"r' + (l.state !== 'active' || (d !== null && d < 0) ? ' late' : '') + '\" data-open=\"' + esc(l.centre) + '\"><b>' + esc(l.name || l.centre.slice(0, 8)) + '</b><span>' + esc(label) + '</span></div>';\n    }).join('') + '</div>';\n  box.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openCentre(b.dataset.open)));\n  paintAlerts(items.length);\n  if (!$('tab-alerts').classList.contains('hidden')) fillPage();\n}\n\n// The bell carries the same number the notifications page opens on: what is\n// stopped, what has run out, what ends within a week. Nothing at zero.\nfunction paintAlerts(n) {\n  const b = $('alerts-badge');\n  if (!b) return;\n  const count = typeof n === 'number' ? n : 0;\n  b.textContent = count > 99 ? '99+' : String(count || '');\n  b.hidden = !count;\n}\n\n// The three states the app itself lives by (js/licence-core.js): working, the\n// middle state (a panel stop, or an expiry inside the twenty days), and the\n// lock. The badge is read off the same numbers, so the panel and the phone never\n// disagree about a centre.\nconst WARN_DAYS = 7, GRACE_DAYS = 10, HOLD_DAYS = 20;\nfunction phaseOf(l) {\n  const d = daysLeft(l.paidUntil);\n  if (l.state !== 'active') return 'held';\n  if (d === null) return 'ok';\n  if (d < -HOLD_DAYS) return 'locked';\n  if (d < -GRACE_DAYS) return 'held';\n  if (d < 0) return 'grace';\n  if (d <= WARN_DAYS) return 'expiring';\n  return 'ok';\n}\nfunction cardHTML(l) {\n  const name = l.name || '\u0633\u0646\u062a\u0631 \u0628\u062f\u0648\u0646 \u0627\u0633\u0645';\n  const state = l.state === 'active';\n  const logo = l.logo\n    ? '<img class=\"logo\" src=\"' + esc(l.logo) + '\" alt=\"\">'\n    : '<span class=\"logo none\">?</span>';\n  const d = daysLeft(l.paidUntil);\n  // The badge follows the app's own rule (js/licence-core.js), not the paid date\n  // alone: warn seven days before it, work through ten days of grace, hold the\n  // centre (reads, prints, collects, no new business) to twenty days, and lock\n  // after that. A panel stop lands on the same middle state. Red is only the lock.\n  const phase = phaseOf(l);\n  const pillTone = phase === 'locked' ? 'off' : phase === 'ok' ? 'on' : 'warn';\n  const pillWord = phase === 'locked' || phase === 'held' ? '\u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0645\u0648\u0642\u0641 \u0645\u0624\u0642\u062a\u064b\u0627' : phase === 'grace' ? '\u0627\u0644\u0645\u0647\u0644\u0629 \u0634\u063a\u0627\u0644\u0629' : phase === 'expiring' ? '\u0642\u0631\u0628 \u064a\u062e\u0644\u0635' : '\u0634\u063a\u0627\u0644';\n  const idLine = phase === 'locked' ? '\u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u062e\u0644\u0635 \u2014 \u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0645\u0642\u0641\u0648\u0644' : phase === 'held' ? '\u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0648\u0627\u0642\u0641 \u2014 \u0644\u0633\u0647 \u0628\u064a\u0642\u0631\u0623 \u0648\u064a\u0637\u0628\u0639 \u0648\u064a\u062d\u0635\u0651\u0644' : phase === 'grace' ? '\u0627\u0644\u0645\u0647\u0644\u0629 \u0634\u063a\u0627\u0644\u0629 \u2014 \u0641\u0627\u0636\u0644 ' + Math.max(0, GRACE_DAYS + d) + ' \u064a\u0648\u0645' : d === null ? '\u0645\u0641\u064a\u0634 \u062a\u0627\u0631\u064a\u062e \u0627\u0634\u062a\u0631\u0627\u0643' : d === 0 ? '\u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0628\u064a\u062e\u0644\u0635 \u0627\u0644\u0646\u0647\u0627\u0631\u062f\u0647' : '\u0641\u0627\u0636\u0644 ' + d + ' \u064a\u0648\u0645 \u0641\u064a \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643';\n  return (\n    '<div class=\"centre\">' +\n    '<button class=\"head\" data-open=\"' + esc(l.centre) + '\" type=\"button\">' + logo + '<div class=\"who\">' +\n    '<div class=\"nm\">' + esc(name) + '</div>' +\n    '<div class=\"id\">' + idLine + '</div>' +\n    '</div><span class=\"pill ' + pillTone + '\">' + pillWord + '</span></button>' +\n    '<div class=\"meta\">' + esc(prettyVals(l.plan) || '\u2014') + ' <span class=\"dim\">\u00b7</span> \u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f ' + esc(ddmm(l.paidUntil) || '\u2014') + '</div>' +\n    // The money he took from this centre: the last amount he charged and what\n    // the month has brought in from it. It used to live only in the log.\n    '<div class=\"meta money-line\">' + (Number(l.lastAmount || 0) > 0 ? '\u0622\u062e\u0631 \u062f\u0641\u0639\u0629 ' + esc(egp(l.lastAmount)) + (l.lastPaidAt ? ' <span class=\"dim\">\u00b7</span> ' + esc(ddmm(l.lastPaidAt)) : '') : '\u0645\u0641\u064a\u0634 \u062f\u0641\u0639\u0629 \u0645\u062a\u0633\u062c\u0644\u0629') +\n    (Number(l.monthTotal || 0) > 0 ? ' <span class=\"dim\">\u00b7</span> \u0627\u0644\u0634\u0647\u0631 \u062f\u0647 ' + esc(egp(l.monthTotal)) : '') + '</div>' +\n    '<div class=\"meta dim\">' + (l.devices || 0) + ' \u0645\u0646 ' + (l.deviceCap || 8) + ' \u062c\u0647\u0627\u0632' + (l.phone ? ' <span class=\"dim\">\u00b7</span> <a class=\"tap\" dir=\"ltr\" href=\"tel:' + esc(String(l.phone).replace(/[^+0-9]/g, '')) + '\">' + esc(l.phone) + '</a>' : '') +\n    (l.site ? ' <span class=\"dim\">\u00b7</span> <a class=\"tap\" dir=\"ltr\" href=\"' + esc(l.site) + '\" target=\"_blank\" rel=\"noopener\">' + esc(String(l.site).replace(/^https?:\\/\\//, '').replace(/\\/$/, '')) + '</a>' : '') + '</div>' +\n    (l.note ? '<div class=\"note-line\">' + esc(l.note) + '</div>' : '') +\n    (l.appVer ? '<div class=\"ver-line\">\u0646\u0633\u062e\u0629 \u0627\u0644\u062a\u0637\u0628\u064a\u0642 ' + esc(l.appVer) + '</div>' : '') +\n    '<div class=\"acts\">' +\n    '<button class=\"gold\" data-act=\"renew\" data-centre=\"' + esc(l.centre) + '\">\u062a\u062c\u062f\u064a\u062f</button>' +\n    '<button data-act=\"link\" data-centre=\"' + esc(l.centre) + '\">\u0644\u064a\u0646\u0643 \u0627\u0644\u0633\u0646\u062a\u0631</button>' +\n    '<button data-act=\"devices\" data-centre=\"' + esc(l.centre) + '\">\u0627\u0644\u0623\u062c\u0647\u0632\u0629</button>' +\n    '<button class=\"' + (state ? 'stop' : 'start') + '\" data-act=\"state\" data-centre=\"' + esc(l.centre) + '\">' + (state ? '\u0648\u0642\u0651\u0641' : '\u0634\u063a\u0651\u0644') + '</button>' +\n    '</div></div>'\n  );\n}\n\n// A search box with no way out of it: with text that matches nothing the list\n// says \u00ab\u0645\u0641\u064a\u0634 \u0633\u0646\u062a\u0631 \u0645\u0637\u0627\u0628\u0642\u00bb and the only way back was to select and delete it.\nfunction paintQClear() {\n  const c = $('q-clear');\n  if (c) c.hidden = !String($('q').value || '').trim();\n}\n$('q').oninput = () => { QUERY = $('q').value; paintQClear(); if (!LISTFAIL) paint(); };\n$('q-clear').onclick = () => {\n  $('q').value = '';\n  QUERY = '';\n  paintQClear();\n  $('q').focus();\n  if (!LISTFAIL) paint();\n};\npaintQClear();\n$('chips').querySelectorAll('button').forEach((b) => {\n  b.onclick = () => {\n    FILTER = b.dataset.f;\n    $('chips').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));\n    if (!LISTFAIL) paint();\n  };\n});\n// \u00ab\u062a\u0635\u062f\u064a\u0631\u00bb writes the file from the list already on the screen, so it cannot\n// fail on a call the list did not need, and it says what it wrote: the count\n// and the file name stay on the page after the toast has gone.\n$('export').onclick = () => {\n  const out = $('exp-out');\n  if (!LICENCES.length) {\n    toast('\u0645\u0641\u064a\u0634 \u0633\u0646\u0627\u062a\u0631 \u062a\u0635\u062f\u0651\u0631\u0647\u0627');\n    if (out) out.textContent = '\u0645\u0641\u064a\u0634 \u0633\u0646\u0627\u062a\u0631 \u0641\u064a \u0627\u0644\u0642\u0627\u064a\u0645\u0629 \u2014 \u0645\u0641\u064a\u0634 \u0645\u0644\u0641 \u0627\u062a\u0639\u0645\u0644.';\n    return;\n  }\n  toast('\u0628\u064a\u062a\u062c\u0647\u0651\u0632\u2026');\n  try {\n    const cell = (v) => '\"' + String(v == null ? '' : v).replace(/\"/g, '\"\"') + '\"';\n    const head = ['\u0627\u0644\u0627\u0633\u0645', '\u0627\u0644\u0643\u0648\u062f', 'centre id', '\u0627\u0644\u062e\u0637\u0629', '\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f', '\u0627\u0644\u062d\u0627\u0644\u0629', '\u062d\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629', '\u0627\u0644\u0623\u062c\u0647\u0632\u0629', '\u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646', '\u0627\u0644\u0645\u0648\u0642\u0639', '\u0622\u062e\u0631 \u062f\u0641\u0639\u0629', '\u062a\u0627\u0631\u064a\u062e\u0647\u0627', '\u062a\u062d\u0635\u064a\u0644 \u0627\u0644\u0634\u0647\u0631', '\u0645\u0644\u0627\u062d\u0638\u0629'];\n    const lines = [head.map(cell).join(',')];\n    for (const l of LICENCES) {\n      lines.push([\n        l.name || '',\n        l.code || '',\n        l.centre || '',\n        PLAN_LABEL[l.plan] || l.plan || '',\n        l.paidUntil || '',\n        STATE_AR[l.state] || l.state || '',\n        String(l.deviceCap || ''),\n        String(l.devices || 0),\n        l.phone || '',\n        l.site || '',\n        Number(l.lastAmount || 0) ? egp(l.lastAmount) : '',\n        l.lastPaidAt || '',\n        Number(l.monthTotal || 0) ? egp(l.monthTotal) : '',\n        l.note || '',\n      ].map(cell).join(','));\n    }\n    const name = 'octode-centres-' + new Date().toISOString().slice(0, 10) + '.csv';\n    const blob = new Blob(['\\ufeff' + lines.join('\\r\\n')], { type: 'text/csv;charset=utf-8' });\n    const a = document.createElement('a');\n    a.href = URL.createObjectURL(blob);\n    a.download = name;\n    document.body.appendChild(a);\n    a.click();\n    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);\n    if (out) out.textContent = '\u0627\u062a\u0635\u062f\u0651\u0631 ' + name + ' \u2014 ' + LICENCES.length + ' \u0633\u0646\u062a\u0631.';\n    toast('\u0627\u062a\u0635\u062f\u0651\u0631');\n  } catch (e) {\n    toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0635\u062f\u0651\u0631');\n    if (out) out.textContent = '\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0635\u062f\u0651\u0631 \u2014 \u062c\u0631\u0651\u0628 \u062a\u0627\u0646\u064a.';\n  }\n};\n\nconst ddmm = (iso) => (iso ? String(iso).split('-').reverse().join('/') : '');\n\nasync function toggleState(l) {\n  const next = l.state === 'active' ? 'suspended' : 'active';\n  if (next === 'suspended') {\n    const yes = await ask({\n      title: '\u062a\u0648\u0642\u0641 \u00ab' + (l.name || l.centre.slice(0, 8)) + '\u00bb\u061f',\n      body: '\u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0639\u0646\u062f \u0627\u0644\u0633\u0646\u062a\u0631 \u0628\u064a\u0642\u0641 \u0639\u0646 \u0627\u0644\u0628\u064a\u0639: \u0645\u0641\u064a\u0634 \u062d\u062c\u0632 \u062c\u062f\u064a\u062f \u0648\u0644\u0627 \u062a\u0639\u062f\u064a\u0644\u060c \u0648\u0627\u0644\u0637\u0628\u0627\u0639\u0629 \u0648\u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0643\u0644\u0647\u0627 \u0632\u064a \u0645\u0627 \u0647\u064a. \u0627\u0644\u0644\u064a \u0639\u0644\u064a\u0647 \u0628\u0627\u0642\u064a \u064a\u0642\u062f\u0631 \u064a\u062d\u0635\u0651\u0644\u0647 \u2014 \u0627\u0644\u062a\u062d\u0635\u064a\u0644 \u0634\u063a\u0627\u0644 \u0648\u0647\u0648 \u0645\u0648\u0642\u0648\u0641. \u062a\u0631\u062c\u0651\u0639\u0647\u0627 \u0628\u0640 \u00ab\u0634\u063a\u0651\u0644\u00bb.',\n      ok: '\u0648\u0642\u0651\u0641',\n      danger: true,\n    });\n    if (!yes) return;\n  }\n  try {\n    const r = await api('/v1/admin/state', { method: 'POST', body: JSON.stringify({ centre: l.centre, state: next }) });\n    if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u063a\u064a\u0631 \u0627\u0644\u062d\u0627\u0644\u0629');\n  } catch (e) { return; }\n  toast(next === 'active' ? '\u0634\u063a\u0627\u0644' : '\u0627\u062a\u0648\u0642\u0641');\n  load();\n  loadActivity();\n}\n\n/* ---------------- one centre, everything about it ---------------- */\nlet CP_DATA = null;\nasync function openCentre(centre) {\n  show('centrepage');\n  const body = $('cp-body');\n  body.innerHTML = '<div class=\"card empty\">\u0628\u062c\u064a\u0628 \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u0646\u062a\u0631\u2026</div>';\n  let d;\n  try {\n    const r = await api('/v1/admin/centre?centre=' + encodeURIComponent(centre));\n    d = await r.json();\n    if (!r.ok) { body.innerHTML = '<div class=\"card empty\">\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u062c\u064a\u0628 \u0627\u0644\u0633\u0646\u062a\u0631 \u062f\u0647</div>'; return; }\n  } catch (e) {\n    body.innerHTML = '<div class=\"card empty\">\u0645\u0641\u064a\u0634 \u0646\u062a</div>';\n    return;\n  }\n  CP_DATA = d;\n  renderCentre();\n}\n// Draws the page from the payload it already has. Every change made here redraws\n// at once instead of asking again: a refetch straight after a write can land on\n// a read that has not caught up, and the phone he just fixed looks untouched.\nfunction renderCentre() {\n  const d = CP_DATA;\n  if (!d) return;\n  const body = $('cp-body');\n  const lic = d.licence || {};\n  const state = lic.state === 'active';\n  const name = d.name || '\u0633\u0646\u062a\u0631 \u0628\u062f\u0648\u0646 \u0627\u0633\u0645';\n  const logo = d.logo\n    ? '<span class=\"logo-big\"><img src=\"' + esc(d.logo) + '\" alt=\"\"></span>'\n    : '<span class=\"logo logo-big\" style=\"color:var(--muted)\">?</span>';\n  $('cp-sub').textContent = name;\n  const devRows = (d.devices || []).length\n    ? d.devices.map((x) =>\n        '<div class=\"row\"><div class=\"who\"><div class=\"mono\" style=\"font-size:12.5px\">' + esc(shortId(x.device, 12) || '\u062c\u0647\u0627\u0632') + '</div>' +\n        '<div class=\"who-sub\">\u0623\u0648\u0644 \u0645\u0631\u0629 ' + esc(when(x.first_seen)) + ' \u00b7 \u0622\u062e\u0631 \u0645\u0631\u0629 ' + esc(when(x.last_seen)) + (x.app_ver ? ' \u00b7 \u0646\u0633\u062e\u0629 ' + esc(x.app_ver) : '') + '</div></div>' +\n        (Number(x.blocked || 0)\n          ? '<span class=\"muted\" style=\"font-size:12px\">\u0645\u062a\u0634\u0627\u0644</span> <button class=\"ghost\" data-back=\"' + esc(x.device) + '\">\u0631\u062c\u0651\u0639 \u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646</button>'\n          : '<button class=\"ghost\" data-rm=\"' + esc(x.device) + '\">\u0634\u064a\u0644</button>') + '</div>',\n      ).join('')\n    : '<div class=\"empty\">\u0645\u0641\u064a\u0634 \u0623\u062c\u0647\u0632\u0629 \u0645\u0633\u062c\u0644\u0629.</div>';\n  const actRows = (d.activity || []).length\n    ? d.activity.map((x) =>\n        '<div class=\"act\"><div class=\"who\"><div class=\"what\">' + esc(ACTION[x.action] || x.action) + '</div>' +\n        '<div class=\"who-sub\">' + esc(prettyVals(x.after)) + '</div></div>' +\n        '<div class=\"when\">' + esc(whenAr(x.at)) + '</div></div>',\n      ).join('')\n    : '<div class=\"empty\">\u0645\u0641\u064a\u0634 \u062d\u0631\u0643\u0629 \u0644\u0633\u0647.</div>';\n  const money = (n) => (Number(n || 0) ? Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0') + ' \u062c.\u0645';\n  const today = new Date().toISOString().slice(0, 10);\n  const thisMonth = today.slice(0, 7);\n  const pays = d.payments || [];\n  const monthTotal = pays.filter((x) => String(x.paid_at || '').slice(0, 7) === thisMonth).reduce((a, x) => a + Number(x.amount || 0), 0);\n  const payRows = pays.length\n    ? pays.slice(0, 12).map((x) =>\n        '<div class=\"pay-row\"><div><b>' + esc(egp(x.amount)) + '</b>' + (x.note ? ' <span>' + esc(x.note) + '</span>' : '') + '</div>' +\n        '<span>' + esc(ddmm(x.paid_at) || '') + '</span>' +\n        '<button class=\"ghost small\" data-rcpt=\"' + esc(String(x.id)) + '\">\u0625\u064a\u0635\u0627\u0644</button></div>',\n      ).join('')\n    : '';\n\n  // Everything the centre is, in one block, so the owner reads one card instead\n  // of hunting through five: who they are, how to reach them, the letters their\n  // papers carry, their code, the phones they run on, and what they bought.\n  const devCount = (d.devices || []).filter((x) => !Number(x.blocked || 0)).length;\n  const devCap = lic.deviceCap || 8;\n  const devLine = (d.devices || []).length\n    ? d.devices.map((x) => '<div class=\"kv sub\"><span class=\"mono\" dir=\"ltr\">' + esc(shortId(x.device, 10) || '\u062c\u0647\u0627\u0632') + '</span><b>' + esc(whenAr(x.last_seen) || '\u2014') + '</b></div>').join('')\n    : '<div class=\"kv sub\"><span>\u0645\u0641\u064a\u0634 \u0623\u062c\u0647\u0632\u0629 \u0645\u0633\u062c\u0644\u0629 \u0644\u0633\u0647</span><b></b></div>';\n  const ident =\n    '<div class=\"card\" id=\"cp-ident\"><h3>\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u0646\u062a\u0631</h3>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0627\u0633\u0645</span><b>' + esc(name) + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646</span><b>' + (d.phone ? '<a class=\"tap mono\" dir=\"ltr\" href=\"tel:' + esc(String(d.phone).replace(/[^+0-9]/g, '')) + '\">' + esc(d.phone) + '</a>' : '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0645\u0648\u0642\u0639</span><b>' + (d.site ? '<a class=\"tap\" dir=\"ltr\" href=\"' + esc(d.site) + '\" target=\"_blank\" rel=\"noopener\">' + esc(String(d.site).replace(/^https?:\\/\\//, '').replace(/\\/$/, '')) + '</a>' : '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0639\u0646\u0648\u0627\u0646</span><b>' + esc(d.address || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0625\u064a\u0645\u064a\u0644</span><b>' + (d.email ? '<a class=\"tap\" dir=\"ltr\" href=\"mailto:' + esc(d.email) + '\">' + esc(d.email) + '</a>' : '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u062d\u0631\u0648\u0641 \u0627\u0644\u0648\u0631\u0642</span><b class=\"mono\" dir=\"ltr\">' + esc(d.paperCode || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631</span>' + (lic.code\n      ? '<b class=\"mono\" dir=\"ltr\" style=\"font-size:12px;unicode-bidi:isolate\">' + esc(lic.code) + '</b>'\n      : '<b style=\"font-size:12px;line-height:1.6\">\u0645\u0634 \u0647\u0646\u0627 \u2014 \u0627\u062a\u0641\u062a\u062d \u0645\u0646 \u0644\u064a\u0646\u0643\u060c \u0648\u0627\u0644\u0643\u0648\u062f \u0639\u0644\u0649 \u062a\u0644\u064a\u0641\u0648\u0646 \u0627\u0644\u0645\u062f\u064a\u0631.</b>') + '</div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0623\u062c\u0647\u0632\u0629</span><b>' + devCount + ' \u0645\u0646 ' + devCap + '</b></div>' +\n    devLine +\n    '<div class=\"kv\"><span>\u0627\u0644\u062e\u0637\u0629</span><b>' + esc(prettyVals(lic.plan) || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f</span><b>' + esc(ddmm(lic.paidUntil) || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u062a\u0639\u0645\u0644</span><b>' + esc(ddmm(lic.startedAt) || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0622\u062e\u0631 \u062a\u062d\u062f\u064a\u062b</span><b>' + esc(whenAr(lic.updatedAt) || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0629</span><b>' + esc(lic.note || '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0646\u0633\u062e\u0629 \u0627\u0644\u062a\u0637\u0628\u064a\u0642</span><b>' + esc(d.appVer || '\u2014') + '</b></div>' +\n    '</div>';\n\n  body.innerHTML =\n    '<div class=\"cp-head\">' + logo + '<div class=\"who\"><b>' + esc(name) + '</b>' +\n    (shortId(d.centre || lic.centre) ? '<span class=\"mono\">' + esc(shortId(d.centre || lic.centre)) + '</span>' : '') + '</div>' +\n    '<span class=\"pill ' + (state ? 'on' : 'off') + '\">' + (state ? '\u0634\u063a\u0627\u0644' : '\u0645\u0648\u0642\u0648\u0641') + '</span></div>' +\n    ident +\n\n    // The plan, the paid-until date, the start and the last update are in the\n    // block above now. Repeating them here made one page read twice, so this\n    // card is only what he does: renew.\n    '<div class=\"card\"><button id=\"cp-renew\">\u062a\u062c\u062f\u064a\u062f \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643</button></div>' +\n\n    '<div class=\"card\"><h3>\u0645\u0644\u0627\u062d\u0638\u0629</h3>' +\n    '<input id=\"cp-note\" value=\"' + esc(lic.note || '') + '\" placeholder=\"\u0645\u062b\u0627\u0644: \u062f\u0641\u0639 \u0643\u0627\u0634 \u0663 \u0634\u0647\u0648\u0631\u060c \u0643\u0644\u0645 \u0623\u062d\u0645\u062f\">' +\n    '<button class=\"ghost\" id=\"cp-note-save\">\u062d\u0641\u0638 \u0627\u0644\u0645\u0644\u0627\u062d\u0638\u0629</button></div>' +\n\n    '<div class=\"card\"><h3>\u0627\u0644\u0641\u0644\u0648\u0633</h3>' +\n    (payRows || '<div class=\"empty\">\u0645\u0641\u064a\u0634 \u062f\u0641\u0639\u0627\u062a \u0645\u062a\u0633\u062c\u0644\u0629.</div>') +\n    '<div class=\"sum\"><span>\u0627\u0644\u0634\u0647\u0631 \u062f\u0647</span><b>' + esc(egp(monthTotal)) + '</b></div>' +\n    '<div class=\"cap-edit\"><input id=\"cp-amt\" type=\"text\" inputmode=\"decimal\" placeholder=\"\u0627\u0644\u0645\u0628\u0644\u063a\" dir=\"ltr\"><button id=\"cp-amt-save\">\u0633\u062c\u0651\u0644 \u062f\u0641\u0639\u0629</button></div>' +\n    '<input id=\"cp-amt-date\" type=\"date\" value=\"' + esc(today) + '\">' +\n    '<input id=\"cp-amt-note\" placeholder=\"\u0645\u0644\u0627\u062d\u0638\u0629 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)\">' +\n    '<p class=\"hint\">\u0633\u062c\u0644\u0643 \u0627\u0646\u062a\u060c \u0645\u0634 \u0641\u0627\u062a\u0648\u0631\u0629: \u0627\u0644\u0645\u0628\u0644\u063a \u0648\u0627\u0644\u062a\u0627\u0631\u064a\u062e \u0627\u0644\u0644\u064a \u0627\u0646\u062a \u0643\u062a\u0628\u062a\u0647\u0645\u060c \u0648\u0627\u0644\u0645\u062c\u0645\u0648\u0639 \u0641\u0648\u0642.</p></div>' +\n\n    '<div class=\"card\"><h3>\u0627\u0644\u0623\u062c\u0647\u0632\u0629 \u0648\u0627\u0644\u0645\u0633\u062a\u062e\u062f\u0645\u064a\u0646</h3>' +\n    '<div class=\"kv\"><span>\u0645\u0633\u062c\u0644 \u062f\u0644\u0648\u0642\u062a\u064a</span><b>' + (d.devices || []).filter((x) => !Number(x.blocked || 0)).length + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u062d\u062f \u0627\u0644\u0645\u0633\u0645\u0648\u062d</span><b>' + (lic.deviceCap || 8) + '</b></div>' +\n    '<div class=\"cap-edit\"><input id=\"cp-cap\" type=\"number\" min=\"1\" max=\"99\" value=\"' + (lic.deviceCap || 8) + '\"><button id=\"cp-cap-save\">\u063a\u064a\u0651\u0631 \u0627\u0644\u062d\u062f</button></div>' +\n    '<p class=\"hint\">\u0627\u0644\u062d\u062f \u0647\u0648 \u0639\u062f\u062f \u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644\u0627\u062a \u0627\u0644\u0644\u064a \u062a\u0642\u062f\u0631 \u062a\u0641\u062a\u062d \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u0646\u062a\u0631. \u0644\u0648 \u0648\u0635\u0644\u0648\u0627 \u0627\u0644\u062d\u062f\u060c \u0623\u064a \u0645\u0648\u0628\u0627\u064a\u0644 \u062c\u062f\u064a\u062f \u0628\u064a\u062a\u0631\u0641\u0636 \u0648\u0631\u0633\u0627\u0644\u0629 \u0628\u062a\u0642\u0648\u0644\u0647.</p>' +\n    '<div style=\"margin-top:10px\">' + devRows + '</div></div>' +\n\n    '<div class=\"card\"><h3>\u0627\u0644\u062a\u0648\u0627\u0635\u0644</h3>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646</span><b>' + (d.phone ? '<a class=\"tap mono\" dir=\"ltr\" href=\"tel:' + esc(String(d.phone).replace(/[^+0-9]/g, '')) + '\">' + esc(d.phone) + '</a>' : '\u2014') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u0645\u0648\u0642\u0639</span><b>' + (d.site ? '<a class=\"tap\" dir=\"ltr\" href=\"' + esc(d.site) + '\" target=\"_blank\" rel=\"noopener\">' + esc(String(d.site).replace(/^https?:\\/\\//, '').replace(/\\/$/, '')) + '</a>' : '\u2014') + '</b></div>' +\n    '<div class=\"touch\">' +\n    (d.phone ? '<a href=\"tel:' + esc(String(d.phone).replace(/[^+0-9]/g, '')) + '\"><svg viewBox=\"0 0 24 24\"><path d=\"M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4 5.2 2 2 0 0 1 6 3Z\"/></svg>\u0627\u062a\u0635\u0644</a>' : '') +\n    (d.site ? '<a href=\"' + esc(d.site) + '\" target=\"_blank\" rel=\"noopener\"><svg viewBox=\"0 0 24 24\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z\"/></svg>\u0627\u0641\u062a\u062d \u0627\u0644\u0645\u0648\u0642\u0639</a>' : '') +\n    '</div></div>' +\n\n    '<div class=\"card\"><h3>\u0627\u0644\u062d\u0627\u0644\u0629 \u0648\u0627\u0644\u0643\u0648\u062f</h3>' +\n    '<div class=\"kv\"><span>\u0627\u0644\u062d\u0627\u0644\u0629</span><b>' + (state ? '\u0634\u063a\u0627\u0644' : '\u0645\u0648\u0642\u0648\u0641') + '</b></div>' +\n    '<div class=\"kv\"><span>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631</span>' + (lic.code\n      ? '<b class=\"mono\" dir=\"ltr\" style=\"font-size:12px;unicode-bidi:isolate\">' + esc(lic.code) + '</b>'\n      : '<b style=\"font-size:12px;line-height:1.6\">\u0645\u0634 \u0647\u0646\u0627 \u2014 \u0627\u0644\u0633\u0646\u062a\u0631 \u062f\u0647 \u0627\u062a\u0641\u062a\u062d \u0645\u0646 \u0644\u064a\u0646\u0643\u060c \u0648\u0627\u0644\u0643\u0648\u062f \u0627\u062a\u0648\u0644\u062f \u0639\u0644\u0649 \u062a\u0644\u064a\u0641\u0648\u0646 \u0627\u0644\u0645\u062f\u064a\u0631.<br><span class=\"dim\">\u0647\u062a\u0644\u0627\u0642\u064a\u0647 \u0641\u064a \u0627\u0644\u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0639\u0644\u0649 \u062a\u0644\u064a\u0641\u0648\u0646\u0647 \u062a\u062d\u062a \u00ab\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631\u00bb.</span></b>') + '</div>' +\n    '<div class=\"kv\"><span>\u0646\u0633\u062e\u0629 \u0627\u0644\u062a\u0637\u0628\u064a\u0642</span><b>' + esc(d.appVer || '\u2014') + '</b></div>' +\n    '<div class=\"acts\" style=\"margin-top:12px\">' +\n    '<button class=\"' + (state ? 'stop' : 'start') + '\" id=\"cp-state\">' + (state ? '\u0648\u0642\u0651\u0641 \u0627\u0644\u0633\u0646\u062a\u0631' : '\u0634\u063a\u0651\u0644 \u0627\u0644\u0633\u0646\u062a\u0631') + '</button>' +\n    '<button id=\"cp-link\">\u0644\u064a\u0646\u0643 \u0627\u0644\u0633\u0646\u062a\u0631</button></div>' +\n    '<p class=\"hint\">\u0644\u0648 \u0627\u0644\u0643\u0648\u062f \u0648\u0635\u0644 \u0644\u062d\u062f \u063a\u0644\u0637\u060c \u00ab\u0643\u0648\u062f \u062c\u062f\u064a\u062f\u00bb \u0628\u064a\u0639\u0645\u0644 \u0643\u0648\u062f \u062a\u0627\u0646\u064a \u0644\u0644\u0633\u0646\u062a\u0631. \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u064a\u0641\u0636\u0644 \u0634\u063a\u0627\u0644 \u0667 \u0623\u064a\u0627\u0645 \u0628\u0639\u062f\u0647\u0627\u060c \u0639\u0634\u0627\u0646 \u0627\u0644\u0633\u0646\u062a\u0631 \u064a\u0644\u062d\u0642 \u064a\u0643\u062a\u0628 \u0627\u0644\u062c\u062f\u064a\u062f \u0639\u0644\u0649 \u0645\u0648\u0628\u0627\u064a\u0644\u0647.</p>' +\n    '<button class=\"ghost\" id=\"cp-rotate\">\u0643\u0648\u062f \u062c\u062f\u064a\u062f</button></div>' +\n\n    '<div class=\"card\"><h3>\u0627\u0644\u0633\u062c\u0644</h3>' + actRows + '</div>' +\n\n    '<div class=\"card danger-zone\"><h3>\u0627\u0645\u0633\u062d \u0627\u0644\u0633\u0646\u062a\u0631</h3>' +\n    '<p>\u0628\u064a\u0645\u0633\u062d \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643\u060c \u0648\u0627\u0644\u0623\u062c\u0647\u0632\u0629 \u0627\u0644\u0645\u0633\u062c\u0644\u0629\u060c \u0648\u0627\u0644\u0627\u0633\u0645 \u0648\u0627\u0644\u0644\u0648\u062c\u0648\u060c \u0648\u0627\u0644\u062f\u0641\u0639\u0627\u062a \u0627\u0644\u0644\u064a \u0645\u062a\u0633\u062c\u0644\u0629. \u0645\u0641\u064a\u0634 \u0631\u062c\u0648\u0639 \u0645\u0646 \u0647\u0646\u0627\u060c \u0648\u0627\u0644\u0633\u062c\u0644 \u0628\u0633 \u0647\u0648 \u0627\u0644\u0644\u064a \u0628\u064a\u0641\u0636\u0644 \u0641\u064a\u0647 \u0633\u0637\u0631 \u0625\u0646 \u0627\u0644\u0633\u0646\u062a\u0631 \u062f\u0647 \u0627\u062a\u0634\u0627\u0644.</p>' +\n    '<button class=\"danger\" id=\"cp-delete\">\u0627\u0645\u0633\u062d \u0627\u0644\u0633\u0646\u062a\u0631</button></div>';\n\n  $('cp-renew').onclick = () => openRenew({ centre: d.centre, name, plan: lic.plan, paidUntil: lic.paidUntil, note: lic.note, deviceCap: lic.deviceCap });\n  $('cp-link').onclick = () => openLink({ centre: d.centre, name, code: lic.code });\n  $('cp-state').onclick = async () => {\n    const next = state ? 'suspended' : 'active';\n    if (next === 'suspended') {\n      const yes = await ask({ title: '\u062a\u0648\u0642\u0641 \u00ab' + name + '\u00bb\u061f', body: '\u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0639\u0646\u062f \u0627\u0644\u0633\u0646\u062a\u0631 \u0628\u064a\u0642\u0641 \u0639\u0646 \u0627\u0644\u0628\u064a\u0639: \u0645\u0641\u064a\u0634 \u062d\u062c\u0632 \u062c\u062f\u064a\u062f \u0648\u0644\u0627 \u062a\u0639\u062f\u064a\u0644\u060c \u0648\u0627\u0644\u0637\u0628\u0627\u0639\u0629 \u0648\u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0643\u0644\u0647\u0627 \u0632\u064a \u0645\u0627 \u0647\u064a. \u0627\u0644\u0644\u064a \u0639\u0644\u064a\u0647 \u0628\u0627\u0642\u064a \u064a\u0642\u062f\u0631 \u064a\u062d\u0635\u0651\u0644\u0647 \u2014 \u0627\u0644\u062a\u062d\u0635\u064a\u0644 \u0634\u063a\u0627\u0644 \u0648\u0647\u0648 \u0645\u0648\u0642\u0648\u0641.', ok: '\u0648\u0642\u0651\u0641', danger: true });\n      if (!yes) return;\n    }\n    try { const r = await api('/v1/admin/state', { method: 'POST', body: JSON.stringify({ centre: d.centre, state: next }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u063a\u064a\u0631 \u0627\u0644\u062d\u0627\u0644\u0629'); } catch (e) { return; }\n    toast(next === 'active' ? '\u0634\u063a\u0627\u0644' : '\u0627\u062a\u0648\u0642\u0641');\n    load(); openCentre(d.centre);\n  };\n  $('cp-cap-save').onclick = async () => {\n    const cap = Number($('cp-cap').value);\n    if (!cap || cap < 1 || cap > 99) return toast('\u0627\u0644\u062d\u062f \u0645\u0646 \u0661 \u0644\u0640 \u0669\u0669');\n    const now = (d.devices || []).length;\n    // Lowering the cap under the phones already selling cuts one of them off at\n    // the counter, so it names the phone that loses its slot before it happens.\n    if (cap < now) {\n      const ordered = (d.devices || []).slice().sort((a, b) => String(b.last_seen).localeCompare(String(a.last_seen)));\n      const losing = ordered[cap];\n      const label = losing ? (shortId(losing.device, 10) || '\u062c\u0647\u0627\u0632') + ' (\u0622\u062e\u0631 \u0645\u0631\u0629 ' + when(losing.last_seen) + ')' : '\u0623\u0642\u062f\u0645 \u0645\u0648\u0628\u0627\u064a\u0644';\n      const ok = await askType({\n        title: '\u062a\u0646\u0632\u0651\u0644 \u0627\u0644\u062d\u062f \u0644\u0640 ' + cap + '\u061f',\n        body: '\u0645\u0633\u062c\u0644 ' + now + ' \u062c\u0647\u0627\u0632. \u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644 \u0627\u0644\u0644\u064a \u0647\u064a\u062e\u0633\u0631 \u0645\u0643\u0627\u0646\u0647: ' + label + '. \u0645\u0634 \u0647\u064a\u0642\u062f\u0631 \u064a\u0641\u062a\u062d \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u0646\u062a\u0631 \u063a\u064a\u0631 \u0644\u0645\u0627 \u062a\u0643\u062a\u0628 \u0627\u0644\u0643\u0648\u062f \u062a\u0627\u0646\u064a.',\n        word: '\u0634\u064a\u0644',\n        ok: '\u0646\u0632\u0651\u0644 \u0627\u0644\u062d\u062f',\n      });\n      if (!ok) return;\n    }\n    try { const r = await api('/v1/admin/cap', { method: 'POST', body: JSON.stringify({ centre: d.centre, cap }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u063a\u064a\u0651\u0631 \u0627\u0644\u062d\u062f'); } catch (e) { return; }\n    toast('\u0627\u0644\u062d\u062f \u0628\u0642\u0649 ' + cap);\n    load(); openCentre(d.centre);\n  };\n\n  $('cp-note-save').onclick = async () => {\n    const note = $('cp-note').value.trim();\n    try { const r = await api('/v1/admin/note', { method: 'POST', body: JSON.stringify({ centre: d.centre, note }) }); if (!r.ok) return toast('\u0645\u0634 \u0627\u062a\u062d\u0641\u0638\u062a'); } catch (e) { return; }\n    toast('\u0627\u062a\u062d\u0641\u0638\u062a');\n    load(); openCentre(d.centre);\n  };\n\n  // The receipt: one sheet he can copy or print and send to the centre, built\n  // from the payment row itself.\n  $('cp-body').querySelectorAll('[data-rcpt]').forEach((b) => {\n    b.onclick = () => {\n      const pay = pays.find((x) => String(x.id) === String(b.dataset.rcpt));\n      if (!pay) return;\n      const lines = [\n        '\u0625\u064a\u0635\u0627\u0644 \u062f\u0641\u0639 \u2014 Octode',\n        '\u0627\u0644\u0633\u0646\u062a\u0631: ' + (name || ''),\n        '\u0627\u0644\u0645\u0628\u0644\u063a: ' + egp(pay.amount),\n        '\u0627\u0644\u062a\u0627\u0631\u064a\u062e: ' + (ddmm(pay.paid_at) || ''),\n        '\u0627\u0644\u062e\u0637\u0629: ' + (prettyVals(lic.plan) || '\u2014'),\n        '\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f: ' + (ddmm(lic.paidUntil) || '\u2014'),\n        pay.note ? '\u0645\u0644\u0627\u062d\u0638\u0629: ' + pay.note : '',\n      ].filter(Boolean);\n      openSheet(\n        '<h3>\u0625\u064a\u0635\u0627\u0644</h3>' +\n        '<div class=\"rcpt\" dir=\"rtl\">' + lines.map((x, i) => '<div class=\"' + (i === 0 ? 'rcpt-title' : 'rcpt-line') + '\">' + esc(x) + '</div>').join('') + '</div>' +\n        '<button id=\"rcpt-copy\">\u0627\u0646\u0633\u062e \u0627\u0644\u0625\u064a\u0635\u0627\u0644</button>' +\n        '<button class=\"ghost\" id=\"rcpt-print\">\u0627\u0637\u0628\u0639</button>' +\n        '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n      );\n      $('sheet').querySelector('#rcpt-copy').onclick = () => copy(lines.join('\\n'));\n      $('sheet').querySelector('#rcpt-print').onclick = () => window.print();\n    };\n  });\n  $('cp-amt-save').onclick = async () => {\n    const amount = readMoney($('cp-amt').value);\n    if (!amount || amount <= 0) return toast('\u0627\u0643\u062a\u0628 \u0627\u0644\u0645\u0628\u0644\u063a');\n    const paidAt = $('cp-amt-date').value || today;\n    const note = $('cp-amt-note').value.trim();\n    try { const r = await api('/v1/admin/payment', { method: 'POST', body: JSON.stringify({ centre: d.centre, amount, paidAt, note }) }); if (!r.ok) return toast('\u0645\u0634 \u0627\u062a\u062d\u0641\u0638\u062a'); } catch (e) { return; }\n    toast('\u0627\u062a\u0633\u062c\u0644\u062a');\n    load(); openCentre(d.centre);\n  };\n\n  $('cp-rotate').onclick = async () => {\n    const ok = await askType({\n      title: '\u0643\u0648\u062f \u062c\u062f\u064a\u062f \u0644\u0640 \u00ab' + name + '\u00bb\u061f',\n      body: '\u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u064a\u0628\u0642\u0649 \u0634\u063a\u0627\u0644 \u0644\u062d\u062f \u0645\u0627 \u062a\u063a\u064a\u0651\u0631\u0647\u060c \u0648\u0628\u0639\u062f \u0643\u062f\u0647 \u0623\u064a \u0645\u0648\u0628\u0627\u064a\u0644 \u0639\u0644\u064a\u0647 \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u0645\u0634 \u0647\u064a\u0641\u062a\u062d. \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0648\u0627\u0644\u062d\u062c\u0648\u0632\u0627\u062a \u0628\u062a\u0641\u0636\u0644 \u0632\u064a \u0645\u0627 \u0647\u064a \u2014 \u0627\u0644\u0643\u0648\u062f \u0628\u064a\u062a\u063a\u064a\u0651\u0631\u060c \u0645\u0634 \u0627\u0644\u0633\u0646\u062a\u0631. \u0644\u0627\u0632\u0645 \u0643\u0644 \u0645\u0648\u0628\u0627\u064a\u0644 \u064a\u0643\u0648\u0646 \u0645\u062d\u062f\u0651\u062b \u0627\u0644\u062a\u0637\u0628\u064a\u0642\u060c \u0648\u0643\u0644 \u062d\u0633\u0627\u0628 \u064a\u0643\u0648\u0646 \u062f\u062e\u0644 \u0628\u0631\u0642\u0645\u0647 \u0627\u0644\u0633\u0631\u064a \u0645\u0631\u0629 \u0639\u0644\u0649 \u0627\u0644\u0623\u0642\u0644\u060c \u0648\u0625\u0644\u0627 \u0627\u0644\u062d\u0633\u0627\u0628 \u062f\u0647 \u0647\u064a\u062a\u0642\u0641\u0644.',\n      word: '\u063a\u064a\u0651\u0631',\n      ok: '\u0627\u0639\u0645\u0644 \u0643\u0648\u062f \u062c\u062f\u064a\u062f',\n    });\n    if (!ok) return;\n    let out;\n    try {\n      const r = await api('/v1/admin/rotate', { method: 'POST', body: JSON.stringify({ centre: d.centre }) });\n      out = await r.json();\n      if (!r.ok) {\n        if (out.error === 'not_sealed') return toast('\u0627\u0644\u0633\u0646\u062a\u0631 \u0644\u0633\u0647 \u0645\u0627 \u0627\u062a\u0638\u0628\u0637\u0634 \u0639\u0644\u0649 \u0627\u0644\u0646\u0633\u062e\u0629 \u0627\u0644\u062c\u062f\u064a\u062f\u0629 \u2014 \u0627\u0641\u062a\u062d \u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0639\u0644\u0649 \u0645\u0648\u0628\u0627\u064a\u0644 \u0627\u0644\u0645\u062f\u064a\u0631 \u0645\u0631\u0629\u060c \u0648\u0628\u0639\u062f\u0647\u0627 \u063a\u064a\u0651\u0631 \u0627\u0644\u0643\u0648\u062f');\n        if (out.error === 'accounts_without_pin') {\n          const who = (out.accounts || []).map((a) => a.name || a.id).join('\u060c ');\n          return toast('\u0645\u0634 \u0647\u064a\u0646\u0641\u0639: \u0627\u0644\u062d\u0633\u0627\u0628\u0627\u062a \u062f\u064a \u0645\u0627 \u062f\u062e\u0644\u062a\u0634 \u0628\u0631\u0642\u0645\u0647\u0627 \u0627\u0644\u0633\u0631\u064a \u0639\u0644\u0649 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u2014 ' + who + '. \u062e\u0644\u064a \u0643\u0644 \u0648\u0627\u062d\u062f \u064a\u062f\u062e\u0644 \u0645\u0631\u0629\u060c \u0648\u0628\u0639\u062f\u0647\u0627 \u063a\u064a\u0651\u0631 \u0627\u0644\u0643\u0648\u062f');\n        }\n        if (out.error === 'sync_rotate_failed') return toast('\u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u0631\u0641\u0636 \u064a\u063a\u064a\u0651\u0631 \u0627\u0644\u0643\u0648\u062f (' + (out.detail || '') + ') \u2014 \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u0632\u064a \u0645\u0627 \u0647\u0648\u060c \u0645\u0641\u064a\u0634 \u062d\u0627\u062c\u0629 \u0627\u062a\u063a\u064a\u0631\u062a');\n        return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0639\u0645\u0644 \u0643\u0648\u062f: ' + (out.error || r.status));\n      }\n    } catch (e) { return; }\n    load(); loadActivity();\n    openSheet(\n      '<h3>\u0627\u0644\u0643\u0648\u062f \u0627\u0644\u062c\u062f\u064a\u062f</h3>' +\n      '<p class=\"sub\">\u0627\u0628\u0639\u062a \u0627\u0644\u0643\u0648\u062f \u062f\u0647 \u0644\u0644\u0633\u0646\u062a\u0631 \u064a\u0643\u062a\u0628\u0647 \u0639\u0644\u0649 \u0645\u0648\u0628\u0627\u064a\u0644\u0647. \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u0634\u063a\u0627\u0644 \u0644\u062d\u062f ' + esc(ddmm(String(out.oldUntil || '').slice(0, 10))) + '.</p>' +\n      '<div class=\"copyrow\"><span class=\"val mono wrap\">' + esc(out.code) + '</span><button class=\"ghost\" id=\"new-code\">\u0627\u0646\u0633\u062e</button></div>' +\n      '<button id=\"new-done\">\u062a\u0645</button>',\n    );\n    $('sheet').querySelector('#new-code').onclick = () => copy(out.code);\n    $('sheet').querySelector('#new-done').onclick = () => { closeSheet(); openCentre(out.centre); };\n  };\n\n  $('cp-delete').onclick = async () => {\n    const ok = await askType({\n      title: '\u062a\u0645\u0633\u062d \u00ab' + name + '\u00bb \u062e\u0627\u0644\u0635\u061f',\n      body: '\u0647\u064a\u062a\u0634\u0627\u0644: \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0648\u062a\u0627\u0631\u064a\u062e\u0647\u060c \u0648\u0627\u0644\u0623\u062c\u0647\u0632\u0629 \u0627\u0644\u0645\u0633\u062c\u0644\u0629 (' + (d.devices || []).length + ')\u060c \u0648\u0627\u0644\u0627\u0633\u0645 \u0648\u0627\u0644\u0644\u0648\u062c\u0648\u060c \u0648\u0627\u0644\u062f\u0641\u0639\u0627\u062a (' + pays.length + '). \u0645\u0641\u064a\u0634 \u0631\u062c\u0648\u0639 \u0645\u0646 \u0647\u0646\u0627. \u0627\u0643\u062a\u0628 \u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631 \u0632\u064a \u0645\u0627 \u0647\u0648 \u0645\u0643\u062a\u0648\u0628 \u0639\u0634\u0627\u0646 \u062a\u0643\u0645\u0644. \u0644\u0648 \u0627\u0644\u0633\u0646\u062a\u0631 \u0639\u0644\u0649 \u0645\u0648\u0628\u0627\u064a\u0644\u0647\u060c \u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0647\u064a\u0633\u0623\u0644 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u0648\u064a\u0644\u0627\u0642\u064a \u0645\u0641\u064a\u0634 \u0627\u0634\u062a\u0631\u0627\u0643.',\n      word: name,\n      ok: '\u0627\u0645\u0633\u062d \u0627\u0644\u0633\u0646\u062a\u0631',\n    });\n    if (!ok) return;\n    try { const r = await api('/v1/admin/delete', { method: 'POST', body: JSON.stringify({ centre: d.centre, confirm: 'DELETE' }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0645\u0633\u062d'); } catch (e) { return; }\n    toast('\u0627\u062a\u0645\u0633\u062d');\n    show('app'); load(); loadActivity();\n  };\n  body.querySelectorAll('[data-back]').forEach((b) => {\n    b.onclick = async () => {\n      try { const r = await api('/v1/admin/devices/restore', { method: 'POST', body: JSON.stringify({ centre: d.centre, device: b.dataset.back }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0631\u062c\u0651\u0639\u0647'); } catch (e) { return; }\n      toast('\u0631\u062c\u0639 \u064a\u0634\u062a\u063a\u0644');\n      const x = (CP_DATA.devices || []).find((y) => y.device === b.dataset.back);\n      if (x) { x.blocked = 0; x.blocked_at = ''; }\n      renderCentre();\n      load();\n    };\n  });\n  body.querySelectorAll('[data-rm]').forEach((b) => {\n    b.onclick = async () => {\n      const yes = await ask({ title: '\u062a\u0634\u064a\u0644 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647\u061f', body: '\u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644 \u062f\u0647 \u0647\u064a\u0642\u0641 \u0639\u0646 \u0627\u0644\u0634\u063a\u0644: \u064a\u0642\u0631\u0627 \u0648\u064a\u0637\u0628\u0639 \u0628\u0633\u060c \u0648\u0645\u0634 \u0647\u064a\u0639\u0631\u0641 \u064a\u062d\u0641\u0638 \u0648\u0644\u0627 \u064a\u062d\u062c\u0632\u060c \u0648\u0645\u0634 \u0647\u064a\u0631\u062c\u0639 \u0644\u0648\u062d\u062f\u0647. \u062a\u0642\u062f\u0631 \u062a\u0631\u062c\u0651\u0639\u0647 \u0645\u0646 \u0647\u0646\u0627 \u0641\u064a \u0623\u064a \u0648\u0642\u062a.', ok: '\u0634\u064a\u0644\u0647', danger: true });\n      if (!yes) return;\n      try { const r = await api('/v1/admin/devices', { method: 'DELETE', body: JSON.stringify({ centre: d.centre, device: b.dataset.rm }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0634\u064a\u0644\u0647'); } catch (e) { return; }\n      toast('\u0627\u062a\u0634\u0627\u0644');\n      const x = (CP_DATA.devices || []).find((y) => y.device === b.dataset.rm);\n      if (x) { x.blocked = 1; }\n      renderCentre();\n      load();\n    };\n  });\n}\n$('cp-back').onclick = () => { show('app'); load(); };\n\n/* ---------------- sheets ---------------- */\nfunction openSheet(html) {\n  const sh = $('sheet');\n  sh.classList.remove('hidden');\n  sh.innerHTML = '<div class=\"sheet-back\"><div class=\"sheet\">' + html + '</div></div>';\n  const back = sh.querySelector('.sheet-back');\n  back.onclick = (e) => { if (e.target === back) closeSheet(); };\n  sh.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeSheet));\n}\nfunction closeSheet() {\n  const sh = $('sheet');\n  sh.classList.add('hidden');\n  sh.innerHTML = '';\n}\n\nfunction ask({ title, body = '', ok = '\u0623\u064a\u0648\u0647', danger = false }) {\n  return new Promise((resolve) => {\n    let answered = false;\n    openSheet(\n      '<h3>' + esc(title) + '</h3>' +\n      (body ? '<p class=\"sub\" dir=\"auto\">' + esc(body) + '</p>' : '') +\n      '<button class=\"' + (danger ? 'danger' : '') + '\" id=\"ask-yes\">' + esc(ok) + '</button>' +\n      '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n    );\n    $('sheet').querySelector('#ask-yes').onclick = () => { answered = true; closeSheet(); resolve(true); };\n    const back = $('sheet').querySelector('.sheet-back');\n    const prev = back.onclick;\n    back.onclick = (e) => { if (!answered) { answered = true; resolve(false); } prev(e); };\n  });\n}\n\n// A confirmation that costs a word to type. The only door to the actions that\n// cannot be undone from this page.\nfunction askType({ title, body = '', word, ok = '\u0643\u0645\u0651\u0644', danger = true }) {\n  return new Promise((resolve) => {\n    let answered = false;\n    openSheet(\n      '<h3>' + esc(title) + '</h3>' +\n      (body ? '<p class=\"sub\" dir=\"auto\">' + esc(body) + '</p>' : '') +\n      '<div class=\"typebox\"><label>\u0627\u0643\u062a\u0628 \u00ab' + esc(word) + '\u00bb \u0639\u0634\u0627\u0646 \u062a\u0643\u0645\u0644</label><input id=\"type-word\" dir=\"auto\" autocomplete=\"off\"></div>' +\n      '<button class=\"' + (danger ? 'danger' : '') + '\" id=\"ask-yes\" disabled>' + esc(ok) + '</button>' +\n      '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n    );\n    const sh = $('sheet');\n    const input = sh.querySelector('#type-word');\n    const yes = sh.querySelector('#ask-yes');\n    input.addEventListener('input', () => { yes.disabled = input.value.trim() !== word; });\n    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim() === word) yes.click(); });\n    yes.onclick = () => { if (input.value.trim() !== word) return; answered = true; closeSheet(); resolve(true); };\n    const back = sh.querySelector('.sheet-back');\n    const prev = back.onclick;\n    back.onclick = (e) => { if (!answered) { answered = true; resolve(false); } prev(e); };\n    setTimeout(() => input.focus(), 80);\n  });\n}\n\nconst copy = async (text) => {\n  try { await navigator.clipboard.writeText(text); toast('\u0627\u062a\u0646\u0633\u062e'); return true; }\n  catch (e) { toast('\u0645\u0634 \u0642\u0627\u062f\u0631 \u0623\u0646\u0633\u062e'); return false; }\n};\n\n// One short answer in a sheet. Used where the panel needs a name it does not\n// have: the devices are hashes, and a hash cannot tell him which phone is the\n// seller's.\nfunction askText({ title, label = '', value = '', ok = '\u0627\u062d\u0641\u0638' }) {\n  return new Promise((resolve) => {\n    let answered = false;\n    openSheet(\n      '<h3>' + esc(title) + '</h3>' +\n      (label ? '<label>' + esc(label) + '</label>' : '') +\n      '<input id=\"ask-text\" dir=\"auto\" value=\"' + esc(value) + '\" autocomplete=\"off\">' +\n      '<button id=\"ask-text-go\">' + esc(ok) + '</button>' +\n      '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n    );\n    const sh = $('sheet');\n    const input = sh.querySelector('#ask-text');\n    sh.querySelector('#ask-text-go').onclick = () => { answered = true; const v = input.value.trim(); closeSheet(); resolve(v); };\n    const back = sh.querySelector('.sheet-back');\n    const prev = back.onclick;\n    back.onclick = (e) => { if (!answered) { answered = true; resolve(null); } prev(e); };\n    setTimeout(() => input.focus(), 80);\n  });\n}\n\nfunction openRenew(l) {\n  const isNew = !l || !l.centre;\n  const centre = l ? l.centre : '';\n  openSheet(\n    '<h3>' + (isNew ? '\u0627\u0634\u062a\u0631\u0627\u0643 \u062c\u062f\u064a\u062f' : '\u062a\u062c\u062f\u064a\u062f \u00ab' + esc(l.name || centre.slice(0, 8)) + '\u00bb') + '</h3>' +\n    (isNew ? '<label>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631 (\u0666\u0664 \u062d\u0631\u0641)</label><input id=\"f-centre\" dir=\"ltr\" class=\"mono\" placeholder=\"centre id\">' : '<p class=\"sub mono\">' + esc(centre.slice(0, 24)) + '\u2026</p>') +\n    '<label>\u0627\u0644\u062e\u0637\u0629</label><select id=\"f-plan\">' +\n    ['monthly', 'yearly', 'setup'].map((p) => '<option value=\"' + p + '\"' + (l && l.plan === p ? ' selected' : '') + '>' + PLAN_LABEL[p] + '</option>').join('') +\n    '</select>' +\n    '<label>\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f</label>' +\n    '<span class=\"datewrap\"><input id=\"f-paid\" type=\"date\" value=\"' + esc((l && l.paidUntil) || '') + '\"><span class=\"echo' + (l && l.paidUntil ? '' : ' empty') + '\" id=\"f-echo\">\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629</span></span>' +\n    '<label>' + (isNew ? '\u0627\u0644\u0633\u0639\u0631' : '\u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0644\u064a \u062e\u062f\u062a\u0647 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)') + '</label>' +\n    '<input id=\"f-price\" type=\"text\" inputmode=\"decimal\" placeholder=\"0\" dir=\"ltr\">' +\n    // A centre that grew buys a bigger cap here, on the sheet he renews from:\n    // sending him to delete a device first was the only way to make room.\n    '<label>\u0639\u062f\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629 \u0627\u0644\u0645\u0633\u0645\u0648\u062d \u0628\u0647\u0627</label>' +\n    '<input id=\"f-cap\" type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"200\" value=\"' + esc(String((l && l.deviceCap) || 8)) + '\">' +\n    '<label>\u0645\u0644\u0627\u062d\u0638\u0629 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)</label>' +\n    '<input id=\"f-note\" value=\"' + esc((l && l.note) || '') + '\" placeholder=\"\u0645\u062b\u0627\u0644: \u062f\u0641\u0639 \u0643\u0627\u0634\">' +\n    '<button id=\"f-save\">\u062d\u0641\u0638</button>' +\n    (isNew ? '<button class=\"ghost\" id=\"f-invite\">\u0633\u0646\u062a\u0631 \u062c\u062f\u064a\u062f \u0645\u0627 \u0644\u0648\u0634 \u0643\u0648\u062f \u2014 \u0627\u0639\u0645\u0644 \u0644\u064a\u0646\u0643</button>' : '') +\n    '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>' +\n    '<div class=\"err\" id=\"f-err\"></div>',\n  );\n  const paid = $('f-paid'), echo = $('f-echo');\n  const paint = () => {\n    echo.textContent = paid.value ? ddmm(paid.value) : '\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629';\n    echo.classList.toggle('empty', !paid.value);\n  };\n  paid.addEventListener('change', paint);\n  paid.addEventListener('input', paint);\n  paint();\n  const inviteBtn = $('f-invite');\n  if (inviteBtn) inviteBtn.onclick = () => openInvite();\n  $('f-save').onclick = async () => {\n    const body = {\n      centre: (isNew ? $('f-centre').value : centre).trim().toLowerCase(),\n      plan: $('f-plan').value,\n      paidUntil: paid.value,\n      note: $('f-note').value.trim(),\n      cap: Number(($('f-cap') || {}).value || 0),\n    };\n    const err = $('f-err');\n    if (!/^[0-9a-f]{64}$/.test(body.centre)) { err.textContent = '\u0627\u0644\u0643\u0648\u062f \u0644\u0627\u0632\u0645 \u0666\u0664 \u062d\u0631\u0641 hex'; return; }\n    // The date is the field that goes wrong, and the answer used to come back in\n    // English from the server with nothing marked on the sheet: the field is\n    // marked now, and every refusal is said in the panel's own language.\n    const badDate = (m) => {\n      if (!m) return false;\n      const why = String(m).toLowerCase();\n      return why.includes('yyyymmdd') || why.includes('yyyy-mm-dd') || why.includes('paiduntil') || why.includes('date');\n    };\n    if (!body.paidUntil) {\n      err.textContent = '\u0627\u062e\u062a\u0627\u0631 \u0627\u0644\u062a\u0627\u0631\u064a\u062e \u2014 \u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629';\n      paid.classList.add('bad');\n      paid.focus();\n      return;\n    }\n    paid.classList.remove('bad');\n    let out;\n    try {\n      const r = await api('/v1/admin/licence', { method: 'POST', body: JSON.stringify(body) });\n      out = await r.json();\n      if (!r.ok) {\n        if (badDate(out && out.error)) {\n          err.textContent = '\u0627\u0644\u062a\u0627\u0631\u064a\u062e \u0645\u0634 \u0645\u0642\u0631\u0648\u0621 \u2014 \u0627\u0643\u062a\u0628\u0647 \u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629 (\u0645\u062b\u0627\u0644 31/12/2027)';\n          paid.classList.add('bad');\n          paid.focus();\n        } else {\n          err.textContent = '\u0645\u0634 \u0627\u062a\u062d\u0641\u0638: ' + (out.error || r.status);\n        }\n        return;\n      }\n    } catch (e) { return; }\n    // The price he collected for the term, once, as a payment row: the same\n    // money the centre page records, written from the sheet he renewed in, so a\n    // renewal does not need a second trip to the money section.\n    const priceEl = $('f-price');\n    const amount = priceEl ? readMoney(priceEl.value) : 0;\n    let moneySaid = '';\n    if (!isNew && amount > 0) {\n      // The licence is saved by now. If the payment line is refused, he is told\n      // in the same breath instead of a card that quietly says \u00ab\u0645\u0641\u064a\u0634 \u062f\u0641\u0639\u0629\u00bb.\n      try {\n        const pr = await api('/v1/admin/payment', { method: 'POST', body: JSON.stringify({ centre: body.centre, amount, paidAt: new Date().toISOString().slice(0, 10), note: body.note || 'renewal' }) });\n        const pj = await pr.json().catch(() => ({}));\n        moneySaid = pr.ok ? ' \u00b7 ' + egp(amount) : ' \u00b7 \u0627\u0644\u062f\u0641\u0639\u0629 \u0645\u0627 \u0627\u062a\u0633\u062c\u0644\u062a\u0634: ' + (pj.error || pr.status);\n      } catch (e) {\n        moneySaid = ' \u00b7 \u0627\u0644\u062f\u0641\u0639\u0629 \u0645\u0627 \u0627\u062a\u0633\u062c\u0644\u062a\u0634';\n      }\n    }\n    closeSheet();\n    toast('\u0627\u062a\u062d\u0641\u0638 \u00b7 \u0644\u062d\u062f ' + ddmm(out.paidUntil) + moneySaid);\n    load();\n    loadActivity();\n  };\n}\n\n// The way he sells one: the manager's name, the price he actually collected, the\n// term, and how long it is paid for. The centre exists from that moment, with a\n// code he can hold in his hand and send before the manager has installed\n// anything. The code's own text is the identity \u2014 the phone hashes it and lands\n// on this exact centre \u2014 so nothing has to be created on the manager's side\n// first.\nfunction openNewCentre() {\n  const plans = ['monthly', 'yearly', 'setup'];\n  openSheet(\n    '<h3>\u0627\u0634\u062a\u0631\u0627\u0643 \u062c\u062f\u064a\u062f</h3>' +\n    '<label>\u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631</label><input id=\"n-name\" dir=\"auto\" placeholder=\"\u0645\u062b\u0627\u0644: \u062f\u0647\u0628 \u062f\u0627\u064a\u0641\u0631\u0632\">' +\n    '<label>\u0627\u0644\u0633\u0639\u0631 \u0627\u0644\u0644\u064a \u062e\u062f\u062a\u0647</label><input id=\"n-price\" type=\"text\" inputmode=\"decimal\" placeholder=\"0\" dir=\"ltr\">' +\n    '<label>\u0627\u0644\u062e\u0637\u0629</label><select id=\"n-plan\">' +\n      plans.map((p) => '<option value=\"' + p + '\">' + (PLAN_LABEL[p] || prettyVals(p)) + '</option>').join('') +\n    '</select>' +\n    '<label>\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f</label>' +\n    '<span class=\"datewrap\"><input id=\"n-paid\" type=\"date\"><span class=\"echo empty\" id=\"n-echo\">\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629</span></span>' +\n    '<label>\u0639\u062f\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629</label><input id=\"n-cap\" type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"50\" value=\"8\">' +\n    '<div class=\"err field-err\" id=\"n-cap-err\"></div>' +\n    '<label>\u0645\u0644\u0627\u062d\u0638\u0627\u062a</label><input id=\"n-note\" dir=\"auto\" maxlength=\"200\" placeholder=\"\u0627\u062e\u062a\u064a\u0627\u0631\u064a \u2014 \u062d\u0627\u062c\u0629 \u062a\u0641\u062a\u0643\u0631\u0647\u0627\">' +\n    '<button id=\"n-go\">\u0627\u0639\u0645\u0644 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0648\u0627\u0644\u0643\u0648\u062f</button>' +\n    '<button class=\"ghost\" id=\"n-invite\">\u0627\u0644\u0633\u0646\u062a\u0631 \u0647\u064a\u062a\u0639\u0645\u0644 \u0645\u0646 \u0645\u0648\u0628\u0627\u064a\u0644\u0647 \u2014 \u0627\u0639\u0645\u0644 \u0644\u064a\u0646\u0643 \u0628\u062f\u0644 \u0627\u0644\u0643\u0648\u062f</button>' +\n    '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>' +\n    '<div class=\"err\" id=\"n-err\"></div>',\n  );\n  const paid = $('n-paid'), echo = $('n-echo'), plan = $('n-plan');\n  const paint = () => {\n    echo.textContent = paid.value ? ddmm(paid.value) : '\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629';\n    echo.classList.toggle('empty', !paid.value);\n  };\n  // A term is a date he can check, not a number of days he has to work out.\n  const fill = () => {\n    if (paid.value) return;\n    const d = new Date();\n    if (plan.value === 'yearly') d.setFullYear(d.getFullYear() + 1);\n    else if (plan.value === 'monthly') d.setMonth(d.getMonth() + 1);\n    else return;\n    paid.value = d.toISOString().slice(0, 10);\n    paint();\n  };\n  plan.addEventListener('change', fill);\n  paid.addEventListener('change', paint);\n  paid.addEventListener('input', paint);\n  fill();\n  paint();\n  $('n-invite').onclick = () => openInvite();\n  $('n-go').onclick = async () => {\n    const body = {\n      name: $('n-name').value.trim(),\n      price: Number($('n-price').value || 0),\n      plan: plan.value,\n      paidUntil: paid.value,\n      cap: Number($('n-cap').value || 8),\n      note: ($('n-note') ? $('n-note').value.trim() : ''),\n    };\n    const err = $('n-err');\n    if (!body.name) { err.textContent = '\u0627\u0643\u062a\u0628 \u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631'; return; }\n    if (!body.paidUntil) { err.textContent = '\u0627\u062e\u062a\u0627\u0631 \u0627\u0644\u062a\u0627\u0631\u064a\u062e'; return; }\n    if (!(body.price >= 0)) { err.textContent = '\u0627\u0644\u0633\u0639\u0631 \u0644\u0627\u0632\u0645 \u0631\u0642\u0645'; return; }\n    const capEl = $('n-cap'); const capErr = $('n-cap-err');\n    if (capEl) capEl.classList.remove('inp-bad');\n    if (capErr) capErr.textContent = '';\n    if (!(body.cap >= 1 && body.cap <= 50)) {\n      if (capErr) capErr.textContent = '\u0639\u062f\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629 \u0645\u0646 1 \u0644\u0640 50';\n      if (capEl) { capEl.classList.add('inp-bad'); capEl.focus(); }\n      return;\n    }\n    if (!(body.price > 0)) {\n      const free = await ask({ title: '\u0647\u064a\u062a\u0639\u0645\u0644 \u0628\u0628\u0644\u0627\u0634', body: '\u0627\u0644\u0633\u0639\u0631 \u0635\u0641\u0631 \u2014 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u062f\u0647 \u0647\u064a\u062a\u0639\u0645\u0644 \u0645\u0646 \u063a\u064a\u0631 \u0641\u0644\u0648\u0633. \u062a\u0643\u0645\u0644\u061f', ok: '\u0627\u0639\u0645\u0644\u0647 \u0628\u0628\u0644\u0627\u0634' });\n      if (!free) return;\n    }\n    let out;\n    try {\n      const r = await api('/v1/admin/new-centre', { method: 'POST', body: JSON.stringify(body) });\n      out = await r.json();\n      if (!r.ok) { err.textContent = '\u0645\u0634 \u0627\u062a\u0639\u0645\u0644: ' + (out.error || r.status); return; }\n    } catch (e) { err.textContent = '\u0645\u0641\u064a\u0634 \u0646\u062a'; return; }\n    const msg = [\n      '\u0623\u0647\u0644\u0627\u064b \ud83d\udc4b \u062f\u0647 \u062a\u0637\u0628\u064a\u0642 Octode \u0628\u062a\u0627\u0639 \u0633\u0646\u062a\u0631 ' + out.name + ': ' + APP_URL,\n      ...(out.code ? ['\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631: ' + out.code] : []),\n      '\u0646\u0632\u0651\u0644 \u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644\u060c \u0648\u0623\u0648\u0644 \u0645\u0631\u0629 \u062a\u062f\u062e\u0644 \u0627\u0644\u0643\u0648\u062f.',\n    ].join('\\n');\n    openSheet(\n      '<h3>\u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0627\u062a\u0639\u0645\u0644</h3>' +\n      '<p class=\"sub\">' + esc(out.name) + ' \u00b7 ' + esc(prettyVals(out.plan) || out.plan) + ' \u00b7 \u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f ' + esc(ddmm(out.paidUntil)) + ' \u00b7 ' + esc(String(out.price)) + '</p>' +\n      '<label>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631</label>' +\n      '<div class=\"copyrow\"><span class=\"val mono wrap\" id=\"nc-code\">' + esc(out.code) + '</span><button class=\"ghost\" id=\"nc-copy\">\u0627\u0646\u0633\u062e</button></div>' +\n      '<button id=\"nc-msg\">\u0627\u0646\u0633\u062e \u0627\u0644\u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u0644\u0643\u0648\u062f</button>' +\n      '<button class=\"ghost\" id=\"nc-open\">\u0627\u0641\u062a\u062d \u0627\u0644\u0633\u0646\u062a\u0631</button>' +\n      '<button class=\"ghost\" data-close>\u062a\u0645</button>',\n    );\n    $('nc-copy').onclick = () => copy(out.code);\n    $('nc-msg').onclick = () => copy(msg);\n    $('nc-open').onclick = () => { closeSheet(); openCentre(out.centre); };\n    load();\n    loadActivity();\n  };\n}\n\n// A centre that has no code yet: the owner cannot write its licence because the\n// code only exists once the manager's phone makes it. He writes a link instead \u2014\n// the terms travel in it, and the first phone that opens it claims the licence\n// under its own id. One use, a week to open it.\n// A logo for the link: shrunk until it fits what the server stores, so a photo\n// straight off the phone still goes through.\nfunction readLogo(file) {\n  return new Promise((resolve, reject) => {\n    const fr = new FileReader();\n    fr.onerror = () => reject(new Error('read'));\n    fr.onload = () => {\n      const img = new Image();\n      img.onerror = () => reject(new Error('image'));\n      img.onload = () => {\n        let side = 512;\n        let out = '';\n        for (let i = 0; i < 6; i++) {\n          const c = document.createElement('canvas');\n          const scale = Math.min(1, side / Math.max(img.width, img.height));\n          c.width = Math.max(1, Math.round(img.width * scale));\n          c.height = Math.max(1, Math.round(img.height * scale));\n          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);\n          out = c.toDataURL('image/png');\n          if (out.length <= 110000) break;\n          side = Math.round(side * 0.7);\n        }\n        if (out.length > 118000) return reject(new Error('big'));\n        resolve(out);\n      };\n      img.src = String(fr.result || '');\n    };\n    fr.readAsDataURL(file);\n  });\n}\n\nfunction openInvite() {\n  openSheet(\n    '<h3>\u0633\u0646\u062a\u0631 \u062c\u062f\u064a\u062f \u2014 \u0644\u064a\u0646\u0643</h3>' +\n    '<p class=\"sub\">\u0627\u0644\u0633\u0646\u062a\u0631 \u062f\u0647 \u0645\u0627 \u0644\u0648\u0634 \u0643\u0648\u062f \u0644\u0633\u0647. \u0627\u0643\u062a\u0628 \u0628\u064a\u0627\u0646\u0627\u062a\u0647\u060c \u0648\u0627\u0644\u0644\u064a\u0646\u0643 \u0647\u0648 \u0627\u0644\u0644\u064a \u0628\u064a\u0639\u0645\u0644 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643 \u0639\u0644\u0649 \u0623\u0648\u0644 \u062a\u0644\u064a\u0641\u0648\u0646 \u064a\u0641\u062a\u062d\u0647.</p>' +\n    '<label>\u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631</label><input id=\"i-name\" dir=\"auto\" placeholder=\"\u0645\u062b\u0627\u0644: \u062f\u0647\u0628 \u062f\u0627\u064a\u0641\u0631\u0632\">' +\n    '<label>\u0644\u0648\u062c\u0648 \u0627\u0644\u0633\u0646\u062a\u0631 (\u0627\u062e\u062a\u064a\u0627\u0631\u064a)</label><input id=\"i-logo\" type=\"file\" accept=\"image/*\">' +\n    '<div class=\"logo-prev\" id=\"i-prev\"></div>' +\n    '<label>\u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646</label><input id=\"i-phone\" dir=\"ltr\" class=\"mono\" placeholder=\"+20\u2026\">' +\n    '<label>\u0627\u0644\u062e\u0637\u0629</label><select id=\"i-plan\">' +\n    ['monthly', 'yearly', 'setup'].map((p) => '<option value=\"' + p + '\">' + PLAN_LABEL[p] + '</option>').join('') +\n    '</select>' +\n    '<label>\u0645\u062f\u0641\u0648\u0639 \u0644\u062d\u062f</label>' +\n    '<span class=\"datewrap\"><input id=\"i-paid\" type=\"date\"><span class=\"echo empty\" id=\"i-echo\">\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629</span></span>' +\n    '<label>\u0639\u062f\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629</label><input id=\"i-cap\" type=\"number\" inputmode=\"numeric\" min=\"1\" max=\"100\" value=\"8\">' +\n    '<label>\u0645\u0644\u0627\u062d\u0638\u0627\u062a</label><input id=\"i-note\" dir=\"auto\" maxlength=\"200\" placeholder=\"\u0627\u062e\u062a\u064a\u0627\u0631\u064a\">' +\n    '<button id=\"i-go\">\u0627\u0639\u0645\u0644 \u0627\u0644\u0644\u064a\u0646\u0643</button>' +\n    '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>' +\n    '<div class=\"err\" id=\"i-err\"></div>',\n  );\n  let LOGO = '';\n  const logoIn = $('i-logo'), logoPrev = $('i-prev');\n  logoIn.addEventListener('change', async () => {\n    const f = logoIn.files && logoIn.files[0];\n    LOGO = '';\n    logoPrev.innerHTML = '';\n    if (!f) return;\n    try {\n      LOGO = await readLogo(f);\n      logoPrev.innerHTML = '<img src=\"' + LOGO + '\" alt=\"\">';\n    } catch (e) { logoPrev.textContent = '\u0627\u0644\u0635\u0648\u0631\u0629 \u062f\u064a \u0645\u0634 \u0645\u0642\u0631\u0648\u0621\u0629'; }\n  });\n  const paid = $('i-paid'), echo = $('i-echo');\n  const paint = () => {\n    echo.textContent = paid.value ? ddmm(paid.value) : '\u064a\u0648\u0645/\u0634\u0647\u0631/\u0633\u0646\u0629';\n    echo.classList.toggle('empty', !paid.value);\n  };\n  paid.addEventListener('change', paint);\n  paid.addEventListener('input', paint);\n  $('i-go').onclick = async () => {\n    const body = {\n      name: $('i-name').value.trim(),\n      phone: $('i-phone').value.trim(),\n      plan: $('i-plan').value,\n      paidUntil: paid.value,\n      deviceCap: Number($('i-cap').value || 8),\n      note: ($('i-note') ? $('i-note').value.trim() : ''),\n    };\n    const err = $('i-err');\n    if (!body.paidUntil) { err.textContent = '\u0627\u062e\u062a\u0627\u0631 \u0627\u0644\u062a\u0627\u0631\u064a\u062e'; return; }\n    if (LOGO) body.logo = LOGO;\n    let out;\n    try {\n      const r = await api('/v1/admin/invite', { method: 'POST', body: JSON.stringify(body) });\n      out = await r.json();\n      if (!r.ok) { err.textContent = '\u0645\u0634 \u0627\u062a\u0639\u0645\u0644: ' + (out.error || r.status); return; }\n    } catch (e) { err.textContent = '\u0645\u0641\u064a\u0634 \u0646\u062a'; return; }\n    const link = APP_URL + '#/invite/' + out.token;\n    openSheet(\n      '<h3>\u0627\u0644\u0644\u064a\u0646\u0643 \u062c\u0627\u0647\u0632</h3>' +\n      '<p class=\"sub\">\u0627\u0628\u0639\u062a\u0647 \u0644\u0644\u0645\u062f\u064a\u0631 \u0639\u0644\u0649 \u0648\u0627\u062a\u0633\u0627\u0628. \u0628\u064a\u0641\u062a\u062d \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629\u060c \u0648\u0635\u0627\u0644\u062d ' + esc(String(out.days || 7)) + ' \u064a\u0648\u0645.</p>' +\n      '<div class=\"card mono\" style=\"word-break:break-all\">' + esc(link) + '</div>' +\n      '<button id=\"i-copy\">\u0627\u0646\u0633\u062e \u0627\u0644\u0644\u064a\u0646\u0643</button>' +\n      '<button class=\"ghost\" data-close>\u062a\u0645</button>',\n    );\n    $('i-copy').onclick = async () => {\n      try { await navigator.clipboard.writeText(link); toast('\u0627\u062a\u0646\u0633\u062e'); }\n      catch (e) { toast('\u0627\u0646\u0633\u062e\u0647 \u0628\u0625\u064a\u062f\u0643'); }\n    };\n    load();\n    loadActivity();\n  };\n}\n\nfunction openLink(l) {\n  const code = l.code || '';\n  const name = l.name || '';\n  const shown = name || code || l.centre.slice(0, 8);\n  const msgFor = (c) => {\n    const lines = ['\u0623\u0647\u0644\u0627\u064b \ud83d\udc4b \u062f\u0647 \u062a\u0637\u0628\u064a\u0642 Octode \u0628\u062a\u0627\u0639 \u0633\u0646\u062a\u0631 ' + (l.name || c || l.centre.slice(0, 8)) + ': ' + APP_URL];\n    if (c) lines.push('\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631: ' + c);\n    lines.push('\u0646\u0632\u0651\u0644 \u0627\u0644\u062a\u0637\u0628\u064a\u0642 \u0639\u0644\u0649 \u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644\u060c \u0648\u0623\u0648\u0644 \u0645\u0631\u0629 \u062a\u062f\u062e\u0644 \u0627\u0644\u0643\u0648\u062f.');\n    return lines.join('\\n');\n  };\n  const msg = msgFor(code);\n  openSheet(\n    '<h3>\u0644\u064a\u0646\u0643 \u0627\u0644\u0633\u0646\u062a\u0631</h3>' +\n    '<p class=\"sub\">\u0627\u0628\u0639\u062a\u0647\u0645 \u0644\u0644\u0633\u0646\u062a\u0631 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629: \u0627\u0644\u0644\u064a\u0646\u0643 \u0648\u0627\u0644\u0643\u0648\u062f.</p>' +\n    '<label>\u0627\u0644\u062a\u0637\u0628\u064a\u0642</label>' +\n    '<div class=\"copyrow\"><span class=\"val mono\">' + esc(APP_URL) + '</span><button class=\"ghost\" id=\"cp-app\">\u0627\u0646\u0633\u062e</button></div>' +\n    '<label>\u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631</label>' +\n    (name\n      ? '<div class=\"copyrow\"><span class=\"val\">' + esc(name) + '</span></div>'\n      : '<input id=\"set-name\" placeholder=\"\u0627\u0633\u0645 \u0627\u0644\u0633\u0646\u062a\u0631\">') +\n    '<label>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631</label>' +\n    (code\n      ? '<div class=\"copyrow\"><span class=\"val mono wrap\">' + esc(code) + '</span><button class=\"ghost\" id=\"cp-code\">\u0627\u0646\u0633\u062e</button></div>'\n      : '<input id=\"set-code\" dir=\"ltr\" class=\"mono\" placeholder=\"XXXX-XXXX-\u2026\"><div class=\"hint\">\u0627\u0644\u0643\u0648\u062f \u0645\u0634 \u0645\u062a\u0633\u062c\u0644 \u0639\u0644\u0649 \u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u2014 \u0627\u0643\u062a\u0628\u0647 \u0647\u0646\u0627 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629 \u0648\u0647\u0648 \u0628\u064a\u0641\u0636\u0644.</div>') +\n    '<label>\u0631\u0633\u0627\u0644\u0629 \u0648\u0627\u062a\u0633\u0627\u0628</label>' +\n    '<div class=\"msg\" dir=\"rtl\">' + esc(msg) + '</div>' +\n    '<button id=\"cp-msg\">\u0627\u0646\u0633\u062e \u0627\u0644\u0631\u0633\u0627\u0644\u0629</button>' +\n    (!name || !code ? '<button class=\"ghost\" id=\"save-details\">\u0627\u062d\u0641\u0638 \u0627\u0644\u0627\u0633\u0645 \u0648\u0627\u0644\u0643\u0648\u062f</button>' : '') +\n    '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n  );\n  const sh = $('sheet');\n  sh.querySelector('#cp-app').onclick = () => copy(APP_URL);\n  const cc = sh.querySelector('#cp-code');\n  if (cc) cc.onclick = () => copy(code);\n  sh.querySelector('#cp-msg').onclick = () => { const el = sh.querySelector('#set-code'); const typed = el && el.value.trim(); copy(msgFor(typed || code)); }; const msgEl = sh.querySelector('.msg'); const repaintMsg = () => { const el = sh.querySelector('#set-code'); const typed = el && el.value.trim(); if (msgEl) msgEl.textContent = msgFor(typed || code); }; const scEl = sh.querySelector('#set-code'); if (scEl) scEl.addEventListener('input', repaintMsg); const snEl = sh.querySelector('#set-name'); if (snEl) snEl.addEventListener('input', repaintMsg);\n  const save = sh.querySelector('#save-details');\n  if (save) {\n    save.onclick = async () => {\n      const body = { centre: l.centre };\n      const c = sh.querySelector('#set-code');\n      const n = sh.querySelector('#set-name');\n      if (c && c.value.trim()) body.code = c.value.trim();\n      if (n && n.value.trim()) body.name = n.value.trim();\n      if (!body.code && !body.name) return toast('\u0627\u0643\u062a\u0628 \u0627\u0644\u0627\u0633\u0645 \u0623\u0648 \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0623\u0648\u0644');\n      try {\n        const r = await api('/v1/admin/code', { method: 'POST', body: JSON.stringify(body) });\n        if (!r.ok) return toast('\u0645\u0634 \u0627\u062a\u062d\u0641\u0638');\n      } catch (e) { return; }\n      closeSheet();\n      toast('\u0627\u062a\u062d\u0641\u0638');\n      load();\n      loadActivity();\n    };\n  }\n}\n\nlet DEV_DATA = null;\nasync function openDevices(l) {\n  let d;\n  try {\n    const r = await api('/v1/admin/devices?centre=' + encodeURIComponent(l.centre));\n    d = await r.json();\n  } catch (e) { return; }\n  DEV_DATA = d;\n  renderDevicesSheet(l);\n}\nfunction renderDevicesSheet(l) {\n  const d = DEV_DATA;\n  if (!d) return;\n  // A row of hashes tells him nothing: he cannot tell which phone is the\n  // seller's and which is the one that was replaced. Each device carries a name\n  // he gives it once, and the hash stays underneath as the identity.\n  const rows = (d.devices || []).map((x) =>\n    '<div class=\"row\"><div class=\"who\"><div class=\"dev-name\">' + esc(x.label || '\u062c\u0647\u0627\u0632 \u0645\u0646 \u063a\u064a\u0631 \u0627\u0633\u0645') + '</div>' +\n    '<div class=\"mono who-sub\" dir=\"ltr\">' + esc(String(x.device).slice(0, 12)) + '\u2026</div>' +\n    '<div class=\"who-sub\">\u0623\u0648\u0644 \u0645\u0631\u0629 ' + esc(when(x.first_seen)) + ' \u00b7 \u0622\u062e\u0631 \u0645\u0631\u0629 ' + esc(when(x.last_seen)) + (x.app_ver ? ' \u00b7 \u0646\u0633\u062e\u0629 ' + esc(x.app_ver) : '') + '</div></div>' +\n    '<button class=\"ghost\" data-name=\"' + esc(x.device) + '\">\u0633\u0645\u0651\u064a\u0647</button>' +\n    (Number(x.blocked || 0)\n      ? '<span class=\"muted\" style=\"font-size:12px\">\u0645\u062a\u0634\u0627\u0644</span><button class=\"ghost\" data-back=\"' + esc(x.device) + '\">\u0631\u062c\u0651\u0639 \u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646</button>'\n      : '<button class=\"ghost\" data-rm=\"' + esc(x.device) + '\">\u0634\u064a\u0644</button>') + '</div>',\n  ).join('');\n  openSheet(\n    '<h3>\u0623\u062c\u0647\u0632\u0629 \u00ab' + esc(l.name || l.centre.slice(0, 8)) + '\u00bb</h3>' +\n    '<p class=\"sub\">' + (d.count || 0) + ' \u0645\u0646 ' + (l.deviceCap || 8) + ' \u062c\u0647\u0627\u0632. \u0634\u064a\u0644 \u062c\u0647\u0627\u0632 \u0627\u0644\u0628\u0627\u0626\u0639 \u0627\u0644\u0644\u064a \u063a\u064a\u0651\u0631 \u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644 \u0639\u0634\u0627\u0646 \u062a\u0641\u0636\u0649 \u0645\u0643\u0627\u0646.</p>' +\n    (rows || '<p class=\"sub\">\u0645\u0641\u064a\u0634 \u0623\u062c\u0647\u0632\u0629 \u0645\u0633\u062c\u0644\u0629.</p>') +\n    '<button class=\"ghost\" data-close>\u0631\u062c\u0648\u0639</button>',\n  );\n  $('sheet').querySelectorAll('[data-name]').forEach((b) => {\n    b.onclick = async () => {\n      const cur = (d.devices || []).find((x) => x.device === b.dataset.name) || {};\n      const name = await askText({\n        title: '\u0627\u0633\u0645 \u0627\u0644\u062c\u0647\u0627\u0632',\n        label: '\u0627\u0633\u0645 \u064a\u062e\u0644\u0651\u064a\u0643 \u062a\u0639\u0631\u0641 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647 \u2014 \u0645\u062b\u0627\u0644: \u0645\u0648\u0628\u0627\u064a\u0644 \u0631\u064a\u0645',\n        value: cur.label || '',\n        ok: '\u0627\u062d\u0641\u0638',\n      });\n      if (name == null) return;\n      try {\n        const r = await api('/v1/admin/devices', { method: 'POST', body: JSON.stringify({ centre: l.centre, device: b.dataset.name, label: name }) });\n        if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u062d\u0641\u0638 \u0627\u0644\u0627\u0633\u0645');\n      } catch (e) { return; }\n      toast('\u0627\u062a\u062d\u0641\u0638');\n      openDevices(l);\n    };\n  });\n  $('sheet').querySelectorAll('[data-back]').forEach((b) => {\n    b.onclick = async () => {\n      try { const r = await api('/v1/admin/devices/restore', { method: 'POST', body: JSON.stringify({ centre: l.centre, device: b.dataset.back }) }); if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0631\u062c\u0651\u0639\u0647'); } catch (e) { return; }\n      toast('\u0631\u062c\u0639 \u064a\u0634\u062a\u063a\u0644');\n      const x = (DEV_DATA.devices || []).find((y) => y.device === b.dataset.back);\n      if (x) { x.blocked = 0; x.blocked_at = ''; }\n      DEV_DATA.count = (DEV_DATA.devices || []).filter((y) => !Number(y.blocked || 0)).length;\n      renderDevicesSheet(l);\n    };\n  });\n  $('sheet').querySelectorAll('[data-rm]').forEach((b) => {\n    b.onclick = async () => {\n      const yes = await ask({\n        title: '\u062a\u0634\u064a\u0644 \u0627\u0644\u062c\u0647\u0627\u0632 \u062f\u0647\u061f',\n        body: '\u0627\u0644\u0645\u0648\u0628\u0627\u064a\u0644 \u062f\u0647 \u0647\u064a\u0642\u0641 \u0639\u0646 \u0627\u0644\u0634\u063a\u0644: \u064a\u0642\u0631\u0627 \u0648\u064a\u0637\u0628\u0639 \u0628\u0633\u060c \u0648\u0645\u0634 \u0647\u064a\u0639\u0631\u0641 \u064a\u062d\u0641\u0638 \u0648\u0644\u0627 \u064a\u062d\u062c\u0632\u060c \u0648\u0645\u0634 \u0647\u064a\u0631\u062c\u0639 \u0644\u0648\u062d\u062f\u0647. \u062a\u0642\u062f\u0631 \u062a\u0631\u062c\u0651\u0639\u0647 \u0645\u0646 \u0647\u0646\u0627 \u0641\u064a \u0623\u064a \u0648\u0642\u062a.',\n        ok: '\u0634\u064a\u0644\u0647',\n        danger: true,\n      });\n      if (!yes) return;\n      try {\n        const r = await api('/v1/admin/devices', { method: 'DELETE', body: JSON.stringify({ centre: l.centre, device: b.dataset.rm }) });\n        if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0634\u064a\u0644\u0647');\n      } catch (e) { return; }\n      toast('\u0627\u062a\u0634\u0627\u0644');\n      const x = (DEV_DATA.devices || []).find((y) => y.device === b.dataset.rm);\n      if (x) { x.blocked = 1; }\n      DEV_DATA.count = (DEV_DATA.devices || []).filter((y) => !Number(y.blocked || 0)).length;\n      renderDevicesSheet(l);\n      load();\n      loadActivity();\n    };\n  });\n}\n\nconst when = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') : '\u2014');\n// dd/mm/yyyy hh:mm, the order he reads\nconst whenAr = (iso) => {\n  if (!iso) return '\u2014';\n  const s = String(iso);\n  const d = s.slice(0, 10).split('-').reverse().join('/');\n  const t = s.slice(11, 16);\n  return (t ? d + ' ' + t : d);\n};\n// The log's values in his words: his date order, his language.\nconst prettyVals = (s) =>\n  String(s || '')\n    .replace(/\\b\\d{4}-\\d{2}-\\d{2}\\b/g, (m) => m.split('-').reverse().join('/'))\n    .replace(/\\bactive\\b/g, '\u0634\u063a\u0627\u0644')\n    .replace(/\\bsuspended\\b/g, '\u0645\u0648\u0642\u0648\u0641')\n    .replace(/\\bmonthly\\b/g, '\u0634\u0647\u0631\u064a')\n    .replace(/\\byearly\\b/g, '\u0633\u0646\u0648\u064a')\n    .replace(/\\bsetup\\b/g, '\u062a\u0623\u0633\u064a\u0633');\nconst detail = (a) => {\n  if (a.action === 'started') return '\u0628\u0642\u0649 \u0634\u063a\u0627\u0644';\n  if (a.action === 'stopped') return '\u0628\u0642\u0649 \u0645\u0648\u0642\u0648\u0641';\n  return prettyVals(a.after);\n};\nconst ACTION = {\n  'subscription saved': '\u0627\u062a\u062d\u0641\u0638 \u0627\u0644\u0627\u0634\u062a\u0631\u0627\u0643',\n  started: '\u0627\u062a\u0634\u063a\u0651\u0644',\n  stopped: '\u0627\u062a\u0648\u0642\u0641',\n  'device cap': '\u062d\u062f \u0627\u0644\u0623\u062c\u0647\u0632\u0629',\n  'device removed': '\u062c\u0647\u0627\u0632 \u0627\u062a\u0634\u0627\u0644',\n  'device blocked': '\u062c\u0647\u0627\u0632 \u0627\u062a\u0634\u0627\u0644',\n  'device restored': '\u0631\u062c\u0651\u0639 \u0627\u0644\u062c\u0647\u0627\u0632',\n  'device purged': '\u062c\u0647\u0627\u0632 \u0627\u062a\u0645\u0633\u062d \u062e\u0627\u0644\u0635',\n  'centre details': '\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0633\u0646\u062a\u0631',\n  'recovery code made': '\u0643\u0648\u062f \u0627\u0633\u062a\u0631\u062c\u0627\u0639',\n  'link created': '\u0644\u064a\u0646\u0643 \u062c\u062f\u064a\u062f',\n  'payment': '\u062f\u0641\u0639\u0629',\n  'renewal': '\u062a\u062c\u062f\u064a\u062f',\n  'centre created': '\u0627\u062a\u0639\u0645\u0644 \u0627\u0644\u0633\u0646\u062a\u0631',\n  'centre deleted': '\u0627\u062a\u0634\u0627\u0644 \u0627\u0644\u0633\u0646\u062a\u0631',\n};\n\n// The log was one unfiltered stream of every centre: a day of work at one\n// centre was buried under everything the others did. It now takes a centre and\n// two dates, and the filters stay where he left them while he reads.\nlet LOGROWS = [];\nconst logCentreName = (id) => {\n  const l = LICENCES.find((x) => x.centre === id);\n  return (l && (l.name || l.code)) || String(id || '').slice(0, 10);\n};\nfunction paintLogCentres() {\n  const sel = $('log-centre');\n  if (!sel) return;\n  const keep = sel.value;\n  const ids = new Set(LOGROWS.map((a) => a.centre).filter(Boolean));\n  for (const l of LICENCES) if (l.centre) ids.add(l.centre);\n  const opts = ['<option value=\"\">\u0643\u0644 \u0627\u0644\u0633\u0646\u0627\u062a\u0631</option>'];\n  for (const id of ids) opts.push('<option value=\"' + esc(id) + '\">' + esc(logCentreName(id)) + '</option>');\n  sel.innerHTML = opts.join('');\n  if (keep && ids.has(keep)) sel.value = keep;\n}\nfunction paintActivity() {\n  const box = $('activity');\n  if (!box) return;\n  const c = ($('log-centre') && $('log-centre').value) || '';\n  const from = ($('log-from') && $('log-from').value) || '';\n  const to = ($('log-to') && $('log-to').value) || '';\n  const rows = LOGROWS.filter((a) => {\n    if (c && a.centre !== c) return false;\n    const day = String(a.at || '').slice(0, 10);\n    if (from && day && day < from) return false;\n    if (to && day && day > to) return false;\n    return true;\n  });\n  const out = $('log-out');\n  if (out) {\n    const bits = [];\n    if (c) bits.push(logCentreName(c));\n    if (from) bits.push('\u0645\u0646 ' + ddmm(from));\n    if (to) bits.push('\u0644\u062d\u062f ' + ddmm(to));\n    out.textContent = bits.length\n      ? rows.length + ' \u062d\u0631\u0643\u0629 \u00b7 ' + bits.join(' \u00b7 ')\n      : rows.length + ' \u062d\u0631\u0643\u0629 \u0645\u0646 \u0622\u062e\u0631 ' + LOGROWS.length + ' \u2014 \u0627\u062e\u062a\u0627\u0631 \u0633\u0646\u062a\u0631 \u0623\u0648 \u062a\u0627\u0631\u064a\u062e \u0639\u0634\u0627\u0646 \u062a\u0636\u064a\u0651\u0642';\n  }\n  box.innerHTML =\n    rows\n      .map((a) => {\n        const what = detail(a);\n        return (\n          '<div class=\"act\"><div class=\"who\"><div class=\"what\">' + esc(ACTION[a.action] || a.action) + '</div>' +\n          '<div class=\"who-sub\">' + esc(logCentreName(a.centre)) + (what ? ' \u00b7 ' + esc(what) : '') + '</div></div>' +\n          '<div class=\"when\">' + esc(whenAr(a.at)) + '</div></div>'\n        );\n      })\n      .join('') || '<div class=\"empty\">' + (LOGROWS.length ? '\u0645\u0641\u064a\u0634 \u062d\u0631\u0643\u0629 \u0628\u0627\u0644\u0641\u0644\u062a\u0631 \u062f\u0647' : '\u0645\u0641\u064a\u0634 \u062d\u0631\u0643\u0629 \u0644\u0633\u0647') + '</div>';\n}\nasync function loadActivity() {\n  let d;\n  try {\n    const r = await api('/v1/admin/activity?limit=200');\n    d = await r.json();\n  } catch (e) { return; }\n  LOGROWS = d.activity || [];\n  paintLogCentres();\n  paintActivity();\n}\n\n/* tabs */\n// A short page fills the screen: the card runs to the tab bar instead of\n// stopping halfway and leaving a black band under it.\nfunction fillPage() {\n  const sec = document.querySelector('main#app section:not(.hidden)');\n  if (!sec) return;\n  // A card of filters is not the page: stretching it to the bottom pushes the\n  // list it filters off the screen.\n  const card = sec.querySelector(':scope > .card:not(.nofill)') || sec.querySelector('.card:not(.nofill)');\n  if (!card) return;\n  card.style.minHeight = '';\n  const tabs = document.querySelector('main#app nav.tabs');\n  const navH = tabs ? tabs.getBoundingClientRect().height : 0;\n  const top = card.getBoundingClientRect().top;\n  const room = Math.floor(window.innerHeight - top - navH - 16);\n  if (room > 0) card.style.minHeight = room + 'px';\n}\n\nfunction tab(which) {\n  $('tab-centres').classList.toggle('hidden', which !== 'centres');\n  $('tab-log').classList.toggle('hidden', which !== 'log');\n  $('tab-msgs').classList.toggle('hidden', which !== 'msgs');\n  $('tab-alerts').classList.toggle('hidden', which !== 'alerts');\n  $('tabbtn-centres').classList.toggle('on', which === 'centres');\n  $('tabbtn-log').classList.toggle('on', which === 'log');\n  fillPage();\n}\n$('tabbtn-centres').onclick = () => tab('centres');\n$('tabbtn-log').onclick = () => { tab('log'); loadActivity(); };\n$('actreload').onclick = loadActivity;\n\n// The recovery code: made here, shown once, and only its hash kept on the\n// server. It opens this panel on any device in place of the long key, so the\n// day he loses the key is not the day he loses the panel.\nasync function paintRecovery() {\n  const el = $('rec-state');\n  if (!el) return;\n  try {\n    const r = await api('/v1/admin/recovery');\n    const d = await r.json();\n    el.textContent = d.set\n      ? '\u0641\u064a\u0647 \u0643\u0648\u062f \u0627\u0633\u062a\u0631\u062c\u0627\u0639 \u0634\u063a\u0627\u0644\u060c \u0627\u062a\u0639\u0645\u0644 ' + (ddmm(String(d.madeAt || '').slice(0, 10)) || '\u0642\u0628\u0644 \u0643\u062f\u0647') + '. \u0644\u0648 \u0645\u0634 \u0639\u0627\u0631\u0641\u0647\u060c \u0627\u0639\u0645\u0644 \u0648\u0627\u062d\u062f \u062c\u062f\u064a\u062f \u2014 \u0627\u0644\u0642\u062f\u064a\u0645 \u0628\u064a\u0642\u0641.'\n      : '\u0645\u0641\u064a\u0634 \u0643\u0648\u062f \u0627\u0633\u062a\u0631\u062c\u0627\u0639 \u0644\u0633\u0647. \u0644\u0648 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0636\u0627\u0639\u060c \u0645\u0641\u064a\u0634 \u0637\u0631\u064a\u0642\u0629 \u062a\u062f\u062e\u0644 \u0628\u064a\u0647\u0627 \u063a\u064a\u0631 \u0625\u0646\u0643 \u062a\u0639\u0645\u0644 \u0648\u0627\u062d\u062f \u0645\u0646 \u0647\u0646\u0627 \u0627\u0644\u0623\u0648\u0644.';\n  } catch (e) {\n    el.textContent = '\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0634\u0648\u0641 \u062d\u0627\u0644\u0629 \u0627\u0644\u0643\u0648\u062f.';\n  }\n}\n$('rec-make').onclick = async () => {\n  const yes = await ask({\n    title: '\u0643\u0648\u062f \u0627\u0633\u062a\u0631\u062c\u0627\u0639 \u062c\u062f\u064a\u062f\u061f',\n    body: '\u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0642\u062f\u064a\u0645 \u0628\u064a\u0642\u0641 \u0644\u0648 \u0643\u0627\u0646 \u0641\u064a\u0647 \u0648\u0627\u062d\u062f. \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u062c\u062f\u064a\u062f \u0628\u064a\u0638\u0647\u0631 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629 \u0628\u0633 \u2014 \u0627\u0643\u062a\u0628\u0647 \u0639\u0644\u0649 \u0648\u0631\u0642 \u0623\u0648 \u062d\u0637\u0647 \u0641\u064a \u0645\u062f\u064a\u0631 \u0627\u0644\u0623\u0631\u0642\u0627\u0645\u060c \u0628\u0639\u064a\u062f \u0639\u0646 \u0627\u0644\u062a\u0644\u064a\u0641\u0648\u0646. \u0628\u064a\u062f\u062e\u0644\u0643 \u0627\u0644\u0644\u0648\u062d\u0629 \u0639\u0644\u0649 \u0623\u064a \u062c\u0647\u0627\u0632 \u0628\u062f\u0644 \u0627\u0644\u0645\u0641\u062a\u0627\u062d \u0627\u0644\u0637\u0648\u064a\u0644.',\n    ok: '\u0627\u0639\u0645\u0644\u0647',\n  });\n  if (!yes) return;\n  let d;\n  try {\n    const r = await api('/v1/admin/recovery', { method: 'POST' });\n    d = await r.json();\n    if (!r.ok) return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0639\u0645\u0644\u0647');\n  } catch (e) { return toast('\u0645\u0634 \u0639\u0627\u0631\u0641 \u0623\u0639\u0645\u0644\u0647'); }\n  $('rec-out').innerHTML =\n    '<div class=\"rcpt\"><div class=\"rcpt-title\">\u0643\u0648\u062f \u0627\u0644\u0627\u0633\u062a\u0631\u062c\u0627\u0639</div>' +\n    '<div class=\"rcpt-line mono\" dir=\"ltr\" style=\"font-size:17px;letter-spacing:1px\">' + esc(d.code) + '</div>' +\n    '<p class=\"hint\">\u0627\u0643\u062a\u0628\u0647 \u062f\u0644\u0648\u0642\u062a\u064a. \u0645\u0634 \u0647\u064a\u0638\u0647\u0631 \u062a\u0627\u0646\u064a.</p>' +\n    '<button class=\"ghost\" id=\"rec-copy\">\u0627\u0646\u0633\u062e \u0627\u0644\u0643\u0648\u062f</button></div>';\n  $('rec-copy').onclick = async () => {\n    try { await navigator.clipboard.writeText(d.code); toast('\u0627\u062a\u0646\u0633\u062e'); } catch (e) { toast('\u0627\u0646\u0633\u062e\u0647 \u0628\u0625\u064a\u062f\u0643'); }\n  };\n  paintRecovery();\n  loadActivity();\n};\n// The three filters narrow the log as he sets them, without a button to press:\n// a filter that needs applying is a filter he will not use.\nfor (const id of ['log-centre', 'log-from', 'log-to']) {\n  const el = $(id);\n  if (el) el.addEventListener('change', paintActivity);\n}\n$('add').onclick = () => openNewCentre();\n\nlet toastTimer = null;\nfunction toast(msg) {\n  let t = document.querySelector('.toast');\n  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }\n  t.textContent = msg;\n  t.classList.add('on');\n  clearTimeout(toastTimer);\n  toastTimer = setTimeout(() => t.classList.remove('on'), 1900);\n}\n\n/* ---------------- boot ---------------- */\n(async function boot() {\n  buildPad();\n  const started = Date.now();\n  const v = vaultInfo();\n  if (!v) {\n    show('setup');\n    $('key').focus();\n  } else {\n    paintDots(0);\n    show('unlock');\n  }\n  // The splash is not a loading spinner: it is the app's own face for the first\n  // moment, and it never sits there longer than it takes to paint.\n\n  if ('serviceWorker' in navigator) {\n    navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(() => {});\n  }\n})();\n</script>\n\n<script>\n  // The opening: the launch icon's octopus, then his cascade, then the card \u2014\n  // the same sequence and the same beats as the dive centre app, so the two\n  // apps open the same way. It takes itself away at 5.5s, or on the first tap\n  // after 1.5s. The PIN screen boots underneath it, so nothing waits on it.\n  (function () {\n    var splash = document.getElementById('splash');\n    if (!splash) return;\n    var G = ['..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'XXEXXEXX', 'XXXXXXXX', '.X.XX.X.', 'X..XX..X', '.X....X.'];\n    var NS = 'http://www.w3.org/2000/svg';\n    var oct = document.getElementById('s-oct');\n    var icon = document.getElementById('s-icon');\n    var AWAY_MS = 5 * 60 * 1000;\n    var SKIP_AFTER = 1500;\n    var playing = false, startedAt = 0, timer = null, hiddenAt = 0, startPending = false;\n\n    function cell(cls, x, y) {\n      var r = document.createElementNS(NS, 'rect');\n      r.setAttribute('x', 14 + x * 9);\n      r.setAttribute('y', 14 + y * 9);\n      r.setAttribute('width', 8.2);\n      r.setAttribute('height', 8.2);\n      r.setAttribute('rx', 1.2);\n      r.setAttribute('class', 'c' + cls);\n      r.style.setProperty('--w', (x % 2 ? 1.6 : -1.6) + 'px');\n      return r;\n    }\n    G.forEach(function (row, y) {\n      for (var x = 0; x < 8; x++) {\n        var ch = row[x];\n        if (ch === '.') continue;\n        var cls = (ch === 'E' ? ' e' : '') + (y >= 5 ? ' t' : '');\n        icon.appendChild(cell(cls, x, y));\n        var g = document.createElementNS(NS, 'g');\n        g.setAttribute('class', 'cw');\n        g.appendChild(cell(cls, x, y));\n        g.style.setProperty('--d', y * 90 + x * 35 + Math.random() * 120 + 'ms');\n        oct.appendChild(g);\n      }\n    });\n    var wm = document.getElementById('s-wm');\n    'Octode'.split('').forEach(function (ch, i) {\n      var sp = document.createElement('span');\n      sp.textContent = ch;\n      sp.style.setProperty('--i', i);\n      if (i > 2) sp.className = 'k';\n      wm.appendChild(sp);\n    });\n    var bar = document.getElementById('s-bar');\n    for (var i = 0; i < 8; i++) {\n      var b = document.createElement('i');\n      b.style.setProperty('--i', i);\n      bar.appendChild(b);\n    }\n    for (var j = 0; j < 12; j++) {\n      var q = document.createElement('div'), z = 4 + Math.random() * 6;\n      q.className = 'b';\n      q.style.cssText = 'left:' + Math.random() * 100 + '%;width:' + z + 'px;height:' + z + 'px;animation-duration:' + (7 + Math.random() * 7) + 's;animation-delay:' + Math.random() * 6 + 's';\n      splash.appendChild(q);\n    }\n    function play() {\n      if (playing) return;\n      if (document.hidden) { startPending = true; return; }\n      startPending = false;\n      clearTimeout(timer);\n      splash.style.display = '';\n      splash.classList.remove('gone');\n      splash.classList.remove('on');\n      void splash.offsetWidth;\n      splash.classList.add('on');\n      playing = true;\n      startedAt = Date.now();\n      timer = setTimeout(leave, 5500);\n    }\n    function leave() {\n      if (!playing) return;\n      playing = false;\n      clearTimeout(timer);\n      splash.classList.add('gone');\n      setTimeout(function () {\n        if (playing) return;\n        splash.classList.remove('on');\n        splash.style.display = 'none';\n      }, 320);\n    }\n    window.__splashLeave = leave;\n    function skip() {\n      if (!playing || Date.now() - startedAt < SKIP_AFTER) return;\n      leave();\n    }\n    ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {\n      window.addEventListener(ev, skip, { passive: true });\n    });\n    document.addEventListener('visibilitychange', function () {\n      if (document.hidden) { hiddenAt = Date.now(); return; }\n      if (startPending) { play(); return; }\n      if (!hiddenAt) return;\n      var away = Date.now() - hiddenAt;\n      hiddenAt = 0;\n      if (away >= AWAY_MS) play();\n    });\n    function startWhenPainted() {\n      requestAnimationFrame(function () {\n        requestAnimationFrame(function () { setTimeout(play, 80); });\n      });\n    }\n    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startWhenPainted, { once: true });\n    else startWhenPainted();\n  })();\n</script>\n<script>(function(){var B32='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';function norm(raw){var t=String(raw||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(t.indexOf('OCTODE')===0)t=t.slice(6);if(t.length!==32)return null;for(var i=0;i<t.length;i++){if(B32.indexOf(t.charAt(i))<0)return null;}return t;}function hex(buf){var a=new Uint8Array(buf);var o='';for(var i=0;i<a.length;i++){o+=(a[i]<16?'0':'')+a[i].toString(16);}return o;}function hash32(t){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)).then(hex);}var orig=window.openRenew;window.openRenew=function(l){orig(l);var f=document.getElementById('f-centre');if(!f)return;var lab=f.previousElementSibling;var box=document.createElement('div');box.innerHTML='<label>\u0643\u0648\u062f \u0627\u0644\u0633\u0646\u062a\u0631 \u0627\u0644\u0645\u0642\u0631\u0648\u0621</label><input id=f-read dir=ltr class=mono placeholder=OCTODE-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX><div class=hint id=f-read-hint>\u0627\u0644\u0635\u0642 \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0644\u064a \u0627\u0644\u0633\u0646\u062a\u0631 \u0628\u064a\u062f\u064a\u0647\u0648\u0644\u0643\u060c \u0648\u0647\u0648 \u0628\u064a\u062d\u0633\u0628 \u0627\u0644\u0666\u0664 \u062d\u0631\u0641 \u0644\u0648\u062d\u062f\u0647.</div>';if(lab&&lab.parentNode)lab.parentNode.insertBefore(box,lab);else f.parentNode.insertBefore(box,f);var inp=document.getElementById('f-read');var hint=document.getElementById('f-read-hint');f.addEventListener('input',function(){f.dataset.fromCode='';});inp.addEventListener('input',function(){var v=inp.value.trim();if(!v){hint.textContent='\u0627\u0644\u0635\u0642 \u0627\u0644\u0643\u0648\u062f \u0627\u0644\u0644\u064a \u0627\u0644\u0633\u0646\u062a\u0631 \u0628\u064a\u062f\u064a\u0647\u0648\u0644\u0643\u060c \u0648\u0647\u0648 \u0628\u064a\u062d\u0633\u0628 \u0627\u0644\u0666\u0664 \u062d\u0631\u0641 \u0644\u0648\u062d\u062f\u0647.';hint.style.color='';return;}var t=norm(v);if(!t){hint.textContent='\u062f\u0647 \u0645\u0634 \u0643\u0648\u062f \u0633\u0646\u062a\u0631 \u0635\u062d. \u0627\u0644\u0643\u0648\u062f \u0628\u064a\u0628\u062f\u0623 \u0628\u0640 OCTODE- \u0648\u0628\u0639\u062f\u0647 \u0668 \u0645\u062c\u0645\u0648\u0639\u0627\u062a \u0645\u0646 \u0664 \u062d\u0631\u0648\u0641 \u0623\u0648 \u0623\u0631\u0642\u0627\u0645.';hint.style.color='#ff9b93';if(f.dataset.fromCode==='1'){f.value='';f.dataset.fromCode='';}return;}hash32(t).then(function(h){f.value=h;f.dataset.fromCode='1';hint.textContent='\u062a\u0645\u0627\u0645 \u2014 \u0627\u0644\u0666\u0664 \u062d\u0631\u0641 \u0627\u062a\u0645\u0644\u0648\u0627 \u0645\u0646 \u0627\u0644\u0643\u0648\u062f.';hint.style.color='#3ddc97';});});};})();</script>\n</body></html>\n";

const ADMIN_MANIFEST = "{\n  \"name\": \"Octode — الاشتراكات\",\n  \"short_name\": \"Octode\",\n  \"description\": \"مفتاح اشتراكات Octode: السناتر، اللينكات، الأجهزة، والسجل.\",\n  \"id\": \"/admin/\",\n  \"start_url\": \"/admin/\",\n  \"scope\": \"/admin/\",\n  \"display\": \"standalone\",\n  \"display_override\": [\"standalone\", \"minimal-ui\"],\n  \"orientation\": \"portrait\",\n  \"background_color\": \"#0b1a2b\",\n  \"theme_color\": \"#0b1a2b\",\n  \"lang\": \"ar\",\n  \"dir\": \"rtl\",\n  \"icons\": [\n    { \"src\": \"/admin/icon-192.png\", \"sizes\": \"192x192\", \"type\": \"image/png\", \"purpose\": \"any\" },\n    { \"src\": \"/admin/icon-512.png\", \"sizes\": \"512x512\", \"type\": \"image/png\", \"purpose\": \"any\" },\n    { \"src\": \"/admin/icon-maskable-512.png\", \"sizes\": \"512x512\", \"type\": \"image/png\", \"purpose\": \"maskable\" }\n  ]\n}\n";

const ADMIN_SW = "// The admin app's own cache. The shell opens with no network; the numbers never\n// come from the cache, because a licence screen that shows yesterday's state is\n// worse than one that says it cannot reach the server.\nconst CACHE = 'octode-admin-c0e2491ea7';\nconst SHELL = [\n  '/admin/',\n  '/admin/manifest.webmanifest',\n  '/admin/icon-192.png',\n  '/admin/icon-512.png',\n  '/admin/icon-maskable-512.png',\n  '/admin/icon-180.png',\n];\n\nself.addEventListener('install', (e) => {\n  e.waitUntil(\n    (async () => {\n      const c = await caches.open(CACHE);\n      for (const url of SHELL) {\n        try {\n          const r = await fetch(url, { cache: 'reload' });\n          if (r && r.ok) await c.put(url, r.clone());\n        } catch (err) {\n          /* one missing icon must not stop the app installing */\n        }\n      }\n      await self.skipWaiting();\n    })(),\n  );\n});\n\nself.addEventListener('activate', (e) => {\n  e.waitUntil(\n    (async () => {\n      for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);\n      await self.clients.claim();\n    })(),\n  );\n});\n\nself.addEventListener('fetch', (e) => {\n  const req = e.request;\n  if (req.method !== 'GET') return;\n  const url = new URL(req.url);\n  if (url.origin !== self.location.origin) return;\n  // Live numbers are never cached.\n  if (url.pathname.startsWith('/v1/')) return;\n  if (req.mode === 'navigate') {\n    e.respondWith(\n      (async () => {\n        try {\n          const r = await fetch(req);\n          const c = await caches.open(CACHE);\n          c.put('/admin/', r.clone());\n          return r;\n        } catch (err) {\n          const hit = await caches.match('/admin/');\n          return hit || new Response('مفيش نت', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });\n        }\n      })(),\n    );\n    return;\n  }\n  e.respondWith(\n    (async () => {\n      const hit = await caches.match(req);\n      if (hit) return hit;\n      try {\n        const r = await fetch(req);\n        if (r && r.ok && url.pathname.startsWith('/admin/')) {\n          const c = await caches.open(CACHE);\n          c.put(req, r.clone());\n        }\n        return r;\n      } catch (err) {\n        return new Response('', { status: 504 });\n      }\n    })(),\n  );\n});\n";

const ADMIN_ICONS = {"icon-192.png":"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","icon-512.png":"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","icon-maskable-512.png":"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AABCCQBAKAEACCUAAKEEACCUAACEEgCAUAIAEEoAAEIJAEAoAQAIJQAAoQQAIJQAAIQSAIBQAgAQSgAAQgkAQCgBAAglAAChBAAglAAAhBIAgFACABBKAABCCQBAKAEACCUAAKEEACCUAACEEgCAUAIAEEoAAEIJAEAoAQAIJQAAoQQAIJQAAIQSAIBQAgAQSgAAQgkAQCgBAAglAAChBAAglAAAhBIAgFACABBKAABCCQBAKAEACCUAAKEEACCUAACEEgCAUAIAEEoAAEIJAEAoAQAIJQAAoQQAIJQAAIQSAIBQAgAQSgAAQgkAQCgBAAglAAChBAAglAAAhBIAgFACABBKAABCCQBAKAEACCUAAKEEACCUAACEEgCAUAIAEEoAAEIJAEAoAQAIJQAAoQQAIJQAAIQSAIBQAgAQSgAAQgkAQCgBAAglAAChBAAglAAAhBIAgFACABBKAABCCQBAKAEACCUAAKEEACCUAACEEgCAUAIAEEoAAEIJAEAoAQAIJQAAoQQAIJQAAIQSAIBQAgAQSgAAQgkAQCgBAAglAAChBAAglAAAhBIAgFD/B2h7bF8f+MHDAAAAAElFTkSuQmCC","icon-180.png":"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"};


const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, x-admin-key',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

// A centre id is a 64-character hex string. Anything else never reaches SQL.
const isCentreId = (s) => /^[0-9a-f]{64}$/i.test(String(s || ''));
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
// A link token is 32 hex characters: long enough that guessing one is hopeless,
// short enough to survive a chat app turning it into a link.
const isInviteToken = (s) => /^[0-9a-f]{32}$/.test(String(s || ''));
const isPast = (iso) => {
  const t = new Date(String(iso || '')).getTime();
  return Number.isFinite(t) && Date.now() > t;
};
// The centre's website as it should be stored: a real http(s) address, with the
// scheme added when he typed just the domain. Anything else is dropped,
// never stored and never turned into a link on his page.
function cleanSite(v) {
  let t = String(v || '').trim().slice(0, 160);
  if (!t) return '';
  if (!/^https?:\/\//i.test(t)) t = 'https://' + t.replace(/^\/+/, '');
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return '';
    return u.toString().replace(/\/$/, '');
  } catch (e) {
    return '';
  }
}
const STATES = new Set(['active', 'suspended']);

async function readJson(req) {
  try {
    return await req.json();
  } catch {
    return null;
  }
}

function rowOut(r) {
  if (!r) return null;
  return {
    centre: r.centre,
    plan: r.plan || '',
    startedAt: r.started_at || '',
    paidUntil: r.paid_until || '',
    state: r.state || 'active',
    note: r.note || '',
    deviceCap: Number(r.device_cap || DEFAULT_DEVICE_CAP),
    code: r.code || '',
    name: r.name || '',
    retiredAt: r.retired_at || '',
    replacedBy: r.replaced_by || '',
    syncId: r.sync_id || '',
  };
}

// The centre's code: 20 random bytes as 32 base32 characters, the same shape
// the app itself prints (OCTODE-062M-GS2T-…). A rotated code has to be a real
// code, or the centre cannot type it back into its own app.
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCentreCode() {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
const groupCode = (bare) => String(bare).match(/.{1,4}/g).join('-');
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
// The centre's id on the sync worker, derived from the code the manager types.
// The phone decodes the same code to a 20-byte key and hashes it with the same
// suffix, so both sides land on one id without anything being registered first.
const CODE_B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function codeToKeyBytes(code) {
  let text = String(code || '').toUpperCase().replace(/\s+/g, '');
  if (text.startsWith('OCTODE-')) text = text.slice(7);
  else if (text.startsWith('OCTODE')) text = text.slice(6).replace(/^-/, '');
  const clean = text.replace(/[^A-Z2-9]/g, '');
  let bits = '';
  for (const ch of clean) {
    const v = CODE_B32.indexOf(ch);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length && bytes.length < 20; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return bytes.length === 20 ? bytes : null;
}
async function centreIdFromCode(code) {
  const bytes = codeToKeyBytes(code);
  if (!bytes) return '';
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return sha256Hex(bin + '|divebook-centre');
}
// How long a replaced code still answers: the centre needs time to type the new
// one on its phone, and the app must never die in the middle of that.
const ROTATE_GRACE_DAYS = 7;

const DEFAULT_DEVICE_CAP = 8;

// The owner's inbox: what centres sent him, newest first. A read-only shape, so
// a watcher can poll it without touching anything.
async function messagesOut(env, limit = 50) {
  const { results } = await env.DB.prepare(
    'SELECT m.id, m.centre, m.name, m.code, m.text, m.at, m.read_at, m.reply, m.replied_at, (SELECT phone FROM centre_info WHERE centre = m.centre) AS phone FROM centre_messages m ORDER BY m.id DESC LIMIT ?',
  ).bind(Math.max(1, Math.min(200, Number(limit) || 50))).all();
  const rows = results || [];
  const unread = await env.DB.prepare("SELECT COUNT(*) AS n FROM centre_messages WHERE read_at = ''").first().catch(() => null);
  return { count: rows.length, unread: Number((unread && unread.n) || 0), rows };
}

async function countDevices(env, centre) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM devices WHERE centre = ? AND blocked = 0').bind(centre).first();
  return Number((r && r.n) || 0);
}

async function licenceFor(env, centre) {
  const r = await env.DB.prepare('SELECT centre, plan, started_at, paid_until, state, note, device_cap, code, name, retired_at, replaced_by FROM licences WHERE centre = ?').bind(centre).first();
  return rowOut(r);
}

// The centre's own code, so the admin page can hand him the link and the code
// together. It is the same code the app asks for; the worker only stores it for
// the page and never uses it for anything else.
async function ensureSchema(env) {
  // Everything the page needs, created if this database has never held it.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS licences (centre TEXT PRIMARY KEY, plan TEXT NOT NULL DEFAULT '', started_at TEXT NOT NULL DEFAULT '', paid_until TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'active', note TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', device_cap INTEGER NOT NULL DEFAULT 8, code TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* already there */
  }
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS devices (centre TEXT NOT NULL, device TEXT NOT NULL, first_seen TEXT NOT NULL DEFAULT '', last_seen TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', PRIMARY KEY (centre, device))",
    ).run();
  } catch (e) {
    /* already there */
  }
  // A device the owner removed is kept and flagged, never dropped: a dropped row
  // let the phone put itself back on its next licence check. A blocked phone is
  // answered with the flag and cannot register again until the owner restores it.
  try {
    await env.DB.prepare("ALTER TABLE devices ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0").run();
  } catch (e) {
    /* already there */
  }
  try {
    await env.DB.prepare("ALTER TABLE devices ADD COLUMN blocked_at TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* already there */
  }
  // The build each phone is actually running, sent with its licence check. One
  // centre-wide version line only ever showed the last phone to write it, so a
  // centre could not tell which of its phones was on which build.
  try {
    await env.DB.prepare("ALTER TABLE devices ADD COLUMN app_ver TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* already there */
  }
  // A centre the owner deleted. The licence row goes, but the phone still asks
  // about it, and a missing row used to read as «the server has never heard of
  // this centre — keep working». The tombstone is what lets the answer be the
  // truth: this centre is gone, stop taking new work.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS deleted_centres (centre TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', deleted_at TEXT NOT NULL DEFAULT '', sync_id TEXT NOT NULL DEFAULT '')",
    ).run();
    try {
      await env.DB.prepare("ALTER TABLE deleted_centres ADD COLUMN sync_id TEXT NOT NULL DEFAULT ''").run();
    } catch (e) {
      /* already there */
    }
  } catch (e) {
    /* already there */
  }
  try {
    await env.DB.prepare("ALTER TABLE licences ADD COLUMN code TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* the column is already there */
  }
  try {
    await env.DB.prepare("ALTER TABLE licences ADD COLUMN name TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* the column is already there */
  }
  try {
    await env.DB.prepare('ALTER TABLE licences ADD COLUMN device_cap INTEGER NOT NULL DEFAULT 8').run();
  } catch (e) {
    /* the column is already there */
  }
  // A name the owner gives a device, so a row in the panel is a phone he can
  // recognise and not a hash he has to guess at.
  try {
    await env.DB.prepare("ALTER TABLE devices ADD COLUMN label TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* the column is already there */
  }
  // A link's own logo: a centre that does not exist yet has no logo to show, so
  // the owner can put one on the link itself.
  try {
    await env.DB.prepare("ALTER TABLE invites ADD COLUMN logo TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* the column is already there */
  }
  // A way back into the panel that does not need the long key and does not need
  // anyone else: one code, made here, kept offline, and only its hash is stored.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS admin_recovery (id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL DEFAULT '', made_at TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* the column is already there */
  }
  // The centre's id on the sync worker, so the server can judge the licence for
  // the centre that is actually writing, not only the one the phone names.
  try {
    await env.DB.prepare("ALTER TABLE licences ADD COLUMN sync_id TEXT NOT NULL DEFAULT ''").run();
  } catch (e) {
    /* the column is already there */
  }
  try {
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, centre TEXT NOT NULL, action TEXT NOT NULL, before TEXT NOT NULL DEFAULT \'\', after TEXT NOT NULL DEFAULT \'\')',
    ).run();
  } catch (e) {
    /* already there */
  }
  // What the centre says about itself. Its own row, not a column on licences:
  // a centre reporting its name and logo must never look like a licence, and a
  // licence removed must never erase who the centre is.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS centre_info (centre TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', logo TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* already there */
  }
  // What a centre sends the owner when the app has stopped for it: one row per
  // message, with the centre's own name and code written into it so the inbox
  // reads like a letter and not like a hex id. No phone number anywhere: the
  // centre writes, the owner reads, and the panel answers.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS centre_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, centre TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '', read_at TEXT NOT NULL DEFAULT '', reply TEXT NOT NULL DEFAULT '', replied_at TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* already there */
  }
  // A rotated centre: the old row stays, switched off, and says which id took
  // over and when it stops answering for good.
  for (const sql of [
    "ALTER TABLE licences ADD COLUMN retired_at TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE licences ADD COLUMN replaced_by TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE centre_info ADD COLUMN app_ver TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE centre_info ADD COLUMN site TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE centre_info ADD COLUMN address TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE centre_info ADD COLUMN email TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE centre_info ADD COLUMN paper_code TEXT NOT NULL DEFAULT ''",
  ]) {
    try {
      await env.DB.prepare(sql).run();
    } catch (e) {
      /* the column is already there */
    }
  }
  // What he collected from a centre. His own record, typed by him: no card, no
  // invoice, nothing that pretends to be a payment system.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, centre TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, paid_at TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* already there */
  }
  // A licence the owner has set up but not yet tied to a phone: the centre's key
  // does not exist until its manager opens the app, so the owner cannot write a
  // licence row for it in advance. He writes an invite instead, sends one link,
  // and the phone that opens it claims the licence under its own id.
  try {
    await env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS invites (token TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', plan TEXT NOT NULL DEFAULT '', paid_until TEXT NOT NULL DEFAULT '', device_cap INTEGER NOT NULL DEFAULT 8, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '', used_at TEXT NOT NULL DEFAULT '', used_centre TEXT NOT NULL DEFAULT '')",
    ).run();
  } catch (e) {
    /* already there */
  }
}

async function logAction(env, centre, action, before, after) {
  try {
    await env.DB.prepare('INSERT INTO activity (at, centre, action, before, after) VALUES (?, ?, ?, ?, ?)')
      .bind(new Date().toISOString(), centre, action, String(before || ''), String(after || '')).run();
  } catch (e) {
    /* a log line is never worth failing an action for */
  }
}

function sameSecret(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || x.length !== y.length) return false;
  // Constant-time compare: a wrong secret must not be found one character at a time.
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// Two ways in: the long key he keeps in his password manager, and the recovery
// code he writes on paper. The code is stored only as a hash, so a copy of the
// database cannot be used to open the panel.
async function adminOk(req, env) {
  const key = req.headers.get('x-admin-key') || '';
  const want = String(env.ADMIN_KEY || '');
  if (want && sameSecret(key, want)) return true;
  if (!key) return false;
  try {
    const row = await env.DB.prepare('SELECT hash FROM admin_recovery WHERE id = 1').first();
    if (!row || !row.hash) return false;
    return sameSecret(await sha256Hex(key.trim().toUpperCase()), row.hash);
  } catch (e) {
    return false;
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, '');

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });

    if (path === '/v1/health') return json({ ok: true, at: new Date().toISOString() });

    // The switch, for whoever holds the admin key. Its own page, served from
    // here, so the key never has to sit inside the app on a centre's phone.
    // The app lives at /admin/ with the slash: that is the URL its own cache is
    // allowed to own. A bookmark of /admin still lands on it.
    // A HEAD is a GET that wants the headers only: a link preview or a check
    // tool asks that way, and it used to get a 404 from a page that is there.
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    if (path === '/admin' && isGet && !url.pathname.endsWith('/')) {
      return new Response(null, { status: 308, headers: { location: '/admin/', 'cache-control': 'no-store' } });
    }
    if (path === '/admin' && isGet) {
      return new Response(req.method === 'HEAD' ? null : ADMIN_PAGE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }

    // The admin app installs like the centre app does: its own manifest, its
    // own cache, its own icons. All of it comes from here, so there is no
    // second place to deploy when the switch changes.
    if (path === '/admin/manifest.webmanifest') {
      return new Response(ADMIN_MANIFEST, { status: 200, headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    if (path === '/admin/sw.js') {
      return new Response(ADMIN_SW, { status: 200, headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    if (path.startsWith('/admin/icon-')) {
      const b64 = ADMIN_ICONS[path.slice(7)];
      if (b64) {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        return new Response(bytes, { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
      }
    }

    // --- the app's own question -------------------------------------------
    if (path === '/v1/licence' && req.method === 'GET') {
      // The app's own question comes here first, on a database that may never
      // have seen the admin page. Every column this reads has to exist before
      // the read, or the first phone after a deploy gets an error page.
      await ensureSchema(env);
      const centre = String(url.searchParams.get('centre') || '').toLowerCase();
      if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
      const lic = await licenceFor(env, centre);
      if (!lic) {
        // Deleted by the owner: the phone is told plainly, so a centre that was
        // removed stops recording instead of living on as an unknown id.
        const gone = await env.DB.prepare('SELECT name, deleted_at FROM deleted_centres WHERE centre = ?').bind(centre).first().catch(() => null);
        if (gone) {
          return json({ centre, plan: '', startedAt: '', paidUntil: '', state: 'suspended', deleted: true, deletedAt: gone.deleted_at || '', name: gone.name || '', devices: 0 });
        }
        return json({ error: 'no licence for this centre', centre }, 404);
      }

      // A code that has been rotated away still answers for a week, as an active
      // licence, so the centre can type the new code on its phone without the
      // app stopping under it. After the week it answers «suspended», which the
      // app already reads as: show and print what you have, take nothing new.
      if (lic.state === 'retired') {
        const at = new Date(String(lic.retiredAt || '')).getTime();
        const until = Number.isFinite(at) ? at + ROTATE_GRACE_DAYS * 24 * 60 * 60 * 1000 : 0;
        if (Date.now() > until) return json({ ...lic, state: 'suspended', retired: true });
        lic.state = 'active';
        lic.retired = true;
        lic.retiredUntil = new Date(until).toISOString();
        lic.replacedBy = lic.replacedBy || '';
      }

      // Which phone is asking. A random id the app made on the device, nothing
      // about the phone itself. It is how a centre that hands its code around
      // shows up as more phones than it owns.
      //
      // It is required. While it was optional, a phone that simply left it off
      // was never counted and never refused, so a centre could run on any number
      // of phones and the cap meant nothing. The app has always sent it.
      const device = String(url.searchParams.get('device') || '').trim();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(device)) {
        return json({ error: 'device required', centre }, 400);
      }
      // The build this phone is running. It is what the owner needs when a
      // centre has three phones and only one of them is behind.
      const rawVer = String(url.searchParams.get('ver') || url.searchParams.get('build') || '').trim();
      const devVer = /^[A-Za-z0-9._-]{0,24}$/.test(rawVer) ? rawVer : '';
      if (device) {
        const now = new Date().toISOString();
        const seen = await env.DB.prepare('SELECT device, blocked FROM devices WHERE centre = ? AND device = ?').bind(centre, device).first();
        // A phone the owner removed: the row stays, flagged, and every check
        // answers with the flag so the app goes read-only and says why. It is not
        // counted against the cap and it cannot register itself again.
        if (seen && Number(seen.blocked || 0)) {
          return json({ ...lic, devices: await countDevices(env, centre), blocked: true, deviceBlocked: true, deviceState: 'blocked' });
        }
        if (!seen) {
          const cap = Number(lic.deviceCap || DEFAULT_DEVICE_CAP);
          const count = await countDevices(env, centre);
          if (count >= cap) return json({ error: 'device_limit', cap, count, centre }, 409);
          await env.DB.prepare('INSERT INTO devices (centre, device, first_seen, last_seen, app_ver) VALUES (?, ?, ?, ?, ?)')
            .bind(centre, device, now, now, devVer).run();
        } else {
          await env.DB.prepare("UPDATE devices SET last_seen = ?, app_ver = CASE WHEN ? <> '' THEN ? ELSE app_ver END WHERE centre = ? AND device = ?")
            .bind(now, devVer, devVer, centre, device).run();
        }
      }
      return json({ ...lic, devices: await countDevices(env, centre) });
    }

    // --- a centre writing to the owner -------------------------------------
    // The lock screen's one action: the message is composed on the phone from
    // the centre's own name and code, so it can be sent as it stands. The proof
    // it is a real centre is its own id, which only a phone holding that
    // centre's key can produce; a message is one row and cannot change a
    // licence. One a minute, so a stuck phone cannot fill the inbox.
async function centreAuthOk(env, centre, auth) {
  // The phone already computes a proof of its centre key for every sync call.
  // When it sends that proof here too, this checks it against the hash the sync
  // worker keeps. No proof sent means an older app: the write is allowed as
  // before, so nothing breaks in the field, and the ceilings stay as the fence.
  const a = String(auth || '').toLowerCase();
  // A write with no proof is an older app: allowed for now, so a phone that has
  // not taken v787 yet keeps working. It becomes a refusal once both of his
  // phones report the new build.
  if (!/^[0-9a-f]{64}$/.test(a)) return null;
  const key = String(env.LICENCE_LOOKUP_KEY || '');
  if (!key) return null;
  // The licence and the sync server name a centre differently. The proof has to
  // be checked against the centre the licence is linked to, not against the
  // licence id — a licence that is not linked yet has nothing to check against,
  // and that first link is the report's whole job.
  let syncId = '';
  try {
    const row = await env.DB.prepare('SELECT sync_id FROM licences WHERE centre = ?').bind(centre).first();
    syncId = String((row && row.sync_id) || '').toLowerCase();
  } catch (e) {
    syncId = '';
  }
  if (!syncId) return null;
  try {
    const res = await fetch('https://sync.octode.net/v1/centre-auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-unseal-key': key },
      body: JSON.stringify({ centre: syncId, auth: a }),
    });
    if (!res.ok) return null;
    const out = await res.json().catch(() => null);
    if (!out) return null;
    return out.ok === true;
  } catch (e) {
    return null;
  }
}
    if (path === '/v1/centre/message' && req.method === 'POST') {
      await ensureSchema(env);
      const b = await readJson(req);
      const centre = String((b && b.centre) || '').toLowerCase();
      const text = String((b && b.text) || '').trim().slice(0, 1000);
      if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
      const proofM = await centreAuthOk(env, centre, b && b.auth);
      if (proofM === false) return json({ error: 'not this centre' }, 403);
      if (!text) return json({ error: 'empty message' }, 400);
      const now = new Date().toISOString();
      const last = await env.DB.prepare('SELECT at FROM centre_messages WHERE centre = ? ORDER BY id DESC LIMIT 1').bind(centre).first().catch(() => null);
      if (last && last.at && Date.now() - new Date(last.at).getTime() < 60 * 1000) {
        return json({ error: 'just sent', at: last.at }, 429);
      }
      const hourAgoM = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const recentM = await env.DB.prepare('SELECT COUNT(*) AS n FROM centre_messages WHERE centre = ? AND at > ?').bind(centre, hourAgoM).first().catch(() => null);
      if (recentM && Number(recentM.n) >= 6) return json({ error: 'too many messages', limit: 6 }, 429);
      const lic = await licenceFor(env, centre).catch(() => null);
      const info = await env.DB.prepare('SELECT name, phone FROM centre_info WHERE centre = ?').bind(centre).first().catch(() => null);
      const code = (lic && lic.code) || '';
      const name = (lic && lic.name) || (info && info.name) || '';
      await env.DB.prepare('INSERT INTO centre_messages (centre, name, code, text, at) VALUES (?, ?, ?, ?, ?)')
        .bind(centre, name, code, text, now).run();
      return json({ ok: true, at: now });
    }

    // --- the centre introduces itself --------------------------------------
    // Name and logo, so the admin list shows a centre rather than a hex id.
    // Same proof as the licence question: the 64-hex id derived from the key.
    // A logo is a small data URL; anything large is refused rather than stored.
    // What the sync worker asks before it stores a batch: the licence for the
    // centre that is writing, found by its sync id. The key is the worker's own
    // secret, so a phone cannot ask this about another centre.
    if (path === '/v1/licence-by-sync' && req.method === 'GET') {
      const want = String(url.searchParams.get('k') || '');
      const key = String(env.LICENCE_LOOKUP_KEY || '');
      if (!key || want !== key) return json({ error: 'unauthorized' }, 401);
      const syncId = String(url.searchParams.get('sync') || '').toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(syncId)) return json({ error: 'bad sync id' }, 400);
      await ensureSchema(env);
      let row = await env.DB.prepare('SELECT centre, state, paid_until, device_cap FROM licences WHERE sync_id = ?').bind(syncId).first();
      if (!row) {
        // A licence that has never been linked to a phone. The code it was issued
        // with is the phone's key, so the id the phone presents is proof it holds
        // that code: the first phone to arrive links it here. This is what lets a
        // centre whose licence was born without a link still come up, and it
        // never touches a licence that already has one.
        const unlinked = await env.DB.prepare("SELECT centre, code, state, paid_until, device_cap FROM licences WHERE (sync_id IS NULL OR sync_id = '') AND code <> '' LIMIT 200").all().catch(() => null);
        for (const cand of ((unlinked && unlinked.results) || [])) {
          if (await centreIdFromCode(cand.code) !== syncId) continue;
          await env.DB.prepare("UPDATE licences SET sync_id = ? WHERE centre = ? AND (sync_id IS NULL OR sync_id = '')").bind(syncId, cand.centre).run().catch(() => null);
          await logAction(env, cand.centre, 'sync link set by the first phone', '(none)', syncId.slice(0, 8)).catch(() => null);
          row = cand;
          break;
        }
      }
      if (row) {
        // The phone's own device id, when it sends one: the same count the app
        // gets at boot, now also on the write path, so a ninth phone cannot
        // keep trading by skipping the licence question.
        let deviceState = '';
        const device = String(url.searchParams.get('device') || '').trim();
        if (/^[A-Za-z0-9_-]{8,64}$/.test(device)) {
          const now = new Date().toISOString();
          const seen = await env.DB.prepare('SELECT device, blocked FROM devices WHERE centre = ? AND device = ?').bind(row.centre, device).first();
          if (seen && Number(seen.blocked || 0)) {
            deviceState = 'blocked';
          } else if (seen) {
            await env.DB.prepare('UPDATE devices SET last_seen = ? WHERE centre = ? AND device = ?').bind(now, row.centre, device).run();
            deviceState = 'ok';
          } else {
            const cap = Number(row.device_cap || DEFAULT_DEVICE_CAP);
            const count = await countDevices(env, row.centre);
            deviceState = count >= cap ? 'limit' : 'ok';
            if (deviceState === 'ok') await env.DB.prepare('INSERT INTO devices (centre, device, first_seen, last_seen) VALUES (?, ?, ?, ?)').bind(row.centre, device, now, now).run();
          }
        }
        return json({ centre: row.centre, state: row.state, paidUntil: row.paid_until, device: deviceState });
      }
      // A centre the owner deleted: the sync worker must refuse its writes too.
      const gone = await env.DB.prepare('SELECT centre, deleted_at FROM deleted_centres WHERE sync_id = ?').bind(syncId).first().catch(() => null);
      if (gone) return json({ centre: gone.centre, state: 'suspended', paidUntil: '', deleted: true });
      return json({ error: 'not found' }, 404);
    }

    if (path === '/v1/centre' && req.method === 'POST') {
      const b = await readJson(req);
      const centre = String((b && b.centre) || '').toLowerCase();
      if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
      const proofC = await centreAuthOk(env, centre, b && b.auth);
      if (proofC === false) return json({ error: 'not this centre' }, 403);
      const name = String((b && b.name) || '').trim().slice(0, 80);
      const phone = String((b && b.phone) || '').trim().slice(0, 40);
      const appVer = String((b && b.appVer) || '').trim().slice(0, 24);
      const site = cleanSite(b && (b.site || b.website));
      const address = String((b && b.address) || '').trim().slice(0, 160);
      const email = String((b && b.email) || '').trim().slice(0, 80);
      const paperCode = String((b && b.paperCode) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      // The centre's id on the sync worker, reported by the phone. Kept only if
      // it looks like one of ours; an empty value never wipes a good one. It is
      // how the sync worker's gate finds this centre's subscription when it is
      // asked to store a batch.
      const syncId = /^[0-9a-f]{64}$/.test(String((b && b.syncId) || '').toLowerCase()) ? String(b.syncId).toLowerCase() : '';
      let logo = String((b && b.logo) || '');
      if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) return json({ error: 'logo must be a small image data URL' }, 400);
      if (logo.length > 120000) return json({ error: 'logo too large', limit: 120000 }, 413);
      await ensureSchema(env);
      const now = new Date().toISOString();
      const hourAgoC = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const editsC = await env.DB.prepare("SELECT COUNT(*) AS n FROM activity WHERE centre = ? AND action = 'centre details' AND at > ?").bind(centre, hourAgoC).first().catch(() => null);
      if (editsC && Number(editsC.n) >= 20) return json({ error: 'too many changes', limit: 20 }, 429);
      const prev = await env.DB.prepare('SELECT name, logo, phone, app_ver, site, address, email, paper_code FROM centre_info WHERE centre = ?').bind(centre).first();
      await env.DB.prepare(
        `INSERT INTO centre_info (centre, name, logo, phone, updated_at, app_ver, site, address, email, paper_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(centre) DO UPDATE SET name = excluded.name, logo = CASE WHEN excluded.logo <> '' THEN excluded.logo ELSE centre_info.logo END, phone = excluded.phone, updated_at = excluded.updated_at, app_ver = excluded.app_ver, site = excluded.site, address = excluded.address, email = excluded.email, paper_code = excluded.paper_code`,
      ).bind(
        centre,
        name,
        logo,
        phone,
        now,
        appVer || (prev && prev.app_ver) || '',
        site || (prev && prev.site) || '',
        address || (prev && prev.address) || '',
        email || (prev && prev.email) || '',
        paperCode || (prev && prev.paper_code) || '',
      ).run();
      if (syncId) {
        // The link follows the phone that holds the code, but only while the
        // centre it already points at is gone: a phone that was reset or
        // installed again comes back with a new centre id, and a link that
        // could never move would leave the centre holding a licence the gate
        // cannot find. While the linked centre still exists the link stays put:
        // the code sits on every seller's phone, so a move away from a live
        // link would let staff carry a centre's subscription to another id.
        const held = await env.DB.prepare('SELECT sync_id FROM licences WHERE centre = ?').bind(centre).first().catch(() => null);
        const heldId = String((held && held.sync_id) || '');
        if (heldId && heldId !== syncId) {
          const key = String(env.LICENCE_LOOKUP_KEY || '');
          let alive = null;
          if (key) {
            try {
              const res = await fetch('https://sync.octode.net/v1/centre-alive', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-unseal-key': key },
                body: JSON.stringify({ centre: heldId }),
              });
              if (res.ok) {
                const out = await res.json().catch(() => null);
                alive = !!(out && out.alive);
              }
            } catch (e) {
              alive = null;
            }
          }
          if (alive === null) return json({ error: 'sync unreachable' }, 502);
          if (alive) return json({ error: 'link in use' }, 409);
        }
        if (heldId !== syncId) {
          await env.DB.prepare('UPDATE licences SET sync_id = ? WHERE centre = ?').bind(syncId, centre).run().catch(() => null);
          await logAction(env, centre, 'sync link moved', heldId ? heldId.slice(0, 8) : '(none)', syncId.slice(0, 8));
        }
        await env.DB.prepare('UPDATE deleted_centres SET sync_id = ? WHERE centre = ?').bind(syncId, centre).run().catch(() => null);
      }
      // Only a real change is worth a line in the log.
      const changed = !prev || prev.name !== name || prev.logo !== logo || prev.phone !== phone || (prev && prev.site) !== (site || (prev && prev.site) || '');
      if (changed) await logAction(env, centre, 'centre details', (prev && prev.name) || '', name || '(بدون اسم)');
      return json({ ok: true, centre, name, hasLogo: !!logo, appVer, site: site || (prev && prev.site) || '', at: now });
    }

    // --- the link the owner sends -----------------------------------------
    // GET answers what the link is worth before anyone commits to it: the shop's
    // name, how long it is paid for, whether it has been opened already, and
    // whether it has run out. It never answers with the licence itself, and it
    // never says which centre claimed it.
    if (path === '/v1/invite' && req.method === 'GET') {
      await ensureSchema(env);
      const token = String(url.searchParams.get('token') || '').trim().toLowerCase();
      if (!isInviteToken(token)) return json({ error: 'bad token' }, 400);
      const inv = await env.DB.prepare('SELECT * FROM invites WHERE token = ?').bind(token).first();
      if (!inv) return json({ error: 'unknown link' }, 404);
      const expired = isPast(inv.expires_at);
      return json({
        ok: true,
        name: inv.name || '',
        logo: inv.logo || '',
        phone: inv.phone || '',
        plan: inv.plan || '',
        paidUntil: inv.paid_until || '',
        deviceCap: Number(inv.device_cap || DEFAULT_DEVICE_CAP),
        used: !!inv.used_at,
        expired,
        expiresAt: inv.expires_at || '',
      });
    }

    // The phone that opened the link brings its own centre id, made from the key
    // it just generated. That id is the proof of which centre this is, exactly
    // as it is for the licence question: nothing here can open another centre's
    // records, and the link can only reserve the licence the owner already set.
    if (path === '/v1/invite/claim' && req.method === 'POST') {
      await ensureSchema(env);
      const b = await readJson(req);
      const token = String((b && b.token) || '').trim().toLowerCase();
      const centre = String((b && b.centre) || '').toLowerCase();
      if (!isInviteToken(token)) return json({ error: 'bad token' }, 400);
      if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
      const inv = await env.DB.prepare('SELECT * FROM invites WHERE token = ?').bind(token).first();
      if (!inv) return json({ error: 'unknown link' }, 404);
      if (inv.used_at) return json({ error: 'link already used', used: true }, 409);
      if (isPast(inv.expires_at)) return json({ error: 'link expired', expired: true }, 410);
      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const name = String((b && b.name) || inv.name || '').trim().slice(0, 80);
      const phone = String((b && b.phone) || inv.phone || '').trim().slice(0, 40);
      // One claim, one licence: the invite is spent in the same breath as the
      // row is written, and the claim only succeeds if the token was still
      // unused when it was read.
      const spent = await env.DB.prepare("UPDATE invites SET used_at = ?, used_centre = ? WHERE token = ? AND used_at = ''").bind(now, centre, token).run();
      if (!spent || !spent.meta || Number(spent.meta.changes || 0) !== 1) return json({ error: 'link already used', used: true }, 409);
      await env.DB.prepare(
        `INSERT INTO licences (centre, plan, started_at, paid_until, state, note, updated_at, device_cap, name)
         VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)
         ON CONFLICT(centre) DO UPDATE SET
           plan = excluded.plan, started_at = excluded.started_at, paid_until = excluded.paid_until,
           state = 'active', note = excluded.note, updated_at = excluded.updated_at,
           device_cap = excluded.device_cap, name = excluded.name`,
      )
        .bind(centre, inv.plan || '', today, inv.paid_until || '', 'via link', now, Number(inv.device_cap || DEFAULT_DEVICE_CAP), name)
        .run();
      if (name || phone) {
        try {
          await env.DB.prepare(
            `INSERT INTO centre_info (centre, name, phone, updated_at) VALUES (?, ?, ?, ?)
             ON CONFLICT(centre) DO UPDATE SET name = excluded.name, phone = excluded.phone, updated_at = excluded.updated_at`,
          ).bind(centre, name, phone, now).run();
        } catch (e) {
          /* the licence is what matters; the name is a convenience */
        }
      }
      await logAction(env, centre, 'licence claimed from a link', '', `${inv.plan || ''} · ${inv.paid_until || ''}`);
      return json({ ok: true, licence: await licenceFor(env, centre), name, paidUntil: inv.paid_until || '' });
    }

    // --- admin ------------------------------------------------------------
    if (path.startsWith('/v1/admin/')) {
      if (!(await adminOk(req, env))) return json({ error: 'unauthorized' }, 401);
      await ensureSchema(env);

      // The owner's half of the link: he sets the terms, gets a token, and sends
      // one URL. Nothing about the centre's records travels in it, and it can be
      // used once. A week is enough to send it and open it; after that it is
      // spent, and a new one costs one tap.
      if (path === '/v1/admin/invite' && req.method === 'POST') {
        const b = await readJson(req);
        const name = String((b && b.name) || '').trim().slice(0, 80);
        const phone = String((b && b.phone) || '').trim().slice(0, 40);
        const plan = String((b && b.plan) || '').slice(0, 40);
        const paidUntil = isDate(b && b.paidUntil) ? b.paidUntil : '';
        if (!paidUntil) return json({ error: 'paidUntil must be YYYY-MM-DD' }, 400);
        const days = Math.max(1, Math.min(30, Number((b && b.expiresDays) || 7) || 7));
        const cap = Math.max(1, Math.min(100, Number((b && b.deviceCap) || DEFAULT_DEVICE_CAP) || DEFAULT_DEVICE_CAP));
        const note = String((b && b.note) || '').slice(0, 200);
        let logo = String((b && b.logo) || '');
        if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) return json({ error: 'logo must be a small image data URL' }, 400);
        if (logo.length > 120000) return json({ error: 'logo too large', limit: 120000 }, 413);
        const token = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
        const now = new Date();
        const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
        await env.DB.prepare(
          'INSERT INTO invites (token, name, phone, plan, paid_until, device_cap, note, logo, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
          .bind(token, name, phone, plan, paidUntil, cap, note, logo, now.toISOString(), expiresAt)
          .run();
        await logAction(env, '', 'link created', '', `${name || '(بدون اسم)'} · ${plan} · ${paidUntil} · ${cap} أجهزة`);
        return json({ ok: true, token, expiresAt, paidUntil, plan, deviceCap: cap, name, phone, days });
      }

      if (path === '/v1/admin/invites' && req.method === 'GET') {
        const rows = await env.DB.prepare('SELECT * FROM invites ORDER BY created_at DESC LIMIT 100').all();
        return json({
          invites: (rows.results || []).map((r) => ({
            token: r.token,
            name: r.name,
            phone: r.phone,
            plan: r.plan,
            paidUntil: r.paid_until,
            deviceCap: Number(r.device_cap || DEFAULT_DEVICE_CAP),
            createdAt: r.created_at,
            expiresAt: r.expires_at,
            used: !!r.used_at,
            usedAt: r.used_at || '',
            usedCentre: r.used_centre || '',
          })),
        });
      }

      if (path === '/v1/admin/licence' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const plan = String((b && b.plan) || '').slice(0, 40);
        const startedAt = isDate(b && b.startedAt) ? b.startedAt : new Date().toISOString().slice(0, 10);
        const paidUntil = isDate(b && b.paidUntil) ? b.paidUntil : '';
        if (!paidUntil) return json({ error: 'paidUntil must be YYYY-MM-DD' }, 400);
        const state = STATES.has(b && b.state) ? b.state : 'active';
        const note = String((b && b.note) || '').slice(0, 200);
        // The cap comes with the renewal: a centre that grew is one number on
        // the sheet he already fills, not a second trip to the device screen.
        const askedCap = Number(b && b.cap);
        const cap = Number.isInteger(askedCap) && askedCap >= 1 && askedCap <= 200 ? askedCap : 0;
        // A save renews a centre that exists. It never creates one: a save for a
        // centre that has no row used to write a nameless, code-less licence and
        // delete the centre's tombstone, so a removed centre came back as a
        // ghost in the list and a deliberate deletion was quietly undone.
        const held0 = await env.DB.prepare('SELECT name FROM licences WHERE centre = ?').bind(centre).first().catch(() => null);
        if (!held0) return json({ error: 'no such centre' }, 404);
        await env.DB.prepare(
          `INSERT INTO licences (centre, plan, started_at, paid_until, state, note, updated_at, device_cap)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(centre) DO UPDATE SET
             plan = excluded.plan, started_at = excluded.started_at, paid_until = excluded.paid_until,
             state = excluded.state, note = excluded.note, updated_at = excluded.updated_at,
             device_cap = CASE WHEN ? > 0 THEN ? ELSE licences.device_cap END`,
        )
          .bind(centre, plan, startedAt, paidUntil, state, note, new Date().toISOString(), cap > 0 ? cap : DEFAULT_DEVICE_CAP, cap, cap)
          .run();
        await logAction(env, centre, 'subscription saved', '', `${plan} · ${paidUntil} · ${state}${cap > 0 ? ` · ${cap} devices` : ''}`);
        return json(await licenceFor(env, centre));
      }

      // A subscription written the way he sells one: he types the manager's
      // name, the price, the plan and how long it is paid for, and the centre
      // exists from that moment — with a code he can hold in his hand and send,
      // before the manager has installed anything. The identity is the code's
      // own text, hashed the same way the phone hashes it, so the manager's
      // phone lands on this exact centre when he types it.
      if (path === '/v1/admin/new-centre' && req.method === 'POST') {
        const b = await readJson(req);
        const name = String((b && b.name) || '').trim().slice(0, 80);
        if (!name) return json({ error: 'the manager\'s name is required' }, 400);
        const plan = String((b && b.plan) || 'yearly').slice(0, 40);
        const paidUntil = isDate(b && b.paidUntil) ? b.paidUntil : '';
        if (!paidUntil) return json({ error: 'paidUntil must be YYYY-MM-DD' }, 400);
        const note = String((b && b.note) || '').slice(0, 200);
        const price = Math.round(Number((b && b.price) || 0) * 100) / 100;
        if (!Number.isFinite(price) || price < 0 || price > 10000000) return json({ error: 'price must be a number' }, 400);
        const cap = Math.max(1, Math.min(50, Number((b && b.cap) || 0) || DEFAULT_DEVICE_CAP));
        // The code the manager will type: 32 characters of the app's own
        // alphabet (no 0, 1, O or I), which is what makes it readable out loud
        // and what the phone turns back into a key.
        const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = crypto.getRandomValues(new Uint8Array(20));
        let bits = '';
        for (const x of bytes) bits += x.toString(2).padStart(8, '0');
        let body = '';
        for (let i = 0; i + 5 <= bits.length; i += 5) body += ALPHA[parseInt(bits.slice(i, i + 5), 2)];
        const code = 'OCTODE-' + body.match(/.{1,4}/g).join('-');
        const centre = await sha256Hex(body);
        // Born linked: the phone turns this same code into this same sync id, so
        // the gate can find the subscription before the phone has ever reported.
        // Without it a new centre could not be created at all, because the
        // accounts push that would report the link was refused for want of it.
        const syncId = await centreIdFromCode(body);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO licences (centre, plan, started_at, paid_until, state, note, updated_at, device_cap, code, name, sync_id)
           VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)
           ON CONFLICT(centre) DO UPDATE SET
             plan = excluded.plan, paid_until = excluded.paid_until, state = excluded.state,
             note = excluded.note, updated_at = excluded.updated_at, device_cap = excluded.device_cap,
             code = excluded.code, name = excluded.name,
             sync_id = CASE WHEN licences.sync_id IS NULL OR licences.sync_id = '' THEN excluded.sync_id ELSE licences.sync_id END`,
        )
          .bind(centre, plan, now.slice(0, 10), paidUntil, note, now, cap, code, name, syncId)
          .run();
        if (price > 0) {
          await env.DB.prepare('INSERT INTO payments (centre, amount, paid_at, note, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(centre, price, now.slice(0, 10), note || 'subscription', now)
            .run();
        }
        await logAction(env, centre, 'centre created', '', `${name} · ${plan} · ${paidUntil} · ${price} · بواسطة صاحب التطبيق من اللوحة`);
        return json({ ok: true, centre, code, name, plan, paidUntil, price, cap });
      }

      // The recovery door: a centre whose manager is locked out and whose seal
      // is on. The seal lives on the sync worker, so this asks it with the key
      // the two workers already share. No licence, date, code or device moves.
      if (path === '/v1/admin/unseal' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const row = await env.DB.prepare('SELECT sync_id FROM licences WHERE centre = ?').bind(centre).first();
        const syncId = String((row && row.sync_id) || '').toLowerCase();
        if (!syncId) return json({ error: 'no sync link' }, 409);
        const key = String(env.LICENCE_LOOKUP_KEY || '');
        if (!key) return json({ error: 'not configured' }, 503);
        let res, out = {};
        try {
          res = await fetch('https://sync.octode.net/v1/unseal', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-unseal-key': key },
            body: JSON.stringify({ centre: syncId }),
          });
          out = await res.json().catch(() => ({}));
        } catch (e) {
          return json({ error: 'sync unreachable' }, 502);
        }
        if (!res.ok) return json({ error: out.error || 'refused' }, res.status === 404 ? 404 : 502);
        await logAction(env, centre, 'recovery door opened', out.wasSealed ? 'مقفول' : 'مفتوح', 'مفتوح');
        return json({ ok: true, wasSealed: !!out.wasSealed, sealed: false });
      }

      // The link between a licence and the phone that sells for it. A phone that
      // was reset or replaced comes back as a different centre id, and the app
      // cannot move the link itself once the old centre is still alive. This is
      // the owner's door: he pastes the id the phone shows, the licence follows
      // it, and the log keeps both ids and the fact that he did it here.
      if (path === '/v1/admin/link-sync' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const syncId = String((b && b.syncId) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        if (!/^[0-9a-f]{64}$/.test(syncId)) return json({ error: 'bad sync id' }, 400);
        await ensureSchema(env);
        const row = await env.DB.prepare('SELECT sync_id FROM licences WHERE centre = ?').bind(centre).first();
        if (!row) return json({ error: 'no licence' }, 404);
        const heldId = String(row.sync_id || '');
        if (heldId === syncId) return json({ error: 'same', syncId }, 409);
        await env.DB.prepare('UPDATE licences SET sync_id = ? WHERE centre = ?').bind(syncId, centre).run();
        await env.DB.prepare('UPDATE deleted_centres SET sync_id = ? WHERE centre = ?').bind(syncId, centre).run().catch(() => null);
        await logAction(env, centre, 'sync link set from panel', heldId ? heldId.slice(0, 8) : '(none)', syncId.slice(0, 8));
        return json({ ok: true, centre, syncId, before: heldId });
      }
      if (path === '/v1/admin/state' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const state = String((b && b.state) || '');
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        if (!STATES.has(state)) return json({ error: 'state must be active or suspended' }, 400);
        const prev = await env.DB.prepare('SELECT state FROM licences WHERE centre = ?').bind(centre).first();
        const res = await env.DB.prepare('UPDATE licences SET state = ?, updated_at = ? WHERE centre = ?')
          .bind(state, new Date().toISOString(), centre)
          .run();
        if (!res.meta || res.meta.changes === 0) return json({ error: 'no licence for this centre' }, 404);
        await logAction(env, centre, state === 'active' ? 'started' : 'stopped', (prev && prev.state) || '', state);
        return json(await licenceFor(env, centre));
      }

      if (path === '/v1/admin/list' && req.method === 'GET') {
        try {
        const { results } = await env.DB.prepare('SELECT centre, plan, started_at, paid_until, state, note, device_cap, code, name FROM licences ORDER BY updated_at DESC').all();
        const out = [];
        const month = new Date().toISOString().slice(0, 7);
        for (const r of results || []) {
          const info = await env.DB.prepare('SELECT name, logo, phone, updated_at, app_ver, site, address, email, paper_code FROM centre_info WHERE centre = ?').bind(r.centre).first();
          // What he charged this centre: the last payment and this month's
          // total, so the list says the money instead of hiding it in the log.
          const lastPay = await env.DB.prepare('SELECT amount, paid_at FROM payments WHERE centre = ? ORDER BY paid_at DESC, id DESC LIMIT 1').bind(r.centre).first().catch(() => null);
          const mth = await env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM payments WHERE centre = ? AND substr(paid_at, 1, 7) = ?').bind(r.centre, month).first().catch(() => null);
          out.push({
            ...rowOut(r),
            devices: await countDevices(env, r.centre),
            // The centre's own name and logo win over anything typed here: they
            // come from the app on the centre's phone.
            name: (info && info.name) || r.name || '',
            lastAmount: lastPay ? Number(lastPay.amount || 0) : 0,
            lastPaidAt: (lastPay && lastPay.paid_at) || '',
            monthTotal: mth ? Number(mth.t || 0) : 0,
            logo: (info && info.logo) || '',
            phone: (info && info.phone) || '',
            appVer: (info && info.app_ver) || '',
          site: (info && info.site) || '',
            site: (info && info.site) || '',
            address: (info && info.address) || '',
            email: (info && info.email) || '',
            paperCode: (info && info.paper_code) || '',
            infoAt: (info && info.updated_at) || '',
          });
        }
        return json({ count: out.length, licences: out });
        } catch (e) {
          return json({ error: String((e && e.message) || e), where: 'list' }, 500);
        }
      }

      // Everything about one centre in one call: who it is, what it bought,
      // how many phones, which phones, and what happened to it lately.
      if (path === '/v1/admin/centre' && req.method === 'GET') {
        const centre = String(url.searchParams.get('centre') || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const lic = await licenceFor(env, centre);
        const info = await env.DB.prepare('SELECT name, logo, phone, updated_at, app_ver, site, address, email, paper_code FROM centre_info WHERE centre = ?').bind(centre).first();
        const { results: devs } = await env.DB.prepare('SELECT device, first_seen, last_seen, blocked, blocked_at, app_ver FROM devices WHERE centre = ? ORDER BY blocked ASC, last_seen DESC').bind(centre).all();
        const { results: acts } = await env.DB.prepare('SELECT at, action, before, after FROM activity WHERE centre = ? ORDER BY id DESC LIMIT 30').bind(centre).all();
        return json({
          centre,
          licence: lic,
          name: (info && info.name) || (lic && lic.name) || '',
          logo: (info && info.logo) || '',
          phone: (info && info.phone) || '',
          appVer: (info && info.app_ver) || '',
          site: (info && info.site) || '',
          address: (info && info.address) || '',
          email: (info && info.email) || '',
          paperCode: (info && info.paper_code) || '',
          infoAt: (info && info.updated_at) || '',
          devices: devs || [],
          payments: (await env.DB.prepare('SELECT id, amount, paid_at, note, created_at FROM payments WHERE centre = ? ORDER BY paid_at DESC, id DESC').bind(centre).all()).results || [],
          activity: acts || [],
        });
      }

      // The cap is per centre: a centre that genuinely needs a ninth phone gets
      // it here, and the count it was already at stays visible.
      if (path === '/v1/admin/cap' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const cap = Number(b && b.cap);
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        if (!Number.isInteger(cap) || cap < 1 || cap > 200) return json({ error: 'cap must be 1-200' }, 400);
        const prev = await env.DB.prepare('SELECT device_cap FROM licences WHERE centre = ?').bind(centre).first();
        const res = await env.DB.prepare('UPDATE licences SET device_cap = ?, updated_at = ? WHERE centre = ?')
          .bind(cap, new Date().toISOString(), centre).run();
        if (!res.meta || res.meta.changes === 0) return json({ error: 'no licence for this centre' }, 404);
        await logAction(env, centre, 'device cap', String((prev && prev.device_cap) || ''), String(cap));
        return json(await licenceFor(env, centre));
      }

      // The inbox. GET is read-only and is what a watcher polls; marking read
      // and replying are separate writes, so nothing that reads can change it.
      if (path === '/v1/admin/messages' && req.method === 'GET') {
        return json(await messagesOut(env, url.searchParams.get('limit')));
      }
      if (path === '/v1/admin/messages/read' && req.method === 'POST') {
        const b = await readJson(req);
        const id = Number(b && b.id);
        if (!Number.isInteger(id) || id < 1) return json({ error: 'bad message id' }, 400);
        const now = new Date().toISOString();
        const res = await env.DB.prepare("UPDATE centre_messages SET read_at = ? WHERE id = ? AND read_at = ''").bind(now, id).run();
        if (!res.meta || res.meta.changes === 0) {
          const seen = await env.DB.prepare('SELECT id FROM centre_messages WHERE id = ?').bind(id).first();
          if (!seen) return json({ error: 'no such message' }, 404);
        }
        return json(await messagesOut(env, 50));
      }
      if (path === '/v1/admin/messages/reply' && req.method === 'POST') {
        const b = await readJson(req);
        const id = Number(b && b.id);
        const text = String((b && b.text) || '').trim().slice(0, 1000);
        if (!Number.isInteger(id) || id < 1) return json({ error: 'bad message id' }, 400);
        if (!text) return json({ error: 'empty reply' }, 400);
        const now = new Date().toISOString();
        const res = await env.DB.prepare("UPDATE centre_messages SET reply = ?, replied_at = ?, read_at = CASE WHEN read_at = '' THEN ? ELSE read_at END WHERE id = ?")
          .bind(text, now, now, id).run();
        if (!res.meta || res.meta.changes === 0) return json({ error: 'no such message' }, 404);
        return json(await messagesOut(env, 50));
      }

      if (path === '/v1/admin/devices' && req.method === 'GET') {
        const centre = String(url.searchParams.get('centre') || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const { results } = await env.DB.prepare('SELECT device, first_seen, last_seen, label, blocked, blocked_at, app_ver FROM devices WHERE centre = ? ORDER BY blocked ASC, last_seen DESC').bind(centre).all();
        const rows = results || [];
        return json({ centre, count: rows.filter((x) => !Number(x.blocked || 0)).length, devices: rows });
      }

      // Putting a removed phone back: clears the flag, and the phone works again on
      // its next check with no code to retype and no join.
      if (path === '/v1/admin/devices/restore' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const device = String((b && b.device) || '').trim();
        if (!isCentreId(centre) || !device) return json({ error: 'bad request' }, 400);
        const res = await env.DB.prepare("UPDATE devices SET blocked = 0, blocked_at = '' WHERE centre = ? AND device = ?").bind(centre, device).run();
        const back = res.meta && res.meta.changes ? 1 : 0;
        if (back) await logAction(env, centre, 'device restored', device, '');
        return json({ centre, restored: back, devices: await countDevices(env, centre) });
      }

      // Naming a device: the hash stays the identity, the name is what he reads.
      if (path === '/v1/admin/devices' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const device = String((b && b.device) || '').trim();
        const label = String((b && b.label) || '').trim().slice(0, 40);
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        if (!device) return json({ error: 'bad device' }, 400);
        const res = await env.DB.prepare('UPDATE devices SET label = ? WHERE centre = ? AND device = ?').bind(label, centre, device).run();
        if (!res.meta || res.meta.changes === 0) return json({ error: 'no such device' }, 404);
        await logAction(env, centre, 'device named', '', label);
        return json({ ok: true, centre, device, label });
      }

      // A seller changed phone: the old one has to go, or the centre runs out
      // of slots. Removing it frees the slot; the phone itself will have to
      // enter the centre code again.
      if (path === '/v1/admin/devices' && req.method === 'DELETE') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        const device = String((b && b.device) || '').trim();
        if (!isCentreId(centre) || !device) return json({ error: 'bad request' }, 400);
        // A row that was never a phone of this centre, or one the owner wants gone
        // for good: purge takes it off the list entirely. It only works on a row
        // that is already blocked, so an active phone can never be wiped in one
        // press by mistake.
        if (b && b.purge === true) {
          const was = await env.DB.prepare('SELECT blocked FROM devices WHERE centre = ? AND device = ?').bind(centre, device).first();
          if (!was) return json({ centre, purged: 0, devices: await countDevices(env, centre) });
          if (!Number(was.blocked || 0)) return json({ error: 'block it first' }, 409);
          const del = await env.DB.prepare('DELETE FROM devices WHERE centre = ? AND device = ?').bind(centre, device).run();
          const n = del.meta && del.meta.changes ? 1 : 0;
          if (n) await logAction(env, centre, 'device purged', device, '');
          return json({ centre, purged: n, devices: await countDevices(env, centre) });
        }
        // Blocked, not deleted: a deleted row came straight back the next time the
        // phone asked. The row stays so the phone can be told, and so the owner can
        // put it back without the phone having to join again.
        const res = await env.DB.prepare("UPDATE devices SET blocked = 1, blocked_at = ? WHERE centre = ? AND device = ?").bind(new Date().toISOString(), centre, device).run();
        const gone = res.meta && res.meta.changes ? 1 : 0;
        if (gone) await logAction(env, centre, 'device blocked', device, '');
        return json({ centre, removed: gone, blocked: gone ? 1 : 0, devices: await countDevices(env, centre) });
      }

      // The centre code, for the link sheet. Nothing else reads it.
      if (path === '/v1/admin/code' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const row = await env.DB.prepare('SELECT code, name FROM licences WHERE centre = ?').bind(centre).first();
        const code = b && b.code != null ? String(b.code).trim().toUpperCase().slice(0, 64) : (row && row.code) || '';
        const name = b && b.name != null ? String(b.name).trim().slice(0, 80) : (row && row.name) || '';
        await env.DB.prepare('UPDATE licences SET code = ?, name = ? WHERE centre = ?').bind(code, name, centre).run();
        await logAction(env, centre, 'centre details', `${(row && row.code) || ''} ${(row && row.name) || ''}`.trim(), `${code} ${name}`.trim());
        return json({ centre, code, name });
      }

      // Only the note, so a line he types does not have to carry a plan and a
      // date with it and risk overwriting them.
      if (path === '/v1/admin/note' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const note = String((b && b.note) || '').slice(0, 200);
        const prev = await env.DB.prepare('SELECT note FROM licences WHERE centre = ?').bind(centre).first();
        if (!prev) return json({ error: 'no licence for this centre' }, 404);
        await env.DB.prepare('UPDATE licences SET note = ?, updated_at = ? WHERE centre = ?')
          .bind(note, new Date().toISOString(), centre).run();
        await logAction(env, centre, 'note', (prev && prev.note) || '', note);
        return json({ centre, note });
      }

      // The two calls the panel makes to the sync side before and after a new
      // code. Both carry the owner's key, which is the same secret the sync
      // worker already trusts this worker for; no phone can make them.
      // Where the sync side answers. It is a variable so that a copy of this
      // worker can be pointed at a copy of the sync worker for a proof; the live
      // worker has no such variable set and keeps the product's own address.
      const SYNC_BASE = String(env.SYNC_URL || 'https://sync.octode.net').replace(/\/$/, '');
      async function syncPost(path, body) {
        try {
          const r = await fetch(SYNC_BASE + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-owner-key': String(env.LICENCE_LOOKUP_KEY || '') },
            body: JSON.stringify(body),
          });
          const text = await r.text().catch(() => '');
          let data = null;
          try { data = JSON.parse(text); } catch (e) {}
          return { ok: r.ok, status: r.status, data };
        } catch (e) {
          return { ok: false, status: 0, data: { error: 'sync_unreachable' } };
        }
      }

      // A new code for a centre whose code went to the wrong person. The licence
      // moves to the new id with its dates and its devices; the old row is kept,
      // marked retired, and keeps answering for a week.
      if (path === '/v1/admin/rotate' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const row = await env.DB.prepare('SELECT * FROM licences WHERE centre = ?').bind(centre).first();
        if (!row) return json({ error: 'no licence for this centre' }, 404);
        if (row.state === 'retired') return json({ error: 'this code was already rotated', replacedBy: row.replaced_by || '' }, 409);
        // A new code is only safe when the centre's records can follow it. The
        // sync side answers for that: is the records key sealed (so a rotation
        // re-seals rather than re-derives), and does every account carry the PIN
        // fingerprint that puts a phone's key back after the code changes? One
        // missing fingerprint is one person locked out, so the answer is no.
        const pre = await syncPost('/v1/rotate-check', { centre });
        const info0 = (pre && pre.data) || {};
        if (!pre.ok || !info0.exists) {
          return json({ error: 'sync_not_ready', detail: info0.why || 'the sync server did not answer', status: pre.status }, 409);
        }
        if (!info0.sealed) {
          return json({ error: 'not_sealed', detail: 'the centre has never opened on the new build, so its records key is not sealed yet' }, 409);
        }
        if (Array.isArray(info0.accountsWithoutPin) && info0.accountsWithoutPin.length) {
          return json({ error: 'accounts_without_pin', accounts: info0.accountsWithoutPin }, 409);
        }
        const bare = newCentreCode();
        const id = await sha256Hex(bare);
        const code = 'OCTODE-' + groupCode(bare);
        const now = new Date().toISOString();
        const info = await env.DB.prepare('SELECT name, logo, phone, app_ver FROM centre_info WHERE centre = ?').bind(centre).first();
        await env.DB.prepare(
          `INSERT INTO licences (centre, plan, started_at, paid_until, state, note, updated_at, device_cap, code, name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(id, row.plan || '', row.started_at || '', row.paid_until || '', 'active', row.note || '', now, Number(row.device_cap || DEFAULT_DEVICE_CAP), code, row.name || '').run();
        // The phones already registered keep working: their slots come across.
        await env.DB.prepare(
          'INSERT OR IGNORE INTO devices (centre, device, first_seen, last_seen) SELECT ?, device, first_seen, last_seen FROM devices WHERE centre = ?',
        ).bind(id, centre).run();
        if (info) {
          await env.DB.prepare(
            `INSERT INTO centre_info (centre, name, logo, phone, updated_at, app_ver) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(centre) DO UPDATE SET name = excluded.name, logo = excluded.logo, phone = excluded.phone, updated_at = excluded.updated_at, app_ver = excluded.app_ver`,
          ).bind(id, info.name || '', info.logo || '', info.phone || '', now, info.app_ver || '').run();
        }
        // The sync side re-seals the centre's records key under the new code.
        // It is the same key, so no stored row moves; and if it cannot be done
        // the new licence is taken back out, so a half-done rotation never
        // leaves a centre with two codes and one of them opening nothing.
        const moved = await syncPost('/v1/rotate', {
          centre,
          newCentre: id,
          oldCode: row.code || '',
          newCode: code,
        });
        if (!moved.ok) {
          await env.DB.prepare('DELETE FROM licences WHERE centre = ?').bind(id).run().catch(() => null);
          await env.DB.prepare('DELETE FROM centre_info WHERE centre = ?').bind(id).run().catch(() => null);
          await env.DB.prepare('DELETE FROM devices WHERE centre = ?').bind(id).run().catch(() => null);
          const why = (moved.data && moved.data.error) || 'sync did not accept the new code';
          return json({ error: 'sync_rotate_failed', detail: why }, 502);
        }
        await env.DB.prepare('UPDATE licences SET state = ?, retired_at = ?, replaced_by = ?, updated_at = ? WHERE centre = ?')
          .bind('retired', now, id, now, centre).run();
        // The link between a licence and the centre's data follows the code:
        // the sync worker now answers for the new code and keeps the data under
        // the identity it already had, so the new row takes the old link over.
        const oldSync = String(row.sync_id || '');
        if (oldSync) {
          await env.DB.prepare('UPDATE licences SET sync_id = ? WHERE centre = ?').bind(oldSync, id).run().catch(() => null);
          await env.DB.prepare("UPDATE licences SET sync_id = '' WHERE centre = ?").bind(centre).run().catch(() => null);
        }
        const until = new Date(Date.now() + ROTATE_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();
        await logAction(env, centre, 'code rotated', row.code || '', `${code} → ${id.slice(0, 10)}… · records kept, key re-sealed`);
        return json({ centre: id, code, oldCentre: centre, oldUntil: until });
      }

      // Gone for good: the licence, its phones, its name and logo, its money
      // records. The log keeps one line saying it happened.
      if (path === '/v1/admin/delete' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        if (String((b && b.confirm) || '') !== 'DELETE') return json({ error: 'confirmation required' }, 400);
        const row = await env.DB.prepare('SELECT name, code, plan, paid_until FROM licences WHERE centre = ?').bind(centre).first();
        if (!row) return json({ error: 'no licence for this centre' }, 404);
        // The phone keeps asking after the row is gone. The tombstone is the
        // answer it gets, so a deleted centre stops taking bookings on every
        // phone that holds it.
        const syncRow = await env.DB.prepare('SELECT sync_id FROM licences WHERE centre = ?').bind(centre).first().catch(() => null);
        await env.DB.prepare(
          `INSERT INTO deleted_centres (centre, name, code, deleted_at, sync_id) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(centre) DO UPDATE SET name = excluded.name, code = excluded.code, deleted_at = excluded.deleted_at, sync_id = excluded.sync_id`,
        )
          .bind(centre, row.name || '', row.code || '', new Date().toISOString(), (syncRow && syncRow.sync_id) || '')
          .run()
          .catch(() => null);
        await env.DB.prepare('DELETE FROM licences WHERE centre = ?').bind(centre).run();
        await env.DB.prepare('DELETE FROM devices WHERE centre = ?').bind(centre).run();
        await env.DB.prepare('DELETE FROM centre_info WHERE centre = ?').bind(centre).run();
        await logAction(env, centre, 'centre deleted', `${row.name || ''} ${row.plan || ''} ${row.paid_until || ''}`.trim(), `${row.name || 'سنتر'} · بواسطة صاحب التطبيق من اللوحة`);
        return json({ deleted: true, centre });
      }

      if (path === '/v1/admin/payment' && req.method === 'POST') {
        const b = await readJson(req);
        const centre = String((b && b.centre) || '').toLowerCase();
        if (!isCentreId(centre)) return json({ error: 'bad centre id' }, 400);
        const amount = Math.round(Number(b && b.amount) * 100) / 100;
        if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return json({ error: 'amount must be a positive number' }, 400);
        const paidAt = isDate(b && b.paidAt) ? b.paidAt : new Date().toISOString().slice(0, 10);
        const note = String((b && b.note) || '').slice(0, 120);
        const exists = await env.DB.prepare('SELECT centre FROM licences WHERE centre = ?').bind(centre).first();
        if (!exists) return json({ error: 'no licence for this centre' }, 404);
        await env.DB.prepare('INSERT INTO payments (centre, amount, paid_at, note, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(centre, amount, paidAt, note, new Date().toISOString()).run();
        await logAction(env, centre, 'payment', '', `${amount} · ${paidAt}`);
        return json({ ok: true, centre, amount, paidAt, note });
      }

      // Every payment, and the month each one falls in, so «الشهر ده» is a sum
      // he can read rather than something he adds up himself.
      if (path === '/v1/admin/payments' && req.method === 'GET') {
        const centre = String(url.searchParams.get('centre') || '').toLowerCase();
        const rows = centre
          ? (await env.DB.prepare('SELECT id, centre, amount, paid_at, note FROM payments WHERE centre = ? ORDER BY paid_at DESC, id DESC').bind(centre).all()).results
          : (await env.DB.prepare('SELECT id, centre, amount, paid_at, note FROM payments ORDER BY paid_at DESC, id DESC LIMIT 500').all()).results;
        const months = {};
        for (const r of rows || []) {
          const m = String(r.paid_at || '').slice(0, 7);
          if (!m) continue;
          months[m] = Math.round(((months[m] || 0) + Number(r.amount || 0)) * 100) / 100;
        }
        return json({
          count: (rows || []).length,
          payments: rows || [],
          months: Object.keys(months).sort().reverse().map((m) => ({ month: m, total: months[m] })),
        });
      }

      // Everything the page knows, as a file he can keep: one row per centre.
      if (path === '/v1/admin/export' && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT centre, plan, started_at, paid_until, state, note, device_cap, code, name, retired_at, replaced_by FROM licences ORDER BY updated_at DESC').all();
        const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const lines = [['الاسم', 'الكود', 'centre id', 'الخطة', 'بدأ', 'مدفوع لحد', 'الحالة', 'الحد', 'الأجهزة', 'التليفون', 'الموقع', 'ملاحظة', 'نسخة التطبيق'].map(cell).join(',')];
        for (const r of results || []) {
          const info = await env.DB.prepare('SELECT name, phone, app_ver, site FROM centre_info WHERE centre = ?').bind(r.centre).first();
          lines.push([
            (info && info.name) || r.name || '',
            r.code || '',
            r.centre,
            r.plan || '',
            r.started_at || '',
            r.paid_until || '',
            r.state || '',
            String(r.device_cap || ''),
            String(await countDevices(env, r.centre)),
            (info && info.phone) || '',
            (info && info.site) || '',
            r.note || '',
            (info && info.app_ver) || '',
          ].map(cell).join(','));
        }
        return new Response('\ufeff' + lines.join('\r\n'), {
          status: 200,
          headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="octode-centres.csv"', 'cache-control': 'no-store' },
        });
      }

      // The owner's own way back in. A code he makes here, writes down, and
      // keeps away from the phone: it opens the panel on any device without the
      // long key and without anyone else's help. Only its hash is stored.
      if (path === '/v1/admin/recovery' && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT made_at FROM admin_recovery WHERE id = 1').first();
        return json({ set: !!(row && row.made_at), madeAt: (row && row.made_at) || '' });
      }
      if (path === '/v1/admin/recovery' && req.method === 'POST') {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        let raw = '';
        for (const b of bytes) raw += alphabet[b % alphabet.length];
        const code = 'OCT-' + raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12) + '-' + raw.slice(12, 16);
        await env.DB.prepare(
          'INSERT INTO admin_recovery (id, hash, made_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET hash = excluded.hash, made_at = excluded.made_at',
        )
          .bind(await sha256Hex(code), new Date().toISOString())
          .run();
        await logAction(env, '', 'recovery code made', '', '');
        return json({ ok: true, code });
      }

      if (path === '/v1/admin/activity' && req.method === 'GET') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
        const { results } = await env.DB.prepare('SELECT at, centre, action, before, after FROM activity ORDER BY id DESC LIMIT ?').bind(limit).all();
        return json({ count: (results || []).length, activity: results || [] });
      }

      return json({ error: 'not found' }, 404);
    }

    return json({ error: 'not found' }, 404);
  },
};

