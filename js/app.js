// DiveDesk — the dive centre booking app: state, routing and screens.
//
// The engine is unchanged: passport MRZ reading (mrz.js), encrypted storage
// (db.js), sync (sync.js) and the printable documents (print.js). This file is
// the interface: the dark navy skin, three roles, and the screens each reaches.
//
// Roles:
//   seller     — name + PIN. Scans passports, makes tickets, sees only his own.
//   assistant  — name + PIN. Boat list and reservation sheet for any date,
//                read-only, no ticket editing, no per-seller figures.
//   manager    — sees every seller's sales, prints them, manages staff.

import { openDb, meta, store, local, setWriteGuard, replaceAll, setCentreKey, randomB64, keyToCode, displayCode, codeToKey, newPinRecord, verifyPin, deriveAccountKey, requestPersistent, storageEstimate, nextSeq, pinVerifier, snapshotRecords, clearRecords, putRecords, centreArchive, forgetDeletedMany } from './db.js';
import { syncNow, syncNowFresh, reuploadEverything, setSyncUrl, startAutoSync, setSession, pushAccount, pushAllAccounts, fetchAccounts, verifierFor, pinCheck, reserveSerials, mailGuest, publishGuestTicket, serverDeletedIds, fetchRatings, getSession } from './sync.js';
import { BUILD } from './version.js';
import { LICENCE_BUILD } from './licence.js';
// The build this file is. js/version.js is fetched fresh on every reload while
// this script can still come out of the old cache, so a page could print the
// new number and run the previous build's code. The stamp travels inside the
// script, and boot() compares the two before it draws a single screen.
export const APP_BUILD = 'divebook-v683';

// Which build this page is actually running. The settings screen prints it, and
// so does the console: a person who calls about something they saw needs an
// answer that comes from the code in front of them, not from the server.
if (typeof window !== 'undefined') window.__build = BUILD;
import { MrzScanner, interpret, interpretLoose, verifyRaw, checkField } from './mrz.js';
import { $, $$, esc, on, money, todayISO, fmtDate, fmtDateEn, fmtTime, timeText, monthLabel, thisMonth, toast, sheet, busy, sum, roomCount, uid, icon, padSerial, formatSerial, readNumber } from './ui.js';
import { licenceState, refreshLicence, licenceTick, licenceBanner, licenceReadonly, reportCentreInfo, inviteInfo, claimInvite, licenceRow, centreHash, ownerContactNow, sendCentreMessage } from './licence.js';
import { welcomeParts, welcomeMessage, whatsappMessage } from './welcome.js';
import { EXPIRY_GRACE_DAYS } from './licence-core.js';
import { MONEY_RULES } from './rules.js';
import { DEFAULT_SYNC_URL } from './config.js';
import { iso3 } from './iso.js';
import { COUNTRIES, countryLabel } from './countries.js';
import {
  printSalesReport,
  printTextPage,
  printDailyBoatSheet,
  printBoatList,
  printBoatLists,
  printDiveList,
  printDiveTicket,
  printBlankPaper,
  printDayClose,
  printMorningPack,
  printCdwsNotice,
  tripIsSnorkel,
  printTicketPlaceholder,
  printHandoverSlip,
  printHandoverSlips,
  clearPrintArea,
  shareTicket,
  ticketFile,
  saveTicketFile,
  ticketCanvas,
  isMinor,
  paperDay,
  formNo,
  barcodeSvg,
} from './print.js';
import { qrSvg, ticketPayload, QR_LINKS, newQrToken, ticketLink } from './qr.js';
import { MAKADI_HOTELS, registerHotels, hotelPair } from './seed-hotels.js';
import { BOATS, boatPair, boatEn, registerBoats } from './seed-boats.js';
import { buildXlsx } from './xlsx.js';
import { setLang, getLang, applyLang, applyEnglish, watchLang, t } from './lang.js';

// The app's own name. It is the maker's name on the screens — never on a
// paper, where the centre's own name is the only name that belongs.
const PRODUCT = 'Octode';

const state = {
  accounts: [],
  lists: [],
  account: null,
  bookings: [],
  schedule: [],
  logs: [],
  schedulePick: null,
  captures: [],
  centre: { name: '', phone: '' },
  scan: null,
  draft: null,
  attachTo: null,
  syncStatus: '',
  listPrefilter: null,
  // The paper the person has open on أوراق السنتر. The screen is redrawn when a
  // sync lands or data refreshes, and the open card used to shut itself under
  // his hand; the open paper is screen state, so the redraw puts it back.
  openPaper: '',
  // Set the moment somebody types into a form on the current screen. A sync
  // that lands while he is typing must not redraw the screen under him.
  formTouched: false,
};

// The centre's own name, kept in plain text on this phone so the first paint of
// a cold start has it. The record itself is encrypted and cannot be read until
// the key is derived, which is a second or two of the header reading «اسم
// السنتر» on a phone that has a name. The name is not a secret; the records are.
try {
  const cachedName = localStorage.getItem('centreName');
  if (cachedName) state.centre = { ...state.centre, name: cachedName };
} catch (e) {
  /* no storage: the header waits for the record, as before */
}
function rememberCentreName(name) {
  try {
    if (name) localStorage.setItem('centreName', String(name));
    else localStorage.removeItem('centreName');
  } catch (e) {}
}

// A phone number that a guest can actually ring. It prints on every ticket and
// every sheet, so a plausible-looking but impossible number is worse than an
// empty field: the guest copies it and the centre never hears from him. The
// rule is the one a person can see: digits with an optional + in front, and
// between seven and fifteen of them.
function phoneLooksReal(raw) {
  const v = String(raw || '').trim();
  if (!v) return false;
  if (!/^\+?[\d\s()\-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  if (/^(\d)\1+$/.test(digits)) return false; // 0000000, 1111111
  return true;
}
const PHONE_HELP = 'رقم التليفون شكله مش صح — اكتبه بالأرقام زي +20 100 123 4567 (من ٧ لـ ١٥ رقم)';

const scanner = new MrzScanner({ base: './' });

// The QR reader is 257 KB of script that only the gangway scan needs. It used
// to load with the page, on every phone, before the sign-in screen; it is
// fetched now at the moment the camera opens.
let qrReader = null;
function ensureQrReader() {
  if (window.jsQR) return Promise.resolve();
  if (!qrReader)
    qrReader = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/jsqr.js';
      s.onload = () => resolve();
      s.onerror = () => {
        qrReader = null;
        reject(new Error('QR reader failed to load'));
      };
      document.head.appendChild(s);
    });
  return qrReader;
}

const isManager = () => !!state.account && state.account.role === 'manager';
const isAssistant = () => !!state.account && state.account.role === 'assistant';
const isSeller = () => !!state.account && state.account.role === 'seller';
// The fourth role. The accountant closes the day and the accounts and prints the
// money papers; he books nothing, edits no price and cancels nothing. He is a
// real account like a seller or the assistant: a number and a PIN, added and
// stopped by the manager.
const isAccountant = () => !!state.account && state.account.role === 'accountant';
// Who cash can be handed to: the accountants and the manager. The list is read
// from the live accounts, so a stopped accountant drops off it by himself.
// Cash is received by the accountant and nobody else. The manager reads every
// figure in the reports and the close, but he does not take the money from the
// seller's hand: his own words are «المحاسب هوا اللي بيستلم الفلوس، المدير مش
// بيستلم فلوس».
const isReceiver = (a) => !!a && a.active !== false && a.role === 'accountant';
const receiverList = () => (state.accounts || []).filter(isReceiver);
// The manager writes tickets from the desk as well — not always, but often
// enough that sending him home from «مسح باسبور» was a hole he would find on his
// first walk-in. He keeps every manager power and gains the seller's flow; his
// tickets carry his own name and land in the reports and the close like anyone's.
// Who stands at the desk and writes a ticket. The difference between roles is
// money visibility and account management, never the ability to serve a guest:
// the assistant manager takes bookings and payments, and the seller prints and
// checks a guest in.
const canSell = () => isSeller() || isManager() || isAssistant();
const canEdit = (b) => !!b && (isSeller() || isAssistant()) && b.sellerId === state.account.id;
// Two words for a screen that has no entry in the language table: the front
// door and the recovery sheet talk before anything else is loaded.
const t2 = (ar, en) => (getLang() === 'en' ? en : ar);
// The assistant manager reads money: his seat covers the manager's day off, and a
// screen that hides the figures from him made him the weakest seat in the app.
const showMoney = () => true;
const currency = () => state.centre.currency || 'EUR';
const visibleBookings = () =>
  isSeller() ? state.bookings.filter((b) => b.sellerId === state.account.id) : state.bookings;
// A stored instant is read in the phone's own day. `new Date().toISOString()
// .slice(0, 10)` is the UTC day, and in Cairo that is the day before until 2am:
// a ticket written at half past midnight landed on yesterday's list and out of
// today's takings. A plain 'YYYY-MM-DD' (a trip date) is already a local day and
// is returned untouched.
function dayOf(v) {
  const s = String(v == null ? '' : v);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const roleLabel = (r) => t(r === 'manager' ? 'مدير' : r === 'assistant' ? 'مساعد المدير' : r === 'accountant' ? 'محاسب' : 'بائع');
// How the money was taken, as a code on the record and a word on the screen and
// the paper. The day close prints it against every ticket.
const PAY_METHODS = [['cash', 'كاش'], ['transfer', 'تحويل'], ['card', 'فيزا']];
const payMethodLabel = (v) => (PAY_METHODS.find(([k]) => k === v) || [])[1] || '';
const staffLabel = (r) => t(r === 'assistant' ? 'مساعد المدير' : r === 'accountant' ? 'محاسب' : 'بائع');

// Every passport ticket saved before the leader test was fixed carries its
// holder a second time in its own guest list. This takes that row off once, on
// the phone that has it, and the fix travels to the other phones with the next
// sync. It only ever removes a row whose name AND passport number are the
// booking's own, which is the same person.
async function migrateGuestLeader() {
  const all = await store.list('booking');
  const key = (x) => `${String(x.firstName || '').trim()} ${String(x.lastName || '').trim()}`.toLowerCase().replace(/\s+/g, ' ');
  const pp = (x) => String(x || '').trim().toUpperCase();
  let fixed = 0;
  for (const b of all) {
    const gs = Array.isArray(b.guests) ? b.guests : [];
    const head = gs[0];
    if (!head) continue;
    if (key(head) !== key(b)) continue;
    if (!pp(head.passportNumber) || pp(head.passportNumber) !== pp(b.passportNumber)) continue;
    await patchBk(b.id, { guests: gs.slice(1), pax: Math.max(1, gs.length) });
    fixed++;
  }
  return fixed;
}

async function reload() {
  if (!reload.toppedUp) {
    reload.toppedUp = true;
    await migrateGuestLeader().catch(() => 0);
    await migrateLists().catch(() => 0);
    await migrateCurrency().catch(() => 0);
    await migrateManagerPhone().catch(() => 0);
    await migrateNames().catch(() => 0);
    await migrateDropBoatMaster().catch(() => 0);
    await migrateDemoCleanup().catch(() => 0);
  }
  const centreRec = await store.get('centre').catch(() => null);
  if (centreRec) state.centre = { ...state.centre, ...centreRec };
  if (state.centre && state.centre.name) rememberCentreName(state.centre.name);
  if (!centreRec || !String(state.centre.name || '').trim()) {
    // A phone that has just switched centre holds the name from the code it
    // typed before the other centre's record has ever reached it. Without this
    // the header read «اسم السنتر» on a phone that knew exactly which centre
    // it was on.
    const remembered = await meta.get('centreName').catch(() => null);
    if (remembered && !String((centreRec && centreRec.name) || '').trim()) {
      state.centre = { ...state.centre, name: remembered };
    }
  }
  // Whether the app's own sending address is cleared with the mail service: a
  // fact about the app, kept on the device so the ticket can say it up front.
  // An old failure is not a verdict. The flag used to survive on the phone and
  // keep the ticket screen saying email was off, long after the account was
  // fixed; it is cleared on every start now, and a failure in this session
  // shows as a retry line, not as a closed door.
  state.mailBroken = null;
  meta.set('mailBroken', null).catch(() => null);
  // The centre's own name reaches the phone's home screen here as well as at
  // boot: on a phone that joined by code the name arrives with the sync, not
  // with the first paint.
  applyAppName().catch(() => {});
  // The licence is re-read here as well as at boot: a phone that signed in
  // after the boot check kept the answer it had before it knew which centre it
  // belonged to, and the strip on the home screen was drawn from that stale
  // answer. The read is local (no network), so it costs nothing.
  try {
    state.licence = await licenceState();
  } catch (e) {}
  state.accounts = (await store.list('account')).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  state.bookings = (await store.list('booking')).sort((a, b) => (a.tripDate < b.tripDate ? 1 : -1));
  // Past the grace, the manager's screens stop receiving until the subscription
  // is paid again — his rule, in his numbers. The seller's phone keeps recording
  // and keeps syncing, so nothing is lost: on renewal every one of these rows
  // appears here again, and the seller never saw a difference.
  try {
    const lic = state.licence || (await licenceState());
    if (isManager() && lic && lic.mode === 'held') {
      const paid = Date.parse(String(lic.paidUntil || ''));
      if (Number.isFinite(paid)) {
        const blindFrom = paid + EXPIRY_GRACE_DAYS * 24 * 60 * 60 * 1000;
        state.bookings = state.bookings.filter((b) => {
          const at = Date.parse(String(b.createdAt || b.at || b.tripDate || ''));
          return !Number.isFinite(at) || at <= blindFrom;
        });
      }
    }
  } catch (e) {}
  state.captures = (await store.list('capture')).sort((a, b) => (a.at < b.at ? 1 : -1));
  notifSeen = await (async () => {
    const saved = await meta.get(notifSeenKey()).catch(() => null);
    // A phone that has never held this list is not holding unread news: every
    // ticket it ever wrote would arrive as a badge on the first open. The clock
    // starts when the list is first installed on this account, so the badge
    // counts what happened after that and nothing older.
    if (saved == null) {
      const now = Date.now();
      await meta.set(notifSeenKey(), now).catch(() => {});
      return now;
    }
    return Number(saved) || 0;
  })();
  state.lists = await store.list('list');
  state.schedule = (await store.list('schedule')).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  // Newest first: the log is read from the top.
  state.logs = (await store.list('log')).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  // Every collection is its own record, and what a ticket has paid is the sum
  // of them on top of what was taken when it was written. Two phones can each
  // write a collection while offline: both rows survive the sync, so neither
  // payment can overwrite the other the way an absolute total would. The sum is
  // folded into amountPaid here, in memory only, so every screen that already
  // reads amountPaid keeps reading the truth. Nothing writes this folded value
  // back: the stored amountPaid stays what was taken at the desk.
  state.payments = await store.list('payment').catch(() => []);
  // The days that were closed, for the history screen and for the warning when
  // the same seller closes the same day twice.
  state.daycloses = await store.list('dayclose').catch(() => []);
  // Handover requests: the seller says he is handing money over, and the money
  // is not counted as handed until the accountant (or the manager) confirms it
  // from his own account. Until then the line is pending, and nothing is closed.
  state.handovers = await store.list('handover').catch(() => []);
  // What a ticket has paid is the sum of its own payment rows, full stop. The
  // stored amountPaid is not a second source of truth: the ticket screen shows
  // the folded figure, and saving that screen used to write the folded figure
  // back into the record, so one €10 collection read as €20 on the next load
  // while the ledger — which is rows — stayed right. Deriving it here means the
  // two can never disagree again, and a ticket already inflated heals itself
  // the first time it is read.
  const rowsBy = new Map();
  for (const pay of state.payments) {
    if (!pay || !pay.bookingId) continue;
    const list = rowsBy.get(pay.bookingId);
    if (list) list.push(pay);
    else rowsBy.set(pay.bookingId, [pay]);
  }
  const repairs = [];
  for (const b of state.bookings) {
    const list = rowsBy.get(b.id) || [];
    // A ticket with no rows at all keeps what it was written with, and gets the
    // desk row it should have had: tickets from before rows were written for the
    // desk's money have nothing else, and without a row that money disappears
    // from the ledger the moment a collection lands.
    if (!list.length) {
      if (Number(b.amountPaid || 0) > 0) {
        repairs.push({ id: b.id, deskRow: Math.round(Number(b.amountPaid) * 100) / 100, serial: b.serial || '', currency: b.currency || currency(), at: String(b.createdAt || new Date().toISOString()), method: b.payMethod || 'cash' });
      }
      continue;
    }
    // The desk's money is the row written when the ticket was made. A desk row
    // written after the first collection is that collection counted again — the
    // old build wrote one every time a ticket was saved a second time — so it is
    // not money.
    const at = (x) => Date.parse(String(x.at || '')) || 0;
    const firstCollection = list
      .filter((x) => !x.desk)
      .map((x) => Date.parse(String(x.at || '')) || Infinity)
      .sort((x, y) => x - y)[0];
    // One desk row is the money taken when the ticket was written. A desk row
    // written after the first collection is that collection counted again by a
    // ticket saved a second time, and a second desk row is the same money again:
    // only the earliest one, before any collection, is money.
    const deskRows = list.filter((x) => x.desk && (firstCollection == null || at(x) <= firstCollection)).sort((x, y) => at(x) - at(y));
    let sum = deskRows.length ? Number(deskRows[0].amount || 0) : 0;
    for (const x of list) if (!x.desk) sum += Number(x.amount || 0);
    let derived = Math.round(sum * 100) / 100;
    // A ticket with collections but no desk row is one of two things, and the
    // difference is money:
    //  - written by a build that saved the ticket without writing the desk row,
    //    so the stored figure is the money taken at the desk and belongs on top
    //    of the collections;
    //  - or saved again after a collection, which wrote the folded total into the
    //    record — the record was then written after the money, and its figure is
    //    the collections counted twice, not money.
    // The record's own write time tells them apart, and a desk row is written
    // for the first case so the ledger carries that money from now on.
    if (!deskRows.length && Number(b.amountPaid || 0) > 0) {
      const firstColAt = firstCollection == null ? Infinity : firstCollection;
      const recordAt = Date.parse(String(b.updatedAt || b.createdAt || '')) || 0;
      if (recordAt <= firstColAt) {
        derived = Math.round((derived + Number(b.amountPaid || 0)) * 100) / 100;
        repairs.push({ id: b.id, deskRow: Math.round(Number(b.amountPaid) * 100) / 100, serial: b.serial || '', currency: b.currency || currency(), at: String(b.createdAt || new Date().toISOString()), method: b.payMethod || 'cash' });
      }
    }
    if (Math.abs(Number(b.amountPaid || 0) - derived) > 0.004) {
      b.amountPaid = derived;
      repairs.push({ id: b.id, amountPaid: derived });
    }
  }
  // The repair is silent and goes up with the next sync: it corrects the same
  // number the ticket already claims, so it is not a change to announce on the
  // ticket's history.
  if (repairs.length) {
    (async () => {
      for (const r of repairs) {
        try {
          if (r.deskRow) {
            await store.put('payment', {
              id: 'desk-' + r.id,
              bookingId: r.id,
              serial: r.serial,
              amount: r.deskRow,
              currency: r.currency,
              at: r.at,
              day: dayOf(r.at),
              method: r.method,
              desk: true,
            });
          } else {
            await store.patch('booking', r.id, { amountPaid: r.amountPaid });
          }
        } catch (e) {
          /* the next load tries again */
        }
      }
    })();
  }
  registerBoats(state.lists.filter((l) => l.type === 'boat'));
  registerHotels(state.lists.filter((l) => l.type === 'hotel'));

  // The state on the phone has just been read again, so whatever screen is open
  // is drawing figures from before that read. Repainting here is what makes the
  // hand-over tile, the collected line and the refund line live on the home
  // screen instead of waiting for a full reload.
  if (!reload.booting) {
    try {
      repaintNow();
    } catch (e) {}
  }
}

// One order for money everywhere: EUR first, then USD, then the rest. Two
// screens that list the same two currencies in different orders read like two
// different numbers.
const CUR_ORDER = ['EUR', 'USD', 'EGP', 'GBP'];
const curRank = (cur) => {
  const i = CUR_ORDER.indexOf(String(cur || '').toUpperCase());
  return i < 0 ? CUR_ORDER.length : i;
};
const byCur = (a, b) => curRank(a.cur) - curRank(b.cur) || String(a.cur).localeCompare(String(b.cur));
// Money never adds two currencies together: totals come back per currency.
function totalsByCurrency(list, field = 'amountPaid') {
  const map = new Map();
  for (const r of list) {
    // A cancelled booking keeps its row for the record but its money is gone.
    if (r.cancelled) continue;
    const cur = r.currency || currency();
    const row = map.get(cur) || { total: 0, count: 0 };
    row.total += Number(r[field] || 0);
    row.count += 1;
    map.set(cur, row);
  }
  // One order everywhere: a currency sits in the same place in every row and on
  // every card, so the eye can compare two rows without hunting for the symbol.
  return [...map.entries()].map(([cur, v]) => ({ cur, total: v.total, count: v.count })).sort(byCur);
}

// Exchange rates belong to the centre and are written against the euro: 1 EUR
// = N of that currency. A currency with no rate is never guessed at — it is
// left out of the euro total and named on its own line, so a total can never
// quietly pretend to be something it is not.

function rateSet() {
  return state.rates || state.centre.rates || {};
}

function rateOf(cur) {
  if (cur === 'EUR') return 1;
  const r = Number(rateSet()[cur] || 0);
  return r > 0 ? r : 0;
}

// Euro-based rates from a free keyless source, fetched once a day and kept. A
// failed fetch keeps the last good set; with nothing at all, a currency is left
// out of the euro total rather than guessed at.
async function ensureRates() {
  let cache = null;
  try {
    cache = JSON.parse(localStorage.getItem('ratesCache') || 'null');
  } catch (e) {
    cache = null;
  }
  if (cache && cache.EGP && Date.now() - Number(cache.at || 0) < 24 * 60 * 60 * 1000) {
    state.rates = cache;
    return cache;
  }
  try {
    const r = await fetch('https://open.er-api.com/v6/latest/EUR');
    const j = await r.json();
    const egp = Number(j && j.rates && j.rates.EGP);
    const usd = Number(j && j.rates && j.rates.USD);
    if (!egp || !usd) throw new Error('no rates');
    const fresh = { EGP: egp, USD: usd, at: Date.now() };
    localStorage.setItem('ratesCache', JSON.stringify(fresh));
    state.rates = fresh;
    return fresh;
  } catch (e) {
    state.rates = cache || state.centre.rates || null;
    return state.rates;
  }
}

function eurTotal(list, field = 'amountPaid') {
  const per = totalsByCurrency(list, field);
  let eur = 0;
  const missing = [];
  for (const p of per) {
    const r = rateOf(p.cur);
    if (!r) missing.push(p);
    else eur += p.total / r;
  }
  return { eur: Math.round(eur * 100) / 100, per, missing };
}

// "12 حجز، € 980 · 4 حجوزات، ج.م 41,000" — the same bookings, each currency
// counted in its own money, never added together.
function perCurrencyLine(per) {
  return per
    .map((p) => `${countPhrase(p.count, 'booking')}${listSep()}${money(p.total, p.cur)}`)
    .join(' · ');
}

function eurBlock(rows, field = 'amountPaid') {
  const tot = eurTotal(rows, field);
  // Nothing to convert: every booking is already in euro, so a euro total would
  // print the same number the currency card beside it already shows. The block
  // is the *converted* total, and it only earns its place when something was
  // converted. This is why the manager's panel showed one number twice.
  if (tot.per.every((p) => p.cur === 'EUR')) return '';
  const missing = tot.missing.length
    ? `<div class="hint missing-rate">مش محسوب في اليورو: ${tot.missing
        .map((p) => `${money(p.total, p.cur)} (${countPhrase(p.count, 'booking')}) — مفيش سعر تحويل`)
        .join(' · ')}</div>`
    : '';
  const rs = rateSet();
  const when = rs && rs.at ? fmtDate(dayOf(Number(rs.at))) : '';
  // With no rate for any of it there is no euro figure to print: a € 0 card
  // would say the takings were nothing. The line below says what is missing.
  const card =
    tot.missing.length === tot.per.length
      ? ''
      : `<div class="stat-grid">
      <div class="stat rev"><b>${esc(money(tot.eur, 'EUR'))}</b><span>الإجمالي باليورو (محوّل)</span></div>
    </div>`;
  return `${card}
    <div class="hint" id="eur-breakdown">${esc(perCurrencyLine(tot.per) || 'مفيش حجوزات')}</div>
    ${when && card ? `<div class="hint" id="rate-date">${esc(t('سعر التحويل بتاريخ'))} ${esc(when)}</div>` : ''}${missing}`;
}

function moneyTotals(list, field = 'amountPaid') {
  const t = totalsByCurrency(list, field);
  if (!t.length) return money(0, currency());
  return t.map((x) => money(x.total, x.cur)).join(' · ');
}

// Money in a table cell: one currency per line, so three currencies never read
// as one long number and no separator is left stranded at the start of a line.
// The cell is as wide as its widest line (CSS) instead of wrapping a figure.
// The figures inside a revenue card: one span per currency, never added
// together and never converted.
// What came in for these tickets, cancelled ones included. A ticket that was
// refunded still brought its money to the desk first, and one cancelled with the
// money kept left it there — subtracting a refund from a total that never
// included it is how the drawer and the paper came apart by the refund amount.
function cashIn(list, field = 'amountPaid') {
  const map = new Map();
  for (const r of list) {
    const cur = r.currency || currency();
    const row = map.get(cur) || { cur, total: 0, count: 0 };
    row.total = Math.round((row.total + grossPaid(r, field)) * 100) / 100;
    row.count += 1;
    map.set(cur, row);
  }
  return [...map.values()].sort(byCur);
}

// What this ticket actually brought in before anything went back. A refund is
// folded into amountPaid as a negative payment at load, so a refunded ticket
// reads 0 there — the money that came in is that plus the refund itself.
function grossPaid(r, field = 'amountPaid') {
  const base = Number(r[field] || 0);
  if (field !== 'amountPaid') return base;
  const c = r.cancelled;
  if (c && c.money === 'refunded') return base + Number(c.moneyAmount || 0);
  return base;
}

function revFigsOf(totals) {
  const rows = totals.length ? totals : [{ cur: currency(), total: 0 }];
  return rows.map((r) => `<span class="rev-fig">${esc(money(r.total, r.cur))}</span>`).join('');
}

function revFigs(list, field = 'amountPaid') {
  const rows = totalsByCurrency(list, field);
  return (rows.length ? rows : [{ cur: currency(), total: 0 }])
    .map((r) => `<span class="rev-fig">${esc(money(r.total, r.cur))}</span>`)
    .join('');
}

function moneyCell(list, field = 'amountPaid') {
  const t = totalsByCurrency(list, field);
  const lines = t.length ? t : [{ cur: currency(), total: 0 }];
  return lines.map((x) => `<span class="money-line">${esc(money(x.total, x.cur))}</span>`).join('');
}

// --- trip setup: the header data the paper forms need ------------------

const tripSetupId = (date, boatName, tripName) => `trip:${date}:${boatName}:${tripName}`;

// --- the schedule -----------------------------------------------------------
// One entry is a boat out on a trip on a day. The seller opens the boat list,
// picks the day and sees what is going out; a private entry takes the whole
// boat, so it is only allowed when that boat has nobody else that day.
const scheduleId = (date, boatName, tripName, time) => `schedule:${date}:${boatName}:${tripName}:${time || ''}`;

const scheduleOn = (date) => (state.schedule || []).filter((s) => s.date === date);

// Anyone booked on that boat that day, not counting one booking.
const boatBookingsOn = (date, boatName, exceptId = null) =>
  state.bookings.filter((b) => b.tripDate === date && b.boatName === boatName && b.id !== exceptId);

function scheduleConflict({ date, boatName, tripName, time, isPrivate }, exceptId = null) {
  const sameBoat = scheduleOn(date).filter((s) => s.boatName === boatName && s.id !== exceptId);
  const clash = sameBoat.find((s) => (s.time || '') === (time || ''));
  if (clash) return 'نفس المركب عنده رحلة تانية في نفس الوقت — غيّر الوقت أو المركب.';
  if (isPrivate && sameBoat.length) return 'مفيش برايفت على المركب ده — عليه رحلة تانية في نفس اليوم، والبرايفت بياخد المركب كله لوحده.';
  const booked = boatBookingsOn(date, boatName);
  if (isPrivate && booked.length) return `المركب عليه ${booked.length} حجز في اليوم ده — البرايفت مش ممكن غير على مركب فاضي.`;
  return '';
}

async function tripSetupFor(date, boatName, tripName) {
  if (!date || !boatName || !tripName) return {};
  try {
    return (await store.get(tripSetupId(date, boatName, tripName))) || {};
  } catch (e) {
    return {};
  }
}

// The sites a trip carries by default: the manager types up to three when he
// adds the trip, and they show on the Lists row. The day's sheet starts from
// them so the assistant does not retype the same two names every morning; what
// he types for the day is what prints, and the trip itself is never changed.
function defaultSitesOf(tripName) {
  const t = (state.lists || []).find(
    (l) => l && l.type === 'trip' && String(l.name || '') === String(tripName || ''),
  );
  const arr = (t && Array.isArray(t.sites) ? t.sites : []).map((x) => String(x || '').trim());
  return [arr[0] || '', arr[1] || '', arr[2] || ''];
}
const siteOr = (typed, fallback) => String(typed == null ? '' : typed).trim() || String(fallback || '');

async function saveTripSetup(date, boatName, tripName, data) {
  const id = tripSetupId(date, boatName, tripName);
  // The reservation sheet no longer types a trip price. This is a whole-record
  // write, so a price already stored on the setup is carried forward instead of
  // being wiped by the field that went away.
  const prev = await store.get(id).catch(() => null);
  const keep = prev && prev.price != null ? { price: prev.price } : {};
  await store.put(
    'trip',
    { ...data, ...keep, date, boatName, tripName, updatedAt: new Date().toISOString() },
    id,
  );
  syncNow();
}

// --- manager-managed lists: hotels, boats, trips -----------------------
// A seller picks from these; only the manager adds to them. Deactivating an
// item hides it from the pickers and never touches the tickets that use it.

// A new centre starts with these two trips so the first booking is possible.
const EXAMPLE_TRIPS = [
  { name: 'Giftun - 1 Dive', sites: ['Orange Bay', 'Giftun', ''] },
  { name: 'Orange Bay - Snorkel', sites: ['Orange Bay', '', ''] },
  { name: 'Private', sites: ['', '', ''] },
  { name: 'Glass Boat', sites: ['', '', ''] },
  { name: 'Orange Bay', sites: ['Orange Bay', '', ''] },
  { name: 'Speed Boat', sites: ['', '', ''] },
];

// The centre he already has carries the Arabic names. This is the one-time
// rename, keyed on an exact match of the name as it stands: a boat or a trip he
// typed himself matches nothing here and is left exactly as it is.
const NAME_EN = {
  boat: {
    'بلاك اي': 'Black Eye',
    'بلو دايموند': 'Blue Diamond',
    'مستر او': 'Mr. O',
    'مكادي اكسبلور': 'Makadi Explorer',
  },
  trip: {
    'Giftun - غوص ١ غطسة': 'Giftun - 1 Dive',
    'Orange Bay - سنوركل': 'Orange Bay - Snorkel',
    'أورنج باي / Orange Bay': 'Orange Bay',
    'برايفت / Private': 'Private',
    'جلاس بوت / Glass Boat': 'Glass Boat',
    'سبيد بوت / Speed Boat': 'Speed Boat',
  },
};

// The captain's name is no longer part of a trip. It is taken off the setups
// already stored as well, so nothing anywhere can print a stale one.
async function migrateDropBoatMaster() {
  if ((await meta.get('migrateBoatMasterGone').catch(() => null)) === '1') return 0;
  let n = 0;
  for (const t of await store.list('trip')) {
    if (!('boatMaster' in t)) continue;
    const next = { ...t };
    delete next.boatMaster;
    await store.put('trip', next, t.id);
    n += 1;
  }
  await meta.set('migrateBoatMasterGone', '1');
  return n;
}

async function migrateNames() {
  if ((await meta.get('namesEn')) === 'v35') return 0;
  const lists = await store.list('list').catch(() => []);
  let n = 0;
  const taken = new Set(lists.map((l) => `${l.type}:${l.name}`));
  for (const it of lists) {
    const map = NAME_EN[it.type];
    if (!map || !map[it.name]) continue;
    // Never rename onto a name that list already holds: that would leave two
    // boats or two trips with one name.
    if (taken.has(`${it.type}:${map[it.name]}`)) continue;
    await store.patch('list', it.id, { name: map[it.name], nameEn: '' });
    n++;
  }
  // A booking and a schedule entry carry the name they were taken under; they
  // move with the list, or the old name points at nothing.
  const bookings = await store.list('booking').catch(() => []);
  for (const b of bookings) {
    const boat = NAME_EN.boat[b.boatName];
    const trip = NAME_EN.trip[b.tripName];
    if (!boat && !trip) continue;
    await patchBk(b.id, { boatName: boat || b.boatName, tripName: trip || b.tripName });
    n++;
  }
  const schedule = await store.list('schedule').catch(() => []);
  for (const e of schedule) {
    const boat = NAME_EN.boat[e.boatName];
    const trip = NAME_EN.trip[e.tripName];
    if (!boat && !trip) continue;
    await store.patch('schedule', e.id, { boatName: boat || e.boatName, tripName: trip || e.tripName });
    n++;
  }
  await meta.set('namesEn', 'v35');
  return n;
}

const LIST_NOUN = { hotel: 'فندق', boat: 'مركب', trip: 'رحلة' };

const LIST_TYPES = [
  ['hotel', 'الفنادق'],
  ['boat', 'المراكب'],
  ['trip', 'الرحلات'],
];

const listId = (type, name) =>
  `list:${type}:${String(name).trim().toLowerCase().replace(/\s+/g, '-')}`;

function itemsOf(type) {
  return state.lists
    .filter((l) => l.type === type && l.active !== false)
    .sort((a, b) => {
      // Boats keep the order he listed them in; everything else sorts by name.
      if (a.order != null || b.order != null) return (a.order ?? 99) - (b.order ?? 99);
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
}

function allItemsOf(type) {
  return state.lists.filter((l) => l.type === type).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

function listSelect(name, label, type, opts = {}) {
  const items = itemsOf(type);
  if (!items.length) {
    return textField(name, label, '', {
      span2: opts.span2,
      placeholder: 'المدير لسه مضيفش القايمة',
      hint: 'القايمة دي المدير اللي بيضيفها من شاشة القوائم.',
    });
  }
  return `<label class="${opts.span2 ? 'span2' : ''}">${esc(label)}
    <select name="${name}">
      <option value="">— اختار —</option>
      ${items.map((i) => `<option value="${esc(i.name)}">${esc(i.nameEn ? `${i.name} — ${i.nameEn}` : i.name)}</option>`).join('')}
    </select>
  </label>`;
}

// The lists a centre starts with: the 21 Makadi hotels, the six trips he
// named, the nine boats. A centre made before a seed existed has none of them,
// and nothing here fills a list after the fact — so fill each list once, and
// only when it is completely empty. The flag on the centre is the guard, not
// the count: delete every boat tomorrow and the list stays empty.
const LISTS_SEEDED = 'v33';

async function seedHotels() {
  for (const h of MAKADI_HOTELS) {
    // The name is the Latin one. The Arabic he uses at the desk travels as an
    // alias, so the list stays Latin like the ticket and the manifest, and
    // typing «تيا» still finds Tia Heights.
    const name = h.nameEn || h.name;
    const id = listId('hotel', name);
    await store.put(
      'list',
      { id, type: 'hotel', name, nameEn: '', aliases: [h.name, ...(h.aliases || [])].filter(Boolean), active: true, seeded: true, createdAt: new Date().toISOString() },
      id,
    );
  }
  return MAKADI_HOTELS.length;
}

async function seedTrips() {
  for (const t of EXAMPLE_TRIPS) {
    const id = listId('trip', t.name);
    await store.put(
      'list',
      { id, type: 'trip', name: t.name, price: null, currency: '', slots: ['AM', 'PM'], sites: t.sites, active: true, seeded: true, createdAt: new Date().toISOString() },
      id,
    );
  }
  return EXAMPLE_TRIPS.length;
}

// A boat has one name, whatever language he types it in.
async function seedBoats() {
  for (const [i, b] of BOATS.entries()) {
    const id = listId('boat', b.name);
    await store.put('list', { id, type: 'boat', name: b.name, order: i, active: true, seeded: true, createdAt: new Date().toISOString() }, id);
  }
  return BOATS.length;
}

// Hotels that were seeded (or typed) with an Arabic name, folded onto their
// Latin name. The seed wrote the Arabic name as the record's own name and the
// picker drew the name, so the desk saw Arabic where the guest and the ticket
// need Latin. Nothing here deletes a hotel a booking points at.
//
// It runs on every boot and after every sync rather than once behind a flag:
// rows arrive from the other phone after the first paint, and a one-time pass
// would leave the Arabic ones that came in later. On a device that is already
// Latin it reads and writes nothing.
const isArabicText = (v) => /[\u0600-\u06FF]/.test(String(v || ''));
// Two Arabic spellings of one hotel look identical on screen and differ in one
// code point (ى against ي, ة against ه), so names are compared the way the
// search compares them.
const normName = (v) => normSearch(String(v || ''));

let latinising = null;
function latiniseHotels() {
  if (latinising) return latinising;
  latinising = latiniseHotelsNow()
    .catch(() => null)
    .finally(() => {
      latinising = null;
    });
  return latinising;
}

async function latiniseHotelsNow() {
  // Read the store, not the screen's copy: a reload that lands mid-pass would
  // otherwise hand the next pass the old Arabic rows and rename them again.
  const lists = await store.list('list').catch(() => []);
  const bookings = await store.list('booking').catch(() => []);
  const live = lists.filter((l) => l.type === 'hotel' && !l.deleted);
  const arRecords = live.filter((l) => isArabicText(l.name));
  const arBookings = bookings.filter((b) => isArabicText(b.hotel));
  if (!arRecords.length && !arBookings.length) return null;

  const latinOf = new Map();
  for (const h of MAKADI_HOTELS) if (h.nameEn) latinOf.set(normName(h.name), h.nameEn);
  for (const l of live) {
    if (!isArabicText(l.name)) continue;
    const lat = (l.nameEn && !isArabicText(l.nameEn) && l.nameEn) || (l.aliases || []).find((a) => a && !isArabicText(a)) || '';
    if (lat) latinOf.set(normName(l.name), lat);
  }
  const byLatin = new Map();
  for (const l of live) if (!isArabicText(l.name)) byLatin.set(normName(l.name), l);

  const out = { renamed: [], merged: [], removed: [], kept: [], bookingsMoved: 0 };
  const moveBookings = async (from, to) => {
    const hits = bookings.filter((b) => normName(b.hotel) === normName(from) && b.hotel !== to);
    for (const b of hits) {
      await patchBk(b.id, { hotel: to }).catch(() => null);
      b.hotel = to;
    }
    out.bookingsMoved += hits.length;
    return hits.length;
  };

  for (const rec of arRecords) {
    const arabic = rec.name;
    const latin = latinOf.get(normName(arabic)) || '';
    const used = bookings.filter((b) => normName(b.hotel) === normName(arabic)).length;
    if (!latin) {
      // No Latin name to fold it onto. It stays exactly as the manager typed it.
      // This pass used to delete an Arabic hotel that no booking pointed at, and
      // it ran on every boot and after every sync — so a hotel a manager typed
      // in Arabic was gone seconds later, which is the centre's own data
      // disappearing under his hands. Nothing the manager typed is ever removed
      // by a migration.
      out.kept.push({ name: arabic, bookings: used });
      continue;
    }
    const twin = byLatin.get(normName(latin));
    if (twin && twin.id !== rec.id) {
      // A Latin record already sits beside it: keep that one and fold this in.
      const moved = await moveBookings(arabic, twin.name);
      const aliases = [...new Set([...(twin.aliases || []), arabic, ...(rec.aliases || [])].filter(Boolean))];
      await store.patch('list', twin.id, { aliases }).catch(() => null);
      await store.remove(rec.id).catch(() => null);
      out.merged.push({ from: arabic, into: twin.name, bookings: moved });
      continue;
    }
    const aliases = [...new Set([arabic, ...(rec.aliases || [])].filter(Boolean))];
    const moved = await moveBookings(arabic, latin);
    await store.patch('list', rec.id, { name: latin, nameEn: '', aliases }).catch(() => null);
    rec.name = latin;
    byLatin.set(normName(latin), rec);
    out.renamed.push({ from: arabic, to: latin, bookings: moved });
  }

  // A booking can carry a hotel that was never in the list (typed before the
  // list existed, or the record deleted since). The Latin name is known from
  // the seed, so the ticket and the manifest read Latin too.
  for (const b of bookings) {
    if (!isArabicText(b.hotel)) continue;
    const latin = latinOf.get(normName(b.hotel));
    if (!latin) continue;
    await patchBk(b.id, { hotel: latin }).catch(() => null);
    out.bookingsMoved += 1;
  }

  const total = out.renamed.length + out.merged.length + out.removed.length;
  if (total || out.bookingsMoved) {
    await reload().catch(() => null);
    await logEvent(
      `أسماء الفنادق بقت لاتيني: ${out.renamed.length} اتغير اسمه، ${out.merged.length} اتدمج، ${out.removed.length} اتشال، ${out.bookingsMoved} حجز اتحدّث`,
      { kind: 'hotels-latin', ...out },
    ).catch(() => null);
  }
  return out;
}

// The centre's logo comes from the centre and nowhere else. Earlier builds
// wrote the app's own mark onto every centre record; that mark belongs to a
// different company, so a centre still carrying it is cleared once. The screens
// and the papers then show an empty frame until the manager uploads his own.
const SHIPPED_LOGO_RE = /^\.?\/?assets\/logo-[a-z-]+\.png$/;

async function ensureCentreLogo() {
  const own = String((state.centre && state.centre.logo) || '').trim();
  if (!own || !SHIPPED_LOGO_RE.test(own)) return 0;
  state.centre = { ...state.centre, logo: '' };
  await meta.set('centre', state.centre).catch(() => {});
  await store.put('centre', state.centre, 'centre').catch(() => null);
  return 1;
}

async function markListsSeeded() {
  if (state.centre.listsSeeded === LISTS_SEEDED) return;
  state.centre = { ...state.centre, listsSeeded: LISTS_SEEDED };
  // Both places: the centre record travels with the sync, the meta key stays on
  // this phone even if the centre record comes back from the server without it.
  await meta.set('listsSeeded', LISTS_SEEDED).catch(() => {});
  await meta.set('centre', state.centre).catch(() => {});
  await store.put('centre', state.centre, 'centre').catch(() => {});
}

// Every booking carries its own currency now. A row written before that has
// none, and euro is what those rows were counted in, so that is what they
// become. Idempotent: a row that already names its currency is left alone.
async function migrateCurrency() {
  const rows = await store.list('booking').catch(() => []);
  let fixed = 0;
  for (const b of rows) {
    if (!b.currency) {
      await patchBk(b.id, { currency: 'EUR' });
      fixed++;
    }
  }
  return fixed;
}

// The manager's own WhatsApp number is not part of the app any more: a ticket
// goes to the guest, from the WhatsApp already on this phone. A centre saved
// before that still carries the key, so it is dropped once, quietly, instead of
// sitting in the saved settings doing nothing.
async function migrateManagerPhone() {
  const centreRec = await store.get('centre').catch(() => null);
  if (!centreRec || !('managerPhone' in centreRec)) return 0;
  const { managerPhone, ...rest } = centreRec;
  await store.put('centre', rest, 'centre');
  await meta.set('centre', rest);
  delete state.centre.managerPhone;
  return 1;
}

// A centre starts with nothing in its lists. It used to arrive pre-filled with
// a Hurghada fleet — the hotels, the boats and the trips of the centre this app
// was built for — and every new customer opened the app to another centre's
// names. The lists are the centre's own; the owner adds them, or they come with
// the centre's own records on the first sync. The flag stays so a centre that
// was seeded in an older build is never touched again.
async function migrateLists() {
  if (!state.centre.name) return 0;
  const done = state.centre.listsSeeded === LISTS_SEEDED || (await meta.get('listsSeeded')) === LISTS_SEEDED;
  if (done) return 0;
  await markListsSeeded();
  return 0;
}

async function seedLists() {
  await markListsSeeded();
}

// The demo centre the sales video is filmed on arrived with the reviewers' own
// test rows in it and with the machine's name on two of its accounts. None of
// that can be put right from inside the app: its licence was closed, and a closed
// licence refuses every write without a word, so the delete sheet answered and
// nothing happened, and an account's name has no field to edit it in.
//
// This is the one pass that clears it, and it writes nothing new: it removes,
// re-points and renames, and only where the names match exactly. It must never
// create a list row or a departure — a centre that installs this build is a
// customer's centre, not the demo, and no customer's app may arrive carrying
// another centre's boats, hotels or trips.
//
// A hotel, a boat or a trip is only a name written on a ticket, never a link to
// the record, so removing a test row cannot break an old ticket, the day sheet,
// the boat list or a report: they keep the names they were printed with.
const DEMO_CLEANUP = 'v3';
const DEMO_TEST_NAMES = { hotel: 'test hotel', boat: 'test boat', trip: 'test trip' };
// Which real name a test name becomes, so a ticket that names a test row keeps a
// name that exists in the lists after the pass. Only applied when that real name
// is on this centre's own lists: a pass may not write a name a centre never had.
const DEMO_TEST_TO_REAL = {
  'test hotel': 'Steigenberger Makadi',
  'test boat': 'Sea Star',
  'test trip': 'Orange Bay',
};
const DEMO_MANAGER_NAME = 'مدير أوديت ٣';
const DEMO_MANAGER_NEW = 'أحمد سامي';
const DEMO_SELLER_NAME = 'بائع ٣';
const DEMO_SELLER_NEW = 'محمد فتحي';

async function migrateDemoCleanup() {
  if ((await meta.get('demoCleanup').catch(() => '')) === DEMO_CLEANUP) return 0;
  let moved = 0;
  let gone = 0;
  let renamed = 0;

  const lists = await store.list('list').catch(() => []);
  const isTestRow = (l) => {
    const want = DEMO_TEST_NAMES[l.type];
    return !!want && String(l.name || '').trim().toLowerCase() === want;
  };
  const realNames = new Set(lists.filter((l) => !isTestRow(l)).map((l) => String(l.name || '').trim()));

  // 1. a booking or a schedule entry that names a test row moves to the real row
  //    of its kind, and only when that real row is on this centre's lists
  const swap = (v) => {
    const real = DEMO_TEST_TO_REAL[String(v || '').trim().toLowerCase()];
    return real && realNames.has(real) ? real : v;
  };
  for (const bk of await store.list('booking').catch(() => [])) {
    const changes = {};
    if (swap(bk.tripName) !== bk.tripName) changes.tripName = swap(bk.tripName);
    if (swap(bk.boatName) !== bk.boatName) changes.boatName = swap(bk.boatName);
    if (swap(bk.hotel) !== bk.hotel) changes.hotel = swap(bk.hotel);
    if (Object.keys(changes).length) {
      await store.patch('booking', bk.id, changes).catch(() => null);
      moved++;
    }
  }
  for (const sc of await store.list('schedule').catch(() => [])) {
    const changes = {};
    if (swap(sc.tripName) !== sc.tripName) changes.tripName = swap(sc.tripName);
    if (swap(sc.boatName) !== sc.boatName) changes.boatName = swap(sc.boatName);
    if (Object.keys(changes).length) {
      await store.patch('schedule', sc.id, changes).catch(() => null);
      moved++;
    }
  }

  // 2. a test row goes only when its own type has a real row standing behind it,
  //    or removing it would empty the list and leave the picker with nothing
  for (const item of lists) {
    if (!isTestRow(item)) continue;
    if (!lists.some((l) => l.type === item.type && !isTestRow(l))) continue;
    await store.remove(item.id).catch(() => null);
    gone++;
  }

  // 3. the two names on the login card
  for (const acc of await store.list('account').catch(() => [])) {
    const name = String(acc.name || '').trim();
    const role = String(acc.role || '');
    if (role === 'manager' && name === DEMO_MANAGER_NAME) {
      await store.patch('account', acc.id, { name: DEMO_MANAGER_NEW }).catch(() => null);
      renamed++;
    }
    if (role === 'seller' && name === DEMO_SELLER_NAME) {
      await store.patch('account', acc.id, { name: DEMO_SELLER_NEW }).catch(() => null);
      renamed++;
    }
  }

  // The flag is the promise that there is nothing left to do, so it is only set
  // when the rows really went. A phone whose licence has the writes closed
  // refuses them without a word, and a pass that marked itself done anyway would
  // never run again: it stays unset and the next load tries once more.
  const left = (await store.list('list').catch(() => [])).filter(isTestRow);
  const stillOld = (await store.list('account').catch(() => [])).some((acc) => {
    const name = String(acc.name || '').trim();
    const role = String(acc.role || '');
    return (role === 'manager' && name === DEMO_MANAGER_NAME) || (role === 'seller' && name === DEMO_SELLER_NAME);
  });
  if (!left.length && !stillOld) await meta.set('demoCleanup', DEMO_CLEANUP).catch(() => null);
  return moved + gone + renamed;
}

// A printed form is recorded as printed, by whom and for which trip. The
// signature and the medical ticks stay on paper, as they must.
async function logFormPrint(form, { date, boatName, tripName, count }) {
  try {
    await store.put('formprint', {
      id: uid(),
      at: new Date().toISOString(),
      form,
      date,
      boatName: boatName || '',
      tripName: tripName || '',
      guests: count || 0,
      byId: state.account.id,
      byName: state.account.name,
      byRole: state.account.role,
    });
  } catch (e) {}
}

// --- boot --------------------------------------------------------------

// Anything that goes wrong on this phone is written down here, not only to a
// console nobody on a beach can open: the last few are shown in settings, so a
// seller can read out what happened when a booking would not save.
const ERRORS_KEY = 'errors';
async function logError(where, err, extra = {}) {
  const rec = {
    at: new Date().toISOString(),
    where: String(where || ''),
    message: String((err && err.message) || err || 'unknown'),
    stack: String((err && err.stack) || '').slice(0, 600),
    hash: String(location.hash || ''),
    who: state.account ? state.account.name + ' (' + state.account.role + ')' : '',
    ...extra,
  };
  console.error('[divebook]', where, err);
  try {
    const prev = (await local.get(ERRORS_KEY)) || [];
    await local.put(ERRORS_KEY, [rec, ...prev].slice(0, 20));
  } catch (e) {
    /* the store itself is broken; the console line is all that is left */
  }
  return rec;
}
async function recentErrors() {
  try {
    return (await local.get(ERRORS_KEY)) || [];
  } catch (e) {
    return [];
  }
}

export async function boot() {
  appBooted = false;
  // A page can come up wearing the new number and running the previous build's
  // JavaScript: the update's reload can beat the new worker's takeover, and the
  // shell and the number are fetched fresh while this script still comes from
  // the old cache. The stamp above travels with the script, so the mismatch is
  // readable here, before anything is drawn: drop the caches and reload once,
  // and only then carry on. A phone that reloads twice lands whole, and the
  // draft the seller was writing comes back with it.
  // Three files have to agree, not two: the app's own stamp, the number the
  // page loaded, and the licence module's stamp. A page can come up with a new
  // app.js and an old licence.js out of the worker's cache, and that does not
  // throw a visible error — it refuses to import and the app never draws.
  if (APP_BUILD !== BUILD || LICENCE_BUILD !== BUILD) {
    let tried = '';
    try {
      tried = sessionStorage.getItem('mixed-build') || '';
    } catch (e) {}
    if (tried !== BUILD) {
      try {
        sessionStorage.setItem('mixed-build', BUILD);
      } catch (e) {}
      // Dropping the worker's caches is not enough on its own: the update put
      // the new shell and the new number in the HTTP cache while this script
      // still came from the old one, so the next load can be mixed again. The
      // three that decide what runs are asked for again, past the cache, before
      // the reload.
      try {
        await fetch('index.html', { cache: 'reload' });
        await fetch('js/version.js', { cache: 'reload' });
        await fetch('js/app.js', { cache: 'reload' });
      } catch (e) {}
      try {
        for (const k of await caches.keys()) await caches.delete(k).catch(() => {});
      } catch (e) {}
      location.reload();
      return;
    }
  }
  try {
    sessionStorage.removeItem('mixed-build');
  } catch (e) {}
  await openDb();
  await requestPersistent();
  // Arabic unless he chose English on this device. The phone's own language is
  // never consulted: a phone set to English, German or anything else opens the
  // app in Arabic the first time.
  setLang((await meta.get('lang')) || 'ar', { apply: false });
  watchLang();
  // A logo that will not load is replaced by the centre's initial, on screen and
  // on paper, instead of the browser's broken-image box.
  watchBrokenLogos();
  // The strip belongs to every screen, including the login and setup ones.
  startStrip();
  // Two things that used to disappear into a console: an error thrown while
  // somebody is working, and a promise nobody caught.
  window.addEventListener('error', (e) => {
    logError('window', e.error || e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    logError('promise', e.reason);
  });
  // Does the screen in front of him have something typed into it right now?
  const touched = (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('form') || t.closest('.card.form')) state.formTouched = true;
  };
  // Whatever is typed, pasted or autofilled into a PIN field is cut to four
  // digits: the fifth key does nothing, and a pasted number is shortened.
  document.addEventListener(
    'input',
    (e) => {
      const el = e.target;
      if (!el || !el.matches || !el.matches('input[data-pin-field]')) return;
      const digits = String(el.value || '').replace(/\D+/g, '').slice(0, 4);
      if (el.value !== digits) el.value = digits;
    },
    true,
  );
  document.addEventListener('input', touched, true);
  document.addEventListener('change', touched, true);
  const centreKey = await meta.get('centreKey');
  if (!centreKey) {
    // A link that opens a centre lands here first: the invite screen says whose
    // centre it is and refuses a link that was already used or has expired.
    if ((location.hash || '').startsWith('#/invite/')) route(location.hash);
    else renderJoin();
    return;
  }
  await setCentreKey(centreKey);
  state.centre = (await meta.get('centre')) || state.centre;
  state.lastCurrency = (await meta.get('lastCurrency')) || 'EUR';
  // The language the last paper was printed in. A seller prints a tourist's
  // ticket in English and the manager's day close in Arabic, so the choice
  // belongs to the paper and not to the app's own language.
  state.printLang = (await meta.get('printLang')) || '';
  state.syncEverOk = !!(await meta.get('syncOkOnce'));
  // A phone that has never finished a sync is not broken: it is still fetching
  // the centre. Home says so until the first pull lands, so a seller opening
  // the app right after joining never reads a short day as a lost day.
  state.blockedByServer = !!(await meta.get('blockedByServer'));
  state.licence = await licenceState();
  refreshLicence().then((st) => {
    const before = state.licence && state.licence.mode;
    state.licence = st;
    if (st.mode !== before && state.account) route(location.hash || '#/home');
  });
  // Who this centre is, so the owner's admin list shows its name and logo
  // rather than a hex id. Off unless the licence address is set, and silent
  // when offline: the phone keeps its own copy and sends it next boot.
  // A centre set up while the network was down still holds its invite token:
  // claim it once there is a connection, so the licence lands without anyone
  // having to send the link again.
  const pendingInvite = await meta.get('inviteToken');
  if (pendingInvite) {
    claimInvite(pendingInvite, state.centre || {}).then((r) => {
      if (r && r.ok) {
        meta.set('inviteToken', '');
        meta.set('invite', null);
        route(location.hash || '#/home');
      }
    }).catch(() => null);
  }
  reportCentreInfo(state.centre || {}).catch(() => {});
  state.lastSyncAt = (await meta.get('lastSyncAt')) || '';
  state.serverRole = (await meta.get('serverRole')) || '';
  state.awaitingFirstPull = !state.lastSyncAt;
  // How long the phone has been waiting for its first pull. Without a clock on
  // it, the «fetching the centre's data» line sat on a phone whose first sync
  // never worked — a spinner that would never finish, and no way to tell it
  // from one that was still going.
  state.firstPullSince = state.awaitingFirstPull ? Date.now() : 0;
  if (state.awaitingFirstPull)
    setTimeout(() => {
      if (state.awaitingFirstPull && (location.hash || '#/home').split('?')[0] === '#/home') route('#/home');
    }, FIRST_PULL_PATIENCE_MS + 800);
  applyAppName().catch(() => {});
  await ensureRates().catch(() => null);
  await reload();
  await latiniseHotels().catch(() => null);
  await ensureCentreLogo().catch(() => 0);
  // The copy follows the work, not the clock: it is taken when the app opens if
  // the work changed since the newest copy, again after every close, and on this
  // slow tick while the app stays open. autoBackup() decides for itself whether
  // anything changed and whether the last copy is too fresh to rewrite.
  // Never awaited: the app opens at full speed and the copy lands behind it.
  autoBackup().catch(() => {});
  setInterval(() => autoBackup().catch(() => {}), 3 * 60 * 1000);
  // A handle for support and for the tests: what this phone holds right now.
  window.__divebook = state;
  // The same handle for the add path: it refuses by itself when this account is
  // not the one allowed to add that kind of list.
  window.__divebookAdd = ensureListItem;
  if (state.accounts.length === 0) {
    renderJoin();
    return;
  }
  startAutoSync(onSyncStatus);
  // Signing in is not a per-visit chore: the session saved on this device is
  // picked up here, and only an explicit sign-out clears it.
  const savedSession = await meta.get('session', null);
  if (savedSession && savedSession.accountId && savedSession.accountKey) {
    const acc = state.accounts.find((a) => a.id === savedSession.accountId && a.active !== false);
    if (acc) {
      state.account = acc;
      setSession({ accountId: acc.id, accountKey: savedSession.accountKey });
      ensureSerialBlocks();
      // And the staff list comes down with the same breath: a phone that joined
      // yesterday never saw the seller added this morning, because accounts are
      // not in the sync payload — only the join and the repair paths asked for
      // them. One question per sync keeps the list current on every phone.
      refreshAccountsFromServer().catch(() => null);
      checkForNewBuild();
    }
  }
  // The line a restore left for this boot: it is the only place the manager
  // learns that his data came back and that he has to sign in again.
  try {
    const restored = sessionStorage.getItem('restore-done');
    if (restored) {
      sessionStorage.removeItem('restore-done');
      setTimeout(() => toast(restored), 1200);
    }
  } catch (e) {}
  // Whether this phone already wrote to the owner, so the lock screen says so
  // instead of offering the same button again on every open.
  state.ownerMsgAt = (await meta.get('ownerMsgAt').catch(() => null)) || '';
  // A reload the update button asked for comes back to the ticket it was
  // writing. The draft is read before the first screen is drawn, so the trip
  // screen finds a ticket in progress instead of telling him there is none and
  // dropping him on the list with the guest's name gone from the screen.
  if (resumeAfterUpdate()) {
    state.continueDraft = true;
    const back = await readDraft().catch(() => null);
    if (back && back.v) {
      state.draft = back.passport || { noPassport: true, namesVerified: false };
      state.tripDraft = back.v;
    }
  }
  const start = location.hash && location.hash !== '#/login' ? location.hash : state.account ? '#/home' : '#/login';
  appBooted = true;
  route(start);
  // Whatever screen this is, the phone is told if it is behind. The front door
  // is exactly where a stale build does the most damage: it cannot repair a
  // centre with code it does not have yet.
  checkForNewBuild();
  installLock();
}

// Is somebody in the middle of something on this screen? A sync that redraws
// the page takes his half-typed booking, or the search box he is filling, with
// it. The rows are still loaded into memory; the screen redraws on the next
// tick after he is done, or the moment he moves to another screen.
function screenBusy() {
  // A sheet is modal: it is asking him something. A redraw wipes every sheet on
  // its way in, so a tick that landed while he was choosing where the money went
  // closed the sheet under his finger and the cancellation was dropped without a
  // word — «اتحولت لتكت تاني» opened its serial field and the field was gone
  // before he could type. Nothing redraws while a sheet is open; the next tick
  // after he answers redraws the screen.
  if (document.querySelector('.sheet-back')) return true;
  if (state.formTouched) return true;
  // A cancellation writes two records that only make sense together: the
  // ticket's cancelled block, and the negative payment row when the money went
  // back. A sync tick landing between them would draw the day's cash from half
  // the story. Nothing redraws until both are in.
  if (state.moneyWrite) return true;
  const a = document.activeElement;
  if (a && a.closest && a.closest('#app') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return true;
  return false;
}

// What every finished sync does: the status line, the verifier retry, and a
// refresh of the current screen when rows arrived.
// A phone that has not taken the newest build looks stale to the person holding
// the other one, and two phones disagreeing about a room number is how an
// argument starts. This says it once, quietly, and never stands between the
// seller and the ticket: it is a line at the bottom of the screen, not a gate.
// A phone that is behind the server has to be told, on the page it is already
// looking at, and told in a way it cannot miss. A toast was the wrong shape: it
// disappears, and a manager sitting on a stale build never learned that the fix
// he was waiting for was already published. This runs on every load, whenever
// the page comes back to the front, and once every ten minutes, and it puts a
// bar on the screen that stays until the build matches.
let buildChecked = false;
// The one action that puts a phone on the build the server is serving: ask the
// service worker for a new script, drop the caches, reload. Used by the bar and
// by the same control in the settings, so a phone can always be moved forward
// without clearing anything or losing a record.
async function updateToNewest() {
  try {
    const rs = await navigator.serviceWorker.getRegistrations();
    for (const r of rs) await r.update().catch(() => {});
    const keys = await caches.keys();
    for (const k of keys) await caches.delete(k).catch(() => {});
  } catch (e) {
    /* the reload below is the real fix either way */
  }
  location.reload();
}
// A new build that has landed on this phone is applied at the first moment it
// cannot cost anybody anything: no sheet open, nothing half-typed, nothing in
// the print area, no locked screen. Until then it waits, and the bar offers the
// tap. This is what a phone that stayed open all day was missing: the new
// worker took over, the page kept running yesterday's JavaScript, and every
// screen the manager saw was a screen we had already replaced.
let buildPending = false;
function updateSafeNow() {
  try {
    if (document.querySelector('.sheet')) return false;
    if (document.getElementById('lock-screen')) return false;
    if (state.formTouched) return false;
    const pa = document.getElementById('print-area');
    if (pa && String(pa.textContent || '').trim()) return false;
  } catch (e) {
    return false;
  }
  return true;
}
function applyPendingBuild() {
  if (!buildPending) return;
  if (!updateSafeNow()) return;
  buildPending = false;
  if (window.__swApplyUpdate) window.__swApplyUpdate();
}
window.__swApplyUpdateSafe = () => {
  if (updateSafeNow()) {
    buildPending = false;
    if (window.__swApplyUpdate) window.__swApplyUpdate();
    return;
  }
  buildPending = true;
  showBuildBar();
};

function showBuildBar(served) {
  if (document.getElementById('sw-bar')) return;
  // Never over an open form or sheet. The bar landed across a ticket being typed
  // and its tap reloads the app: the seller's next click went nowhere and a
  // booking was lost to a banner. It waits for the screen to be free, and asks
  // again every few seconds until it is.
  if (document.querySelector('.sheet, .pad form, form#trip-form, form[data-busy-form]') || (state && state.savingTicket)) {
    clearTimeout(showBuildBar._t);
    showBuildBar._t = setTimeout(() => showBuildBar(served), 4000);
    return;
  }
  const el = document.createElement('div');
  el.id = 'sw-bar';
  el.className = 'sw-bar';
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  // The bar follows the language the phone is in: an English centre's seller
  // read Arabic there.
  el.textContent =
    getLang() === 'en' ? 'A new version of the app is ready — tap to update' : 'فيه نسخة جديدة من التطبيق — اضغط للتحديث';
  // One tap, one reload: the page's own updater applies a waiting worker and
  // reloads as soon as it takes over. updateToNewest stays as the fallback for a
  // page opened without that script.
  // Until this phone is on the newest build it does not write. The bar used to
  // be a suggestion, so a phone nobody tapped kept selling on a build whose
  // licence rules the owner had already replaced.
  state.behind = true;
  el.onclick = () => (window.__swApplyUpdate ? window.__swApplyUpdate() : updateToNewest());
  el.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') el.click();
  };
  document.body.insertBefore(el, document.body.firstChild);
}
// The page checks for a new build itself, once a minute and whenever the app
// comes back to the front, and moves to it without a tap at the first quiet
// moment. The browser's own update check is not enough on its own: it runs on a
// navigation, an installed app is resumed rather than navigated, and the page
// could sit for hours on yesterday's JavaScript while the new worker waited
// behind a bar nobody tapped.
let buildCheckBusy = false;
let lastBuildTry = 0;
async function checkForNewBuild() {
  if (buildCheckBusy) return;
  buildCheckBusy = true;
  try {
    const res = await fetch(`./sw.js?probe=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    const m = text.match(/const VERSION = '([^']+)'/);
    const served = m && m[1];
    if (!served || served === BUILD) {
      buildChecked = true; // this phone is current
      const bar = document.getElementById('sw-bar');
      if (bar) bar.remove();
      state.behind = false;
      buildPending = false;
      return;
    }
    // A phone on an old build does not write until it has moved: the bar says
    // so, and the move itself happens here, at a safe moment.
    applyNewBuild(served);
  } catch (e) {
    /* no network, no notice: a seller offline is not behind, just offline */
  } finally {
    buildCheckBusy = false;
  }
}

// One move, no tap: the page hands it to the updater in index.html, which asks
// the server for the new worker, applies it and reloads once. It only runs at a
// moment that cannot cost anybody a half-written ticket; until then the bar
// stays on the screen and the try is repeated, so a busy desk is never
// interrupted and never left behind for the rest of the day.
function applyNewBuild(served) {
  const now = Date.now();
  if (!updateSafeNow()) {
    showBuildBar(served);
    buildPending = true;
    return;
  }
  if (now - lastBuildTry < 60000) return; // one move a minute at most
  lastBuildTry = now;
  buildPending = false;
  if (window.__swApplyUpdate) window.__swApplyUpdate();
  else updateToNewest();
}
// What the phone does about the licence while it is open: ask, and if the
// answer changed, redraw the screen the manager is on so the strip and the
// blocked buttons match the server.
let tickAt = 0;
async function licenceTickNow(force = false) {
  if (!state.account) return;
  const now = Date.now();
  if (!force && now - tickAt < 30 * 1000) return;
  tickAt = now;
  const r = await licenceTick().catch(() => null);
  if (!r || r.before === r.after) return;
  try {
    state.licence = await licenceState();
  } catch (e) {
    return;
  }
  route(location.hash || '#/home');
}
if (typeof document !== 'undefined') {
  setInterval(licenceTickNow, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      checkForNewBuild();
      // A phone taken out of a pocket asks the licence server where it stands:
      // a centre that was switched off while the app sat in the background
      // used to keep selling until the app was closed and opened again.
      licenceTickNow();
    }
  });
  setInterval(checkForNewBuild, 30 * 1000);
  // A build that is waiting for a quiet moment gets another look every fifteen
  // seconds, so it moves on its own the moment the desk is clear.
  setInterval(() => {
    if (buildPending) applyPendingBuild();
  }, 15 * 1000);
}

function onSyncStatus(r) {
  {
    // One failed round trip is not a fault. A phone on a boat's wifi drops a
    // request and answers the next one; a deploy or a blip on the server's side
    // is over in seconds. Counting them is what lets the screen stay quiet for
    // the first one and still say the data has stopped when it really has.
    const failedNow = !!(r && (r.error || r.offline));
    state.syncFails = failedNow ? (Number(state.syncFails) || 0) + 1 : 0;
    state.syncWhy = failedNow ? (r.offline ? 'offline' : r.error) : '';
    // The server's word on what this account is, kept so the app can say when
    // it disagrees with the screen he is looking at. A phone the server scopes
    // as a seller is handed its own tickets and nothing else: a manager reading
    // that day would sign off on money the desk never took.
    if (r && r.role && r.role !== state.serverRole) {
      state.serverRole = r.role;
      meta.set('serverRole', r.role).catch(() => null);
    }
    // A centre whose subscription is not registered is not syncing, whatever
    // the last round trip answered: «متزامن» under the sync address is the app
    // claiming the data is safe when nothing leaves the phone. The line follows
    // the licence, not the request.
    // A 401 is not «sync broke»: it is the server saying it does not know this
    // account, and that has its own sentence and its own fix.
    state.syncStatus = syncStopped()
      ? 'المزامنة متوقفة لحد ما الاشتراك يتسجل'
      : r.error === 401
        ? 'الحساب مش معروف على السيرفر'
        : r.error === 429
          ? 'السيرفر مشغول'
          : r.error
            ? 'تعذر المزامنة'
            : r.offline
              ? 'بدون نت'
              : 'متزامن';
    // A sync that came back clean means the server is reachable: any ticket
    // written with a provisional number takes a real one now.
    if (!r.error && !r.offline) renumberProvisional();
    let wasWaiting = false;
    // 403 is the server saying this account may not write: the manager stopped
    // it. That is the lock, and it is remembered so a restart cannot walk past
    // it into a phone the centre has switched off.
    // A 403 is one of two things, and they are not the same sentence: the
    // centre switched this account off, or the licence server stopped the
    // centre. The licence is asked before the screen is replaced, because a
    // stopped licence leaves the app readable and printable with the strip on
    // top — which is what that strip promises — and only a stopped account
    // locks the screen.
    if (r.error === 403 && !state.blockedByServer && !state.licenceCheck403) {
      state.licenceCheck403 = true;
      refreshLicence()
        .then(async () => {
          state.licence = await licenceState().catch(() => state.licence);
          state.licenceCheck403 = false;
          if (state.licence && state.licence.mode === 'readonly') {
            route(location.hash || '#/home');
            return;
          }
          if (!state.blockedByServer) {
            state.blockedByServer = true;
            meta.set('blockedByServer', true).catch(() => {});
            if (state.account) renderStopped();
          }
        })
        .catch(() => {
          state.licenceCheck403 = false;
        });
    }
    // A clean sync after a cancellation is the moment the phone and the server
    // agree again: the figures it was holding back can be drawn.
    // A sync that still pulled rows means the picture is not whole yet: the
    // refund is here and the rest of the day is still arriving. The figures come
    // back only when a sync comes back with nothing new and nothing waiting.
    if (state.moneyPending && !r.error && !r.offline && !r.skipped && !r.pulled && !r.queued) {
      state.moneyPending = false;
      clearTimeout(state.moneyPendingTimer);
      if ((location.hash || '').startsWith('#/close')) renderClose();
    }
    if (!r.error && !r.offline && !r.skipped) {
      if (!state.syncEverOk) meta.set('syncOkOnce', '1').catch(() => {});
      state.syncEverOk = true;
      if (state.blockedByServer) {
        state.blockedByServer = false;
        meta.set('blockedByServer', null).catch(() => {});
      }
      wasWaiting = state.awaitingFirstPull;
      state.awaitingFirstPull = false;
      // The first clean sync is the moment a centre that had nothing to show
      // because it was not on the server yet can read its ratings for real.
      if (state.ratings && state.ratings.notYet) {
        pullRatings(true).then(() => ratingsRefresh()).catch(() => {});
      }
      state.lastSyncAt = new Date().toISOString();
      // The accounts are on the server once a sync has gone through, so this is
      // the first moment the centre can answer for numbers. It is a no-op after
      // the day's blocks are here.
      ensureSerialBlocks();
    }
    // A phone that just joined paints an empty home before the first pull
    // arrives. When rows land, the screen in front of him is drawn again.
    if (!r.error && !r.offline && ((r.pulled || 0) > 0 || (r.pushed || 0) > 0 || wasWaiting) && !screenBusy()) {
      const here = location.hash || '#/home';
      // The day sheet is not redrawn by a sync: it holds a form he is filling
      // in, and it repaints itself when he changes the date or the boat.
      if (['#/home', '#/list', '#/manager'].includes(here.split('?')[0])) route(here);
    }
    // The row speaks in its own words: a status word here would overwrite the
    // sentence the row was drawn with and make a failure sound like an alarm.
    const el = $('#sync-chip');
    if (el) el.dataset.state = state.syncStatus;
    paintSync();
    paintHealth();
    // A 401/403 is exactly the state this repairs: the server has account rows
    // it cannot authenticate, so the manager's device pushes the verifiers.
    const stuck = r.error === 401 || r.error === 403;
    if ((!r.error && !r.offline) || stuck) flushVerifiers().catch(() => {});
    // Rows arrived from another phone: the lists a seller picks from, and the
    // centre's own name, have to be in memory before the next screen draws.
    if (r && !r.error && !r.offline && !r.skipped) {
      reload()
        .then(() => latiniseHotels())
        .then(() => {
          // Never redraw over a screen somebody is filling in. A tick every
          // fifteen seconds used to wipe a half-typed booking and the error
          // under it, so the seller saw his work vanish and nothing saved.
          // The same goes for the camera: a scan screen that is redrawn loses
          // the <video> element the stream is painted into, and the guest at
          // the gangway sees the camera close on its own.
          if (accountStopped()) return renderStopped();
          const onScan = (location.hash || '').split('?')[0] === '#/scan';
          if (screenBusy() || state.cameraLive || onScan) {
            state.syncPending = true;
            return;
          }
          route(location.hash || '#/home');
        })
        .catch((e) => logError('reload after sync', e));
    }
  }
}

// A filter belongs to the visit, not to the redraw: it survives a sync tick and
// it survives leaving the screen and coming back. It used to be wiped on the way
// out, which from the counter looked like the list closing itself: he filtered
// for a day, went to another screen, came back and the list was on today again.
let listRouteWas = false;
function resetListFilter() {
  listFilter.date = '';
  listFilter.allDates = false;
  listFilter.owed = false;
  listFilter.trip = '';
  listFilter.boat = '';
}

function route(hash) {
  // A build that was waiting for a quiet moment gets one as soon as the person
  // moves to another screen.
  setTimeout(applyPendingBuild, 400);
  const here = String(hash || '').split('?')[0];
  const onList = here === '#/list';
  listRouteWas = onList;
  const [rawPath, ...rest] = hash.replace(/^#\/?/, '').split('/');
  const [path, query] = rawPath.split('?');
  const arg = rest.length ? rest.join('/') : '';
  const open = ['', 'login', 'setup', 'join', 'invite'];
  if (!open.includes(path) && !state.account) {
    location.hash = '#/login';
    return;
  }
  // A stopped account shows one screen and nothing else: no bookings, no
  // accounts, no selling into a phone the centre has switched off.
  if (state.account && accountStopped()) return renderStopped();
  // A screen a role may not open is closed at the door, not only left out of the
  // buttons: typing the address is one tap away.
  // The close itself and the log of closes are one subject: the assistant was
  // kept out of تقفيل اليوم and could still open the log and read the day's cash,
  // the post-close collections and the cancel and refund lines. Same door, same
  // refusal.
  if (state.account && isAssistant() && (path === 'close' || path === 'closes' || path === 'accseller')) {
    toast('تقفيل اليوم مش من شغل المساعد — المدير أو المحاسب');
    return goHome();
  }
  // The subscription has run out, or the owner has stopped the centre: every
  // account at the centre stops on the same screen, manager and seller alike.
  // Checked on every navigation, not only at boot, because a centre suspended
  // at nine in the morning has to stop at nine, not tomorrow.
  if (state.licence && state.licence.mode === 'locked') {
    // The lock screen carries the manager's Excel download, so the way in has to
    // stay open to the people on this phone: signing in lands on the lock, not
    // on the app. Without this the gate closed before the login screen and no
    // manager could ever reach his own centre's data.
    if (!state.account) return renderLogin();
    // A stopped centre still owns its records. Viewing a ticket, printing a
    // paper and collecting a balance the guest already owes are not new
    // business, and locking a centre out of them took the money it had earned
    // away from it: the manager could not open the list, the close or a ticket
    // at all. What stays shut is writing new business — a ticket, an edit.
    const first = String(path || '').split('/')[0];
    const mayLook = ['home', 'list', 'booking', 'close', 'closes', 'report', 'owed', 'reception', 'settings', 'notifications', 'log', 'manager'].includes(first);
    if (!mayLook) return renderLocked();
  }
  // A licence that is switched off stops the pen, not the records. The answer
  // is asked again here, because a seller must not fill a guest's passport and
  // a price on a centre that was switched off this morning: the phone that
  // signed in before the suspension had the old answer and let him through.
  if (state.account && ['new', 'review', 'edit'].includes(path)) {
    if (state.licence && state.licence.mode === 'readonly') {
      toast(`${licenceStopWord()} — ${t('مش هينفع تسجل جديد')}`, 'err');
      location.hash = '#/home';
      return;
    }
    licenceReadonly({ fresh: true })
      .then(async (stopped) => {
        state.licence = await licenceState().catch(() => state.licence);
        if (stopped) {
          toast(`${licenceStopWord()} — ${t('مش هينفع تسجل جديد')}`, 'err');
          location.hash = '#/home';
        }
      })
      .catch(() => null);
  }
  // Every navigation asks, so the strip a seller sees is the strip the server
  // is telling, not the one the app woke up with.
  licenceTickNow().catch(() => null);
  const routes = {
    '': renderLogin,
    login: renderLogin,
    home: renderHome,
    new: renderNew,
    review: renderReview,
    trip: renderTrip,
    booking: (id) => renderBooking(id),
    edit: (id) => renderEditBooking(id),
    list: renderList,
    sheets: renderSheets,
    reception: renderReception,
    close: renderClose,
    mysales: renderMySales,
    manager: renderManager,
    today: renderToday,
    report: renderReport,
    sellerreport: renderSellerReport,
    log: renderLog,
    rank: renderRank,
    owed: renderOwed,
    ratings: renderRatings,
    rating: (t0) => renderRating(t0),
    search: renderSearch,
    closes: renderCloses,
    sellers: renderSellers,
    lists: renderLists,
    noshow: renderNoShow,
    schedule: renderSchedule,
    notify: renderNotify,
    excel: renderExcel,
    accounts: renderAccounts,
    accseller: renderAccountSeller,
    notifications: renderNotifications,
    papers: renderPapers,
    settings: renderSettings,
    centreinfo: renderCentreInfo,
    backup: renderBackup,
    setup: renderSetup,
    join: renderJoin,
    invite: renderInvite,
  };
  const fn = routes[path] || renderLogin;
  // The open paper belongs to that screen only.
  if (path !== 'papers') state.openPaper = '';
  state.route = here;
  fn(arg, query || '');
  setTimeout(() => alignInputs(document.getElementById('app')), 0);
}

window.addEventListener('hashchange', () => {
  const was = state.route || state.prevRoute || '';
  state.prevRoute = was;
  // Walking out of the booking form on purpose — «مسح», the «تكت» tab, or a
  // saved ticket — turns the draft into an abandoned one.
  if (/^#\/trip(\/|\?|$)/.test(was) && !/^#\/trip(\/|\?|$)/.test(location.hash)) {
    closeDraftMark();
    // Walking out to the scan step or home also drops this session's copy of
    // the draft. The stored one stays (behind «كمّل المسودة»), but the copy in
    // memory was filling the next guest's form with the last guest's name.
    // «رجوع للباسبور» is the same ticket, so it keeps the copy.
    if (/^#\/(new|home)(\/|\?|$)/.test(location.hash)) {
      state.tripDraft = null;
      state.continueDraft = false;
    }
  }
  route(location.hash);
});

const goHome = () => (location.hash = '#/home');

// --- a stopped account ---------------------------------------------------
//
// When the centre switches an account off, the server refuses that phone's
// writes (403) and the manager's own copy of the account arrives with
// active:false. Either one is enough: the phone locks, and it keeps every row
// it holds — nothing is deleted, so switching the account back on restores the
// work that was waiting here.
const accountStopped = () => !!(state.account && (state.account.active === false || state.blockedByServer));

// The lock the subscription ends on: one screen, in the app's own colours, for
// every account at the centre. It says the app is stopped for now and not that
// anything is lost, and the manager gets the whole centre out of the app as an
// Excel file before he picks up the phone to renew. A seller gets the same
// screen without that button: the file is the centre's data, not his.
// The one way out of a dead end — a subscription that stopped, a link already
// used, a link that ran out — is the owner's own number, served with the
// licence. Nothing is drawn when he has not set one: a button that dials
// nothing is worse than no button.
function ownerCallHtml(cls) {
  const oc = ownerContactNow();
  if (!oc) return '';
  const label = t('كلّم صاحب التطبيق');
  return `<a class="${cls || 'primary'}" href="${esc(oc.href)}"${
    oc.method === 'whatsapp' ? ' target="_blank" rel="noopener"' : ''
  }>${esc(label)}</a>`;
}

// A stopped centre's one way out is a message to the owner, already written:
// the centre's own name and code are in it, so it can be sent as it stands with
// nothing to fill in. No phone number is shown anywhere — the centre writes, the
// owner reads it in the panel and answers.
function ownerMsgHtml() {
  const sentAt = String(state.ownerMsgAt || '');
  if (sentAt) {
    return `<p class="hint">${esc(t('اتبعتت رسالة لصاحب التطبيق'))} · ${esc(fmtTime(sentAt))}</p>
      <button class="link" id="owner-msg-again">${esc(t('ابعت تاني'))}</button>`;
  }
  return `<button class="primary" id="owner-msg">${esc(t('كلّم صاحب التطبيق'))}</button>`;
}

async function ownerMessageSheet() {
  const name = (state.centre && state.centre.name) || '';
  const code = displayCode(await meta.get('centreKey').catch(() => null)) || '';
  const lines = [`${t('السلام عليكم، أنا سنتر')} ${name || '—'}${code ? ` (${code})` : ''}.`, t('اشتراك التطبيق وقف عندنا وعايزين نجدده.')];
  const s = sheet(`<div class="pad form">
    <h3>${esc(t('رسالة لصاحب التطبيق'))}</h3>
    <p class="hint">${esc(t('الرسالة جاهزة — زوّد سطر لو عايز، وابعت.'))}</p>
    <textarea id="own-msg-text" rows="5" dir="auto">${esc(lines.join('\n'))}</textarea>
    <button class="primary" id="own-msg-send" type="button">${esc(t('ابعت الرسالة'))}</button>
    <button class="ghost" type="button" data-close>${esc(t('رجوع'))}</button>
  </div>`);
  const box = s.el.querySelector('#own-msg-text');
  const go = s.el.querySelector('#own-msg-send');
  go.onclick = async () => {
    const text = String(box.value || '').trim();
    if (!text) return toast(t('اكتب الرسالة الأول'), 'err');
    go.disabled = true;
    go.textContent = t('بيتبعت…');
    const r = await sendCentreMessage(text);
    go.disabled = false;
    go.textContent = t('ابعت الرسالة');
    if (!r.ok) {
      // The worker refuses a second message inside a minute; that is not an
      // error the centre has to act on, so it is said as what it is.
      if (r.status === 429) {
        state.ownerMsgAt = r.at || new Date().toISOString();
        await meta.set('ownerMsgAt', state.ownerMsgAt).catch(() => null);
        s.close();
        toast(t('اتبعتت رسالة لصاحب التطبيق'));
        return route(location.hash || '#/home');
      }
      return toast(t('مقدرتش أبعت — جرّب تاني لما النت يرجع'), 'err');
    }
    state.ownerMsgAt = r.at || new Date().toISOString();
    await meta.set('ownerMsgAt', state.ownerMsgAt).catch(() => null);
    s.close();
    toast(t('اتبعتت رسالة لصاحب التطبيق'));
    route(location.hash || '#/home');
  };
}

function renderLocked() {
  const st = state.licence || {};
  const manager = isManager();
  const why =
    st.reason === 'deleted' ? 'السنتر ده مقفول' : st.reason === 'suspended' ? 'الاشتراك موقوف' : 'الاشتراك خلص';
  bare(`<div class="locked">
    <div class="locked-mark">${icon('warn')}</div>
    <h1 class="locked-title">التطبيق موقوف مؤقتًا</h1>
    <p class="locked-body">${esc(why)} — التطبيق هيرجع زي ما هو أول ما الاشتراك يتجدد. كل اللي على التليفون محفوظ ومش متمسوح.</p>
    ${
      manager
        ? `<button class="primary" id="locked-xlsx">${icon('chart')} نزّل بيانات السنتر Excel</button>
    <p class="hint">الملف فيه الحجوزات والحسابات والقوائم والدفعات — نزّله على التليفون قبل أي حاجة.</p>`
        : `<p class="hint">كلّم المدير عشان يجدد الاشتراك.</p>`
    }
    ${ownerMsgHtml()}
    <div class="center" style="margin-top:18px">
      <button class="link" id="locked-forgot">${esc(t('نسي الباسورد؟'))}</button>
    </div>
  </div>`);
  const msgBtn = $('#owner-msg');
  if (msgBtn) msgBtn.onclick = () => ownerMessageSheet();
  const againBtn = $('#owner-msg-again');
  if (againBtn) againBtn.onclick = () => ownerMessageSheet();
  // The lock is not a dead end: the way back to a forgotten PIN is the one that
  // already exists on the login screen, put where a manager staring at a locked
  // app can reach it.
  const forgot = $('#locked-forgot');
  if (forgot) forgot.onclick = forgotPinSheet;
  const btn = $('#locked-xlsx');
  if (btn)
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await exportHandover();
      } catch (e) {
        toast('مقدرتش أجهز الملف — جرّب تاني', 'err');
      }
      btn.disabled = false;
    };
}

function renderStopped() {
  bare(`<div class="stopped">
    <h1 class="stopped-title">الحساب موقوف</h1>
    <p class="stopped-body">حساب <b>${esc(state.account ? state.account.name : '')}</b> موقوف من المدير. مش هينفع تبيع ولا تتزامن لحد ما يرجّعه.</p>
    <p class="hint">شغلك اللي على التليفون ده متسجل ومش متمسوح. أول ما المدير يرجّع الحساب، هيرجع لوحده.</p>
    <button class="primary" id="stopped-retry">جرّب تاني</button>
    <button class="ghost" id="stopped-out">تسجيل الخروج</button>
  </div>`);
  const again = $('#stopped-retry');
  if (again)
    again.onclick = async () => {
      const r = await syncNow({ force: true }).catch(() => null);
      await reload().catch(() => {});
      if (r && !r.error) {
        state.blockedByServer = false;
        await meta.set('blockedByServer', null).catch(() => {});
      }
      if (accountStopped()) return toast('لسه موقوف — كلّم المدير', 'err');
      location.hash = '#/home';
      route('#/home');
    };
  const out = $('#stopped-out');
  if (out)
    out.onclick = async () => {
      await setSession(null);
      state.account = null;
      location.hash = '#/login';
      route('#/login');
    };
}

function wipeSheets() {
  document.querySelectorAll('.sheet-back').forEach((e) => e.remove());
}

// A raw page, no chrome (used by the boot error and the centred screens).
function app(html) {
  wipeSheets();
  document.body.classList.add('no-nav');
  $('#app').innerHTML = html;
  bindDates($('#app'));
  window.scrollTo(0, 0);
}

// A centred screen without the bar or the nav: setup, join, login, recovery.
// It still says which screen it is at the foot, like every other one.
function bare(html, { label = true } = {}) {
  // A welcome is not a screen of the app: no screen name under it, because
  // «تسجيل الدخول» under a first-run page points at something that is not there.
  const name = label ? screenName() : '';
  // A locked app does not also carry the licence strip: the lock screen is the
  // whole message, and a strip above it saying what still works would contradict
  // it. Every other screen keeps the strip it had.
  // A screen that comes before the app is open — login, setup, join, invite —
  // carries no subscription strip. A phone nobody has signed in on sat on
  // «بنأكد الاشتراك مع السرفر…» for ever, which reads as a fault in an app that
  // was fine; there is nothing on that screen the strip could tell him to do.
  const where = String(location.hash || '').split('?')[0];
  const preSession = where === '' || where === '#' || /^#\/(login|setup|join|invite)$/.test(where);
  const strip =
    state.licence && state.licence.mode === 'locked' ? '' : preSession ? '' : licenceBanner(state.licence, { manager: isManager() });
  app(`<div class="screen center">${strip}${html}</div>`);
}

// The last line of every screen: who makes the app, and which build this phone
// is on. The number is the one thing that settles «is he looking at the fix or
// at yesterday's copy», so it is on the screen itself and not only in a menu.
function screenFoot() {
  const v = String(BUILD || '').replace(/^divebook-/, '');
  return `<div class="screen-foot"><span class="foot-brand">Octode</span><span class="foot-build" dir="ltr">${esc(v)}</span></div>`;
}

// A normal screen: top bar, content, bottom nav.
const SCREEN_NAMES = {
  '': 'تسجيل الدخول', login: 'تسجيل الدخول', setup: 'إعداد السنتر', join: 'دخول بكود',
  home: 'الرئيسية', new: 'تكت جديد', review: 'مراجعة جواز السفر', trip: 'بيانات الرحلة',
  booking: 'التكت', edit: 'تعديل تكت', list: 'الحجوزات', sheets: 'أوراق الرسابشن',
  reception: 'ورقة الرسابشن', close: 'تقفيل اليوم', mysales: 'مبيعاتي', manager: 'لوحة المدير',
  today: 'تكتات النهاردة', report: 'تقرير المبيعات', sellerreport: 'تقرير بائع', log: 'سجل الحركة',
  rank: 'ترتيب البائعين', owed: 'الباقي', search: 'دوّر على تكت', closes: 'سجل تقفيل الأيام',
  sellers: 'الحسابات', lists: 'القوائم', noshow: 'اللي مجاش', schedule: 'رحلات النهاردة',
  notify: 'إشعار CDWS', scan: 'مسح QR', excel: 'تصدير Excel', settings: 'الإعدادات',
  centreinfo: 'بيانات السنتر', backup: 'نسخة احتياطية', notifications: 'الإشعارات',
};

// The name of the screen he is standing on, from the address in the bar. It is
// the last line of every screen, so no page can be opened without saying what
// it is.
function screenName() {
  const path = String(location.hash || '').replace(/^#\/?/, '').split(/[/?]/)[0];
  return SCREEN_NAMES[path] || '';
}

function page(inner, { nav = true, active = '', back = null, action = null } = {}) {
  // Printing from the phone prints the screen he is on. Only the close screen
  // carries print rules of its own (app.css, body.print-close); every other
  // screen drops the class so nothing else changes.
  if (document.body && !(location.hash || '').startsWith('#/close')) document.body.classList.remove('print-close');
  wipeSheets();
  // A fresh screen starts untouched; whatever was half-typed on the old one is
  // gone with it, which is why a sync never redraws over a form in use.
  state.formTouched = false;
  document.body.classList.toggle('no-nav', !nav);
  // Redrawing the screen he is already on keeps his place. A sync redraws the
  // current screen when rows land, every fifteen seconds, and jumping to the
  // top mid-scroll made the list look like it scrolled itself.
  const here = location.hash || '#/home';
  const keepY = here === page.hash ? window.scrollY : 0;
  page.hash = here;
  // The subscription strip is a fact about the centre, not about the screen he
  // is on: it says its piece on the home screen and stays off the papers and
  // the forms, where it is in the way.
  // The home screen names itself in the nav under the thumb and carries the
  // brand in its own header: a screen-name line and a footer brand under the
  // last card were leftovers that read as a broken ending.
  // No screen-name line and no brand footer at the end of a screen: the nav
  // under the thumb already says which screen this is, and a label plus a
  // floating «Octode» under the last card read as a broken ending. Removed from
  // the shell, so it is gone on every screen at once.
  $('#app').innerHTML = `<div class="screen">${topbar({ back, action })}${active === 'home' ? licenceBanner(state.licence, { manager: isManager() }) : ''}${inner}${screenFoot()}</div>${nav ? bottomNav(active) : ''}`;
  // Every screen carries the dot when the phone is out of step; the state is
  // read after the paint so it can never show a stale answer.
  paintHealth();
  // A date field that was written straight into the markup gets the app's own
  // shell here, so it is the same control on every screen instead of the
  // browser's white box with its little calendar in the corner.
  upgradeDates($('#app'));
  // Every date field on the screen gets its dd/mm/yyyy echo wired here. The
  // native input keeps the value and draws nothing of its own (its text is
  // transparent), so without this a date he picks never appears.
  bindDates($('#app'));
  // A screen whose content is shorter than the phone fills it: the last block
  // sits at the foot of the page instead of leaving a void under it. Screens
  // that already run past the fold are untouched, so nothing scrolls differently.
  requestAnimationFrame(() => {
    const sc = document.querySelector('#app .screen');
    if (!sc) return;
    sc.classList.remove('fill');
    const navEl = document.querySelector('.bottom-nav, .tabbar, nav');
    const navH = navEl ? navEl.getBoundingClientRect().height : 0;
    const room = window.innerHeight - navH;
    if (sc.scrollHeight < room - 32) {
      // The bar floats over the content, so the fill stops above it: the last
      // block lands on the foot of the page, not under the bar.
      sc.style.minHeight = Math.max(0, room - 16) + 'px';
      sc.classList.add('fill');
    } else {
      sc.style.minHeight = '';
    }
  });
  measureNav();
  watchNav();
  paintStripSync();
  paintSync();
  // The screen is drawn in two steps on several pages — the frame first, its
  // cards a moment later — so putting the scroll back in the same tick lands on
  // a page that is still short and the browser clamps it to the top. It goes
  // back after the frame has laid out, and again a frame later for the cards.
  window.scrollTo(0, keepY);
  requestAnimationFrame(() => {
    window.scrollTo(0, keepY);
    requestAnimationFrame(() => window.scrollTo(0, keepY));
  });
}

// --- counts ---------------------------------------------------------------
// Every count in the interface is written here and nowhere else. One table
// holds the noun for each thing that gets counted, in both languages; one
// function decides which form a number takes and how the word is written. A
// screen asks for a count and never picks a noun form, a plural rule or a
// capital letter itself.
//
// Arabic counts the noun: 1 رحلة, 2 رحلتين, 3-10 رحلات, 11+ رحلة.
// English has two forms: 1 Trip, 2 Trips, 0 Trips, 11 Trips.
//
// Capitalisation, one rule for every screen: an English count noun is
// capitalised. It is a label wherever it appears — a stat card, a total line, a
// chip, a column header — and the same word never changes case between screens.
// One form per count, and the number agrees with the word: 1 «رحلة واحدة»,
// 2 «رحلتان», 3-10 «4 رحلات», 11+ «21 رحلة». The old table wrote «1 رحلات»,
// which nobody says.
// ar: the phrase a sentence reads («رحلة واحدة», «4 رحلات», «21 رحلة»).
// card: the word under a big numeral, which is always both numeral and noun:
// «1» over «رحلة», «2» over «رحلتان», «26» over «حجزاً». Never the number twice.
const COUNT_NOUNS = {
  booking: { ar: ['حجز واحد', 'حجزان', 'حجوزات', 'حجزاً'], card: ['حجز', 'حجزان', 'حجوزات', 'حجزاً'], en: ['Booking', 'Bookings'] },
  trip: { ar: ['رحلة واحدة', 'رحلتان', 'رحلات', 'رحلة'], card: ['رحلة', 'رحلتان', 'رحلات', 'رحلة'], en: ['Trip', 'Trips'] },
  guest: { ar: ['ضيف واحد', 'ضيفان', 'ضيوف', 'ضيفاً'], card: ['ضيف', 'ضيفان', 'ضيوف', 'ضيفاً'], en: ['Guest', 'Guests'] },
  room: { ar: ['غرفة واحدة', 'غرفتان', 'غرف', 'غرفة'], card: ['غرفة', 'غرفتان', 'غرف', 'غرفة'], en: ['Room', 'Rooms'] },
  boat: { ar: ['مركب واحد', 'مركبان', 'مراكب', 'مركباً'], card: ['مركب', 'مركبان', 'مراكب', 'مركباً'], en: ['Boat', 'Boats'] },
  day: { ar: ['يوم واحد', 'يومان', 'أيام', 'يوماً'], card: ['يوم', 'يومان', 'أيام', 'يوماً'], en: ['Day', 'Days'] },
  cancel: { ar: ['ملغي واحد', 'ملغيان', 'ملغي', 'ملغي'], card: ['ملغي', 'ملغيان', 'ملغي', 'ملغي'], en: ['Cancelled', 'Cancelled'] },
  // A ticket is what the day close counts, and a record is what a daily copy
  // holds. Both were written by hand in Arabic and by hand in English, and both
  // got the plural wrong: «Total — 1 tickets», «2 تذكرتان».
  ticket: { ar: ['تذكرة واحدة', 'تذكرتان', 'تذاكر', 'تذكرة'], card: ['تذكرة', 'تذكرتان', 'تذاكر', 'تذكرة'], en: ['ticket', 'tickets'] },
  record: { ar: ['سجل واحد', 'سجلان', 'سجلات', 'سجلاً'], card: ['سجل', 'سجلان', 'سجلات', 'سجلاً'], en: ['record', 'records'] },
  entry: { ar: ['موعد واحد', 'موعدان', 'مواعيد', 'موعداً'], card: ['موعد', 'موعدان', 'مواعيد', 'موعداً'], en: ['date on the schedule', 'dates on the schedule'] },
  noshow: { ar: ['مجاش واحد', 'مجاش اتنين', 'مجاش', 'مجاش'], card: ['مجاش', 'مجاش', 'مجاش', 'مجاش'], en: ['No-show', 'No-shows'] }
};

// The noun alone, for a label that already prints the number beside it: a stat
// card must not say the number twice.
function countNoun(n, kind) {
  const forms = COUNT_NOUNS[kind];
  if (!forms) throw new Error('no count noun for: ' + kind);
  const v = Math.abs(Number(n) || 0);
  if (getLang() === 'en') return v === 1 ? forms.en[0] : forms.en[1];
  if (v === 1) return forms.ar[0];
  if (v === 2) return forms.ar[1];
  if (v >= 3 && v <= 10) return forms.ar[2];
  return forms.ar[3];
}

// The number and its noun together: "2 حجزين" / "2 Bookings".
function countPhrase(n, kind) {
  const v = Math.abs(Number(n) || 0);
  const forms = COUNT_NOUNS[kind];
  if (!forms) throw new Error('no count noun for: ' + kind);
  if (getLang() === 'en') return `${v} ${v === 1 ? forms.en[0] : forms.en[1]}`;
  // One and two are written without a numeral: «رحلة واحدة», «رحلتان».
  // Zero takes the singular: «0 حجز», never «0 حجزاً».
  if (v === 0) return `0 ${forms.card[0]}`;
  if (v === 1) return forms.ar[0];
  if (v === 2) return forms.ar[1];
  if (v >= 3 && v <= 10) return `${v} ${forms.ar[2]}`;
  return `${v} ${forms.ar[3]}`;
}

// A stat card is a big figure with a word under it. When the phrase already
// carries its number («4 حجوزات», «21 رحلة») the figure is split out; when it
// does not («رحلة واحدة», «رحلتان») the phrase is the figure and there is no
// second line, because «1 رحلة واحدة» says the number twice.
// Every count card has the same shape: the numeral large, its word small under
// it, both always — so a card that reads «1» is the same card as one that reads
// «26», and neither turns into a sentence in the numeral's slot.
function statCard(n, kind, opts) {
  const v = Math.abs(Number(n) || 0);
  const forms = COUNT_NOUNS[kind];
  if (!forms) throw new Error('no count noun for: ' + kind);
  // Every card carries its own «؟», pinned inside the card and out of the
  // label's row: a marker that sits in the line drags the word off the card's
  // centre, and the number above it then looks misplaced. The marker explains
  // the word in one line and takes no space from it.
  // A card can say no to the marker: on the home the three figures are labels
  // the manager reads at a glance, and a marker that opens nothing (or opens
  // somewhere else on the screen) is worse than no marker at all.
  const mark = opts && opts.noMark ? '' : qmark(kind);
  // A count reads like a money figure: grouped from a thousand up, so «1,240
  // ضيف» is read as twelve hundred, not as a wall of digits.
  const shown = v >= 1000 ? v.toLocaleString('en-US') : String(v);
  if (getLang() === 'en') return `${mark}<b>${shown}</b><span>${esc(v === 1 ? forms.en[0] : forms.en[1])}</span>`;
  // This card prints the digit itself, so the word beside it must be one that
  // takes a digit in front: «2 رحلة», never «2 رحلتان», which says two twice.
  const f = forms.card;
  const noun = v >= 3 && v <= 10 ? f[2] : f[0];
  return `${mark}<b>${shown}</b><span>${esc(noun)}</span>`;
}

// Who counts as a seller, for every screen that picks one: a seller account, an
// assistant account (he sells too), and a name that only exists on an old
// ticket, kept so those sales stay reachable and marked as removed. One list for
// the close, تقرير مبيعات and تقرير البائعين, or a name is pickable on one screen
// and missing on the next.
function sellerChoices() {
  const map = new Map();
  for (const a of state.accounts) {
    if (a.role === 'seller' || a.role === 'assistant' || a.role === 'manager') map.set(a.id, a.name || '—');
  }
  for (const b of state.bookings) {
    if (b.sellerId && !map.has(b.sellerId)) map.set(b.sellerId, (b.sellerName || b.sellerId) + ' (محذوف)');
  }
  return [...map.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// How many sheets of one kind came out, in the words the staffer reads:
// «إشعاران» and «قائمتان» for two, never «2 إشعار».
function packCount(n, kind) {
  const v = Math.abs(Number(n) || 0);
  if (kind === 'notice') {
    if (v === 0) return 'مفيش إشعار';
    return v === 1 ? 'إشعار واحد' : v === 2 ? 'إشعاران' : v <= 10 ? `${v} إشعارات` : `${v} إشعار`;
  }
  if (v === 0) return 'مفيش قائمة';
  return v === 1 ? 'قائمة واحدة' : v === 2 ? 'قائمتان' : v <= 10 ? `${v} قوائم` : `${v} قائمة`;
}

// The two words that carry a count in a line of its own. They sit beside the
// nouns so that a line with a count in it is written in one place too, and not
// half in Arabic and half in English.
const COUNT_WORDS = {
  inDate: { ar: 'في', en: 'on' },
  onBoat: { ar: 'على', en: 'on' },
  today: { ar: 'النهاردة', en: 'today' },
};
const countWord = (k) => COUNT_WORDS[k][getLang()];

// Arabic counts a noun four ways, not two: one, two, three to ten, and eleven
// and up. «3 تذكرة» reads as broken Arabic on a printed sheet; «3 تذاكر» is the
// form. Every count written on a screen or a paper asks this instead.
const arPlural = (n, [one, two, few, many]) => {
  const v = Math.abs(Number(n) || 0);
  if (v === 1) return one;
  if (v === 2) return two;
  if (v >= 3 && v <= 10) return few;
  return many;
};

// The comma between two Arabic words is Arabic; between two English words it is
// not. Every list built in the interface asks this instead of hard-coding one.
// --- الإشعارات -----------------------------------------------------------
//
// What happened while he was not looking: a ticket written, a ticket cancelled,
// a price the seller asked him to change. It is built from the bookings already
// on the phone, so it works on a boat with no signal and needs nothing from a
// server. «Read» is one timestamp per account: everything written before it has
// been seen, everything after it is the badge.
let notifSeen = 0;

function notifSeenKey() {
  return `notifSeen:${state.account ? state.account.id : ''}`;
}

// What the ticket was sold for. The price a manager edits later is today's
// price, not the sale: a €35 ticket raised to €70 must not be announced as a
// €70 sale. The sale price is the working the trip's prices made at booking
// time, and a booking written with the price typed by hand keeps its own.
function salePriceOf(b) {
  if (!b) return 0;
  const typed = Math.round(Number(b.price || 0) * 100) / 100;
  if (b.priceAuto === false) return typed;
  const split = partySplit(b);
  const worked = Math.round(
    (split.adults * Number(b.priceAdult || 0) + split.children * Number(b.priceChild == null ? b.priceAdult : b.priceChild || 0)) * 100,
  ) / 100;
  return worked > 0 ? worked : typed;
}

function notifItems() {
  const out = [];
  const who = (b) => `${b.firstName || ''} ${b.lastName || ''}`.trim() || '—';
  // A seller sees what happened to his own tickets and nothing of anybody
  // else's: the rows carry money, and another seller's takings are not his to
  // read. The manager and his assistant see the whole centre.
  const all = isManager() || isAssistant();
  for (const b of state.bookings || []) {
    if (!all && (!state.account || b.sellerId !== state.account.id)) continue;
    if (b.createdAt) {
      out.push({
        at: b.createdAt,
        when: b.createdAt,
        kind: 'new',
        id: b.id,
        title: 'حجز جديد',
        sub: `${who(b)} · ${b.tripName || '—'} · ${money(salePriceOf(b), b.currency)}`,
      });
    }
    if (b.cancelled && b.cancelled.at) {
      out.push({
        at: b.cancelled.at,
        when: b.cancelled.at,
        kind: 'cancel',
        id: b.id,
        title: 'إلغاء حجز',
        sub: `${who(b)} · ${b.tripName || '—'}${b.cancelled.byName ? ` · ${b.cancelled.byName}` : ''}`,
      });
    }
    // A seller's cancel request is a decision waiting on the manager, and it was
    // invisible: the bell showed a new booking and an approved cancellation, so a
    // guest stood at the desk while the request sat in a list nobody opened.
    if (b.cancelAsk && b.cancelAsk.at && !b.cancelled) {
      out.push({
        at: b.cancelAsk.at,
        when: b.cancelAsk.at,
        kind: 'cancelask',
        id: b.id,
        title: 'طلب إلغاء — محتاج قرارك',
        sub: `${who(b)} · ${b.tripName || '—'} · ${money(b.price, b.currency)}${
          b.cancelAsk.byName ? ` · من ${b.cancelAsk.byName}` : ''
        }`,
      });
    }
    if (b.priceAsk && b.priceAsk.at && !b.cancelled) {
      out.push({
        at: b.priceAsk.at,
        when: b.priceAsk.at,
        kind: 'price',
        id: b.id,
        title: 'طلب تعديل سعر',
        sub: `${who(b)} · ${money(b.priceAsk.price, b.currency)} · ${b.priceAsk.reason || ''}`,
      });
    }
  }
  return out.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

function notifNewCount() {
  return notifItems().filter((n) => new Date(n.at).getTime() > notifSeen).length;
}

function notifBell() {
  const n = notifNewCount();
  return `<button class="round-btn bell" data-go="#/notifications" aria-label="الإشعارات">${icon('bell') || '🔔'}${
    n ? `<span class="bell-badge">${n > 99 ? '99+' : n}</span>` : ''
  }</button>`;
}

async function markNotificationsSeen() {
  notifSeen = Date.now();
  await meta.set(notifSeenKey(), notifSeen).catch(() => {});
  const b = document.querySelector('.bell-badge');
  if (b) b.remove();
}

function renderNotifications() {
  if (!state.account) return renderLogin();
  const items = notifItems().slice(0, 200);
  page(
    `<h2 class="section">الإشعارات</h2>
    <div class="card notif-list">
      ${
        items.length
          ? items
              .map(
                (n) => `<a class="notif-row" href="#/booking/${esc(n.id)}">
                  <span class="notif-dot ${esc(n.kind)}"></span>
                  <span class="notif-main">
                    <span class="notif-title">${esc(t(n.title))}</span>
                    <span class="notif-sub" dir="auto">${esc(n.sub)}</span>
                  </span>
                  <span class="notif-when" dir="ltr">${esc(fmtTime(new Date(n.when)) || '')}</span>
                </a>`,
              )
              .join('')
          : '<div class="empty">مفيش إشعارات</div>'
      }
    </div>`,
    { active: 'home', back: '#/home' },
  );
  // Opening the list is reading it: the badge goes, the rows stay.
  markNotificationsSeen();
}

function listSep() {
  return getLang() === 'en' ? ', ' : '، ';
}

function centreSub() {
  // The centre's own name and nothing else. A centre that has not written its
  // name yet has no name: the app never stands in for it with its own.
  return String(state.centre.name || '').trim();
}

// --- the red dot ---------------------------------------------------------
//
// One sign at the top of every screen that this phone is not in step with the
// server. It is fed by real state, never by a counter: it is ON when the last
// sync attempt failed (a rejected request, a 4xx, no answer at all), or when
// rows this phone wrote are still not on the server ten minutes later. It goes
// OFF on the first sync that succeeds with nothing left waiting — nothing to
// dismiss, nothing to acknowledge.
const HEALTH_WAIT_MS = 10 * 60 * 1000;

async function healthState() {
  // The failure is read from what the sync client itself recorded, not from a
  // label on a screen: sync.js writes the error on a failed attempt and clears
  // it on a good one, so this is the same fact the phone acts on.
  const lastErr = await meta.get('lastSyncError').catch(() => null);
  const syncFailed = !!lastErr;
  let waiting = 0;
  let oldest = 0;
  try {
    const rows = await store.dirty();
    waiting = (rows || []).length;
    for (const r of rows || []) {
      const t = new Date(String(r.updatedAt || '')).getTime();
      if (Number.isFinite(t) && (!oldest || t < oldest)) oldest = t;
    }
  } catch (e) {
    /* the queue is unreadable: say nothing rather than cry wolf */
  }
  const stuck = waiting > 0 && oldest > 0 && Date.now() - oldest > HEALTH_WAIT_MS;
  return { bad: syncFailed || stuck, syncFailed, waiting, stuck };
}

// Painted into the bar of the screen that is already on the phone, so a failure
// that happens while he is looking at a screen shows up on that screen.
async function paintHealth() {
  // One red dot, and it is the one on the top strip: he asked for the dot at the
  // top of the screen and no second one lower down. A phone that still carries
  // the old copy of it has that copy taken off here.
  const stray = document.getElementById('health-dot');
  if (stray) stray.remove();
}

// Where a child screen returns to: the screen it was opened from, and only
// when that is a real screen of the app. A settings entry opened from settings
// goes back to settings, the same entry opened from the manager hub goes back
// there, and a cold start on the child falls back to the parent it names.
function parentBack(fallback) {
  const prev = state.prevRoute || '';
  if (!prev || prev === location.hash) return fallback;
  if (/^#\/(login|setup|join|invite)/.test(prev)) return fallback;
  return prev;
}

// A field aligns by its own content: Latin to the left, Arabic to the right,
// wherever it sits in the app. dir="auto" is the browser's own way to do that,
// so every text field that has not been given a direction of its own gets one,
// including the ones a sheet builds after the screen is drawn.
function alignInputs(root) {
  const scope = root && root.querySelectorAll ? root : document;
  scope.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([dir]), textarea:not([dir])').forEach((el) => {
    el.setAttribute('dir', 'auto');
  });
}

function topbar({ back = null, action = null } = {}) {
  const side = back
    ? `<button class="round-btn" data-back="${esc(back)}" aria-label="رجوع">${icon('arrow')}</button>`
    : action
      ? `<button class="round-btn" data-go="${esc(action.go)}" aria-label="${esc(action.label || '')}">${action.icon}</button>`
      : '<span class="round-btn blank"></span>';
  return `<header class="topbar">
    <div class="brand">
      ${brandLogo()}
      <div class="brand-name">${
        state.centre && state.centre.name
          ? esc(state.centre.name)
          : `<span class="brand-name-empty">${esc(t('اسم السنتر'))}</span>`
      }</div>
    </div>
    <div class="top-actions">${state.account ? notifBell() : ''}${side}</div>
  </header>`;
}

// The first letter of the centre's own name, in its own script — the mark the
// papers already use when a centre has uploaded no logo.
function centreMonogram() {
  const name = String((state.centre && state.centre.name) || '').trim();
  const letter = (name.match(/[\p{L}\p{N}]/u) || [''])[0];
  return letter;
}

// The top bar's mark: the centre's own logo when it has one, its own initial
// when it has not, and never another centre's. A logo that will not load falls
// back to the initial too (see watchBrokenLogos): a broken-image box in the
// header of a working app reads as a fault, and the name is already beside it,
// so the image carries no alt text of its own.
function brandLogo() {
  const own = String((state.centre && state.centre.logo) || '').trim();
  const letter = centreMonogram();
  const mono = letter ? `<span class="brand-mono" aria-hidden="true">${esc(letter)}</span>` : '';
  if (!own) return letter ? `<span class="brand-mark no-logo">${mono}</span>` : '';
  return `<span class="brand-mark"><img class="brand-logo" src="${esc(own)}" alt="">${mono}</span>`;
}

// A logo that does not load is not drawn at all. Screen headers and the printed
// sheets both put their image here, so one listener covers both: the header
// shows the centre's initial, and a paper swaps the image for the monogram the
// paper builder already knows how to print.
function watchBrokenLogos() {
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      if (img.classList.contains('brand-logo')) {
        const mark = img.closest('.brand-mark');
        if (mark) mark.classList.add('logo-failed');
        return;
      }
      if (img.classList.contains('doc-logo') || img.classList.contains('lock-logo')) {
        const letter = img.getAttribute('data-mono') || '';
        if (!letter) {
          img.style.display = 'none';
          return;
        }
        const span = document.createElement('span');
        span.className = img.classList.contains('doc-logo') ? 'doc-logo doc-mono' : 'lock-logo lock-mono';
        span.setAttribute('aria-hidden', 'true');
        const b = document.createElement('b');
        b.textContent = letter;
        span.appendChild(b);
        img.replaceWith(span);
      }
    },
    true
  );
}

// The bottom bar keeps its three slots; the middle one is the role's main job.
function bottomNav(active = '') {
  const primary = isSeller()
    ? { key: 'new', go: '#/new', icon: icon('scan'), label: 'مسح جواز السفر' }
    : isAssistant()
      ? { key: 'reception', go: '#/reception', icon: icon('doc'), label: 'ورقة الرسابشن' }
      : { key: 'manager', go: '#/manager', icon: icon('chart'), label: 'التقارير' };
  const item = (key, go, icon, label, cls = '') =>
    `<button class="nav-item ${cls} ${active === key ? 'on' : ''}" data-go="${go}">
      <span class="nav-ic">${icon}</span><span class="nav-lb">${label}</span>
    </button>`;
  return `<nav class="bottom-nav">
    ${item('home', '#/home', icon('home'), 'الرئيسية')}
    ${item(primary.key, primary.go, primary.icon, primary.label, 'cam')}
    ${item('list', '#/list', icon('list'), 'الحجوزات')}
  </nav>`;
}

document.addEventListener('click', (e) => {
  // A two-button choice writes the hidden field beside it: the same control the
  // guest type and the dive/snorkel pair use, so gender is not a native
  // dropdown that reads «— / M / F» in the middle of an Arabic form.
  const sexBtn = e.target.closest('[data-sex]');
  if (sexBtn) {
    const wrap = sexBtn.closest('[data-sexseg]');
    if (wrap) {
      for (const x of wrap.querySelectorAll('[data-sex]')) x.classList.toggle('on', x === sexBtn);
      const hid = wrap.parentElement.querySelector('input[name="sex"], [data-f="sex"]');
      if (hid) hid.value = sexBtn.dataset.sex;
    }
    return;
  }
  const b = e.target.closest('[data-back]');
  if (b) {
    location.hash = b.dataset.back;
    return;
  }
  // The ratings list's boat filter: one chip per boat, one for all of them.
  const rtb = e.target.closest('[data-rtboat]');
  if (rtb) {
    state.ratingsBoat = rtb.dataset.rtboat || '';
    if (location.hash.startsWith('#/ratings')) renderRatings();
    return;
  }
  const go = e.target.closest('[data-go]');
  if (go) location.hash = go.dataset.go;
});

// --- setup / join / login ---------------------------------------------

// The link the owner sent, opened by the manager's phone. It carries a token
// and nothing else: the centre's key is made here, at setup, and never travels
// back, so nothing in the link can open a centre's records. All the token can
// do is reserve the licence the owner already set.
async function renderInvite(token) {
  if (await meta.get('centreKey')) {
    bare(`${brandMark()}${brandCentre()}
      <p class="muted">التطبيق ده عليه سنتر خلاص.</p>
      <div class="card"><p>لو انت مدير سنتر تاني، افتح اللينك على تليفون تاني. ولو ده سنترك وعايز تدخل، ادخل عادي.</p></div>
      <button class="primary" data-go="#/login">ادخل</button>`);
    return;
  }
  bare(`${brandMark()}${brandCentre()}<p class="muted">بنجيب بيانات اللينك…</p>`);
  const info = await inviteInfo(token);
  const retry = `<button class="primary" data-go="#/invite/${esc(token)}">جرّب تاني</button>`;
  if (!info || !info.ok) {
    // A build with no licence server in it is not a phone with no signal, and
    // saying «no net» would send the manager to look at his router. The links
    // are switched off in this build until the service can issue them.
    if (info && info.error === 'off') {
      bare(`${inviteMark(info.logo)}${brandCentre()}
        <p class="muted">اللينكات مش شغالة في النسخة دي لسه.</p>
        <div class="card"><p>الاشتراكات بتتفتح من عند صاحب التطبيق لما يفعّلها. لحد ساعتها، لو عندك كود السنتر ادخل بيه.</p></div>
        <button class="ghost" data-go="#/join">عندي كود السنتر</button>`);
      return;
    }
    const offline = !info || info.error === 'offline';
    bare(`${inviteMark(info.logo)}${brandCentre()}
      <p class="muted">${offline ? 'مفيش نت — اللينك محتاج نت عشان يتأكد.' : 'اللينك ده مش معروف. اطلب من صاحب التطبيق لينك جديد.'}</p>
      ${offline ? retry : ''}
      <button class="ghost" data-go="#/join">عندي كود السنتر — جهاز تاني</button>`);
    return;
  }
  if (info.used) {
    bare(`${inviteMark(info.logo)}${brandCentre()}
      <p class="muted">اللينك ده اتفتح خلاص.</p>
      <div class="card"><p>اللينك بيفتح مرة واحدة بس. لو انت المدير وعندك كود السنتر، ادخل بيه من «عندي كود السنتر». ولو اللينك ضاع منك، اطلب من صاحب التطبيق لينك جديد.</p></div>
      ${ownerCallHtml('primary')}
      <button class="ghost" data-go="#/join">عندي كود السنتر</button>`);
    return;
  }
  if (info.expired) {
    bare(`${inviteMark(info.logo)}${brandCentre()}
      <p class="muted">اللينك ده انتهى.</p>
      <div class="card"><p>اللينك بيفضل شغال ٧ أيام من يوم ما اتعمل. اطلب من صاحب التطبيق لينك جديد.</p></div>
      ${ownerCallHtml('primary')}
      <button class="ghost" data-go="#/join">عندي كود السنتر — جهاز تاني</button>`);
    return;
  }
  await meta.set('inviteToken', token);
  await meta.set('invite', { name: info.name || '', phone: info.phone || '', paidUntil: info.paidUntil || '' });
  const enInv = getLang() === 'en';
  bare(`${inviteMark(info.logo)}${brandCentre()}
    <div class="card">
      <b>${enInv
        ? (info.name ? `Centre «${esc(info.name)}» is open on this phone` : 'Your centre is open on this phone')
        : (info.name ? `اتفتحلك سنتر «${esc(info.name)}»` : 'اتفتحلك سنترك')}</b>
      ${info.paidUntil ? `<div class="muted">${enInv ? 'Subscription until' : 'الاشتراك لحد'} ${esc(fmtDate(info.paidUntil))}</div>` : ''}
      <p class="muted">${
        enInv
          ? 'Next: the centre name and phone are already here, and you type your own name and PIN. After that you will find the centre code and the recovery code.'
          : 'الخطوة الجاية: اسم السنتر والتليفون موجودين، وانت تكتب اسمك والرقم السري. وبعدها هتلاقي كود السنتر وكود الاسترجاع.'
      }</p>
    </div>
    <button class="primary" data-go="#/setup">${enInv ? 'Start' : 'يلا نبدأ'}</button>`);
}

async function renderSetup() {
  // A centre born in the admin arrives with its name and phone already known:
  // the link carried a token, the server answered with the shop's name, and the
  // manager only has to write his own name and PIN.
  const invite = (await meta.get('invite')) || null;
  // A centre is created only from an invite he issued. Without one this screen
  // does not exist, whatever address is typed: the front door is the centre code.
  const inviteToken = await meta.get('inviteToken').catch(() => null);
  // A centre the owner created in his panel arrives here with no invite token:
  // its licence is already written against the code the manager typed. The
  // invite object is the proof that setup may run; the token is only what
  // claims a licence that does not exist yet.
  if (!invite) return renderJoin();
  bare(`${brandMark()}
    <div class="lang-pill" id="setup-lang">
      <button type="button" data-lang="en" class="${getLang() === 'en' ? 'on' : ''}">English</button>
      <button type="button" data-lang="ar" class="${getLang() === 'ar' ? 'on' : ''}">عربي</button>
    </div>
    ${brandCentre()}
    ${invite && invite.name ? `<div class="card"><b>اتفتحلك سنتر «${esc(invite.name)}»</b>${invite.paidUntil ? `<div class="muted">الاشتراك لحد ${esc(fmtDate(invite.paidUntil))}</div>` : ''}</div>` : ''}
    <p class="muted">أول تشغيل على هذا الجهاز. اعمل حساب المدير الأول.</p>
    <form id="setup-form" class="card form" novalidate style="width:100%;text-align:start">
      <label>اسم السنتر<input name="centre" required value="${esc(invite ? invite.name : '')}" placeholder="اسم سنترك" autocomplete="organization"></label>
      <label>رقم التليفون (يظهر على التكت)<input name="phone" inputmode="tel" dir="ltr" style="text-align:left" value="${esc(invite ? invite.phone : '')}" placeholder="+20 12 1234 5678"></label>
      <label>لوجو السنتر (اختياري — بيظهر على التكت)
        <span class="file-shell">
          <input type="file" name="logo" class="file-native" accept="image/*">
          <span class="file-face">
            <span class="file-btn">${esc(t('اختار صورة'))}</span>
            <span class="file-name" id="setup-logo-name">${esc(t('مفيش صورة مختارة'))}</span>
          </span>
        </span>
      </label>
      <label>عملة البيع
        <select name="currency">
          <option value="EUR">€</option>
          <option value="USD">$</option>
          <option value="EGP">ج.م</option>
          <option value="GBP">£</option>
        </select>
      </label>
      <label>اسم المدير<input name="mname" required placeholder="اسمك"></label>
      <label>رقم سري للمدير (4 أرقام)<input name="mpin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" data-pin-field required></label>
      <button class="primary" type="submit">ابدأ</button>
    </form>
    <button class="ghost" data-go="#/join">عندي كود السنتر — جهاز تاني</button>`);
  // The same pair the sign-in screen carries, wired the same way: the screen is
  // redrawn in the language picked, and the choice is kept for the next open.
  const setupLang = $('#setup-lang');
  if (setupLang)
    setupLang.onclick = (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b || b.dataset.lang === getLang()) return;
      setLang(b.dataset.lang);
      renderSetup();
      meta.set('lang', b.dataset.lang).catch(() => null);
    };
  // The picker shows the chosen file's name, the way the centre screen does.
  const logoIn = document.querySelector('#setup-form input[name=logo]');
  const logoName = $('#setup-logo-name');
  if (logoIn && logoName)
    logoIn.addEventListener('change', () => {
      const f = logoIn.files && logoIn.files[0];
      logoName.textContent = f ? f.name : t('مفيش صورة مختارة');
    });
  $('#setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (!isPin(f.get('mpin'))) {
      toast(t2('الرقم السري 4 أرقام بالظبط', 'The PIN is exactly 4 digits'), 'err');
      return;
    }
    // The name goes on every ticket and every sheet. A centre that starts
    // without one prints blank paper, so setup does not go on without it.
    if (String(f.get('phone') || '').trim() && !phoneLooksReal(f.get('phone'))) {
      toast(PHONE_HELP, 'err');
      const el = e.target.querySelector('[name="phone"]');
      if (el) el.focus();
      return;
    }
    if (!String(f.get('centre') || '').trim()) {
      toast('اكتب اسم السنتر — هو اللي بيطبع على التكت', 'err');
      const el = e.target.querySelector('[name="centre"]');
      if (el) el.focus();
      return;
    }
    // A centre opened with the owner's code already has an identity, and its
    // licence is written against it: setup uses that key rather than making a
    // new one, so the phone and the licence row are the same centre.
    const centreKey = (await meta.get('pendingCentreKey').catch(() => null)) || randomB64(20);
    await meta.set('pendingCentreKey', null);
    // A phone that already holds another centre keeps it: setup switches the
    // same way a typed code does, so the centre it came from is not thrown away.
    const heldKey = await meta.get('centreKey').catch(() => null);
    if (heldKey && (await centreHash(heldKey).catch(() => '')) !== (await centreHash(centreKey).catch(() => ''))) {
      await switchCentreTo(centreKey);
    } else {
      await meta.set('centreKey', centreKey);
      await setCentreKey(centreKey);
    }
    state.centre = { name: f.get('centre'), phone: f.get('phone'), currency: f.get('currency') };
    const logoFile = f.get('logo');
    if (logoFile && logoFile.size) {
      state.centre.logo = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(logoFile);
      });
    }
    await meta.set('centre', state.centre);
    await store.put('centre', state.centre, 'centre');
    // The invite is claimed here, with the id this phone just derived from its
    // own key: the licence lands on a centre the owner never saw the id of.
    // A failure never stops setup. It says what happened and leaves the centre
    // on its trial; the owner can licence it from the reported list.
    const inviteToken = await meta.get('inviteToken');
    if (inviteToken) {
      const claimed = await claimInvite(inviteToken, state.centre);
      if (claimed && claimed.ok) {
        await meta.set('inviteToken', '');
        await meta.set('invite', null);
        toast(`الاشتراك اتسجل — لحد ${fmtDate(claimed.paidUntil)}`);
      } else if (claimed && claimed.error === 'used') {
        toast('اللينك ده كان اتفتح خلاص — كلم صاحب التطبيق', 'err');
      } else if (claimed && claimed.error === 'expired') {
        toast('اللينك ده انتهى — كلم صاحب التطبيق', 'err');
      } else {
        toast('الاشتراك لسه ما اتسجلش — هيحاول تاني لما النت يرجع', 'err');
      }
    }
    // The manager's own recovery code, separate from the centre code the
    // sellers use to join. It is the only way back if he forgets his PIN.
    if (!(await meta.get('recoverySecret'))) await meta.set('recoverySecret', randomB64(24));
    const pin = await newPinRecord(String(f.get('mpin')));
    const mgrId = uid();
    const mgrKey = await deriveAccountKey(centreKey, mgrId, String(f.get('mpin'))).catch(() => null);
    freshManager = mgrKey ? { id: mgrId, key: mgrKey, name: String(f.get('mname') || '') } : null;
    await store.put('account', { name: f.get('mname'), role: 'manager', active: true, createdAt: new Date().toISOString(), pinv: await pinVerifier(mgrId, String(f.get('mpin'))), ...pin }, mgrId);
    await seedLists();
    await reload();
    // The centre now knows its own code, so this is the first moment the licence
    // question can be asked about the right centre. Asked here, the strip never
    // sits on «بنأكد الاشتراك» for a centre that is paid and online.
    licenceTickNow().catch(() => null);
    renderRecovery(centreKey, await meta.get('recoverySecret'));
  });
}

// The two codes are shown once and never again, and the second one is the only
// way back into the manager account if the PIN is forgotten. So the screen does
// not let him past on a tap: each code has to be copied or ticked, and the way
// on stays shut until both are. A man on a boat who taps through this without
// reading loses the account, and no screen after this one can give it back.
// The manager this phone has just created, with the key his session needs.
// Setup ends on the recovery codes, and from there he goes into his own centre.
let freshManager = null;

function renderRecovery(centreKey, recoverySecret) {
  const code = displayCode(centreKey);
  bare(`<h1 class="brand">${esc(t('الأكواد بتاعتك'))}</h1>
    <p class="muted">${esc(t('كود السنتر بيفتح نفس البيانات على تليفون تاني. كود استرجاع المدير هو اللي بيرجّع حساب المدير لو نسي الرقم السري — محدش غيرك يعرفه.'))}</p>
    <div class="warn">${esc(t('الكودين دول بيظهروا مرة واحدة بس ومش هيظهروا تاني — انسخهم أو صوّرهم قبل ما تكمّل.'))}</div>
    <div class="recovery-code">${codeHtml(code)}</div>
    <button class="primary" id="copy-code">${esc(t('انسخ كود السنتر'))}</button>
    <label class="check"><input type="checkbox" id="ok-code"><span>${esc(t('حفظت كود السنتر'))}</span></label>
    ${
      recoverySecret
        ? `<div class="recovery-code" dir="ltr" style="font-size:15px">${esc(recoverySecret)}</div>
           <button class="ghost" id="copy-rec">${esc(t('انسخ كود استرجاع المدير'))}</button>
           <label class="check"><input type="checkbox" id="ok-rec"><span>${esc(t('حفظت كود استرجاع المدير'))}</span></label>`
        : ''
    }
    <button class="ghost" id="to-login" disabled>${esc(t('تمام، كمّل'))}</button>`);
  const go = $('#to-login');
  const okCode = $('#ok-code');
  const okRec = $('#ok-rec');
  const gate = () => {
    const ready = okCode && okCode.checked && (!recoverySecret || (okRec && okRec.checked));
    if (go) go.disabled = !ready;
  };
  if (okCode) okCode.onchange = gate;
  if (okRec) okRec.onchange = gate;
  gate();
  const rec = $('#copy-rec');
  if (rec)
    rec.onclick = async () => {
      try {
        await navigator.clipboard.writeText(recoverySecret);
        if (okRec) okRec.checked = true;
        gate();
        toast('اتنسخ');
      } catch (e) {
        toast('انسخه باليد', 'warn');
      }
    };
  $('#copy-code').onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      if (okCode) okCode.checked = true;
      gate();
      toast('تم النسخ');
    } catch (e) {
      toast('انسخه باليد', 'warn');
    }
  };
  go.onclick = async () => {
    if (go.disabled) return;
    // The man who just wrote this centre's first account is already known to
    // this phone: sending him to the name list and asking for the PIN he typed
    // a moment ago reads as if the setup had failed.
    if (freshManager) {
      const fresh = freshManager;
      freshManager = null;
      try {
        setSession({ accountId: fresh.id, accountKey: fresh.key });
        await meta.set('lastAccount', fresh.id).catch(() => null);
        state.account = (state.accounts || []).find((a) => a && a.id === fresh.id) || { id: fresh.id, name: fresh.name, role: 'manager', active: true };
        location.hash = '#/home';
        route('#/home');
        return;
      } catch (e) {
        /* the name list is still there if anything above fails */
      }
    }
    location.hash = '#/login';
  };
}

// A phone can hold more than one centre, one at a time. The key is the centre:
// its rows are encrypted with it and the sync id is derived from it, so the
// centre leaving the screen is written down whole on this phone and the centre
// arriving is put back from its own copy — never a merge, never a delete.
// Switching back brings the first centre's lists, tickets and accounts back
// exactly, even with no network.
async function switchCentreTo(newKey) {
  const currentKey = await meta.get('centreKey').catch(() => null);
  // Who was signed in, and under which centre: the session belongs to a person,
  // not to the phone, and it must not walk into the next centre with him.
  const prev = state.account || null;
  const leavingSession = await meta.get('session').catch(() => null);
  const newHash = await centreHash(newKey);
  const oldHash = currentKey ? await centreHash(currentKey).catch(() => null) : null;
  const known = (await meta.get('centres').catch(() => null)) || {};
  const same = !!oldHash && oldHash === newHash;
  if (!same && currentKey) {
    // The centre that is leaving: its rows, its cursor and its name, kept under
    // its own key. This is the step that used to be missing, and the reason a
    // phone that joined a second centre could not get its first one back.
    const centreRec = await store.get('centre').catch(() => null);
    const leavingName = (centreRec && centreRec.name) || (state.centre && state.centre.name) || '';
    const rows = await snapshotRecords().catch(() => []);
    const lastSeq = Number((await meta.get('lastSeq').catch(() => 0)) || 0) || 0;
    await centreArchive
      .save(oldHash, { key: currentKey, name: leavingName, records: rows, lastSeq, savedAt: new Date().toISOString() })
      .catch(() => null);
    known[oldHash] = { name: leavingName, key: currentKey, savedAt: new Date().toISOString() };
    await meta.set('centres', known).catch(() => null);
    // The sign-in that centre had is kept for that centre alone. A manager who
    // comes back to his own centre is not asked again; anybody else, and any
    // phone that never held that manager's session, is asked for the PIN.
    if (leavingSession && leavingSession.accountId && leavingSession.accountKey) {
      const sessions = (await meta.get('sessions').catch(() => null)) || {};
      sessions[oldHash] = {
        accountId: leavingSession.accountId,
        accountKey: leavingSession.accountKey,
        name: (prev && prev.name) || '',
        role: (prev && prev.role) || '',
        at: new Date().toISOString(),
      };
      await meta.set('sessions', sessions).catch(() => null);
    }
  }
  const back = same ? null : await centreArchive.load(newHash).catch(() => null);
  const sessionsNow = (await meta.get('sessions').catch(() => null)) || {};
  const remembered = same ? null : sessionsNow[newHash] || null;
  await clearRecords().catch(() => null);
  await setCentreKey(newKey);
  await meta.set('centreKey', newKey);
  await meta.set('session', null).catch(() => null);
  // The session ends here, in memory as well as on disk. It used to end on
  // disk only, so the person who was signed in at the centre he left was still
  // signed in on the next screen — one centre's manager walking into another
  // centre's home without a PIN.
  setSession(null);
  state.account = null;
  await meta.set('lastSeq', back ? Number(back.lastSeq) || 0 : 0).catch(() => null);
  // The arriving centre's own rows come back first, then the server fills in
  // what this phone has never held.
  if (back && Array.isArray(back.records) && back.records.length) {
    await putRecords(back.records).catch(() => 0);
  }
  const arrivingName = (back && back.name) || (known[newHash] && known[newHash].name) || '';
  known[newHash] = { ...(known[newHash] || {}), key: newKey, name: arrivingName, savedAt: new Date().toISOString() };
  await meta.set('centres', known).catch(() => null);
  // Nothing of the centre that just left is on screen: the header, the people
  // and the lists are redrawn from the new centre only.
  // The name of the centre this phone is on, kept on the phone: a reload before
  // the first sync must still say which centre it is, and the centre record
  // itself may only exist on the other phone's disk until it syncs.
  if (arrivingName) await meta.set('centreName', arrivingName).catch(() => null);
  if (arrivingName) rememberCentreName(arrivingName);
  state.centre = arrivingName ? { name: arrivingName } : {};
  state.accounts = [];
  state.bookings = [];
  state.lists = [];
  state.captures = [];
  state.payments = [];
  state.daycloses = [];
  state.handovers = [];
  state.logs = [];
  state.schedule = [];
  return { switched: !same && !!currentKey, restored: !!(back && back.records), name: arrivingName, prev, remembered };
}

// A sign-out forgets the remembered session for the centre on screen, so the
// next person to type that centre's code is asked for the PIN.
async function forgetSessionForCentre() {
  const key = await meta.get('centreKey').catch(() => null);
  if (!key) return;
  const hash = await centreHash(key).catch(() => null);
  const sessions = (await meta.get('sessions').catch(() => null)) || {};
  if (hash && sessions[hash]) {
    delete sessions[hash];
    await meta.set('sessions', sessions).catch(() => null);
  }
}

// Coming back to a centre this phone has held before, as the same manager: the
// PIN is not asked again. Anybody else — a seller, an assistant, or a phone
// that never held that session — is asked, because a centre code can be printed
// on a paper and written on a wall, and a reception phone is a shared phone.
async function resumeAfterSwitch(sw) {
  if (!sw || !sw.remembered || !sw.prev) return false;
  if (String(sw.prev.role || '') !== 'manager') return false;
  const acc = (state.accounts || []).find((a) => a.id === sw.remembered.accountId && a.active !== false);
  if (!acc || String(acc.role || '') !== 'manager') return false;
  setSession({ accountId: acc.id, accountKey: sw.remembered.accountKey });
  state.account = acc;
  await meta.set('lastAccount', acc.id).catch(() => null);
  return true;
}

// The name a centre's code belongs to, asked of the licence server when the
// phone has never held that centre: the picker must never wear the old centre's
// name over the new centre's people.
async function centreNameFor(key) {
  try {
    const row = await licenceRow(await centreHash(key));
    return (row && row.name) || '';
  } catch (e) {
    return '';
  }
}

async function renderJoin(arg, query) {
  // A stored empty address is not an address: the field has to show the one the
  // app will actually use, or he reads an empty box and cannot tell whether the
  // screen is ready.
  const savedUrl = String((await meta.get('syncUrl', '')) || '').trim();
  const url = savedUrl || DEFAULT_SYNC_URL;
  // The front door. A centre exists only when a code he issued opens it, so this
  // screen is the whole of what a stranger sees: the mark, one line about what
  // the app is, the language switch, one field and one button. No centre is
  // created here and nothing is stored until the code is proved good.
  const en = getLang() === 'en';
  bare(`<div class="welcome">
    ${brandMark()}
    <p class="welcome-line">${esc(
      en
        ? 'The whole centre in one phone: from the booking to the day\'s papers.'
        : 'السنتر كله في تليفون واحد: من الحجز لحد ورقة اليوم.',
    )}</p>
    <div class="lang-pill" id="join-lang">
      <button type="button" data-lang="en" class="${getLang() === 'en' ? 'on' : ''}">English</button>
      <button type="button" data-lang="ar" class="${getLang() === 'ar' ? 'on' : ''}">عربي</button>
    </div>
    <form id="join-form" class="card form" novalidate style="width:100%;text-align:start">
      <label>${esc(en ? 'Centre code' : 'كود السنتر')}<input name="code" class="code-input" dir="ltr" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="OCTODE-XXXX-XXXX-…"></label>
      <div class="recovery-code small-code" id="join-code-view" hidden></div>
      <button class="primary" type="submit" id="join-go">${esc(en ? 'Open the centre' : 'افتح السنتر')}</button>
      <button class="ghost" type="button" id="join-qr">${esc(en ? 'Have a code on the manager\'s phone? Scan it' : 'عندك كود على تليفون المدير؟ امسحه')}</button>
      <p class="hint" id="join-where">${esc(
        en
          ? 'The centre code comes from Octode when the subscription is set up — it is not created here. If you do not have one, ask whoever set the subscription up: without a code this app cannot open a centre.'
          : 'كود السنتر بييجي من Octode وقت ما الاشتراك يتعمل — مش بيتعمل هنا. لو معندكش كود، كلّم اللي عملّك الاشتراك: من غير الكود التطبيق مش هيفتح سنتر.',
      )}</p>
      <div class="hint center" id="join-msg" role="status" aria-live="polite"></div>
    </form>
  </div>`, { label: false });
  const joinLang = $('#join-lang');
  if (joinLang)
    joinLang.onclick = (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b || b.dataset.lang === getLang()) return;
      setLang(b.dataset.lang);
      renderJoin();
      meta.set('lang', b.dataset.lang).catch(() => null);
    };
  const form = $('#join-form');
  const go = $('#join-go');
  // A real code is nine groups and forty-six characters. The field shows about
  // thirty-two of them, so the last groups were invisible: what he pasted is
  // printed under the field, in full, broken between groups.
  const codeInput = form && form.querySelector('[name="code"]');
  const codeView = $('#join-code-view');
  const paintCode = () => {
    if (!codeView || !codeInput) return;
    const v = String(codeInput.value || '').trim();
    codeView.hidden = !v;
    codeView.innerHTML = v ? codeHtml(v) : '';
  };
  if (codeInput) codeInput.addEventListener('input', paintCode);
  const msgEl = $('#join-msg');
  const qrBtn = $('#join-qr');
  // The centre a second tap on «افتح السنتر» would switch to.
  let pendingSwitch = null;
  // This screen never goes quiet. From the tap on it is either working, done, or
  // saying in Arabic what is wrong: a tap that produces nothing is what he was
  // looking at on the second phone, and it told him nothing at all.
  const say = (text, kind) => {
    if (msgEl) {
      msgEl.textContent = text;
      msgEl.dataset.kind = kind || '';
    }
    // Said once, in the card he is looking at. A toast at the foot of the screen
    // repeated the same sentence in a red bar, and on this screen the two
    // together read like two different faults.
  };
  // A dead end on this screen — a code already used — offers the one way
  // forward when the owner has left a number: call him. No number, nothing.
  const offerOwner = () => {
    if (!msgEl) return;
    msgEl.querySelectorAll('.owner-call').forEach((n) => n.remove());
    const oc = ownerContactNow();
    if (!oc) return;
    const a = document.createElement('a');
    a.className = 'owner-call';
    a.href = oc.href;
    if (oc.method === 'whatsapp') {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    a.textContent = t('كلّم صاحب التطبيق');
    msgEl.appendChild(document.createElement('br'));
    msgEl.appendChild(a);
  };
  const busy = (on, text) => {
    if (go) {
      go.disabled = !!on;
      go.textContent = on
        ? getLang() === 'en' ? 'Opening…' : t2('بيفتح…', 'Opening…')
        : getLang() === 'en' ? 'Open the centre' : 'افتح السنتر';
    }
    if (on) say(text || t2('بيدوّر على بيانات السنتر…', 'Looking for the centre\'s data…'), 'wait');
  };
  if (qrBtn)
    qrBtn.onclick = async () => {
      const text = await scanQrOnce();
      if (!text) return;
      say(t2('بيفتح بالكود…', 'Opening with the code…'), 'wait');
      const r = await joinFromPayload(text);
      if (r.error) {
        const why =
          r.error === 'used'
            ? t2('الكود ده اتستخدم قبل كده — خلي المدير يعمل كود جديد', 'That code has been used. Ask the manager for a new one')
            : r.error === 'no-account'
              ? t2('الحساب ده مش موجود على السنتر', 'That account is not on this centre')
              : r.error === 'not-a-join-code' || r.error === 'bad-code'
                ? t2('الكود ده مش كود دخول من التطبيق', 'That is not a sign-in code from the app')
                : t2('مفيش نت على التليفون', 'No connection on this phone');
        say(why, 'err');
        if (r.error === 'used') offerOwner();
        return;
      }
      await landOnAccount(r.accountId);
    };
  // A hash change is a browser event and it does not always arrive: the same
  // reason the typed-code path redraws the account list itself. So the screen is
  // drawn here too, and asked again until the person is actually on it, then his
  // own name is opened for him.
  async function landOnAccount(accountId) {
    const drawList = () => {
      location.hash = '#/login';
      route('#/login');
      return !!document.querySelector(`[data-account="${accountId}"]`);
    };
    const openMine = () => {
      const b = document.querySelector(`[data-account="${accountId}"]`);
      if (!b) return false;
      b.click();
      return true;
    };
    // Draw the list, wait for it to settle, then open his name. Tapping the
    // instant after the draw is how the tap landed on a screen that had just
    // been replaced, and the phone sat on the name list with nothing happening.
    for (const wait of [0, 150, 300, 600]) {
      await new Promise((res) => setTimeout(res, wait));
      if (!document.querySelector(`[data-account="${accountId}"]`)) drawList();
      await new Promise((res) => setTimeout(res, 120));
      if (openMine()) break;
    }
  }
  // The link the manager sent opens the app here, on that one account, with the
  // PIN the only thing left. The parameters ride in the hash, so they never
  // reach the server's logs.
  // Read from the address bar as well as from the route's own argument: the
  // hash a link carries must open the account whatever called this screen.
  const linkQuery = /(^|&)k=/.test(String(query || '')) ? String(query) : String(location.hash || '').split('?')[1] || '';
  if (/(^|&)k=/.test(linkQuery)) {
    (async () => {
      say(t2('بيفتح بالكود…', 'Opening with the code…'), 'wait');
      const r = await joinFromPayload(`#/join?${linkQuery}`);
      if (r.error) {
        const why =
          r.error === 'used'
            ? t2('اللينك ده اتستخدم قبل كده — خلي المدير يعمل كود جديد', 'That link has been used. Ask the manager for a new one')
            : r.error === 'no-account'
              ? t2('الحساب ده مش موجود على السنتر', 'That account is not on this centre')
              : t2('مفيش نت على التليفون', 'No connection on this phone');
        say(why, 'err');
        if (r.error === 'used') offerOwner();
        return;
      }
      say(t2('تمام — اكتب رقمك السري', 'Done — type your PIN'), 'ok');
      await landOnAccount(r.accountId);
    })();
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (go && go.disabled) return;
    const data = new FormData(form);
    const key = codeToKey(data.get('code'));
    if (!key) {
      // A code that cannot be a code is said out loud, and the two reasons are
      // different mistakes: too short (a group was missed), or a character that
      // is not in the alphabet at all — there is no 0, no 1, no O and no I.
      const typed = String(data.get('code') || '').toUpperCase();
      const badChar = /[01OI]/.test(typed);
      say(
        badChar
          ? t2('الكود فيه 0 أو 1 أو O أو I — الحروف دي مش موجودة في كود السنتر. انسخه من الإعدادات على التليفون الأول', 'The code contains 0, 1, O or I, and those characters are not in a centre code. Copy it again from the settings on the first phone')
          : t2('الكود ناقص — انسخه كله من الإعدادات على التليفون الأول (8 مجموعات من 4)', 'The code is short. Copy all of it from the settings on the first phone (8 groups of 4)'),
        'err',
      );
      return;
    }
    // A phone that already holds a centre is about to leave it. Nothing is
    // lost — the centre stays on the phone and comes back when its own code is
    // typed again — but a seller mid-shift should not be moved to another
    // centre by one tap, so the same button asks once more and says why.
    const heldKey = await meta.get('centreKey').catch(() => null);
    if (heldKey && (await centreHash(heldKey).catch(() => '')) !== (await centreHash(key).catch(() => ''))) {
      const heldName = (state.centre && state.centre.name) || '';
      if (pendingSwitch !== key) {
        pendingSwitch = key;
        say(
          heldName
            ? t2(
                `التليفون ده على سنتر «${heldName}». اضغط «افتح السنتر» تاني للتبديل — بيانات «${heldName}» هتفضل على التليفون وترجع لما تكتب كوده تاني.`,
                `This phone is on «${heldName}». Press «Open the centre» again to switch — that centre stays on this phone and comes back when its code is typed again.`,
              )
            : t2('التليفون ده على سنتر تاني. اضغط «افتح السنتر» تاني للتبديل — السنتر القديم هيفضل على التليفون.', 'This phone is on another centre. Press «Open the centre» again to switch — the old centre stays on this phone.'),
          'wait',
        );
        return;
      }
    }
    pendingSwitch = null;
    busy(true);
    const slow = setTimeout(() => say(t2('السيرفر لسه بيرد… سيب التليفون على النت لحظة', 'The server is still answering — keep the phone online a moment'), 'wait'), 6000);
    try {
      await setSyncUrl(String(data.get('url') || '').trim() || DEFAULT_SYNC_URL);
      // The centre code is the only thing this device has, so the staff list
      // comes from the join endpoint; the records arrive after the person signs
      // in. The code is checked first and written only when it is a real centre:
      // a code that fails here used to be left on the phone anyway.
      let r = await fetchAccounts(key);
      // A busy server is not a refusal, and «429» is not a sentence a dive
      // centre can act on. The app waits and asks again by itself, saying how
      // long it is waiting, so a phone setting up on a busy afternoon opens the
      // centre on its own instead of leaving him to guess.
      for (let tries = 0; tries < 2 && r && r.error === 429; tries++) {
        const wait = 8000 * (tries + 1);
        say(t2(`السيرفر مشغول دلوقتي — بنحاول تاني بعد ${Math.round(wait / 1000)} ثانية`, `The server is busy — trying again in ${Math.round(wait / 1000)} seconds`), 'wait');
        await new Promise((res) => setTimeout(res, wait));
        r = await fetchAccounts(key);
      }
      clearTimeout(slow);
      if (r.error) {
        // A centre the owner created in his panel has a licence and a code
        // before it has any account: the manager's phone is what makes the
        // first one. The sync worker answers 404 for it because there is
        // nothing to list yet, and that used to read as «not a centre we know»
        // — a code he had just made could not be used on a fresh phone. So the
        // licence is asked next, and an active one carries this phone into
        // setup the way an invite link already does.
        if (r.error === 401 || r.error === 403 || r.error === 404) {
          let row = null;
          try {
            row = await licenceRow(await centreHash(key));
          } catch {
            row = null;
          }
          if (row && row.state === 'active' && !row.retiredAt) {
            // The code IS the centre's identity on the licence server: the
            // licence is written against the hash of this code. Setup used to
            // invent a fresh key anyway, so the phone became a second centre
            // that the licence never named — the row could be suspended or
            // deleted and the phone never heard, because it was asking about
            // an id nobody had written anything against. The key is kept here
            // and setup adopts it.
            await meta.set('pendingCentreKey', key);
            await meta.set('invite', { name: row.name || '', phone: '', paidUntil: row.paidUntil || '' });
            busy(false);
            say(t2('السنتر لسه جديد — بنجهز أول حساب', 'A new centre — setting up the first account'), 'ok');
            location.hash = '#/setup';
            return;
          }
        }
        const enWhy = getLang() === 'en';
        const why = enWhy
          ? r.error === 'network'
            ? 'No connection on this phone'
            : r.error === 401 || r.error === 403 || r.error === 404
              ? 'That code is not a centre we know. Check it with the centre that gave it to you'
              : r.error === 429
                ? 'The server is busy right now — wait a moment and try again'
                : r.error === 'failed' || r.error === 'no-answer'
                  ? 'The server did not answer — check the connection and try again'
                  : 'The server could not open the centre just now — try again in a minute'
          : r.error === 'network'
            ? t2('مفيش نت على التليفون', 'No connection on this phone')
            : r.error === 401 || r.error === 403 || r.error === 404
              ? 'الكود ده مش سنتر معروف. راجعه مع السنتر اللي اداك الكود'
              : r.error === 429
                ? 'السيرفر مشغول دلوقتي — استنى شوية وحاول تاني'
                : 'السيرفر مفتحش السنتر دلوقتي — جرّب تاني بعد دقيقة';
        busy(false);
        say((getLang() === 'en' ? 'Could not open the data: ' : 'مقدرتش أفتح البيانات — ') + why, 'err');
        return;
      }
      if (!r.accounts.length) {
        // The records can be on the server while the accounts never landed, and
        // then the front door has no name to list and the centre cannot be
        // opened at all. The code in his hand is the key to those records, so
        // this phone repairs the centre by itself: pull what the server holds,
        // take the verifiers out of the account records, push them, ask again.
        busy(true, t2('بندوّر على حسابات السنتر على السيرفر…', 'Looking for the centre\'s accounts on the server…'));
        let repaired = null;
        try {
          await switchCentreTo(key);
          await syncNowFresh({ force: true });
          const recs = await store.list('account').catch(() => []);
          const withVerifier = recs.filter((a) => a && a.verifier);
          if (withVerifier.length) {
            await pushAllAccounts(withVerifier);
            repaired = await fetchAccounts(key);
          }
        } catch (e) {
          /* fall through to the plain message */
        }
        if (!repaired || repaired.error || !repaired.accounts.length) {
          busy(false);
          say(t2('السنتر ده لسه مفيش فيه حسابات — اعمل حساب المدير على التليفون الأول', 'This centre has no accounts on the server yet — make the manager account on the centre\'s own phone first'), 'err');
          return;
        }
        r = repaired;
      }
      const sw = await switchCentreTo(key);
      if (!state.centre || !state.centre.name) {
        const named = await centreNameFor(key);
        if (named) {
          state.centre = { ...(state.centre || {}), name: named };
          await meta.set('centreName', named).catch(() => null);
        }
      }
      for (const a of r.accounts) {
        const id = a.id;
        await saveAccount(id, { id, name: a.name, role: a.role, active: a.active !== false });
      }
      // The people are drawn from the answer the server just gave, not from a
      // pull after it. A second join — a phone that already holds a centre —
      // used to end on a screen that waited for that pull, and when the pull
      // did not come the phone sat on «بنجيب حسابات السنتر…» with no error and
      // no way back. The answer is already in hand here, so it is used.
      state.accounts = r.accounts.map((a) => ({ id: a.id, name: a.name, role: a.role, active: a.active !== false }));
      await reload();
      if (!(state.accounts || []).length) state.accounts = r.accounts.map((a) => ({ id: a.id, name: a.name, role: a.role, active: a.active !== false }));
      // A manager coming back to his own centre walks straight in; anybody else
      // is asked for the PIN on the next screen.
      if (await resumeAfterSwitch(sw)) {
        busy(false);
        location.hash = '#/home';
        route('#/home');
        return;
      }
      say(t2('تمام — اختار اسمك واكتب رقمك', 'Done — pick your name and type your PIN'), 'ok');
      // The hash is how the app moves between screens, but a hash change is a
      // browser event: if it does not arrive, the screen sits on «جهاز جديد»
      // with a green line and nothing to tap. So the accounts screen is drawn
      // here as well, and if it still is not on screen the line says so and
      // offers the tap that opens it — a finish that is not a finish is worse
      // than an error.
      const openAccounts = () => {
        location.hash = '#/login';
        route('#/login');
      };
      try {
        openAccounts();
        await new Promise((r) => setTimeout(r, 120));
        if (!state.account && !document.querySelector('#app .account')) {
          openAccounts();
          await new Promise((r) => setTimeout(r, 120));
        }
        if (!state.account && !document.querySelector('#app .account')) {
          say(t2('البيانات اتفتحت واتحفظت، بس شاشة الأسماء مش ظاهرة — دوس الزرار ده', 'The data opened and saved, but the name list is not showing. Tap this button'), 'err');
          if (msgEl) {
            const again = document.createElement('button');
            again.type = 'button';
            again.className = 'primary';
            again.id = 'join-again';
            again.textContent = t2('افتح شاشة الأسماء', 'Open the name list');
            again.onclick = () => {
              openAccounts();
              setTimeout(() => {
                if (!document.querySelector('#app .account')) say(t2('لسه مش ظاهرة — اقفل التطبيق وافتحه تاني، الحسابات اتحفظت خلاص', 'Still not showing. Close the app and open it again; the accounts are saved'), 'err');
              }, 400);
            };
            msgEl.insertAdjacentElement('afterend', again);
          }
        }
      } catch (err) {
        logError('join navigate', err).catch(() => {});
        say(t2('البيانات اتفتحت واتحفظت، بس مش عارف أفتح شاشة الأسماء — اقفل التطبيق وافتحه تاني', 'The data opened and saved, but the name list will not open. Close the app and open it again'), 'err');
      }
    } catch (err) {
      clearTimeout(slow);
      busy(false);
      say(t2('حصلت مشكلة وأنا بفتح البيانات — جرّب تاني', 'Something went wrong while opening the data. Try again'), 'err');
      logError('join', err).catch(() => {});
    }
  });
}

// The product mark: eight rows of pixels, his grid. The same grid draws the
// splash, the login screen and the app icon, so the three can never drift.
const OCT_GRID = ['..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'XXEXXEXX', 'XXXXXXXX', '.X.XX.X.', 'X..XX..X', '.X....X.'];
const OCT_CELLS = OCT_GRID.map((row, y) =>
  [...row].map((ch, x) => (ch === '.' ? '' : `<rect x="${14 + x * 9}" y="${14 + y * 9}" width="8.2" height="8.2" rx="1.2" class="oc${ch === 'E' ? ' e' : ''}"/>`)).join(''),
).join('');

// The mark, the wordmark and the line under them. The same block sits on the
// person list and on the PIN step, so choosing a person does not move the page.
// This is the product's face, not the centre's: the centre's own logo stays in
// the top bar and on every sheet, and never on this screen.
// The product's mark, and under it the centre's own name when the phone knows
// one. Octode is the app; the centre is who the app belongs to, so its name is
// the smaller line and never the headline.
function brandMark() {
  return `<div class="product-lock"><svg class="oct-mark" viewBox="8 8 84 84" role="img" aria-label="Octode">${OCT_CELLS}</svg><span class="oct-word">Oct<span class="k">ode</span></span></div>`;
}

// The link's own logo. A centre that has not been created yet has no logo of
// its own, so the owner puts one on the link and this is what the manager sees
// when he opens it.
function inviteMark(logo) {
  const own = String(logo || '').trim();
  if (!own) return brandMark();
  return `<div class="product-lock invite-lock"><img class="brand-logo" src="${esc(own)}" alt=""></div>`;
}

function brandCentre() {
  const name = String((state.centre && state.centre.name) || '').trim();
  // The line says whose centre this is. When the centre is called Octode it
  // says the same word as the mark above it, and a word printed twice reads as
  // a fault on the screen, so it stays quiet.
  if (!name || name.toLowerCase() === 'octode') return '';
  return `<div class="brand-centre">${esc(name)}</div>`;
}

function brandHtml({ sub = true } = {}) {
  return `<div class="login-head">
      ${brandMark()}
      ${brandCentre()}
      ${sub ? `<div class="brand-sub">${esc(t('مرحبا، اختار حسابك'))}</div>` : ''}
      <div class="lang-pill" id="login-lang">
        <button type="button" data-lang="en" class="${getLang() === 'en' ? 'on' : ''}">English</button>
        <button type="button" data-lang="ar" class="${getLang() === 'ar' ? 'on' : ''}">عربي</button>
      </div>
    </div>`;
}

// A colour of its own for each person, taken from the name so it never moves:
// the same man is the same colour on every phone.
const AV_COLOURS = ['#e9b94a', '#35c6c0', '#4ec97a', '#a78bfa', '#f0788c', '#6aa9ff'];
function avatarColour(index) {
  return AV_COLOURS[Math.max(0, Number(index) || 0) % AV_COLOURS.length];
}

// The language pair sits on the person list and on the PIN step. It was wired
// only on the person list, so on the PIN step tapping English did nothing at
// all: the pill moved its highlight and the page stayed Arabic. Both screens
// call this, and each passes the way it draws itself again.
function wireLangPill(rerender) {
  const langPill = $('#login-lang');
  if (!langPill) return;
  langPill.onclick = async (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b || b.dataset.lang === getLang()) return;
    setLang(b.dataset.lang);
    meta.set('lang', b.dataset.lang).catch(() => null);
    rerender();
  };
}

// The staff list on a phone that has just joined a centre. The server answers
// POST /v1/join with it; a call that fails is retried, and a call that keeps
// failing turns the spinner into a sentence and a button rather than an empty
// list that reads as «this centre has nobody».
async function pullStaffList() {
  try {
    const key = await meta.get('centreKey').catch(() => null);
    if (!key) return false;
    const r = await fetchAccounts(key).catch(() => null);
    if (!r || r.error || !Array.isArray(r.accounts)) return false;
    if (!r.accounts.length) return false;
    await reload().catch(() => null);
    if ((state.accounts || []).some((a) => a && a.active !== false)) {
      renderLogin();
      return true;
    }
    return false;
  } catch (e) {
    return false;
  }
}

// When an account was added and when it was last opened on this phone, in the
// two numbers that tell two rows apart: day/month and the time of day.
function whenShort(iso) {
  const d = new Date(String(iso || ''));
  if (isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Two people can carry the same name and the same job — «محاسب عشرة» twice sat
// on this screen as two identical rows with the same letter in a circle, and
// nothing on either of them said which was which. The line under the name now
// carries the day the account was made and the last time it was opened here.
function accMetaLine(a) {
  const bits = [roleLabel(a.role)];
  const added = whenShort(a.createdAt);
  if (added) bits.push('اتضاف ' + added);
  const seen = whenShort(a.lastLogin);
  if (seen) bits.push('آخر دخول ' + seen);
  return bits.join(' · ');
}

function renderLogin() {
  if (state.account) return goHome();
  const live = state.accounts.filter((a) => a.active !== false);
  // The manager is always the first name on this list, and a hairline separates
  // him from the staff under him: the phone is handed round at reception, and
  // the manager is the one who hands it out. More than one manager sits
  // together above the line, and the line only prints when there is someone on
  // each side of it, so a centre with no staff shows no line.
  const managers = live.filter((a) => a.role === 'manager');
  const rest = live.filter((a) => a.role !== 'manager');
  const people = managers.concat(rest);
  const lineAt = managers.length && rest.length ? managers.length : -1;
  // The login screen is the logo, a small language switch, the people on this
  // phone, and the way back from a forgotten PIN. Nothing else.
  bare(`${brandHtml()}
    <div class="accounts">
      ${people
        .map(
          (a, i) => `${i === lineAt ? '<div class="acc-sep" role="presentation"></div>' : ''}<button class="account" data-account="${esc(a.id)}">
            <span class="avatar" style="--av:${avatarColour(i)}">${esc(String(a.name || '?').slice(0, 1))}</span>
            <span class="acc-main"><b>${esc(a.name)}</b><span class="role">${esc(accMetaLine(a))}</span></span>
            <span class="chev" aria-hidden="true"></span>
          </button>`,
        )
        .join('') ||
        (!state.lastSyncAt || state.firstPullSince
          ? `<div class="empty pull-wait" id="login-pull"><span class="spinner"></span> <span id="login-pull-text">${esc(t('بنجيب حسابات السنتر…'))}</span></div>
             <div class="center" id="login-pull-fail">
               <button class="ghost" id="login-retry">${esc(t('حاول تاني'))}</button>
             </div>`
          : `<div class="empty">${esc(t('مفيش حسابات على الجهاز ده'))}</div>`)}
    </div>
    <div class="center" style="margin-top:22px">
      <button class="link" id="rec-open">${esc(t('نسي الباسورد؟'))}</button>
    </div>
    <div class="login-build" dir="ltr">${esc(String(BUILD || '').replace(/^divebook-/, ''))}</div>`);
  $('#app').onclick = (e) => {
    const t = e.target.closest('[data-account]');
    if (t) pinSheet(state.accounts.find((a) => a.id === t.dataset.account));
  };
  // A phone that has just joined a centre has nothing local: it says it is
  // fetching, asks again by itself, and only says «no accounts» when the server
  // has actually answered that this centre has no staff.
  const retry = $('#login-retry');
  if (retry)
    retry.onclick = async () => {
      retry.disabled = true;
      retry.textContent = t('بيحاول…');
      const spin = $('#login-pull');
      const spinText = $('#login-pull-text');
      if (spin) spin.hidden = false;
      if (spinText) spinText.textContent = t('بنجيب حسابات السنتر…');
      // The staff list comes from POST /v1/join. It is the same call the join
      // screen makes, so a device that has joined a centre has everything it
      // needs — and a centre on the other side of a failing call must never be
      // left at a spinner that never resolves.
      for (const wait of [0, 2000, 4000]) {
        await new Promise((r) => setTimeout(r, wait));
        const got = await pullStaffList();
        if (got) return;
      }
      if (spinText) spinText.textContent = t('مش قادرين نوصل للسيرفر عشان نجيب حسابات السنتر — جرّب تاني.');
      retry.disabled = false;
      retry.textContent = t('حاول تاني');
    };
  if (people.length === 0) {
    (async () => {
      for (const wait of [2000, 3000, 5000, 8000, 10000]) {
        await new Promise((r) => setTimeout(r, wait));
        if ((location.hash || '#/login') !== '#/login' || state.account) return;
        if (await pullStaffList()) return;
      }
      const spinText = $('#login-pull-text');
      if (spinText) spinText.textContent = t('مش قادرين نوصل للسيرفر عشان نجيب حسابات السنتر — جرّب تاني.');
    })();
  }
  wireLangPill(renderLogin);
  // The recovery code belongs to the manager: a seller holding it is holding
  // something he cannot use, and the sheet he was shown asked for it anyway.
  const recOpen = $('#rec-open');
  if (recOpen) recOpen.onclick = forgotPinSheet;
}

// A forgotten manager PIN. The manager types the recovery code he was given at
// setup, picks a new PIN, and this device pushes the new verifier with that
// code; the server accepts it even though the centre is sealed. Nobody else can
// do this: the code never leaves his hands and the server only keeps its hash.
// Nobody is signed in on this screen, so the app cannot know whether the person
// asking is the manager or a seller: the recovery code is the manager's, and a
// seller holding it is holding something he cannot use. The screen asks which
// one he is, and the seller is told where his PIN actually comes from.
function forgotPinSheet() {
  sheet(`<h2 class="section">${esc(getLang() === 'en' ? 'Forgotten the PIN?' : 'نسيت الرقم السري؟')}</h2>
    <div class="card">
      <button class="primary" id="forgot-mgr">${esc(getLang() === 'en' ? 'I am the manager — I have the recovery code' : 'أنا المدير — معايا كود الاسترجاع')}</button>
      <div class="hint">${esc(getLang() === 'en' ? 'If you are a seller: the PIN is changed by the manager. Ask him to open «Accounts» and give you a new PIN. No ticket of yours is deleted.' : 'لو انت بائع: الرقم السري بيتغيّر من المدير. كلّمه وهو يفتح «الحسابات» ويعملّك رقم سري جديد، من غير ما يتمسح أي تكت من شغلك.')}</div>
      <button class="ghost" data-close>${esc(getLang() === 'en' ? 'OK' : 'تمام')}</button>
    </div>`);
  const b = $('#forgot-mgr');
  if (b) b.onclick = managerRecoverySheet;
}

function managerRecoverySheet() {
  sheet(`<h2 class="section">${esc(getLang() === 'en' ? 'Recover the manager account' : 'استرجاع حساب المدير')}</h2>
    <div class="card form">
      <label>${esc(getLang() === 'en' ? 'Manager recovery code' : 'كود استرجاع المدير')}<input id="rec-code" dir="ltr" autocomplete="off"></label>
      <label>${esc(getLang() === 'en' ? 'New PIN (4 digits)' : 'رقم سري جديد (4 أرقام)')}<input id="rec-pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" data-pin-field></label>
      <button class="primary" id="rec-go">${esc(getLang() === 'en' ? 'Recover the account' : 'استرجع الحساب')}</button>
      <div class="err" id="rec-err"></div>
      <p class="hint">${esc(getLang() === 'en' ? 'This code was shown once when the centre was created, and only the manager has it.' : 'الكود ده ظهر مرة واحدة وقت إنشاء السنتر، ومحدش غير المدير معاه.')}</p>
    </div>`);
  $('#rec-go').onclick = async () => {
    const code = $('#rec-code').value.trim();
    const pin = $('#rec-pin').value.trim();
    const err = $('#rec-err');
    // On the phone that made the centre the code is checked here, against the
    // copy it kept. A new phone has no copy — the code lives on the paper he
    // saved — so the check is the server's: the centre keeps a fingerprint of
    // the code, and a code that does not match it is refused there. Without
    // this, a lost phone could never be recovered with the code he was told to
    // keep, which is the only reason the code exists.
    const secret = await meta.get('recoverySecret');
    if (secret && code !== secret) {
      err.textContent = t2('كود الاسترجاع مش مظبوط على الجهاز ده', 'That recovery code does not match this device');
      return;
    }
    if (!secret) await meta.set('recoverySecret', code);
    if (!isPin(pin)) {
      err.textContent = t2('الرقم السري 4 أرقام بالظبط', 'The PIN is exactly 4 digits');
      return;
    }
    const mgr = state.accounts.find((a) => a.role === 'manager');
    if (!mgr) {
      err.textContent = t2('مفيش حساب مدير على الجهاز ده', 'There is no manager account on this device');
      return;
    }
    const centreKey = await meta.get('centreKey');
    const accountKey = await deriveAccountKey(centreKey, mgr.id, pin);
    const verifier = await verifierFor(accountKey);
    setSession({ accountId: mgr.id, accountKey });
    const r = await pushAllAccounts([{ ...mgr, verifier }]);
    if (!r || !r.ok) {
      setSession(null);
      // What he can act on, not what the server called it: a busy server is a
      // wait, a refusal is a code to check with whoever gave it to him.
      err.textContent =
        r && (r.status === 429 || r.error === 'too many tries')
          ? t2('السيرفر مشغول دلوقتي — استنى شوية وحاول تاني', 'The server is busy right now — wait a moment and try again')
          : r && (r.status === 401 || r.status === 403 || r.error === 'unauthorized')
            ? t2('الكود مش مقبول — راجعه مع اللي اداك الكود', 'That code was not accepted — check it with whoever gave it to you')
            : t2('مقدرناش نسترجع الحساب دلوقتي — جرّب تاني بعد دقيقة', 'We could not recover the account just now — try again in a minute');
      return;
    }
    const rec = await newPinRecord(pin);
    await saveAccount(mgr.id, { ...rec, verifier, pinv: await pinVerifier(mgr.id, String(pin)), verifierPushed: true });
    await reload();
    toast('اتسترجع — ادخل بالرقم الجديد', 'ok');
    location.hash = '#/login';
    route('#/login');
  };
}

// Wrong PINs are counted per account and the count is kept in the phone's own
// meta, so closing the app or reloading the page does not clear it. Five wrong
// tries hold the account for five minutes; every further wrong try after that
// holds it for longer, up to an hour. The manager clears it from الحسابات, and
// a seller who has forgotten the PIN is recovered the way he is today: the
// manager resets it with the centre code from «نسي الباسورد؟».
// A four-digit PIN is ten thousand possibilities, and the centre code is the
// only other secret: five free tries and no pause is a door anyone can lean on.
// Three tries, a pause that doubles while the tries last, then a lock that
// grows — five minutes, then a quarter of an hour, then an hour.
const PIN_FREE_TRIES = 3;
const PIN_LOCKS = [5, 15, 60];
const PIN_PAUSE_MS = 900;

async function pinLockOf(accountId) {
  const all = (await meta.get('pinLocks').catch(() => null)) || {};
  const rec = all[accountId] || { n: 0, until: 0, blocks: 0 };
  return { ...rec, all };
}

async function pinLockSet(accountId, rec) {
  const all = (await meta.get('pinLocks').catch(() => null)) || {};
  if (!rec || (!rec.n && !rec.until && !rec.blocks)) delete all[accountId];
  else all[accountId] = { n: rec.n || 0, until: rec.until || 0, blocks: rec.blocks || 0 };
  await meta.set('pinLocks', all).catch(() => {});
}

function lockMinutesLeft(rec) {
  return Math.max(0, Math.ceil((Number(rec.until || 0) - Date.now()) / 60000));
}

// Has this PIN been changed on another phone? The join list is the server's own
// answer about the accounts it holds, so this reads it instead of guessing: an
// account the server does not know yet (a fresh centre, the first sign-in) is
// not a refusal, and no answer at all is not a refusal either.
async function pinChangedOnServer(account, pin) {
  try {
    if (!navigator.onLine) return 'offline';
    const centreKey = await meta.get('centreKey');
    if (!centreKey) return 'skip';
    const mine = await pinVerifier(account.id, String(pin));
    const r = await pinCheck(centreKey, account.id, mine).catch(() => null);
    if (!r || r.error) return 'skip';
    // The server has no verifier for this account yet (a phone that has never
    // signed in): nothing to contradict the copy on this phone.
    if (r.known === false) return 'skip';
    if (r.match) {
      // The phone's copy was behind: keep it in step with the server.
      if (account.pinv !== mine) await saveAccount(account.id, { pinv: mine });
      return 'same';
    }
    return 'changed';
  } catch (e) {
    return 'skip';
  }
}

function pinSheet(account) {
  if (!account) return;
  if (account.active === false) {
    toast('الحساب ده موقوف — كلم المدير', 'err');
    return;
  }
  // The account is already chosen on this screen: the person list's
  // «مرحبا، اختار حسابك» over his name read as a screen that had not moved on.
  bare(`${brandHtml({ sub: false })}
    <div class="pin-person">
      <button class="pin-back" id="pin-back" aria-label="رجوع">‹</button>
      <b>${esc(account.name)}</b>
      <span>${esc(t('اكتب الرمز (4 أرقام)'))}</span>
    </div>
    <div class="pin-dots" id="pin-dots">${'<i></i>'.repeat(4)}</div>
    <div class="keypad" id="keypad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
      <button class="pin-go" id="pin-go" type="button">${esc(t('دخول'))}</button><button data-k="0">0</button><button data-k="del" aria-label="مسح">⌫</button>
    </div>`);
  wireLangPill(() => pinSheet(account));
  const s = { close: () => renderLogin(), el: document.getElementById('app') };
  let pin = '';
  let locked = null;
  const dots = $('#pin-dots', s.el);
  // The line under the dots. A toast is gone in under two seconds and a redraw
  // takes it with it; the sentence about the wrong PIN stayed on the screen only
  // from the second attempt, so the first wrong digit looked like a keypad that
  // does nothing.
  const pinMsg = (text) => {
    let el = document.getElementById('pin-msg');
    if (!text) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'pin-msg';
      el.className = 'err center';
      el.style.margin = '2px 0 6px';
      const pad = document.getElementById('keypad');
      if (pad && pad.parentNode) pad.parentNode.insertBefore(el, pad);
      else if (dots && dots.parentNode) dots.parentNode.insertBefore(el, dots.nextSibling);
    }
    el.textContent = text;
  };
  const paint = () => {
    if (!dots) return;
    [...dots.querySelectorAll('i')].forEach((d, i) => d.classList.toggle('on', i < pin.length));
    if (pin.length) pinMsg('');
  };
  paint();
  const backBtn = $('#pin-back');
  if (backBtn) backBtn.onclick = () => renderLogin();
  // The PIN check is the same check it was: same verify, same server fallback,
  // same session, same lock. Only the screen around it changed.
  const lockNow = async () => {
    locked = await pinLockOf(account.id);
    const left = lockMinutesLeft(locked);
    if (left <= 0) {
      locked = null;
      return false;
    }
    const box = document.createElement('div');
    box.className = 'warn center';
    box.id = 'pin-locked';
    // 5 and 15 minutes read «دقايق», 60 reads «دقيقة» — the count is on screen.
    const unit = left >= 3 && left <= 10 ? t('دقايق') : t('دقيقة');
    box.textContent = `${t('الحساب مقفول مؤقتًا')} — ${t('جرّب بعد')} ${left} ${unit}`;
    const old = document.getElementById('pin-locked');
    if (old) old.remove();
    const pad = document.getElementById('keypad');
    if (pad && pad.parentNode) pad.parentNode.insertBefore(box, pad);
    const go = document.getElementById('pin-go');
    if (go) go.disabled = true;
    // The locked pad is not a dead end. A man who has forgotten the PIN tries
    // three times, gets this box, and used to have nothing on the screen but
    // the keypad and a five-minute wait he could not shorten: the way back
    // existed one tap behind him on the account list, where he could not see
    // it. It sits under the sentence now, and it opens the same sheet the
    // login screen opens — the manager's recovery code, and for a seller the
    // sentence that says the PIN is the manager's to reset.
    if (!document.getElementById('pin-forgot')) {
      const wrap = document.createElement('div');
      wrap.className = 'center';
      wrap.id = 'pin-forgot';
      wrap.style.marginTop = '10px';
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'link';
      link.id = 'pin-forgot-btn';
      link.textContent = t('نسي الباسورد؟');
      link.onclick = () => forgotPinSheet();
      wrap.appendChild(link);
      if (box.parentNode) box.parentNode.insertBefore(wrap, box.nextSibling);
    }
    return true;
  };
  lockNow();
  const submit = async () => {
    if (locked && lockMinutesLeft(locked) > 0) {
      // A press on a locked pad used to do nothing at all: no message, no
      // change, twice in a row. It now says how long is left, the same sentence
      // the box above the keypad carries.
      const left = lockMinutesLeft(locked);
      await lockNow();
      const unit = left >= 3 && left <= 10 ? t('دقايق') : t('دقيقة');
      toast(`${t('الحساب مقفول مؤقتًا')} — ${t('جرّب بعد')} ${arDigits(left)} ${unit}`, 'err');
      return;
    }
    if (!isPin(pin)) {
      toast(t('اكتب 4 أرقام'), 'err');
      return;
    }
    const k = 'ok';
    {

      const fresh = state.accounts.find((a) => a.id === account.id) || account;
      if (fresh.active === false) {
        toast('الحساب ده موقوف — كلم المدير', 'err');
        s.close();
        return;
      }
      // The answer takes longer with every wrong try before it: a person who
      // has forgotten is slowed by a second, a script trying the space is
      // stopped by the lock that follows.
      const prior = await pinLockOf(account.id);
      const pause = Math.min(4000, PIN_PAUSE_MS * Math.max(0, Number(prior.n || 0)));
      if (pause) await new Promise((r) => setTimeout(r, pause));
      // Two things can say whether the digits are right: the copy of the PIN
      // kept on this phone, and the verifier the server keeps. The server wins
      // whenever it answers, because the phone's copy can be stale — and on
      // builds before v540 it could be WRONG: a refused attempt saved whatever
      // was typed as the phone's own PIN, so a phone that was guessed at holds
      // the guess as its PIN.
      const localMatched = await verifyPin(fresh, pin);
      let ok = localMatched;
      let serverSays = 'skip';
      try {
        const centreKey = await meta.get('centreKey');
        if (centreKey && navigator.onLine) {
          const mine = await pinVerifier(fresh.id, String(pin));
          const r = await pinCheck(centreKey, fresh.id, mine).catch(() => null);
          if (r && !r.error) {
            if (r.match === true) {
              serverSays = 'match';
              ok = true;
              const rec = await newPinRecord(String(pin));
              await saveAccount(fresh.id, { ...rec, pinv: mine });
            } else if (r.known === false) {
              // The server holds no verifier for this account: it has nothing to
              // say about these digits, so the phone's own copy decides, exactly
              // as it did before v542. Refusing here locked a manager out of a
              // correct PIN on a centre whose accounts had never reached the
              // server — a server that cannot answer is not a refusal.
              serverSays = 'unknown';
              ok = localMatched;
            } else {
              serverSays = 'mismatch';
              ok = false;
              // The server holds a different verifier: this attempt is refused.
              // The phone's copy is NOT deleted — a stale row on the server must
              // never destroy the only PIN that opens this phone. The v540 hole
              // stays shut without it: a phone holding a guessed PIN still meets
              // the server's real verifier and is still refused.
              await logEvent(`رفض دخول برقم سري مختلف عن السيرفر — ${String(fresh.name || "")}`, { kind: 'account', targetId: fresh.id }).catch(() => null);
            }
          }
        }
      } catch (e) {}
      if (!ok) {
        pin = '';
        paint();
        // A refused attempt leaves no session behind it, whatever an earlier
        // attempt in this same sheet did with the key it derived.
        setSession(null);
        const rec = await pinLockOf(account.id);
        const n = Number(rec.n || 0) + 1;
        let next = { n, until: rec.until || 0, blocks: rec.blocks || 0 };
        if (n >= PIN_FREE_TRIES) {
          const blocks = Math.min(Number(rec.blocks || 0), PIN_LOCKS.length - 1);
          const minutes = PIN_LOCKS[blocks];
          next = { n: 0, until: Date.now() + minutes * 60000, blocks: blocks + 1 };
        }
        await pinLockSet(account.id, next);
        const left = PIN_FREE_TRIES - n;
        const wrongLine =
          next.until > Date.now()
            ? `${t('الرقم السري غلط')} — ${t('الحساب مقفول مؤقتًا')}`
            : `${t('الرقم السري غلط')} — ${
                getLang() === 'en'
                  ? `${arDigits(left)} ${left === 1 ? 'try' : 'tries'} left`
                  : `فاضل ${arDigits(left)} ${left === 1 ? 'محاولة' : 'محاولات'}`
              }`;
        pinMsg(wrongLine);
        if (next.until > Date.now()) {
          await lockNow();
          toast(`${t('الرقم السري غلط')} — ${t('الحساب مقفول مؤقتًا')}`, 'err');
        } else {
          toast(wrongLine, 'err');
        }
        return;
      }
      // The digits matched the copy on this phone and the server says they are
      // not this account's PIN any more: the manager set a new one. That is the
      // one case where «الرقم اتغيّر» is true, and the copy has just been
      // dropped, so the next attempt asks the server and the new PIN works.
      if (serverSays === 'mismatch' && localMatched) {
        pin = '';
        paint();
        await pinLockSet(account.id, null);
        // The phone's copy and the server's disagree. The app cannot tell which
        // of the two is behind, so it must not tell the man his PIN is wrong:
        // it says what it knows — the two do not match — and who can settle it.
        toast(t2('الرقم مش مطابق على السيرفر — كلّم المدير يظبطه', 'This PIN does not match the server — ask the manager to set it'), 'err');
        return;
      }
      await pinLockSet(account.id, null);
      state.account = fresh;
      await meta.set('lastAccount', fresh.id);
      // The chooser tells two same-named people apart by this line, so a
      // sign-in writes it. It is the person's own phone record, not money.
      try {
        const at = new Date().toISOString();
        await saveAccount(fresh.id, { lastLogin: at });
        state.accounts = state.accounts.map((a) => (a.id === fresh.id ? { ...a, lastLogin: at } : a));
      } catch (e) {}
      // The key the server sees for this person, derived here from the centre
      // key plus his PIN. The PIN itself is not sent anywhere.
      try {
        const centreKey = await meta.get('centreKey');
        const accountKey = await deriveAccountKey(centreKey, fresh.id, String(pin));
        setSession({ accountId: fresh.id, accountKey });
        // The first sign-in is also when an account's key reaches the server.
        // The manager's own verifier has to land before any other account, or
        // the server ends up with rows it cannot authenticate.
        if (!fresh.verifier) {
          const verifier = await verifierFor(accountKey);
          await saveAccount(fresh.id, { verifier });
          state.accounts = state.accounts.map((a) => (a.id === fresh.id ? { ...a, verifier } : a));
        }
      } catch (e) {
        setSession(null);
      }
      s.close();
      location.hash = '#/home';
      // A sign-in is also the moment to catch up: whoever just signed in wants
      // the rows the others added while this phone was closed.
      startAutoSync(onSyncStatus);
      // The day's ticket numbers are taken at sign-in, before the first sale:
      // a phone that reaches the desk with no signal already holds its block.
      ensureSerialBlocks();
      checkForNewBuild();
      // A sign-in on this device starts the idle clock: five quiet minutes and
      // the app locks, with the PIN set on the first lock.
      installLock();
      // syncNowFresh, not syncNow: a tick that fired a moment before this
      // sign-in started before there was a session, and its answer is
      // "signed-out" for a person who has just typed the right PIN.
      licenceTickNow().catch(() => null);
      syncNowFresh({ force: true })
        .then(async (r) => {
          if (r && !r.error && !r.offline && !r.skipped) {
            await reload();
            if (!screenBusy()) route(location.hash || '#/home');
          }
        })
        .catch((e) => logError('sync after sign-in', e));
      // And the manager has just proved who he is with his PIN on this device:
      // this is when every account's verifier is made sure of on the server.
      if (fresh.role === 'manager') {
        flushVerifiers()
          .then(() => checkManagerOnServer())
          .catch(() => {});
      }
      return;
    }
  };
  const goBtn = $('#pin-go');
  if (goBtn) goBtn.onclick = submit;
  $('#keypad', s.el).addEventListener('click', async (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    paint();
  });
}

// Is the manager's own account really missing from the server? The join list is
// the server's own answer, so this asks it rather than trusting a flag: a
// warning that shows on a healthy centre is worse than none.
// True when the phone and the server disagree about what this account is. Such
// an account sees a shorter list than it should, so it must not sign off the
// whole centre's money or cancel on its behalf: the app said its view was
// incomplete and then let it do exactly the things an incomplete view must not
// do. The repair runs on every sync; until it lands, these actions wait.
function roleInDoubt() {
  return isManager() && state.serverRole === 'seller' && state.roleRepair !== 'fixed';
}

function managerNotOnServer() {
  return isManager() && state.managerOnServer === false;
}

// An account is written field by field for the same reason a booking is: a
// screen that read the staff list an hour ago must not write its old copy of a
// PIN or a verifier back over a change made since.
// Pull the centre's staff list and merge it into this phone's. The server wins
// for the name, the role and whether the account is active, because those are
// the manager's decisions made on whichever phone he used; the PIN copy on this
// phone is never touched, since it is what signs someone in here.
async function refreshAccountsFromServer() {
  const centreKey = await meta.get('centreKey').catch(() => null);
  if (!centreKey) return;
  const r = await fetchAccounts(centreKey).catch(() => null);
  if (!r || r.error || !Array.isArray(r.accounts) || !r.accounts.length) return;
  let changed = 0;
  for (const a of r.accounts) {
    if (!a || !a.id) continue;
    const mine = state.accounts.find((x) => x.id === a.id);
    state.savingFromServer = true;
    if (!mine) {
      await saveAccount(a.id, {
        id: a.id,
        name: a.name || '',
        role: a.role || 'seller',
        verifier: a.verifier || '',
        pinv: a.pinv || '',
        active: a.active !== false,
      });
      changed += 1;
      continue;
    }
    const patch = {};
    if (a.name && a.name !== mine.name) patch.name = a.name;
    if (a.role && a.role !== mine.role) patch.role = a.role;
    if ((a.active !== false) !== (mine.active !== false)) patch.active = a.active !== false;
    if (Object.keys(patch).length) {
      await saveAccount(mine.id, patch);
      changed += 1;
    }
  }
  state.savingFromServer = false;
  if (changed) state.accounts = await store.list('account').catch(() => state.accounts);
}

async function saveAccount(id, fields) {
  const done = (await store.patch('account', id, fields)) || (await store.put('account', fields, id));
  // A staff account the server never hears about cannot sign in on another
  // phone: the second phone lists what the server holds, not what this one
  // knows. So an account the manager writes is pushed the moment it is written
  // — created, PIN changed, deactivated — instead of waiting for the next
  // manager sign-in, which is how «بائع T3» and «بائع T4» were invisible to the
  // other phone while tickets travelled fine.
  try {
    if (done && done.role && isManager() && done.verifier && !state.savingFromServer) {
      await pushAccountSafe({
        accountId: done.id,
        name: done.name,
        role: done.role,
        verifier: done.verifier,
        pinv: done.pinv || '',
        active: done.active !== false,
      });
    }
  } catch (e) {
    /* the local record stands; the next sync retries the push */
  }
  return done;
}

let managerPushTried = false;
async function checkManagerOnServer() {
  if (!isManager()) return;
  const centreKey = await meta.get('centreKey');
  const me = state.accounts.find((a) => a.role === 'manager');
  if (!centreKey || !me) return;
  const r = await fetchAccounts(centreKey).catch(() => null);
  if (!r || r.error) return; // say nothing when the answer is unknown
  state.managerOnServer = (r.accounts || []).some((a) => a.id === me.id);
  // A first push that failed used to leave the manager off the server for good:
  // nothing tried again, so no other phone could ever find him by name. One
  // attempt per boot, before the warning is drawn, is what makes the centre
  // repair itself the next time he opens the app.
  if (!state.managerOnServer && !managerPushTried) {
    managerPushTried = true;
    await pushAccountSafe(me).catch(() => {});
    const again = await fetchAccounts(centreKey).catch(() => null);
    if (again && !again.error) state.managerOnServer = (again.accounts || []).some((a) => a.id === me.id);
  }
  if (state.managerOnServer && !me.verifierPushed) {
    await saveAccount(me.id, { verifierPushed: true });
    await reload();
  }
  if (typeof renderHome === 'function' && location.hash === '#/home') renderHome();
}

// One account to the server, with the bulk push as the fallback: the first
// push from a manager whose own verifier is not there yet is refused, and the
// bulk push (which can repair) is what puts things right.
async function pushAccountSafe(a) {
  const r = await pushAccount(a);
  if (r && !r.error) return r;
  await flushVerifiers().catch(() => {});
  return r;
}

// Accounts created before a sync URL was set never reached the server. The
// manager's device retries them on the next successful sync.
let verifierServerChecked = false;
async function flushVerifiers(force = false) {
  if (!isManager()) return;
  const all = state.accounts.filter((a) => a.verifier);
  if (!all.length) return;
  // A local flag is not evidence. «verifierPushed» can be true on every account
  // while the server holds none of them — that is exactly how a centre ends up
  // with its records uploaded and a phone at the front door being told it has no
  // accounts. So the server is asked before the flags are believed: if it says
  // the centre has no accounts, they go up whatever the flags say.
  if (!force) {
    const pending = all.filter((a) => !a.verifierPushed);
    let serverEmpty = false;
    if (!pending.length && verifierServerChecked) return;
    try {
      const srv = await fetchAccounts(await meta.get('centreKey'));
      serverEmpty = !!(srv && !srv.error && Array.isArray(srv.accounts) && srv.accounts.length === 0);
      if (!srv || srv.error) {
        /* no answer: try again on the next sync */
      } else verifierServerChecked = !serverEmpty;
    } catch (e) {
      /* no answer: fall back to the flags, and the next sync asks again */
    }
    if (!pending.length && !serverEmpty) return;
  }
  // One request carries every verifier, so a centre whose accounts were made
  // before the server existed is repaired in a single step rather than luck.
  let r = await pushAllAccounts(all);
  for (let i = 0; i < 2 && (!r || !r.ok); i++) {
    await new Promise((res) => setTimeout(res, 1200 * (i + 1)));
    r = await pushAllAccounts(all);
  }
  if (r && r.ok) {
    for (const a of all) await saveAccount(a.id, { verifierPushed: true });
    await meta.set('verifierPushError', null);
    await reload();
    // A routine push is not news; a repair is. This toast used to sit over the
    // home screen every time the manager signed in.
    if (r.repaired) toast('الحسابات اتصلحت على السيرفر', 'ok');
    return;
  }
  await meta.set('verifierPushError', r && (r.status || r.error || 'unknown'));
}

// Tomorrow's guests who still need a reminder. One tap opens WhatsApp with a
// short message ready in the guest's language; the seller sends it himself.
const ARAB_NATIONS = ['EGY', 'SAU', 'ARE', 'KWT', 'QAT', 'BHR', 'OMN', 'JOR', 'LBN', 'IRQ', 'MAR', 'DZA', 'TUN', 'LBY', 'SDN', 'YEM', 'SYR', 'PSE'];

function reminderText(b) {
  const arab = ARAB_NATIONS.includes(String(b.nationality || '').toUpperCase());
  const when = `${fmtDate(b.tripDate)}${b.tripTime ? ' ' + b.tripTime : ''}`;
  if (arab) {
    // No site and no destination in the guest's reminder either: the trip name
    // is where the boat is going, and the boat and the time are what the guest
    // needs to be standing outside his hotel for.
    return `أهلاً ${b.firstName || ''}! فاكرينك بكرة ${when} على مركب ${boatPair(b.boatName)}. خليك في الفندق ${b.hotel || ''} غرفة ${b.room || ''} قبل الميعاد بنص ساعة، وهات جواز السفر معاك. ${state.centre.name || ''}`;
  }
  return `Hello ${b.firstName || ''}! Reminder for tomorrow ${when} on ${boatPair(b.boatName)}. / Erinnerung für morgen ${when} auf ${boatPair(b.boatName)}. Please be at ${b.hotel || ''} room ${b.room || ''} 30 minutes before, and bring your passport. / Bitte 30 Minuten vorher am Hotel ${b.hotel || ''}, Zimmer ${b.room || ''}, mit Reisepass. ${state.centre.name || ''}`;
}

function waLink(b) {
  const phone = String(b.guestPhone || '').replace(/[^0-9]/g, '');
  if (!phone) return '';
  return `https://wa.me/${phone}?text=${encodeURIComponent(reminderText(b))}`;
}

function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// --- home --------------------------------------------------------------

function groupTrips(list) {
  const map = new Map();
  for (const b of list) {
    const key = `${b.tripName} || ${b.boatName}`;
    const row = map.get(key) || { tripName: b.tripName, boatName: b.boatName, count: 0, heads: 0, dive: false, snorkel: false };
    row.count += 1;
    // The people on the boat, by the same count the boat list and the day sheet
    // print. A trip card that says «3 حجوزات» on a boat with nine guests is a
    // number nobody can use.
    row.heads += headsOf(b);
    // The badge comes from the trip itself, not from a flag the ticket may not
    // carry: every trip on the home screen was badged «غوص», snorkel trips
    // included, because the flag was the only thing asked.
    if (b.snorkelOnly || tripIsSnorkel(b.tripName)) row.snorkel = true;
    else row.dive = true;
    map.set(key, row);
  }
  return [...map.values()];
}

// Sync says nothing when it is working. A seller does not need a green word on
// his screen; he needs to know when his bookings are not leaving the phone.
// The name on the phone's home screen is the centre's name, not the one that
// was hard-coded into the manifest when the app was built: a second centre, a
// branch, or a centre that renamed itself after installing the app.
async function applyAppName() {
  const name = String((state.centre && state.centre.name) || '').trim();
  if (!name) return;
  const full = `${name} — حجوزات سنتر الغوص`;
  if (document.title !== full) document.title = full;
  const mt = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (mt) mt.setAttribute('content', name);
  const link = document.querySelector('link[rel="manifest"]');
  if (!link || link.dataset.forName === name) return;
  link.dataset.forName = name;
  try {
    const res = await fetch('manifest.webmanifest', { cache: 'force-cache' });
    if (!res.ok) return;
    const m = await res.json();
    const base = location.href.replace(/[^/]*$/, '');
    m.name = full;
    m.short_name = name;
    m.start_url = base;
    m.scope = base;
    m.icons = (m.icons || []).map((ic) => ({ ...ic, src: new URL(ic.src, base).href }));
    const url = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
    link.setAttribute('href', url);
  } catch (e) {
    /* the built-in manifest stays: a name is not worth a broken install */
  }
}

function syncBroken() {
  if (state.syncStatus === 'الحساب مش معروف على السيرفر') return true;
  // A busy server is a wait, not a fault: it answers 429 with the seconds it
  // wants, and the app says so quietly and comes back by itself.
  if (state.syncStatus === 'السيرفر مشغول') return false;
  // «البيانات مش بتتزامن» is a claim about the data, so it is only made after
  // the phone has failed to reach the server twice: one dropped request is a
  // request, not a fault.
  return state.syncStatus === 'تعذر المزامنة' && Number(state.syncFails) >= 2;
}

// Why the last attempt failed, in the words of the thing that failed. A bare
// «جرّب تاني» sent him looking at his connection while the fault was the
// server, and told a manager nothing he could act on.
function syncWhyText(why) {
  const en = getLang() === 'en';
  const s = String(why == null ? '' : why);
  if (s === 'offline')
    return en
      ? 'No connection — everything is saved on this phone and goes out the moment the network is back.'
      : 'مفيش نت — كل حاجة محفوظة على التليفون وهتتبعت لوحدها أول ما النت يرجع.';
  if (s === 'network' || s === '')
    return en
      ? 'The server is not answering — the data is safe on this phone and the app keeps trying.'
      : 'السيرفر مش بيرد — البيانات محفوظة على التليفون والتطبيق بيحاول لوحده.';
  if (s === 'no-url')
    return en ? 'The sync address is missing on this phone.' : 'عنوان المزامنة مش متسجل على التليفون ده.';
  const code = Number(s);
  if (code >= 500)
    return en
      ? 'The server had a fault — the data is safe on this phone and the app keeps trying.'
      : 'السيرفر وقع — البيانات محفوظة على التليفون والتطبيق بيحاول لوحده.';
  if (code === 404)
    return en ? 'The sync address does not answer.' : 'عنوان المزامنة مش موجود على السيرفر.';
  if (code === 400)
    return en
      ? 'The server refused the data — update the app, then try again.'
      : 'السيرفر رفض البيانات — حدّث التطبيق وجرّب تاني.';
  return en
    ? 'The server did not accept the last attempt — the data is safe on this phone and the app keeps trying.'
    : 'السيرفر مقبلش آخر محاولة — البيانات محفوظة على التليفون والتطبيق بيحاول لوحده.';
}

// A phone that has never synced has not failed: there is simply nothing there
// yet. That reads as one calm line. Red is kept for a sync that used to work
// and has stopped, which is the one he can act on.
function syncLine() {
  if (!syncBroken()) return '';
  // The account the server does not know is said as itself: «مش بتتزامن» sent
  // him looking at his connection while the fault was a missing account row.
  if (state.syncStatus === 'الحساب مش معروف على السيرفر') {
    // A brand-new account is not on the server for the first few seconds, and
    // the sentence sent the manager to the Octode panel, which is where
    // subscriptions live, not staff. Accounts are made in the app's own
    // «الحسابات» screen, so that is where it points — and while the first pull
    // is still running it says nothing at all, because nothing is wrong yet.
    if (!state.syncEverOk && state.awaitingFirstPull) return '';
    return `<div class="sync-row bad"><span id="sync-chip">الحساب لسه موصلش للسيرفر — المدير يضيفه من «الحسابات» في التطبيق</span><button class="link" id="sync-now">جرّب تاني</button></div>`;
  }
  const worked = !!state.syncEverOk;
  if (!worked)
    return `<div class="sync-row quiet"><span id="sync-chip">لسه محصلش مزامنة على الجهاز ده — البيانات محفوظة هنا</span><button class="link" id="sync-now">زامن دلوقتي</button></div>`;
  // The sentence says what failed. The button says what it does.
  return `<div class="sync-row bad"><span id="sync-chip">البيانات مش بتتزامن. ${esc(syncWhyText(state.syncWhy))}</span><button class="link" id="sync-now">زامن دلوقتي</button></div>`;
}

// The first pull of a phone that just joined, and the time of the last one. A
// seller opening the app straight after joining used to see a short day and no
// sign that the rest was still coming; now the screen says it is still fetching
// and then says when it last agreed with the centre.
// Twenty seconds is long enough for a phone on a boat's wifi to pull its first
// rows, and short enough that a phone that will never pull stops looking busy.
const FIRST_PULL_PATIENCE_MS = 20000;

// What this phone is allowed to see, said out loud. A seller's list is shorter
// on purpose; a manager whose list is shorter is a fault, and the app has to
// say which of the two he is looking at instead of leaving him to guess.
function scopeNote() {
  if (state.serverRole === 'seller' && isManager()) {
    // The reader here IS the manager. This used to be a red paragraph telling
    // him to go and fix his own role from a computer — a warning the app could
    // not clear and a dead end for the person paying for it. The phone now
    // pushes the centre's account rows again (the manager's row says manager),
    // asks the server for the role once more, and pulls the day again; the line
    // below reports that attempt instead of instructing him.
    repairRoleOnce();
    return state.roleRepair === 'fixed'
      ? ''
      : `<div class="sync-note-row bad" id="role-mismatch"><span>${
          state.roleRepair === 'failed'
            ? 'السيرفر لسه شايف الحساب ده بائع — التليفون بيحاول تاني مع كل مزامنة.'
            : 'بصلّح دور الحساب على السيرفر وبسترجع باقي حجوزات النهاردة…'
        }</span><button class="link" id="role-repair">صلّح الدور</button></div>`;
  }
  return '';
}

// One repair at a time: push the centre's accounts again (which carries this
// account's real role), then re-read the server's word on it. Runs once per
// mismatch and again only when the button is pressed, so a phone that cannot
// reach the server does not hammer it on every repaint.
let roleRepairBusy = false;
async function repairRoleOnce() {
  if (roleRepairBusy) return;
  roleRepairBusy = true;
  if (!state.roleRepair) state.roleRepair = 'trying';
  try {
    const all = (state.accounts || []).filter((a) => a && a.verifier);
    if (all.length) await pushAllAccounts(all);
    const key = await meta.get('centreKey');
    const r = key ? await fetchAccounts(key).catch(() => null) : null;
    const mine = state.account && state.account.id;
    const row = r && mine ? (r.accounts || []).find((a) => a.id === mine) : null;
    if (row && row.role) {
      state.serverRole = row.role;
      await meta.set('serverRole', row.role).catch(() => null);
      state.roleRepair = row.role === 'seller' ? 'failed' : 'fixed';
    } else {
      state.roleRepair = 'failed';
    }
  } catch (e) {
    state.roleRepair = 'failed';
  }
  roleRepairBusy = false;
  if (location.hash.startsWith('#/home')) renderHome();
}

// True when the subscription is not one the server accepts: the phone still
// works, but nothing it does reaches the server, and no line may say otherwise.
// One answer to «is this phone's data reaching the server», used by every screen
// that says something about syncing. The licence banner already treats an
// unknown centre and an unregistered one as the same state; this function did
// not, so the settings line could read «متزامن» under a banner that said the
// data never leaves the phone. Same fact, one place.
function syncStopped() {
  const lic = state.licence || {};
  return (
    lic.mode === 'readonly' ||
    lic.reason === 'unregistered' ||
    lic.reason === 'unknown-centre' ||
    lic.reason === 'no-licence'
  );
}

function syncNote() {
  const scope = scopeNote();
  // A phone that already has tickets on it is not still fetching them: the
  // waiting line outlived its own data and read as a broken app on the screen
  // he opens first.
  const hasData = !!(state.bookings && state.bookings.length) || !!(state.trips && state.trips.length);
  if (state.awaitingFirstPull && !hasData) {
    const waited = Date.now() - (state.firstPullSince || Date.now());
    if (waited < FIRST_PULL_PATIENCE_MS)
      return `${scope}<div class="sync-note-row waiting"><span class="spinner" aria-hidden="true"></span><span>بيجيب بيانات السنتر…</span></div>`;
    return `${scope}<div class="sync-note-row quiet" id="first-pull-late"><span>لسه محصلش مزامنة على الجهاز ده — اللي على التليفون شغال</span><button class="link" id="sync-now">جرّب تاني</button></div>`;
  }
  const at = state.lastSyncAt ? new Date(state.lastSyncAt) : null;
  const hh = at && !isNaN(at.getTime()) ? String(at.getHours()).padStart(2, '0') : '';
  const mm = at && !isNaN(at.getTime()) ? String(at.getMinutes()).padStart(2, '0') : '';
  // A centre whose subscription has lapsed keeps selling on the phone, and the
  // screen has to say plainly that none of it is leaving the phone: a manager
  // who reads «آخر مزامنة 14:13» believes the data is safe somewhere else, and
  // the day he loses a phone he finds out it never was.
  if (syncStopped()) {
    return `${scope}<div class="sync-note-row bad" id="sync-off"><span>${esc(
      t('المزامنة متوقفة لحد ما الاشتراك يتسجل'),
    )}</span></div>${
      hh ? `<div class="sync-note-row quiet" id="last-sync">${esc(t('آخر مزامنة حقيقية'))} ${hh}:${mm}</div>` : ''
    }`;
  }
  if (!at || isNaN(at.getTime())) return scope;
  // An old timestamp is a fault, and it used to be printed in the same grey as a
  // good one — the manager read «آخر مزامنة 09:12» as a fact about his data while
  // the red line above it was about the account's role, not about syncing. An
  // hour without a sync says so, in the colour a fault wears.
  const staleMin = Math.round((Date.now() - at.getTime()) / 60000);
  if (staleMin >= 60) {
    const hours = Math.floor(staleMin / 60);
    const age = hours >= 24 ? `${Math.floor(hours / 24)} ${t('يوم')}` : `${hours} ${t('ساعة')}`;
    return `${scope}<div class="sync-note-row bad" id="last-sync"><span aria-hidden="true">⚠</span><span>${esc(
      `${t('آخر مزامنة')} ${hh}:${mm} — ${t('فاضل')} ${age} ${t('من غير مزامنة')}`,
    )}</span><button class="link" id="sync-now">${esc(t('زامن دلوقتي'))}</button><button class="link" id="sign-again">${esc(t('ادخل تاني'))}</button></div>`;
  }
  return `${scope}<div class="sync-note-row done" id="last-sync">آخر مزامنة ${hh}:${mm}</div>`;
}

// One sync state, one line. The home draws it in one place and a sync that
// fails while he is looking at the home rewrites that same line, so the screen
// can never hold two messages about the same thing.
// How much room the floating nav bar actually takes at the bottom of this
// device. The stylesheet reserves a fixed amount, which is right on the phones
// it was measured on and short on one with a taller gesture bar — the last line
// then sits behind the bar with no way to scroll it clear. The bar is measured
// from the page itself, and the page's own bottom padding is set from that
// number plus a margin, so whatever the device reserves the last line clears it.
function measureNav() {
  const nav = document.querySelector('.bottom-nav');
  const root = document.documentElement;
  if (!nav) {
    root.style.removeProperty('--nav-clear');
    return;
  }
  const r = nav.getBoundingClientRect();
  if (!r.height) return;
  // The bar's own height, published: a label that wraps to two lines on a
  // narrow phone makes the bar taller, and every fixed strip that sits above it
  // is placed from this figure. Measuring it here is what keeps «مسح جواز
  // السفر» on two lines from covering the two buttons above it.
  root.style.setProperty('--nav-h', Math.ceil(r.height + 8) + 'px');
  const below = Math.max(0, window.innerHeight - r.bottom);
  root.style.setProperty('--nav-clear', Math.ceil(r.height + below + 20) + 'px');
  // The distance from the bottom of the window to the bar's top edge, which is
  // the exact room a screen has to keep clear. The other figure carries slack
  // for older rules; this one is the number the layout is measured against, so
  // the last line lands on the bar's edge instead of a hand's width above it.
  root.style.setProperty('--nav-top', Math.ceil(window.innerHeight - r.top) + 'px');
}
window.addEventListener('resize', () => measureNav());
window.addEventListener('orientationchange', () => measureNav());
// The bar is measured once at render, and a label that wraps after the fonts
// settle — or after the language changes — was measured too early: the reserve
// stayed at the one-line height and the last row of the screen slid under the
// bar. Watching the bar itself means the reserve follows it whenever it grows.
let navWatcher = null;
function watchNav() {
  const nav = document.querySelector('.bottom-nav');
  if (!nav || navWatcher === nav) return;
  navWatcher = nav;
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => measureNav());
    ro.observe(nav);
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => measureNav()).catch(() => null);
}

// The strip at the top of every screen. A sync that has stopped is the one thing
// he must not have to go looking for: it used to be written on the home screen
// only, so a phone that stopped sending said nothing at all on any other screen.
async function paintStripSync() {
  const el = document.getElementById('ts-sync');
  if (!el) return;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  // The dot is the queue, nothing else. It is red while there are rows on this
  // phone that the server has not confirmed, and it goes away when the last one
  // does. Before this it was red whenever the last attempt had failed, so a
  // phone that had already sent everything kept a red dot for good, and a phone
  // that had never had signal kept one too.
  const rows = await store.dirty().catch(() => null);
  const pending = Array.isArray(rows) ? rows.length : 0;
  if (!offline && pending === 0) {
    el.hidden = true;
    el.textContent = '';
    el.onclick = null;
    return;
  }
  el.hidden = false;
  const tickets = (rows || []).filter((r) => r && r.kind === 'booking').length;
  if (offline) {
    delete el.dataset.dot;
    el.dataset.state = 'quiet';
    const n = getLang() === 'en' ? String(tickets) : arDigits(tickets);
    el.textContent = tickets
      ? getLang() === 'en'
        ? `Offline — ${n} ticket${tickets === 1 ? '' : 's'} waiting`
        : `بدون نت — ${n} ${tickets === 1 ? 'تكت مستني' : 'تكتات مستنية'}`
      : pending
        ? getLang() === 'en'
          ? 'Offline — changes waiting'
          : 'بدون نت — البيانات مستنية'
        : getLang() === 'en'
          ? 'Offline'
          : 'بدون نت';
    el.title = getLang() === 'en' ? 'No connection — everything is saved on this phone' : 'مفيش نت — كل حاجة محفوظة على التليفون';
    el.onclick = null;
    return;
  }
  // A bare red dot, no words. He asked for the dot alone: it says "something is
  // waiting" and nothing more, and it is gone the moment the queue is empty.
  el.dataset.state = 'bad';
  el.dataset.dot = '1';
  el.textContent = '';
  el.title = getLang() === 'en' ? 'Rows on this phone have not reached the server — tap to try again' : 'فيه صفوف لسه ما وصلتش للسيرفر — دوس تحاول تاني';
  const retry = async () => {
    const r = await syncNow({ force: true });
    await paintStripSync();
    toast(
      r && r.error
        ? getLang() === 'en' ? 'Still not synced — try when the signal is back' : 'لسه مش متزامن — جرّب لما النت يرجع'
        : getLang() === 'en' ? 'Synced' : 'تمام، اتزامن',
      r && r.error ? 'err' : 'ok',
    );
  };
  el.onclick = retry;
  el.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') retry();
  };
}

// The strip has to follow the connection itself, not only a sync result: a phone
// that loses signal on the boat may not have tried to sync yet, and it still has
// to say so on whatever screen is open.
window.addEventListener('online', () => paintStripSync());
window.addEventListener('offline', () => paintStripSync());
// The strip follows the queue by itself: a row written a second ago is waiting
// before the next sync tick, and the dot has to say so without waiting for one.
// One indexed read every few seconds is nothing next to a sync request.
setInterval(() => paintStripSync(), 4000);

function paintSync() {
  paintStripSync();
  if ((location.hash || '#/home').split('?')[0] !== '#/home') return;
  const scr = document.querySelector('#app .screen');
  if (!scr) return;
  const noteBox = document.getElementById('sync-note');
  if (noteBox) noteBox.innerHTML = syncNote();
  const rows = [...scr.querySelectorAll('.sync-row')];
  const html = syncLine();
  if (!html) {
    rows.forEach((n) => n.remove());
    return;
  }
  if (rows.length) {
    rows[0].outerHTML = html;
    rows.slice(1).forEach((n) => n.remove());
  } else {
    scr.insertAdjacentHTML('beforeend', html);
  }
  const roleBtn = document.querySelector('#role-repair');
  if (roleBtn)
    roleBtn.onclick = () => {
      state.roleRepair = 'trying';
      repairRoleOnce();
    };
  // A session that has not moved for hours is not fixed by pressing retry: the
  // reviewer pressed it for five hours and nothing changed, and only a fresh
  // sign-in recovered. The line offers the sign-in beside it.
  const again = document.querySelector('#sign-again');
  if (again)
    again.onclick = () => {
      state.account = null;
      setSession(null);
      location.hash = '#/login';
      renderLogin();
    };
  const btn = document.querySelector('#sync-now');
  if (btn)
    btn.onclick = async () => {
      const r = await syncNow({ force: true });
      toast(
        r.error === 401
          ? 'الحساب لسه موصلش للسيرفر — المدير يضيفه من «الحسابات» في التطبيق'
          : r.error
            ? 'المزامنة فشلت'
            : r.offline
              ? 'مفيش نت'
              : `تم (${r.pushed || 0}↑ ${r.pulled || 0}↓)`,
        r.error ? 'err' : 'ok',
      );
      await reload();
      renderHome();
    };
}

// What a seller hands over at the end of the day, and what the machine took:
// two lines, never one number with two kinds of money in it. The close prints
// the same cash figure, so the screen he reads at eight and the paper he signs
// cannot disagree.
// Exactly one tip is open at a time: a tap on a marker closes whatever was open
// and opens its own, a second tap on the same marker closes it, and a tap
// anywhere else closes them all. Nothing is open when a screen first draws.
function closeTips() {
  document.querySelectorAll('.qwrap.open').forEach((w) => w.classList.remove('open'));
}
// A line must fit on the screen whatever its length. The tip is a small panel at
// the foot of the screen, full width, wrapping as much as it needs, so it is
// never cut by an edge. The row it belongs to is moved to the middle of the
// screen first, so the panel can never sit on the text it is explaining.
function placeTip(wrap) {
  if (!wrap || !wrap.getBoundingClientRect) return;
  const r = wrap.getBoundingClientRect();
  const low = r.top > window.innerHeight - 300;
  const high = r.top < 120;
  if (low || high) {
    const y = window.scrollY + r.top - window.innerHeight * 0.42;
    window.scrollTo({ top: Math.max(0, y) });
  }
}
document.addEventListener('click', (e) => {
  const q = e.target && e.target.closest ? e.target.closest('.qmark') : null;
  if (!q) { closeTips(); return; }
  const wrap = q.parentElement;
  const wasOpen = !!(wrap && wrap.classList.contains('open'));
  closeTips();
  if (wrap && !wasOpen) { wrap.classList.add('open'); placeTip(wrap); }
});
window.addEventListener('resize', closeTips);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTips(); });

// A «؟» on the figure itself: each number explains itself, in one line, in his
// words. Small and quiet, the same weight as the marker that was already on the
// card — a marker is not a button and must not make a row taller.
const Q_LINES = {
  paid: 'محصّل النهاردة = فلوس التكتات اللي اتعملت النهاردة.',
  booking: 'حجز = عدد التكتات اللي على اليوم ده.',
  guest: 'ضيف = عدد الضيوف على التكتات دي، كبار وأطفال ورضّع.',
  trip: 'رحلة = عدد الرحلات اللي بتمشي النهاردة.',
  cancel: 'ملغي = حجوزات اتلغت ومش هتطلع الرحلة.',
  noshow: 'مجاش = ضيوف حجزوا ومجابوش.',
  refund: 'رجع للضيوف = فلوس رجعت للضيوف النهاردة، كاش أو فيزا.',
  handover: 'اللي هيتسلّم = كل كاش دخل النهاردة، حتى لو على تكت قديم، ناقص اللي رجع للضيوف.',
  machine: 'الماكينة النهاردة = فلوس الفيزا والتحويل اللي دخلت النهاردة، ناقص اللي رجع منها.',
  cashin: 'كاش داخل النهاردة = كل كاش دخل النهاردة على أي تكت، قبل ما ننقص اللي رجع.',
  drawer: 'اللي في إيدك النهاردة = كاش داخل ناقص كاش رجع.',
  counted: 'اللي عدّيته وسلّمته = الرقم اللي عدّيته في إيدك وسلّمته.',
  collected: 'تحصيل = فلوس تكتات النهاردة اللي اتحصّلت. التكتات والضيوف بتاريخ الرحلة، والفلوس بتاريخ الاستلام.',
  refunded: 'استرجاع = فلوس رجعت للضيوف النهاردة، كاش وفيزا.',
  due: 'الباقي = اللي لسه على الضيوف ومحدش دفعه.',
  ticketdue: 'الباقي = اللي لسه على الضيف.',
  cashback: 'رجع للضيوف كاش = كاش بس رجع للضيوف؛ الفيزا ليها سطرها.',
  machine2: 'ماكينة وتحويل = الفيزا والتحويل: اللي دخل واللي رجع؛ مش كاش فمش في الإيد.',
  diff: 'الفرق = عدّيت أقل أو أكتر من المتوقع بكام.',
  closediff: 'الفرق عن أول تقفيل = لو اليوم اتقفل أكتر من مرة، الرقم ده بيقول اتغيّر بكام.',
  repaired: 'اتظبط من الدفعات = الأرقام اتحدّثت لوحدها من الدفعات بعد ما اليوم اتقفل.',
  overpaid: 'دفع زيادة = فلوس اتحصّلت أكتر من سعر التكت، وبتترجع أو بتتحوّل لتكت تاني.',
  written: 'مشطوب = الباقي اللي المدير شطبه، مش هيترجع.',
  role: 'الدور = المدير بيشوف كل حاجة، والبائع بيشوف حجوزاته بس.',
  stop: 'إيقاف = الحساب بيتقفل من الدخول، وحجوزاته بتفضل مكانها.',
  backup: 'النسخة الاحتياطية = ملف فيه كل حاجة، بيتقرأ تاني لو التطبيق اتمسح.',
  revenue: 'إيراد الرحلات = سعر التكتات نفسها، مش اللي اتحصّل.',
};
// A centre code is read out and typed by hand, group by group. A plain string
// broke in the middle of a group («-8BZR» starting a line), so every hyphen is
// a place the line may break and nothing else is.
function codeHtml(code) {
  return esc(String(code || '')).replace(/-/g, '-<wbr>');
}

// The «؟» is gone from every screen. He said it plainly: the circles are not how
// this app explains itself — half of them opened nothing, the rest opened a
// bubble somewhere else on the screen — and an explanation belongs in the words
// of the thing it explains, or in the confirmation of the action. One function
// draws them all, so one function stops drawing them; the lines it used to show
// stay in Q_LINES for the screens that put them into a hint.
function qmark(key) {
  return '';
}

// Draw the screen that is open, from the state as it is now. A refund lands in
// the ledger after the screen was built, and the home tile that says what to
// hand over must be the number he is holding, not the one from before.
let appBooted = false;
function repaintNow() {
  try {
    // Never while the app is still opening: the boot draws its own screens and a
    // repaint from inside the first read would put the splash back.
    if (!appBooted) return;
    if (state.moneyPending || state.moneySettling) return;
    const app = document.querySelector('#app');
    if (!state.account || !app || app.classList.contains('hidden')) return;
    // Never over a form he is typing in. This repaint runs after every sync, and
    // a form's values live in its boxes: redrawing it from the state emptied it
    // under his hands, which is how a name he had just typed disappeared with
    // nothing tapped. The form also keeps its own copy now, but the shortest
    // road is not to touch it at all.
    const here = String(location.hash || '#/home');
    // A screen holding a form he is typing in is never redrawn under him. The
    // sellers screen was not on this list, and a sync landing while he typed a
    // new employee wiped the name and the PIN by itself.
    if (/^#\/(trip|review|new|edit|sellers)(\/|\?|$)/.test(here)) return;
    route(here);
  } catch (e) {}
}

// The card machine's money, and nothing else. The hand-over figure that used to
// sit above it is gone: a seller does not hand money over on a screen that
// works it out for him, and the manager never hands anything over at all. The
// cash question lives where he put it — one answer per ticket, and one carried
// amount on the seller's own screen.
function machineCard(sellerId) {
  const day = todayISO();
  const card = cardOn(day, sellerId || null);
  if (!card.length) return '';
  const figs = (list) => list.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join(' · ');
  return `<div class="home-cash"><span>${esc(t('الماكينة النهاردة'))}</span><b dir="ltr">${figs(card)}</b></div>`;
}

// What a seller still owes the drawer: the cash he took on his own tickets and
// has not said he handed over. Cash only — the drawer holds cash — and a cash
// refund he paid back comes off it, because it came out of the same money. It
// carries across days: every day starts fresh except this one number.
function ticketHanded(b) {
  return !!(b && b.handover && b.handover.at);
}
function ticketCash(b) {
  if (!b) return 0;
  const recorded = (state.payments || []).filter((p) => p && p.bookingId === b.id && !p.refund).reduce((n, p) => n + Number(p.amount || 0), 0);
  const base = (b.payMethod || 'cash') === 'cash' ? Math.round((Number(b.amountPaid || 0) - recorded) * 100) / 100 : 0;
  const rows = (state.payments || [])
    .filter((p) => p && p.bookingId === b.id)
    .filter((p) => (p.refund ? p.method || '' : p.method || b.payMethod || 'cash') === 'cash')
    .reduce((n, p) => n + Number(p.amount || 0), 0);
  return Math.round((base + rows) * 100) / 100;
}
// What this person is holding on this ticket: only the money he took himself.
// The ticket's total is a different question — the manager's collections on the
// same ticket are the manager's money, not cash in the seller's pocket.
function ticketCashOf(b, who) {
  if (!b) return 0;
  const rows = (state.payments || []).filter((p) => p && p.bookingId === b.id && !p.refund);
  const mine = rows.filter((p) => !p.byId || p.byId === who);
  const mineCash = mine
    .filter((p) => (p.method || b.payMethod || 'cash') === 'cash')
    .reduce((n, p) => n + Number(p.amount || 0), 0);
  // The money handed over at the desk when the ticket was written belongs to
  // the seller who wrote it, less every collection already recorded on it.
  const base = b.sellerId === who && (b.payMethod || 'cash') === 'cash'
    ? Math.max(0, Math.round((Number(b.amountPaid || 0) - rows.reduce((n, p) => n + Number(p.amount || 0), 0)) * 100) / 100)
    : 0;
  return Math.round((base + mineCash) * 100) / 100;
}

function handoverDue(sellerId) {
  const by = new Map();
  for (const b of state.bookings || []) {
    if (!b || b.sellerId !== sellerId) continue;
    if (ticketHanded(b)) continue;
    const cash = ticketCashOf(b, sellerId);
    if (Math.round(cash * 100) === 0) continue;
    const cur = b.currency || currency();
    by.set(cur, Math.round(((by.get(cur) || 0) + cash) * 100) / 100);
  }
  return [...by.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
}

function handoverCard() {
  if (!isSeller() || !state.account) return '';
  const me = state.account;
  const due = handoverDue(me.id);
  const pending = (state.handovers || []).filter((h) => h.sellerId === me.id && h.status === 'pending');
  const figList = (list) => list.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join(' · ');
  const pendingBlock = pending.length
    ? pending
        .map(
          (h) => `<div class="card handover-due" style="border-color:rgba(240,180,41,.5)">
        <div class="drawer-big"><span>${esc(t('مستني تأكيد المحاسب'))}</span><b dir="ltr">${figList(h.amount || [])}</b></div>
        <p class="hint" style="margin:8px 0 0">${esc(t('سلّمت المبلغ ده ومستني المحاسب يأكّد إنه استلمه. مش بيتحسب إنه اتسلّم غير لما يأكّد من حسابه.'))}</p>
      </div>`,
        )
        .join('')
    : '';
  if (!due.length) return pendingBlock;
  return `${pendingBlock}<div class="card handover-due">
    <div class="drawer-big"><span>${esc(t('عليك تسلّم — كل الأيام'))}</span><b dir="ltr">${figList(due)}</b></div>
    <p class="hint" style="margin:8px 0 10px">${esc(t('سلّم المبلغ ده للمحاسب. هو اللي بيأكّد الاستلام من حسابه، والورقة بتتطبع بعدها.'))}</p>
    <button class="primary" id="handover-yes" type="button">${esc(t('سلّمت'))}</button>
  </div>`;
}

// One question per ticket, and nothing else: the money on that ticket has gone
// into the drawer or it has not.
function handBox(b) {
  if (!isSeller() || !state.account || b.sellerId !== state.account.id) return '';
  if (Math.round(ticketCashOf(b, state.account.id) * 100) === 0) return '';
  const on = ticketHanded(b);
  const pending = (state.handovers || []).some((h) => h.status === 'pending' && (h.tickets || []).includes(b.id));
  // The seller does not mark his own money received any more: it is received
  // when the person who took it says so. This line says where the ticket stands.
  const label = on ? t('اتسلّم') : pending ? t('مستني التأكيد') : t('لسه في إيدك');
  return `<div class="hand-box"><span class="hand-q">${esc(t('فلوس التكت'))}</span><span class="chip${on ? ' ok' : pending ? ' warn' : ''}">${esc(label)}</span></div>`;
}

function bindHandover(root = $('#app')) {
  bindHandoverConfirm(root);
  for (const btn of root.querySelectorAll('[data-hand]')) {
    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const bk = state.bookings.find((x) => x.id === btn.dataset.id);
      if (!bk || !isSeller() || !state.account || bk.sellerId !== state.account.id) return;
      const yes = btn.dataset.hand === 'yes';
      if (yes === ticketHanded(bk)) return;
      await patchBk(bk.id, { handover: yes ? { at: stampLocal(), byId: state.account.id, byName: state.account.name } : null });
      route(location.hash || '#/home');
    };
  }
  const yes = $('#handover-yes');
  if (yes)
    yes.onclick = async () => {
      const me = state.account || {};
      const mine = (state.bookings || []).filter((b) => b.sellerId === me.id && !ticketHanded(b) && Math.round(ticketCashOf(b, me.id) * 100) !== 0);
      if (!mine.length) return;
      // The seller says he is handing it over; the money is not his any more, but
      // it is not received either. The request waits for the receiver's own
      // confirmation, and only that writes the handover onto the tickets.
      const by = new Map();
      for (const b of mine) {
        const cur = b.currency || currency();
        by.set(cur, Math.round(((by.get(cur) || 0) + ticketCashOf(b, me.id)) * 100) / 100);
      }
      const amount = [...by.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
      if (!amount.length) return;
      const pendingSame = (state.handovers || []).filter((h) => h.sellerId === me.id && h.status === 'pending');
      if (pendingSame.length) return toast(t('فيه تسليم مستني التأكيد — استنى المحاسب يأكّده'), 'warn');
      await store.put('handover', {
        id: uid(),
        sellerId: me.id,
        sellerName: me.name,
        at: new Date().toISOString(),
        day: todayISO(),
        tickets: mine.map((b) => b.id),
        amount,
        status: 'pending',
      });
      await reload();
      syncNow();
      toast(t('اتسجل — مستني تأكيد المستلم'), 'ok');
      route(location.hash || '#/home');
    };
}

function renderHome() {
  if (!state.account) return renderLogin();
  // Nothing has come back from the server yet on this phone. The day's figures
  // are unknown, not zero: a manager who signs in and reads «0 رحلة · €0» has
  // been told his centre sold nothing today, which is a claim, not a blank. It
  // says it is fetching instead, and only while the first answer is still out.
  const waitedMs = state.firstPullSince ? Date.now() - state.firstPullSince : 0;
  const firstPull = !state.syncEverOk && !!state.awaitingFirstPull && waitedMs < 12000;
  const mine = visibleBookings();
  // A cancelled guest is not on the boat and his money is not in the day: the
  // counts on this card have to say the same thing the revenue already does.
  const today = mine.filter((b) => b.tripDate === todayISO() && !b.cancelled);
  // His own figures, for the band under the list: his trips, his guests, his
  // money. Nothing of anybody else's work is in those three numbers.
  const myTrips = groupTrips(today);
  // The trips on the card are the whole centre's, not one seller's: a seller
  // opening the app in the morning read «مفيش رحلات» while three boats were
  // going out and his colleagues had sold onto all of them. What he sees of
  // other people's tickets is the head count on the boat — no money, no names.
  const allToday = state.bookings.filter((b) => b.tripDate === todayISO() && !b.cancelled);
  const trips = groupTrips(allToday);
  // The boats that go out today are also the schedule's, before anyone has sold
  // a seat on them.
  for (const e of scheduleOn(todayISO())) {
    if (!e || !e.tripName) continue;
    if (trips.some((x) => x.tripName === e.tripName && x.boatName === e.boatName)) continue;
    const snorkel = tripIsSnorkel(e.tripName);
    trips.push({ tripName: e.tripName, boatName: e.boatName, count: 0, heads: 0, dive: !snorkel, snorkel });
  }
  // The same head count the day sheet and the coast guard's notice print, so the
  // number on the phone and the number on the paper are one number.
  const guests = sum(today, (b) => headsOf(b));
  // What is still owed on today's tickets, per currency. The assistant's screen
  // carries a balance and nothing else about money: the collections, the
  // refunds and the cash in the drawer are not his to read.
  const dueFigs = (() => {
    const m = new Map();
    for (const b of today) {
      const cur = b.currency || currency();
      const left = Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
      if (!left) continue;
      m.set(cur, Math.round(((m.get(cur) || 0) + left) * 100) / 100);
    }
    if (!m.size) m.set(currency(), 0);
    return [...m.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  })();
  // Revenue is counted in the money the guest actually paid: one figure per
  // currency on today's bookings. Nothing is converted here, so the card can
  // never show one number that is really two currencies added together.
  // Cash basis: the count above is today's trips, the money beside it is money
  // that came in today — including a remainder paid today on a ticket written
  // last week. Two different bases, each on its own line, so the drawer and the
  // boat list can both be true at once.
  // What today's tickets have taken, the figure the day close prints as «تحصيل
  // في اليوم ده على تكتات اليوم». The home tile used to subtract every refund of
  // the day from it — two different bases — and printed «€ -55» at the top of
  // the screen for a day whose drawer held €105.
  const rev = (() => {
    const day = todayISO();
    const me = isSeller() ? state.account && state.account.id : null;
    const m = new Map();
    for (const b of state.bookings || []) {
      if (!b || b.cancelled) continue;
      if (String(b.tripDate || '').slice(0, 10) !== day) continue;
      if (me && b.sellerId !== me) continue;
      const cur = b.currency || currency();
      // A seller's tile is the money HE took today, not everything his tickets
      // collected: the manager's collections on the same tickets are the
      // manager's money, and counting them here made the seller's day read €50
      // when he had held €15.
      const mine = me ? ticketCashOf(b, me) : Number(b.amountPaid || 0);
      m.set(cur, Math.round(((m.get(cur) || 0) + mine) * 100) / 100);
    }
    return [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCur);
  })();
  const revFigs = rev.length ? rev : [{ cur: currency(), total: 0, count: 0 }];
  // A refund is money that moved today, and the tile said nothing about it: a
  // manager looking at home after one cancellation saw a day that never
  // happened. The line names what went back, in the same shape the close
  // uses, and only appears when something did.
  const refundLine = (() => {
    const back = refundsOn(todayISO(), isSeller() ? state.account && state.account.id : null);
    if (!back.size) return '';
    const figs = [...back.entries()]
      .filter(([, v]) => Math.abs(v) > 0.004)
      .sort(byCur)
      .map(([cur, total]) => money(total, cur));
    if (!figs.length) return '';
    return `<div class="home-cash"><span>${esc(t('رجع للضيوف النهاردة'))}</span><b dir="ltr">${figs
      .map((f) => `<span class="nw">${esc(f)}</span>`)
      .join(' · ')}</b></div>`;
  })();
  // The day's trips are the live ones. A day whose only ticket was cancelled
  // is not an empty day: it had a booking and it had a cancellation, and the
  // card says so instead of reading like a morning nobody has opened yet.
  const cancelledToday = state.bookings.filter((b) => b && b.tripDate === todayISO() && b.cancelled);

  // His own job first. Everything he already had is still here, under a second
  // heading, so nothing has to be hunted for and nothing was taken away.
  const job = [];
  // What today actually needs, not a second copy of the tool list.
  const cancelAsks = state.bookings.filter((b) => b.cancelAsk && !b.cancelled);
  const priceAsks = state.bookings.filter((b) => b.priceAsk && !b.cancelled);
  const owedToday = moneyTotals(dueOf(today), 'amountPaid');
  // The manager's door to a new ticket is the first chip of his own row, in the
  // colour the bookings button used to carry: there is no button under the trip
  // list and none at the top of the bookings screen any more. «مسح QR للصعود»
  // is here and not in the row below.
  // What is still owed, with a count only when somebody owes something, and
  // one search that reaches tickets from any month.
  const owedCount = owedBookings().length;
  // A seller closes his own day, so his row carries تقفيل اليوم like the
  // manager's. البوت لست is not repeated here: his nav tab already opens it.
  if (isSeller())
    // Boarding IS the seller's door: he wrote the ticket, so he is the one who
    // puts that guest on the boat, and the scanner lets him do it with no camera
    // and no signal. The entry was hidden here while the screen let him in, so
    // the only way to reach it was to type the address.
    // No close on a seller's screen at all: the day is closed by the accountant
    // or the manager, and the seller's money leaves his hands when he hands it
    // over, not when he closes a day he does not own.
    job.push(['#/closes', ' ' + t('سجل تقفيل الأيام')], ['#/mysales', ' مبيعاتي الشهرية']);
  if (isSeller() || isManager()) job.push(['#/ratings', ' ' + t('التقييمات')], [`#/owed`, ` ${t('الباقي')}${owedCount ? ` (${owedCount})` : ''}`], ['#/search', ` ${t('دوّر على تكت')}`]);
  if (isAccountant())
    // His work is the money: the day's accounts, the close, and the file he
    // takes away. No booking, no ticket, no price.
    job.push(
      ['#/accounts', ' ' + t('الحسابات')],
      ['#/owed', ' ' + t('الفلوس اللي لسه متحصّلتش')],
      ['#/close', ' ' + t('تقفيل اليوم')],
      ['#/closes', ' ' + t('سجل تقفيل الأيام')],
      // Every ticket in the centre, by name, serial, hotel or number: the
      // accountant checks what the sellers wrote, so the search is his too.
      ['#/search', ' ' + t('دوّر على تكت')],
    );
  if (isAssistant())
    // No close for the assistant. It is the screen that writes the day's count,
    // and a count is the manager's or the accountant's signature: he was able to
    // open it from his own home and rewrite the number on a closed day.
    job.push(
      // A new ticket is his counter job, and the button that used to open one
      // from the bookings screen is gone: this is his own door to it.
      ['#/new', ' حجز جديد'],
      ['#/report', ' ' + t('تقرير مبيعات')],
      ['#/excel', ' تصدير Excel'],
      ['#/owed', ' ' + t('الباقي')],
      ['#/reception', ' ' + t('ورقة الرسابشن')],
      ['#/list', ' ' + t('الحجوزات')],
      ['#/notify', ' ' + t('إشعار CDWS')],
    );
  if (isManager()) {
    if (cancelAsks.length) job.push([`#/list?cancels=1`, ` طلبات الإلغاء (${cancelAsks.length})`]);
    if (priceAsks.length) job.push([`#/list?price=1`, ` طلبات تعديل السعر (${priceAsks.length})`]);
    const noShows = state.bookings.filter((b) => b.noShow).length;
    if (noShows) job.push([`#/noshow`, ` ${t('اللي مجاش')} (${noShows})`]);
    job.push(['#/close', ' ' + t('تقفيل اليوم')]);
    if (trips.length) job.push(['#/schedule', ` رحلات النهارده (${trips.length})`]);
    if (!job.length) job.push(['#/manager', ' لوحة المدير']);
  }
  const quick = [];
  // The scan and the Excel file are the manager's here; the assistant reaches
  // the scan from his own row, and a seller has neither.
  if (isManager()) quick.push(['#/new', ' حجز جديد'], ['#/excel', ' تصدير Excel']);
  if (isManager()) {
    // No «لوحة المدير» chip: the التقارير tab under his thumb opens the same
    // screen, and two doors to one room read as two different rooms.
    quick.push(['#/today', ' تكتات النهاردة'], ['#/report', ' تقرير مبيعات'], ['#/sellers', ' الحسابات'], ['#/lists', ' القوائم'], ['#/notify', ' إشعار CDWS']);
  }

  // The day's numbers live on the manager's dashboard, not here: this screen is
  // the work in front of him — which trips go out, and what he has to do about
  // them. Two copies of the same figure on two screens read like two sources.
  page(
    `<h2 class="section">رحلات النهارده</h2>
    <div class="trip-card">
      ${trips.length
        ? trips
            .map(
              (tr) => `<button class="trip-row" data-trip="${esc(tr.tripName)}" data-boat="${esc(tr.boatName)}">
                <span class="trip-main">
                  <span class="trip-name">${esc(tr.tripName || '—')}</span>
                  <span class="trip-boat"><span class="tb-kind">${esc(t('مركب'))}</span> ${esc(boatPair(tr.boatName) || '—')}</span>
                </span>
                <span class="trip-meta">
                  ${tr.dive ? '<span class="pill dive">غوص</span>' : ''}
                  ${tr.snorkel ? '<span class="pill snorkel">سنوركل</span>' : ''}
                </span>
              </button>`,
            )
            .join('')
        : `<div class="empty">${firstPull ? esc(t('بنجيب رحلات النهاردة…')) : esc(t('مفيش رحلات متسجلة النهاردة'))}${
            cancelledToday.length
              ? esc(` · ${cancelledToday.length} ${cancelledToday.length === 1 ? t('حجز اتلغى') : t('حجوزات اتلغت')}`)
              : ''
          }</div>`}
    </div>
    <div id="sync-note">${syncNote()}</div>
    ${firstPull ? `<div class="stat-grid home-band">
      <div class="stat"><b class="rev-figs">…</b><span>${esc(t('رحلات النهاردة'))}</span></div>
      <div class="stat"><b class="rev-figs">…</b><span>${esc(t('ضيوف النهاردة'))}</span></div>
      <div class="stat rev money inrow"><b class="rev-figs">…</b><span>${esc(t('محصّل النهاردة'))}</span></div>
    </div>
    <p class="hint center">${esc(t('بنجيب أرقام النهاردة من السيرفر — ثانية واحدة.'))}</p>` : ''}
    ${isSeller() && !firstPull ? `<div class="stat-grid home-band">
      <div class="stat">${statCard(myTrips.length, 'trip', { noMark: true })}</div>
      <div class="stat">${statCard(guests, 'guest', { noMark: true })}</div>
      <div class="stat rev money inrow"><b class="rev-figs">${revFigs.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join('')}</b><span>${esc(t('محصّل النهاردة'))}</span></div>
    </div>${refundLine}${machineCard(state.account && state.account.id)}${handoverCard()}` : ''}
    ${isAssistant() && !firstPull ? `<div class="stat-grid home-band">
      <div class="stat">${statCard(trips.length, 'trip', { noMark: true })}</div>
      <div class="stat">${statCard(guests, 'guest', { noMark: true })}</div>
      <div class="stat rev money inrow"><b class="rev-figs">${dueFigs.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join('')}</b><span>${esc(t('الباقي النهاردة'))}</span></div>
    </div>` : ''}
    ${(isManager() || isAccountant()) && !firstPull ? `<div class="stat-grid home-band">
      <div class="stat">${statCard(trips.length, 'trip', { noMark: true })}</div>
      <div class="stat">${statCard(guests, 'guest', { noMark: true })}</div>
      <div class="stat rev money inrow"><b class="rev-figs">${revFigs.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join('')}</b><span>${esc(t('محصّل النهاردة'))}</span></div>
    </div>${pendingHandoverRows()}${refundLine}${machineCard(null)}` : ''}
    ${isAssistant() ? `<button class="primary" data-go="#/reception">${esc(t('ورقة الرسابشن والطباعة'))}</button>` : ''}
    ${(() => {
      // One row, one heading. Two headings over one list of buttons made the
      // screen read as two jobs, and he asked for everything under the heading
      // that is already there. The order is the counter first — a new ticket,
      // what is still owed, the day close, today's trips — then the manager's
      // reports and setup. The heading keeps its own wording.
      const newTicket = quick.filter(([go]) => go === '#/new');
      const rest = quick.filter(([go]) => go !== '#/new');
      const all = [...newTicket, ...job, ...rest];
      if (!all.length) return '';
      // The account warning stands above the day's work, not under it: it is
      // about the account itself, and under a taller block of buttons it was
      // pushed off the screen and a toast could land across its sentence.
      return `${managerNotOnServer() ? `<div class="warn">حسابك لسه موصلش للسيرفر، فالتليفونات التانية مش هتلاقي اسمك.
      <button class="chip-btn" id="push-again">حاول تاني</button></div>` : ''}
    <h2 class="section">شغلك النهارده</h2>
    <div class="quick-row job-row">${all.map(([go, label]) => `<button class="quick job${go === '#/new' ? ' quick-primary' : ''}" data-go="${go}"${licenceStops(go)}>${label}</button>`).join('')}</div>`;
    })()}
    `,
    { active: 'home', action: { go: '#/settings', icon: icon('gear'), label: 'الإعدادات' } },
  );
  paintSync();
  bindHandover($('#app'));
  const again = $('#push-again');
  if (again)
    again.onclick = async () => {
      await flushVerifiers();
      await reload();
      renderHome();
      toast(managerNotOnServer() ? 'لسه موصلش — جرّب تاني بعد شوية' : 'حسابك بقى على السيرفر', managerNotOnServer() ? 'err' : 'ok');
    };
  for (const row of $$('.trip-row')) {
    row.onclick = () => {
      state.listPrefilter = { date: todayISO(), trip: row.dataset.trip, boat: row.dataset.boat };
      location.hash = '#/list';
    };
  }
}

function bookingRow(b, { withSeller = false } = {}) {
  const cancelBtns =
    isManager() && b.cancelAsk && !b.cancelled
      ? `<span class="row-cancel"><button class="chip-btn" data-cancel-ok="${esc(b.id)}">موافقة</button><button class="chip-btn" data-cancel-no="${esc(b.id)}">رفض</button></span>`
      : '';
  // A cancelled ticket with nothing on it printed a struck-through «€ 0»: a row
  // that only says zero. The amount is printed when there is an amount.
  const amount =
    showMoney() && (isManager() || canEdit(b)) && !(b.cancelled && !Number(b.amountPaid || 0))
      ? `<span class="row-amount${b.cancelled ? ' cancelled' : ''}">${esc(money(b.amountPaid, b.currency))}</span>`
      : '';
  // Who still owes: the same two numbers the ticket prints, nothing new.
  // A written-off balance is not owed. The ticket row said «عليه باقي €40» after
  // the write-off while the owed screen and the day close both said nothing was
  // owed, and two screens disagreeing about the same €40 is what he spots first.
  const dueNow = b.writtenOff ? 0 : Number(b.price || 0) - Number(b.amountPaid || 0);
  // A guest who never turned up owes nothing to a row: the row already says
  // «مجاش» in its own chip, and a second chip for the same fact read as two
  // problems. One state, one chip.
  const owes =
    !b.noShow && !b.cancelled && dueNow > 0
      ? `<span class="chip warn">${esc(t('عليه باقي'))} ${esc(money(dueNow, b.currency))}</span>`
      : '';
  // Three states he reads at a glance: paid, still owes, cancelled. Colour and
  // a word together, because colour alone says nothing to a colour-blind eye
  // and nothing at all in a black-and-white print.
  // A written-off balance is its own state: the guest never paid the rest and
  // the centre decided not to collect it, so «Paid» on his row is a lie the desk
  // reads every time it opens the list.
  const st = b.cancelled ? 'cancelled' : b.noShow ? 'noshow' : b.writtenOff ? 'written' : dueNow > 0 ? 'due' : 'paid';
  const stChip =
    st === 'cancelled'
      ? `<span class="chip st-chip off">${esc(t('ملغي'))}</span>`
      : st === 'noshow'
        ? `<span class="chip st-chip off">${esc(t('مجاش'))}</span>`
        : st === 'written'
          ? `<span class="chip st-chip">${esc(t('مشطوب'))}${qmark('written')}</span>`
          : st === 'due'
            ? ''
            : `<span class="chip st-chip ok">${esc(t('مدفوع'))}</span>`;
  // The seller's own question sits under his ticket row, outside the link: a
  // button inside an anchor opens the ticket instead of answering.
  const hbox = handBox(b);
  const rowHtml = `<a class="row stack st-${st}" href="#/booking/${esc(b.id)}">
    <span class="row-main">
      <span class="row-title">${esc(partyLabel(b))} ${stChip}</span>
      <span class="row-sub serial-line" dir="ltr">${esc(b.serial)}</span>
      <span class="row-sub">${esc(b.tripName || '—')} · ${esc(boatPair(b.boatName) || '—')} · ${esc(t('غرفة'))} ${esc(b.room || '—')}${b.cancelAsk && !b.cancelled ? ` · <span class="chip">${esc(t('طلب إلغاء'))}</span>` : ''}</span>
      <span class="row-sub">${esc(b.hotel || '—')}${withSeller && b.sellerName ? ' · ' + esc(b.sellerName) : ''}${owes ? ' ' + owes : ''}</span>
    </span>
    ${amount}
    ${cancelBtns}
  </a>`;
  return hbox ? `<div class="hand-item">${rowHtml}${hbox}</div>` : rowHtml;
}

// Approving or refusing a cancellation from the list, without opening the
// booking first: the queue the manager's home points at.
function bindCancelQueue(root = $('#app')) {
  for (const btn of root.querySelectorAll('[data-cancel-ok]')) {
    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const bk = state.bookings.find((x) => x.id === btn.dataset.cancelOk);
      if (!bk || !isManager()) return;
      if (isPastBooking(bk)) return toast(t('التكت ده فات — الإلغاء مقفول'), 'err');
      const ask = bk.cancelAsk || {};
      const paid = Math.round(Number(bk.amountPaid || 0) * 100) / 100;
      const cur = bk.currency || currency();
      // Approving a seller's request is a cancellation like any other: the day
      // may be closed, and a paid ticket must be asked where the money went
      // before it goes. This door used to skip all of it and leave «Refund €0»
      // beside a guest who had paid €50.
      const closedDay = dayClosedFor(bk.tripDate, bk.sellerId);
      const afterClose = closedDay.length > 0;
      if (afterClose && MONEY_RULES.cancelAfterClose === 'manager' && !isManager()) {
        return toast(t('اليوم ده مقفول — المدير بس اللي يعدّل فيه'), 'err');
      }
      const go = await askOk({
        title: 'إلغاء الحجز',
        body: `${bk.firstName || ''} ${bk.lastName || ''}${afterClose ? ' — اليوم ده مقفول، والتقفيل المحفوظ مش هيتغير، والإلغاء هيتكتب تحته بعلامة «بعد التقفيل».' : ''}`,
        ok: 'أيوه، الغيه',
      });
      if (!go) return;
      let moneyKind = '';
      let movedTo = '';
      let refundMethod = '';
      if (paid > 0) {
        const answer = await askCancelMoney(paid, cur);
        moneyKind = (answer && answer.kind) || '';
        movedTo = (answer && answer.movedTo) || '';
        refundMethod = (answer && answer.method) || '';
        if (!moneyKind) return toast(t('الإلغاء ماتمّش — التكت زي ما هو'), 'err');
      }
      await patchBk(bk.id, {
        cancelled: {
          at: stampLocal(),
          byId: state.account.id,
          byName: state.account.name,
          reasonCode: ask.reasonCode || '',
          reasonLabel: ask.reasonLabel || '',
          reason: ask.reason || '',
          money: moneyKind,
          moneyAmount: moneyKind ? paid : 0,
          moneyCurrency: cur,
          movedTo: moneyKind === 'credited' ? movedTo : '',
        },
        cancelAsk: null,
      });
      // Money that went back is a row in the ledger, exactly as the manager's own
      // cancel writes it, so the day close and the drawer both see it.
      if (moneyKind === 'refunded' && paid > 0) {
        await store.put('payment', {
          id: uid(),
          bookingId: bk.id,
          serial: bk.serial || '',
          amount: -paid,
          currency: cur,
          at: new Date().toISOString(),
          byId: state.account.id,
          byName: state.account.name,
          day: todayISO(),
          refund: true,
          method: refundMethod,
        });
      }
      await logEvent(`${t('لغى حجز')} ${logWho(bk)}${reasonText(ask) ? ` — ${reasonText(ask)}` : ''}`, { kind: 'booking', targetId: bk.id, reasonCode: ask.reasonCode || '' });
      if (afterClose) {
        await logEvent(
          `بعد التقفيل: ${moneyKind === 'refunded' && paid > 0 ? 'إلغاء ومرتجع' : 'إلغاء'} تكت ${bk.serial || ''} · ${money(paid, cur)} · ${state.account.name || ''} · ${fmtTime(stampLocal())}`,
          { kind: 'afterclose', targetId: String(bk.tripDate || '').slice(0, 10), serial: bk.serial || '', amount: paid, currency: cur },
        );
      }
      // The guest's page keeps its link and loses the guest: a cancelled ticket
      // must not stay readable on a paper that may end up in a bin.
      if (QR_LINKS && bk.qrToken) publishGuestTicket(bk.qrToken, { cancelled: true, centreName: (state.centre && state.centre.name) || '', serial: bk.serial || '' }).catch(() => null);
      await reload();
      syncNow();
      toast('اتلغى');
      route(location.hash || '#/list');
    };
  }
  for (const btn of root.querySelectorAll('[data-cancel-no]')) {
    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const bk = state.bookings.find((x) => x.id === btn.dataset.cancelNo);
      if (!bk || !isManager()) return;
      await patchBk(bk.id, { cancelAsk: null });
      await logEvent(`رفض طلب إلغاء حجز ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast('اترفض');
      route(location.hash || '#/list');
    };
  }
}

// --- new booking, step 1: the passport ---------------------------------

// The three steps of one ticket, in one order on every screen, and each of them
// a real step: «مسح» takes a passport, «رحلة» is the form, «تكت» is the ticket
// that was written. They used to be drawn with no handler at all, so tapping a
// step did nothing and the same three words appeared in a different order on
// three screens.
function stepTabs(step) {
  const tab = (key, label, icon) =>
    `<button type="button" class="seg-item ${step === key ? 'on' : step === 'ticket' && key !== 'ticket' ? 'done' : ''}" data-step="${key}">${icon} ${label}</button>`;
  return `<div class="seg s3" id="step-tabs">
    ${tab('scan', 'مسح', '')}
    ${tab('trip', 'رحلة', '')}
    ${tab('ticket', 'تكت', '')}
  </div>`;
}

// One handler for the three steps, bound once on the app container so a redraw
// never leaves it behind.
let stepTabsBound = false;
function bindStepTabs() {
  if (stepTabsBound) return;
  stepTabsBound = true;
  on($('#app'), 'click', '#step-tabs [data-step]', (e, el) => {
    const step = el.dataset.step;
    if (step === 'scan') {
      state.scan = null;
      location.hash = '#/new';
      return;
    }
    if (step === 'trip') {
      location.hash = '#/trip';
      return;
    }
    // «تكت» is the ticket that was written: the one this screen is about, or the
    // last one written, or the list of them when there is none.
    const here = String(location.hash || '').match(/#\/booking\/([^/?]+)/);
    const id = (here && here[1]) || state.lastTicketId || '';
    location.hash = id ? `#/booking/${id}` : '#/list';
  });
}

// The two prices on a trip. The seller sets them from the booking form, where
// he is standing when he needs them; the manager can reach the same sheet from
// the lists screen.
function tripPricesSheet(item, done) {
  if (!item) return;
  // The prices on a trip are the manager's, and this sheet writes them. The
  // seller's form no longer carries the link, but the function is the door that
  // has to be locked: a future screen that calls it must not be able to open it
  // either.
  if (!isManager()) {
    toast('أسعار الرحلات عند المدير', 'warn');
    return;
  }
  const cur = item.currency || currency();
  const s = sheet(`<div class="pad form">
    <h3>أسعار ${esc(item.name)}</h3>
    <label>${esc(t('سعر الكبير'))}<input id="tp-price" type="number" inputmode="decimal" step="0.01" value="${item.price == null ? '' : esc(String(item.price))}"></label>
    <label>${esc(t('سعر الطفل'))}<input id="tp-child" type="number" inputmode="decimal" step="0.01" value="${item.priceChild == null ? '' : esc(String(item.priceChild))}" placeholder="زي الكبير"></label>
    <label>${esc(t('سعر الرضيع'))}<input id="tp-infant" type="number" inputmode="decimal" step="0.01" value="${item.priceInfant == null ? '' : esc(String(item.priceInfant))}" placeholder="فاضي = ببلاش"></label>
    <label>العملة<select id="tp-cur">${['EUR', 'USD', 'EGP']
      .map((c) => `<option value="${c}" ${cur === c ? 'selected' : ''}>${c}</option>`)
      .join('')}</select></label>
    <label class="check"><input type="checkbox" id="tp-fixed" ${item.fixed ? 'checked' : ''}><span>سعر ثابت — البائع مايغيّروش، وأي سعر تاني محتاج موافقة المدير</span></label>
    <button class="primary" id="tp-save">احفظ</button>
  </div>`);
  $('#tp-save', s.el).onclick = async () => {
    const price = String($('#tp-price', s.el).value || '').trim();
    const child = String($('#tp-child', s.el).value || '').trim();
    const infant = String($('#tp-infant', s.el).value || '').trim();
    const c = $('#tp-cur', s.el).value;
    const fixed = !!($('#tp-fixed', s.el) && $('#tp-fixed', s.el).checked);
    const patch = {
      price: price === '' ? null : readNumber(price),
      priceChild: child === '' ? null : readNumber(child),
      // An infant takes a place on the boat, so it can carry a price of its own.
      // Empty is what the app did before there was a field at all: the infant is
      // free, and no trip that already exists changes when this ships.
      priceInfant: infant === '' ? null : readNumber(infant),
      currency: c,
      // A fixed price is the manager's number: from now on the ticket takes it
      // and a seller who needs another one asks for it.
      fixed: fixed && price !== '',
    };
    await store.patch('list', item.id, patch);
    await logEvent(
      `غيّر أسعار ${item.name}: كبير ${price === '' ? 'بدون' : money(readNumber(price), c)}${
        child === '' ? '' : ` · طفل ${money(readNumber(child), c)}`
      }${infant === '' ? '' : ` · رضيع ${money(readNumber(infant), c)}`}${fixed && price !== '' ? ' · سعر ثابت' : ''}`,
      { kind: 'list', targetId: item.id },
    );
    await reload();
    syncNow();
    s.close();
    toast('اتحفظت');
    if (typeof done === 'function') done(patch);
  };
}

// A trip used to be a name you could stop or delete and nothing else: a typo in
// its name, or a site that moved, stayed for ever. This is the edit path, and it
// keeps the one rule the delete already keeps: a trip's name is how every ticket
// and every schedule entry points at it, so the name only changes while nothing
// points at it. Prices and sites change whenever he likes.
function tripEditSheet(item, done) {
  if (!item) return;
  if (!isManager()) {
    toast('الرحلات عند المدير', 'warn');
    return;
  }
  const used = (state.bookings || []).filter((b) => b.tripName === item.name).length +
    (state.schedule || []).filter((x) => x.tripName === item.name).length;
  const sites = item.sites || [];
  const s = sheet(`<div class="pad form">
    <h3>تعديل ${esc(item.name)}</h3>
    <label>${esc(t('الاسم'))}<input id="te-name" value="${esc(item.name || '')}" ${used ? 'disabled' : ''}></label>
    ${
      used
        ? `<p class="hint">${esc(`الاسم عليه ${used} ${used === 1 ? 'حاجة' : 'حاجات'} (تكت أو مدخل جدول) — مايتغيرش غير لما مفيش حاجة عليه. الأسعار والمواقع بتتغير عادي.`)}</p>`
        : ''
    }
    <label>${esc(t('الاسم بالإنجليزي'))}<input id="te-nameen" dir="ltr" value="${esc(item.nameEn || '')}"></label>
    <label>${esc(t('الموقع ١'))}<input id="te-s1" value="${esc(sites[0] || '')}"></label>
    <label>${esc(t('الموقع ٢'))}<input id="te-s2" value="${esc(sites[1] || '')}"></label>
    <label>${esc(t('الموقع ٣'))}<input id="te-s3" value="${esc(sites[2] || '')}"></label>
    <button class="primary" id="te-save">احفظ</button>
  </div>`);
  $('#te-save', s.el).onclick = async () => {
    const name = String($('#te-name', s.el).value || '').trim();
    if (!name) return fieldError($('#te-name', s.el), t('اكتب الاسم'));
    const nameEn = String($('#te-nameen', s.el).value || '').trim();
    const nextSites = ['te-s1', 'te-s2', 'te-s3'].map((id) => String($(`#${id}`, s.el).value || '').trim());
    const patch = { nameEn, sites: nextSites };
    const renamed = !used && name !== item.name;
    if (renamed) patch.name = name;
    if (renamed) {
      // The id is built from the name, so a rename moves the record: the new id
      // carries the same prices, sites and state, and the old one goes.
      const newId = listId('trip', name);
      await store.put('list', { ...item, ...patch, id: newId }, newId, { revive: true });
      await store.remove(item.id).catch(() => null);
      await logEvent(`عدّل رحلة ${item.name} → ${name}`, { kind: 'list', targetId: newId });
    } else {
      await store.patch('list', item.id, patch);
      await logEvent(`عدّل رحلة ${item.name}`, { kind: 'list', targetId: item.id });
    }
    await reload();
    syncNow();
    s.close();
    toast('اتحفظت');
    if (typeof done === 'function') done(patch);
  };
}

// Adult or child: the trip carries both prices and the switch fills the price
// field from the one he picked. He can still type over it.
document.addEventListener('click', (e) => {
  const pricesBtn = e.target.closest && e.target.closest('#trip-prices-btn');
  if (pricesBtn) {
    if (!isManager()) return;
    const form = document.getElementById('trip-form');
    if (!form) return;
    const sel = form.querySelector('[name="tripName"]');
    const trip = state.lists.find((l) => l.type === 'trip' && l.name === (sel && sel.value));
    if (!trip) return toast('اختار الرحلة الأول', 'err');
    tripPricesSheet(trip, (patch) => {
      const kindEl = form.querySelector('#pax-type-input');
      const priceEl = form.querySelector('[name="price"]');
      const val = (kindEl && kindEl.value) === 'child' ? patch.priceChild : patch.price;
      if (priceEl && val != null && val !== '') priceEl.value = String(val);
    });
    return;
  }
  const btn = e.target.closest && e.target.closest('#pax-type [data-pax]');
  if (!btn) return;
  const form = document.getElementById('trip-form');
  if (!form) return;
  const kind = btn.dataset.pax;
  for (const b of form.querySelectorAll('#pax-type [data-pax]')) b.classList.toggle('on', b === btn);
  const hidden = form.querySelector('#pax-type-input');
  if (hidden) {
    hidden.value = kind;
    // A hidden input fires nothing of its own: the draft would keep the old
    // choice, and reopening the ticket would put the price back on the adult.
    hidden.dispatchEvent(new Event('input', { bubbles: true }));
    hidden.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // The price is the trip's two prices times the party, worked out in paintPay
  // from the trip and this switch. Nothing here writes the box directly: that
  // put the single child price on a two-head ticket and made the app's own sum
  // look like a number the seller had typed.
});

function renderNew() {
  if (!canSell()) return goHome();
  // The ticket in his hand is not thrown away by walking back to the scanner:
  // the step tabs sit on every screen, and tapping «مسح» used to leave him with
  // no ticket to return to. The draft is cleared where a ticket ends, not where
  // he looks at a camera.
  page(
    `${stepTabs('scan')}
    <div class="capture-box">
      <div class="cap-hint"><span class="cap-icon"></span>وجّه جواز السفر جوه الإطار.<br>والسطرين اللي تحت — الـ MRZ — لازم يبقوا جوه الإطار كمان.</div>
    </div>
    <button class="cyan" id="cam-btn"> تصوير جواز السفر</button>
    <div class="link-row">
      <button class="link" id="file-btn">أو صورة من الجهاز</button>
      <button class="link" id="nid-btn">بطاقة رقم قومي</button>
    </div>
    <button class="ghost" id="no-pp-btn">مش معاه جواز سفر</button>
    <div id="draft-note"></div>
    <input type="file" id="file-input" accept="image/*" hidden>`,
    { active: 'new', back: '#/home' },
  );

  bindStepTabs();
  $('#cam-btn').onclick = openCamera;
  $('#file-btn').onclick = () => $('#file-input').click();
  $('#file-input').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (readInFlight) return; // a second tap while a read is running changes nothing
    await runRead((onProgress) => scanner.readImage(file, onProgress));
  };
  // A draft from an earlier visit is offered, never forced: he can carry on
  // with it or throw it away from here, so a stale one cannot sit in the way of
  // a fresh ticket.
  readDraft().then((d) => {
    const box = $('#draft-note');
    if (!box || !d || !d.v) return;
    const who = [d.v.firstName, d.v.lastName].filter(Boolean).join(' ').trim();
    box.innerHTML = `<div class="card draft-note"><div>فيه مسودة محفوظة${who ? ` لـ ${esc(who)}` : ''} — ${esc(
      d.v.tripDate ? fmtDate(d.v.tripDate) : '',
    )}</div>
      <div class="btn-row"><button class="chip-btn" id="draft-go">كمّل المسودة</button>
      <button class="chip-btn" id="draft-bin">امسحها</button></div></div>`;
    const go = $('#draft-go');
    if (go)
      go.onclick = () => {
        state.draft = d.passport || { noPassport: true, namesVerified: false };
        // The one door the draft is allowed through, and it carries the values
        // with it: the session is seeded from the stored draft, so the screen
        // fills from what he left behind rather than from an empty form.
        state.continueDraft = true;
        state.tripDraft = (d && d.v) || null;
        location.hash = '#/trip';
      };
    const bin = $('#draft-bin');
    if (bin)
      bin.onclick = async () => {
        await dropDraft();
        box.innerHTML = '';
        toast('المسودة اتمسحت');
      };
  });
  // A quiet way in for the passport he has to type: the two MRZ lines by hand.
  // It is a link under the buttons, not a third button beside them.
  $('#nid-btn').onclick = nationalIdSheet;
  $('#no-pp-btn').onclick = () => {
    // A ticket already in progress keeps what he typed: this button starts a
    // no-passport ticket, it does not throw away the one behind him. Only a
    // screen with nothing on it is reset.
    if (ticketInProgress()) return (location.hash = '#/trip');
    state.scan = null;
    state.continueDraft = false;
    state.tripDraft = null;
    state.draft = { noPassport: true, namesVerified: false };
    location.hash = '#/trip';
  };
}

// One sentence while the passport is being read. The passes have names in the
// scanner, but a seller does not need to watch them go by: «قراءة سادسة» reads
// as six failed tries on a screen that is supposed to be quicker than typing.
function stepText() {
  return 'جاري القراءة';
}

// One read at a time. A second tap on the camera or the file picker while a
// read is running is ignored instead of starting a second read over the top of
// the first, and the busy overlay is cleared on every exit path.
let readInFlight = false;

async function runRead(reader) {
  if (readInFlight) return null;
  readInFlight = true;
  // Nothing from the last read survives into this one: the fields, the result
  // and the sheet are the previous passport's, and the seller is looking at a
  // new one.
  state.scan = null;
  let skipped = false;
  const handle = busy('جاري القراءة', {
    onSkip: () => {
      if (skipped) return;
      skipped = true;
      readInFlight = false;
      handle.done();
      // The road a guest without a passport already takes, not a dead end —
      // and a ticket already typed keeps its fields.
      state.scan = null;
      if (!ticketInProgress()) {
        state.continueDraft = false;
        state.tripDraft = null;
        state.draft = { noPassport: true, namesVerified: false };
      }
      location.hash = '#/trip';
    },
  });
  try {
    const out = await reader((st) => handle.text(stepText(st)));
    handle.done();
    if (skipped) return null;
    // Nothing fills unless the MRZ itself validated: two 44-character lines with
    // the document number, date of birth, expiry and composite check digits all
    // passing. A half-filled form with a wrong name is worse than an empty one,
    // because the seller has no reason to look twice at a name that is already
    // there.
    // The composite check is deliberately not required. It is computed over the
    // raw OCR text, and one mangled character in the MRZ — Z read as 2, B as 8 —
    // fails it even when every field is right and its own check digit passes;
    // requiring it would have refused a correct read. The three field checks and
    // a surname are what a passport has to prove.
    const mrzOk = !!(out && out.fields && !out.loose && out.check && out.check.docNumber && out.check.dob && out.check.expiry && String(out.fields.lastName || '').trim());
    if (mrzOk) {
      // The passport image never leaves the reader: the canvas is dropped here,
      // before anything is kept, and only the parsed fields go on.
      const { image, ...fields } = out;
      if (image) {
        image.width = 0;
        image.height = 0;
      }
      state.scan = { ...fields, source: out.source || 'ocr', at: new Date().toISOString() };
      // A scan is the most expensive thing a seller does on this screen, so it
      // is written down at once: leaving the app from the review screen, or a
      // reload for a new version, used to lose the passport he had just read.
      state.draft = { ...(state.draft || {}), ...out.fields, namesVerified: false };
      saveDraft({
        ...(state.tripDraft || {}),
        firstName: out.fields.firstName || '',
        lastName: out.fields.lastName || '',
        dob: out.fields.dob || '',
        passportNumber: out.fields.passportNumber || '',
        nationality: out.fields.nationality || '',
      });
      location.hash = '#/review';
      return out;
    }
    sheet(`<div class="pad">
        <h3>الصورة مش واضحة، جرّب تاني</h3>
        <p class="muted">مقدرتش أقرأ السطرين اللي تحت جواز السفر، ومش هحط أي بيانات من غيرهم. صوّر تاني وإيدك ثابتة والنور على السطرين، أو صوّر جواز السفر من الجهاز، أو اكتب رقم البطاقة القومي.</p>
        <button class="primary" data-close>تمام</button>
      </div>`);
    return null;
  } catch (e) {
    toast('حصل خطأ في القراءة: ' + (e.message || e), 'err');
    return null;
  } finally {
    handle.done();
    readInFlight = false;
  }
}

// The camera is the one part of a ticket a phone can take away by itself: a
// permission answered once, an icon installed from an older address, a window
// that never asked. A seller who cannot scan cannot sell, so a failure here
// opens a door instead of a toast that is gone before he has read it.
const CAM_WHY = {
  blocked: 'كروم واخد الكاميرا مرفوضة للموقع ده، ومش هيسألك تاني. دوس على علامة القفل جنب العنوان ← أذونات ← الكاميرا ← السماح، وبعدين افتح التطبيق تاني.',
  denied: 'المتصفح رفض فتح الكاميرا للتطبيق ده. لو اخترت «مش دلوقتي» قبل كده، مش هيسألك تاني — صلّحها من أذونات الموقع في كروم.',
  unsupported: 'المتصفح اللي فاتح التطبيق مش بيسمح له يفتح الكاميرا من جواه.',
  none: 'مفيش كاميرا متاحة على الجهاز ده.',
  busy: 'الكاميرا مشغولة بتطبيق تاني. اقفله وجرب تاني.',
  failed: 'حصل خطأ وانت بتحاول تفتح الكاميرا.',
};

// Chrome stops asking once the site's camera is blocked, and the refusal then
// looks exactly like a phone with no camera. The permission state is the one
// thing that tells them apart, and it is what the message has to say.
async function camBlocked() {
  try {
    if (!navigator.permissions || !navigator.permissions.query) return false;
    const st = await navigator.permissions.query({ name: 'camera' });
    return st && st.state === 'denied';
  } catch (e) {
    return false;
  }
}

function camWhy(e) {
  const n = String((e && e.name) || '');
  if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') return 'denied';
  if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') return 'none';
  if (n === 'NotReadableError' || n === 'TrackStartError') return 'busy';
  return 'failed';
}

// Every way out of a dead camera, in one place: the phone's own camera app
// through a capture input (that one needs no permission inside the app), the
// gallery, and the one sentence that fixes the installed icon.
function cameraHelp(why) {
  const s = sheet(`<div class="pad">
      <h3>الكاميرا مش بتفتح</h3>
      <p class="muted">${esc(CAM_WHY[why] || CAM_WHY.failed)}</p>
      <button class="primary" id="cam-native">افتح كاميرا الموبايل</button>
      <button class="ghost" id="cam-file">صورة من الجهاز</button>
      ${why === 'blocked' ? '' : '<p class="hint">لو لسه مش بتفتح: افتح octode.net في كروم واسمح بالكاميرا مرة واحدة.</p>'}
      <button class="ghost" data-close>رجوع</button>
      <input type="file" accept="image/*" capture="environment" id="cam-cap" hidden>
    </div>`);
  const cap = $('#cam-cap', s.el);
  $('#cam-native', s.el).onclick = () => cap.click();
  cap.onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    s.close();
    if (f) await runRead((onProgress) => scanner.readImage(f, onProgress));
  };
  $('#cam-file', s.el).onclick = () => {
    s.close();
    const fi = $('#file-input');
    if (fi) fi.click();
  };
}

async function openCamera() {
  const s = sheet(`<div class="cam-wrap" id="cam-wrap">
      <video id="cam" playsinline autoplay muted></video>
      <div class="cam-guide" id="cam-guide"></div>
      <div class="cam-hint">خلّي السطرين اللي تحت جواز السفر جوه الإطار</div>
      <div class="cam-actions">
        <button class="ghost" data-close>إلغاء</button>
        <button class="primary" id="shoot">التقط</button>
      </div>
    </div>`);
  const video = $('#cam', s.el);
  // Not every browser hands the page a camera object at all; asking it for one
  // here would be a TypeError dressed up as a refusal.
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    s.close();
    return cameraHelp('unsupported');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (e) {
    s.close();
    const why = camWhy(e);
    const blocked = (why === 'denied' || why === 'failed') && (await camBlocked());
    return cameraHelp(blocked ? 'blocked' : why);
  }
  video.srcObject = stream;
  try {
    await video.play();
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    s.close();
    return cameraHelp('busy');
  }
  const wrap = $('#cam-wrap', s.el);
  const ratio = video.videoWidth / video.videoHeight;
  wrap.style.aspectRatio = String(ratio);
  // The frame sits at the top of the picture, where his eye is when the phone is
  // held over a passport lying on the table: he lines the MRZ band up with it
  // instead of reaching for the middle of the screen.
  const guide = { left: 0.03, top: 0.04, width: 0.94, height: 0.34 };
  const g = $('#cam-guide', s.el);
  g.style.left = guide.left * 100 + '%';
  g.style.top = guide.top * 100 + '%';
  g.style.width = guide.width * 100 + '%';
  g.style.height = guide.height * 100 + '%';
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  s.el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || e.target === s.el) stop();
  });
  const shoot = $('#shoot', s.el);
  shoot.onclick = async () => {
    if (readInFlight || shoot.disabled) return;
    shoot.disabled = true;
    await runRead(async () => {
      const r = await scanner.readFrame(video, guide);
      // The frame is in hand, so the camera has done its job: the sheet closes
      // the moment the read starts, and what is left on the screen is one
      // sentence and the way out of it — nothing written over a live frame.
      stop();
      s.close();
      return { ...r, source: 'camera' };
    });
  };
}

// Typing by hand is one route. The two MRZ lines are offered inside it as the
// faster way to fill the fields, not as a third option beside the camera.
// --- the Egyptian national ID ------------------------------------------
//
// Fourteen digits carry the birth date, the sex and the governorate, and they
// are the number the guest is checked against at the gangway. The seller types
// them, the app reads what it can from them, and the digits go on the ticket
// where a passport number would sit — a boat list with an empty passport column
// tells the boat master nothing.
const NID_GOV = {
  '01': 'القاهرة', '02': 'الإسكندرية', '03': 'بورسعيد', '04': 'السويس', '11': 'دمياط', '12': 'الدقهلية',
  '13': 'الشرقية', '14': 'القليوبية', '15': 'كفر الشيخ', '16': 'الغربية', '17': 'المنوفية', '18': 'البحيرة',
  '19': 'الإسماعيلية', '21': 'الجيزة', '22': 'بني سويف', '23': 'الفيوم', '24': 'المنيا', '25': 'أسيوط',
  '26': 'سوهاج', '27': 'قنا', '28': 'أسوان', '29': 'الأقصر', '31': 'البحر الأحمر', '32': 'الوادي الجديد',
  '33': 'مطروح', '34': 'شمال سيناء', '35': 'جنوب سيناء', '88': 'خارج مصر',
};

// What the fourteen digits say, or exactly what is wrong with them. Nothing is
// guessed: digits that do not make a real date are refused with the reason,
// never written into a ticket.
function readNationalId(raw) {
  const digits = String(raw || '').replace(/\s+/g, '');
  if (!digits) return { error: 'اكتب الـ14 رقم' };
  if (!/^\d+$/.test(digits)) return { error: 'الأرقام بس — شيل أي حرف أو مسافة أو شرطة' };
  if (digits.length !== 14) return { error: `الرقم لازم 14 خانة — ده ${digits.length}` };
  const c = digits[0];
  if (c !== '2' && c !== '3') return { error: 'أول رقم لازم 2 (مواليد 1900) أو 3 (مواليد 2000)' };
  const yy = Number(digits.slice(1, 3));
  const mm = Number(digits.slice(3, 5));
  const dd = Number(digits.slice(5, 7));
  const year = (c === '2' ? 1900 : 2000) + yy;
  if (mm < 1 || mm > 12) return { error: `الشهر في الرقم (${String(mm).padStart(2, '0')}) مش شهر حقيقي` };
  const days = new Date(year, mm, 0).getDate();
  if (dd < 1 || dd > days) return { error: `اليوم في الرقم (${String(dd).padStart(2, '0')}) مش يوم في الشهر ده` };
  const dob = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  if (dob > todayISO()) return { error: `تاريخ الميلاد في الرقم (${dob}) في المستقبل` };
  const sex = Number(digits[12]) % 2 === 1 ? 'M' : 'F';
  const gov = NID_GOV[digits.slice(7, 9)] || '';
  return { ok: true, digits, dob, sex, gov };
}

function nationalIdSheet() {
  const s = sheet(`<div class="pad form">
    <h3>بطاقة رقم قومي</h3>
    <p class="muted">اكتب الـ14 رقم اللي على البطاقة. التطبيق بياخد منهم تاريخ الميلاد والنوع، وبيحط الرقم مكان رقم جواز السفر على التكت والبوت لست.</p>
    <label>الرقم القومي<input id="nid-input" dir="ltr" inputmode="numeric" maxlength="14" autocomplete="off" placeholder="3xxxxxxxxxxxxx"></label>
    <div id="nid-out" class="check-out"></div>
    <button class="primary" id="nid-go">التالي — الاسم والتكت</button>
    <button class="ghost" data-close>إلغاء</button>
  </div>`);
  const input = $('#nid-input', s.el);
  const out = $('#nid-out', s.el);
  const show = () => {
    const r = readNationalId(input.value);
    if (r.error) {
      out.innerHTML = `<div class="err">${esc(r.error)}</div>`;
      return null;
    }
    const sexAr = r.sex === 'M' ? 'ذكر' : 'أنثى';
    out.innerHTML = `<div class="ok-line">تاريخ الميلاد ${esc(fmtDate(r.dob))} · ${sexAr}${r.gov ? ' · ' + esc(r.gov) : ''}</div>`;
    return r;
  };
  input.oninput = () => {
    input.value = String(input.value || '').replace(/[^0-9]/g, '').slice(0, 14);
    show();
  };
  $('#nid-go', s.el).onclick = () => {
    const r = show();
    if (!r) return;
    state.scan = {
      source: 'nid',
      idCard: true,
      gov: r.gov,
      // Same shape a passport read produces, so the review screen, the ticket
      // and the boat list need no second code path. The name is the one thing
      // fourteen digits cannot carry: the seller types it on the next screen.
      fields: {
        firstName: '',
        lastName: '',
        dob: r.dob,
        sex: r.sex,
        nationality: 'EGY',
        issuingCountry: 'EGY',
        passportNumber: r.digits,
        passportExpiry: '',
      },
      at: new Date().toISOString(),
    };
    s.close();
    location.hash = '#/review';
  };
}

function fieldFailures(check) {
  if (!check || check.error) return ['mrz'];
  const map = { docNumber: 'passportNumber', dob: 'dob', expiry: 'passportExpiry', personal: 'personal', composite: 'composite' };
  return Object.entries(map)
    .filter(([k]) => check[k] === false)
    .map(([, v]) => v);
}

function fieldLabel(f) {
  return (
    {
      passportNumber: 'رقم جواز السفر',
      dob: 'تاريخ الميلاد',
      passportExpiry: 'تاريخ انتهاء جواز السفر',
      personal: 'الرقم الشخصي',
      composite: 'الرقم الشامل',
      mrz: 'السطور',
      lastName: 'اسم العائلة',
      firstName: 'الاسم الأول',
      tripDate: 'التاريخ',
      tripName: 'الرحلة',
      boatName: 'المركب',
      hotel: 'الفندق',
      room: 'رقم الغرفة',
      price: 'السعر',
      certLevel: 'مستوى الشهادة',
      certOrg: 'جهة إصدار الشهادة',
    }[f] || f
  );
}

// --- new booking, step 1 continued: review the read --------------------

function renderReview() {
  const scan = state.scan;
  // A deep link to this screen with nothing scanned used to drop the manager on
  // the camera, which reads as the wrong screen rather than as "nothing is in
  // progress". It goes to the list, and says why.
  if (!scan) {
    toast('مفيش مسح في النص — ابدأ تكت جديد', 'warn');
    return (location.hash = '#/list');
  }
  const f = scan.fields;
  const sourceLabel = scan.source === 'typed' ? 'كتبتها بنفسك' : scan.source === 'nid' ? 'من البطاقة' : scan.source === 'camera' ? 'من الكاميرا' : 'من صورة';
  const sourceEn = scan.source === 'typed' ? 'typed by hand' : scan.source === 'nid' ? 'the national ID card' : scan.source === 'camera' ? 'the camera' : 'a photo';
  const readLine = () =>
    getLang() === 'en'
      ? `Read from ${sourceEn}. Check the fields, then go on.`
      : `القراءة ${sourceLabel} — راجع الخانات قبل ما تكمّل.`;
  // A field the read left empty is the only thing worth pointing at. No check
  // digits, no red, nothing to tick: the seller's eyes on the photo are the
  // check, and the ticket simply cannot be made without a name and a number.
  const unread = [
    ['firstName', 'الاسم الأول', f.firstName],
    ['lastName', 'اسم العائلة', f.lastName],
    ['passportNumber', 'رقم جواز السفر', f.passportNumber],
    ['dob', 'تاريخ الميلاد', f.dob],
  ].filter(([, , v]) => !String(v || '').trim()).map(([, label]) => label);
  // The check digits the parser computes were being thrown away, so a wrong
  // document-number digit or a bad composite reached the ticket with no sign of
  // it. They are shown here, and the seller has to look at the passport and say
  // so before the ticket can be made.
  const ck = scan.check || {};
  const failed = [];
  if (ck.docNumber === false) failed.push('رقم جواز السفر');
  if (ck.dob === false) failed.push('تاريخ الميلاد');
  if (ck.expiry === false) failed.push('تاريخ الانتهاء');
  if (ck.composite === false) failed.push('السطر كله');
  if (scan.docFiller) failed.push('رقم جواز السفر (فيه علامة <)');
  const expirySoon = (() => {
    const e = String(f.expiry || f.passportExpiry || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return '';
    const today = todayISO();
    if (e < today) return 'expired';
    const soon = new Date();
    soon.setMonth(soon.getMonth() + 6);
    const iso = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
    return e < iso ? 'soon' : '';
  })();
  const failedLine = () =>
    getLang() === 'en'
      ? `The read does not agree with the check digit on: ${failed.map((x) => t(x)).join(', ')}. Type it from the passport.`
      : `القراءة مش متطابقة مع خانة التحقق في: ${failed.join('، ')} — اكتبها من جواز السفر.`;
  // The card carries no name, so on the national-ID path the line must not send
  // the seller to a passport he was never given.
  const unreadSrc = scan.idCard
    ? getLang() === 'en' ? 'the card' : 'البطاقة'
    : getLang() === 'en' ? 'the photo' : 'الصورة';
  const unreadLine = () =>
    getLang() === 'en'
      ? `Not read from ${unreadSrc}: ${unread.map((x) => t(x)).join(', ')}. Type it from the ${unreadSrc}.`
      : `مقروءش من ${unreadSrc}: ${unread.join('، ')} — اكتبها من ${unreadSrc}.`;

  page(
    `${stepTabs('scan')}
    ${scan.namesMissing ? '<div class="warn">السطر الأول (الأسماء) مقروءش — اكتب الاسم الأول والأخير من جواز السفر.</div>' : ''}
    ${failed.length ? `<div class="warn">${esc(failedLine())}</div>` : ''}
    ${expirySoon === 'expired' ? '<div class="warn">جواز السفر ده منتهي — مش المفروض يتقبل. راجعه قبل ما تكمّل.</div>' : ''}
    ${expirySoon === 'soon' ? '<div class="warn">جواز السفر بينتهي خلال 6 شهور — راجع التاريخ مع الضيف.</div>' : ''}
    <form id="review-form" class="form" novalidate>
      <div class="card">
        <div class="field-grid">
          ${textField('firstName', 'الاسم الأول', f.firstName, { ltr: true, required: true })}
          ${textField('lastName', 'اسم العائلة', f.lastName, { ltr: true, required: true })}
          ${textField('dob', 'تاريخ الميلاد', f.dob, { type: 'date', required: true })}
          ${selectField('sex', 'النوع', f.sex, [['M', 'ذكر'], ['F', 'أنثى'], ['X', 'غير محدد']])}
          ${textField('nationality', 'الدولة (3 حروف)', f.nationality, { ltr: true, maxlength: 3 })}
          ${textField('passportNumber', scan.idCard ? 'رقم البطاقة (14 رقم)' : 'رقم جواز السفر', f.passportNumber, { ltr: true, required: true })}
          ${textField('passportExpiry', 'ينتهي في', f.passportExpiry, { type: 'date' })}
          ${textField('issuingCountry', 'بلد الإصدار', f.issuingCountry, { ltr: true, maxlength: 3 })}
        </div>
        <div class="hint">${esc(readLine())}</div>
        ${unread.length ? `<div class="hint">${esc(unreadLine())}</div>` : ''}
        ${failed.length ? `<label class="check"><input type="checkbox" id="checked-pp"><span>راجعت ${esc(failed.join(' و '))} من جواز السفر بنفسي</span></label>` : ''}
      </div>
      <button class="primary" type="submit">${
        state.attachTo && Date.now() - state.attachTo.at < 15 * 60 * 1000 ? 'احفظ جواز السفر على الحجز' : 'التالي: الرحلة'
      }</button>
      <div id="review-err" class="hint"></div>
    </form>
    <div class="btn-row"><button class="ghost" id="rescan">${icon('scan')} صورة تانية</button></div>`,
    { active: 'new', back: '#/new' },
  );

  bindStepTabs();
  const form = $('#review-form');
  $('#rescan').onclick = () => {
    state.scan = null;
    location.hash = '#/new';
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    // Only a missing name or number stops him: the check digits never do.
    const missing = [
      ['lastName', 'اسم العائلة'],
      ['firstName', 'الاسم الأول'],
      ['passportNumber', 'رقم جواز السفر'],
      ['dob', 'تاريخ الميلاد'],
    ].filter(([k]) => !String(v[k] || '').trim()).map(([, label]) => label);
    // A read the check digits do not agree with is not a read until a person has
    // compared it with the passport.
    const tick = $('#checked-pp');
    if (failed.length && tick && !tick.checked) {
      const msg = getLang() === 'en' ? 'Tick the box to say you checked it against the passport.' : 'علّم على المربع إنك راجعت الرقم من جواز السفر.';
      const box = $('#review-err');
      if (box) box.textContent = msg;
      toast(msg, 'err');
      return;
    }
    if (missing.length) {
      const need =
        getLang() === 'en'
          ? `Add ${missing.map((x) => t(x)).join(', ')} before you go on.`
          : `محتاج ${missing.join(' و ')} قبل ما تكمّل`;
      $('#review-err').textContent = need;
      toast(need);
      return;
    }
    const ticked = !!($('#checked-pp') && $('#checked-pp').checked);
    if (ticked && state.scan) state.scan = { ...state.scan, ppCheckedAt: new Date().toISOString() };
    const attach = state.attachTo && Date.now() - state.attachTo.at < 15 * 60 * 1000 ? state.attachTo : null;
    if (attach) {
      const bk = state.bookings.find((x) => x.id === attach.id);
      state.attachTo = null;
      if (bk) {
        const scanNow = state.scan || {};
        const merged = {
          ...bk,
          ...v,
          noPassport: false,
          mrzRaw: scanNow.raw || bk.mrzRaw || '',
          mrzDigits: scanNow.digits || bk.mrzDigits || null,
          check: scanNow.check || bk.check || null,
          ppCheckedAt: ticked ? new Date().toISOString() : bk.ppCheckedAt || null,
          source: scanNow.source || bk.source || 'typed',
        };
        delete merged.namesVerified;
        store
          .put('booking', merged, bk.id)
          .then(async () => {
            state.scan = null;
            await reload();
            syncNow();
            toast('جواز السفر اتضاف على الحجز');
            location.hash = '#/booking/' + bk.id;
          })
          .catch((err) => {
            logError('attach passport', err, { bookingId: bk.id });
            const box = $('#review-err');
            if (box) box.innerHTML = '<div>مقدرتش أضيف جواز السفر: ' + esc(err.message || err) + '</div>';
            toast('مقدرتش أضيف جواز السفر', 'err');
          });
        return;
      }
    }
    state.continueDraft = false;
    state.tripDraft = null;
    state.draft = { ...v };
    location.hash = '#/trip';
  });
}

// A date field shows dd/mm/yyyy whatever the phone's locale is: the browser's
// own date input keeps the value (ISO) and the picker, and a plain echo over it
// shows the day first. The value never changes shape, so nothing downstream has
// to be converted.
// A money figure that is not his to type — «المدفوع» and «الباقي» on the edit
// screen — wears the same box as the field beside it. They used to be a bare
// .kv at another height, so the price row read as a field and two notes.
function readMoneyField(id, label, text) {
  return `<label><span class="lbl-row">${esc(label)}</span><span class="input-wrap"><input id="${esc(id)}" value="${esc(text)}" readonly tabindex="-1" dir="ltr"></span></label>`;
}

function dateField(name, label, value, opts = {}) {
  return `<label class="${opts.span2 ? 'span2' : ''}">
    <span class="lbl-row">${esc(label)}</span>
    <span class="date-shell">
      <input name="${name}" type="date" value="${esc(value || '')}" ${opts.required ? 'required' : ''}>
      <span class="date-echo" dir="${getLang() === 'en' ? 'ltr' : 'rtl'}">${esc(value ? fmtDate(value) : getLang() === 'en' ? 'dd/mm/yyyy' : 'يوم/شهر/سنة')}</span>
    </span>
    ${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}
  </label>`;
}

// A bare date field becomes the app's own: the shell carries the look and the
// echo shows dd/mm/yyyy, so no screen falls back to the browser's white box.
function upgradeDates(root = document) {
  for (const el of root.querySelectorAll('input[type="date"]')) {
    if (el.closest('.date-shell')) continue;
    const shell = document.createElement('span');
    shell.className = 'date-shell';
    const echo = document.createElement('span');
    echo.className = 'date-echo';
    echo.setAttribute('dir', 'ltr');
    el.parentNode.insertBefore(shell, el);
    shell.appendChild(el);
    shell.appendChild(echo);
  }
}

function bindDates(root = document) {
  for (const el of root.querySelectorAll('.date-shell input[type="date"]')) {
    const echo = el.parentElement.querySelector('.date-echo');
    const paint = () => {
      if (!echo) return;
      const v = el.value;
      echo.textContent = v ? fmtDate(v) : getLang() === 'en' ? 'dd/mm/yyyy' : 'يوم/شهر/سنة';
      echo.classList.toggle('empty', !v);
    };
    paint();
    el.addEventListener('change', paint);
    el.addEventListener('input', paint);
  }
}

// Search in this app does not care which alef, yaa or taa marbuta he typed.
// ا أ إ آ ٱ are one letter, ى and ي are one, ة and ه are one, the diacritics and
// the tatweel are dropped, and Latin is matched in lower case. Every picker's
// search runs its text through this, so no one field is stricter than another.
// A serial is thirteen characters with no break in it, so a person reads a
// piece of it and types that. Two serials are compared with everything that is
// not a letter or a digit taken out, on both sides: the whole thing, the date
// alone, or the last two digits all find the ticket.
function serialKey(v) {
  return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
}

// A date the way it is typed in Egypt, or the way a form writes it, or the way a
// serial carries it: 23/12/2026, 23-12-2026, 2026-12-23, 23122026.
function parseSearchDate(text) {
  const v = String(text || '').trim();
  let m = v.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  m = v.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})$/);
  if (m) {
    const mo = Number(m[2]), d = Number(m[3]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  m = v.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return '';
}

function normSearch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/\s+/g, ' ')
    .trim();
}

// The nationality field: a picker, not a text box. A seller reads the code off
// the passport and can search it by the name he was told in either language, so
// "ger", "ألمان" and "DE" all land on Germany. What the record stores is the
// three-letter code, which is what the paper prints and what the dialling code
// is looked up by.
function countryControl({ name = '', dataF = '', value = '' } = {}) {
  const code = String(value || '').trim().toUpperCase();
  return `<div class="country-ctl">
    <button type="button" class="pick-field country-btn${code ? '' : ' pick-unset'}" data-cpick aria-haspopup="dialog">${code ? esc(countryLabel(code)) : 'اختار الدولة'}<span class="pick-caret">▾</span></button>
    <input type="hidden"${name ? ` name="${name}"` : ''}${dataF ? ` data-f="${dataF}"` : ''} value="${esc(code)}">
  </div>`;
}

function openCountryPicker(current, onPick) {
  // The same picker the hotel and the trip use: a full screen with the search
  // box under the thumb, the list taking the rest of the height, a tick on the
  // one that is already chosen and a way to clear it at the foot. One picker in
  // the app, not a different one for every field.
  const sh = sheet(
    `<div class="pick-full">
      <div class="pick-head"><b>${esc(t('الجنسية'))}</b><button class="link" type="button" data-close>${esc(t('إلغاء'))}</button></div>
      <div class="pick-search-wrap">
        <input id="c-search" class="pick-search" dir="auto" autocomplete="off" autocapitalize="words" placeholder="Germany / ألمانيا / DE / DEU">
      </div>
      <div class="hotel-list" id="c-list"></div>
      <div class="pick-foot"><button class="link" id="c-clear" type="button">${esc(t('مسح الدولة — بدون'))}</button></div>
    </div>`,
    { full: true },
  );
  const input = sh.el.querySelector('#c-search');
  const list = sh.el.querySelector('#c-list');
  const paint = () => {
    const q = normSearch(input.value);
    // A code typed exactly comes first, then the country whose English name
    // starts with what he typed, then anything that contains it in either
    // language: "ger" puts Germany above Algeria and Niger. Typing ا alone
    // brings every country whose Arabic name carries any alef.
    const rank = (c) => {
      if (c.a3.toLowerCase() === q || c.a2.toLowerCase() === q) return 0;
      if (normSearch(c.en).startsWith(q)) return 1;
      if (normSearch(c.ar).startsWith(q)) return 2;
      return 3;
    };
    const hits = !q
      ? COUNTRIES
      : COUNTRIES.filter((c) =>
          c.a2.toLowerCase() === q ||
          c.a3.toLowerCase() === q ||
          normSearch(c.en).includes(q) ||
          normSearch(c.ar).includes(q),
        ).sort((a, b) => rank(a) - rank(b));
    list.innerHTML =
      hits
        .map((c) => {
          const on = c.a3 === current;
          return `<button class="hotel-row${on ? ' on' : ''}" type="button" data-a3="${c.a3}">
            <b dir="auto">${esc(countryLabel(c.a3))}</b>${on ? '<span class="hr-tick">✓</span>' : ''}</button>`;
        })
        .join('') || `<div class="empty">${esc(t('مفيش دولة بالاسم ده — جرّب الاسم بالإنجليزي أو بكود الدولة.'))}</div>`;
  };
  input.addEventListener('input', paint);
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a3]');
    if (!b) return;
    onPick(b.dataset.a3);
    sh.close();
  });
  sh.el.querySelector('#c-clear').onclick = () => {
    onPick('');
    sh.close();
  };
  paint();
  setTimeout(() => input.focus(), 80);
}

function bindCountryControls(root) {
  for (const btn of root.querySelectorAll('[data-cpick]')) {
    const ctl = btn.closest('.country-ctl');
    const hidden = ctl.querySelector('input');
    // The button draws its own label from the hidden field, so a draft that is
    // put back writes the field and calls this: the field then reads the
    // country, not «اختار الدولة» over a value that is already there.
    const label = (code) => {
      const c = String(code || '').trim().toUpperCase();
      btn.firstChild.nodeValue = c ? countryLabel(c) : 'اختار الدولة';
      btn.classList.toggle('pick-unset', !c);
    };
    btn._label = label;
    const show = (code) => {
      hidden.value = String(code || '').trim().toUpperCase();
      label(code);
    };
    btn.onclick = () => {
      openCountryPicker(hidden.value, (code) => {
        show(code);
        hidden.dispatchEvent(new Event('input', { bubbles: true }));
        hidden.dispatchEvent(new Event('change', { bubbles: true }));
      });
    };
  }
}

function textField(name, label, value, opts = {}) {
  if (opts.type === 'date') return dateField(name, label, value, opts);
  return `<label class="${opts.span2 ? 'span2' : ''}">
    ${label || opts.check ? `<span class="lbl-row">${esc(label)}${opts.check ? `<span class="chip" data-chip="${opts.check}"></span>` : ''}</span>` : ''}
    <span class="input-wrap">
      <input name="${name}" value="${esc(value || '')}" ${opts.type ? `type="${opts.type}"` : ''} ${opts.type === 'time' ? 'dir="ltr"' : ''} ${opts.required ? 'required' : ''}
        ${opts.ltr ? 'dir="ltr" class="ltr"' : ''} ${opts.maxlength ? `maxlength="${opts.maxlength}"` : ''}
        ${opts.step ? `step="${opts.step}"` : ''} ${opts.list ? `list="${opts.list}"` : ''}
        ${opts.min != null ? `min="${opts.min}"` : ''} ${opts.max != null ? `max="${opts.max}"` : ''}
        ${opts.placeholder ? `placeholder="${esc(opts.placeholder)}"` : ''}
        ${opts.value != null && opts.readonly ? 'readonly' : ''}
        ${opts.pin ? 'inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" data-pin-field' : ''}
        ${opts.type === 'number' ? 'inputmode="decimal"' : ''}>
    </span>
    ${opts.hint ? `<span class="hint">${esc(opts.hint)}</span>` : ''}
  </label>`;
}

// The centre's hotels: the manager's own list first, then any hotel a past
// ticket names that the list does not have yet, so nothing already typed is
// lost. Each hotel carries its own names — the Arabic he uses at the desk, the
// English the guest uses, and any alias — because he searches for whichever one
// comes out of the guest's mouth. The value that is stored and printed stays
// exactly the name it was, as it is today.
// The dialling code that goes with the nationality the passport printed. A
// starting point, never a rule: the box stays his to change, and a nationality
// with no entry here leaves the code empty rather than guessing one.
const DIAL_BY_NATIONALITY = {
  EGY: '+20', DEU: '+49', GBR: '+44', RUS: '+7', UKR: '+380', POL: '+48', CZE: '+420', AUT: '+43',
  CHE: '+41', ITA: '+39', FRA: '+33', NLD: '+31', BEL: '+32', SAU: '+966', ARE: '+971', KWT: '+965',
  QAT: '+974', BHR: '+973', OMN: '+968', JOR: '+962', LBN: '+961', ISR: '+972', USA: '+1', CAN: '+1',
  AUS: '+61', ESP: '+34', PRT: '+351', SWE: '+46', NOR: '+47', DNK: '+45', FIN: '+358', IRL: '+353',
  ROU: '+40', BGR: '+359', HUN: '+36', GRC: '+30', TUR: '+90', BRA: '+55', ARG: '+54', MEX: '+52',
  ZAF: '+27', IND: '+91', CHN: '+86', JPN: '+81', KOR: '+82', KAZ: '+7', BLR: '+375', LTU: '+370',
  LVA: '+371', EST: '+372', SVK: '+421', SVN: '+386', HRV: '+385', SRB: '+381',
};

function hotelEntries() {
  const seen = new Set();
  const out = [];
  // A deleted hotel is not offered again from an old ticket's name.
  const gone = new Set(state.lists.filter((l) => l.type === 'hotel' && l.deleted).map((l) => String(l.name || '').trim().toLowerCase()));
  const push = (name, extra = []) => {
    const n = String(name || '').trim();
    if (!n) return;
    const k = n.toLowerCase();
    if (gone.has(k)) return;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ name: n, en: String(extra[0] || '').trim(), keys: normSearch([n, ...extra].filter(Boolean).join(' ')) });
  };
  for (const i of itemsOf('hotel')) push(i.name, [i.nameEn, ...(i.aliases || [])]);
  for (const b of state.bookings) push(b.hotel);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// الفندق is a picker, not a typing test: tapping it opens the centre's hotels
// with a search box for a long list. Free text still works — a name that is
// not in the list can be used and joins the list — and the value lives in a
// hidden input called hotel, so the form, the ticket and the print read it
// exactly as they did when this was a text box.
// The three lists on the booking form (hotel, trip, boat) are picked the same
// way, so a man learns it once.
const PICK_KINDS = {
  hotel: { label: 'الفندق', field: 'hotel' },
  trip: { label: 'الرحلة', field: 'tripName' },
  boat: { label: 'المركب', field: 'boatName' },
};

// Picking from a list is a seller's work. Adding to the shared catalogue is
// not: a hotel he names is just a name on a booking, but a trip carries a price
// and a boat is a boat for everyone, so those two are the manager's. The check
// sits here, not only on the button, because the add path can be reached
// without the button.
function canAddToList(type) {
  return type === 'hotel' ? canSell() : isManager();
}

function listPickerField(type, { span2 = false } = {}) {
  const k = PICK_KINDS[type];
  return `<div class="${span2 ? 'span2 ' : ''}field-block">
    <span class="lbl-row">${esc(t(k.label))}</span>
    <button type="button" class="pick-field pick-unset" id="pick-${type}" aria-haspopup="dialog">${esc(t('اختار'))} ${esc(t(k.label))}<span class="pick-caret">▾</span></button>
    <input type="hidden" name="${k.field}" id="pick-${type}-value" value="">
  </div>`;
}

// --- the lock ---------------------------------------------------------
// He signs in once and stays signed in, and the app locks itself after five
// minutes of no interaction. Idle means idle: any touch, key, screen change or
// the app coming back to the front restarts the five minutes, so a seller
// filling a ticket is never locked out mid-entry. Unlocking is a four-digit PIN
// he sets once on this device, with the device's own lock as one tap
// where the phone offers it. The account password is only for signing out.
const IDLE_LOCK_MS = 5 * 60 * 1000;
let idleTimer = null;
let locked = false;

function lockPinSet() {
  return meta.get('devicePin', null);
}

// A PIN is four digits — exactly four, everywhere it is set or typed. The old
// rule was "four or more", and the sign-in pad takes four digits with four
// dots: an account made with a longer PIN could never be signed into again.
const PIN_RE = /^\d{4}$/;
const isPin = (v) => PIN_RE.test(String(v == null ? '' : v).trim());
const PIN_ATTRS = 'inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" data-pin-field';

async function hashPin(pin, saltHex) {
  const data = new TextEncoder().encode(saltHex + '|' + String(pin));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The device's own lock, where the device offers one: a credential is
// registered when the PIN is set and asserted at unlock. It is an alternative
// to the PIN and never a replacement: if anything about it fails — no sensor,
// no credential, a cancelled prompt — the PIN is still there.
async function bioAvailable() {
  try {
    if (!window.PublicKeyCredential || !navigator.credentials) return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (e) {
    return false;
  }
}

async function bioRegister() {
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: state.centre.name || '' },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: (state.account && state.account.name) || 'staff',
          displayName: (state.account && state.account.name) || 'staff',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000,
      },
    });
    if (cred && cred.rawId) {
      await meta.set('deviceBio', btoa(String.fromCharCode(...new Uint8Array(cred.rawId))));
      await meta.set('deviceBioWorked', true);
      await meta.set('deviceBioCapable', true);
      return true;
    }
  } catch (e) {
    /* no device lock here, or he said no: the PIN carries on alone */
  }
  return false;
}

async function bioUnlock() {
  try {
    const raw = await meta.get('deviceBio', null);
    if (!raw) return false;
    const id = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id }],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    return !!res;
  } catch (e) {
    return false;
  }
}

function lockScreen() {
  if (locked) return;
  locked = true;
  const wrap = document.createElement('div');
  wrap.id = 'lock-screen';
  wrap.className = 'lock-screen';
  wrap.innerHTML = `<div class="lock-card">
      ${state.centre.logo ? `<img class="lock-logo" src="${esc(state.centre.logo)}" alt="" data-mono="${esc(centreMonogram())}">` : ''}
      <div class="lock-title">التطبيق مقفول</div>
      <div class="lock-who">${esc((state.account && state.account.name) || '')}</div>
      <div class="lock-dots" id="lock-dots">••••</div>
      <div class="keypad" id="lock-pad">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => `<button type="button" data-k="${d}">${d}</button>`).join('')}
        <button type="button" data-k="ok" class="ok">فتح</button>
        <button type="button" data-k="0">0</button>
        <button type="button" data-k="del">⌫</button>
      </div>
      <button class="ghost bio-btn" id="lock-bio" type="button" hidden>افتح بقفل الجهاز</button>
      <button class="link lock-forgot" id="lock-forgot" type="button">نسيت الرقم؟</button>
      <div class="lock-err" id="lock-err"></div>
      <div class="hint">الباسورد بتاع الحساب مش مطلوب هنا — الرقم ده بيفتح الجهاز بس.</div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('is-locked');
  let entry = '';
  const dots = wrap.querySelector('#lock-dots');
  const err = wrap.querySelector('#lock-err');
  const paint = () => {
    dots.textContent = '•'.repeat(entry.length) + '·'.repeat(Math.max(0, 4 - entry.length));
  };
  paint();
  const bio = wrap.querySelector('#lock-bio');
  // The button follows one fact: a device lock was registered on this phone. It
  // used to need a live «can this device do it» answer and a record that the
  // button had already worked once, and both were wrong in the same direction:
  // a phone whose screen had not been unlocked since it started answered no, so
  // the button that would have worked was never drawn. A credential cannot exist
  // on a phone with no lock at all, so its presence is the whole test.
  (async () => {
    if (!(await meta.get('deviceBio', null))) return;
    await meta.set('deviceBioCapable', true);
    bio.hidden = false;
    bio.onclick = async () => {
      if (await bioUnlock()) {
        await meta.set('deviceBioWorked', true);
        unlockScreen();
      } else {
        // This attempt did not open — a finger that slid, a prompt he closed.
        // The credential stays, so the button is back on the next lock, and the
        // PIN is the way in now.
        bio.hidden = true;
        err.textContent = t('قفل الجهاز مفتحش — استخدم الرقم');
      }
    };
  })();
  // The way out. A forgotten PIN, a device lock that will not open and a PIN
  // he cannot remember all end here: the session closes, the device PIN goes,
  // and he signs in again with his account's own password. The draft is not
  // touched — it belongs to the account, not to the lock.
  const forgot = wrap.querySelector('#lock-forgot');
  forgot.onclick = () => {
    // A card of its own, not a system dialog: he is standing at a boat, and the
    // question has to say what he loses and what stays.
    wrap.querySelector('.lock-card').innerHTML = `<div class="lock-title">تنسى الرقم؟</div>
      <div class="hint">هنقفل الجلسة، وتدخل تاني بالباسورد بتاع الحساب، والرقم هيتشال من الجهاز.
      الحجز اللي لسه مخلصتوش محفوظ زي ما هو.</div>
      <button class="primary" id="forgot-yes" type="button">أيوة، اقفل وخليني أدخل</button>
      <button class="ghost" id="forgot-no" type="button">لأ، هفتكر الرقم</button>`;
    wrap.querySelector('#forgot-no').onclick = () => {
      wrap.remove();
      document.body.classList.remove('is-locked');
      locked = false;
      lockScreen();
    };
    wrap.querySelector('#forgot-yes').onclick = async () => {
      await meta.set('devicePin', null);
      await meta.set('deviceBio', null);
      await meta.set('session', null);
      unlockScreen();
      state.account = null;
      setSession(null);
      location.hash = '#/login';
      renderLogin();
      toast('دخل بالباسورد بتاع الحساب');
    };
  };
  wrap.querySelectorAll('[data-k]').forEach((btn) => {
    btn.onclick = async () => {
      const k = btn.dataset.k;
      if (k === 'del') {
        entry = entry.slice(0, -1);
        paint();
        return;
      }
      if (k === 'ok') {
        const rec = await lockPinSet();
        if (!rec) return;
        const h = await hashPin(entry, rec.salt);
        if (h === rec.hash) {
          unlockScreen();
        } else {
          entry = '';
          paint();
          err.textContent = 'الرقم مش مظبوط';
        }
        return;
      }
      if (entry.length < 4) {
        entry += k;
        paint();
      }
      if (entry.length === 4) {
        const rec = await lockPinSet();
        const h = await hashPin(entry, rec.salt);
        if (h === rec.hash) unlockScreen();
        else {
          entry = '';
          paint();
          err.textContent = 'الرقم مش مظبوط';
        }
      }
    };
  });
  armIdle();
}

function unlockScreen() {
  const el = document.getElementById('lock-screen');
  if (el) el.remove();
  document.body.classList.remove('is-locked');
  locked = false;
  armIdle();
}

function armIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    if (!state.account || locked) return;
    // A camera that is open is not an idle phone: he is walking the boat with
    // it, and it must not be covered by a lock mid-scan.
    if (state.cameraLive) return armIdle();
    if (!(await lockPinSet())) {
      if (await pinSnoozed()) return armIdle();
      return askDevicePin();
    }
    lockScreen();
  }, IDLE_LOCK_MS);
}

// The PIN is set once on this device, the first time the app is about to lock.
function askDevicePin() {
  if (locked) return;
  locked = true;
  const wrap = document.createElement('div');
  wrap.id = 'lock-screen';
  wrap.className = 'lock-screen';
  wrap.innerHTML = `<div class="lock-card">
      <div class="lock-title">اختار رقم سري للجهاز</div>
      <div class="hint">4 أرقام بيفتحوا التطبيق على الجهاز ده. الباسورد بتاع الحساب لسه بتاع الخروج بس.</div>
      <input id="set-pin" class="pick-search" inputmode="numeric" maxlength="4" data-pin-field placeholder="4 أرقام">
      <input id="set-pin2" class="pick-search" inputmode="numeric" maxlength="4" data-pin-field placeholder="نفس الأربعة تاني">
      <button class="primary" id="set-pin-go" type="button">احفظ الرقم</button>
      <button class="link" id="set-pin-later" type="button">مش دلوقتي — كمّل شغلك</button>
      <div class="lock-err" id="set-pin-err"></div>
    </div>`;
  document.body.appendChild(wrap);
  const go = wrap.querySelector('#set-pin-go');
  go.onclick = async () => {
    const a = wrap.querySelector('#set-pin').value.trim();
    const b2 = wrap.querySelector('#set-pin2').value.trim();
    const err = wrap.querySelector('#set-pin-err');
    if (!/^\d{4}$/.test(a)) return (err.textContent = '4 أرقام بالظبط');
    if (a !== b2) return (err.textContent = 'الرقمين مش زي بعض');
    const salt = [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
    await meta.set('devicePin', { salt, hash: await hashPin(a, salt) });
    // The device lock is registered here, on the one screen where he is standing
    // in front of the phone with the app open. It used to be tried only when the
    // device said it could do it first, and a phone that had not been unlocked
    // since it started said no — so no credential was ever made and the button
    // that would have worked was never drawn. The attempt is the test: a phone
    // with no lock refuses it and nothing is stored.
    await bioRegister();
    wrap.remove();
    locked = false;
    armIdle();
    toast('الرقم اتحفظ');
  };
  // A seller mid-booking is never trapped by this screen. «مش دلوقتي» closes
  // it, keeps whatever is on the screen behind it — a half-typed ticket is
  // still in the form — and the app asks again later instead of at once.
  wrap.querySelector('#set-pin-later').onclick = async () => {
    await meta.set('pinSnoozeUntil', Date.now() + PIN_SNOOZE_MS);
    wrap.remove();
    locked = false;
    armIdle();
    toast('تمام — نسألك تاني بعدين', 'ok');
  };
  wrap.querySelector('#set-pin').focus();
}

// How long the app waits before asking for the device PIN again after he said
// «مش دلوقتي».
const PIN_SNOOZE_MS = 30 * 60 * 1000;
async function pinSnoozed() {
  return Number((await meta.get('pinSnoozeUntil')) || 0) > Date.now();
}

let lockInstalled = false;
function installLock() {
  if (lockInstalled) return;
  lockInstalled = true;
  for (const ev of ['pointerdown', 'keydown', 'input', 'touchstart']) {
    document.addEventListener(ev, () => armIdle(), { passive: true });
  }
  window.addEventListener('hashchange', () => armIdle());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) armIdle();
  });
  armIdle();
  // A handle for support and for the tests: lock now, and what the idle
  // window is set to.
  window.__divebookLock = { lock: lockScreen, unlock: unlockScreen, setPin: askDevicePin, idleMs: IDLE_LOCK_MS, isLocked: () => locked };
}

// A half-typed ticket belongs to the seller who was typing it. It is kept on
// this device under his own account, so closing the app, reloading or the phone
// dying does not cost him the guest's details — and another seller on the same
// phone never sees it. It is dropped when the ticket is saved, or when he says
// so.
const draftKey = () => `draft:${(state.account && state.account.id) || 'none'}`;
// Is there a ticket on the screen right now? The fields a guest cannot be
// without, not the ones that always carry a default: the trip, the boat, the
// currency and the payment method are on a form nobody has typed into.
const TICKET_FIELDS = ['firstName', 'lastName', 'price', 'amountPaid', 'room', 'hotel', 'dob', 'nationality', 'passportNumber'];
// A value the form put there itself is not a form somebody filled in. «المدفوع»
// shows a real 0 from the moment the sheet opens, because an empty box on a
// money field reads as broken; that 0 is nothing taken, not something typed.
function typedIn(k, v) {
  const s = String(v == null ? '' : v).trim();
  if (k === 'amountPaid') return s !== '' && Number(s) !== 0;
  return s !== '';
}
function ticketInProgress() {
  const d = state.tripDraft;
  if (!d) return false;
  return TICKET_FIELDS.some((k) => typedIn(k, d[k]));
}
async function saveDraft(values) {
  try {
    await meta.set(draftKey(), values ? { v: values, passport: state.draft || null, at: new Date().toISOString(), open: state.draftOpen !== false } : null);
  } catch (e) {
    /* a full disk is not a reason to stop selling */
  }
}
async function readDraft() {
  try {
    return (await meta.get(draftKey(), null)) || null;
  } catch (e) {
    return null;
  }
}
async function dropDraft() {
  try {
    await meta.set(draftKey(), null);
  } catch (e) {}
}
// «مفتوحة» means this screen is the one the seller is working in right now.
// It is stored with the draft, not held in memory, so a reload, a cold start, a
// kill and a locked phone all come back to a draft that says it is still open.
// Leaving the form on purpose clears the mark: from then on the draft is an
// abandoned one and waits behind «كمّل المسودة», because the name and passport
// in it belong to the guest who walked away, not to the next one.
async function closeDraftMark() {
  if (state.draftOpen === false) return;
  state.draftOpen = false;
  try {
    const cur = await readDraft();
    if (!cur) return;
    await meta.set(draftKey(), { ...cur, open: false });
  } catch (e) {}
}
// The button on a form that says «حدّث وكمّل التكت» applies the new build and
// comes back to the same ticket. A reload loses what the page was holding, so
// the intent is written down before the reload and read by the form, which then
// fills itself from the draft exactly as «كمّل المسودة» does. Without it the
// button broke its own promise: the seller came back to a form with the boat
// and the trip and no guest in it, and the draft was only offered on the
// passport screen behind him.
const RESUME_KEY = 'resume-draft';
function markResumeDraft() {
  try {
    sessionStorage.setItem(RESUME_KEY, '1');
  } catch (e) {}
}
window.__markResumeDraft = markResumeDraft;
function resumeAfterUpdate() {
  try {
    if (sessionStorage.getItem(RESUME_KEY) !== '1') return false;
    sessionStorage.removeItem(RESUME_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

// The guest's WhatsApp: a dialling code box and the number, kept in the one
// field the rest of the app already reads. The code starts from the passport's
// nationality and is his to change; the number is never rewritten behind him.
// The phone's own address book, where the browser offers it (Chrome on
// Android). He picks the guest he just met instead of typing a number at the
// desk. Where it is missing the button is not drawn at all.
function contactsSupported() {
  return typeof navigator !== 'undefined' && !!(navigator.contacts && navigator.contacts.select);
}

async function pickContactNumber() {
  const out = await navigator.contacts.select(['tel'], { multiple: false });
  const tel = out && out[0] && (out[0].tel || [])[0];
  return String(tel || '').trim();
}

function bindGuestPhone(form) {
  const cc = $('#guest-cc');
  const phone = form.querySelector('[name="guestPhone"]');
  if (!cc || !phone) return;
  const pick = $('#pick-contact');
  if (pick)
    pick.onclick = async () => {
      try {
        const tel = await pickContactNumber();
        if (!tel) return;
        phone.value = tel;
        phone.dispatchEvent(new Event('input', { bubbles: true }));
        phone.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {
        toast(t('مقدرتش أفتح جهات الاتصال'), 'err');
      }
    };
  const codeOf = () => String(cc.value || '').replace(/[^\d+]/g, '');
  const digitsOf = (v) => String(v || '').replace(/[^\d]/g, '');
  const nat = String((state.draft && state.draft.nationality) || '').trim().toUpperCase();
  if (nat && DIAL_BY_NATIONALITY[iso3(nat)]) cc.value = DIAL_BY_NATIONALITY[iso3(nat)];
  // The code is written into the number, never the other way round: the field
  // the rest of the app reads always holds "+49 1511234567" and nothing else.
  let lastCode = codeOf();
  let autoCode = lastCode;
  const normalize = () => {
    const code = codeOf();
    let d = digitsOf(phone.value);
    const was = (lastCode || code).replace('+', '');
    if (was && d.startsWith(was)) d = d.slice(was.length);
    // No space inside the number: one run of digits with its code in front, so
    // what is saved and sent is one string the messaging app can dial.
    phone.value = d ? `${code}${d}` : '';
    lastCode = code;
  };
  cc.oninput = normalize;
  phone.addEventListener('change', normalize);
  // Typing the nationality on the form (the no-passport way in) moves the code
  // the same way a scanned passport does, but only while the box still holds
  // what we put there: a code he chose himself is never overwritten.
  const natEl = form.querySelector('[name="nationality"]');
  if (natEl) {
    natEl.addEventListener('change', () => {
      const code = DIAL_BY_NATIONALITY[iso3(natEl.value)] || '';
      if (!code) return;
      if (!codeOf() || codeOf() === autoCode) { cc.value = code; autoCode = code; normalize(); }
    });
  }
  normalize();
  // A number typed and submitted without ever leaving the field still carries
  // its code: the form calls this once more before it reads the values.
  form._normalizePhone = normalize;
}

// Searching a name has to work in either script: he types «تيا» and gets
// «Tia Heights Makadi», or types "tia" and gets the Arabic name. Arabic letters
// are folded to Latin ones and the vowels dropped, so «جفتون» still finds
// «Giftun» while the plain substring test keeps exact names on top.
const AR_LAT = {
  'ا': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'g', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z',
  'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a',
  'غ': 'gh', 'ف': 'f', 'ق': 'k', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'o', 'ي': 'i',
};

function latinKey(s) {
  return normSearch(s)
    .split('')
    .map((ch) => AR_LAT[ch] ?? ch)
    .join('')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/ph/g, 'f')
    .replace(/y/g, 'i')
    .replace(/w/g, 'o')
    .replace(/[^a-z0-9]/g, '');
}

const vowelLess = (s) => s.replace(/[aeiou]/g, '');

// Every name a booking carries is a key too, so a hotel he has used but never
// listed still shows up.
function listEntries(type) {
  const seen = new Set();
  const out = [];
  const field = PICK_KINDS[type].field;
  const gone = new Set(
    state.lists.filter((l) => l.type === type && l.deleted).map((l) => String(l.name || '').trim().toLowerCase()),
  );
  // A name the manager stopped is stopped even though old tickets carry it: a
  // seller must not be able to sell a trip that is no longer running just
  // because it was sold last week.
  const stopped = new Set(
    state.lists
      .filter((l) => l.type === type && l.active === false)
      .map((l) => String(l.name || '').trim().toLowerCase()),
  );
  const running = new Set(
    state.lists
      .filter((l) => l.type === type && l.active !== false)
      .map((l) => String(l.name || '').trim().toLowerCase()),
  );
  const push = (name, extra = []) => {
    const n = String(name || '').trim();
    if (!n) return;
    const k = n.toLowerCase();
    if (gone.has(k) || seen.has(k)) return;
    if (stopped.has(k) && !running.has(k)) return;
    seen.add(k);
    const keys = [n, ...extra].filter(Boolean).join(' ');
    const lat = latinKey(keys);
    out.push({ name: n, en: String(extra[0] || '').trim(), norm: normSearch(keys), lat, skel: vowelLess(lat) });
  };
  for (const i of itemsOf(type)) push(i.name, [i.nameEn, ...(i.aliases || [])]);
  for (const b of state.bookings) push(b[field]);
  return out;
}

function matchesName(entry, q) {
  const nq = normSearch(q);
  if (!nq) return true;
  if (entry.norm.includes(nq)) return true;
  const lq = latinKey(q);
  if (lq && lq.length >= 2 && entry.lat.includes(lq)) return true;
  const sq = vowelLess(lq);
  return sq.length >= 2 && entry.skel.includes(sq);
}

async function ensureListItem(type, name) {
  const n = String(name || '').trim();
  if (!n) return false;
  if (!canAddToList(type)) {
    await logEvent(`محاولة إضافة ${PICK_KINDS[type].label} «${n}» من ${state.account?.name || 'حساب'} — مرفوضة`, {
      kind: 'list-denied',
    }).catch(() => {});
    toast(t('الإضافة دي للمدير بس'), 'err');
    return false;
  }
  const norm = (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const known = state.lists.some(
    (l) =>
      l.type === type &&
      (norm(l.name) === norm(n) || norm(l.nameEn) === norm(n) || (l.aliases || []).some((a) => norm(a) === norm(n))),
  );
  if (known) return true;
  const id = listId(type, n);
  if (state.lists.some((l) => l.id === id)) return true;
  await store.put(
    'list',
    { id, type, name: n, nameEn: '', aliases: [], active: true, fromBooking: true, createdAt: new Date().toISOString() },
    id,
    { revive: true },
  );
  await reload();
  syncNow();
  return true;
}

function bindListPickers() {
  for (const type of Object.keys(PICK_KINDS)) {
    const btn = document.getElementById(`pick-${type}`);
    if (!btn) continue;
    const k = PICK_KINDS[type];
    const valueEl = document.getElementById(`pick-${type}-value`);
    if (!valueEl) continue;
    // The label on its own: a draft being put back writes the value and asks
    // for the words, without pretending a person just picked it.
    const label = (v) => {
      const name = String(v || '').trim();
      btn.firstChild.nodeValue = name || `${t('اختار')} ${t(k.label)}`;
      btn.classList.toggle('pick-unset', !name);
    };
    btn._label = label;
    const show = (v) => {
      const name = String(v || '').trim();
      valueEl.value = name;
      label(name);
      // A picked name is a change like any other: the form's own listeners have
      // to hear it, or the draft on the device would not carry it and the trip
      // price would not come with it.
      valueEl.dispatchEvent(new Event('input', { bubbles: true }));
      valueEl.dispatchEvent(new Event('change', { bubbles: true }));
    };
    show(valueEl.value);
    // A restored draft writes the hidden field directly; the label follows it.
    valueEl.addEventListener('input', () => {
      const v = String(valueEl.value || '').trim();
      if (v !== btn.firstChild.nodeValue.trim()) {
        btn.firstChild.nodeValue = v || `${t('اختار')} ${t(k.label)}`;
        btn.classList.toggle('pick-unset', !v);
      }
    });
    btn.onclick = () => {
      // A full screen, not a sheet from the bottom: the search field stays at
      // the top under the thumb and the list keeps the rest of the height, so
      // the keyboard covers the end of the list and never the box he types in.
      const list = listEntries(type);
      const uses = new Map();
      for (const b of state.bookings) {
        const key = String(b[k.field] || '').trim().toLowerCase();
        if (key) uses.set(key, (uses.get(key) || 0) + 1);
      }
      const ordered = list.slice().sort((a, b) => {
        const ua = uses.get(a.name.toLowerCase()) || 0;
        const ub = uses.get(b.name.toLowerCase()) || 0;
        return ub - ua || a.name.localeCompare(b.name);
      });
      const s = sheet(
        `<div class="pick-full">
          <div class="pick-head"><b>${esc(t(k.label))}</b><button class="link" type="button" data-close>${esc(t('إلغاء'))}</button></div>
          <div class="pick-search-wrap">
            <input id="pick-search" class="pick-search" placeholder="${esc(t('دوّر بالاسم — عربي أو إنجليزي'))}" autocomplete="off" autocapitalize="words">
          </div>
          <div class="hotel-list" id="pick-rows"></div>
          <div class="pick-foot"><button class="link" id="pick-clear" type="button">${esc(t('مسح الاختيار'))}</button></div>
        </div>`,
        { full: true },
      );
      const search = s.el.querySelector('#pick-search');
      const rows = s.el.querySelector('#pick-rows');
      const chosen = () => normSearch(valueEl.value);
      const paint = () => {
        const typed = search.value.trim();
        const q = normSearch(typed);
        const matches = q ? ordered.filter((h) => matchesName(h, typed)) : ordered;
        const exact = q && ordered.some((h) => normSearch(h.name) === q);
        // The name alone: no second line under it. The order carries how used
        // a name is, which is all the line was saying.
        const row = (h) => {
          const on = normSearch(h.name) === chosen();
          return `<button class="hotel-row${on ? ' on' : ''}" type="button" data-pick="${esc(h.name)}">
            <b dir="auto">${esc(h.name)}</b>${on ? '<span class="hr-tick">✓</span>' : ''}
          </button>`;
        };
        // An empty list is not a failed search. A centre that has just been set
        // up has no trips and no boats yet, and the picker used to answer
        // «مفيش حاجة بالاسم ده» before anything was typed, which reads as a
        // search that found nothing instead of a list that has not been filled.
        const emptyWord = q
          ? t('مفيش حاجة بالاسم ده')
          : type === 'trip'
            ? t2('مفيش رحلات لسه — ضيف رحلة الأول', 'No trips yet — add a trip first')
            : type === 'boat'
              ? t2('مفيش مراكب لسه — ضيف مركب الأول', 'No boats yet — add a boat first')
              : type === 'hotel'
                ? t2('مفيش فنادق لسه — ضيف فندق الأول', 'No hotels yet — add a hotel first')
                : t('مفيش حاجة بالاسم ده');
        rows.innerHTML =
          (matches.length ? matches.map(row).join('') : `<div class="empty">${esc(emptyWord)}</div>`) +
          (canAddToList(type)
            ? `<button class="hotel-row add" id="pick-add" type="button">＋ ${esc(
                typed && !exact ? `${t('ضيف جديد')} «${typed}»` : t('ضيف جديد'),
              )}</button>`
            : '');
        rows.querySelectorAll('[data-pick]').forEach((r) => {
          r.onclick = () => {
            show(r.dataset.pick);
            s.close();
          };
        });
        const add = rows.querySelector('#pick-add');
        if (add)
          add.onclick = async () => {
            const name = typed;
            if (!name) {
              fieldError(search, t('اكتب الاسم الأول'));
              return;
            }
            const added = await ensureListItem(type, name);
            if (!added) return;
            await reload();
            show(name);
            s.close();
          };
      };
      search.oninput = paint;
      paint();
      s.el.querySelector('#pick-clear').onclick = () => {
        show('');
        s.close();
      };
      setTimeout(() => search.focus(), 80);
    };
  }
}

function selectField(name, label, value, options, opts = {}) {
  // A field that is empty stays empty. Without an empty option the browser
  // selects the first one, so saving a booking that never had a hotel wrote the
  // first hotel on the list into it — a value the user never chose.
  const cur = String(value == null ? '' : value);
  const list = cur === '' && !options.some(([v]) => String(v) === '') ? [['', '—'], ...options] : options;
  return `<label class="${opts.span2 ? 'span2' : ''}">${esc(label)}
    <select name="${name}">
      ${list.map(([val, text]) => `<option value="${esc(val)}" ${String(value) === String(val) ? 'selected' : ''}>${esc(text)}</option>`).join('')}
    </select>
  </label>`;
}

// --- new booking, step 2: the trip and the ticket ----------------------

function renderTrip() {
  if (!canSell()) return goHome();
  let draft = state.draft;
  if (!draft) {
    // A seller pressing «تكت» to start one was sent to the bookings list with
    // nothing to add there, and the only door into this form was «مش معاه
    // باسبور». The form opens with an empty draft instead: the step tabs above
    // it are the way through, and nothing is written until he saves.
    state.draft = { id: uid(), createdAt: new Date().toISOString(), tripDate: todayISO(), pax: 1, guests: [], currency: currency() };
    draft = state.draft;
  }

  const trips = [...new Set(state.bookings.map((x) => x.tripName).filter(Boolean))];
  const boats = [...new Set(state.bookings.map((x) => x.boatName).filter(Boolean))];
  const CURRENCIES = [['EUR', 'EUR €'], ['USD', 'USD $'], ['EGP', 'EGP ج.م']];

  page(
    `${stepTabs('trip')}
    <form id="trip-form" class="form" novalidate>
      <div class="seg seg-gold" style="grid-template-columns:1fr 1fr">
        <button type="button" class="seg-item" id="mode-dive">غوص</button>
        <button type="button" class="seg-item" id="mode-snorkel">سنوركل</button>
      </div>
      ${draft.noPassport
        ? `<div class="warn">حجز من غير جواز سفر: اكتب الاسم زي ما السائح قاله. تقدر تضيف جواز السفر بعدين من شاشة الحجز، والورق هيوضح إن الضيف ده مش متشيك على جواز السفر.</div>
           <div class="card"><div class="field-grid">
             ${textField('firstName', 'الاسم الأول', '', { required: true })}
             ${textField('lastName', 'اسم العائلة', '', { required: true })}
             ${textField('dob', 'تاريخ الميلاد', '', { type: 'date' })}
             <div class="field-block"><span class="lbl-row">الجنسية</span>${countryControl({ name: 'nationality' })}</div>
             <div class="field-block"><span class="lbl-row">${esc(t('الجنس'))}</span>
               <div class="seg s2 mini" data-sexseg>
                 <button type="button" class="seg-item" data-sex="M">${esc(t('ذكر'))}</button>
                 <button type="button" class="seg-item" data-sex="F">${esc(t('أنثى'))}</button>
               </div>
               <input type="hidden" name="sex" value="">
             </div>
             <!-- Beside the gender, where the card had a bare half: a guest
                  booked without a passport still often has the number in his
                  hand, and the seller types it here instead of leaving the
                  ticket marked no-passport for ever. -->
             ${textField('passportNumber', 'رقم جواز السفر (اختياري)', '', { ltr: true })}
           </div>
           </div>`
        : ''}
      <div class="card">
        <div class="field-grid">
          ${listPickerField('trip', { span2: true })}
          ${isManager()
            ? `<div class="span2"><button type="button" class="link" id="trip-prices-btn">${esc(t('أسعار الرحلة'))}</button></div>`
            : `<p class="hint span2" id="trip-price-line"></p>`}
          ${textField('tripDate', 'التاريخ', todayISO(), { type: 'date', required: true })}
          ${listPickerField('boat')}
          ${listPickerField('hotel', { span2: true })}
          ${textField('room', 'رقم الغرفة', '')}
          ${textField('price', 'السعر', '', { type: 'number', required: true, step: '0.01', min: 0, max: MAX_TICKET_MONEY, hint: t2('الإجمالي لكل الضيوف على التكت — مش سعر الفرد', 'Total for every guest on this ticket, not per person') })}
          <div class="span2" id="price-lock" hidden>
            <p class="hint">سعر الرحلة ثابت عند المدير — مش هينفع تغيّره. لو محتاج سعر تاني، اطلب موافقة المدير والسعر الثابت هو اللي هيتحفظ.</p>
            <button type="button" class="link" id="price-ask-btn">طلب تعديل السعر</button>
          </div>
          <input type="hidden" name="priceAskPrice" id="price-ask-price">
          <input type="hidden" name="priceAskReason" id="price-ask-reason">
          ${selectField('currency', 'العملة', currency(), CURRENCIES)}
          ${textField('amountPaid', 'المدفوع', '0', { type: 'number', step: '0.01', min: 0, max: MAX_TICKET_MONEY })}
          ${selectField('payMethod', 'طريقة الدفع', 'cash', PAY_METHODS)}
          <div class="field-block"><span class="lbl-row">عدد الضيوف على التكت</span>
            <div class="counter">
              <button type="button" class="cnt-btn" id="pax-minus" aria-label="ضيف أقل">−</button>
              <b id="pax-value">1</b>
              <button type="button" class="cnt-btn" id="pax-plus" aria-label="ضيف أكتر">+</button>
            </div>
            <input type="hidden" name="pax" id="pax-input" value="1">
          </div>
          <!-- The lead guest is always an adult: the first customer at the desk
               is a big person, so there is no choice here, only the count. -->
          <input type="hidden" name="paxType" id="pax-type-input" value="adult">
          <input type="hidden" name="infants" id="inf-input" value="0">
          <div class="span2 field-block" id="time-block">
            <span class="lbl-row">${esc(t('وقت الرحلة — البوت بيمشي الساعة كام'))}</span>
            <div class="seg s3 mini" id="time-chips" hidden></div>
            ${textField('tripTime', '', '', { type: 'time', required: true })}
            <span class="hint" id="time-hint" hidden>مفيش ميعاد على الجدول — اكتب ميعاد القلع.</span>
          </div>
          <div class="span2 field-block">
            <span class="lbl-row">واتساب السائح</span>
            <div class="phone-one">
              <input id="guest-cc" class="cc" dir="ltr" inputmode="tel" autocomplete="off" placeholder="+20" aria-label="كود الدولة">
              <span class="cc-div" aria-hidden="true"></span>
              <input name="guestPhone" id="guest-phone" class="phone-num" type="tel" dir="ltr" inputmode="tel" autocomplete="off" placeholder="1012345678">
            </div>
            <label style="margin-top:8px">إيميل السائح (اختياري)<input name="guestEmail" type="email" dir="ltr" inputmode="email" autocapitalize="none" spellcheck="false" autocomplete="off" style="text-align:left" placeholder="guest@example.com"></label>
          </div>
          <label class="span2">البائع<div class="fake-input">${esc(state.account.name)}</div></label>
        </div>
      </div>

      <details class="more" id="more-sec">
        <summary>${esc(t('تفاصيل إضافية'))}</summary>
      <h2 class="section" id="dive-sec">الغوص</h2>
      <div class="card" id="dive-card">
        <div class="field-grid">
          ${selectField('certLevel', 'المستوى', '', [
            ['', '—'],
            ['Intro / Discover Scuba', 'Intro / Discover Scuba'],
            ['Open Water', 'Open Water'],
            ['Advanced Open Water', 'Advanced Open Water'],
            ['Rescue', 'Rescue'],
            ['Divemaster', 'Divemaster'],
            ['Instructor', 'Instructor'],
            ['Technical / other', 'Technical / other'],
            ['No card yet', 'No card yet'],
          ])}
          ${selectField('certOrg', 'جهة الإصدار', '', [
            ['', '—'],
            ['PADI', 'PADI'],
            ['SSI', 'SSI'],
            ['CMAS', 'CMAS'],
            ['NAUI', 'NAUI'],
            ['TDI', 'TDI'],
            ['RAID', 'RAID'],
            ['Other', 'Other'],
          ])}
          ${textField('certNo', 'رقم الشهادة', '', { ltr: true })}
          ${textField('loggedDives', 'عدد الغطسات', '', { type: 'number', min: 0 })}
          ${textField('lastDiveDate', 'آخر غطسة', '', { type: 'date' })}
          <!-- The gas and the nitrox card are not the seller's to enter: the gas is
               decided at reception or at the gear area, on paper, by the people who
               dive with the guest. Both came off this form at his answer, and the
               record keeps a plain default so nothing already saved changes shape. -->
        </div>
      </div>

      <h2 class="section" id="kit-sec">العدة والبوكس</h2>
      <div class="card" id="kit-card">
        <div class="kit-grid">
          <label class="check"><input type="checkbox" data-kit="bcd"><span>BCD</span></label>
          <label class="check"><input type="checkbox" data-kit="reg"><span>Regulator</span></label>
          <label class="check"><input type="checkbox" data-kit="wetsuit"><span>Wetsuit 5 mm</span></label>
          <label class="check"><input type="checkbox" data-kit="computer"><span>Computer</span></label>
          <label class="check"><input type="checkbox" data-kit="mask"><span>Mask and fins</span></label>
          <label class="check"><input type="checkbox" data-kit="torch"><span>Torch</span></label>
        </div>
        <input type="hidden" name="kit" id="kit-input" value="">
        <div class="field-grid">
          ${textField('boxNo', 'رقم البوكس', '')}
          ${textField('tankNo', 'رقم الأسطوانة', '', { ltr: true })}
        </div>
      </div>
      </details>

      <!-- The «الورق» card is gone, and so are the two flags behind it: the
           medical declaration and the release are signed on the boat or at
           reception, by the guest, on the centre's own paper. The seller has
           nothing to do with either, so the form no longer posts them and the
           record no longer carries them. The blank papers themselves are still
           in «أوراق السنتر» for the centre to print and sign by hand. -->

      <h2 class="section">ملاحظات الضيف</h2>
      <div class="card">
        <label class="span2">ملاحظات (اختياري)
          <textarea name="notes" rows="2" dir="auto" placeholder="أي حاجة الضيف قالها — عربي أو إنجليزي"></textarea>
        </label>
      </div>
      <h2 class="section">الضيوف على التكت</h2>
      <p class="hint lead-note">صورة جواز السفر للضيف الأول بس — كل ضيف تاني اسمه وكبير ولا طفل، ولو غواص بيفتح بيانات غوصه لوحده.</p>
      <div class="card">
        <div id="party-list"></div>
        <input type="hidden" name="party" id="party-json" value="">
      </div>
      <div class="card private-card">
        <label class="check"><input type="checkbox" name="isPrivate" id="trip-private"><span>برايفت</span></label>
        <p class="hint">المركب كله للضيوف دول — مفيش رحلة تانية عليه في نفس اليوم.</p>
      </div>
      <div class="card pay-review">
        <div class="pay-line" id="pay-line"></div>
      </div>
      <div class="serial-low" id="serial-warn" hidden></div>
      <button class="primary" type="submit">إنشاء التكت </button>
      <button class="link" type="button" id="draft-drop">امسح المسودة وأبدأ من جديد</button>
      <div id="trip-err" class="err"></div>
    </form>
    <datalist id="trip-list">${trips.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <datalist id="boat-list">${boats.map((t) => `<option value="${esc(t)}">`).join('')}</datalist>
    <datalist id="cert-list">${['Open Water', 'Advanced Open Water', 'Rescue', 'Divemaster', 'Instructor'].map((t) => `<option value="${t}">`).join('')}</datalist>
    <datalist id="country-list">${['EGY','DEU','GBR','RUS','UKR','POL','CZE','AUT','CHE','ITA','FRA','NLD','BEL','SAU','ARE','KWT','QAT','BHR','OMN','JOR','LBN','ISR','USA','CAN','AUS','ESP','PRT','SWE','NOR','DNK','FIN','IRL','ROU','BGR','HUN','GRC','TUR','BRA','ARG','MEX','ZAF','IND','CHN','JPN','KOR','KAZ','BLR','LTU','LVA','EST','SVK','SVN','HRV','SRB']
      .map((c) => `<option value="${c}">`).join('')}</datalist>
    <datalist id="org-list">${['PADI', 'SSI', 'CMAS', 'NAUI', 'SDI/TDI', 'BSAC'].map((t) => `<option value="${t}">`).join('')}</datalist>
    <div class="btn-row"><button class="ghost" data-back="#/review">رجوع لجواز السفر</button></div>`,
    { active: 'new', back: '#/review' },
  );

  bindStepTabs();
  const form = $('#trip-form');
  bindListPickers();
  bindGuestPhone(form);
  // The party: guest 1 is the passport or the name typed above, and every extra
  // guest on the same ticket is a row here. Pax follows the party, so the boat
  // sheet counts the family and the money is charged once.
  let party = [];
  const partyBox = $('#party-list');
  // Twenty rows is the page, not the limit on people: a bigger party prints a
  // continuation sheet. The counter keeps a sanity bound far above a boat.
  const ROWS_MAX = 60;
  const peopleCount = () => 1 + party.length;
  const countKind = (k) => party.filter((g) => g && g.paxType === k).length;
  const partyJson = $('#party-json');
  const syncParty = () => {
    // The guest list's card is only the rows for extra guests. With no extra
    // guest it has nothing in it, and an empty rounded box reads as a broken
    // field: the card leaves the page until there is a row to put in it.
    const partyCard = partyBox && partyBox.closest('.card');
    if (partyCard) partyCard.hidden = party.length === 0;
    partyJson.value = JSON.stringify(party);
    const paxEl = form.querySelector('[name="pax"]');
    if (paxEl) paxEl.value = String(party.length + 1);
    // The counter is the number: it is never typed, and it can never disagree
    // with the blocks below it.
    const shown = $('#pax-value');
    if (shown) shown.textContent = String(party.length + 1);
    // Infants are rows now, so the count the papers read is derived from them
    // and can never disagree with the screen.
    const infInput = $('#inf-input');
    if (infInput) infInput.value = String(countKind('infant'));
    const minus = $('#pax-minus');
    const plus = $('#pax-plus');
    if (minus) minus.disabled = party.length === 0;
    if (plus) plus.disabled = peopleCount() >= ROWS_MAX;
    // A hidden input fires no event of its own, so the draft write is nudged.
    partyJson.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // A second diver's data has to fit the same record the lead guest's does, so
  // the boat list and the coast-guard notice print him the way they print the
  // lead: the same four fields, from the same names on the guest row.
  const guestDiveHtml = (g) => `<div class="span2 guest-dive">
    <div class="field-grid">
      <label>المستوى<select data-f="certLevel">${['', 'Intro / Discover Scuba', 'Open Water', 'Advanced Open Water', 'Rescue', 'Divemaster', 'Instructor', 'Technical / other', 'No card yet']
        .map((v) => `<option value="${esc(v)}"${String(g.certLevel || '') === v ? ' selected' : ''}>${esc(v || '—')}</option>`).join('')}</select></label>
      <label>جهة الإصدار<select data-f="certOrg">${['', 'PADI', 'SSI', 'CMAS', 'NAUI', 'TDI', 'RAID', 'Other']
        .map((v) => `<option value="${esc(v)}"${String(g.certOrg || '') === v ? ' selected' : ''}>${esc(v || '—')}</option>`).join('')}</select></label>
      <label>رقم الشهادة<input data-f="certNo" dir="ltr" autocapitalize="characters" spellcheck="false" value="${esc(g.certNo || '')}"></label>
      <label>عدد الغطسات<input data-f="loggedDives" type="number" min="0" value="${esc(g.loggedDives == null ? '' : g.loggedDives)}"></label>
      <label>آخر غطسة<input data-f="lastDiveDate" type="date" value="${esc(g.lastDiveDate || '')}"></label>
      <label>الجاز<select data-f="gas">${[['air', 'Air'], ['nx32', 'Nitrox 32'], ['nx36', 'Nitrox 36']]
        .map(([v, t2v]) => `<option value="${v}"${String(g.gas || 'air') === v ? ' selected' : ''}>${t2v}</option>`).join('')}</select></label>
    </div>
  </div>`;
  // The second guest's passport, in his hand: read it, then fill that guest's
  // row and nothing else. A field the seller already typed is never replaced
  // without showing him the old value and the new one first.
  const GUEST_FIELDS = [
    ['firstName', 'الاسم الأول'],
    ['lastName', 'اسم العائلة'],
    ['passportNumber', 'رقم جواز السفر'],
    ['dob', 'تاريخ الميلاد'],
    ['sex', 'الجنس'],
    ['nationality', 'الجنسية'],
  ];
  const applyGuestFields = async (i, fields) => {
    const g = party[i] || {};
    const fresh = [];
    const changes = [];
    for (const [k, label] of GUEST_FIELDS) {
      const val = String(fields[k] == null ? '' : fields[k]).trim();
      if (!val) continue;
      const cur = String(g[k] == null ? '' : g[k]).trim();
      if (!cur) {
        g[k] = val;
        fresh.push(label);
      } else if (cur !== val) {
        changes.push(`${label}: ${cur} → ${val}`);
      }
    }
    party[i] = g;
    if (changes.length) {
      const go = await askOk({
        title: 'فيه بيانات مكتوبة بالفعل',
        body: `اللي في الصورة مختلف عن اللي كتبته — ${changes.join(' · ')}`,
        ok: 'استبدلها',
        cancel: 'سيبها زي ما هي',
      });
      if (go) {
        for (const [k] of GUEST_FIELDS) {
          const val = String(fields[k] == null ? '' : fields[k]).trim();
          if (val) g[k] = val;
        }
      }
    }
    paintParty();
    syncParty();
    toast(fresh.length ? 'الضيف ده امتلى من جواز السفر' : changes.length ? 'البيانات اتظبطت من الصورة' : 'الصورة مفيهاش حاجة جديدة');
  };
  const guestPassport = (i) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = async () => {
      const file = inp.files && inp.files[0];
      inp.remove();
      if (!file || readInFlight) return;
      readInFlight = true;
      const handle = busy('تحميل قارئ جواز السفر…');
      let fields = null;
      try {
        const out = await scanner.readImage(file, (st) => handle.text(stepText(st)));
        // The image never leaves the reader: only the parsed fields go on.
        if (out && out.image) {
          out.image.width = 0;
          out.image.height = 0;
        }
        fields = out && out.fields ? out.fields : null;
      } catch (e) {
        toast('حصل خطأ في القراءة: ' + (e.message || e), 'err');
      } finally {
        handle.done();
        readInFlight = false;
      }
      if (!fields) return toast('مقدرتش أقرأ جواز السفر — جرّب تاني أو اكتب البيانات', 'err');
      await applyGuestFields(i, fields);
    };
    inp.click();
  };
  const paintParty = () => {
    if (!partyBox) return;
    partyBox.innerHTML = party.length
      ? party
          .map((g, i) => {
            const kind = g.paxType === 'infant' ? 'infant' : g.paxType === 'child' ? 'child' : 'adult';
            // What this guest is doing today: the ticket's own type unless he
            // says otherwise, so a snorkel family needs no taps at all.
            const act = g.activity === 'snorkel' || g.activity === 'dive' ? g.activity : snorkelOnly ? 'snorkel' : 'dive';
            const diver = act === 'dive';
            return `<div class="party-row" data-row="${i}">
        <!-- The card's own header, in screen sides: the way out on the left
             edge, the passport on the right edge, and which guest this is
             between them. What he is, what he does, then his name. -->
        <div class="party-top">
          <button type="button" class="link pp-link" data-pp="${i}" aria-label="صور جواز السفر" title="صور جواز السفر">${icon('camera')}<span class="pp-lbl">${esc(t2('جواز سفر', 'Passport'))}</span></button>
          <span class="party-n">ضيف ${i + 2}</span>
          <button type="button" class="trash-btn" data-drop="${i}" aria-label="شيل الضيف" title="شيل الضيف">${icon('trash')}</button>
        </div>
        <div class="party-line">
          <div class="seg s3 mini" data-paxseg="${i}">
            <button type="button" class="seg-item${kind === 'adult' ? ' on' : ''}" data-pax="adult">كبير</button>
            <button type="button" class="seg-item${kind === 'child' ? ' on' : ''}" data-pax="child">طفل</button>
            <button type="button" class="seg-item${kind === 'infant' ? ' on' : ''}" data-pax="infant">رضيع</button>
          </div>
          <input type="hidden" data-f="paxType" value="${kind}">
        </div>
        <div class="party-line">
          <div class="seg s2 mini act-seg" data-actseg="${i}">
            <button type="button" class="seg-item${diver ? ' on' : ''}" data-act="dive">غوص</button>
            <button type="button" class="seg-item${diver ? '' : ' on'}" data-act="snorkel">سنوركل</button>
          </div>
          <input type="hidden" data-f="activity" value="${act}">
        </div>
        <div class="party-line">
          <input class="pn" data-f="firstName" dir="auto" placeholder="الاسم الأول" value="${esc(g.firstName || '')}">
          <input class="pn" data-f="lastName" dir="auto" placeholder="اسم العائلة" value="${esc(g.lastName || '')}">
        </div>
        <div class="field-grid guest-fields">
          <label>تاريخ الميلاد<input data-f="dob" type="date" value="${esc(g.dob || '')}"></label>
          <div class="field-block"><span class="lbl-row">${esc(t('الجنس'))}</span>
            <div class="seg s2 mini" data-sexseg>
              <button type="button" class="seg-item${g.sex === 'M' ? ' on' : ''}" data-sex="M">${esc(t('ذكر'))}</button>
              <button type="button" class="seg-item${g.sex === 'F' ? ' on' : ''}" data-sex="F">${esc(t('أنثى'))}</button>
            </div>
            <input type="hidden" data-f="sex" value="${esc(g.sex || '')}">
          </div>
          <div class="country-cell"><span class="lbl-row">الجنسية</span>${countryControl({ dataF: 'nationality', value: g.nationality || '' })}</div>
          <label>رقم جواز السفر (اختياري)<input data-f="passportNumber" dir="ltr" autocapitalize="characters" spellcheck="false" value="${esc(g.passportNumber || '')}"></label>
          ${diver ? guestDiveHtml(g) : ''}
          <label class="span2">ملاحظات (اختياري)<textarea data-f="notes" rows="2" dir="auto" placeholder="عربي أو إنجليزي">${esc(g.notes || '')}</textarea></label>
        </div>
      </div>`;
          })
          .join('')
      : '';
    for (const row of partyBox.querySelectorAll('[data-row]')) {
      const i = Number(row.dataset.row);
      for (const el of row.querySelectorAll('[data-f]')) {
        el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
          party[i][el.dataset.f] = el.value;
          syncParty();
        });
      }
      // Big or small, per guest: the money and the boat both read it.
      const seg = row.querySelector('[data-paxseg]');
      if (seg)
        seg.onclick = (e) => {
          const btn = e.target.closest && e.target.closest('[data-pax]');
          if (!btn) return;
          party[i].paxType = btn.dataset.pax;
          for (const b2 of seg.querySelectorAll('[data-pax]')) b2.classList.toggle('on', b2 === btn);
          const hid = row.querySelector('[data-f="paxType"]');
          if (hid) hid.value = btn.dataset.pax;
          syncParty();
          if (paintPayCurrent) paintPayCurrent();
        };
      // Diving is the guest's own answer: ticking it opens his licence fields
      // in place, and the family that only snorkels never sees them.
      // Dive or snorkel, per guest: the choice is the ticket's own until he
      // changes it, and only «غوص» draws that guest's dive data.
      const actSeg = row.querySelector('[data-actseg]');
      if (actSeg)
        actSeg.onclick = (e) => {
          const btn = e.target.closest && e.target.closest('[data-act]');
          if (!btn) return;
          const act = btn.dataset.act === 'snorkel' ? 'snorkel' : 'dive';
          party[i].activity = act;
          party[i].diver = act === 'dive';
          paintParty();
          syncParty();
          if (paintPayCurrent) paintPayCurrent();
        };
      // The second guest's passport, in his hand: read it, fill that guest's
      // row only, and never quietly replace something the seller typed.
      const pp = row.querySelector('[data-pp]');
      if (pp)
        pp.onclick = (e) => {
          // The link sits inside the summary, so its own click must not fold the
          // panel it is offering to fill.
          e.preventDefault();
          e.stopPropagation();
          guestPassport(i);
        };
    }
    bindCountryControls(partyBox);
    for (const btn of partyBox.querySelectorAll('[data-drop]')) {
      btn.onclick = async () => {
        const i = Number(btn.dataset.drop);
        const g = party[i] || {};
        const filled = Object.values(g).some((v) => String(v == null ? '' : v).trim());
        if (filled && !(await askOk({ title: 'تمسح الضيف؟', body: 'فيه بيانات مكتوبة.', ok: 'امسحه' }))) return;
        party.splice(i, 1);
        paintParty();
        syncParty();
      };
    }
    syncParty();
  };
  // − and + are the only way the count moves. Raising it adds a block, lowering
  // it takes the last one away, and a block that already has something typed in
  // it asks first: losing a name off a family ticket is not an undo away.
  const minusBtn = $('#pax-minus');
  // The total in front of the guest before the money changes hands: the price,
  // what has been paid and what is left, in the same money() the ticket uses.
  // An empty paid box means paid in full, exactly as the record is written.
  // The party is the guest rows themselves, and nothing else. The stepper only
  // adds and removes rows; it is not a second head count. A row with no name,
  // no surname and no passport is nobody: it is not charged and it does not
  // print. A row with a name and no passport — the «محجوز من غير باسبور» case —
  // is a real guest and is charged like anyone else.
  const rowVal = (el) => String((el && el.value) || '').trim();
  const namedParty = () => {
    const named = (first, last, pp) => !!(rowVal(first) || rowVal(last) || rowVal(pp));
    const g1 = named(form.querySelector('[name="firstName"]'), form.querySelector('[name="lastName"]'), form.querySelector('[name="passportNumber"]'));
    // The lead guest is an adult, always: the count starts at him.
    let heads = g1 ? 1 : 0;
    let children = 0;
    let infants = 0;
    for (const row of partyBox ? partyBox.querySelectorAll('[data-row]') : []) {
      if (!named(row.querySelector('[data-f="firstName"]'), row.querySelector('[data-f="lastName"]'), row.querySelector('[data-f="passportNumber"]'))) continue;
      const kindEl = row.querySelector('[data-f="paxType"]');
      const kind = kindEl ? kindEl.value : 'adult';
      // An infant holds a place on the boat like anyone else, and is priced at
      // the trip's infant price when it has one.
      heads += 1;
      if (kind === 'child') children += 1;
      if (kind === 'infant') infants += 1;
    }
    return { heads, children: Math.min(heads, children), infants };
  };
  const payLine = $('#pay-line');
  // A price the app works out for him: adults at the trip's adult price,
  // children at its child price. It fills the box and never locks it — he sells
  // to tourists who negotiate, so the moment he types his own number the app
  // stops refilling it. A trip with no child price uses the adult price for a
  // child and says so on the line, rather than inventing a number.
  let autoLast = '';
  let autoNote = '';
  // Has he touched the paid box himself? Until he does, it follows the total:
  // the number is on screen and he lowers it when the guest paid less, so an
  // empty box can never quietly mean «paid in full».
  let paidTouched = false;
  const autoPrice = () => {
    const tripNameEl = form.querySelector('[name="tripName"]');
    const trip = state.lists.find((l) => l.type === 'trip' && l.name === (tripNameEl && tripNameEl.value));
    const priceEl = form.querySelector('[name="price"]');
    if (!trip || !priceEl) return;
    const adult = Number(trip.price);
    if (!Number.isFinite(adult) || adult <= 0) return;
    const childNum = Number(trip.priceChild);
    const hasChild = trip.priceChild != null && String(trip.priceChild).trim() !== '' && Number.isFinite(childNum) && childNum > 0;
    const child = hasChild ? childNum : adult;
    // An infant holds a place on the boat, so it can hold a price. A trip with
    // no infant price charges nothing for one, which is exactly what the app did
    // before the field existed.
    const infantNum = Number(trip.priceInfant);
    const hasInfant = trip.priceInfant != null && String(trip.priceInfant).trim() !== '' && Number.isFinite(infantNum) && infantNum > 0;
    const infant = hasInfant ? infantNum : 0;
    const { heads, children, infants } = namedParty();
    // A ticket is never sold to nobody: before the name is typed the party is
    // still one person, so a fixed trip price shows its own number from the
    // moment the trip is picked instead of a zero in a locked box.
    const adults = Math.max(1, heads - children);
    const total = Math.round((adults * adult + children * child + infants * infant) * 100) / 100;
    const cur = (form.querySelector('[name="currency"]') || {}).value || 'EUR';
    const typed = String(priceEl.value || '').trim();
    if (typed === '' || typed === autoLast) {
      priceEl.value = String(total);
      autoLast = String(total);
      // The price may fill itself from the trip or the pax count. «مدفوع» never
      // does: a ticket that arrives with its paid box already holding the price
      // records money nobody took, and the day close counts it as collected.
      // «دفع الكامل» is the one tap that fills it, and it is the desk's.
    }
    const bits = [`${adults} × ${money(adult, cur)}`];
    if (children) bits.push(`${children} × ${money(child, cur)}`);
    if (infants && hasInfant) bits.push(`${infants} × ${money(infant, cur)}`);
    autoNote = `${bits.join(' + ')}${children && !hasChild ? ' — ' + 'مفيش سعر طفل، حسبناه بسعر الكبير' : ''}`;
  };
  const paintPay = () => {
    autoPrice();
    if (!payLine) return;
    const priceEl = form.querySelector('[name="price"]');
    const paidEl = form.querySelector('[name="amountPaid"]');
    const curEl = form.querySelector('[name="currency"]');
    const typed = String(paidEl && paidEl.value != null ? paidEl.value : '').trim();
    const price = Number(priceEl && priceEl.value ? priceEl.value : 0) || 0;
    // The paid box carries a real 0 from the start. With no price and nothing
    // but that 0, there is no ticket to summarise yet, so the strip stays off
    // the empty sheet: a row of zeros above an empty form is noise, not a
    // summary.
    if (!price && (typed === '' || Number(typed) === 0)) {
      payLine.textContent = '';
      return;
    }
    const paid = typed === '' ? 0 : Number(typed) || 0;
    const cur = (curEl && curEl.value) || 'EUR';
    // The box says what is wrong the moment it is wrong, instead of letting him
    // read a «-50» as a ticket total and only finding out at the day close.
    const problem = moneyProblem(price, paid);
    payLine.classList.toggle('err', !!problem);
    if (problem) {
      payLine.textContent = t(problem);
      return;
    }
    const words =
      getLang() === 'en' ? ['Total', 'Paid', 'Balance'] : ['الإجمالي', 'المدفوع', 'الباقي'];
    const due = Math.round((price - paid) * 100) / 100;
    const heads = namedParty().heads;
    // The strip is the ticket's own shape: who is on it, then the three figures
    // he reads back to the guest before he presses the button.
    payLine.innerHTML = `<div class="pay-strip">
        <div class="pay-head"><b>${esc(t('ملخص التكت'))}</b><span class="pay-guests">${heads} ${heads === 1 ? esc(t('ضيف')) : esc(t('ضيوف'))}</span></div>
        <div class="pay-cells">
          <div class="pay-cell"><span>${words[0]}</span><b>${money(price, cur)}</b></div>
          <div class="pay-cell"><span>${words[1]}</span><b>${money(paid, cur)}</b></div>
          <div class="pay-cell due${due > 0 ? ' owed' : ''}"><span>${words[2]}</span><b>${money(due, cur)}</b></div>
        </div>
        ${autoNote ? `<div class="pay-auto">${esc(autoNote)}</div>` : ''}
      </div>`;
  };
  paintPay();
  form.addEventListener('input', paintPay);
  form.addEventListener('change', paintPay);
  form.addEventListener(
    'input',
    (e) => {
      const t = e.target;
      if (!t || !t.name) return;
      if (t.name === 'amountPaid') paidTouched = true;
    },
    true,
  );
  // The paid box is never filled by the app. A prefilled «المدفوع» recorded money
  // nobody took: the ticket printed «Paid €180 / Balance €0» and the day close
  // counted it as collected, when the desk had taken nothing. Empty means
  // nothing taken, and the box is typed by hand — the one-tap «دفع الكامل» that
  // sat beside it is gone: he asked for it out, and it is a second way to write
  // the same number.
  paintPayCurrent = paintPay;

  const plusBtn = $('#pax-plus');
  if (plusBtn)
    plusBtn.onclick = () => {
      if (peopleCount() >= ROWS_MAX) {
        toast('العدد ده أكبر من أي مركب — كلم المدير لو محتاج أكتر.', 'err');
        return;
      }
      party.push({});
      paintParty();
    };
  if (minusBtn)
    minusBtn.onclick = async () => {
      if (!party.length) return;
      const last = party[party.length - 1] || {};
      const filled = Object.values(last).some((v) => String(v == null ? '' : v).trim());
      if (filled && !(await askOk({ title: 'تمسح الضيف؟', body: 'فيه بيانات مكتوبة.', ok: 'امسحه' }))) return;
      party.pop();
      paintParty();
    };
  bindCountryControls(form);
  paintParty();

  // The draft this seller left behind comes back exactly as he left it: every
  // field including the pickers and the passport-free name, the guests on the
  // ticket, the adult or child choice and the dive or snorkel mode. Nothing is
  // cleared on its own, and a redraw of this screen reads the copy in memory so
  // a tick cannot lose a keystroke typed a moment ago.
  // null until the trip or the seller says which it is: a gold «غوص» painted on
  // every new ticket was the default that printed DIVING on a snorkel trip.
  let snorkelOnly = null;
  let modeTouched = false;
  const draftNow = () => {
    const v = Object.fromEntries(new FormData(form).entries());
    v.__party = JSON.stringify(party);
    v.__paxType = String((form.querySelector('#pax-type-input') || {}).value || 'adult');
    v.__mode = snorkelOnly === null ? '' : snorkelOnly ? 'snorkel' : 'dive';
    return v;
  };
  const setPaxType = (kind) => {
    const k = kind === 'child' ? 'child' : 'adult';
    for (const b of form.querySelectorAll('#pax-type [data-pax]')) b.classList.toggle('on', b.dataset.pax === k);
    const hidden = form.querySelector('#pax-type-input');
    if (hidden) hidden.value = k;
  };
  // What he has typed since this screen opened. A draft from an earlier visit
  // must never be poured into a new booking behind his back: it is offered, and
  // only fills the form when he presses «كمّل المسودة» (state.draft) or when it
  // is this session's own typing (state.tripDraft).
  const touched = new Set();
  // What a fresh ticket may inherit from the one before it: the boat and the
  // trip, because a desk does the same boat guest after guest. Never the guest:
  // a name, a date of birth, a passport, a room or a price from an abandoned
  // booking is the previous guest's, and handing it to the next one is the worst
  // thing this screen can do quietly.
  const SESSION_KEEP = new Set(['tripName', 'boatName']);
  const fillDraft = async () => {
    // A reload that the update button asked for carries the intent with it, and
    // it stays for the rest of this ticket the way «كمّل المسودة» does.
    if (resumeAfterUpdate()) state.continueDraft = true;
    const continuing = !!state.continueDraft;
    // This session's own typing is what a redraw has to put back. A draft read
    // off the disk is a draft from an earlier visit and stays behind «كمّل
    // المسودة»; what he typed a keystroke ago is his, and the form was losing
    // it on every redraw because only the disk case was allowed through.
    const stored = state.tripDraft || (await readDraft());
    // A draft marked open is the form he is standing in: it comes back whole
    // after a reload, a cold start or a locked phone. A draft without the mark
    // is an abandoned one and stays behind «كمّل المسودة».
    const live = !!state.tripDraft || !!(stored && stored.open);
    const v = stored && (stored.v || stored);
    if (!v) return;
    // The passport block comes back with the rest: without it the ticket was
    // written as if a passport had been checked when nobody had seen one.
    if (continuing && stored && stored.passport) state.draft = stored.passport;
    for (const [k, val] of Object.entries(v)) {
      if (k.startsWith('__')) continue;
      if (touched.has(k)) continue;
      if (!continuing && !live && !SESSION_KEEP.has(k)) continue;
      for (const el of form.querySelectorAll(`[name="${k}"]`)) {
        if (el.type === 'checkbox') el.checked = val === 'on' || val === 'true' || val === true;
        else el.value = val == null ? '' : String(val);
      }
    }
    // A picker keeps its value in a hidden field and draws its own words, so
    // the words are redrawn here: the field then reads the hotel or the boat
    // instead of «اختار» over a value that is already there.
    for (const btn of form.querySelectorAll('[data-cpick]')) {
      const hidden = btn.closest('.country-ctl').querySelector('input');
      if (btn._label) btn._label(hidden ? hidden.value : '');
    }
    for (const type of Object.keys(PICK_KINDS)) {
      const btn = form.querySelector(`#pick-${type}`);
      const val = form.querySelector(`#pick-${type}-value`);
      if (btn && btn._label && val) btn._label(val.value);
    }
    setPaxType(v.__paxType);
    snorkelOnly = v.__mode === 'snorkel' ? true : v.__mode === 'dive' ? false : null;
    modeTouched = snorkelOnly !== null;
    $('#mode-dive').classList.toggle('on', snorkelOnly === false);
    $('#mode-snorkel').classList.toggle('on', snorkelOnly === true);
    party = v.__party ? parseParty(v.__party) : [];
    paidTouched = String((form.querySelector('[name="amountPaid"]') || {}).value || '').trim() !== '';
    paintParty();
    paintPay();
  };
  let keepT = null;
  const keep = (now) => {
    state.tripDraft = draftNow();
    // A fresh ticket does not overwrite the draft he abandoned until he has
    // actually filled something of his own into it. Without this, opening a new
    // booking erased the old draft the moment a picker changed, and «كمّل
    // المسودة» had nothing left to continue. The trip and the boat are the
    // session's own and do not count as filling anything in.
    // What counts as "he has filled something in": a value he typed, not a
    // field that always carries a default (the currency, the payment method,
    // the party type). Otherwise a form he never touched looks filled and
    // overwrites the draft he left behind.
    // A guest's name counts. It did not, so a seller who typed a name and was
    // called away came back to an empty form: the draft only saved when a price,
    // a room or a passport number was filled.
    state.draftOpen = true;
  let draftWrite = Promise.resolve();
  const MEANINGFUL = ['firstName', 'lastName', 'price', 'amountPaid', 'room', 'hotel', 'dob', 'nationality', 'passportNumber', 'priceAskPrice', 'priceAskReason'];
    const filled = MEANINGFUL.some((k) => typedIn(k, state.tripDraft[k]));
    if (!state.continueDraft && !filled) return;
    clearTimeout(keepT);
    // Written on every keystroke, not on a timer. A 250 ms debounce meant the
    // last letters of a name lived only in the screen: lock the phone inside
    // that window and they were gone. Writes are chained so they land in the
    // order he typed them, whatever the storage takes.
    draftWrite = draftWrite.then(() => saveDraft(state.tripDraft)).catch(() => {});
  };
  const noteTouch = (e) => {
    const n = e.target && e.target.name;
    if (n) touched.add(n);
  };
  form.addEventListener('input', (e) => { noteTouch(e); keep(false); });
  form.addEventListener('change', (e) => { noteTouch(e); keep(true); });
  fillDraft();
  const drop = $('#draft-drop');
  if (drop)
    drop.onclick = async () => {
      clearTimeout(keepT);
      await dropDraft();
      state.draft = null;
      state.tripDraft = null;
      location.hash = '#/new';
    };
  let saving = false;
  // A guest added from a scheduled trip arrives with the date, boat and trip
  // already in the form: the seller only types the guest.
  if (state.schedulePick) {
    const p = state.schedulePick;
    state.schedulePick = null;
    for (const [name, val] of [['tripDate', p.date], ['boatName', p.boatName], ['tripName', p.tripName], ['tripTime', p.time]]) {
      const el = form.querySelector(`[name="${name}"]`);
      if (el && val) el.value = val;
    }
  }

  // The trip's own price is the default; the seller can still change it here.
  const prefillPrice = async () => {
    const tn = form.querySelector('[name="tripName"]').value.trim();
    const bn = form.querySelector('[name="boatName"]').value.trim();
    const dt = form.querySelector('[name="tripDate"]').value;
    const priceEl = form.querySelector('[name="price"]');
    if (!tn || !bn || !dt || !priceEl || priceEl.value) return;
    const trip = state.lists.find((l) => l.type === 'trip' && l.name === tn && l.active !== false);
    if (trip && trip.price != null && trip.price !== '') {
      priceEl.value = String(trip.price);
      const cur = form.querySelector('[name="currency"]');
      if (cur && trip.currency) cur.value = trip.currency;
      return;
    }
    const setup = await tripSetupFor(dt, bn, tn);
    if (setup && setup.price != null && setup.price !== '') priceEl.value = String(setup.price);
  };
  // A fixed trip price is the manager's, and the seller's box is the same box
  // with the number written in it and the keys taken away. He can still ask for
  // another price; the ticket saves at the fixed one until the manager says yes.
  const fixedTrip = () => {
    const tn = form.querySelector('[name="tripName"]').value.trim();
    const trip = state.lists.find((l) => l.type === 'trip' && l.name === tn && l.active !== false);
    const price = trip && trip.price != null && String(trip.price).trim() !== '' ? Number(trip.price) : null;
    return trip && trip.fixed && Number.isFinite(price) && price > 0 ? { trip, price } : null;
  };
  const lockPrice = () => {
    const priceEl = form.querySelector('[name="price"]');
    const box = form.querySelector('#price-lock');
    if (!priceEl || !box) return;
    const locked = fixedTrip();
    const on = !!locked && !isManager();
    priceEl.readOnly = on;
    box.hidden = !on;
    // A seller reads the trip's price instead of opening it: the numbers on a
    // trip are the manager's, and a line of text cannot be edited by mistake.
    const line = form.querySelector('#trip-price-line');
    if (line) {
      const tn = form.querySelector('[name="tripName"]').value.trim();
      const trip = state.lists.find((l) => l.type === 'trip' && l.name === tn && l.active !== false);
      const p = trip && trip.price != null && String(trip.price).trim() !== '' ? Number(trip.price) : null;
      // A line that has nothing to say is not printed: before a trip was chosen
    // «أسعار الرحلة» sat under the picker on its own, reading like a dead link.
    line.textContent = !trip
        ? ''
        : p
          ? `${t('سعر الرحلة')}: ${money(p, trip.currency || currency())}${trip.fixed ? ` — ${t('سعر ثابت من المدير')}` : ''}`
          : t('المدير لسه محددش سعر للرحلة دي');
    }
    // The number itself is the trip's own prices for the party on the ticket,
    // which autoPrice() already writes; the lock only takes the keys away.
    if (on) autoPrice();
    if (line) line.hidden = !String(line.textContent || '').trim();
  };
  const priceAskBtn = form.querySelector('#price-ask-btn');
  if (priceAskBtn)
    priceAskBtn.onclick = () => {
      const locked = fixedTrip();
      if (!locked) return;
      const s = sheet(`<div class="pad form">
        <h3>طلب تعديل السعر</h3>
        <p class="hint">السعر الثابت ${esc(money(locked.price, locked.trip.currency || currency()))} — اكتب السعر اللي محتاجه والسبب، والمدير هو اللي يوافق.</p>
        <label>السعر المطلوب<input id="pa-price" type="number" inputmode="decimal" step="0.01" min="0" max="${MAX_TICKET_MONEY}" value="${esc(String(locked.price))}"></label>
        <label>السبب<input id="pa-reason" type="text" autocomplete="off" placeholder="ليه السعر مختلف؟"></label>
        <button class="primary" id="pa-save" type="button">ابعت الطلب</button>
        <button class="ghost" type="button" data-close>رجوع</button>
      </div>`);
      s.el.querySelector('#pa-save').onclick = () => {
        const price = String(s.el.querySelector('#pa-price').value || '').trim();
        const reason = String(s.el.querySelector('#pa-reason').value || '').trim();
        const num = readNumber(price);
        if (!price || !Number.isFinite(num) || num <= 0) return fieldError(s.el.querySelector('#pa-price'), t('اكتب سعر صحيح'));
        if (!reason) return fieldError(s.el.querySelector('#pa-reason'), t('اكتب سبب التعديل'));
        form.querySelector('#price-ask-price').value = String(num);
        form.querySelector('#price-ask-reason').value = reason;
        s.close();
        toast('الطلب هيروح للمدير مع التكت', 'ok');
      };
    };

  // The departure time is the schedule's, not the seller's memory: when the
  // trip, the boat and the date name a departure on the day's schedule, the
  // ticket takes that time. Typing one stops the app from touching it again.
  // A trip that has exactly one boat on the day's schedule has one possible
  // answer, so the form gives it instead of sitting half-filled and waiting for
  // a step the seller has no way of knowing about: the time comes from the
  // schedule, and the schedule is filed under the boat as well as the trip.
  const fillBoatFromSchedule = () => {
    const tnEl = form.querySelector('[name="tripName"]');
    const bnEl = form.querySelector('[name="boatName"]');
    const dtEl = form.querySelector('[name="tripDate"]');
    if (!tnEl || !bnEl || !dtEl) return;
    const tn = String(tnEl.value || '').trim();
    const dt = String(dtEl.value || '').trim();
    if (!tn || !dt) return;
    if (String(bnEl.value || '').trim()) return;
    const boats = [...new Set(
      scheduleOn(dt)
        .filter((x) => x.tripName === tn && String(x.time || '').trim())
        .map((x) => String(x.boatName || '').trim())
        .filter(Boolean),
    )];
    if (boats.length !== 1) return;
    bnEl.value = boats[0];
    const btn = form.querySelector('#pick-boat');
    if (btn) {
      btn.firstChild.nodeValue = boats[0];
      btn.classList.toggle('pick-unset', false);
    }
    bnEl.dispatchEvent(new Event('input', { bubbles: true }));
    bnEl.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const prefillTime = () => {
    fillBoatFromSchedule();
    const tn = form.querySelector('[name="tripName"]').value.trim();
    const bn = form.querySelector('[name="boatName"]').value.trim();
    const dt = form.querySelector('[name="tripDate"]').value;
    const el = form.querySelector('[name="tripTime"]');
    const chips = form.querySelector('#time-chips');
    // Every departure the day's schedule has for this trip and boat, in order
    // and without repeats. Two of them is the normal case on this coast, and
    // the ticket must carry the one the guest is on.
    const times = !tn || !bn || !dt ? [] : [...new Set(
      scheduleOn(dt)
        .filter((x) => x.tripName === tn && x.boatName === bn && String(x.time || '').trim())
        .map((x) => String(x.time).trim()),
    )].sort();
    // The box is required and can be empty: on a centre that has not put a
    // departure on the schedule yet, and on the first ticket of the morning
    // before a trip is picked. A blank required field with nothing to read is
    // the void he keeps pointing at, so the line under it says what to type.
    // Two departures on the schedule are their own prompt — the chips — and
    // then the line would be noise.
    const hint = form.querySelector('#time-hint');
    if (hint) hint.hidden = times.length >= 2 || String((el && el.value) || '').trim() !== '';
    if (!el || !tn || !bn || !dt) return;
    if (chips) {
      chips.hidden = times.length < 2;
      chips.innerHTML = times.length < 2 ? '' : times.map((tm) => `<button type="button" class="seg-item${el.value === tm ? ' on' : ''}" data-time="${esc(tm)}">${esc(timeText(tm, ''))}</button>`).join('');
      chips.querySelectorAll('[data-time]').forEach((b) => {
        b.onclick = () => {
          el.value = b.dataset.time;
          el.dataset.typed = '1';
          chips.querySelectorAll('[data-time]').forEach((x) => x.classList.toggle('on', x === b));
          keep();
        };
      });
    }
    if (el.dataset.typed === '1') return;
    // The trip's own departures are the answer, so the first one is already in
    // the field and the rest are one tap away. A blank picker over times the app
    // knows is the manager retyping what is already on the schedule.
    if (times.length) el.value = times[0];
    // Two departures and no choice yet: the field stays empty and the screen
    // asks, rather than picking the morning for a guest who booked the noon.

  };
  const timeEl = form.querySelector('[name="tripTime"]');
  if (timeEl) timeEl.addEventListener('input', () => {
    timeEl.dataset.typed = '1';
    const hint = form.querySelector('#time-hint');
    if (hint) hint.hidden = String(timeEl.value || '').trim() !== '';
  });
  for (const name of ['tripName', 'boatName', 'tripDate']) {
    const el = form.querySelector(`[name="${name}"]`);
    if (el) el.addEventListener('change', () => {
      prefillPrice();
      lockPrice();
    });
    if (el) el.addEventListener('change', prefillTime);
  }
  // The trip's own kind fills the mode, so a snorkel trip is a snorkel ticket
  // without a tap. A seller who chose the mode himself keeps his choice.
  const followTripMode = () => {
    if (modeTouched) return;
    const tn = String((form.querySelector('[name="tripName"]') || {}).value || '').trim();
    if (!tn) return;
    const trip = state.lists.find((l) => l.type === 'trip' && l.name === tn && l.active !== false);
    if (trip && typeof trip.snorkel === 'boolean') setMode(!!trip.snorkel);
    else if (tripIsSnorkel(tn)) setMode(true);
    else if (trip) setMode(false);
    modeTouched = false;
  };
  const tripNameEl = form.querySelector('[name="tripName"]');
  if (tripNameEl) tripNameEl.addEventListener('change', followTripMode);
  followTripMode();
  prefillTime();
  lockPrice();
  const setMode = (snorkel) => {
    snorkelOnly = snorkel;
    modeTouched = true;
    $('#mode-dive').classList.toggle('on', snorkel === false);
    $('#mode-snorkel').classList.toggle('on', snorkel === true);
    // A snorkel booking has no level, no gas, no kit and no box: the three
    // sections belong to the diving ticket and they leave the screen with it.
    for (const id of ['#more-sec', '#dive-sec', '#dive-card', '#kit-sec', '#kit-card']) {
      const el = $(id);
      if (el) el.style.display = snorkel ? 'none' : '';
    }
    // The mode is part of the draft like anything else he chose.
    keep();
  };
  $('#mode-dive').onclick = () => setMode(false);
  $('#mode-snorkel').onclick = () => setMode(true);

  // The diving half of the form is the diving half of the ticket: on a snorkel
  // booking it is not shown and it is not saved. The segments write into hidden
  // inputs, because a button that looks chosen and a value the form sends are
  // two different things until they are wired together.
  const segPick = (root, attr, input, multi) => {
    const wrap = $(root);
    if (!wrap || !$(input)) return;
    wrap.querySelectorAll(`[data-${attr}]`).forEach((b) => {
      b.onclick = () => {
        wrap.querySelectorAll(`[data-${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
        $(input).value = b.dataset[attr];
        keep();
      };
    });
  };
  segPick('#gas-seg', 'gas', '#gas-input');
  segPick('#nx-seg', 'nx', '#nx-input');
  segPick('#med-seg', 'med', '#med-input');
  segPick('#rel-seg', 'rel', '#rel-input');
  const kitBoxes = form.querySelectorAll('[data-kit]');
  const kitSync = () => {
    const picked = [...kitBoxes].filter((c) => c.checked).map((c) => c.dataset.kit);
    const hid = $('#kit-input');
    if (hid) hid.value = picked.join(',');
  };
  kitBoxes.forEach((c) => (c.onchange = kitSync));

  // The numbers on the phone are what the boat sells from. When they run low he
  // is told here, before he is in front of a guest with no signal — and the
  // ticket still writes, with a provisional number, if they run out.
  serialBlocks()
    .then((b) => {
      const n = heldTotal(b);
      const box = $('#serial-warn');
      if (!box || n >= SERIAL_LOW) return;
      box.hidden = false;
      box.textContent = `فاضل ${n} رقم تكت على الموبايل — لو النت قطع، التكت هيتكتب برقم مؤقت ويتظبط لوحده لما يرجع.`;
    })
    .catch(() => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    // An app that knows a newer build exists refuses the write — and that refusal
    // used to be a toast the update banner covered, so the button read as dead
    // with a guest at the desk. It says so on the form, where the seller is
    // looking, and the sentence stays until the screen changes.
    if (state.behind) {
      const say = $('#new-err') || (() => {
        const d = document.createElement('div');
        d.id = 'new-err';
        d.className = 'err';
        form.appendChild(d);
        return d;
      })();
      say.textContent = `${t('فيه نسخة جديدة من التطبيق')} — ${t('اضغط على الشريط فوق وحدّث الأول، والمسودة محفوظة')}`;
      // A message is not enough: the seller has a guest at the desk. The draft is
      // already kept, so the button does the whole job — apply the new build and
      // come back to the same ticket with «كمّل المسودة».
      if (!say.querySelector('.update-now')) {
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'primary update-now';
        go.textContent = t('حدّث وكمّل التكت');
        go.onclick = () => {
          markResumeDraft();
          if (window.__swApplyUpdate) window.__swApplyUpdate();
          else updateToNewest();
        };
        say.appendChild(document.createElement('br'));
        say.appendChild(go);
      }
      return;
    }
    if (form._normalizePhone) form._normalizePhone();
    // The price comes from the trip, and it is written a moment after the trip
    // and the boat are picked. A seller who taps create in that moment was told
    // «السعر ناقص» for a field that was about to fill itself: the prefill is
    // finished here first, so the button never refuses a number it already has.
    await prefillPrice().catch(() => {});
    const v = Object.fromEntries(new FormData(form).entries());
    const problems = [];
    // A booking with no name is not a booking: it would save a nameless row and
    // the list would look empty to whoever went looking for the guest. The name
    // comes from the passport review screen or, without a passport, from this
    // form, so the check looks at both.
    const merged = { ...(state.draft || {}), ...v };
    // Guest 1 is whatever the passport read or the form typed; the rest of the
    // party comes from the guest rows.
    const party = [guestOfBooking(merged), ...parseParty(v.party)];
    // The counter and the names have to agree before the ticket is written. A
    // counter left at three with one name typed saved a ticket of one guest and
    // said nothing on the screen: the boat list printed one line where the desk
    // had promised three, and the guide was a head short at the gangway. The
    // ticket still counts its guests from the names — a blank row is not a
    // person — so the count is asked for here, out loud, instead of being
    // quietly lowered.
    const counterGuests = Math.max(1, Number(v.pax) || 1);
    if (counterGuests > party.length) {
      problems.push(
        getLang() === 'en'
          ? `The guest counter says ${counterGuests} and the ticket has ${party.length} ${party.length === 1 ? 'name' : 'names'} — add the missing names or lower the count.`
          : `عدد الضيوف ${counterGuests} والتكت فيه ${party.length === 1 ? 'اسم واحد' : party.length + ' أسماء'} — اكتب باقي الأسماء أو قلّل العدد.`,
      );
    }
    // The hotel is optional: a guest who has not said where he is staying
    // still gets a ticket, and the ticket simply prints no hotel.
    // A missing field is named in the screen's own language: the label and the
    // word after it, both through the dictionary.
    // The field's own name, through the dictionary the form's labels use, so a
    // field can never be Arabic on the form and English in the error.
    const missing = (label) => (getLang() === 'en' ? `${t(label)} is missing` : `${label} ناقص`);
    for (const field of ['firstName', 'lastName', 'tripDate', 'tripName', 'boatName', 'price']) {
      if (!String(merged[field] || '').trim()) problems.push(missing(fieldLabel(field)));
    }
    // The guest's ticket says when the boat leaves. A trip with two departures
    // on the day's schedule was ticketed with no time at all, and the paper
    // printed «Time —» in the guest's hand.
    // The departure time is asked for and printed, but it is only required when
    // the day's schedule actually has departures for this trip and boat. A trip
    // with nothing on the schedule has no time to choose, and demanding one
    // stopped the ticket being written at all — a centre that had never filled
    // the schedule could not sell a single ticket.
    const schedTimes = [...new Set(
      scheduleOn(String(merged.tripDate || '')).filter((x) => x.tripName === String(merged.tripName || '').trim() && x.boatName === String(merged.boatName || '').trim() && String(x.time || '').trim()).map((x) => String(x.time).trim()),
    )];
    // Always required, not only when the schedule happens to hold a time: a
    // ticket saved with no departure time printed a blank on the day sheet, put
    // the guest on the boat list with no time, and left boarding with nothing to
    // hang on. The field is on the form either way, so it can always be filled.
    if (!String(merged.tripTime || '').trim()) {
      problems.push(getLang() === 'en' ? 'Departure time is missing — the guest has to know when the boat leaves' : 'وقت الرحلة ناقص — الضيف لازم يعرف البوت بيمشي الساعة كام');
    }
    // Which kind of ticket it is decides the paper the guest holds and the
    // fields the desk fills. It is asked, never assumed.
    if (snorkelOnly === null) {
      const tn = String(merged.tripName || '').trim();
      const trip = state.lists.find((l) => l.type === 'trip' && l.name === tn && l.active !== false);
      if (trip && typeof trip.snorkel === 'boolean') snorkelOnly = !!trip.snorkel;
      else if (tripIsSnorkel(tn)) snorkelOnly = true;
    }
    if (snorkelOnly === null) problems.push(getLang() === 'en' ? 'Diving or snorkel?' : 'اختار غوص ولا سنوركل');
    // A room belongs to a hotel: a walk-in with no hotel is ticketed without
    // one, and only a guest who names a hotel has to name the room in it.
    if (String(merged.hotel || '').trim() && !String(merged.room || '').trim()) problems.push(missing(fieldLabel('room')));
    // What was taken can never be more than the ticket costs. A paid of 50
    // against a price of 45.55 printed a balance of minus four forty-five in the
    // guest's hand and put fifty into the day's takings against forty-five
    // fifty-five of revenue: the drawer stops reconciling with the report. The
    // change is handed over at the desk; the ticket records the price.
    const priceNum = Math.round(readNumber(merged.price) * 100) / 100;
    const paidRaw = String(merged.amountPaid == null ? '' : merged.amountPaid).trim();
    const paidNum = paidRaw === '' ? priceNum : Math.round(readNumber(paidRaw) * 100) / 100;
    if (Number.isFinite(priceNum) && Number.isFinite(paidNum) && paidNum > priceNum + 0.004) {
      problems.push(
        getLang() === 'en'
          ? `Paid ${money(paidNum, merged.currency || 'EUR')} is more than the price ${money(priceNum, merged.currency || 'EUR')} — record the price and hand the change back to the guest.`
          : `المدفوع ${money(paidNum, merged.currency || 'EUR')} أكبر من السعر ${money(priceNum, merged.currency || 'EUR')} — سجّل السعر، والباقي رجّعه للضيف.`,
      );
    }
    if (v.isPrivate) {
      const others = boatBookingsOn(String(v.tripDate || ''), String(v.tripName ? v.boatName : '').trim());
      if (others.length)
        problems.push(
          getLang() === 'en'
            ? `This boat already has ${countPhrase(others.length, 'booking')} on that day — a private trip needs an empty boat.`
            : `المركب عليه ${countPhrase(others.length, 'booking')} في اليوم ده — البرايفت مش ممكن غير على مركب فاضي.`,
        );
    }
    // One way to refuse a save, so no path can refuse in silence: the line under
    // the button carries the reason, the screen is brought to it, and a toast
    // says the same thing. Three silent refusals in two rounds came from three
    // paths each doing their own thing.
    const refuseSave = (msg) => {
      const box = $('#trip-err');
      if (box) {
        box.innerHTML = `<div>• ${esc(msg)}</div>`;
        try { box.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      }
      toast(msg, 'err');
    };
    if (problems.length) {
      const noTrips = !state.lists.some((l) => l.type === 'trip' && l.active !== false);
      const noBoats = !state.lists.some((l) => l.type === 'boat' && l.active !== false);
      // A brand-new centre has no boats and no trips, so its very first booking
      // cannot be written — and the screen used to say «حاجات ناقصة» without
      // naming one. The list says which field, and a centre with an empty boat
      // or trip list gets the way through: the lists screen, one tap away.
      const gaps = [];
      if (noBoats) gaps.push(t('مفيش مراكب مسجلة — ضيف مركب من «القوائم» الأول'));
      if (noTrips) gaps.push(t('مفيش رحلات متسجلة — ضيف رحلة من «القوائم» الأول'));
      $('#trip-err').innerHTML =
        problems.map((p) => `<div>• ${esc(p)}</div>`).join('') +
        (gaps.length ? `<div>${gaps.map((g) => esc(g)).join(' · ')}</div><div><a class="link" href="#/lists">${esc(t('افتح القوائم'))}</a></div>` : '');
      toast(`${t('لسه فيه حاجات ناقصة')} — ${problems[0]}`, 'err');
      // The line and the button are not always on the same screenful: the form
      // is three pages tall on a phone, and a seller standing at the bottom
      // pressing «إنشاء التكت» saw the button refuse with nothing beside it.
      // The screen is brought to the line that says what is missing.
      try {
        const box = $('#trip-err');
        if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch (e) {}
      return;
    }
    // A date in the past is allowed — he may be writing up yesterday's paper —
    // but it must not happen by accident, because that booking never lands in
    // today's takings.
    const d = String(v.tripDate || '');
    if (d && d < todayISO()) {
      const past = await askPastDate(d);
      if (!past) {
        // A refusal with no words is a button that does nothing. If he backs
        // out of the past-date question the ticket is not written, and the
        // screen says so where the button is.
        refuseSave(getLang() === 'en'
          ? 'The date is in the past — the ticket was not saved. Change the date, or confirm it is right.'
          : 'التاريخ فات — التكت ما اتحفظش. غيّر التاريخ، أو أكّد إنه صح.');
        return;
      }
    }
    if (saving) return;
    saving = true;
    // A draft write that was already queued must not land after the ticket is
    // saved, or the finished ticket would leave a draft behind it.
    clearTimeout(keepT);
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'بيتحفظ…';
    try {
      // The date was confirmed on this screen a moment ago; asking again inside
      // the save made him tap «أيوة» twice for the same ticket.
      // An infant is a guest row with its own type. The record keeps the two
      // lists it always had, because the ticket, the boat list, the coast-guard
      // notice, the sheets and the day totals all read them: the split happens
      // here, once, instead of on every paper.
      // A counted guest row with no name is refused here, and the row is named.
      // The record already drops a blank row rather than inventing a head, but
      // that happened silently: a party of four went onto the boat list as one
      // guest and nobody at the desk was told. On a boat list, silence is the
      // dangerous answer, so the form stops and says which row is empty.
      const blankRow = party.findIndex((g) => g && !String(g.firstName || '').trim() && !String(g.lastName || '').trim());
      if (blankRow >= 0) {
        toast(`الضيف ${arDigits(blankRow + 2)} فاضي — اكتب اسمه أو قلّل العدد`, 'err');
        btn.disabled = false;
        btn.textContent = 'إنشاء التكت ';
        return;
      }
      const saved = await saveBooking(
        {
          ...state.draft,
          ...v,
          // A number typed by hand makes this a passport ticket, exactly as it
          // does on the booking-edit screen: the record should not stay marked
          // no-passport while it holds a number the seller read off the passport.
          noPassport: !!(state.draft && state.draft.noPassport) && !String(v.passportNumber || '').trim(),
          idCard: !!(state.scan && state.scan.idCard),
          snorkelOnly,
          guests: party.filter((g) => g && g.paxType !== 'infant'),
          infantGuests: party.filter((g) => g && g.paxType === 'infant'),
        },
        { pastConfirmed: true },
      );
      if (!saved) {
        // Nothing was written. That used to be silent — the button went back to
        // its label and the form stayed, and a desk read the quiet as «saved».
        // Whatever stopped it says so now, on the form and in a toast.
        btn.disabled = false;
        btn.textContent = 'إنشاء التكت ';
        const box = $('#trip-err');
        const why = getLang() === 'en' ? 'No ticket was written — check the messages above and try again.' : 'مفيش تكت اتكتب — راجع الرسالة فوق وجرّب تاني.';
        if (box) box.innerHTML = `<div>${esc(why)}</div>`;
        toast(why, 'err');
        return;
      }
      // The ticket just written is where the «تكت» step goes from here.
      state.lastTicketId = (saved && (saved.id || saved)) || '';
      await ensureHotel(v.hotel);
      // The booking has to be readable back before the screen says it is done:
      // a save that silently went nowhere is the one thing worse than an error.
      const back = await store.get(saved.id);
      if (!back) throw new Error('الحجز مش موجود في التخزين بعد الحفظ — ' + saved.id);
      state.scan = null;
      state.draft = null;
      state.tripDraft = null;
      state.continueDraft = false;
      await dropDraft();
      // The ticket goes to the guest's WhatsApp as soon as it exists. A phone
      // browser blocks a window opened after an await, so the open is attempted
      // here and, if it is refused, the ticket screen carries the button that
      // does the same thing — the send never fails silently.
      // One sender, not two. Saving used to open WhatsApp by itself with a
      // short old-style note, and a second, better message could follow from
      // «ابعت التكت»: two senders, two different texts, and the guest could get
      // both. The screen the seller lands on carries the one button, with the
      // letter and the ticket picture.
      state.waBlocked = null;
      // Opening the list later lands on the day this booking belongs to.
      state.listPrefilter = { date: saved.tripDate };
      location.hash = '#/booking/' + saved.id;
    } catch (err) {
      await logError('trip submit', err, { fields: Object.keys(v || {}).length });
      btn.disabled = false;
      btn.textContent = 'إنشاء التكت ';
      const box = $('#trip-err');
      if (box) box.innerHTML = '<div>مقدرتش أحفظ الحجز: ' + esc(err.message || err) + '</div>';
      toast('مقدرتش أحفظ: ' + (err.message || err), 'err');
    } finally {
      saving = false;
    }
  });
}

// A hotel typed at the counter is remembered, marked as coming from a booking so
// the manager can tidy the name or fill in the English one later.
async function ensureHotel(name) {
  const n = String(name || '').trim();
  if (!n) return;
  const norm = (v) => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const known = state.lists.some(
    (l) =>
      l.type === 'hotel' &&
      (norm(l.name) === norm(n) || norm(l.nameEn) === norm(n) || (l.aliases || []).some((a) => norm(a) === norm(n))),
  );
  if (known) return;
  const id = listId('hotel', n);
  if (state.lists.some((l) => l.id === id)) return;
  await store.put(
    'list',
    { id, type: 'hotel', name: n, nameEn: '', aliases: [], active: true, fromBooking: true, createdAt: new Date().toISOString() },
    id,
  );
  await reload();
  syncNow();
}

// A serial is never issued twice. The centre keeps a counter per day; the next
// number is the higher of that counter and the count of serials already out,
// and it steps forward until the number is unused on every booking this phone
// holds — including one that came in from another device a moment ago.
const SERIAL_PREFIX = 'HRG';


// Local wall-clock stamp: toISOString is UTC, and a cancellation at 00:10 in
// Cairo would print as yesterday.
function stampLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// A device tag, minted once and kept on this phone. Two phones booking offline
// on the same day both count from what they hold, so the counter alone can
// produce the same serial twice; the tag makes the two strings different and
// the number still reads in order on the paper. Serials already written keep
// their old shape (HRG-261217-018) and still read, sort and search as before.
async function deviceTag() {
  let tag = await meta.get('deviceTag').catch(() => null);
  if (!tag) {
    const bytes = new Uint8Array(2);
    crypto.getRandomValues(bytes);
    tag = [...bytes].map((x) => x.toString(36).padStart(2, '0')).join('').toUpperCase().slice(0, 3);
    await meta.set('deviceTag', tag).catch(() => {});
  }
  return tag;
}

// The day's numbers, from the centre. A block of them arrives in one answer and
// is kept on the phone, so a phone with no signal sells from its own block and
// still cannot land on another phone's number. A device that has never reached
// the server has no block: it falls back to its own counter and the device tag,
// which keeps the whole serial unique but not the number inside it.
// The number a ticket carries, whichever shape it was issued in. The counter
// carries forward from the highest number the centre has on a ticket, so a
// fresh server counter can never hand out a number that is already on paper.
function serialNumber(serial) {
  const v = String(serial || '').trim();
  let m = v.match(/^HRG(\d{8})(\d+)$/);
  if (m) return Number(m[2]) || 0;
  m = v.match(/^HRG-\d{6}-(\d{1,4})(?:-[A-Za-z0-9]{2,4})?$/);
  if (m) return Number(m[1]) || 0;
  m = v.match(/^[A-Za-z]{2,5}-(\d{1,4})$/);
  if (m) return Number(m[1]) || 0;
  if (/^\d+$/.test(v)) return Number(v) || 0;
  return 0;
}

// The number printed on the paper is the number he types back. A ticket sold
// with a real block carries HRG251225 07; one sold offline carries the
// provisional number this phone minted, HRG-251225-7-4Z1, tag and all. Matching
// only the digits inside the typed text found nothing for the provisional ones —
// their digits are a date and a counter, not the ticket — so a paper printed on
// a phone that had no block could not be found by the number on it.
function findBookingBySerial(input) {
  const typed = String(input == null ? '' : input).trim().toUpperCase().replace(/\s+/g, '');
  if (!typed) return null;
  const all = state.bookings || [];
  const flat = (v) => String(v == null ? '' : v).trim().toUpperCase().replace(/[\s-]/g, '');
  const want = flat(typed);
  const exact = all.find((b) => flat(b.serial) === want);
  if (exact) return exact;
  // A bare number still finds a real ticket, and the newest of two tickets that
  // share a number is the one he means.
  if (/^\d{1,4}$/.test(typed)) {
    const n = Number(typed);
    const same = all.filter((b) => serialNumber(b.serial) === n);
    if (same.length) return same.slice().sort((a, b) => String(b.serial).localeCompare(String(a.serial)))[0];
  }
  // The paper pads an old number back to three digits; the store may hold 14.
  return all.find((b) => flat(padSerial(b.serial)) === want) || null;
}

// The highest number the centre has already printed, on any day.
function centreFloor() {
  return (state.bookings || []).reduce((m, x) => Math.max(m, serialNumber(x.serial)), 0);
}

async function serialBlocks() {
  return (await meta.get('serialBlocks').catch(() => null)) || {};
}

async function saveBlocks(b) {
  await meta.set('serialBlocks', b).catch(() => {});
}

const SERIAL_BLOCK = 100;
// A phone is on a boat for hours with no signal, so it carries a hundred
// numbers: more than a full day of selling. The server hands out fifty at a
// time, so a hundred arrives as two blocks, each its own range — two ranges
// that touch are still a hundred numbers in a row, and a range is never wider
// than what the server actually gave.
const SERIAL_CHUNK = 50;
// The next block is fetched in the background as soon as the phone is online
// with fewer than twenty numbers left, so the seller never waits and never
// meets the refusal line.
const SERIAL_LOW = 20;

// Every range of numbers this phone holds, in the order they were given.
function liveRanges(b) {
  return (Array.isArray(b && b.ranges) ? b.ranges : []).filter((r) => r && Number(r.next) <= Number(r.to));
}

function heldTotal(b) {
  return liveRanges(b).reduce((n, r) => n + (Number(r.to) - Number(r.next) + 1), 0);
}

function highestHeld(b) {
  return liveRanges(b).reduce((m, r) => Math.max(m, Number(r.to)), 0);
}

async function fetchChunk(floor) {
  const got = await reserveSerials({ day: todayISO(), size: SERIAL_CHUNK, floor });
  if (!got || got.error || !Number.isFinite(Number(got.from))) return null;
  return { from: Number(got.from), to: Number(got.to), next: Number(got.from) };
}

async function takeBlockNumber() {
  const b = await serialBlocks();
  const list = liveRanges(b);
  if (list.length) {
    const r = list[0];
    const n = Number(r.next);
    r.next = n + 1;
    b.ranges = list;
    await saveBlocks(b);
    topUpSoon();
    return n;
  }
  const fresh = await fetchChunk(Math.max(centreFloor(), highestHeld(b)));
  if (!fresh) return null;
  const n = Number(fresh.next);
  const b2 = await serialBlocks();
  b2.ranges = [...liveRanges(b2), { ...fresh, next: n + 1 }];
  await saveBlocks(b2);
  return n;
}

// The next numbers, fetched while there is still something to sell with, so the
// seller never sees a wait and the phone is never caught with nothing left.
let topUpBusy = false;
async function topUpNow() {
  if (topUpBusy) return;
  topUpBusy = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    let b = await serialBlocks();
    if (heldTotal(b) >= SERIAL_LOW) return;
    // Two chunks at most per pass: that is the hundred the phone should carry.
    for (let i = 0; i < 2; i++) {
      if (heldTotal(b) >= SERIAL_BLOCK) break;
      const floor = Math.max(centreFloor(), highestHeld(b));
      const fresh = await fetchChunk(floor);
      if (!fresh) break;
      b = await serialBlocks();
      b.ranges = [...liveRanges(b), fresh];
      await saveBlocks(b);
    }
  } catch (e) {
    /* the numbers in hand still sell tickets */
  } finally {
    topUpBusy = false;
  }
}

// Called after a number is issued. It never blocks the seller: the fetch runs
// on its own and the ticket is already numbered.
function topUpSoon() {
  setTimeout(() => { topUpNow(); }, 50);
}

// A number this phone mints for itself when it holds no block and cannot reach
// the server: the day's count it can see, with the device tag on the end. Two
// phones selling on the same boat with no signal cannot land on the same
// string, and the paper still reads as a ticket number. It is provisional on
// the record, and takes a real number the moment the server is reached.
async function provisionalSerial(tripDate) {
  const issue = (tripDate || todayISO()).slice(0, 10);
  const tag = await deviceTag();
  let n = Math.max(centreFloor(), highestHeld(await serialBlocks())) + 1;
  let candidate = `${formatSerial(n, issue)}-${tag}`;
  let guard = 0;
  while (state.bookings.some((x) => x.serial === candidate) && guard++ < 500) {
    n += 1;
    candidate = `${formatSerial(n, issue)}-${tag}`;
  }
  return candidate;
}

// The serial. A number from the phone's own block when it holds one; with no
// block and no server, the ticket is still written — a guest standing at the
// desk on a boat with no signal is sold a ticket, not sent away — and carries a
// provisional number this phone minted. `provisional` says which kind it is,
// and the record keeps it so the number can be set right later.
async function nextSerial(tripDate) {
  const issue = (tripDate || todayISO()).slice(0, 10);
  for (let i = 0; i < 3; i++) {
    const n = await takeBlockNumber();
    if (n == null) break;
    const candidate = formatSerial(n, issue);
    // Read the store: another device's ticket can arrive in the middle of this.
    const held = await store.list('booking');
    const base = (v) => String(v || '').replace(/-[A-Za-z0-9]{2,4}$/, '');
    if (!held.some((x) => x.serial === candidate || base(x.serial) === candidate)) return { serial: candidate, provisional: false };
  }
  return { serial: await provisionalSerial(tripDate), provisional: true };
}

// A provisional number is a promise, not a name: as soon as a real block lands,
// the ticket takes a number the centre handed out, and the number it carried
// stays on the record so a ticket already on paper can still be found by it.
// Once a ticket's number is on paper, or in a guest's WhatsApp, it is that
// ticket's number for life. A provisional number minted offline used to be
// corrected the moment the server came back, which left the guest holding a
// number the desk could not find. The record keeps the mark, the day sheet
// prints what the guest is holding, and the number is never rewritten.
async function lockSerial(bk, how) {
  if (!bk || !bk.id || bk.serialLocked) return;
  const at = new Date().toISOString();
  try {
    const r = await patchBk(bk.id, { serialLocked: { at, how } });
    if (r) bk.serialLocked = (r && r.serialLocked) || { at, how };
  } catch (e) {
    /* the number on the record still stands */
  }
}

let renumberBusy = false;
async function renumberProvisional() {
  if (renumberBusy) return 0;
  // A ticket whose number is already on paper or in a guest's hands is not in
  // this list: its provisional number stays, marked as provisional.
  const rows = (state.bookings || []).filter((b) => b.serialProvisional && !b.cancelled && !b.serialLocked);
  if (!rows.length) return 0;
  renumberBusy = true;
  try {
    let done = 0;
    for (const b of rows) {
      // The duplicate test reads the store, not the array this loop started
      // with. A sync landing between two rows replaces state.bookings, and the
      // in-memory check then waved through a number another ticket had just
      // taken: two tickets, one serial, both printed.
      let written = null;
      for (let attempt = 0; attempt < 5 && !written; attempt++) {
        const n = await takeBlockNumber();
        if (n == null) break;
        const issue = (b.tripDate || todayISO()).slice(0, 10);
        const candidate = formatSerial(n, issue);
        const held = await store.list('booking');
        // A frozen provisional number keeps its base: «HRG2612202601-725» and a
        // later «HRG2612202601» read as the same ticket to a person at the
        // gangway, whatever the string compare says.
        // The base is the number without its device tag. Splitting on the first
        // hyphen gave «HRG» for every new-shape serial, so the guard waved
        // everything through and a frozen HRG-261226-01-086 was joined by a
        // fresh HRG-261226-01.
        const base = (v) => String(v || '').replace(/-[A-Za-z0-9]{2,4}$/, '');
        if (held.some((x) => x.id !== b.id && (x.serial === candidate || base(x.serial) === candidate))) continue;
        const r = await patchBk(b.id, { serial: candidate, serialPrev: b.serial, serialProvisional: false });
        if (!r) continue;
        written = candidate;
      }
      if (!written) continue; // it keeps its provisional number rather than share one
      b.serial = written;
      b.serialProvisional = false;
      done += 1;
    }
    if (done) {
      await logEvent(`اتظبط رقم ${done} تكت كان برقم مؤقت — الأرقام الحقيقية وصلت`, { kind: 'booking' });
      syncNow();
    }
    return done;
  } finally {
    renumberBusy = false;
  }
}

// Blocks for the days he is likely to sell into, fetched once a day while there
// is a connection: a phone that loses signal in the morning can still number
// every ticket it writes.
let serialBlocksBusy = false;
async function ensureSerialBlocks() {
  // Sign-in and the first finished sync can both land in the same second. One
  // pass is enough, and a second would spend a whole block for nothing.
  if (serialBlocksBusy) return;
  serialBlocksBusy = true;
  try {
    const b = await serialBlocks();
    if (heldTotal(b) >= SERIAL_LOW) return;
    const tried = Number((await meta.get('serialBlocksTried')) || 0);
    if (tried && Date.now() - tried < 15 * 60 * 1000) return;
    const floor = Math.max(centreFloor(), highestHeld(b));
    const got = await reserveSerials({ day: todayISO(), size: SERIAL_CHUNK, floor });
    if (!got || got.error) {
      if (got && [400, 401, 403, 404].includes(Number(got.error))) {
        await meta.set('serialBlocksTried', Date.now()).catch(() => {});
      }
      return;
    }
    const b2 = await serialBlocks();
    b2.ranges = [...liveRanges(b2), { from: Number(got.from), to: Number(got.to), next: Number(got.from) }];
    await saveBlocks(b2);
    await meta.set('serialBlocksFor', todayISO()).catch(() => {});
    topUpSoon();
  } catch (e) {
    /* numbering still works from whatever block is on the phone */
  } finally {
    serialBlocksBusy = false;
  }
}

// The most one ticket can be worth. A dive ticket is tens or hundreds in any
// currency he trades in; a hundred thousand is far above the largest party on
// the biggest boat and far below the number that arrives from a stuck key. The
// price box had no ceiling at all, and 999999999 went straight into the day's
// takings.
const MAX_TICKET_MONEY = 100000;

function priceOf(v) {
  return Number(v.price || 0) || 0;
}

// What is wrong with the money he typed, in his words, or an empty string. The
// field refuses it as he types and saveBooking refuses it again before the
// ticket is written: a negative price is not a discount, it is a hole in the
// day's takings, and the seller's home printed it as «€ -50 محصّل».
function moneyProblem(price, paid) {
  if (!Number.isFinite(price) || !Number.isFinite(paid)) return 'اكتب السعر والمدفوع أرقام';
  if (price < 0) return 'السعر مش ممكن يكون بالسالب';
  if (paid < 0) return 'المدفوع مش ممكن يكون بالسالب';
  if (price > MAX_TICKET_MONEY) return 'السعر أكبر من الحد الأقصى للتكت';
  if (paid > MAX_TICKET_MONEY) return 'المدفوع أكبر من الحد الأقصى للتكت';
  // More paid than the price is not a rounding: it puts money in the drawer that
  // the guest never handed over, and the day close then counts it. The form
  // stops it here instead of capping it later, because a cap would undercount a
  // real overpayment and nobody would see that it had.
  if (paid > price) return 'المدفوع أكتر من السعر — عدّل السعر أو المدفوع';
  return '';
}

// How the ticket's price was reached, in one line under it: the trip's two
// prices times the party. A number the seller typed himself says so, so nobody
// later mistakes it for the app's own sum.
function priceWorkLine(bk) {
  // A ticket written before the rule existed can still say it took more than its
  // price. It is not corrected here and its money is not hidden: the line names
  // it so a manager can fix the ticket instead of trusting the number.
  const overPaid =
    Number(bk.amountPaid || 0) - Number(bk.price || 0) > 0.004
      ? `<div class="warn">المدفوع أكتر من السعر — عدّل السعر أو المدفوع</div>`
      : '';
  if (bk.priceAdult == null) return overPaid;
  const split = partySplit(bk);
  const bits = [`${split.adults} × ${money(bk.priceAdult, bk.currency)}`];
  if (split.children) bits.push(`${split.children} × ${money(bk.priceChild == null ? bk.priceAdult : bk.priceChild, bk.currency)}`);
  let line = `${bits.join(' + ')}`;
  if (bk.childFellBack && split.children) line += ` — ${t('مفيش سعر طفل، حسبناه بسعر الكبير')}`;
  if (!bk.priceAuto) line += ` — ${t('السعر متعدل بإيد البائع')}`;
  // The manager can change the price after the ticket is written. The working
  // under it is what the trip's prices made at booking time, so once the two
  // disagree the guest's receipt showed a total its own maths did not reach:
  // «€120» above «1 × €90» with the €30 explained nowhere. The working stays as
  // it was, and the change gets its own line, so the paper adds up and still
  // says what was true when the ticket was sold.
  const worked = Math.round(
    (split.adults * Number(bk.priceAdult || 0) + split.children * Number(bk.priceChild == null ? bk.priceAdult : bk.priceChild || 0)) * 100,
  ) / 100;
  const now = Math.round(Number(bk.price || 0) * 100) / 100;
  const changed =
    Math.abs(now - worked) > 0.004
      ? `<div class="kv-row"><span>${esc(t('السعر اتغيّر بعد الحجز'))}</span><b dir="auto" dir="ltr">${esc(
          `${money(worked, bk.currency)} ← ${money(now, bk.currency)}`,
        )}</b></div>`
      : '';
  // Once the price was edited the working is no longer «the price calc» — it is
  // what the trip's prices made when the ticket was sold. Labelled as the
  // current sum it contradicted the total above it («€70» over «1 × €35»).
  return `<div class="kv-row"><span>${esc(t(changed ? 'حساب السعر وقت الحجز' : 'حساب السعر'))}</span><b dir="auto">${esc(line)}</b></div>${changed}`;
}

// Adults and children on a ticket, and what the trip's own two prices make of
// them. A trip with no child price uses the adult price for the child and says
// so, instead of inventing a number nobody set.
function partySplit(b) {
  const gs = guestList(b || {});
  const children = gs.filter((g) => g && g.paxType === 'child').length;
  return { adults: Math.max(0, gs.length - children), children };
}
function priceFromTrip(trip, split) {
  if (!trip) return null;
  const adult = Number(trip.price);
  if (!Number.isFinite(adult) || adult <= 0) return null;
  const raw = trip.priceChild;
  const num = Number(raw);
  const hasChild = raw != null && String(raw).trim() !== '' && Number.isFinite(num) && num > 0;
  const child = hasChild ? num : adult;
  const total = Math.round((split.adults * adult + split.children * child) * 100) / 100;
  return { total, adult, child: hasChild ? child : null, fellBack: !hasChild };
}

function paidOf(v) {
  // Empty is nothing taken, never «paid in full». The form fills the box with
  // the ticket's own total the moment the price is there, so the number the
  // guest owes is always on screen and he lowers it if they paid less.
  const typed = String(v.amountPaid == null ? '' : v.amountPaid).trim();
  if (typed === '') return 0;
  return Number(typed) || 0;
}

// --- the same passport twice on the same day ------------------------------
// Not an error and never a block: the guest may be diving twice, a digit may
// have been mistyped, or the ticket may have been written twice. The guard
// shows the ticket that already holds that number and lets him decide.
function passportKey(v) {
  return String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, '');
}

// The passport number is the one thing two tickets for one person share, so a
// repeat guest was caught by it. A guest written in without a passport was not
// looked for at all: the same person twice on the same day, two tickets, two
// charges, and no word. The name is a weaker key, so it is only used when
// neither side has a number, and the sheet says which one matched.
function nameKeyOf(g) {
  return String(((g && g.firstName) || '') + ' ' + ((g && g.lastName) || ''))
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function duplicatePassports({ date, guests, ignoreId }) {
  const all = (guests || []).filter((g) => g && nameKeyOf(g).length >= 2);
  const byNum = all.filter((g) => !g.noPassport && passportKey(g.passportNumber));
  const byName = all.filter((g) => !passportKey(g.passportNumber));
  if (!date || (!byNum.length && !byName.length)) return [];
  const hits = [];
  for (const b of state.bookings) {
    if (b.cancelled || b.id === ignoreId || b.tripDate !== date) continue;
    for (const g of guestList(b)) {
      const k = g.noPassport ? '' : passportKey(g.passportNumber);
      if (k) {
        if (byNum.some((m) => passportKey(m.passportNumber) === k)) hits.push({ kind: 'passport', booking: b, guest: g, passportNumber: k, name: nameKeyOf(g) });
        continue;
      }
      const nk = nameKeyOf(g);
      if (!nk || nk.length < 2) continue;
      if (byName.some((m) => nameKeyOf(m) === nk)) hits.push({ kind: 'name', booking: b, guest: g, passportNumber: '', name: nk });
    }
  }
  // One line per ticket: a ticket that carries the same number twice (the guest
  // row and an extra guest row) is still one ticket to go and look at.
  const seen = new Set();
  return hits.filter((h) => {
    const k = `${h.booking.id}|${h.kind}|${h.passportNumber || h.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// True to carry on saving, false when he went back to look at the other ticket.
function confirmDuplicates({ date, guests, ignoreId }) {
  const hits = duplicatePassports({ date, guests, ignoreId });
  if (!hits.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(
      `<h2 class="section">${esc(hits.some((h) => h.kind === 'passport') ? t('الرقم ده متسجل قبل كده النهاردة') : t('الاسم ده متسجل قبل كده النهاردة'))}</h2>
      <div class="card">
        ${hits
          .map(
            (h) => `<div class="staff-row"><div class="staff-main">
              <div class="staff-name" dir="auto">${esc(guestName(h.guest) || '—')} · ${h.kind === 'passport' ? `<span dir="ltr">${esc(h.passportNumber)}</span>` : esc(t('من غير رقم جواز سفر'))}</div>
              <div class="staff-role" dir="auto">${esc(h.booking.serial || '—')} · ${esc(h.booking.sellerName || '—')} · ${esc(h.booking.tripName || '—')} · ${esc(boatPair(h.booking.boatName) || '—')}</div>
            </div></div>`,
          )
          .join('')}
      </div>
      <p class="hint">${esc(t('ممكن يكون ضيف جه قبل كده، أو رقم مكتوب غلط، أو تكت اتكتب مرتين. بص على التكت التاني الأول.'))}</p>
      <button class="primary" id="dup-go" type="button">${esc(t('احفظ برضه'))}</button>
      <button class="ghost" type="button" data-close>${esc(t('رجوع'))}</button>`,
      { onClose: () => { if (!answered) resolve(false); } },
    );
    s.el.querySelector('#dup-go').onclick = () => {
      answered = true;
      s.close();
      resolve(true);
    };
  });
}

async function saveBooking(v, opts = {}) {
  // The write path itself refuses a role that cannot sell, not only the screen
  // in front of it: a ticket must never be writable from a screen that was
  // added later and forgot the check.
  if (!canSell()) {
    // The one refusal on this path that used to say nothing: the screen went
    // quiet and the desk read it as a dead button.
    toast(t2('الحساب ده مش بيبيع — التكت بيتعمل من حساب بائع أو مدير', 'This account cannot sell. A ticket is written from a seller or manager account'), 'err');
    return null;
  }
  if (await licenceLock('مش هينفع تسجل جديد')) return null;
  // The second refusal, on the way to the record: the box can be bypassed by a
  // screen that sets the value itself, and the ticket is the thing that must
  // never carry a negative or an absurd amount.
  const moneyBad = moneyProblem(priceOf(v), paidOf(v));
  if (moneyBad) {
    toast(moneyBad, 'err');
    return null;
  }
  // A row he opened and left empty is worth one sentence, at the moment he
  // saves. It used to be written on the ticket as well, which meant every
  // ticket sold kept saying it for ever, and said the wrong number when the
  // count was wrong. The record does not carry it any more.
  const blankOpened = (Array.isArray(v.guests) ? v.guests : []).filter(
    (g) => !(String((g && g.firstName) || '').trim() || String((g && g.lastName) || '').trim() || String((g && g.passportNumber) || '').trim()),
  ).length;
  if (blankOpened > 0) {
    toast(
      blankOpened === 1
        ? 'سيبت صف فاضي — مش محسوب في عدد الضيوف'
        : blankOpened === 2
          ? 'سيبت صفين فاضيين — مش محسوبين في عدد الضيوف'
          : `سيبت ${blankOpened} صفوف فاضية — مش محسوبين في عدد الضيوف`,
    );
  }
  const scan = state.scan;
  const id = uid();
  // The number: from the phone's block, or — with no block and no signal —
  // minted here with this device's tag, so the guest is sold a ticket and the
  // number is set right when the server is reached.
  const issued = await nextSerial(v.tripDate);
  const serial = issued.serial;
  if (!serial) {
    toast('مش عارف يطلع رقم للتكت — جرّب تاني', 'err');
    return null;
  }
  // A row with nothing in it is not a guest: it is a block he opened and did
  // not fill. It is dropped here, before anything counts it.
  const named = (g) =>
    !!(String(g && g.firstName || '').trim() || String(g && g.lastName || '').trim() || String(g && g.passportNumber || '').trim());
  const allRows = Array.isArray(v.guests) ? v.guests : [];
  const named2 = allRows.filter(named);
  // Some paths hand the party over with guest 1 already in it, holding the
  // booking's own name. That row is the leader, not a second person: it is the
  // form's own name fields, and counting it again put a duplicate on the ticket
  // and a phantom line on the boat list.
  const leaderKey = (x) => `${String(x.firstName || '').trim()} ${String(x.lastName || '').trim()}`.toLowerCase().replace(/\s+/g, ' ');
  const ppKey = (x) => String(x || '').trim().toUpperCase();
  const headRow = named2[0];
  // The leader is the booking's own name fields. On a passport ticket that row
  // also carries the same passport number, and the old test only dropped it when
  // it had no number — so every passport ticket kept its holder twice: counted
  // on the ticket, printed twice on the guest copy and twice on the boat list.
  const isLeader =
    !!headRow &&
    leaderKey(headRow) === leaderKey(v) &&
    (ppKey(headRow.passportNumber) === ppKey(v.passportNumber) ||
      (!ppKey(headRow.passportNumber) && !ppKey(v.passportNumber)));
  const partyRows = isLeader ? named2.slice(1) : named2;
  const partyCount = 1 + partyRows.length;
  // An infant row he opened and left empty is not a baby: it must not reach the
  // record, or the ticket counts a person who is not there.
  const infantRows = (Array.isArray(v.infantGuests) ? v.infantGuests : []).filter(named);
  // How many blocks he opened and left empty: the rows with no name and no
  // passport in them. Counted here and said here, once, at the moment of
  // saving. It is not stored on the ticket: a number written into the record
  // is read back for ever, so a ticket sold under an older count kept claiming
  // an empty row that was never there.
  const blankRows = allRows.length - named2.length;
  const record = {
    id,
    serial,
    // True when this phone minted the number itself because it had no block and
    // no signal: renumberProvisional() replaces it once the server answers.
    serialProvisional: !!issued.provisional,
    tripDate: v.tripDate,
    tripName: String(v.tripName || '').trim(),
    boatName: String(v.boatName || '').trim(),
    hotel: String(v.hotel || '').trim(),
    room: String(v.room || '').trim(),
    roomsCount: roomCount(v.room),
    price: priceOf(v),
    // The trip's two prices and the party the price was worked out from, kept on
    // the ticket so the paper can show the sum and the day sheet can be read
    // back later. priceAuto says the seller took the computed number as it was;
    // a number he typed over is his, and nothing recalculates it behind him.
    priceAdult: null,
    priceChild: null,
    childFellBack: false,
    priceAuto: false,
    // Paid is what the seller saw in the box. The form fills that box with the
    // ticket's own total the moment the price is there, so an empty box means
    // nothing was taken — never «paid in full» behind his back.
    amountPaid: paidOf(v),
    // How the money was taken. The day close prints it against every ticket, so
    // it is recorded with the ticket rather than guessed at closing time.
    payMethod: String(v.payMethod || '').trim() || 'cash',
    // The trip's own currency, not the app's last one: a trip priced in dollars
    // was issuing a euro ticket, and the day's totals then added dollars to
    // euros. The trip is the price list, so it decides the money.
    currency:
      ((state.lists || []).find((l) => l && l.type === 'trip' && String(l.name || '').trim() === String(v.tripName || '').trim() && l.active !== false) || {}).currency ||
      v.currency ||
      currency(),
    // The party is the pax, counted from the guest rows that actually carry a
    // person: guest 1 is the booking's own name fields, plus every extra row
    // that has a name or a passport in it. The number is never read from the
    // counter on its own, so a row left blank cannot make the ticket claim a
    // head that is not on the boat list, and the boat list cannot print fewer
    // lines than the ticket says.
    pax: partyCount,
    // Guest 1 is the booking's own fields; this holds the rest of the party.
    guests: partyRows.map((g) => {
      // A guest on snorkel carries no dive data, even if he was marked a diver
      // first and changed his mind: nothing may print a certification for a
      // snorkeller.
      const snorkelGuest = g.activity === 'snorkel';
      return {
      // Each row carries its own kind. The adult/child switch on the form is
      // guest 1's, and copying it onto every row made a party of one child and
      // one adult read as two children on the ticket — and priced as two.
      paxType: g.paxType === 'child' ? 'child' : 'adult',
      firstName: String(g.firstName || '').trim(),
      lastName: String(g.lastName || '').trim(),
      dob: g.dob || '',
      sex: g.sex || '',
      nationality: iso3(g.nationality),
      passportNumber: String(g.passportNumber || '').toUpperCase().trim(),
      issuingCountry: iso3(g.issuingCountry),
      passportExpiry: g.passportExpiry || '',
      // A guest with no passport number on the ticket is a guest who was not
      // checked, and the paper has to say so, exactly as it does for guest 1.
      noPassport: g.noPassport === true || !String(g.passportNumber || '').trim(),
      // The guest's own dive data. Without these four the boat list and the
      // coast-guard notice printed a blank certification for a second diver,
      // which is the one thing the paper exists to show.
      diver: !snorkelGuest && (g.diver === true || g.activity === 'dive'),
      activity: g.activity === 'snorkel' ? 'snorkel' : g.activity === 'dive' ? 'dive' : '',
      certLevel: snorkelGuest ? '' : String(g.certLevel || '').trim(),
      certOrg: snorkelGuest ? '' : String(g.certOrg || '').trim(),
      certNo: snorkelGuest ? '' : String(g.certNo || '').trim(),
      loggedDives: snorkelGuest || g.loggedDives === '' || g.loggedDives == null ? null : Number(g.loggedDives),
      lastDiveDate: snorkelGuest ? '' : g.lastDiveDate || '',
      gas: snorkelGuest ? '' : ['air', 'nx32', 'nx36'].includes(g.gas) ? g.gas : 'air',
      notes: String(g.notes || '').trim(),
      boardedAt: g.boardedAt || null,
      };
    }),
    // Infants are people on the boat list with their own row and their own data;
    // the count stays on the record because the money and the day sheet read it.
    infantGuests: infantRows.map((g) => ({
      // The row's kind travels with it: the booking screen and the boat list
      // both show what each person is, and an infant was reading as an adult.
      paxType: 'infant',
      firstName: String(g.firstName || '').trim(),
      lastName: String(g.lastName || '').trim(),
      dob: g.dob || '',
      sex: g.sex || '',
      nationality: iso3(g.nationality),
      passportNumber: String(g.passportNumber || '').toUpperCase().trim(),
      noPassport: g.noPassport === true || !String(g.passportNumber || '').trim(),
      notes: String(g.notes || '').trim(),
      infant: true,
      boardedAt: g.boardedAt || null,
    })),
    infants: infantRows.length || Number(v.infants || 0) || 0,
    // The meridiem is part of the time control now, not a second box.
    slot: String(v.tripTime || '').slice(0, 2) >= '12' ? 'PM' : 'AM',
    tripTime: String(v.tripTime || '').trim(),
    guestPhone: String(v.guestPhone || '').trim(),
    guestEmail: String(v.guestEmail || '').trim(),
    sellerId: state.account.id,
    sellerName: state.account.name,
    firstName: String(v.firstName || '').trim(),
    lastName: String(v.lastName || '').trim(),
    dob: v.dob,
    sex: v.sex,
    nationality: iso3(v.nationality),
    issuingCountry: iso3(v.issuingCountry),
    passportExpiry: v.passportExpiry,
    passportNumber: String(v.passportNumber || '').toUpperCase().trim(),
    mrzRaw: (scan && scan.raw) || '',
    mrzDigits: (scan && scan.digits) || null,
    check: (scan && scan.check) || null,
    ppCheckedAt: (scan && scan.ppCheckedAt) || v.ppCheckedAt || null,
    namesVerified: !!v.namesVerified,
    noPassport: !!v.noPassport,
    // A national ID is not a passport: the paper has to say which number it is
    // holding, or a 14-digit NID reads as a broken passport number at the gate.
    idCard: !!v.idCard,
    paxType: v.paxType === 'child' ? 'child' : 'adult',
    isPrivate: !!v.isPrivate,
    snorkelOnly: !!v.snorkelOnly,
    certLevel: v.snorkelOnly ? '' : String(v.certLevel || '').trim(),
    certOrg: v.snorkelOnly ? '' : String(v.certOrg || '').trim(),
    loggedDives: v.snorkelOnly ? null : v.loggedDives === '' || v.loggedDives == null ? null : Number(v.loggedDives),
    lastDiveDate: v.snorkelOnly ? '' : v.lastDiveDate || '',
    // The diving half of the ticket: what he actually dives with and what the
    // desk checked at the counter. Empty on a snorkel booking, because none of
    // it applies to a snorkeller.
    certNo: v.snorkelOnly ? '' : String(v.certNo || '').trim(),
    gas: 'air',
    nitroxCard: false,
    kit: v.snorkelOnly ? [] : String(v.kit || '').split(',').map((x) => x.trim()).filter(Boolean),
    boxNo: v.snorkelOnly ? '' : String(v.boxNo || '').trim(),
    tankNo: v.snorkelOnly ? '' : String(v.tankNo || '').trim(),
    notes: String(v.notes || '').trim(),
    source: (scan && scan.source) || 'typed',
    createdAt: new Date().toISOString(),
  };
  {
    const tripRec = state.lists.find((l) => l.type === 'trip' && l.name === record.tripName);
    // A fixed trip price is the manager's number. The ticket takes it whatever
    // the box said, and a seller who asked for another price has that request
    // written on the ticket for the manager to answer.
    if (tripRec && tripRec.fixed && tripRec.price != null && String(tripRec.price).trim() !== '') {
      // The same arithmetic the ticket screen shows: the trip's adult and child
      // prices for the people actually on this ticket.
      const fixedAuto = priceFromTrip(tripRec, partySplit(record));
      const fixedPrice = fixedAuto ? Number(fixedAuto.total) : Number(tripRec.price);
      if (Number.isFinite(fixedPrice) && fixedPrice > 0) {
        const asked = Number(String(v.priceAskPrice == null ? '' : v.priceAskPrice).trim());
        const reason = String(v.priceAskReason == null ? '' : v.priceAskReason).trim();
        if (Number.isFinite(asked) && asked > 0 && Math.abs(asked - fixedPrice) > 0.004 && reason) {
          record.priceAsk = {
            price: asked,
            reason,
            byId: state.account.id,
            byName: state.account.name,
            at: stampLocal(),
          };
        }
        if (Math.abs(Number(record.price) - fixedPrice) > 0.004) {
          record.price = fixedPrice;
          record.priceAuto = true;
          // Nothing can be taken that is more than the ticket now costs.
          if (Number(record.amountPaid) > fixedPrice) record.amountPaid = fixedPrice;
        }
      }
    }
  }
  {
    const tripRec = state.lists.find((l) => l.type === 'trip' && l.name === record.tripName);
    // The saved party, not the counter: the price is charged for the rows the
    // ticket prints, so the two can never disagree.
    const split = partySplit(record);
    const auto = priceFromTrip(tripRec, split);
    if (auto) {
      record.priceAdult = auto.adult;
      record.priceChild = auto.child;
      record.childFellBack = auto.fellBack;
      record.priceAuto = Math.abs(Number(record.price) - auto.total) < 0.005;
    }
  }
  // A passport that has run out is a stop with a question, not a warning that
  // scrolls past: the ticket is what the guest carries to the gangway, and a
  // guest with a dead passport is turned back there.
  {
    const all = [record, ...(record.guests || []), ...(record.infantGuests || [])];
    const day = record.tripDate || todayISO();
    const dead = all.filter((g) => {
      const e = String(g.passportExpiry || '');
      return /^\d{4}-\d{2}-\d{2}$/.test(e) && e < day;
    });
    if (dead.length) {
      const who = dead.map((g) => `${g.firstName || ''} ${g.lastName || ''}`.trim() || '—').join(' · ');
      const go = await askExpiredPassport(who);
      if (!go) return null;
    }
  }
  if (record.tripDate && record.tripDate < todayISO() && !opts.pastConfirmed) {
    const past = await askPastDate(record.tripDate);
    if (!past) return null;
  }
  const okToSave = await confirmDuplicates({
    date: record.tripDate,
    guests: [record, ...record.guests, ...record.infantGuests],
    ignoreId: id,
  });
  if (!okToSave) return null;
  // The form's paid box shows the ticket's whole paid, collections included.
  // What the record keeps is only what was taken at the desk: the collections
  // are rows of their own, and writing them into the record as well is what
  // made one €10 collection read as €20 the next time the ticket was read.
  const priorCollections = (state.payments || [])
    .filter((x) => x && x.bookingId && x.bookingId === (id || record.id) && !x.desk)
    .reduce((n, x) => n + Number(x.amount || 0), 0);
  const isEdit = !!id;
  if (priorCollections) {
    record.amountPaid = Math.max(0, Math.round((Number(record.amountPaid || 0) - priorCollections) * 100) / 100);
  }
  const savedId = await store.put('booking', record, id);
  // The money taken at the desk enters the ledger at the moment it is taken.
  // A new ticket used to carry its paid amount and nothing else, so the cash box
  // had to read the ticket's own figure back — and a ticket written for another
  // day's trip then read as cash that arrived today with no row behind it, which
  // is money nobody can point at in the ledger. One row, written once, with the
  // day and the method the seller took it: every figure on the close and the
  // drawer is then a row, and a ticket can no longer say it was paid with no
  // money recorded anywhere. An edit is not this path: a collection, a refund and
  // a full payment each write their own row already.
  // saveBooking mints a new id every time: an edit goes through the edit screen,
  // not through here. So this is the one moment the desk's money can enter the
  // ledger, and it does.
  if (savedId && Number(record.amountPaid) > 0) {
    await store.put('payment', {
      id: uid(),
      bookingId: savedId,
      serial: record.serial || '',
      amount: Math.round(Number(record.amountPaid) * 100) / 100,
      currency: record.currency,
      at: new Date().toISOString(),
      byId: (state.account && state.account.id) || '',
      byName: (state.account && state.account.name) || '',
      day: todayISO(),
      method: record.payMethod || 'cash',
      // The desk's money is already inside the ticket's own amountPaid, so the
      // fold that adds collections on top of it must not add this row again.
      desk: true,
    });
  }
  // The guest's own link, once per ticket, when the switch is on. The token is
  // kept on the booking so the same paper keeps working, and the page is
  // published with no money on it.
  if (QR_LINKS) {
    try {
      if (!record.qrToken) {
        record.qrToken = newQrToken();
        await store.put('booking', record, id);
      }
      publishGuestTicket(record.qrToken, {
        centreName: (state.centre && state.centre.name) || '',
        logo: (state.centre && state.centre.logo) || '',
        guest: `${record.firstName || ''} ${record.lastName || ''}`.trim(),
        trip: record.tripName || '',
        boat: record.boatName || '',
        date: fmtDateEn(record.tripDate),
        time: timeText(record.tripTime, record.slot) || '',
        hotel: record.hotel || '',
        room: record.room || '',
        serial: record.serial || '',
        pax: Number(record.pax || 1) || 1,
        snorkel: !!record.snorkelOnly,
      }).catch(() => null);
    } catch (e) {
      /* a ticket is never held up by its link */
    }
  }
  await logEvent(`عمل حجز ${logWho(record)} — ${record.tripName || '—'} · ${record.boatName || '—'} · ${logMoney(record)}`, {
    kind: 'booking',
    targetId: id,
  });
  // The next booking starts in the currency this one was taken in.
  state.lastCurrency = record.currency;
  await meta.set('lastCurrency', record.currency);

  if (scan) {
    const failed = fieldFailures(scan.check);
    const capture = {
      id: uid(),
      at: new Date().toISOString(),
      sellerId: state.account.id,
      sellerName: state.account.name,
      bookingId: id,
      source: scan.source,
      attempts: (scan.attempts || []).length,
      ms: (scan.attempts || []).reduce((a, x) => a + (x.ms || 0), 0),
      allDigitsPassed: failed.length === 0,
      failedFields: failed,
      namesMissing: !!scan.namesMissing,
      firstTry: failed.length === 0 && !scan.namesMissing,
    };
    await store.put('capture', capture);
  }
  await reload();
  syncNow();
  // A provisional number is not silent: he is told the ticket carries one and
  // that it sets itself right when the phone reaches the server.
  if (record.serialProvisional) {
    toast(`التكت اتحفظ برقم مؤقت ${record.serial} — هيتظبط لوحده أول ما النت يرجع`, 'warn');
  }
  return record;
}

// --- the booking: ticket, and the three paper documents ----------------

function sameTrip(bk) {
  return visibleBookings().filter(
    (x) => !x.cancelled && x.tripDate === bk.tripDate && x.tripName === bk.tripName && x.boatName === bk.boatName,
  );
}

// --- one ticket, several guests ----------------------------------------
// A family buys one ticket: one price, one paid, one rest. The party rides in
// `guests`, and guest 1 stays the booking's own name fields, so every screen
// and every record written before this still reads correctly.
function guestName(g) {
  return [g && g.firstName, g && g.lastName]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');
}

function guestOfBooking(b) {
  const x = b || {};
  return {
    firstName: x.firstName || '',
    lastName: x.lastName || '',
    dob: x.dob || '',
    sex: x.sex || '',
    nationality: x.nationality || '',
    passportNumber: x.passportNumber || '',
    issuingCountry: x.issuingCountry || '',
    passportExpiry: x.passportExpiry || '',
    noPassport: !!x.noPassport,
    namesVerified: !!x.namesVerified,
    mrzRaw: x.mrzRaw || '',
    mrzDigits: x.mrzDigits == null ? null : x.mrzDigits,
    check: x.check || null,
    certLevel: x.certLevel || '',
    certOrg: x.certOrg || '',
    certNo: x.certNo || '',
    loggedDives: x.loggedDives == null ? null : x.loggedDives,
    lastDiveDate: x.lastDiveDate || '',
    gas: x.gas || '',
    diver: !!x.diver,
    activity: x.activity === 'snorkel' ? 'snorkel' : x.activity === 'dive' ? 'dive' : '',
    notes: x.notes || '',
    boardedAt: x.boardedAt || null,
    paxType: x.paxType === 'child' ? 'child' : x.paxType === 'infant' ? 'infant' : x.paxType === 'adult' ? 'adult' : '',
  };
}

// The party on a ticket, guest 1 first. A booking with no guests array is a
// party of one, which is every ticket written before this existed.
function guestList(b) {
  const own = guestOfBooking(b || {});
  const extra = (Array.isArray(b && b.guests) ? b.guests : [])
    .filter((g) => g && (g.firstName || g.lastName || g.passportNumber))
    .map((g) => ({ ...guestOfBooking({}), ...g }));
  const infants = (Array.isArray(b && b.infantGuests) ? b.infantGuests : [])
    .filter((g) => g && (g.firstName || g.lastName || g.passportNumber))
    .map((g) => ({ ...guestOfBooking({}), ...g, infant: true }));
  return [own, ...extra, ...infants];
}

function partySize(b) {
  return Math.max(guestList(b).length, Number((b && b.pax) || 1) || 1);
}

// Who is on the boat for one booking, counted the one way every paper counts
// it: the people written on the booking, and never fewer than the number the
// seller sold. A booking sold as three with one name written is three; a
// booking sold as one with a second name added is two.
function headsOf(b) {
  const named = (g) => !!(g && (g.firstName || g.lastName || g.passportNumber));
  const written =
    1 +
    (Array.isArray(b && b.guests) ? b.guests.filter(named).length : 0) +
    (Array.isArray(b && b.infantGuests) ? b.infantGuests.filter(named).length : 0);
  const declared = (Number((b && b.pax) || 1) || 1) + (Number((b && b.infants) || 0) || 0);
  return Math.max(written, declared);
}

function partyLabel(b) {
  const gs = guestList(b);
  const first = guestName(gs[0]) || '—';
  return gs.length > 1 ? `${first} +${gs.length - 1}` : first;
}

// A message about a field goes under that field, in the flow, so the layout
// moves and the control the person has to use next is never covered. The
// floating chip stays for things that are not about a field — saved, printed,
// the server is down. It clears itself the moment the field is edited.
function fieldError(input, msg) {
  if (!input) return toast(msg, 'err');
  const label = input.closest('label') || input.closest('.field') || input.parentElement;
  if (!label) return toast(msg, 'err');
  let err = label.nextElementSibling;
  if (!err || !err.classList || !err.classList.contains('field-err')) {
    err = document.createElement('div');
    err.className = 'field-err';
    label.after(err);
  }
  err.textContent = msg;
  label.classList.add('has-err');
  input.setAttribute('aria-invalid', 'true');
  const clear = () => {
    err.remove();
    label.classList.remove('has-err');
    input.removeAttribute('aria-invalid');
    input.removeEventListener('input', clear);
  };
  input.addEventListener('input', clear);
  try { input.focus({ preventScroll: false }); } catch (e) {}
  try { err.scrollIntoView({ block: 'nearest' }); } catch (e) {}
}

function parseParty(json) {
  try {
    const rows = JSON.parse(json || '[]');
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((g) => g && (String(g.firstName || '').trim() || String(g.lastName || '').trim() || String(g.passportNumber || '').trim()))
      .map((g) => ({ ...guestOfBooking({}), ...g }));
  } catch (e) {
    return [];
  }
}

// The boat list and the medical form are per person, not per ticket: one row
// for every guest, each row carrying the room, the hotel and the serial of the
// ticket it belongs to. The money stays on the ticket.
function boatRows(bookings) {
  const out = [];
  for (const b of bookings || []) {
    for (const g of guestList(b)) out.push({ ...b, ...g });
  }
  return out;
}

// Every booking on one date, grouped into the boats the day sheet shows.
function dayGroups(date) {
  // A cancelled guest is not on the boat, so he is not on the sheet that goes to
  // the boat master.
  const rows = visibleBookings().filter((b) => !b.cancelled && b.tripDate === date);
  const map = new Map();
  for (const b of rows) {
    const key = `${b.boatName} || ${b.tripName}`;
    const g = map.get(key) || { boatName: b.boatName, tripName: b.tripName, slot: b.slot || 'AM', rows: [] };
    g.rows.push(b);
    map.set(key, g);
  }
  return [...map.values()];
}

function tcell(label, value) {
  // dir="auto" + unicode-bidi: isolate (app.css) so a value keeps its own
  // direction: "08:30 AM" cannot be reordered into "AM 08:30" by the Arabic
  // line around it, while an Arabic name stays Arabic.
  return `<div class="tcell"><span class="tlabel">${esc(label)}</span><span class="tvalue" dir="auto">${esc(value || '—')}</span></div>`;
}

// --- has this guest been with us before? --------------------------------
//
// The archive already knows him; the desk just never said so. A passport number
// is the strong key and the only one that is ever used when both sides have one.
// A name alone is weak — two Ahmed Hassans are two people — so a name-only match
// is shown only when it cannot be somebody else: both sides written in without a
// number, the same full name, and exactly one person behind it in the archive. A
// common name is not guessed at; it shows nothing rather than the wrong history.
function pastVisitsFor(bk) {
  const none = { how: '', visits: [] };
  if (!bk || bk.cancelled) return none;
  const key = passportKey(bk.passportNumber || '');
  const mineName = nameKeyOf(bk);
  const out = [];
  let nameUsers = 0;
  const nameNumbers = new Set();
  for (const b of state.bookings) {
    if (!b || b.id === bk.id || b.cancelled) continue;
    const guests = guestList(b);
    if (key) {
      if (!guests.some((g) => passportKey(g.passportNumber) === key)) continue;
      out.push(b);
      continue;
    }
    if (mineName.length < 6) continue;
    for (const g of guests) {
      if (nameKeyOf(g) !== mineName) continue;
      nameUsers += 1;
      const num = passportKey(g.passportNumber || '');
      if (num) nameNumbers.add(num);
      else out.push(b);
      break;
    }
  }
  if (key) {
    return { how: 'passport', visits: out.sort((a, b) => String(b.tripDate || '').localeCompare(String(a.tripDate || ''))).slice(0, 3) };
  }
  // name only: one person behind the name, no other number against it, and not a
  // name that turns up on half the archive
  if (nameUsers > 6 || nameNumbers.size > 0) return none;
  const unique = [...new Set(out.map((b) => b.id))];
  if (!unique.length) return none;
  return { how: 'name', visits: out.sort((a, b) => String(b.tripDate || '').localeCompare(String(a.tripDate || ''))).slice(0, 3) };
}

function pastVisitsCard(bk) {
  const p = pastVisitsFor(bk);
  if (!p.visits.length) return '';
  const how = p.how === 'passport' ? t('بنفس رقم جواز السفر') : t('بنفس الاسم — مفيش رقم جواز سفر في التكتين');
  return `<div class="card past-visits">
    <div class="list-total">${esc(t('الضيف ده جه معانا قبل كده'))}</div>
    <p class="hint">${esc(t('المطابقة'))}: ${esc(how)}</p>
    ${p.visits
      .map((b) => {
        const bits = [fmtDate(b.tripDate), b.tripName || '', hotelPair(b.hotel) || ''].filter(Boolean).map((x) => `<span class="nw">${esc(x)}</span>`);
        return `<div class="row"><span class="row-main"><span class="row-sub">${bits.join(' · ')}</span></span></div>`;
      })
      .join('')}
  </div>`;
}

// A ticket that is already on its way is not sent a second time. The mark is
// held here, on the module, and not on the saved state: it belongs to the taps
// in front of it, and a reload must never find it still set. The minute is its
// own ceiling, so a request that never answers cannot leave the button dead.
const sendingNow = new Set();
const SENDING_MAX_MS = 60000;

// The letter leaves as Octode and the guest answers the centre, so the mail
// service is the app's side and not the centre's. When the provider refuses the
// sending address every centre is stuck at once, and a seller should learn that
// before he taps, not from a line under the button afterwards. The first letter
// that does go clears it.
function mailBroken() {
  return !!(state.mailBroken && state.mailBroken.at);
}
function setMailBroken(why) {
  state.mailBroken = { at: new Date().toISOString(), why: why || 'unknown' };
  meta.set('mailBroken', state.mailBroken).catch(() => null);
}
function clearMailBroken() {
  if (!state.mailBroken) return;
  state.mailBroken = null;
  meta.set('mailBroken', null).catch(() => null);
}

// Put the guest's ticket picture where the ticket card was. The picture is
// drawn by print.js, the same one the guest receives, so the phone and the
// message cannot drift apart.
async function shotTicketCard(bk) {
  const host = document.querySelector('#doc-panel .ticket-card');
  if (!host) return;
  try {
    const canvas = await ticketCanvas(bk, state.centre || {});
    const img = document.createElement('img');
    img.className = 'ticket-shot';
    img.alt = 'Ticket';
    img.src = canvas.toDataURL('image/png');
    host.replaceWith(img);
  } catch (e) {
    /* the card stays on the screen */
  }
}

function ticketPanel(bk) {
  const partyNames = guestList(bk).map(guestName).filter(Boolean);
  // The ticket is the guest's paper, and the guest reads English: the card on
  // the seller's screen carries the same words as the printed sheet, whatever
  // language the app is being read in.
  const nameLabel = partyNames.length > 1 ? `Guests (${partyNames.length})` : 'Guest';
  const nameValue = partyNames.join(' · ') || `${bk.firstName} ${bk.lastName}`;
  // An unfinished booking has no price yet: a dash, not a zero, so nothing on
  // the paper can read as a free trip.
  // The ticket card is on the reception screen, and reception is the assistant's
  // desk: the same rule that hides the money on the booking rows and on
  // «التحصيل» hides it here. The guest's own copy is printed by print.js and is
  // unchanged.
  const hasMoney = showMoney() && bk.price != null && bk.price !== '';
  // The balance is what is still owed, and it can never print as a negative
  // number: money taken above the price is an overpayment, and it is said in
  // words on its own line instead of reading as «€-150» in a column that
  // means «still to pay».
  const overpaid = hasMoney ? Math.max(0, Math.round((Number(bk.amountPaid || 0) - Number(bk.price || 0)) * 100) / 100) : 0;
  const due = hasMoney ? Math.max(0, Math.round((Number(bk.price || 0) - Number(bk.amountPaid || 0)) * 100) / 100) : null;
  const cash = (v) => (v == null || v === '' ? '—' : money(v, bk.currency));
  // Anyone on the team may print or resend a ticket: a lost ticket at reception
  // is the assistant's problem to fix, not the seller's to be found for.
  const sendable = !bk.cancelled && (isManager() || isAssistant() || canEdit(bk));
  if (bk.cancelled) {
    // Nothing to collect and nothing to hand out: the guest is not going.
    return `<div class="ticket-card cancelled" dir="ltr">
      <div class="ticket-head">
        <div class="ticket-centre">${state.centre.name ? esc(state.centre.name) : `<span class="centre-empty">${esc(t('اسم السنتر'))}</span>`}</div>
        <span class="pill">CANCELLED</span>
      </div>
      <hr class="ticket-dash">
      <div class="ticket-grid">
        ${tcell(nameLabel, nameValue)}
        ${tcell('Boat', boatPair(bk.boatName))}
        ${tcell('Date', fmtDateEn(bk.tripDate))}
        ${tcell('Room', bk.room)}
        ${tcell('Hotel', hotelPair(bk.hotel))}
      </div>
      <div class="ticket-serial" dir="ltr">${esc(padSerial(bk.serial))}${
        bk.sellerName ? ' · ' + esc(bk.sellerName) : ''
      }</div>
      <p class="hint center" dir="ltr">Cancelled${bk.cancelled.byName ? ' by ' + esc(bk.cancelled.byName) : ''} on ${esc(fmtDateEn(dayOf(bk.cancelled.at)))}.${
        // «No money» was printed on tickets whose money had just gone back to the
        // guest: it says what actually happened to it.
        (() => {
          const c = bk.cancelled || {};
          const amt = Number(c.moneyAmount || 0);
          if (c.money === 'refunded' && amt) return ` ${esc(money(amt, c.moneyCurrency || bk.currency))} refunded.`;
          if (c.money === 'kept' && amt) return ` ${esc(money(amt, c.moneyCurrency || bk.currency))} kept by the centre.`;
          return ' No money was taken.';
        })()
      }</p>
    </div>`;
  }
  return `<div class="ticket-card" dir="ltr">
      <div class="ticket-head">
        <div class="ticket-centre">${state.centre.name ? esc(state.centre.name) : `<span class="centre-empty">${esc(t('اسم السنتر'))}</span>`}</div>
        <span class="pill ${bk.snorkelOnly ? 'snorkel' : 'dive'}">${bk.snorkelOnly ? 'SNORKEL' : 'DIVING'}</span>
      </div>
      <hr class="ticket-dash">
      <div class="ticket-grid">
        ${tcell(nameLabel, nameValue)}
        ${tcell('Boat', boatPair(bk.boatName))}
        ${tcell('Date', fmtDateEn(bk.tripDate))}
        ${tcell('Time', bk.tripTime ? timeText(bk.tripTime, bk.slot) : '—')}
        ${tcell('Room', bk.room)}
        ${tcell('Hotel', hotelPair(bk.hotel))}
      </div>
      <div class="ticket-foot">
        <div class="ticket-bar" dir="ltr">${bk.serial ? barcodeSvg(padSerial(bk.serial)) : ''}</div>
        <div class="ticket-price">
          <div class="tp-row"><span class="tlabel">Price</span><b>${esc(cash(hasMoney ? bk.price : null))}</b></div>
          <div class="tp-row"><span class="tlabel">Paid</span><b>${esc(cash(hasMoney ? bk.amountPaid : null))}</b></div>
          ${
            // A written-off balance is not the guest's business: the ticket he
            // carries shows the price and what he paid, and nothing else.
            // Amber is the mark of money still owed. At zero the balance is a
            // fact, not a warning, so it reads in the ticket's own ink.
            bk.writtenOff ? '' : `<div class="tp-row due${Number(due) > 0 ? ' owed' : ''}"><span class="tlabel">Balance</span><b>${esc(cash(due))}</b></div>`
          }
          ${overpaid > 0 ? `<div class="tp-row"><span class="tlabel">${esc(t('دفع زيادة'))}${qmark('overpaid')}</span><b>${esc(cash(overpaid))}</b></div>` : ''}
          <div class="ticket-serial"><span dir="ltr">${esc(padSerial(bk.serial))}</span>${
            bk.sellerName ? ' · ' + esc(bk.sellerName) : ''
          }</div>
        </div>
      </div>
    </div>
    ${(() => {
      // One action, not two: the guest gets the ticket as a picture. The file
      // goes through the phone's own share sheet, so WhatsApp receives a photo
      // with these words under it. A booking with no number on it still works:
      // the seller picks the chat in WhatsApp himself, as he would from the
      // gallery.
      if (!sendable) return '';
      // One button, two roads: the letter leaves as the app's own address and the
      // guest answers the centre, so the centre's email is the reply-to,
      // and WhatsApp opens with the same words already in it. The letter is the
      // part that can be finished here; WhatsApp is only opened, never sent, so
      // nothing on this screen claims the guest has the ticket until the man
      // presses send in WhatsApp himself.
      // The line comes before the button, not after it: the send button is the
      // last control on the ticket, and the fixed bottom bar covered the line
      // underneath it, so a refusal drew itself where nobody could see it.
      // No centre address, no letter: the button is off and says why. A guest
      // must never get a ticket that appears to come from another company, so
      // there is no address to fall back to — not another centre's, not a
      // personal one.
      const centreMail = String((state.centre && state.centre.email) || '').trim();
      const busy = sendingNow.has(bk.id);
      // Two different reasons the letter cannot go, and the line says which:
      // the centre never wrote its address, or the app's own sending address is
      // not cleared with the mail service. The second is not the centre's to
      // fix, and telling a seller to edit his own email would send him nowhere.
      // A missing centre address is not a reason to stop the guest's ticket: the
      // press always does the WhatsApp half, and the line says what the email
      // half will do. He pressed a dead button at the counter and had no way to
      // send the guest anything at all.
      const whyOff = !centreMail
        ? t('مفيش إيميل للسنتر — التكت هيروح واتساب بس. ضيف الإيميل في «بيانات السنتر» لو عايزه يتبعت كمان.')
        : mailBroken()
          ? t('آخر إرسال إيميل فشل — جرّب تاني، الإيميل لسه شغال. التكت بيروح واتساب في نفس الوقت.')
          : '';
      // The line and the button travel together, and the block carries the bar's
      // own height as a floor: the last control on the ticket must be reachable
      // without a scroll, and the line must be readable when it speaks.
      // The ticket's own actions travel together in one block that rides above
      // the tab bar: collect, the line that says whether the letter can go, and
      // the press that sends it. Pinned one by one, the block floated over the
      // collect button; in one block, nothing on this screen is ever cut.
      return `<div class="send-block">${
        canCollect(bk) ? `<button class="primary" id="collect"> ${esc(t('تحصيل'))}</button>` : ''
      }<div class="hint center" id="send-note" role="status" aria-live="polite">${esc(busy ? t('التكت بيتبعت دلوقتي — استنى ثانية') : whyOff)}</div>
        <button class="cyan" id="send-ticket"${busy ? ' disabled' : ''}>${icon('send')} ${esc(t('ابعت التكت'))}</button></div>`;
    })()}
    ${
      bk.writtenOff
        ? `<p class="hint center">${esc(t('الباقي اتشطب'))}${
            isManager() && bk.writtenOff.reason ? ' — ' + esc(bk.writtenOff.reason) : ''
          }${bk.writtenOff.byName ? ' — ' + esc(bk.writtenOff.byName) : ''}</p>
    ${isManager() ? `<div class="btn-row"><button class="ghost" id="wo-undo">${esc(t('إلغاء الشطب'))}</button></div>` : ''}`
        : ''
    }
    ${(() => {
      // A number the check digit disagrees with is not a number until somebody
      // has held the passport next to it. The ticket says so, and it will not
      // print until he says he looked.
      const c = bk.check || null;
      const doubtful = c && (c.docNumber === false || c.composite === false);
      if (!doubtful || bk.ppCheckedAt) return '';
      return `<div class="warn">${esc(t('رقم جواز السفر مش متأكد منه — راجعه من جواز السفر قبل الطباعة.'))}</div>
        <button class="cyan" id="pp-ok">${esc(t('راجعت الرقم من جواز السفر'))}</button>`;
    })()}
    ${sendable ? `<div class="btn-row"><button class="ghost" id="print-ticket"> طباعة التكت (A4)</button></div>` : ''}`;
}

function dailyPanel(bk) {
  const groups = dayGroups(bk.tripDate);
  const rows = visibleBookings().filter((b) => b.tripDate === bk.tripDate);
  const canPrint = !isSeller();
  return `<div class="card">
      <div class="list-total">${countPhrase(rows.length, 'booking')} ${countWord('inDate')} ${esc(fmtDate(bk.tripDate))} · ${countPhrase(groups.length, 'boat')}</div>
      <table class="mini">
        <thead><tr><th>المركب</th><th>الرحلة</th><th>حجوزات</th><th>الباقي</th></tr></thead>
        <tbody>
          ${groups
            .map(
              (g) => `<tr><td dir="auto">${esc(boatPair(g.boatName) || '—')}</td><td dir="auto">${esc(g.tripName || '—')}</td><td dir="auto">${g.rows.length}</td>
                <td dir="auto">${esc(moneyTotals(g.rows.map((r) => ({ ...r, amountPaid: Number(r.price || 0) - Number(r.amountPaid || 0) })), 'amountPaid'))}</td></tr>`,
            )
            .join('') || '<tr><td dir="auto" colspan="4">مفيش حجوزات</td></tr>'}
        </tbody>
      </table>
    </div>
    ${(() => {
      const owed = rows.filter((b) => !b.cancelled && Number(b.price || 0) - Number(b.amountPaid || 0) > 0);
      return owed.length
        ? `<div class="card"><div class="list-total">${countPhrase(owed.length, 'guest')} ${esc(t('عليه باقي'))} ${esc(
            moneyTotals(owed.map((r) => ({ ...r, due: Number(r.price || 0) - Number(r.amountPaid || 0) })), 'due'),
          )}</div></div>`
        : '';
    })()}
    ${canPrint ? '<button class="primary" id="print-ds"> ورقة اليوم — A4 (DS-01)</button>' : '<p class="hint">ورقة اليوم بتتطبع من حساب المساعد أو المدير.</p>'}`;
}

// The stored value is M / F / X and never changes; the word on screen comes
// from here, so the ticket, the guest line and every paper say the same thing
// in the language the app is in.
function sexWord(v) {
  return v === 'F' ? t('أنثى') : v === 'M' ? t('ذكر') : v === 'X' ? t('غير محدد') : '—';
}

// One guest, one block: the name on its own line and the fields as labelled
// chips that wrap between values, never inside one. Six columns in a 390px
// table broke "Anna Mueller" into "Ann a Mue ller" and the date into "02/0
// 4/19 90", and this is the copy he reads on the boat.
function guestBlock(g, i, extra = '') {
  const sex = sexWord(g.sex);
  return `<div class="bg-row">
    <div class="bg-name">
      <span class="bg-n">${i + 1}</span>
      <span class="bg-who" dir="auto">${esc(guestName(g) || '—')}</span>
      ${isMinor(g) ? '<span class="bg-tag">تحت 18</span>' : ''}
      ${g.paxType ? `<span class="bg-tag pax-${esc(g.paxType)}">${esc(g.paxType === 'child' ? t('طفل') : g.paxType === 'infant' ? t('رضيع') : t('كبير'))}</span>` : ''}
      ${g.noPassport ? '<span class="bg-tag">بدون جواز سفر</span>' : ''}
      ${extra}
    </div>
    <div class="bg-meta">
      <span class="bg-i"><i>الميلاد</i><b dir="ltr">${esc(fmtDate(g.dob) || '—')}</b></span>
      <span class="bg-i"><i>البلد</i><b dir="auto">${esc(g.nationality || '—')}</b></span>
      <span class="bg-i"><i>نوع</i><b>${sex}</b></span>
      <span class="bg-i"><i>جواز السفر</i><b dir="ltr"${g.noPassport ? ' class="np"' : ''}>${esc(g.noPassport ? 'مفيش جواز سفر' : g.passportNumber || '—')}</b></span>
      <span class="bg-i"><i>الغرفة</i><b dir="auto">${esc(g.room || '—')}</b></span>
      <span class="bg-i"><i>الفندق</i><b dir="auto">${esc(g.hotel || '—')}</b></span>
    </div>
    ${g.notes ? `<div class="bg-note" dir="auto">${esc(g.notes)}</div>` : ''}
  </div>`;
}

// WhatsApp, the way he actually works: the app prepares the message and opens
// the compose screen, and he reads it and taps send himself. Nothing is sent
// from here, and the number is only ever the one already on the record.
function waDigits(raw) {
  const d = String(raw == null ? '' : raw).replace(/[^\d]/g, '');
  return d.length >= 8 ? d : '';
}

function bookingGuests(b) {
  const list = guestList(b);
  return list.map((g) => `${g.firstName || ''} ${g.lastName || ''}`.trim()).filter(Boolean);
}

// Customer message: English, because his guests are German and other European.
// Only what the record holds: no times, no meeting points, nothing invented.

// The line that goes under the ticket picture. The picture already carries the
// guest, the trip and every amount, so this is only what a chat needs to be
// found again: the centre, the trip, the date and the balance.
// The words that go to the guest with the picture. They follow the guest, not
// the app: the language comes from the nationality on the booking, which came
// off his passport. A German guest reads German, a Russian reads Russian, and
// everybody else reads English. The ticket image itself stays English — it is
// the guest's copy of a form, not a letter.

// The letter as the guest receives it: the ticket sits above the line that
// points at it, every paragraph has its own gap, and the footer is the centre's
// name and the address he can answer, nothing else.
function mailLetter(b, centre, from) {
  const p = welcomeParts(b, centre);
  const esc2 = (x) =>
    String(x == null ? '' : x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const para = (t) => (t ? `<p style="margin:0 0 14px">${esc2(t)}</p>` : '');
  const name = String((centre && centre.name) || '').trim();
  const html = `<div dir="${p.lang === 'ar' ? 'rtl' : 'ltr'}" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#1a1a1a;text-align:${p.lang === 'ar' ? 'right' : 'left'}">
${para(p.greet)}${para(p.thanks)}${para(p.trip)}<p style="margin:0 0 14px"><img src="cid:ticket.png" alt="ticket" style="width:100%;max-width:430px;border-radius:10px;display:block;${p.lang === 'ar' ? 'margin-right:0;margin-left:auto;' : ''}"></p>${para(p.ticket)}${para(p.phone)}${para(p.closing)}<p style="margin:22px 0 0;color:#5b6b78;font-size:13px;line-height:1.5">${esc2(name)}<br>${esc2(from)}</p>
</div>`;
  const text = `${welcomeMessage(b, centre)}\n\n${name}\n${from}`;
  return { html, text };
}

// A picture the mail server can carry: base64 without the data: prefix.
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const out = String(reader.result || '');
      const comma = out.indexOf(',');
      resolve(comma >= 0 ? out.slice(comma + 1) : out);
    };
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

// The guest's page, published if this is the first time it is asked for. The
// message carries the link, so the page has to exist before the link is sent:
// a link to nothing is worse than no link.
async function guestPageUrl(b) {
  try {
    let rec = b;
    if (!rec.qrToken) {
      rec = { ...b, qrToken: newQrToken() };
      await store.put('booking', rec, rec.id);
      const i = state.bookings.findIndex((x) => x.id === rec.id);
      if (i >= 0) state.bookings[i] = rec;
    }
    const out = await publishGuestTicket(rec.qrToken, guestSnapshotOf(rec));
    if (out && !out.error) {
      const done = { ...rec, qrPublished: true, qrSnapV: GUEST_SNAP_V };
      await store.put('booking', done, done.id);
      const i = state.bookings.findIndex((x) => x.id === done.id);
      if (i >= 0) state.bookings[i] = done;
    }
    return ticketLink(rec.qrToken);
  } catch (e) {
    return ticketLink(b.qrToken || '');
  }
}

function ticketCaption(b) {
  return whatsappMessage(b, state.centre || {});
}

// The link WhatsApp takes: the guest's number in international form, no plus,
// and the message already written out.
function waComposeLink(digits, text) {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function boatPanel(bk) {
  const rows = sameTrip(bk);
  // The boat list is the assistant's and the manager's paper: it carries every
  // guest on the boat, whichever seller sold the ticket. A seller has no
  // business reading the whole boat's names off his own phone, so the panel is
  // his own guests and nothing to print.
  const canPrint = !isSeller();
  const guests = boatRows(rows);
  return `<div class="card">
      <div class="list-total">${countPhrase(guests.length, 'guest')} ${countWord('onBoat')} ${esc(boatPair(bk.boatName) || '—')} — ${esc(bk.tripName || '')}</div>
      <div class="boat-guests">${guests.map((g, i) => guestBlock(g, i)).join('') || '<p class="hint">مفيش ضيوف</p>'}</div>
    </div>
    ${canPrint ? '<button class="primary" id="print-bl"> قائمة المركب (A4)</button>' : '<p class="hint">قائمة المركب بتتطبع من حساب المساعد أو المدير.</p>'}
    <p class="hint center">20 سطر في الصفحة، ولو الضيوف أكتر بتكمّل في صفحة تانية.<br>
      الأعمدة S1 / S2 / S3 والتوقيع بيتعلموا بالقلم.</p>`;
}


// Why a booking was cancelled. A short list he can tap, plus a line for
// anything the list does not cover. The label is stored with the code so a
// record written today still reads correctly if the list changes later.
// The papers are English, so a reason is printed in English while the screen
// keeps the Arabic he tapped. A free-text note is printed as he typed it.
const CANCEL_REASON_EN = {
  sick: 'Illness',
  weather: 'Weather',
  changed: 'Changed mind',
  money: 'Payment problem',
  passport: 'Passport problem',
  other: 'Other reason',
};
function reasonEnglish(code, label) {
  const c = String(code || '');
  if (CANCEL_REASON_EN[c]) return CANCEL_REASON_EN[c];
  const hit = CANCEL_REASONS.find(([, ar]) => ar === String(label || '').trim());
  if (hit && CANCEL_REASON_EN[hit[0]]) return CANCEL_REASON_EN[hit[0]];
  return '';
}
const CANCEL_REASONS = [
  ['sick', 'مرض'],
  ['weather', 'الطقس'],
  ['changed', 'غيّر رأيه'],
  ['money', 'مشكلة فلوس'],
  ['passport', 'مشكلة في جواز السفر'],
  ['other', 'سبب تاني'],
];

// A trip that already sailed is a record of what happened and of what the
// centre took that day. Once its date has passed nobody cancels it, the manager
// included: the ticket stays as it was written.
// A ticket this phone has open can be deleted on another phone, and this one
// finds out only when it writes. store.patch refuses to touch a record that is
// gone and returns null; every screen used to say «اتحفظ» anyway, so the edit
// vanished without a word. One wrapper, so no screen can forget to look.
async function patchBk(id, changes, opts) {
  const r = await store.patch('booking', id, changes, opts);
  if (!r) toast(t('التكت ده اتشال أو مش موجود على الجهاز ده — اعمل تحديث'), 'err');
  return r;
}

// The boat list's own fields, asked for once per boat right before it prints.
// Every field belongs to the sheet it sits in: a boat left blank prints blank.
async function boatListSetupSheet(pairs, onSave) {
  const blocks = [];
  for (const q of pairs) {
    const st = await tripSetupFor(q.date, q.boatName, q.tripName);
    const ds = defaultSitesOf(q.tripName);
    const f = (name, label, value) => `<label><span class="lbl-row">${esc(label)}</span>
      <span class="input-wrap"><input name="${name}" value="${esc(value || '')}"></span></label>`;
    blocks.push(`<div class="card" data-bl="${esc(q.date)}|${esc(q.boatName)}|${esc(q.tripName)}">
      <h3 class="section">${esc(q.boatName)} — ${esc(q.tripName)} <span class="muted">${esc(fmtDate(q.date))}</span></h3>
      <div class="field-grid">
        ${f('guide1', 'جايد ١', st.guide1)}${f('guide2', 'جايد ٢', st.guide2)}${f('guide3', 'جايد ٣', st.guide3)}${f('cameraMan', 'الكاميرا مان', st.cameraMan)}
        ${f('cameraMan', 'Camera man', st.cameraMan)}
        ${f('site1', 'الموقع ١', siteOr(st.site1, ds[0]))}${f('site2', 'الموقع ٢', siteOr(st.site2, ds[1]))}${f('site3', 'الموقع ٣', siteOr(st.site3, ds[2]))}
      </div>
    </div>`);
  }
  const sh = sheet(`<div class="sheet-head"><b>${esc(t('بيانات قائمة المركب'))}</b>
      <button class="round-btn" data-close aria-label="قفل">✕</button></div>
    <p class="hint">اللي تكتبه هنا بيطبع على قائمة المركب بس. اللي تسيبه فاضي يطبع فاضي.</p>
    ${blocks.join('')}
    <button class="primary" id="bl-go">اطبع قائمة المركب</button>`, { full: true });
  sh.el.querySelector('#bl-go').onclick = async () => {
    for (const card of sh.el.querySelectorAll('[data-bl]')) {
      const [date, boatName, tripName] = card.dataset.bl.split('|');
      const val = (n) => String((card.querySelector(`[name="${n}"]`) || {}).value || '').trim();
      await saveTripSetup(date, boatName, tripName, {
        guide1: val('guide1'), guide2: val('guide2'), guide3: val('guide3'),
        cameraMan: val('cameraMan'), site1: val('site1'), site2: val('site2'), site3: val('site3'),
      });
    }
    sh.close();
    await onSave();
  };
}

// The one word the app uses for a stop, chosen by why it stopped: a centre the
// owner deleted is closed, not suspended, and telling a seller «موقوف» invites
// him to wait for a switch-on that is not coming.
function licenceStopWord() {
  return t(state.licence && state.licence.reason === 'deleted' ? 'السنتر ده مقفول' : 'الاشتراك موقوف');
}

function licenceStops(go) {
  const stop = state.licence && state.licence.mode === 'readonly';
  // Reading what is still owed is not a write, and it was the one control the
  // accountant presses all day: a suspended centre kept the button disabled, so
  // «الفلوس اللي لسه متحصّلتش» did nothing at all on his screen. Only the door
  // to a new ticket closes.
  return stop && go === '#/new' ? ' disabled title="الاشتراك موقوف"' : '';
}

// What a suspended centre may still do, and what it may not.
//
// It opens, it reads and it prints everything it already has: the tickets, the
// papers, the day's records are the centre's own, and taking them away mid-day
// would leave a boat with no list. What it may not do is write — no new ticket,
// no edit, no cancel, no collection and no refund. The gate sits on the write
// itself, not on the button, so a screen added later cannot miss it.
// The licence gate sits on the write, not on the button.
//
// A suspended centre may read and print everything it already has, and may not
// write. That rule used to live at each button, and a screen that forgot it — a
// trip added on #/schedule — wrote to the phone, showed the trip, and kept it
// through a reload, while every other phone of the centre stayed empty: work
// that only exists on one device is worse than work that was refused. The store
// is the one door every record goes through, so the refusal is here.
//
// What is never blocked: the licence record itself, the log that records what
// happened, and anything written before the app knows which centre it is on.
let writeRefusedAt = 0;
setWriteGuard((kind) => {
  const lic = state.licence;
  if (!lic || lic.mode !== 'readonly') return true;
  if (kind === 'licence' || kind === 'log') return true;
  const now = Date.now();
  if (now - writeRefusedAt > 4000) {
    writeRefusedAt = now;
    toast(`${licenceStopWord()} — ${t('الحفظ مقفول')}`, 'err');
  }
  return false;
});

async function licenceLock(what) {
  // A build that knows a newer one exists is not trusted with a write: the
  // newest app is one tap away, and every rule the owner changed since this
  // phone was updated lives in it.
  if (state.behind) {
    toast(`${t('فيه نسخة جديدة من التطبيق')} — ${t('اضغط على الشريط فوق وحدّث الأول')}`, 'err');
    return true;
  }
  // Asked fresh, not from the answer the app woke up with: a centre suspended
  // this morning was still taking tickets in the afternoon on a phone that had
  // been open since the morning. A failed question keeps the last answer.
  if (!(await licenceReadonly({ fresh: true }))) return false;
  try {
    state.licence = await licenceState();
  } catch (e) {}
  // The refusal is one sentence in the language the app is being read in: the
  // caller names what was refused, and the name goes through the dictionary
  // with everything else. English mode used to read «Subscription suspended —
  // التحصيل مقفول» on the same line.
  toast(`${licenceStopWord()} — ${t(what || 'الحفظ مقفول')}`, 'err');
  return true;
}

const isPastBooking = (b) => !!b && String(b.tripDate || '') < todayISO();
const mayCancelBooking = (b) => !!b && !b.cancelled && !isPastBooking(b);

// The app's own yes/no. An installed app has no browser dialog: confirm()
// returns at once, so a button that asked it did nothing at all — no sheet, no
// error, no navigation. Everything that needs a yes asks here instead.
// A confirm that ends in nothing is the one answer a screen must never give.
// This watches the tap on the sheet itself, not the button's own handler: if the
// sheet is still open a moment later, no press has been taken, and nothing has
// happened, the sheet says so in place, under the button, and stays usable. It
// is the only way to catch the case where the handler never ran at all, which is
// the case nobody on the desk can see.
function watchConfirm(s, sel, done, text) {
  let last = 0;
  s.el.addEventListener(
    'click',
    (e) => {
      if (!e.target.closest(sel)) return;
      // A new press wipes the line from the last one: it described a press that
      // produced nothing, and this is a different press.
      const before = s.el.querySelector('.confirm-stuck');
      if (before) before.remove();
      last = Date.now();
      setTimeout(() => {
        if (!s.el.isConnected) return;
        if (Date.now() - last < 1100) return;
        let ok = false;
        try {
          ok = !!done();
        } catch (err) {
          ok = false;
        }
        // A press that is being worked on is not a press that did nothing, and
        // the sheet moving on is the answer arriving: the line goes with it and
        // is never left standing over a button that did its job.
        if (ok) {
          const stale = s.el.querySelector('.confirm-stuck');
          if (stale) stale.remove();
          return;
        }
        let line = s.el.querySelector('.confirm-stuck');
        if (!line) {
          line = document.createElement('p');
          line.className = 'hint confirm-stuck';
          const host = s.el.querySelector(sel);
          if (host && host.parentNode) host.parentNode.insertBefore(line, host.nextSibling);
          else s.el.appendChild(line);
        }
        line.textContent = t(text || 'الزرار مش بيستجيب — دوس تاني');
      }, 1200);
    },
    true,
  );
}

function askOk({ title, body = '', ok = 'أيوه', cancel = 'رجوع', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(
      `<div class="pad form">
        <h3>${esc(t(title))}</h3>
        ${body ? `<p class="hint" dir="auto">${esc(body)}</p>` : ''}
        <button class="primary${danger ? ' danger-solid' : ''}" id="ok-yes" type="button">${esc(t(ok))}</button>
        <button class="ghost" type="button" data-close>${esc(t(cancel))}</button>
      </div>`,
      { onClose: () => { if (!answered) { answered = true; resolve(false); } } },
    );
    s.el.querySelector('#ok-yes').onclick = () => { answered = true; s.close(); resolve(true); };
    watchConfirm(s, '#ok-yes', () => answered);
  });
}

function cancelReasonSheet(onSend, opts = {}) {
  const { sendLabel = 'ابعت الطلب للمدير', onCancel = null } = opts;
  let sent = false;
  const s = sheet(
    `<div class="pad form">
    <h3>سبب الإلغاء</h3>
    <div class="reason-chips" id="cancel-reasons">
      ${CANCEL_REASONS.map(([k, label]) => `<button type="button" class="chip-btn" data-reason="${k}">${esc(t(label))}</button>`).join('')}
    </div>
    <input id="cancel-note" type="text" dir="auto" autocomplete="off" placeholder="${esc(t('تفاصيل (اختياري)'))}">
    <button class="primary" id="cancel-send" type="button" disabled>${esc(t(sendLabel))}</button>
    <button class="ghost" type="button" data-close>${esc(t('رجوع'))}</button>
  </div>`,
    {
      // Closing the sheet without a reason cancels the cancellation: the caller
      // is waiting for an answer either way.
      onClose: () => {
        if (!sent && onCancel) onCancel();
      },
    },
  );
  let code = '';
  s.el.querySelectorAll('[data-reason]').forEach((b) => {
    b.onclick = () => {
      code = b.dataset.reason;
      s.el.querySelectorAll('[data-reason]').forEach((x) => x.classList.toggle('on', x === b));
      s.el.querySelector('#cancel-send').disabled = false;
    };
  });
  s.el.querySelector('#cancel-send').onclick = () => {
    const note = s.el.querySelector('#cancel-note').value.trim();
    const label = (CANCEL_REASONS.find(([k]) => k === code) || [])[1] || '';
    sent = true;
    s.close();
    onSend({ reasonCode: code, reasonLabel: label, reason: note });
  };
}

// A cancellation is one screen now, not three. It used to ask «متأكد؟», then a
// sheet for the reason, then a second sheet for where the money went, and a third
// for the way a refund went back. Everything a cancellation has to record is on
// this one sheet: the reason, and the money's destination with the method or the
// ticket it moved to. The button at the bottom does the work.
// Resolves the whole answer, or null when he backs out.
function cancelOneSheet(bk) {
  const paid = Math.round(Number(bk.amountPaid || 0) * 100) / 100;
  const cur = bk.currency || currency();
  return new Promise((resolve) => {
    let answered = false;
    // Set the moment the confirm is pressed, before any await: a press that is
    // being worked on is not a press that did nothing, and the licence question
    // behind a write can take seconds.
    let pressed = false;
    let code = '';
    let kind = '';
    let movedTo = '';
    let method = '';
    const s = sheet(
      `<div class="pad form">
      <h3>${esc(t('إلغاء الحجز'))}</h3>
      <p class="hint" dir="auto">${esc(`${bk.firstName || ''} ${bk.lastName || ''}`.trim() || '—')} · ${esc(bk.tripName || '—')} · ${esc(fmtDate(bk.tripDate))}</p>
      <div class="reason-chips" id="cx-reasons">
        ${CANCEL_REASONS.map(([k, label]) => `<button type="button" class="chip-btn" data-reason="${k}">${esc(t(label))}</button>`).join('')}
      </div>
      <input id="cx-note" type="text" dir="auto" autocomplete="off" placeholder="${esc(t('تفاصيل (اختياري)'))}">
      ${
        paid > 0
          ? `<h3 class="section">${esc(t('فلوس التكت'))}</h3>
      <p class="hint">${esc(`${t('التكت ده عليه')} ${money(paid, cur)}. ${t('الفلوس دي راحت فين؟')}`)}</p>
      <div class="reason-chips" id="cx-money">
        <button type="button" class="chip-btn" data-money="refunded">${esc(t('اترجعت للضيف'))}</button>
        <button type="button" class="chip-btn" data-money="kept">${esc(t('فضلت مع السنتر'))}</button>
        <button type="button" class="chip-btn" data-money="credited">${esc(t('اتحولت لتكت تاني'))}</button>
      </div>
      <div id="cx-extra"></div>`
          : ''
      }
      <button class="primary" id="cx-go" type="button" disabled>${esc(t('أيوه، الغيه'))}</button>
      <p class="hint" id="cx-need"></p>
      <button class="ghost" type="button" data-close>${esc(t('رجوع — مش هلغيه'))}</button>
    </div>`,
      { onClose: () => { if (!answered) resolve(null); } },
    );
    const go = s.el.querySelector('#cx-go');
    const extra = s.el.querySelector('#cx-extra');
    const needLine = s.el.querySelector('#cx-need');
    const refresh = () => {
      const needMoney = paid > 0 && !kind;
      const needMethod = kind === 'refunded' && !method;
      go.disabled = !code || needMoney || needMethod;
      // A greyed button that says nothing is a button that reads as broken: a
      // seller tapped it and nothing happened. The line under it names the one
      // answer still missing, and goes away when there is none.
      const missing = !code ? 'سبب الإلغاء' : needMoney ? 'الفلوس راحت فين' : needMethod ? 'الفلوس رجعت إزاي' : '';
      if (needLine) {
        needLine.textContent = missing ? `${t('ناقص')}: ${t(missing)}` : '';
        needLine.hidden = !missing;
      }
    };
    s.el.querySelectorAll('[data-reason]').forEach((b) => {
      b.onclick = () => {
        code = b.dataset.reason;
        s.el.querySelectorAll('[data-reason]').forEach((x) => x.classList.toggle('on', x === b));
        refresh();
      };
    });
    if (paid > 0) {
      s.el.querySelectorAll('[data-money]').forEach((b) => {
        b.onclick = () => {
          kind = b.dataset.money;
          s.el.querySelectorAll('[data-money]').forEach((x) => x.classList.toggle('on', x === b));
          if (kind === 'refunded') {
            // How the money went back is answered for him, the way he took it:
            // the confirm used to stay grey until he found this second row, and
            // a grey button that does nothing is exactly what he reported. He
            // can still change it with one tap.
            if (!method) method = (bk.payMethod === 'card' || bk.payMethod === 'transfer' ? bk.payMethod : 'cash');
            extra.innerHTML = `<p class="hint">${esc(t('الفلوس رجعت إزاي؟'))}</p>
              <div class="reason-chips" id="cx-method">${PAY_METHODS.map(([k, label]) => `<button type="button" class="chip-btn${method === k ? ' on' : ''}" data-method="${esc(k)}">${esc(t(label))}</button>`).join('')}</div>`;
            extra.querySelectorAll('[data-method]').forEach((m) => {
              m.onclick = () => {
                method = m.dataset.method;
                extra.querySelectorAll('[data-method]').forEach((x) => x.classList.toggle('on', x === m));
                refresh();
              };
            });
          } else if (kind === 'credited') {
            extra.innerHTML = `<label><span class="lbl-row">${esc(t('سيريال التكت التاني'))}</span><span class="input-wrap"><input id="cx-serial" class="mono-input" dir="ltr" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="HRG-261222-001-XXXX"></span></label>
              <p class="hint">${esc(t('سيبها فاضية لو مش معاك دلوقتي.'))}</p>`;
          } else {
            extra.innerHTML = '';
          }
          refresh();
        };
      });
    }
    refresh();
    watchConfirm(s, '#cx-go', () => answered || pressed, 'الزرار مردش — دوس تاني. لو فضل كده، اقفل الشيت وافتحه من الأول.');
    // Delegated on the sheet, not bound to the button element: a redraw of the
    // sheet replaced the button and left the old handler on a node nobody could
    // tap, which is a confirm that looks alive and does nothing. The ticket is
    // read again here, at the moment of the tap.
    on(s.el, 'click', '#cx-go', () => {
      pressed = true;
      const live = (state.bookings || []).find((x) => x && x.id === bk.id) || bk;
      if (live.cancelled) {
        s.close();
        resolve(null);
        toast(t('التكت ده ملغي خلاص'), 'warn');
        return;
      }
      const liveGo = s.el.querySelector('#cx-go') || go;
      if (!answered && liveGo && liveGo.disabled) {
        // The line under the button names what is missing, and the press says
        // the same thing: a greyed button that answers with silence reads as a
        // broken screen, which is exactly what a seller reported.
        const miss = !code ? 'سبب الإلغاء' : paid > 0 && !kind ? 'الفلوس راحت فين' : 'الفلوس رجعت إزاي';
        if (needLine) {
          needLine.hidden = false;
          needLine.textContent = `${t('ناقص')}: ${t(miss)}`;
        }
        toast(`${t('كمّل اللي ناقص')}: ${t(miss)}`, 'warn');
        pressed = false;
        return;
      }
      const noteEl = s.el.querySelector('#cx-note');
      const serialEl = s.el.querySelector('#cx-serial');
      movedTo = serialEl ? String(serialEl.value || '').trim().toUpperCase() : '';
      const label = (CANCEL_REASONS.find(([k]) => k === code) || [])[1] || '';
      answered = true;
      s.close();
      resolve({ reasonCode: code, reasonLabel: label, reason: String((noteEl || {}).value || '').trim(), kind, movedTo, method });
    });
  });
}

// One line naming the reason, in the language the screen is in.
// What happened to the money, in his words, everywhere it is written.
function moneyWord(kind) {
  if (kind === 'refunded') return t('اترجعت للضيف');
  if (kind === 'credited') return t('اتحولت لتكت تاني');
  if (kind === 'kept') return t('فضلت مع السنتر');
  return '';
}

// The question the manager answers before a cancellation is written. It is not
// a confirmation: it decides what the ledger records.
// Resolves { kind, movedTo }. «اتحولت لتكت تاني» asks which ticket, because the
// money that moves is the one thing nobody can look up later: the row said the
// cash went somewhere and never said where. The serial is optional — a seller at
// the desk without the other ticket must still be able to cancel.
function askCancelMoney(amount, cur) {
  return new Promise((resolve) => {
    let answered = false;
    // One sheet, two questions. The method question used to open a second sheet
    // over this one, and the app keeps a single sheet at a time: opening it
    // closed this one, which read as «he backed out» and cancelled nothing.
    const s = sheet(`<div id="cm-wrap"></div>`, {
      onClose: () => { if (!answered) resolve({ kind: '', movedTo: '', method: '' }); },
    });
    const wrap = s.el.querySelector('#cm-wrap');
    const pick = (kind, movedTo = '', method = '') => {
      answered = true;
      s.close();
      resolve({ kind, movedTo, method });
    };
    const paintAsk = () => {
      wrap.innerHTML = `<h2 class="section">${esc(t('فلوس التكت'))}</h2>
        <div class="card form">
          <p class="hint">${esc(`${t('التكت ده عليه')} ${money(amount, cur)}. ${t('الفلوس دي راحت فين؟')}`)}</p>
          <button class="primary" id="cm-refund" type="button">${esc(t('اترجعت للضيف'))}</button>
          <button class="ghost" id="cm-kept" type="button">${esc(t('فضلت مع السنتر'))}</button>
          <button class="ghost" id="cm-credit" type="button">${esc(t('اتحولت لتكت تاني'))}</button>
          <button class="link" id="cm-cancel" type="button">${esc(t('رجوع — مش هلغيه'))}</button>
        </div>`;
      // A refund has a way back as well as a reason: the day-close refund table
      // and the Excel money sheet both print a Method cell, and it was empty on
      // every refund because nobody was ever asked. The same three ways the money
      // comes in, because it goes back the way it came.
      wrap.querySelector('#cm-refund').onclick = () => {
        wrap.innerHTML = `<h2 class="section">${esc(t('اترجعت للضيف'))}</h2>
          <div class="card form">
            <p class="hint">${esc(t('الفلوس رجعت إزاي؟'))}</p>
            ${PAY_METHODS.map(([k, label], i) => `<button type="button" class="${i ? 'ghost' : 'primary'}" data-refund-method="${esc(k)}">${esc(t(label))}</button>`).join('')}
            <button class="link" id="cm-back" type="button">${esc(t('رجوع'))}</button>
          </div>`;
        wrap.querySelectorAll('[data-refund-method]').forEach((b) => {
          b.onclick = () => pick('refunded', '', b.dataset.refundMethod);
        });
        wrap.querySelector('#cm-back').onclick = paintAsk;
      };
      wrap.querySelector('#cm-kept').onclick = () => pick('kept');
      // «Moved to another ticket» asks which one, in this same sheet: the serial
      // is optional, because a seller at the desk without the other ticket must
      // still be able to cancel.
      wrap.querySelector('#cm-credit').onclick = () => {
        wrap.innerHTML = `<h2 class="section">${esc(t('اتحولت لتكت تاني'))}</h2>
          <div class="card form">
            <p class="hint">${esc(t('اكتب سيريال التكت اللي الفلوس اتحولت عليه — أو سيبها فاضية لو مش معاك دلوقتي.'))}</p>
            <label>${esc(t('سيريال التكت التاني'))}
              <span class="input-wrap"><input id="cm-serial" class="mono-input" dir="ltr" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="HRG-261222-001-XXXX"></span>
            </label>
            <button class="primary" id="cm-serial-go" type="button">${esc(t('احفظ التحويل'))}</button>
            <button class="ghost" id="cm-serial-skip" type="button">${esc(t('مش معايا — كمّل من غيرها'))}</button>
          </div>`;
        const val = () => String((wrap.querySelector('#cm-serial') || {}).value || '').trim().toUpperCase();
        wrap.querySelector('#cm-serial-go').onclick = () => pick('credited', val());
        wrap.querySelector('#cm-serial-skip').onclick = () => pick('credited', '');
        setTimeout(() => { const i = wrap.querySelector('#cm-serial'); if (i) i.focus(); }, 150);
      };
      wrap.querySelector('#cm-cancel').onclick = () => pick('');
    };
    paintAsk();
  });
}

// The stop in front of an expired passport. It names the guest and it does not
// save anything unless he says he knows.
// A ticket dated in the past is not wrong — a booking written up the next
// morning, a correction — but it is never what he meant when he tapped today
// and forgot to change the date, and the paper for that day has already been
// printed and signed. One quiet question, and «أيوه» goes straight through.
function askPastDate(date) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(`<h2 class="section">التاريخ فات</h2>
      <div class="card form">
        <p class="hint">${esc(t('التاريخ اللي اخترته'))} ${esc(dateLong(date))} — ${esc(t('قبل النهاردة. التكت هيدخل على ورقة اليوم ده، ومش هيظهر في تقفيل النهاردة.'))}</p>
        <button class="primary" id="past-go" type="button">أيوه — التاريخ صح</button>
        <button class="ghost" id="past-back" type="button">رجوع — أغيّر التاريخ</button>
      </div>`,
      { onClose: () => { if (!answered) resolve(false); } },
    );
    const pick = (v) => { answered = true; s.close(); resolve(v); };
    s.el.querySelector('#past-go').onclick = () => pick(true);
    s.el.querySelector('#past-back').onclick = () => pick(false);
  });
}

function askExpiredPassport(who) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(`<h2 class="section">جواز سفر منتهي</h2>
      <div class="card form">
        <p class="hint">جواز السفر منتهي عند: ${esc(who)}. المركب مش بيقبل جواز سفر منتهي، والتكت هيتطبع وعليه علامة PASSPORT EXPIRED.</p>
        <button class="primary" id="exp-go" type="button">أنا متأكد — كمّل التكت</button>
        <button class="ghost" id="exp-back" type="button">رجوع — أصحح التاريخ</button>
      </div>`,
      { onClose: () => { if (!answered) resolve(false); } },
    );
    const pick = (v) => { answered = true; s.close(); resolve(v); };
    s.el.querySelector('#exp-go').onclick = () => pick(true);
    s.el.querySelector('#exp-back').onclick = () => pick(false);
  });
}

// The reason as a person reads it, from the code. Used at the moment a
// cancellation is written as well as when it is drawn: the log used to bake the
// Arabic label into the stored sentence, so no renderer could ever translate it
// afterwards, and the log said «سبب تاني» inside an English line while the day
// close said «Other reason».
function reasonText(ask) {
  if (!ask) return '';
  const code = ask.reasonCode || '';
  const known = code ? (CANCEL_REASONS.find(([k]) => k === code) || [])[1] : '';
  if (known) return t(known);
  return t(ask.reasonLabel || '') || '';
}

function cancelReasonLine(c) {
  if (!c) return '';
  // The label is taken from the code, not from whatever word was stored with the
  // record: the log and the day close were printing the same cancellation two
  // ways — «سبب تاني» in an English sentence on one, «Other reason» on the other
  // — because one read the stored label and the other mapped the code.
  const known = c.reasonCode ? (CANCEL_REASONS.find(([k]) => k === c.reasonCode) || [])[1] : '';
  const label = known ? t(known) : c.reasonCode ? t(c.reasonLabel || '') : '';
  if (label && c.reason) return `${label} — ${c.reason}`;
  if (label) return label;
  return c.reason || '';
}

// Which panel of a ticket is open: the ticket, the day sheet or the boat list.
// It lives outside the screen because a finished sync redraws the screen it is
// on, and the redraw used to drop the manager back on التكت a few seconds after
// he opened البوت لست. It is remembered per booking, so opening another ticket
// starts on its ticket.
let docTab = 'ticket';
let docTabFor = '';

// The day and the boat he is working on, on the ورقة اليوم screen. A finished
// sync redraws the screen he is on, and the redraw used to come back with
// today's date and «كل المراكب» again: he picked a day to print its paper and
// lost it. The day he chose is the day he comes back to, across a redraw, a
// sync and a trip to another screen, until he picks another one. It is not
// written to the store: the app is opened fresh every morning, and a new day
// starts on today.
let sheetsDate = '';
let sheetsBoat = '';

// The snapshot the guest page shows. One shape, used both when a ticket is
// saved and when an older one is opened for the first time since the link went
// live. No money: his answer, «كل البيانات ماعدا السعر والباقي».
// What the guest's page carries, and the version of that shape: a page written
// by an older shape is rewritten the next time its ticket is opened.
const GUEST_SNAP_V = 4;

function guestSnapshotOf(b) {
  const cur = b.currency || currency();
  const price = Number(b.price || 0);
  const paid = Number(b.amountPaid || 0);
  const lead = `${b.firstName || ''} ${b.lastName || ''}`.trim();
  // The divers on the ticket, in the seller's order, and nobody else: a child
  // fare is not a diver, and a snorkel ticket has no divers card at all.
  const divers = (() => {
    if (b.snorkelOnly) return [];
    const out = [];
    const divesOf = (x) => (x == null || x === '' ? '' : String(x));
    if (b.certLevel || b.certOrg || b.lastDiveDate || divesOf(b.loggedDives)) out.push({ name: lead, level: b.certLevel || '', org: b.certOrg || '', dives: divesOf(b.loggedDives), last: b.lastDiveDate || '' });
    for (const g of Array.isArray(b.guests) ? b.guests : []) {
      const nm = `${(g && g.firstName) || ''} ${(g && g.lastName) || ''}`.trim();
      if (!nm || nm === lead) continue;
      if (g.paxType === 'child' || g.paxType === 'infant') continue;
      out.push({ name: nm, level: g.certLevel || '', org: g.certOrg || '', dives: divesOf(g.loggedDives), last: g.lastDiveDate || '' });
    }
    return out.slice(0, 12);
  })();
  return {
    centreName: (state.centre && state.centre.name) || '',
    logo: (state.centre && state.centre.logo) || '',
    guest: lead,
    trip: b.tripName || '',
    boat: b.boatName || '',
    date: fmtDateEn(b.tripDate),
    time: timeText(b.tripTime, b.slot) || '',
    hotel: b.hotel || '',
    room: b.room || '',
    seller: b.sellerName || '',
    serial: b.serial || '',
    pax: Number(b.pax || 1) || 1,
    snorkel: !!b.snorkelOnly,
    price: money(price, cur),
    paid: money(paid, cur),
    balance: money(Math.max(0, Math.round((price - paid) * 100) / 100), cur),
    divers,
  };
}

// ── Guest ratings ──────────────────────────────────────────────────────────
// The guest rates his day on his own ticket page, once, after one in the
// afternoon on the day he sailed. One rating per ticket, written once on the
// server. These two screens read them back: the manager sees the centre's, a
// seller only the ratings on his own tickets, and that filter is the server's.
const RT_CATS = [
  ['القارب', 'boat_s'],
  ['المرشد', 'guide_s'],
  ['الخدمة', 'service_s'],
  ['الأكل', 'food_s'],
  ['النظافة', 'clean_s'],
];
const RT_CHIPS = {
  'Friendly crew': 'طاقم ودود',
  'Great food': 'أكل حلو',
  'Clean boat': 'مركب نضيف',
  'Good value': 'سعر كويس',
  'The reef': 'الشعاب',
  'On time': 'في الميعاد',
};

// One face, drawn: two eyes and a mouth whose curve is the score. The same
// shape the guest taps on his own page, so the centre reads what he saw.
function rtFace(n, on) {
  const c = (Number(n) - 3) * 1.7;
  return `<svg class="rt-face${on ? ' on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.6"/><circle class="e" cx="8.7" cy="10" r="1.45"/><circle class="e" cx="15.3" cy="10" r="1.45"/><path d="M7.5 14.4 Q12 ${(14.4 + c).toFixed(1)} 16.5 14.4"/></svg>`;
}

function rtNum(v, one) {
  const s = one ? Number(v).toFixed(1) : String(Math.round(Number(v) || 0));
  return getLang() === 'en' ? s : arDigits(s);
}

function rtDay(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return getLang() === 'en' ? `${d} ${EN_MONTH[m - 1]}` : `${arDigits(d)} ${AR_MONTH[m - 1]}`;
}

// The list the screen paints, kept between visits so going back to it is not a
// blank second. Pulled when it is older than half a minute, and by the button.
async function pullRatings(force) {
  const held = state.ratings || null;
  if (!force && held && held.at && Date.now() - held.at < 30000) return held;
  if (state.ratingsPulling) return state.ratingsPulling;
  state.ratingsPulling = (async () => {
    try {
      const centreKey = await meta.get('centreKey');
      const s = getSession();
      const out = await fetchRatings(centreKey, s && s.accountId, s && s.accountKey);
      if (out && Array.isArray(out.ratings)) state.ratings = { list: out.ratings, at: Date.now(), scope: out.scope || '' };
      else if (out && (out.error === 401 || out.error === 403 || out.error === 429))
        // A centre that has not reached the server yet, or an account the
        // server does not know yet, has no ratings — it has not failed. Saying
        // «مش عارف أقرا التقييمات» on a centre that was made five minutes ago
        // reads as a broken app.
        state.ratings = { list: (held && held.list) || [], at: Date.now(), scope: '', notYet: true };
      else state.ratings = { list: (held && held.list) || [], at: (held && held.at) || 0, error: (out && out.error) || 'network' };
    } catch (e) {
      state.ratings = { list: (held && held.list) || [], at: (held && held.at) || 0, error: 'network' };
    }
    state.ratingsPulling = null;
    return state.ratings;
  })();
  return state.ratingsPulling;
}

function ratingsRefresh() {
  if (location.hash.startsWith('#/ratings')) renderRatings();
}

function ratingOfSerial(serial) {
  const list = (state.ratings && state.ratings.list) || [];
  return serial ? list.find((r) => String(r.serial || '') === String(serial)) || null : null;
}

function renderRatings() {
  if (!isManager() && !isSeller()) return goHome();
  const held = state.ratings || null;
  if (!held || !held.at) {
    pullRatings().then(ratingsRefresh);
  }
  const all = (held && held.list) || [];
  const boat = state.ratingsBoat || '';
  const list = boat ? all.filter((r) => String(r.boat || '') === boat) : all;
  const boats = [...new Set(all.map((r) => String(r.boat || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const avg = (rows, k) => {
    const vals = rows.map((r) => Number(r[k] || 0)).filter((n) => n > 0);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  };
  const overall = avg(list, 'overall');
  const head = `<div class="rt-head">
      <div class="rt-big">${list.length ? rtNum(overall, true) : '—'}</div>
      <div class="rt-cap">${esc(t('متوسط التقييم'))}${list.length ? ' · ' + esc(rtNum(list.length)) + ' ' + esc(t('ضيف')) : ''}</div>
    </div>
    <div class="rt-cats">
      ${RT_CATS.map(([label, k]) => {
        const v = avg(list, k);
        return `<div class="rt-cat"><span class="rt-cat-l">${esc(t(label))}</span><span class="rt-cat-v">${v ? rtNum(v, true) : '—'}</span></div>`;
      }).join('')}
    </div>`;
  const chips = boats.length
    ? `<div class="rt-filters">
        <button class="rt-chip${boat ? '' : ' on'}" data-rtboat="">${esc(t('كل الرحلات'))}</button>
        ${boats.map((b) => `<button class="rt-chip${boat === b ? ' on' : ''}" data-rtboat="${esc(b)}">${esc(b)}</button>`).join('')}
      </div>`
    : '';
  const rows = list.length
    ? list
        .map((r) => {
          const name = String(r.guest || '').trim() || String(r.serial || '');
          const initial = (name.match(/[\p{L}\p{N}]/u) || [''])[0].toUpperCase();
          const meta = [r.boat, rtDay(r.day), r.seller].map((x) => String(x || '').trim()).filter(Boolean).join(' · ');
          return `<button class="rt-row" data-go="#/rating/${esc(r.token)}">
            <span class="rt-av">${esc(initial)}</span>
            <span class="rt-row-main"><span class="rt-name">${esc(name)}</span><span class="rt-meta">${esc(meta)}</span></span>
            <span class="rt-score">${rtNum(Number(r.overall || 0), true)}</span>
          </button>`;
        })
        .join('')
    : `<div class="card"><div class="empty">${esc(
        boat ? t('مفيش تقييمات على المركب ده') : t('مفيش تقييمات لسه — الضيف بيقيّم من صفحة تذكره بعد الرحلة'),
      )}${
        // A call that failed says so on its own line and offers the retry, and
        // the screen above it still stands: one error card on an empty page told
        // him nothing about the centre and hid the numbers he came for.
        held && held.error
          ? `<div class="rt-fail">${esc(t('مش عارف أقرا التقييمات دلوقتي'))} <button class="link" id="rt-retry">${esc(t('جرّب تاني'))}</button></div>`
          : ''
      }</div></div>`;
  page(
    `<h2 class="section">${esc(t('التقييمات'))}<span class="rt-sub">${esc(t('آخر ٣٠ يوم'))}</span></h2>
    ${chips}
    <div class="card rt-sum">${head}</div>
    ${rows}`,
    { active: '', back: '#/home' },
  );
  const retry = $('#rt-retry');
  if (retry)
    retry.onclick = () => {
      state.ratings = null;
      pullRatings(true).then(ratingsRefresh);
    };
  if (!held || !held.at) return;
}

function renderRating(token) {
  if (!isManager() && !isSeller()) return goHome();
  const list = (state.ratings && state.ratings.list) || [];
  const r = list.find((x) => String(x.token || '') === String(token || ''));
  if (!r) {
    return page(
      `<div class="card"><div class="empty">${esc(t('التقييم ده مش موجود'))}</div></div>`,
      { active: '', back: '#/ratings' },
    );
  }
  const bk = (state.bookings || []).find((b) => b && String(b.serial || '') === String(r.serial || ''));
  const name = String(r.guest || '').trim() || String(r.serial || '');
  const initial = (name.match(/[\p{L}\p{N}]/u) || [''])[0].toUpperCase();
  const chips = String(r.chips || '')
    .split('|')
    .map((c) => c.trim())
    .filter(Boolean);
  const facts = [];
  if (r.serial) facts.push(String(r.serial));
  if (bk) facts.push(`${tripIsSnorkel(bk.tripName) ? t('سنوركل') : t('غوص')} · ${rtNum(headsOf(bk))} ${t('ضيوف')}`);
  if (bk) facts.push(money(bk.price, bk.currency || currency()));
  page(
    `<div class="rt-head-card">
      <div class="rt-big">${rtNum(Number(r.overall || 0), true)}</div>
      <div class="rt-who"><span class="rt-av">${esc(initial)}</span>
        <span class="rt-row-main"><span class="rt-name">${esc(name)}</span><span class="rt-meta">${esc(
          [r.boat, rtDay(r.day), r.seller ? t('بائع') + ' ' + r.seller : ''].map((x) => String(x || '').trim()).filter(Boolean).join(' · '),
        )}</span></span>
      </div>
      ${facts.length ? `<div class="rt-pills">${facts.map((f) => `<span class="rt-pill">${esc(f)}</span>`).join('')}</div>` : ''}
    </div>
    <div class="card rt-cats-card">
      <div class="rt-card-label">${esc(t('الفئات'))}</div>
      ${RT_CATS.map(([label, k]) => `<div class="rt-cat-row"><span class="rt-cat-l">${esc(t(label))}</span><span class="rt-faces">${[1, 2, 3, 4, 5]
        .map((n) => rtFace(n, Number(r[k] || 0) === n))
        .join('')}</span></div>`).join('')}
    </div>
    ${
      chips.length || r.comment
        ? `<div class="card rt-said">
            ${chips.length ? `<div class="rt-card-label">${esc(t('إيه اللي عجبه'))}</div><div class="rt-chips">${chips.map((c) => `<span class="rt-chip on">${esc(t(RT_CHIPS[c] || c))}</span>`).join('')}</div>` : ''}
            ${r.comment ? `<p class="rt-comment">«${esc(r.comment)}»</p>` : ''}
          </div>`
        : ''
    }
    ${bk ? `<button class="rt-open" data-go="#/booking/${esc(bk.id)}">${esc(t('افتح التكت'))}</button>` : ''}`,
    { active: '', back: '#/ratings' },
  );
}

// One question, one answer: the guest's WhatsApp number. It is saved on the
// booking, so the ticket, the reminder and the guest page all reach him, and the
// send carries on by itself once it is written.
let skipPhoneAsk = null;
function askGuestPhone(bk, go) {
  const s = sheet(`<div class="pad form">
    <h3>${esc(t('رقم واتساب الضيف'))}</h3>
    <p class="hint">${esc(t('التكت بيتبعت على الرقم ده، وبيتحفظ على التكت — والرسالة اللي قبل الرحلة بتروح عليه كمان.'))}</p>
    <input id="gp-num" class="field" type="tel" inputmode="tel" dir="ltr" placeholder="+20 1XX XXX XXXX" autocomplete="tel" value="${esc(bk.guestPhone || '')}">
    <button class="primary" id="gp-send" style="width:100%" disabled>${esc(t('ابعت على واتساب'))}</button>
    <button class="ghost" id="gp-skip" style="width:100%;margin-top:8px">${esc(t('من غير رقم'))}</button>
  </div>`);
  const input = $('#gp-num');
  const btn = $('#gp-send');
  const live = () => {
    btn.disabled = waDigits(input.value).length < 8;
  };
  input.addEventListener('input', live);
  live();
  btn.onclick = async () => {
    const num = waDigits(input.value);
    if (num.length < 8) return;
    await patchBk(bk.id, { guestPhone: num });
    bk.guestPhone = num;
    s.close();
    await reload();
    go();
  };
  $('#gp-skip').onclick = () => {
    skipPhoneAsk = bk.id;
    s.close();
    go();
  };
}

function renderBooking(id) {
  const bk = state.bookings.find((x) => x.id === id);
  // A ticket printed before the link existed has no page yet: give it its token
  // and publish it the first time it is opened, so the paper in his hand starts
  // working without a re-save. Fire and forget; the screen never waits for it.
  // The page is republished when the ticket is opened and its page is older than
  // this build's snapshot: a ticket printed last week gets the new page (the
  // logo, the guest count, dive or snorkel) without being re-saved.
  if (QR_LINKS && bk && !bk.cancelled && !(bk.qrPublished && bk.qrSnapV === GUEST_SNAP_V)) {
    (async () => {
      try {
        let rec = bk;
        if (!rec.qrToken) {
          rec = { ...bk, qrToken: newQrToken() };
          await store.put('booking', rec, rec.id);
        }
        const out = await publishGuestTicket(rec.qrToken, guestSnapshotOf(rec));
        if (out && !out.error) {
          const done = { ...rec, qrPublished: true, qrSnapV: GUEST_SNAP_V };
          await store.put('booking', done, done.id);
          const i = state.bookings.findIndex((x) => x.id === done.id);
          if (i >= 0) state.bookings[i] = done;
        }
      } catch (e) {
        /* the page can wait for the next open */
      }
    })();
  }
  if (!bk) {
    return page('<div class="empty">الحجز مش موجود</div>', { active: 'list', back: '#/list' });
  }
  // A ticket carries a guest's name and what he paid. Only the seller who wrote
  // it, the manager and the assistant may read it; another seller gets a plain
  // sentence, not a screen with the money cut out of it.
  // The accountant reads every ticket in the centre — that is his seat: he
  // checks what was written and what was taken, across sellers, boats and days.
  // He still edits nothing: `canEdit` is a seller's and the assistant's.
  if (!isManager() && !isAssistant() && !isAccountant() && bk.sellerId !== (state.account && state.account.id)) {
    return page(
      `<div class="card"><div class="empty">${esc(t('التكت ده مش بتاعك — بيتفتح لصاحبه أو للمدير بس'))}</div></div>`,
      { active: '', back: '#/list' },
    );
  }
  if (docTabFor !== bk.id) {
    docTabFor = bk.id;
    docTab = 'ticket';
  }
  const editable = canEdit(bk);
  // The small rating line on this ticket needs the centre's ratings, and a
  // ticket is often opened before anyone has visited the ratings screen. Ask
  // once in the background and redraw this ticket when the answer lands.
  if (!state.ratings && !state.ratingsPulling && (isManager() || isSeller())) {
    pullRatings().then(() => {
      if (location.hash.startsWith('#/booking/')) renderBooking(bk.id);
    });
  }
  page(
    `${bk.cancelled ? '' : `<p class="hint center sync-note" id="ticket-sync-note" hidden>${esc(t('آخر تعديل على التكت ده لسه بيتبعت للسيرفر — التكت نفسه ممكن يكون موجود على الأجهزة التانية.'))}</p>`}
    ${
      bk.cancelled
        ? `<div class="warn cancelled-banner stop-top">${esc(t('الحجز ملغي'))}${
            bk.cancelled.byName ? ' — ' + esc(bk.cancelled.byName) : ''
          } ${esc(fmtDate(dayOf(bk.cancelled.at)))}. ${esc(t('الضيف مش على المركب.'))} ${esc(
            bk.cancelled.money === 'kept'
              ? t('الفلوس فضلت مع السنتر، وهي في حساب اليوم.')
              : bk.cancelled.money === 'credited'
                ? t('الفلوس اتحولت لتكت تاني.')
                : t('الفلوس مش في حساب اليوم.'),
          )}${
            cancelReasonLine(bk.cancelled)
              ? `<br><b>${esc(t('السبب'))}:</b> ${esc(cancelReasonLine(bk.cancelled))}`
              : ''
          }${
            bk.cancelled.money
              ? `<br><b>${esc(t('الفلوس:'))}</b> ${esc(moneyWord(bk.cancelled.money))}${
                  bk.cancelled.moneyAmount
                    ? ' — ' + esc(money(bk.cancelled.moneyAmount, bk.cancelled.moneyCurrency || bk.currency))
                    : ''
                }`
              : ''
          }</div>`
        : ''
    }
    ${(() => {
      const rt = ratingOfSerial(bk.serial);
      return rt
        ? `<button class="rt-ticket" data-go="#/rating/${esc(rt.token)}">${esc(t('تقييم الضيف'))} <b>${rtNum(Number(rt.overall || 0), true)}</b> ${rtFace(Number(rt.overall || 0), true)}</button>`
        : '';
    })()}
    <div class="seg s4" id="doc-tabs">
      <button class="seg-item${docTab === 'ticket' ? ' on' : ''}" data-tab="ticket">التكت</button>
      <button class="seg-item${docTab === 'daily' ? ' on' : ''}" data-tab="daily">ورقة اليوم</button>
      ${isSeller() ? '' : `<button class="seg-item${docTab === 'boat' ? ' on' : ''}" data-tab="boat">البوت لست</button>`}
    </div>
    <div id="doc-panel"></div>
    ${historyBlock(bk)}
    ${pastVisitsCard(bk)}
    ${(() => {
      // Two phones can edit one ticket. When both touched the same field, the
      // later edit stands and this line says so: the ticket is the paper the
      // guest carries, so a change nobody was told about is worse than a
      // change that did not happen.
      const conf = bk._conflicts || {};
      const keys = Object.keys(conf);
      if (!keys.length) return '';
      const labels = keys.map((k) => fieldLabel(k)).filter(Boolean).join(' · ');
      return `<div class="warn conflict-line">${esc(t('اتغيرت على جهاز تاني'))}: ${esc(labels)} — ${esc(t('راجعها'))}</div>`;
    })()}
    <h2 class="section">بيانات الحجز</h2>
    <div class="kv">
      ${kv('التاريخ', fmtDate(bk.tripDate))}
      ${kv('الرحلة', bk.tripName)}
      ${kv('المركب', boatPair(bk.boatName))}
      ${kv('الفندق', bk.hotel)}
      ${kv('الغرفة', bk.room)}
      ${showMoney() && !bk.cancelled ? kv('السعر', money(bk.price, bk.currency)) : ''}
      ${showMoney() && !bk.cancelled ? priceWorkLine(bk) : ''}
      ${bk.paxType === 'child' ? kv('الفئة', t('طفل')) : ''}
      ${showMoney() && !bk.cancelled ? kv('المدفوع', money(bk.amountPaid, bk.currency)) : ''}
      ${showMoney() ? kv('البائع', bk.sellerName) : ''}
      ${kv('كبار / أطفال / رضع', `\u2066${(() => {
        // Counted from the guest rows, the way the day sheet counts them: the
        // ticket printed the party's size and called every one of them an adult,
        // so a family with a child fare read as three full fares.
        const g = Array.isArray(bk.guests) ? bk.guests : [];
        const kids = g.filter((x) => x && x.paxType === 'child').length;
        const inf = Number(bk.infants || 0);
        const heads = Number(bk.pax || 1) || 1;
        const adults = Math.max(0, heads - kids - inf);
        return `${adults} / ${kids} / ${inf}`;
      })()}\u2069`)}
      ${kv('وقت الرحلة', timeText(bk.tripTime, bk.slot) || '—')}
    </div>
    <h2 class="section">بيانات جواز السفر</h2>
    <div class="kv">
      ${kv('الاسم', `${bk.firstName} ${bk.lastName}`)}
      ${kv('تاريخ الميلاد', fmtDate(bk.dob))}
      ${kv('الجنسية', bk.nationality)}
      ${kv('النوع', sexWord(bk.sex))}
      ${kv('رقم جواز السفر', bk.passportNumber, true)}
      ${kv('انتهاء جواز السفر', fmtDate(bk.passportExpiry))}
      ${kv('بلد الإصدار', bk.issuingCountry)}
    </div>
    ${(() => {
      const gs = guestList(bk);
      if (gs.length < 2) return '';
      // A guest added by mistake can be taken off again; the party's price and
      // what was paid stay exactly as they are, and pax follows the party.
      // No «امسح» on a guest here any more: a guest is taken off a ticket from
      // the ticket screen, where the party is being written, not from the list
      // that is only meant to be read. The row stays exactly as it is.
      const canDrop = false;
      return `<h2 class="section">الضيوف (${gs.length})</h2>
      <div class="card"><div class="boat-guests">
        ${gs
          .map((g, i) =>
            guestBlock(
              { ...g, room: bk.room, hotel: bk.hotel },
              i,
              `${
                canDrop ? `<button class="chip-btn danger bg-drop" data-drop-guest="${i}">امسح</button>` : ''
              }`,
            ),
          )
          .join('')}
      </div>
        <p class="hint">${t2('سعر واحد للعائلة', 'One price for the family')}: ${esc(money(bk.price, bk.currency))}. ${esc(t2('قائمة المركب بتطلع سطر لكل ضيف — والإقرار الطبي بيتكتب ويتوقع على ورقة السنتر.', 'The boat list prints one line per guest — the medical declaration is written and signed on the centre\'s own sheet.'))}</p>
        </div>`;
    })()}
    ${bk.notes ? `<h2 class="section">ملاحظات</h2><div class="card">${esc(bk.notes)}</div>` : ''}
    ${
      // After the trip, a guest who never came is marked here: the count on his
      // name is what stops the next place being held for him.
      (isManager() || isAssistant() || canEdit(bk)) && !bk.cancelled && bk.tripDate <= todayISO()
        ? bk.noShow
          ? `<div class="btn-row" style="margin-top:14px"><span class="chip warn">${esc(t('مجاش'))}</span>${
              isManager() ? `<button class="ghost" id="noshow-undo">${esc(t('رجّعه'))}</button>` : ''
            }</div>`
          : `<div class="btn-row" style="margin-top:14px"><button class="ghost" id="noshow-btn">${esc(t('الضيف مجاش'))}</button></div>`
        : ''
    }
    ${
      // Changing a saved ticket is the manager's alone: a seller never gets the
      // control, and the screen behind it turns him away as well.
      isManager() && !bk.cancelled
        ? `<div class="btn-row" style="margin-top:14px"><button class="ghost" id="edit-btn">${icon('edit')} ${esc(t('تعديل التكت'))}</button></div>`
        : ''
    }
    ${
      isManager() && !bk.cancelled
        ? isPastBooking(bk)
          ? `<p class="hint center closed-line">${esc(t('التكت ده فات — الإلغاء مقفول'))}</p>`
          : `<div class="btn-row" style="margin-top:14px">
            ${
              bk.cancelAsk
                ? `<button class="ghost" id="cancel-ok"> موافقة على الإلغاء</button><button class="ghost" id="cancel-no"> رفض الطلب</button>`
                : ''
            }
            <button class="ghost" id="del-btn"> إلغاء الحجز</button>
          </div>
          ${
            bk.priceAsk
              ? `<div class="card" style="margin-top:12px">
                  <p class="hint">طلب سعر من ${esc(bk.priceAsk.byName || '')}: ${esc(
                    money(bk.priceAsk.price, bk.currency),
                  )} بدل ${esc(money(bk.price, bk.currency))} — ${esc(bk.priceAsk.reason || '')}</p>
                  <div class="btn-row"><button class="ghost" id="price-ok">وافق على السعر</button><button class="ghost" id="price-no">ارفض الطلب</button></div>
                </div>`
              : ''
          }
          ${bk.cancelAsk ? `<p class="hint center">طلب إلغاء من ${esc(bk.cancelAsk.byName || '')}${cancelReasonLine(bk.cancelAsk) ? ': ' + esc(cancelReasonLine(bk.cancelAsk)) : ''}</p>` : ''}`
        : editable && !bk.cancelled
          ? bk.cancelAsk
            ? `<p class="hint center">طلب الإلغاء اتبعت للمدير ومستني موافقته.</p>`
            : isPastBooking(bk)
              ? `<p class="hint center closed-line">${esc(t('التكت ده فات — الإلغاء مقفول'))}</p>`
              : `<div class="btn-row" style="margin-top:14px"><button class="ghost" id="ask-cancel"> طلب إلغاء</button></div>
               <p class="hint center">الإلغاء أو استرجاع الفلوس محتاج موافقة المدير.</p>`
          : ''
    }`,
    // The ticket is its own screen, not the boat list: nothing in the bar is
    // the current place here.
    { active: '', back: '#/list' },
  );

  // A ticket that only exists on this phone is a ticket the desk cannot see.
  // The line above says so until the row leaves, and a sync redraws the screen,
  // so nothing has to be undone when it lands.
  (async () => {
    const el = $('#ticket-sync-note');
    if (!el) return;
    try {
      const rows = await store.dirty();
      // A ticket that was written a moment ago is simply on its way up. The
      // line appears only when the row has been waiting long enough for the
      // desk to wonder, so the first thing after a sale is not a warning.
      const waiting = rows.find((r) => r.id === bk.id);
      const since = waiting ? Date.parse(waiting.updatedAt || '') : NaN;
      // A ticket that is a moment old is on its way up, and a phone that has not
      // tried yet has not failed. The line is for a row the server has actually
      // refused or a sync that has broken, after it has waited: at the moment of
      // the sale it read as a failure at creation.
      const broken = state.syncStatus === 'تعذر المزامنة' || state.syncStatus === 'الحساب مش معروف على السيرفر';
      if (waiting && broken && Number.isFinite(since) && Date.now() - since > 60000) el.hidden = false;
    } catch (e) {
      /* the line stays hidden: not knowing is not the same as claiming */
    }
  })();

  const panels = {
    ticket: () => ticketPanel(bk),
    daily: () => dailyPanel(bk),
    boat: () => boatPanel(bk),
  };
  const paint = (tab) => {
    $('#doc-panel').innerHTML = panels[tab]();
    // The ticket is English in both interface languages: the guest reads it, not
    // the seller. Only the card is forced, so the buttons and the app around it
    // stay in the language he picked.
    // The card on the screen follows the app's language: the receptionist reads
    // this, and an Arabic screen with an English card reads as a broken screen.
    // The paper the guest leaves with is still English only (print.js), which is
    // the rule for the ticket itself.
    if (tab === 'ticket') {
      const card = document.querySelector('#doc-panel .ticket-card');
      if (card) card.setAttribute('dir', getLang() === 'en' ? 'ltr' : 'rtl');
      // The seller's screen shows the guest's own ticket: the same picture that
      // is sent on WhatsApp, drawn once by print.js, so what he sees here is
      // what the guest gets. A screen that hides the money (the assistant's)
      // keeps the card, because the picture cannot leave the money out.
      if (showMoney()) shotTicketCard(bk);
    }
    // The ticket is read at the moment of the tap, not from the copy this panel
    // was drawn with. A collection re-renders the ticket, and a button bound to
    // the older record either opened a sheet for a balance that was already
    // gone or refused without a word.
    const collect = $('#collect');
    if (collect)
      collect.onclick = () => collectSheet((state.bookings || []).find((x) => x && x.id === bk.id) || bk);
    const woUndo = $('#wo-undo');
    if (woUndo)
      woUndo.onclick = async () => {
        if (!isManager()) return;
        if (await licenceLock(t('الشطب مقفول'))) return;
        const w = bk.writtenOff || {};
        await patchBk(bk.id, { writtenOff: null });
        await logEvent(`اتلغى شطب الباقي ${money(w.amount || 0, w.currency || bk.currency)}`, {
          kind: 'booking',
          targetId: bk.id,
          writtenOff: 0,
        });
        await reload();
        syncNow();
        toast(t('اتلغى الشطب — الباقي رجع'));
        renderBooking(bk.id);
      };
    const send = $('#send-ticket');
    const note = $('#send-note');
    const say = (text, kind) => {
      // A refusal that draws nothing is a dead button. If the line is not on the
      // screen, say it out loud instead of saying nothing.
      if (!note) {
        toast(text, kind === 'err' ? 'err' : 'ok');
        return;
      }
      note.textContent = text;
      note.className = 'hint center' + (kind ? ' ' + kind : '');
    };
    if (send)
      send.onclick = async () => {
        // The ticket goes to the guest's own WhatsApp, and a ticket with no
        // number has nowhere to go: the old path dropped straight to the phone's
        // share sheet and the number was never asked for, so the next reminder
        // had no one to reach either. Ask for it here, keep it on the booking,
        // and send. «من غير رقم» still sends the picture, for a guest who will
        // not give one.
        if (!waDigits(bk.guestPhone) && skipPhoneAsk !== bk.id) {
          askGuestPhone(bk, () => {
            const again = document.querySelector('#send-ticket');
            if (again) again.click();
          });
          return;
        }
        skipPhoneAsk = null;
        // One tap, one letter. The button is disabled in the same breath as the
        // first tap, but the panel redraws while the letter is in flight and the
        // second tap of a double tap lands on a fresh button that never saw the
        // first. So the check is on the way in, and the mark outlives the button.
        if (sendingNow.has(bk.id)) {
          say(t('التكت بيتبعت دلوقتي — استنى ثانية'), 'warn');
          return;
        }
        sendingNow.add(bk.id);
        const caption = ticketCaption(bk);
        const digits = waDigits(bk.guestPhone);
        send.disabled = true;
        // The send is two halves — the letter and the share sheet — and the mark
        // comes off when both are done, not when the first one is.
        let halves = 2;
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          clearTimeout(belt);
          sendingNow.delete(bk.id);
          const b = document.querySelector('#send-ticket');
          if (b) b.disabled = false;
        };
        const finished = () => {
          if (released) return;
          if (--halves > 0) return;
          release();
        };
        const belt = setTimeout(release, SENDING_MAX_MS);
        // The letter is started first and never waited for: the share sheet
        // needs the tap that is happening now, and a second of waiting for the
        // mail server would spend it. Its answer arrives on the line under the
        // button when it comes.
        const to = String(bk.guestEmail || '').trim();
        const from = String((state.centre && state.centre.email) || '').trim();
        // Said before the share sheet opens, not after: the press leaves for
        // WhatsApp, and a sentence drawn while the page is on its way out is a
        // sentence nobody reads. The email half cannot go without a centre
        // address, and he hears it while the ticket screen is still in front of
        // him.
        if (!from) say(t('الإيميل ما اتبعتش — مفيش إيميل للسنتر. ضيفه في «بيانات السنتر». واتساب مفتوح.'), 'err');
        // The letter ends with the centre's name and the address the guest can
        // answer, and nothing else: no street, no postcode, no placeholder
        // standing in for one. WhatsApp gets the message on its own, without
        // the footer, because it is a chat and not a letter.
        const centreName = String((state.centre && state.centre.name) || '').trim();
        // The ticket itself travels with the letter: the words already written
        // say the ticket is in the picture, and in an email that is only true if
        // the picture is on it. If the picture cannot be built there is nothing
        // to attach, and a letter pointing at nothing is worse than no letter,
        // so the email is skipped and the line under the button says it did not
        // go.
            // What the server said, in his words: a manager cannot act on «it did
            // not go».
            const mailFailLine = (res) => {
              const en = getLang() === 'en';
              const why = res && res.error;
              if (why === 'no-centre-email')
                return en
                  ? 'The email did not go — the centre has no email address. Set it in the centre details (بيانات السنتر). WhatsApp is open.'
                  : 'الإيميل ما اتبعتش — مفيش إيميل للسنتر. ضيفه في «بيانات السنتر». واتساب مفتوح.';
              if (why === 'sender not verified')
                return en
                  ? "The email did not go — the app's sending address is not cleared with the mail service yet. That is the app's side, not the centre's email, and the app owner clears it. WhatsApp is open."
                  : 'الإيميل ما اتبعتش — عنوان الإرسال بتاع التطبيق لسه ما اتظبطش عند خدمة الإيميل. ده مش إيميل السنتر، وبيتظبط من عند صاحب التطبيق. واتساب مفتوح.';
              if (why === 'already-sent')
                return en
                  ? 'The email was already sent a moment ago, so it was not sent again. WhatsApp is open.'
                  : 'الإيميل اتبعت خلاص من شوية، فمش هيتبعت تاني. واتساب مفتوح.';
              if (why === 'mail not configured')
                return en
                  ? "The email did not go — the mail service is not set up for the app at all, which the app owner fixes. WhatsApp is open."
                  : 'الإيميل ما اتبعتش — خدمة الإيميل مش متظبطة على التطبيق خالص، وده بيتظبط من عند صاحب التطبيق. واتساب مفتوح.';
              if (why === 'no-image')
                return en
                  ? 'The email did not go — the ticket picture could not be made. WhatsApp is open.'
                  : 'الإيميل ما اتبعتش — صورة التكت مطلعتش. واتساب مفتوح.';
              return en
                ? 'The email did not go — the server did not accept it. WhatsApp is open.'
                : 'الإيميل ما اتبعتش — السيرفر رفضه. واتساب مفتوح.';
            };
        const letter = (async () => {
          // Two different things go missing here and they need two different
          // sentences: no guest address means WhatsApp only, no centre address
          // means the letter cannot leave at all.
          if (!to) return { skipped: true };
          if (!from) return { error: 'no-centre-email' };
          let picture = null;
          try {
            const file = await ticketFile(bk, state.centre);
            picture = await blobToBase64(file.blob);
          } catch (e) {
            picture = null;
          }
          if (!picture) return { error: 'no-image' };
          const letter = mailLetter(bk, state.centre || {}, from);
          return mailGuest({
            to,
            booking: bk.id,
            replyTo: from,
            fromName: String((state.centre && state.centre.name) || '').trim(),
            subject: `${centreName || t('السنتر')} — ${t('تكت الحجز')} ${padSerial(bk.serial)}`,
            text: letter.text,
            html: letter.html,
            // The name here is the cid the letter points at, so the ticket shows
            // where the words say it is instead of sitting under the footer.
            attachment: { name: 'ticket.png', content: picture },
          });
        })();
        letter
          .then((res) => {
            if (res && res.ok) {
              clearMailBroken();
              say(t('الإيميل اتبعت على العميل — وواتساب مفتوح. التكت لسه ما اتبعتش من واتساب.'), 'ok');
            // The same shape as the centre's own line, so the two read as a
            // pair: the missing thing first, then where the ticket goes
            // instead. A seller who hears nothing walks away believing the
            // guest has his ticket.
            } else if (res && res.skipped) say(t('مفيش إيميل للسائح — التكت هيروح واتساب بس'), 'warn');
            else {
              // The two answers that are the app's own side are remembered, so
              // the next ticket says it before the tap instead of after it.
              const why = res && res.error;
              if (why === 'sender not verified' || why === 'mail not configured') setMailBroken(why);
              say(mailFailLine(res), 'err');
            }
          })
          .catch(() => say(mailFailLine(null), 'err'))
          .finally(finished);
        try {
          // A guest with a number gets the message in his own chat, not a share
          // sheet he has to pick a contact from. WhatsApp takes text and a link
          // and not a picture on that route, so the ticket travels as its page
          // and the words say so.
          if (digits) {
            const url = await guestPageUrl(bk);
            const text = whatsappMessage(bk, state.centre || {}, url);
            const link = waComposeLink(digits, text);
            const win = window.open(link, '_blank');
            if (!win) location.href = link;
            await lockSerial(bk, 'sent');
            toast(url ? t('واتساب فتح على محادثة الضيف — الرسالة فيها لينك التكت') : t('واتساب فتح على محادثة الضيف — من غير لينك'), url ? 'ok' : 'warn');
            return;
          }
          const pic = await ticketFile(bk, state.centre);
          // No number on the ticket: the phone's own share sheet is the only
          // route that can send the picture itself, so it is used here.
          const res = await shareTicket(bk, state.centre, { caption });
          if (res === 'shared') {
            await lockSerial(bk, 'sent');
            toast('التكت اتبعت كصورة', 'ok');
            return;
          }
          if (res === 'cancelled') {
            toast('اتلغى الإرسال — مفيش حاجة اتبعتت');
            return;
          }
          // The phone cannot share a file (a desktop browser, an old WebView):
          // the picture is saved and WhatsApp opens on the guest's chat with
          // the words, and he attaches the file it just saved. shareTicket has
          // already written that file on this path, so it is not written twice.
          const saved = res && res.how === 'saved' ? true : saveTicketFile(pic);
          if (digits) {
            const link = waComposeLink(digits, caption);
            const win = window.open(link, '_blank');
            if (!win) location.href = link;
            toast(saved ? 'الصورة اتحفظت — ارفقها من واتساب' : 'افتح واتساب وارفق الصورة', saved ? 'ok' : 'warn');
          } else {
            toast('اتنزّلت صورة التكت — ابعتها من واتساب', 'ok');
          }
        } catch (e) {
          toast('مقدرتش أجهز صورة التكت', 'err');
        } finally {
          finished();
        }
      };
    const ppOk = $('#pp-ok');
    if (ppOk)
      ppOk.onclick = async () => {
        await patchBk(bk.id, { ppCheckedAt: new Date().toISOString() });
        await logEvent('راجع رقم جواز السفر من جواز السفر', { kind: 'booking', targetId: bk.id });
        await reload();
        syncNow();
        toast(t('اتسجل إنك راجعت الرقم'));
        renderBooking(bk.id);
      };
    const pt = $('#print-ticket');
    if (pt)
      pt.onclick = async () => {
        const c = bk.check || null;
        const doubtful = c && (c.docNumber === false || c.composite === false);
        if (doubtful && !bk.ppCheckedAt) return toast(t('راجع رقم جواز السفر الأول — التكت مش هيطلع برقم مش متأكد منه'), 'err');
        // A diving booking prints the dive ticket DT-01: two copies on one
        // sheet, the guest's and the office's. A snorkel booking keeps the
        // sheet it always had.
        await lockSerial(bk, 'printed');
        if (!bk.snorkelOnly) {
          printDiveTicket({ centre: state.centre, b: bk, currency: currency(), lang: 'en' });
          logFormPrint('DT-01', { date: bk.tripDate, boatName: bk.boatName, tripName: bk.tripName, count: 1 });
          return;
        }
        printTicketPlaceholder({ centre: state.centre, b: bk, currency: currency(), lang: 'en' });
      };
    const pds = $('#print-ds');
    if (pds)
      pds.onclick = () => {
        printDailyBoatSheet({ centre: state.centre, date: bk.tripDate, groups: dayGroups(bk.tripDate), currency: currency(), lang: 'en' });
        logFormPrint('DS-01', { date: bk.tripDate, boatName: '', tripName: '', count: visibleBookings().filter((b) => b.tripDate === bk.tripDate).length });
      };
    const pbl = $('#print-bl');
    if (pbl)
      pbl.onclick = async () => {
        const setup = await tripSetupFor(bk.tripDate, bk.boatName, bk.tripName);
        printBoatList({ centre: state.centre, date: bk.tripDate, boatName: bk.boatName, tripName: bk.tripName, setup, rows: boatRows(sameTrip(bk)) });
        logFormPrint('BL-01', { date: bk.tripDate, boatName: bk.boatName, tripName: bk.tripName, count: sameTrip(bk).length });
      };
  };
  paint(docTab);

  $('#doc-tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (!t) return;
    docTab = t.dataset.tab;
    for (const b of $$('#doc-tabs .seg-item')) b.classList.toggle('on', b === t);
    paint(t.dataset.tab);
  });

  for (const btn of document.querySelectorAll('[data-guest-pax]')) {
    btn.onclick = async () => {
      const i = Number(btn.dataset.guestPax);
      const gs = guestList(bk);
      const nowChild = !(gs[i] && gs[i].paxType === 'child');
      const who = guestName(gs[i]) || '—';
      // The party changed, so the trip's sum changed with it: a ticket priced by
      // the app is re-priced, and a price the seller typed stays exactly as he
      // left it.
      const reprice = (next) => {
        if (!bk.priceAuto || bk.priceAdult == null) return {};
        const split = partySplit(next);
        const total = Math.round((split.adults * bk.priceAdult + split.children * (bk.priceChild == null ? bk.priceAdult : bk.priceChild)) * 100) / 100;
        return { price: total };
      };
      if (i === 0) {
        const next = { ...bk, paxType: nowChild ? 'child' : 'adult' };
        await patchBk(bk.id, { paxType: next.paxType, ...reprice(next) });
      } else {
        const extra = (bk.guests || []).map((g) => ({ ...g }));
        const at = extra[i - 1];
        if (!at) return;
        at.paxType = nowChild ? 'child' : 'adult';
        const next = { ...bk, guests: extra };
        await patchBk(bk.id, { guests: extra, ...reprice(next) });
      }
      await logEvent(`${who} بقى ${nowChild ? 'طفل' : 'كبير'} على تكت ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      renderBooking(bk.id);
    };
  }

  for (const btn of document.querySelectorAll('[data-drop-guest]')) {
    btn.onclick = async () => {
      const i = Number(btn.dataset.dropGuest);
      const list = guestList(bk);
      if (list.length < 2 || !list[i]) return;
      const who = guestName(list[i]) || '—';
      const go = await askOk({ title: 'تشيل ضيف', body: `${who} — السعر والمدفوع مش هيتغيروا.`, ok: 'أيوه، شيله' });
      if (!go) return;
      const rest = list.filter((_, n) => n !== i);
      // Whoever is left first takes over the booking's own name fields, so the
      // ticket, the list and the boat sheet all still read the same person.
      const first = rest[0];
      await store.patch(
        'booking',
        bk.id,
        {
          firstName: first.firstName || '',
          lastName: first.lastName || '',
          dob: first.dob || '',
          sex: first.sex || '',
          nationality: first.nationality || '',
          passportNumber: first.passportNumber || '',
          issuingCountry: first.issuingCountry || '',
          passportExpiry: first.passportExpiry || '',
          noPassport: !!first.noPassport,
          mrzRaw: first.mrzRaw || '',
          mrzDigits: first.mrzDigits == null ? null : first.mrzDigits,
          check: first.check || null,
          namesVerified: !!first.namesVerified,
          boardedAt: first.boardedAt || null,
          guests: rest.slice(1),
          pax: rest.length,
        },
      );
      await logEvent(`شال ${who} من تكت ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast(`${who} اتشال من التكت`);
      renderBooking(bk.id);
    };
  }
  // A cancellation is recorded, never erased: the row stays with who cancelled
  // it and when, and its money leaves the day's totals.
  const cancelBooking = async (by, ask) => {
    const a = ask || {};
    if (roleInDoubt()) {
      toast(t('الدور لسه مش متأكد على السيرفر — استنى المزامنة تظبطه قبل ما تلغي'), 'err');
      return false;
    }
    // Every way out of this returns a verdict: true when the ticket is really
    // cancelled, false when it is not. The caller used to be told nothing, so a
    // refused write and a cancelled ticket looked the same on the screen.
    if (await licenceLock('الإلغاء مقفول')) return false;
    if (isPastBooking(bk)) {
      toast(t('التكت ده فات — الإلغاء مقفول'), 'err');
      return false;
    }
    // A day that is already closed is the record of that moment: the cancel can
    // still happen, but it is written as its own marked line under that day and
    // the saved close is never touched. While MONEY_RULES.cancelAfterClose is
    // 'manager', a seller or the assistant cannot do it at all.
    const closedDay = dayClosedFor(bk.tripDate, bk.sellerId);
    const afterClose = closedDay.length > 0;
    if (afterClose && MONEY_RULES.cancelAfterClose === 'manager' && !isManager()) {
      toast(t('اليوم ده مقفول — المدير بس اللي يعدّل فيه'), 'err');
      return false;
    }
    if (afterClose) {
      const closedAt = closedDay.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
      const goOn = await askOk({
        title: 'اليوم ده مقفول',
        body: `اليوم ${arabicDateLong(String(bk.tripDate || '').slice(0, 10))} اتقفل ${closedAt.allSellers ? 'لكل البائعين' : 'من ' + (closedAt.sellerName || '')} — التقفيل المحفوظ مش هيتغير، والإلغاء هيتكتب تحته بعلامة «بعد التقفيل»: السريل، والمبلغ، والساعة، واسمك.`,
        ok: 'كمّل — هيتسجل بعد التقفيل',
      });
      if (!goOn) return false;
    }
    // Cancelling a ticket that has money on it is also a money decision: the
    // guest either gets it back, or the centre keeps it. Leaving it unrecorded
    // took the money off every piece of paper — the ticket left the day sheet,
    // the collected total skipped it, and the cash in the drawer no longer had
    // a line saying where it went.
    const paid = Math.round(Number(bk.amountPaid || 0) * 100) / 100;
    const cur = bk.currency || currency();
    let moneyKind = '';
    let movedTo = '';
    // The way the money went back lives here, beside the kind and the serial:
    // `answer` is scoped to the question block below, and reading it after that
    // block threw a ReferenceError that lost the refund row while the
    // cancellation itself still saved.
    let refundMethod = '';
    if (paid > 0 && a.kind) {
      // The sheet that asked for the reason asked for the money in the same
      // breath, so there is nothing left to ask here.
      moneyKind = a.kind;
      movedTo = a.movedTo || '';
      refundMethod = a.method || '';
    } else if (paid > 0) {
      const answer = await askCancelMoney(paid, cur);
      moneyKind = (answer && answer.kind) || '';
      movedTo = (answer && answer.movedTo) || '';
      refundMethod = (answer && answer.method) || '';
      if (!moneyKind) {
        // He backed out: nothing is cancelled, and he is told so. A silent
        // return left him looking at a live ticket wondering whether it worked.
        toast(t('الإلغاء ماتمّش — التكت زي ما هو'), 'err');
        return false;
      }
    }
    state.moneyWrite = true;
    state.moneyPending = true;
    let savedId = null;
    try {
      savedId = await patchBk(bk.id, {
        cancelled: {
          at: stampLocal(),
          byId: by.id,
          byName: by.name,
          reasonCode: a.reasonCode || '',
          reasonLabel: a.reasonLabel || '',
          reason: a.reason || '',
          money: moneyKind,
          moneyAmount: moneyKind ? paid : 0,
          moneyCurrency: cur,
          movedTo: moneyKind === 'credited' ? movedTo : '',
        },
        cancelAsk: null,
      });
      // The guest's page keeps its link and loses the guest.
      if (QR_LINKS && bk.qrToken) publishGuestTicket(bk.qrToken, { cancelled: true, centreName: (state.centre && state.centre.name) || '', serial: bk.serial || '' }).catch(() => null);
      if (moneyKind === 'refunded' && paid > 0) {
        // A refund is money going out, and the ledger is append-only: a negative
        // payment row is the honest record of it. Nothing is edited away.
        await store.put('payment', {
          id: uid(),
          bookingId: bk.id,
          serial: bk.serial || '',
          amount: -paid,
          currency: cur,
          at: new Date().toISOString(),
          byId: by.id,
          byName: by.name,
          day: todayISO(),
          refund: true,
          method: refundMethod,
        });
        await logEvent(`${t('رجّع')} ${money(paid, cur)} ${t('للضيف — إلغاء')} ${logWho(bk)}`, { kind: 'booking', targetId: bk.id, refunded: paid });
      }
    } finally {
      state.moneyWrite = false;
      // A write that failed must not leave the figures hidden for ever: if the
      // reload below never comes, the screen draws itself again on its own.
      setTimeout(() => {
        state.moneyPending = false;
      }, 6000);
    }
    // The write itself is the cancellation. A patch the one gate refused — a
    // read-only licence, a record this phone no longer holds — leaves the
    // ticket exactly as it was, and saying «اتلغى» over it is the screen lying.
    if (!savedId) {
      toast(t('الإلغاء ما اتسجلش — التكت زي ما هو. جرّب تاني'), 'err');
      state.moneyPending = false;
      return false;
    }
    await logEvent(
      `${t('لغى حجز')} ${logWho(bk)}${reasonText(a) ? ` — ${reasonText(a)}` : ''}${
        paid > 0 ? ` · ${t('الفلوس:')} ${moneyWord(moneyKind)}${movedTo ? ' — ' + movedTo : ''}` : ''
      }`,
      { kind: 'booking', targetId: bk.id },
    );
    // The day's own record of what changed after it was closed. It sits under
    // that day and never inside the saved close: the close stays the number it
    // was signed with, and the drawer and the log still add up together.
    if (afterClose) {
      const acc = state.account || {};
      await logEvent(
        `بعد التقفيل: ${moneyKind === 'refunded' && paid > 0 ? 'إلغاء ومرتجع' : 'إلغاء'} تكت ${bk.serial || ''} · ${money(paid, cur)} · ${acc.name || ''} · ${fmtTime(stampLocal())}`,
        { kind: 'afterclose', targetId: String(bk.tripDate || '').slice(0, 10), serial: bk.serial || '', amount: paid, currency: cur },
      );
    }
    await reload();
    // The write is in, but the phone's copy is not the whole story yet: the sync
    // that follows pulls the server's rows, and until that lands the screen can
    // be looking at a half-set — a refund here, its ticket there. So the figures
    // stay hidden until a sync comes back clean (or the wait runs out), and then
    // the screen draws itself. A number he can hand over is worth a few seconds.
    state.moneyPending = true;
    clearTimeout(state.moneyPendingTimer);
    state.moneyPendingTimer = setTimeout(() => {
      state.moneyPending = false;
      repaintNow();
    }, 20000);
    syncNow();
    toast('اتلغى');
    renderBooking(bk.id);
    return true;
  };
  const askCancel = $('#ask-cancel');
  if (askCancel)
    askCancel.onclick = async () => {
      if (!mayCancelBooking(bk)) {
        toast(t('التكت ده فات — الإلغاء مقفول'), 'err');
        return;
      }
      // A guest who is already on the boat is not a ticket to be quietly removed:
      // the boarding mark is the one fact that says he is on the water. It was
      // never consulted, so a boarded guest could be cancelled with no warning
      // and vanish from the live list while he stood on the deck.
      const aboard = boardedOn(bk);
      if (aboard) {
        const ok = await askOk({
          title: t('الضيف ده على المركب'),
          body: t('اتسجل صعود {} من {} على المركب. لو ألغيته هيتشال من قايمة الصعود والورق. متأكد؟').replace('{}', String(aboard)).replace('{}', String(partySize(bk))),
          ok: t('ألغيه برضه'),
        });
        if (!ok) return;
      }
      cancelReasonSheet(async (ask) => {
        await patchBk(bk.id, {
          cancelAsk: {
            at: stampLocal(),
            byId: state.account.id,
            byName: state.account.name,
            reasonCode: ask.reasonCode,
            reasonLabel: ask.reasonLabel,
            reason: ask.reason,
          },
        });
        await logEvent(`${t('طلب إلغاء حجز')} ${logWho(bk)}${reasonText(ask) ? ` — ${reasonText(ask)}` : ''}`, { kind: 'booking', targetId: bk.id, reasonCode: ask.reasonCode || '' });
        await reload();
        syncNow();
        toast('الطلب اتبعت للمدير');
        renderBooking(bk.id);
      });
    };
  const noShowBtn = $('#noshow-btn');
  if (noShowBtn)
    noShowBtn.onclick = async () => {
      if (await licenceLock(t('التعديل مقفول'))) return;
      const go = await askOk({ title: t('الضيف مجاش'), body: `${bk.firstName || ''} ${bk.lastName || ''}`, ok: t('اتسجل إنه مجاش') });
      if (!go) return;
      await patchBk(bk.id, {
        noShow: { at: stampLocal(), byId: state.account.id, byName: state.account.name },
      });
      await logEvent(`سجّل إن ${logWho(bk)} مجاش`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast(t('اتسجل إنه مجاش'));
      renderBooking(bk.id);
    };
  const noShowUndo = $('#noshow-undo');
  if (noShowUndo)
    noShowUndo.onclick = async () => {
      if (!isManager()) return;
      if (await licenceLock(t('التعديل مقفول'))) return;
      await patchBk(bk.id, { noShow: null });
      await logEvent(`شال علامة «مجاش» عن ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast(t('اتشال'));
      renderBooking(bk.id);
    };
  const cancelOk = $('#cancel-ok');
  if (cancelOk) cancelOk.onclick = async () => {
    if (!isManager()) return;
    await cancelBooking(state.account, bk.cancelAsk || {});
  };
  const priceOk = $('#price-ok');
  if (priceOk)
    priceOk.onclick = async () => {
      if (!isManager() || !bk.priceAsk) return;
      if (await licenceLock('الموافقة على السعر مقفولة')) return;
      const ask = bk.priceAsk;
      const before = Number(bk.price || 0);
      const paidBefore = Number(bk.amountPaid || 0);
      const patch = { price: ask.price, priceAsk: null, priceAuto: false };
      // The money has to balance on every screen: a ticket that took in more
      // than its new price holds the difference for the guest, so the ticket,
      // the day close and the Excel all say the same number once it goes back.
      const back = Math.max(0, Math.round((paidBefore - Number(ask.price || 0)) * 100) / 100);
      // What was taken is not rewritten. amountPaid is what the desk took when
      // the ticket was written; every collection and every refund after that is
      // its own row on the ledger, and the ticket's paid is the two added
      // together at load. Writing the new price into amountPaid here put the
      // earlier collections on the ticket a second time: a ticket with a
      // collection that was cut to a lower price read paid 70 against a price of
      // 50, with a balance of minus 20, and the day's drawer carried the 20
      // twice. The difference leaves as a refund row instead, which is what it
      // is: money going back to the guest.
      await patchBk(bk.id, patch);
      if (back > 0) {
        await store.put('payment', {
          id: uid(),
          bookingId: bk.id,
          serial: bk.serial || '',
          amount: -back,
          currency: bk.currency || currency(),
          at: new Date().toISOString(),
          byId: state.account.id,
          byName: state.account.name,
          day: todayISO(),
          refund: true,
        });
      }
      await logEvent(
        `وافق على سعر ${money(ask.price, bk.currency)} في تكت ${logWho(bk)} — كان ${money(before, bk.currency)}${
          back > 0 ? ` · يرجع للضيف ${money(back, bk.currency)}` : ''
        }`,
        { kind: 'booking', targetId: bk.id },
      );
      await reload();
      syncNow();
      toast(back > 0 ? `اتوافق على السعر — رجّع ${money(back, bk.currency)} للضيف` : 'اتوافق على السعر');
      renderBooking(bk.id);
    };
  const priceNo = $('#price-no');
  if (priceNo)
    priceNo.onclick = async () => {
      if (!isManager()) return;
      await patchBk(bk.id, { priceAsk: null });
      await logEvent(`رفض طلب تعديل السعر في تكت ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast('اترفض الطلب');
      renderBooking(bk.id);
    };
  const cancelNo = $('#cancel-no');
  if (cancelNo)
    cancelNo.onclick = async () => {
      if (!isManager()) return;
      await patchBk(bk.id, { cancelAsk: null });
      await logEvent(`رفض طلب إلغاء حجز ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
      await reload();
      syncNow();
      toast('اترفض');
      renderBooking(bk.id);
    };
  const editBtn = $('#edit-btn');
  if (editBtn)
    editBtn.onclick = () => {
      if (!isManager()) return;
      location.hash = `#/edit/${bk.id}`;
    };
  const del = $('#del-btn');
  if (del)
    del.onclick = async () => {
      if (!isManager()) return toast('الإلغاء محتاج موافقة المدير', 'err');
      // A ticket whose date has gone by cannot be cancelled, and asking «متأكد؟»
      // and then doing nothing is how the screen lied: the confirmation showed,
      // he pressed yes, and the ticket stayed live with no line in the log. The
      // refusal comes first, in words, before anything asks him to confirm.
      if (isPastBooking(bk)) return toast(t('التكت ده فات — الإلغاء مقفول'), 'err');
      if (await licenceLock('الإلغاء مقفول')) return;
      // A guest already on the boat is not a ticket to be quietly removed. This
      // is the button the ticket screen actually carries — the guard was put on
      // the other cancel button and never fired here, so a boarded guest went
      // straight to «ملغي» with nothing between.
      const aboard = boardedOn(bk);
      if (aboard) {
        const ok = await askOk({
          title: t('الضيف ده على المركب'),
          body: t('اتسجل صعود {} من {} على المركب. لو ألغيته هيتشال من قايمة الصعود والورق. متأكد؟')
            .replace('{}', String(aboard))
            .replace('{}', String(partySize(bk))),
          ok: t('ألغيه برضه'),
        });
        if (!ok) return;
      }
      // Why and where the money went, on one sheet. The confirm dialog in front
      // of it asked «متأكد؟» about a ticket he had just opened on purpose.
      const ask = await cancelOneSheet(bk);
      if (!ask) return toast(t('الإلغاء ماتمّش — التكت زي ما هو'), 'err');
      // A tap that ends in silence is the worst answer the screen can give: the
      // audit pressed yes twice and could not tell whether anything happened. If
      // anything in here throws, he is told, and the reason is kept in the log
      // rather than dying inside an unhandled promise.
      try {
        const cancelled = await cancelBooking(state.account, ask);
        // Nothing moves off this screen unless the record really changed: a
        // cancel that did not save says why on the ticket, where he is standing.
        if (!cancelled) return;
        await reload();
        syncNow();
        location.hash = '#/list';
      } catch (e) {
        console.error('cancel failed', e);
        toast(t('الإلغاء وقف — جرّب تاني'), 'err');
      }
    };
}

// Who booked and did not turn up: one line per missed trip, newest first. No
// count — he asked for the record, not the tally.

function kv(k, v, ltr) {
  return `<div class="kv-row"><span>${esc(k)}</span><b class="${ltr ? 'ltr' : ''}" dir="auto">${esc(v || '—')}</b></div>`;
}

// --- editing a saved ticket ----------------------------------------------
//
// The manager alone changes a ticket that already exists: the trip it sits on
// and the guest it names. The serial, the price, what was paid and every line
// already in the ticket's history stay exactly as they are, and the change
// becomes one more line in that history with his name and the time.
//
// Only the fields he actually touched are written, through store.patch. A whole
// record written back from a screen drawn before somebody else's payment is how
// a ticket lost money before, and this screen has the same problem to avoid.
const EDIT_LABELS = {
  tripDate: 'التاريخ',
  boatName: 'المركب',
  tripName: 'الرحلة',
  firstName: 'الاسم الأول',
  lastName: 'اسم العائلة',
  dob: 'تاريخ الميلاد',
  nationality: 'الجنسية',
  sex: 'الجنس',
  passportNumber: 'رقم جواز السفر',
  hotel: 'الفندق',
  room: 'الغرفة',
  snorkelOnly: 'غوص ولا سنوركل',
  price: 'السعر',
};

// The value written the way he reads it on the ticket, so a history line shows
// what it was and what it became instead of two raw codes.
function editText(key, v) {
  if (key === 'tripDate' || key === 'dob') return fmtDate(v) || '—';
  if (key === 'price') return money(Number(v || 0), 'EUR');
  if (key === 'snorkelOnly') return v ? 'سنوركل' : 'غوص';
  if (key === 'sex') return v === 'F' ? 'أنثى' : v === 'M' ? 'ذكر' : '—';
  return String(v == null ? '' : v).trim() || '—';
}

// A booking may name a boat, a trip or a hotel that has since left the list.
// The value it already holds goes back on top, so opening this screen and
// saving it untouched can never rewrite the ticket with somebody else's boat.
function optionsWith(type, current) {
  const names = itemsOf(type).map((l) => l.name).filter(Boolean);
  const cur = String(current || '').trim();
  if (cur && !names.includes(cur)) names.unshift(cur);
  return names.map((n) => [n, n]);
}

const EDIT_LABEL = {
  tripDate: 'التاريخ',
  boatName: 'المركب',
  tripName: 'الرحلة',
  firstName: 'الاسم الأول',
  lastName: 'اسم العائلة',
  dob: 'تاريخ الميلاد',
  nationality: 'الجنسية',
  sex: 'النوع',
  passportNumber: 'جواز السفر',
  hotel: 'الفندق',
  room: 'الغرفة',
  snorkelOnly: 'سنوركل',
  price: 'السعر',
};

// Two phones can hold the same ticket. Before a change is written, the record is
// read again: if a field this screen did not touch has moved since it was drawn,
// the person is shown what moved and decides. Nothing is overwritten in silence,
// and the value that was there stays in the log either way.
function askConflict(lines) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(`<h2 class="section">حد تاني عدّل التكت</h2>
      <div class="card form">
        <p class="hint">التكت ده اتغيّر بعد ما فتحته:</p>
        <ul class="conflict-list">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <p class="hint">لو حفظت، نسختك هي اللي تاخد الكلمة، والقيمة القديمة تفضل في السجل.</p>
        <button class="primary" id="cf-save" type="button">احفظ نسختي</button>
        <button class="ghost" id="cf-back" type="button">سيبه وأرجع</button>
      </div>`,
      { onClose: () => { if (!answered) resolve(false); } });
    const pick = (v) => { answered = true; s.close(); resolve(v); };
    s.el.querySelector('#cf-save').onclick = () => pick(true);
    s.el.querySelector('#cf-back').onclick = () => pick(false);
  });
}

function renderEditBooking(id) {
  // The screen refuses a seller even if he reaches the address himself.
  if (!isManager()) return goHome();
  const bk = state.bookings.find((x) => x.id === id);
  if (!bk) {
    return page(`<div class="empty">${esc(t('الحجز مش موجود'))}</div>`, { active: 'list', back: '#/list' });
  }
  if (bk.cancelled) {
    return page(`<div class="card"><div class="empty">${esc(t('الحجز ملغي — مش بيتعدل'))}</div></div>`, {
      active: '',
      back: `#/booking/${bk.id}`,
    });
  }
  let mode = bk.snorkelOnly ? 'snorkel' : 'dive';
  const due = Math.max(0, Math.round((Number(bk.price || 0) - Number(bk.amountPaid || 0)) * 100) / 100);
  page(
    `<h2 class="section">${esc(t('تعديل التكت'))} <span class="serial-line" dir="ltr">${esc(bk.serial || '')}</span></h2>
    <form id="edit-form" class="form" novalidate>
      <div class="card">
        <div class="field-grid">
          ${dateField('tripDate', 'التاريخ', bk.tripDate, { required: true })}
          ${selectField('boatName', 'المركب', bk.boatName, optionsWith('boat', bk.boatName))}
          ${selectField('tripName', 'الرحلة', bk.tripName, optionsWith('trip', bk.tripName))}
          <div class="span2"><div class="kv">${kv('وقت الرحلة', timeText(bk.tripTime, bk.slot) || '—')}</div></div>
        </div>
        <p class="hint">${esc(t('المرشدين والمواقع بيتحددوا في ورقة الرسابشن.'))}</p>
        <button type="button" class="link" id="edit-sheets">${esc(t('افتح ورقة الرسابشن'))}</button>
      </div>
      <h2 class="section">${esc(t('بيانات الضيف'))}</h2>
      <div class="card">
        <div class="field-grid">
          ${textField('firstName', 'الاسم الأول', bk.firstName, { required: true })}
          ${textField('lastName', 'اسم العائلة', bk.lastName, { required: true })}
          ${dateField('dob', 'تاريخ الميلاد', bk.dob)}
          <div class="field-block"><span class="lbl-row">${esc(t('الجنسية'))}</span>${countryControl({ name: 'nationality', value: bk.nationality })}</div>
          ${selectField('sex', 'الجنس', bk.sex, [['', '—'], ['M', 'ذكر'], ['F', 'أنثى']])}
          ${textField('passportNumber', 'رقم جواز السفر', bk.passportNumber, { ltr: true })}
          ${selectField('hotel', 'الفندق', bk.hotel, optionsWith('hotel', bk.hotel), { span2: true })}
          ${textField('room', 'رقم الغرفة', bk.room)}
          <div class="field-block span2"><span class="lbl-row">${esc(t('غوص ولا سنوركل'))}</span>
            <div class="seg s2" id="edit-mode">
              <button type="button" class="seg-item${mode === 'dive' ? ' on' : ''}" data-mode="dive">${esc(t('غوص'))}</button>
              <button type="button" class="seg-item${mode === 'snorkel' ? ' on' : ''}" data-mode="snorkel">${esc(t('سنوركل'))}</button>
            </div>
          </div>
        </div>
        ${
          bk.noPassport
            ? `<div class="warn">${esc(t('الضيف ده محجوز من غير جواز سفر — لو كتبت رقم جواز سفر هنا، التكت هيبقى معاه جواز سفر.'))}</div>`
            : ''
        }
      </div>
      <h2 class="section">${esc(t('الفلوس'))}</h2>
      <div class="card">
        <div class="field-grid">
          ${textField('price', 'السعر', bk.price, { type: 'number', step: '0.01', min: 0, max: MAX_TICKET_MONEY, required: true })}
          ${readMoneyField('paid-shown', t('المدفوع'), money(bk.amountPaid, bk.currency))}
          ${readMoneyField('edit-due', t('الباقي'), money(due, bk.currency))}
        </div>
        <p class="hint">${esc(t('السعر بيتغير من هنا، والتغيير بيتسجل في سجل الحركة باسمك وبالقيمة القديمة. المدفوع بيتغير من زرار التحصيل في التكت.'))}</p>
      </div>
      <button class="primary" type="submit">${esc(t('احفظ التعديل'))}</button>
      <button class="ghost" type="button" id="edit-back">${esc(t('رجوع'))}</button>
    </form>`,
    { active: '', back: `#/booking/${bk.id}` },
  );

  bindDates($('#edit-form'));
  bindCountryControls($('#edit-form'));
  // The balance is the number a price change moves, so it moves with the field
  // instead of waiting for the save to tell him what he did.
  const priceEl = $('#edit-form [name="price"]');
  const dueEl = $('#edit-due');
  if (priceEl && dueEl)
    priceEl.addEventListener('input', () => {
      const p = readNumber(priceEl.value);
      const left = Math.max(0, Math.round(((Number.isFinite(p) ? p : 0) - Number(bk.amountPaid || 0)) * 100) / 100);
      dueEl.value = money(left, bk.currency);
    });
  const seg = $('#edit-mode');
  for (const b of seg.querySelectorAll('[data-mode]')) {
    b.onclick = () => {
      mode = b.dataset.mode;
      for (const x of seg.querySelectorAll('[data-mode]')) x.classList.toggle('on', x === b);
    };
  }
  $('#edit-sheets').onclick = () => {
    location.hash = '#/sheets';
  };
  $('#edit-back').onclick = () => {
    location.hash = `#/booking/${bk.id}`;
  };

  const form = $('#edit-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isManager()) return goHome();
    if (await licenceLock('التعديل مقفول')) return;
    const v = Object.fromEntries(new FormData(form).entries());
    const next = {
      tripDate: String(v.tripDate || '').trim(),
      boatName: String(v.boatName || '').trim(),
      tripName: String(v.tripName || '').trim(),
      firstName: String(v.firstName || '').trim(),
      lastName: String(v.lastName || '').trim(),
      dob: String(v.dob || '').trim(),
      nationality: iso3(v.nationality),
      sex: String(v.sex || '').trim(),
      passportNumber: String(v.passportNumber || '').trim(),
      hotel: String(v.hotel || '').trim(),
      room: String(v.room || '').trim(),
      snorkelOnly: mode === 'snorkel',
      // A price is money: it goes through the same change list as every other
      // field, so the history line says who changed it and what it was.
      price: Math.round(readNumber(v.price) * 100) / 100,
    };
    if (!Number.isFinite(next.price) || String(v.price || '').trim() === '') return toast(t('اكتب السعر'), 'err');
    next.price = Math.max(0, Math.min(MAX_TICKET_MONEY, next.price));
    // Money already taken cannot be made bigger than the ticket by a price
    // edit: a balance of minus something is not a balance, and it flows into
    // every total that adds one up. The edit is refused and the overpayment is
    // named, so the money is refunded first and the price corrected after.
    const alreadyPaid = Math.round(Number(bk.amountPaid || 0) * 100) / 100;
    if (next.price < alreadyPaid - 0.004) {
      const over = Math.round((alreadyPaid - next.price) * 100) / 100;
      return toast(
        `${t('السعر أقل من المدفوع')} — ${t('اتحصّل')} ${money(alreadyPaid, bk.currency)} · ${t('زيادة')} ${money(over, bk.currency)} — ${t('رجّع الزيادة الأول أو سيب السعر زي ما هو.')}`,
        'err',
      );
    }
    if (!next.tripDate) return toast(t('اختار التاريخ'), 'err');
    if (!next.boatName || !next.tripName) return toast(t('المركب والرحلة مطلوبين'), 'err');
    if (!next.firstName && !next.lastName) return toast(t('الاسم مطلوب'), 'err');
    const changes = {};
    for (const key of Object.keys(next)) {
      if (key === 'price') {
        const before = Math.round(Number(bk.price || 0) * 100) / 100;
        if (before !== next.price) changes.price = next.price;
        continue;
      }
      const before = key === 'snorkelOnly' ? !!bk.snorkelOnly : String(bk[key] == null ? '' : bk[key]).trim();
      if (before !== next[key]) changes[key] = next[key];
    }
    // A ticket booked without a passport that has one now stops being a
    // no-passport ticket, so nothing downstream keeps marking it as one.
    if (bk.noPassport && next.passportNumber) changes.noPassport = false;
    const fresh = await store.get(bk.id).catch(() => null);
    if (fresh) {
      const val = (o, k) => String(o && o[k] == null ? '' : o && o[k]).trim();
      const moved = Object.keys(next)
        .filter((k) => val(fresh, k) !== val(bk, k))
        // What this screen is about to write anyway is not a surprise to him;
        // what changed under him, and what he is about to write over it, is.
        .filter((k) => !(k in changes) || val(fresh, k) !== val(next, k))
        .map((k) => {
          const line = `${EDIT_LABEL[k] || k}: ${val(bk, k) || '—'} ← ${val(fresh, k) || '—'}`;
          return k in changes ? `${line} (انت كاتب ${val(next, k) || '—'})` : line;
        });
      if (moved.length) {
        const goOn = await askConflict(moved);
        if (!goOn) return;
      }
    }
    const keys = Object.keys(changes);
    if (!keys.length) {
      toast(t('مفيش تغيير'));
      return;
    }
    if (next.tripDate && next.tripDate < todayISO() && next.tripDate !== String(bk.tripDate || '')) {
      const past = await askPastDate(next.tripDate);
      if (!past) return;
    }
    const okToSave = await confirmDuplicates({
      date: next.tripDate,
      guests: [
        {
          firstName: next.firstName,
          lastName: next.lastName,
          passportNumber: next.passportNumber,
          noPassport: !!bk.noPassport && !next.passportNumber,
        },
      ],
      ignoreId: bk.id,
    });
    if (!okToSave) return;
    await patchBk(bk.id, changes);
    // A price moved on a day that is already closed: the close's own «الباقي»
    // moves with it, and the log has to say so. A cancel and a collection both
    // write a «بعد التقفيل» line; the price edit did not, so a closed day could
    // change its balance with no line saying who changed it.
    if (changes.price !== undefined) {
      const closedDay = String(bk.tripDate || '').slice(0, 10);
      const isClosed = (state.daycloses || []).some((r) => String(r.date || '').slice(0, 10) === closedDay);
      if (isClosed) {
        const before = Math.round(Number(bk.price || 0) * 100) / 100;
        const after = Math.round(Number(changes.price) * 100) / 100;
        await logEvent(
          `بعد التقفيل: سعر تكت ${logWho(bk)} اتغيّر ${money(before, bk.currency)} ← ${money(after, bk.currency)}`,
          { kind: 'afterclose', targetId: closedDay, serial: bk.serial || '', amount: Math.round((after - before) * 100) / 100, currency: bk.currency },
        );
      }
    }
    for (const key of keys) {
      if (key === 'noPassport') {
        await logEvent(`عدّل تكت ${logWho(bk)} — بقى معاه جواز سفر`, { kind: 'booking', targetId: bk.id });
      } else {
        await logEvent(
          `عدّل تكت ${logWho(bk)} — ${EDIT_LABELS[key]}: ${editText(key, bk[key])} ← ${editText(key, changes[key])}`,
          { kind: 'booking', targetId: bk.id },
        );
      }
    }
    await reload();
    syncNow();
    toast(t('اتحفظ التعديل'), 'ok');
    location.hash = `#/booking/${bk.id}`;
  });
}

// --- boat list (every role) -------------------------------------------

// The list screen's filters outlive a redraw. A sync tick redraws whatever
// screen is open, and a filter kept in a local variable was thrown away by that
// redraw — which is why «كل التواريخ» came back to the same empty day two
// seconds later, and why a picked date, trip or boat reset itself.
const listFilter = { date: '', allDates: false, owed: false, trip: '', boat: '' };

function renderList(arg, query) {
  const all = visibleBookings();
  // A cancellation request needs somewhere to land: the manager's home links
  // here with ?cancels=1 and sees only what is waiting for him.
  const onlyCancels = /cancels=1/.test(String(query || ''));
  // The same door for a price the seller asked for: the manager's home links
  // here with ?price=1 and sees only the tickets waiting on his answer.
  const onlyPrice = /price=1/.test(String(query || ''));
  // The filters are the centre's own boats and trips, not the names that happen
  // to be on today's bookings: a boat with nothing booked still shows.
  const trips = itemsOf('trip').map((i) => i.name);
  const boats = itemsOf('boat').map((i) => i.name);
  const pre = state.listPrefilter;
  state.listPrefilter = null;
  if (pre && pre.date) listFilter.date = pre.date;
  if (pre && pre.trip) listFilter.trip = pre.trip;
  if (pre && pre.boat) listFilter.boat = pre.boat;
  const startDate = listFilter.date || todayISO();

  page(
    `<h2 class="section">الحجوزات</h2>
    <div class="filters f-list">
      <span class="date-shell f-date-shell">
        <input type="date" id="f-date" value="${esc(startDate)}" aria-label="التاريخ">
        <span class="date-echo" dir="ltr">${esc(fmtDate(startDate))}</span>
      </span>
      <button class="chip-btn${listFilter.allDates ? ' on' : ''}" id="f-all" type="button">كل التواريخ</button>
      <button class="chip-btn" id="f-owed" type="button">${esc(t('اعرض اللي عليه باقي'))}</button>
      <select id="f-trip"><option value="">كل الرحلات</option>${trips
        .map((t) => `<option ${listFilter.trip === t ? 'selected' : ''}>${esc(t)}</option>`)
        .join('')}</select>
      <select id="f-boat"><option value="">كل المراكب</option>${boats
        .map((t) => `<option value="${esc(t)}" ${listFilter.boat === t ? 'selected' : ''}>${esc(boatPair(t))}</option>`)
        .join('')}</select>
    </div>
    <div id="sched-strip"></div>
    <div id="list-body"></div>`,
    { active: 'list', back: '#/home' },
  );

  // The list opens on today. A booking for another day is never lost, because
  // one tap shows every date, and the empty day says so with the same button.
  let allDates = listFilter.allDates;
  // Only the bookings that still owe money: the deposit question, answered by
  // the same two numbers the ticket prints.
  let onlyOwed = listFilter.owed;
  const paintStrip = (day) => {
    const box = $('#sched-strip');
    if (!box) return;
    const pickedTrip = (document.getElementById('f-trip') || {}).value || '';
    const entries = scheduleOn(day).filter((e) => !pickedTrip || e.tripName === pickedTrip);
    if (!entries.length) {
      box.innerHTML = '';
      return;
    }
    // This card is the day's schedule, not a description of the rows below it:
    // it says so, and it follows the trip filter when one is chosen.
    box.innerHTML = `<h2 class="section">${esc(t('رحلات اليوم المجدولة'))} — ${esc(fmtDate(day))}</h2>
      <p class="hint">${esc(t('＋ ضيف بيضيف ضيف على الرحلة دي.'))}</p>
      <div class="trip-card">${entries
        .map(
          (e) => `<div class="trip-row">
            <span class="trip-main">
              <span class="trip-name">${esc(e.tripName)}${e.isPrivate ? ' <span class="badge">برايفت</span>' : ''}</span>
              <span class="trip-boat">${esc(boatPair(e.boatName))} · ${esc(e.time || '')}${e.capacity ? ' · ' + esc(e.capacity) + ' ضيف' : ''}</span>
            </span>
            <span class="trip-meta"><button class="chip-btn" data-sched-add="${esc(e.id)}">＋ ضيف</button></span>
          </div>`,
        )
        .join('')}</div>`;
    $$('[data-sched-add]').forEach((b) => {
      b.onclick = () => {
        const e = state.schedule.find((x) => x.id === b.dataset.schedAdd);
        if (!e) return;
        state.schedulePick = { date: e.date, boatName: e.boatName, tripName: e.tripName, time: e.time };
        location.hash = '#/new';
      };
    });
  };

  const paint = () => {
    const date = allDates ? '' : $('#f-date').value;
    paintStrip(date || todayISO());
    const trip = $('#f-trip').value;
    const boat = $('#f-boat').value;
    const rows = all.filter(
      (b) =>
        (!onlyOwed || (!b.cancelled && Number(b.price || 0) - Number(b.amountPaid || 0) > 0)) &&
        (!onlyCancels || (b.cancelAsk && !b.cancelled)) &&
        (!onlyPrice || (b.priceAsk && !b.cancelled)) &&
        (onlyCancels || onlyPrice || !date || b.tripDate === date) &&
        (!trip || b.tripName === trip) &&
        (!boat || b.boatName === boat),
    );
    $('#list-body').innerHTML = `
      <div class="list-total">${esc(
        trip
          ? `${trip}${boat ? ' · ' + boat : ''}`
          : allDates
            ? t('كل الحجوزات')
            : `${t('كل الرحلات')} · ${fmtDate(date)}`,
      )} — ${countPhrase(rows.filter((r) => !r.cancelled).length, 'booking')}${
        showMoney()
          ? // One currency per line. moneyTotals() joined two currencies into one
            // string — «محصّل €900 · ج.م 0 · إجمالي €720 · ج.م 500» — and in an RTL
            // line the second currency sat between the two labelled figures, so
            // each number bound to the wrong label. The sums were right; the
            // sentence was not.
            (() => {
              const m = new Map();
              // The count above this line leaves cancelled tickets out, and the
              // money used to leave them in: a header saying «3 حجوزات» over a
              // total that carried a cancelled fourth. One set of rows, both
              // figures.
              // A seller's line is his own money, the same money his close and
              // his home show: what HE collected on these tickets, not what the
              // tickets cost. The ticket total and his collection were printed
              // side by side and disagreed by every pound the manager took.
              const meId = isSeller() ? state.account && state.account.id : null;
              const paidOn = (r) => {
                if (!meId) return Number(r.amountPaid || 0);
                return Math.round(
                  (state.payments || [])
                    .filter((x) => x && x.bookingId === r.id && x.byId === meId && !x.refund)
                    .reduce((n, x) => n + Number(x.amount || 0), 0) * 100,
                ) / 100;
              };
              for (const r of rows.filter((x) => !x.cancelled)) {
                const cur = r.currency || currency();
                const e = m.get(cur) || { cur, paid: 0, price: 0 };
                e.paid = Math.round((e.paid + paidOn(r)) * 100) / 100;
                e.price = Math.round((e.price + Number(r.price || 0)) * 100) / 100;
                m.set(cur, e);
              }
              return [...m.values()]
                .filter((e) => e.paid || e.price)
                .sort((a, b) => (a.cur < b.cur ? -1 : 1))
                // One currency per line, each line a block of its own: the two
                // currencies used to sit inside one sentence, and in an RTL line the
                // second currency landed between the two labelled figures. The
                // separator is written, not implied, because the pieces were glued
                // together («حجوزاتمحصّل») when they were pasted without a space.
                // One line per currency, three figures in one fixed order —
                // total, collected, balance — and «دفع زيادة» in the same place
                // when the collected money is larger than the tickets. A zero
                // balance is printed, because a zero in its place is a fact and
                // a missing line is a question.
                .map((e) => {
                  const due = Math.max(0, Math.round((e.price - e.paid) * 100) / 100);
                  const over = Math.max(0, Math.round((e.paid - e.price) * 100) / 100);
                  return `<div class="sum-line">
                    <span class="sum-cell"><i>${esc(t('إجمالي'))}</i><b dir="ltr">${esc(money(e.price, e.cur))}</b></span>
                    ${isAssistant() ? '' : `<span class="sum-cell"><i>${esc(t('محصّل'))}</i><b dir="ltr">${esc(money(e.paid, e.cur))}</b></span>`}
                    <span class="sum-cell"><i>${esc(t('الباقي'))}</i><b dir="ltr">${esc(money(due, e.cur))}</b></span>
                    ${over > 0 ? `<span class="sum-cell over"><i>${esc(t('دفع زيادة'))}</i><b dir="ltr">${esc(money(over, e.cur))}</b></span>` : ''}
                  </div>`;
                })
                .join('');
            })()
          : ''
      }</div>
      ${
        rows.length
          ? rows.map((b) => bookingRow(b, { withSeller: isManager() })).join('')
          : onlyCancels
            ? // The queue covers every date, so its empty state says nothing about
              // a day: a day with three live bookings still has no requests.
              `<div class="empty">${esc(t('مفيش طلبات إلغاء'))}</div>`
            : onlyPrice
              ? `<div class="empty">مفيش طلبات تعديل سعر</div>`
            : `<div class="empty">${allDates ? 'مفيش حجوزات' : `مفيش حجوزات في ${esc(fmtDate(date))}`}${
                allDates ? '' : '<br><button class="chip-btn" id="f-all-2" type="button">شوف كل التواريخ</button>'
              }</div>`
      }
      ${isSeller()
        ? ''
        : `<div class="btn-row"><button class="ghost" id="print-ds">${icon('print')} ورقة اليوم</button><button class="ghost" id="print-bl">${icon('print')} قائمة المركب</button></div>`}
      <p class="hint center">الطباعة بتطلع كل اللي ظاهر في الفلتر.</p>`;
    bindCancelQueue($('#list-body'));
    bindHandover($('#list-body'));
    const owedBtn = $('#f-owed');
    if (owedBtn) {
      owedBtn.classList.toggle('on', onlyOwed);
      owedBtn.onclick = () => {
        onlyOwed = !onlyOwed;
        listFilter.owed = onlyOwed;
        paint();
      };
    }
    const allBtn = $('#f-all');
    if (allBtn) {
      allBtn.classList.toggle('on', allDates);
      $('#f-date').style.opacity = allDates ? '0.45' : '1';
      allBtn.onclick = () => {
        allDates = !allDates;
        listFilter.allDates = allDates;
        $('#f-date').style.opacity = allDates ? '0.45' : '1';
        paint();
      };
    }
    const all2 = $('#f-all-2');
    if (all2)
      all2.onclick = () => {
        allDates = true;
        listFilter.allDates = true;
        $('#f-date').style.opacity = '0.45';
        paint();
      };
    const pb = $('#print-bl');
    if (pb)
      pb.onclick = async () => {
        if (isSeller()) return toast(t('قائمة المركب بتتطبع من حساب المساعد أو المدير'), 'err');
        // No boat chosen: every boat of the filtered rows gets its own list in
        // the same document. Printing the first one and dropping the rest left
        // guests off the paper with nothing saying so.
        if (!boat) {
          const dated = rows.filter((b) => b.tripDate && !b.cancelled);
          if (!dated.length) return toast(t('مفيش حجوزات في الفلتر'), 'err');
          const pairs = [];
          for (const b of dated) {
            const k = `${b.tripDate}||${b.boatName}||${b.tripName}`;
            if (!pairs.some((x) => x.k === k)) pairs.push({ k, date: b.tripDate, boatName: b.boatName, tripName: b.tripName });
          }
          const sheets = [];
          for (const q of pairs) {
            const setup = await tripSetupFor(q.date, q.boatName, q.tripName);
            sheets.push({ setup, date: q.date, boatName: q.boatName, tripName: q.tripName, rows: boatRows(dated.filter((b) => b.tripDate === q.date && b.boatName === q.boatName && b.tripName === q.tripName)) });
          }
          // The guides, the camera man and the sites are the assistant's to
          // type, and they belong to one boat's sheet: a sheet per boat, and a
          // field left empty stays empty rather than carrying a previous boat's
          // name onto this one's paper.
          boatListSetupSheet(pairs, async () => {
            const fresh = [];
            for (const q of pairs) {
              const setup = await tripSetupFor(q.date, q.boatName, q.tripName);
              fresh.push({ setup, date: q.date, boatName: q.boatName, tripName: q.tripName, rows: boatRows(dated.filter((b) => b.tripDate === q.date && b.boatName === q.boatName && b.tripName === q.tripName)) });
            }
            printBoatLists({ centre: state.centre, sheets: fresh });
            logFormPrint('BL-01', { date: '', boatName: '', tripName: '', count: dated.length });
            toast(`${t('قائمة المركب')}: ${fresh.length}`, 'ok');
          });
          return;
        }
        const first = rows.find((b) => b.tripDate);
        const d = date || (first && first.tripDate) || todayISO();
        const bn = boat || (first && first.boatName) || '—';
        const tn = trip || (first && first.tripName) || '—';
        boatListSetupSheet([{ date: d, boatName: bn, tripName: tn }], async () => {
          const setup = await tripSetupFor(d, bn, tn);
          printBoatList({ centre: state.centre, date: d, boatName: bn, tripName: tn, setup, rows: boatRows(rows.filter((r) => !r.cancelled)) });
          logFormPrint('BL-01', { date: d, boatName: bn, tripName: tn, count: rows.length });
        });
      };
    const pds = $('#print-ds');
    if (pds)
      pds.onclick = () => {
        // A day sheet is one day by definition. With «كل التواريخ» on, it prints
        // the day of the first ticket the filter shows, and says which day that
        // is — printing today's sheet while the screen lists another day's
        // tickets was the other half of this bug.
        const dated = rows.filter((b) => b.tripDate);
        if (!dated.length) return toast(t('مفيش حجوزات في الفلتر'), 'err');
        const d = date || dated[0].tripDate || todayISO();
        const sheetRows = rows.filter((b) => b.tripDate === d);
        printDailyBoatSheet({ centre: state.centre, date: d, groups: groupDayRows(sheetRows), currency: currency(), lang: 'en' });
        logFormPrint('DS-01', { date: d, boatName: '', tripName: '', count: sheetRows.length });
        if (!date) toast(`${t('ورقة اليوم')}: ${fmtDate(d)}`, 'ok');
      };
  };
  ['#f-date', '#f-trip', '#f-boat'].forEach((sel) => {
    const el = $(sel);
    const keep = () => {
      if (sel === '#f-date') listFilter.date = el.value;
      if (sel === '#f-trip') listFilter.trip = el.value;
      if (sel === '#f-boat') listFilter.boat = el.value;
      paint();
    };
    el.oninput = keep;
    el.onchange = keep;
  });
  paint();
}

// --- day sheet, forms and trip setup (assistant + manager) ------------

// A departure is a boat, a trip and a time. Two trips on one boat at 08:30 and
// 14:00 are two departures, and the sheet ticks the box that matches the time.
function slotOf(b) {
  const t = String((b && b.tripTime) || '').trim();
  const h = Number(t.split(':')[0]);
  if (t && Number.isFinite(h)) return h >= 12 ? 'PM' : 'AM';
  return String((b && b.slot) || 'AM').toUpperCase() === 'PM' ? 'PM' : 'AM';
}

function groupDayRows(rows) {
  const map = new Map();
  for (const b of rows) {
    if (b.cancelled) continue;
    const k = `${b.boatName} || ${b.tripName} || ${String(b.tripTime || '').trim()}`;
    const g = map.get(k) || { key: k, boatName: b.boatName, tripName: b.tripName, time: String(b.tripTime || '').trim(), slot: slotOf(b), rows: [] };
    g.rows.push(b);
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => (a.time || '').localeCompare(b.time || '') || String(a.boatName).localeCompare(String(b.boatName)));
}

// Money taken above the price: not a balance, and not something to hide. Two
// phones collecting the same balance offline is the way this app can produce it.
const overOf = (rows) =>
  rows.map((r) => ({
    ...r,
    amountPaid: Math.max(0, Math.round((Number(r.amountPaid || 0) - Number(r.price || 0)) * 100) / 100),
  }));

const dueOf = (rows) =>
  rows.map((r) => ({
    ...r,
    // A written-off balance is not owed by anyone: the manager has already said
    // the centre will not collect it. Every paper zeroes it, and this function
    // is what the screens behind those papers add up, so it zeroes it too —
    // without this the day sheet said €180 where the close and the reception
    // sheet both said €90, in the same minute.
    // Still owed is never negative either: a ticket that took in more than its
    // price owes nothing, and a minus on a cash screen is a number nobody can act on.
    amountPaid: r.writtenOff
      ? 0
      : Math.max(0, Math.round((Number(r.price || 0) - Number(r.amountPaid || 0)) * 100) / 100),
  }));

// Heads on the boat, not rows on the screen: a ticket with three guests is
// three people, and it is guests who board, one tap each. A ticket written
// before the party existed has one guest and a pax number, and once that guest
// is aboard the whole party is aboard, so the count stays on the same scale.
function boardedOn(r) {
  const gs = guestList(r);
  const boarded = gs.filter((g) => g.boardedAt).length;
  return boarded === gs.length ? partySize(r) : boarded;
}

// The receptionist's own paper: names, boat, room, hotel, passport. No money
// and no morning pack — that is the manager's screen, and a desk that checks a
// name does not need to know what the guest paid.
// --- the assistant's desk ----------------------------------------------
//
// Reception is where the money changes hands, so this screen is the day
// itself: the date and how many trips are running, what the guests still owe
// and how many tickets carry it, then the papers the desk prints, then the
// trips of the day. Nothing here repeats a tab of the bottom bar: the boat list
// tab opens the list screen, and the button on this page prints it.
// Marking a guest aboard is a fact about a booking, not about a screen. The
// reception screen and the scan screen both write it here: the phone first, the
// server after, so it works with no camera and no network.
async function markAboardNext(bk) {
  const list = guestList(bk);
  const i = list.findIndex((g) => !g.boardedAt);
  if (i < 0) return false;
  const now = new Date().toISOString();
  const patch = {};
  if (i === 0) patch.boardedAt = now;
  if (i > 0) {
    const extras = (bk.guests || []).map((g) => ({ ...g }));
    if (extras[i - 1]) extras[i - 1].boardedAt = now;
    patch.guests = extras;
  }
  await patchBk(bk.id, patch);
  await logEvent(`سجّل صعود ${logWho(bk)}`, { kind: 'booking', targetId: bk.id });
  await reload();
  syncNow();
  return true;
}

// «€ 0» is the app's own order for money in a running line; on this sheet the
// figure is read first: «الباقي 0 €».
function flipMoney(text) {
  const raw = String(text == null ? '' : text);
  const m = raw.match(/^[\u2066-\u2069\s]*([^\d\s\u2066-\u2069]+)\s*([\d][\d.,]*)[\u2066-\u2069\s]*$/);
  return m ? `${m[2]} ${m[1]}` : raw;
}

function renderReception() {
  if (!(isAssistant() || isManager())) return goHome();
  const date = state.receptionDate || todayISO();
  const isToday = date === todayISO();
  const live = visibleBookings().filter((b) => !b.cancelled && b.tripDate === date);
  const groups = groupDayRows(live);
  const guests = live.reduce((n, b) => n + partySize(b), 0);
  // What is still owed on this day's tickets, and how many tickets that is.
  // A written-off balance is not owed and an overpaid ticket owes nothing, so
  // both stay out of the figure and out of the count.
  const owed = live.filter((b) => !b.writtenOff && dueOfBooking(b) > 0.004);
  const dueLine = moneyTotals(dueOf(owed), 'amountPaid');
  const allOwed = owedBookings();
  // The centre's own outstanding money, kept apart from the day's: the day's
  // figure above must never be read as what the whole centre still has to collect.
  const centreDue = moneyTotals(dueOf(allOwed), 'amountPaid');
  // The assistant runs the desk, not the till: this screen shows him counts of
  // guests, trips and bookings, never a figure of money. The manager and the
  // seller keep the collection card as it was.
  const moneyCard = showMoney()
    ? `    <h2 class="section"${showMoney() ? '' : ' hidden'}>${esc(t('الباقي على الضيوف'))}</h2>
    <div class="card"${showMoney() ? '' : ' hidden'}>
      <p class="hint">${
        owed.length
          ? (getLang() === 'en'
              ? `<span class="nw">${esc(t('الباقي على الضيوف'))} <b class="nw">${dueLine}</b></span> · <span class="nw">${esc(countPhrase(owed.length, 'booking'))}</span> with a balance`
              : `<span class="nw">${esc(t('الباقي على الضيوف'))} <b class="nw">${dueLine}</b></span> · <span class="nw">${esc(countPhrase(owed.length, 'booking'))}</span> ${esc(owed.length === 1 ? t('عليه') : t('عليهم'))} ${esc(t('باقي'))}`)
          : `${esc(allOwed.length ? t('مفيش باقي في اليوم ده') : t('مفيش باقي على حد'))}`
      }</p>
      ${
        allOwed.length
          ? `${
              allOwed.length !== owed.length
                ? `<p class="hint centre-owed">${esc(t('على السنتر كله'))}: ${centreDue} · ${esc(countPhrase(allOwed.length, 'booking'))}</p>`
                : ''
            }
      <button class="ghost" data-go="#/owed">${icon('chart')} ${esc(t('كل اللي عليهم باقي'))}</button>`
          : ''
      }
`
    : `<h2 class="section">${esc(t('الباقي على الضيوف'))}</h2>
    <div class="card">
      <p class="hint">${
        owed.length
          ? getLang() === 'en'
            ? `<span class="nw">${esc(countPhrase(owed.length, 'booking'))}</span> with a balance - the guest owes it at the desk.`
            : `<span class="nw">${esc(countPhrase(owed.length, 'booking'))}</span> ${esc(owed.length === 1 ? t('عليه') : t('عليهم'))} ${esc(t('باقي'))} — الضيف بيدفعها على الاستقبال.`
          : esc(allOwed.length ? t('مفيش باقي في اليوم ده') : t('مفيش باقي على حد'))
      }</p>
      ${
        allOwed.length
          ? `${
              allOwed.length !== owed.length
                ? `<p class="hint centre-owed">${esc(t('على السنتر كله'))}: ${centreDue} · ${esc(countPhrase(allOwed.length, 'booking'))}</p>`
                : ''
            }
      <button class="ghost" data-go="#/owed">${icon('chart')} ${esc(t('كل اللي عليهم باقي'))}</button>`
          : ''
      }
    </div>`;

  const tripRow = (g) => {
    const gGuests = g.rows.reduce((n, b) => n + partySize(b), 0);
    const gDue = moneyTotals(dueOf(g.rows.filter((b) => !b.writtenOff)), 'amountPaid');
    // The time is its own Latin run: in an Arabic line «08:30 AM» otherwise
    // comes out «AM 08:30», which is a different time to a guide.
    // A group with no departure time is not the same trip twice: it is the tickets
    // written before that departure existed, and it has to say so, or the
    // receptionist reads two identical trips with two different balances.
    const when = g.time
      ? ` · <span class="nw" dir="ltr">${esc(timeText(g.time, g.slot))}</span>`
      : ` · <span class="nw">${esc(t('حجوزات من غير ميعاد'))}</span>`;
    return `<div class="sheet-row">
      <div class="sr-main"><b dir="auto">${esc(g.boatName || '—')}</b><span dir="auto">${esc(g.tripName || '—')}${when}</span></div>
      <div class="sr-nums">
        <span>${esc(countPhrase(gGuests, 'guest'))}</span>
        <span>${esc(t('الباقي'))} <b class="nw">${esc(gDue)}</b></span>
      </div>
    </div>`;
  };
  page(
    `<h2 class="section">${esc(isToday ? t('النهارده') : t(`يوم — ${fmtDate(date)}`))}${
      isToday ? ' — ' + esc(fmtDate(date)) : ''
    }</h2>
    <label class="hub-date hub-date-top"><span class="lbl-row">التاريخ</span><span class="date-shell"><input type="date" id="r-date" value="${esc(date)}"><span class="date-echo" dir="ltr">${esc(fmtDate(date))}</span></span></label>
    <div class="card">
      <div class="stat-grid">
        <div class="stat">${statCard(groups.length, 'trip')}</div>
        <div class="stat">${statCard(guests, 'guest')}</div>
        <div class="stat">${statCard(live.length, 'booking')}</div>
      </div>
    </div>

    ${moneyCard}

    <h2 class="section">ورق اليوم</h2>
    <div class="stack">
      <button class="primary" id="p-ds">${icon('print')} ${esc(t('ورقة اليوم'))} — ${esc(formNo(state.centre, 'DS-01'))} (A4)</button>
      <button class="primary" id="p-bl">${icon('print')} ${esc(t2('البوت لست (A4)', 'Boat list (A4)'))}</button>
      <button class="primary" id="p-dl">${icon('print')} ${esc(t('الدايف لست'))} — ${esc(formNo(state.centre, 'DL-01'))} (A4)</button>
      <button class="primary" id="p-md">${icon('print')} ${esc(t2('الإقرار الطبي فاضي (A4)', 'Medical declaration, blank (A4)'))}</button>
    </div>
    <p class="hint">${esc(t('الدايف لست للغطس — الجايد بيكتب الأوقات والأعماق بالقلم.'))}</p>

    <h2 class="section">${esc(isToday ? t('رحلات النهارده') : t('رحلات اليوم'))}${isToday ? ` <span class="rcp-date">${esc(fmtDate(date))}</span>` : ''}</h2>

    ${
      // Arrival, on the screen he is already standing on. The camera is one way
      // in, not the only one: a guest at the desk is one tap on his name, with
      // no camera and no network.
      //
      // Two lines per guest, never a cut name. The name takes the whole width
      // and wraps; the room and the serial sit under it on two fixed positions,
      // the same two on every row. Four columns on a phone could only fit by
      // cutting the name and the hotel, and a receptionist reading «Uiiii…»
      // cannot check a passport against it.
      live.length
        ? `<div class="rcp" id="board-list">
      ${groups
        .map((g) => {
          const gGuests = g.rows.reduce((n, b) => n + partySize(b), 0);
          const gDue = flipMoney(moneyTotals(dueOf(g.rows.filter((b) => !b.writtenOff)), 'amountPaid'));
          const when = g.time ? ` · <span class="nw" dir="ltr">${esc(timeText(g.time, g.slot))}</span>` : '';
          const guestsHtml = g.rows
            .map((b) => {
              const name = `${b.firstName || ''} ${b.lastName || ''}`.trim() || '—';
              return `<div class="rcp-row" data-board-bid="${esc(b.id)}" role="button" tabindex="0">
                <div class="rcp-name" dir="auto">${esc(name)}</div>
                <div class="rcp-meta"><span>${esc(t('غرفة'))} ${esc(b.room || '—')}</span><span class="nw" dir="ltr">${esc(b.serial || '—')}</span></div>
              </div>`;
            })
            .join('');
          return `<div class="rcp-band">
            <div class="rcp-trip" dir="auto">${esc(g.boatName || '—')} · ${esc(g.tripName || '—')}${when}</div>
            <div class="rcp-nums"><span>${esc(countPhrase(gGuests, 'guest'))}</span><span>${esc(t('الباقي'))} <b class="nw" dir="ltr">${esc(gDue)}</b></span></div>
          </div>${guestsHtml}`;
        })
        .join('')}
    </div>`
        : `<div class="card"><div class="empty">${esc(t('مفيش حجوزات في اليوم ده لسه — اختار يوم تاني من التاريخ فوق.'))}</div></div>`
    }`,
    { active: 'reception', back: '#/home' },
  );

  // A sheet that goes on the desk is a paper, and a paper does not carry a
  // build number: «Octode» stays as the maker's line.
  const footBuild = document.querySelector('.screen-foot .foot-build');
  if (footBuild) footBuild.remove();

  const boardList = $('#board-list');
  if (boardList)
    boardList.addEventListener('click', async (e) => {
      const row = e.target.closest('[data-board-bid]');
      if (!row) return;
      const b = state.bookings.find((x) => x.id === row.dataset.boardBid);
      if (!b) return;
      const ok = await markAboardNext(b);
      if (ok) {
        toast(t('اتسجل الصعود'));
        renderReception();
      }
    });

  const pick = $('#r-date');
  if (pick)
    pick.onchange = () => {
      state.receptionDate = pick.value || todayISO();
      renderReception();
    };
  // With nobody on the water there is no paper worth printing: the buttons say
  // so instead of sending a blank sheet to the printer.

  for (const id of ['#p-ds', '#p-bl', '#p-dl']) {
    const btn = $(id);
    if (btn && !live.length) {
      btn.disabled = true;
      btn.title = 'مفيش حجوزات في اليوم ده';
    }
  }
  const dsBtn = $('#p-ds');
  if (dsBtn)
    dsBtn.onclick = () => {
      if (!live.length) return toast('مفيش حجوزات في اليوم ده — مفيش ورقة تتطبع', 'err');
      printDailyBoatSheet({ centre: state.centre, date, groups, currency: currency(), lang: 'en' });
      logFormPrint('DS-01', { date, boatName: '', tripName: '', count: live.length });
    };
  const blBtn = $('#p-bl');
  if (blBtn)
    blBtn.onclick = () => {
      if (!live.length) return toast('مفيش حجوزات في اليوم ده — مفيش ورقة تتطبع', 'err');
      boatListSheet({ date, groups });
    };
  const dlBtn = $('#p-dl');
  if (dlBtn)
    dlBtn.onclick = () => {
      if (!live.length) return toast('مفيش حجوزات في اليوم ده — مفيش ورقة تتطبع', 'err');
      diveListSheet({ date, groups });
    };
  // The blank declaration needs no booking: reception prints it for a guest who
  // has not been written into the app yet.
  const mdBtn = $('#p-md');
  if (mdBtn) mdBtn.onclick = () => medicalFormSheet({ date });
}

// --- البوت لست: the paper that goes to the boat -------------------------
//
// The same screen as the dive list, for the other paper: the day's trips, the
// facts the boat list asks for, and the guests already on it — and a «تخطي» for
// the morning when everything is already typed and he only wants the paper.
async function boatListSheet({ date, groups }) {
  const trips = (groups || []).filter((g) => g.rows.length);
  if (!trips.length) return toast(t('مفيش حجوزات في اليوم ده — مفيش ورقة تتطبع'), 'err');
  let at = 0;
  const sh = sheet(
    `<div class="sheet-head"><b>${esc(t('البوت لست'))}</b>
      <button class="round-btn" data-close aria-label="قفل">✕</button></div>
    <p class="hint">${esc(t('المركب والرحلة والجايد والمواقع من ورق اليوم. الأسماء والغرف بتتسحب من التكتات، وتقدر تطبع على طول من غير ما تلمس حاجة.'))}</p>
    <div class="btn-row trip-pick" id="bl-pick"></div>
    <div id="bl-body"></div>
    <div class="stack bl-foot">
      <button class="primary" id="bl-go">${icon('print')} ${esc(t('اطبع البوت لست'))}</button>
      <button class="ghost" id="bl-skip">${esc(t('اطبع زي ما هو'))}</button>
    </div>`,
    { full: true },
  );
  const body = sh.el.querySelector('#bl-body');
  const pick = sh.el.querySelector('#bl-pick');
  // The fields read in one order: the guide across the top, the sites in the
  // order the boat visits them, then the two times. Two columns are used where
  // the pair belongs together, never to save a row at the cost of the order.
  const field = (name, label, value, ltr, span2) => `<label${span2 ? ' class="span2"' : ''}><span class="lbl-row">${esc(label)}</span>
      <span class="input-wrap"><input name="${name}" value="${esc(value || '')}"${ltr ? ' dir="ltr"' : ' autocomplete="off"'}></span></label>`;
  const paint = async () => {
    const g = trips[at];
    const st = await tripSetupFor(date, g.boatName, g.tripName);
    pick.innerHTML =
      trips.length > 1
        ? trips.map((x, i) => `<button type="button" class="chip-btn${i === at ? ' on' : ''}" data-at="${i}">${esc(x.boatName || '—')} · ${esc(x.tripName || '')}</button>`).join('')
        : '';
    pick.style.display = trips.length > 1 ? '' : 'none';
    pick.querySelectorAll('[data-at]').forEach((b) => {
      b.onclick = () => {
        at = Number(b.dataset.at) || 0;
        paint();
      };
    });
    const rows = boatRows(g.rows);
    body.innerHTML = `<div class="card">
        <div class="field-grid">
          ${field('guide1', 'جايد ١', st.guide1)}
          ${field('guide2', 'جايد ٢', st.guide2)}
          ${field('guide3', 'جايد ٣', st.guide3)}
          ${field('cameraMan', 'الكاميرا مان', st.cameraMan)}
          ${field('site1', 'الموقع ١', siteOr(st.site1, defaultSitesOf(g.tripName)[0]))}
          ${field('site2', 'الموقع ٢', siteOr(st.site2, defaultSitesOf(g.tripName)[1]))}
          ${field('site3', 'الموقع ٣', siteOr(st.site3, defaultSitesOf(g.tripName)[2]))}
          ${field('departure', 'الميعاد', st.departure, true)}
        </div>
      </div>
      <div class="card bl-rows">
        <div class="bl-head"><span>${esc(t('الاسم والشهادة'))}</span><span>${esc(t('الغرفة'))}</span></div>
        ${
          rows
            .map(
              (r) => `<div class="bl-row"><span class="bl-who"><b dir="auto">${esc(`${r.firstName || ''} ${r.lastName || ''}`.trim() || '—')}</b>
                <i>${r.snorkelOnly ? 'SN' : esc(diveCertOf(r) || '—')}</i> <i class="bl-ser" dir="ltr">${esc(padSerial(r.serial) || '')}</i></span>
                <span class="bl-room">${esc(r.room || '—')}</span></div>`,
            )
            .join('') || `<p class="hint">${esc(t('مفيش حد على المركب ده.'))}</p>`
        }
      </div>`;
  };
  const doPrint = async (save) => {
    if (isSeller()) return toast(t('قائمة المركب بتتطبع من حساب المساعد أو المدير'), 'err');
    const g = trips[at];
    const val = (n) => String((body.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    // The crew the boat list asks for: three guides and the cameraman, written
    // on the form and printed on the sheet. One «Guide» box for a boat that
    // carries three was the gap he found on the paper.
    const setup = {
      guide1: val('guide1'),
      guide2: val('guide2'),
      guide3: val('guide3'),
      cameraMan: val('cameraMan'),
      site1: val('site1'),
      site2: val('site2'),
      site3: val('site3'),
      departure: val('departure'),
    };
    if (save) {
      try {
        const prev = await tripSetupFor(date, g.boatName, g.tripName);
        await saveTripSetup(date, g.boatName, g.tripName, { ...prev, ...setup });
      } catch (e) {}
    }
    const rows = boatRows(g.rows);
    sh.close();
    printBoatList({ centre: state.centre, date, boatName: g.boatName, tripName: g.tripName, setup, rows });
    logFormPrint('BL-01', { date, boatName: g.boatName, tripName: g.tripName, count: rows.length, skipped: !save });
  };
  sh.el.querySelector('#bl-go').onclick = () => doPrint(true);
  sh.el.querySelector('#bl-skip').onclick = () => doPrint(false);
  await paint();
}

// --- الدايف لست: the paper the guide carries ----------------------------
//
// The names, the level and the logged dives come off the day's tickets. The
// gas, the blend and the box number do not: a ticket has never carried them,
// and they are the desk's to type here once per guest — what is typed is kept
// for that guest on that trip, so the second print of the same day is the same
// paper without the typing again. Everything left on the sheet belongs to the
// boat: the times, the depths and the diver's own signature, in his own pen.
const diveMemoId = (date, boatName, tripName) => `dl:${date}:${boatName}:${tripName}`;

async function diveMemoFor(date, boatName, tripName) {
  try {
    const r = await store.get(diveMemoId(date, boatName, tripName));
    return (r && r.gas) || {};
  } catch (e) {
    return {};
  }
}

// The guests of one trip, each with the key that remembers what was typed for
// him: the ticket he is on and his place on it. A guest added to the same ticket
// later keeps his own line.
function diveGuestRows(rows) {
  const out = [];
  for (const b of rows || []) {
    guestList(b).forEach((g, i) => out.push({ ...b, ...g, dkey: `${b.id}:${i}` }));
  }
  return out;
}

// What the sheet's «Cert / dives» column says: the level the ticket holds and
// the dives he had logged when he booked, exactly as the guide reads them.
// A snorkeller on the boat is SN — he is on the paper, he is not a diver.
function diveCertOf(r) {
  if (!r) return '';
  if (r.snorkelOnly) return 'SN';
  const level = String(r.certLevel || '').trim();
  const dives = r.loggedDives == null || r.loggedDives === '' ? '' : String(r.loggedDives);
  return [level, dives].filter(Boolean).join(' ');
}

async function diveListSheet({ date, groups }) {
  // A snorkel boat prints the boat list; this paper is for a trip that dives.
  const trips = [];
  for (const g of groups || []) {
    const guests = diveGuestRows(g.rows);
    if (guests.some((r) => !r.snorkelOnly)) trips.push({ ...g, guests });
  }
  if (!trips.length) return toast(t('مفيش غطاسين في اليوم ده — الدايف لست للغطس'), 'err');
  let at = 0;
  const sh = sheet(
    `<div class="sheet-head"><b>${esc(t('الدايف لست'))}</b>
      <button class="round-btn" data-close aria-label="قفل">✕</button></div>
    <p class="hint">${esc(t('الأسماء والشهادات بتتسحب من تكتات اليوم. الجاز والبوكس والأوقات والأعماق وتوقيع الغواص بتتكتب بالقلم على المركب.'))}</p>
    <div class="btn-row trip-pick" id="dl-pick"></div>
    <div id="dl-body"></div>
    <button class="primary" id="dl-go">${icon('print')} ${esc(t('اطبع الدايف لست'))}</button>`,
    { full: true },
  );
  const body = sh.el.querySelector('#dl-body');
  const pick = sh.el.querySelector('#dl-pick');
  // The fields read in one order: the guide across the top, the sites in the
  // order the boat visits them, then the two times. Two columns are used where
  // the pair belongs together, never to save a row at the cost of the order.
  const field = (name, label, value, ltr, span2) => `<label${span2 ? ' class="span2"' : ''}><span class="lbl-row">${esc(label)}</span>
      <span class="input-wrap"><input name="${name}" value="${esc(value || '')}"${ltr ? ' dir="ltr"' : ' autocomplete="off"'}></span></label>`;
  const paint = async () => {
    const g = trips[at];
    const st = await tripSetupFor(date, g.boatName, g.tripName);
    pick.innerHTML =
      trips.length > 1
        ? trips
            .map(
              (x, i) =>
                `<button type="button" class="chip-btn${i === at ? ' on' : ''}" data-at="${i}">${esc(x.boatName || '—')} · ${esc(x.tripName || '')}</button>`,
            )
            .join('')
        : '';
    pick.style.display = trips.length > 1 ? '' : 'none';
    pick.querySelectorAll('[data-at]').forEach((b) => {
      b.onclick = () => {
        at = Number(b.dataset.at) || 0;
        paint();
      };
    });
    body.innerHTML = `<div class="card">
        <div class="field-grid">
          ${field('diver1', 'Diver 1', st.guide1, false, true)}
          ${field('diver2', 'Diver 2', st.guide2)}
          ${field('diver3', 'Diver 3', st.guide3)}
          ${field('site1', 'Site 1', siteOr(st.site1, defaultSitesOf(g.tripName)[0]))}
          ${field('site2', 'Site 2', siteOr(st.site2, defaultSitesOf(g.tripName)[1]))}
          ${field('site3', 'Site 3', siteOr(st.site3, defaultSitesOf(g.tripName)[2]))}
        </div>
      </div>
      <div class="card dl-rows">
        <div class="dl-head"><span class="dl-head-who">${esc(t('الاسم والشهادة'))}</span></div>
        ${
          g.guests
            .map((r) => {
              return `<div class="dl-row" data-key="${esc(r.dkey)}">
            <div class="dl-who"><b dir="auto">${esc(`${r.firstName || ''} ${r.lastName || ''}`.trim() || '—')}</b>
              <span>${esc(diveCertOf(r))}</span></div>
          </div>`;
            })
            .join('') || `<p class="hint">${esc(t('مفيش حد على المركب ده.'))}</p>`
        }
      </div>`;
  };
  sh.el.querySelector('#dl-go').onclick = async () => {
    const g = trips[at];
    const val = (n) => String((body.querySelector(`[name="${n}"]`) || {}).value || '').trim();
    const rows = [];
    for (const el of body.querySelectorAll('.dl-row')) {
      const guest = g.guests.find((x) => x.dkey === el.dataset.key);
      // The room is what the boat's crew uses to match a diver to the hotel
      // list, and the sheet never carried it. It comes from the guest, the same
      // value the ticket prints.
      rows.push({ first: guest ? guest.firstName : '', last: guest ? guest.lastName : '', room: (guest && guest.room) || '', cert: diveCertOf(guest) });
    }
    // The head is the boat list's head with one word changed: the three names
    // are the divers here and the guides there, and the sites are the same
    // three. Both sheets read and write the same trip record, so a site typed
    // on one paper is on the other.
    const setup = { diver1: val('diver1'), diver2: val('diver2'), diver3: val('diver3'), site1: val('site1'), site2: val('site2'), site3: val('site3') };
    // A whole-record write carries the rest of the setup forward untouched.
    try {
      const prev = await tripSetupFor(date, g.boatName, g.tripName);
      await saveTripSetup(date, g.boatName, g.tripName, { ...prev, guide1: setup.diver1, guide2: setup.diver2, guide3: setup.diver3, site1: setup.site1, site2: setup.site2, site3: setup.site3 });
    } catch (e) {}
    sh.close();
    const saved = await tripSetupFor(date, g.boatName, g.tripName).catch(() => ({}));
    printDiveList({ centre: state.centre, date, boatName: g.boatName, tripName: g.tripName, setup: { ...setup, cameraMan: saved.cameraMan || '' }, rows });
    logFormPrint('DL-01', { date, boatName: g.boatName, tripName: g.tripName, count: rows.length });
  };
  await paint();
}

// The blank medical declaration: how many copies, and nothing else. The sheet
// leaves the printer empty on purpose — the guest writes his own name and
// answers, the doctor fills his half if a YES sends him there — so the app puts
// no name, no date and no boat on it.
function medicalFormSheet({ date }) {
  // A guest signs what he can read, so the declaration is printed in the
  // language he speaks: English, German or Russian, the same three the centre
  // signs every guest form in. The sheet itself is translated end to end.
  let lang = 'en';
  const sh = sheet(`<div class="sheet-head"><b>${esc(t('الإقرار الطبي — نسخ فاضية'))}</b>
      <button class="round-btn" data-close aria-label="قفل">✕</button></div>
    <p class="hint">${esc(t('الورقة بتطلع فاضية: الضيف بيكتب اسمه وبيجاوب بنفسه، والدكتور بيكمل الجزء بتاعه لو فيه إجابة أيوه.'))}</p>
    <span class="lbl-row">${esc(t('لغة الورقة'))}</span>
    <div class="seg s3 md-lang-pick">
      <button type="button" class="seg-item on" data-md-lang="en">English</button>
      <button type="button" class="seg-item" data-md-lang="de">Deutsch</button>
      <button type="button" class="seg-item" data-md-lang="ru">Русский</button>
    </div>
    <label><span class="lbl-row">${esc(t('عدد النسخ'))}</span>
      <span class="input-wrap"><input id="md-copies" type="number" inputmode="numeric" min="1" max="40" value="1"></span></label>
    <button class="primary" id="md-go">${icon('print')} ${esc(t('اطبع الإقرار الطبي'))}</button>`);
  sh.el.querySelectorAll('[data-md-lang]').forEach((b) => {
    b.onclick = () => {
      lang = b.dataset.mdLang || 'en';
      sh.el.querySelectorAll('[data-md-lang]').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  sh.el.querySelector('#md-go').onclick = () => {
    const raw = Number(sh.el.querySelector('#md-copies').value);
    const n = Math.max(1, Math.min(40, Math.round(Number.isFinite(raw) && raw > 0 ? raw : 1)));
    sh.close();
    printBlankPaper('MD-01', { centre: state.centre, copies: n, lang });
    logFormPrint('MD-01', { date, boatName: '', tripName: '', count: n, lang });
  };
}

async function renderSheets() {
  if (!isManager()) {
    // The day sheet carries the day's money. The assistant's own paper is the
    // reception sheet, so he is sent there rather than shown a manager's screen
    // — and told why, in one line, instead of landing on reception as if the
    // link had failed.
    toast(t2('ورقة اليوم فيها فلوس — دي للمدير. ورقتك في الاستقبال', 'The day sheet carries the money — it is the manager\'s. Your sheet is at reception'), 'warn');
    location.hash = '#/reception';
    return;
  }
  const startDate = sheetsDate || todayISO();
  page(
    `<h2 class="section" id="sheets-title">ورقة اليوم — ${esc(fmtDate(startDate))}</h2>
    <div class="filters">
      <span class="date-shell f-date-shell">
        <input type="date" id="s-date" value="${startDate}" aria-label="التاريخ">
        <span class="date-echo" id="s-date-echo" dir="ltr">${esc(fmtDate(startDate))}</span>
      </span>
      <select id="s-boat"><option value="">كل المراكب</option></select>
    </div>
    <div id="sheet-body"></div>`,
    { active: 'sheets', back: '#/home' },
  );

  let selTrip = '';

  const paint = async () => {
    const date = $('#s-date').value || todayISO();
    // The screen's own state, so a redraw comes back to the same day and boat.
    sheetsDate = date;
    const title = $('#sheets-title');
    if (title) title.textContent = `ورقة اليوم — ${fmtDate(date)}`;
    // The date the filter shows is the date the sheet is for: a stale echo next
    // to a different sheet is how a guide gets handed the wrong day's list.
    const echo = $('#s-date-echo');
    if (echo) echo.textContent = fmtDate(date);
    const dayRows = state.bookings.filter((b) => b.tripDate === date);
    // Every boat the centre has, from its own settings and in the order they
    // are listed there — a boat with nothing booked that day is still a boat
    // with a list to print. Anything a booking names but settings does not is
    // appended, so a boat can never go missing from the filter.
    const settingBoats = itemsOf('boat').map((i) => i.name).filter(Boolean);
    const usedBoats = [...new Set(state.bookings.map((b) => b.boatName).filter(Boolean))];
    const boats = [...settingBoats, ...usedBoats.filter((n) => !settingBoats.includes(n))];
    const boatSel = $('#s-boat');
    const keepBoat = boatSel.value || sheetsBoat;
    boatSel.innerHTML = `<option value="">كل المراكب</option>${boats.map((b) => `<option>${esc(b)}</option>`).join('')}`;
    boatSel.value = boats.includes(keepBoat) ? keepBoat : '';
    sheetsBoat = boatSel.value;

    const boatFilter = boatSel.value;
    const rows = dayRows.filter((b) => !boatFilter || b.boatName === boatFilter);
    // One row per departure. A ticket written without a time belongs to the
    // trip's scheduled departure, not to a second trip of its own, so an untimed
    // group is folded into the timed one instead of doubling the row.
    const groups = [];
    for (const g of groupDayRows(rows)) {
      const twin = groups.find((x) => x.boatName === g.boatName && x.tripName === g.tripName && (!x.time || !g.time));
      if (twin) {
        twin.rows.push(...g.rows);
        if (!twin.time) twin.time = g.time;
        continue;
      }
      groups.push({ ...g });
    }
    // A trip on the day's schedule is a trip of the day even before the first
    // ticket is sold: the boat master fills the guides and the photographer in
    // the morning, and the blank boat list is printed before the guests arrive.
    for (const e of scheduleOn(date)) {
      if (boatFilter && e.boatName !== boatFilter) continue;
      const time = String(e.time || '').trim();
      const twin = groups.find((x) => x.boatName === e.boatName && x.tripName === e.tripName);
      if (twin) {
        if (!twin.time) twin.time = time;
        continue;
      }
      groups.push({
        key: `${e.boatName} || ${e.tripName} || ${time}`,
        boatName: e.boatName,
        tripName: e.tripName,
        time,
        slot: String(e.slot || '').toUpperCase(),
        rows: [],
        scheduled: true,
      });
    }
    groups.sort((a, b) => (a.time || '').localeCompare(b.time || '') || String(a.boatName).localeCompare(String(b.boatName)));
    // A chosen boat always has its papers, even with nobody on it yet: the
    // boat master still needs the blank list, and the trip setup for that
    // boat and day is still his to fill in.
    if (boatFilter && !groups.length) {
      const sched = scheduleOn(date).find((e) => e.boatName === boatFilter) || {};
      const time = String(sched.time || '').trim();
      groups.push({
        key: `${boatFilter} || ${sched.tripName || ''} || ${time}`,
        boatName: boatFilter,
        tripName: sched.tripName || '',
        time,
        slot: String(sched.slot || '').toUpperCase(),
        rows: [],
      });
    }
    if (!groups.some((g) => g.key === selTrip)) selTrip = groups[0] ? groups[0].key : '';
    const sel = groups.find((g) => g.key === selTrip) || null;
    const setup = sel ? await tripSetupFor(date, sel.boatName, sel.tripName) : {};
    const ds = defaultSitesOf(sel && sel.tripName);

    // Paid and rest are per currency: two bookings in two currencies are never
    // added into one number under one symbol.
    const paid = moneyTotals(rows, 'amountPaid');
    const due = moneyTotals(dueOf(rows), 'amountPaid');

    const keepScroll = window.scrollY;
    $('#sheet-body').innerHTML = `
      <div class="stat-grid">
        <div class="stat">${statCard(rows.filter((r) => !r.cancelled).length, 'booking')}</div>
        <div class="stat">${statCard(groups.filter((g) => g.rows.some((r) => !r.cancelled)).length, 'trip')}</div>
        <div class="stat rev money inrow"><b class="rev-figs">${revFigsOf(cashIn(rows, 'amountPaid'))}</b><span>${esc(t2('إجمالي المدفوع على تكتات اليوم', 'paid in total on this day’s tickets'))}</span></div>
      </div>
      ${moneySummary(rows)}
      <div class="card sheet-rows">
        ${
          groups
            .map(
              (g) => `<div class="sheet-row" data-setup="${esc(g.key)}" role="button" tabindex="0">
            <div class="sr-main"><b dir="auto">${esc(g.boatName || '—')}</b><span dir="auto">${esc(g.tripName || '—')}</span></div>
            <div class="sr-nums">
              ${
                g.rows.length
                  ? `<span>${esc(countPhrase(g.rows.reduce((n, r) => n + partySize(r), 0), 'guest'))}</span>
              <span>${esc(t('الباقي'))} <b>${esc(moneyTotals(dueOf(g.rows), 'amountPaid'))}</b></span>
              ${
                moneyTotals(overOf(g.rows), 'amountPaid') === money(0, currency())
                  ? ''
                  : `<span class="over">${esc(t('زيادة'))} <b>${esc(moneyTotals(overOf(g.rows), 'amountPaid'))}</b></span>`
              }`
                  : `<span class="sr-none">مفيش حجوزات — الرحلة مجدولة، والإعداد والورقة شغالين</span>`
              }
            </div>
          </div>`,
            )
            .join('') ||
          `<div class="empty">${
            boatFilter ? 'مفيش حجوزات على المركب ده في اليوم ده لسه' : 'مفيش حجوزات في اليوم ده لسه'
          }</div>`
        }
      </div>
      <h2 class="section">إعداد الرحلة</h2>
      <p class="hint">اضغط على سطر الرحلة فوق تختارها هنا — أو اختارها من القايمة.</p>
      ${groups.length
        ? `<div class="card form" id="trip-setup-card">
        <label>الرحلة
          <select id="s-trip">${groups
            .map((g) => {
              // The row above already says which boat, so the option is the
              // trip name alone: the boat prefix only comes back when two boats
              // share a trip name on the same day, and then it sits in brackets.
              const twin = groups.filter((x) => (x.tripName || '') === (g.tripName || '')).length > 1;
              // He picks a trip, not a clock. The boat comes back only when two
              // boats run a trip of the same name that day, and a plain counter
              // separates two departures of the same trip on the same boat, so
              // no two options ever read the same.
              let label = twin ? `${g.tripName || '—'} (${g.boatName || '—'})` : g.tripName || '—';
              const same = groups.filter((x) => (twin ? `${x.tripName || '—'} (${x.boatName || '—'})` : x.tripName || '—') === label);
              if (same.length > 1) label += ` (${arDigits(same.indexOf(g) + 1)})`;
              return `<option value="${esc(g.key)}" ${g.key === selTrip ? 'selected' : ''}>${esc(label)}</option>`;
            })
            .join('')}</select>
        </label>
        <div class="field-grid">
          ${textField('t-g1', 'مرشد 1', setup.guide1 || '')}
          ${textField('t-g2', 'مرشد 2', setup.guide2 || '')}
          ${textField('t-g3', 'مرشد 3', setup.guide3 || '')}
          ${textField('t-cam', 'المصوّر', setup.cameraMan || '')}
          ${textField('t-s1', 'موقع 1', siteOr(setup.site1, ds[0]))}
          ${textField('t-s2', 'موقع 2', siteOr(setup.site2, ds[1]))}
          ${textField('t-s3', 'موقع 3', siteOr(setup.site3, ds[2]))}
        </div>
        <button class="primary" id="t-save">احفظ إعداد الرحلة واطبع البوت لست</button>
        ${
          Object.values(setup).some((v) => String(v || '').trim())
            ? `<div class="btn-row" style="margin-top:8px"><button class="link" id="t-reprint">اطبع البوت لست تاني — الإعداد محفوظ</button></div>`
            : ''
        }
        <div class="hint">${esc(t2('بتحفظ الإعداد لليوم ده، والطباعة بتحصل بعد الحفظ.', 'Saves the setup for this day. Printing happens after the save.'))}</div>
      </div>`
        : `<div class="card"><div class="empty">مفيش حجوزات في اليوم ده لسه.<br>
            اختار مركب فوق عشان تطبع قائمته وتسجّل بيانات الرحلة — الورقة بتطلع فاضية عادي.</div></div>`}
      <h2 class="section">حزمة الصبح</h2>
      <div class="stack">
        <button class="primary" id="p-pack"> اطبع كل ورق الصبح — ورقة اليوم + بوت لست وإشعار لكل مركب</button>
        <p class="hint pack-status" id="pack-status" aria-live="polite"></p>
      </div>
      <p class="hint">كله بيطلع في مرة واحدة، مستند واحد: ورقة اليوم، وبعدها قائمة كل مركب عليه ضيوف، وبعدها إشعار CDWS لكل مركب من دول — مش للمركب المختار بس.</p>
      <h2 class="section">الطباعة</h2>
      <div class="stack">
        <button class="ghost" id="p-ds">${esc(formNo(state.centre, 'DS-01'))} — ${esc(t('ورقة اليوم'))} ${esc(t('لوحدها'))}</button>
      </div>
      <p class="hint center">ورقة اليوم بتطلع A4 طولي، وبتتملى لآخر الصفحة: لو المراكب أكتر من اللي الورقة تشيله، الباقي بيكمل على ورقة تانية بنفس رؤوس الأعمدة.<br>
        قائمة المركب بتطلع A4 عرضي، 20 سطر في الصفحة — وبتطلع من «إعداد الرحلة» فوق.</p>
      <div class="btn-row"><button class="ghost" data-go="#/notify">${icon('doc')} إشعار CDWS للنص</button></div>`;

    // The cards were just rebuilt; the page must not jump under his thumb while
    // he is filling the guides in.
    requestAnimationFrame(() => {
      window.scrollTo(0, keepScroll);
      requestAnimationFrame(() => window.scrollTo(0, keepScroll));
    });
    const tripSel = $('#s-trip');
    if (tripSel)
      tripSel.onchange = (e) => {
        selTrip = e.target.value;
        paint();
      };
    const saveBtn = $('#t-save');
    if (saveBtn)
      saveBtn.onclick = async () => {
      if (!sel) return;
      await saveTripSetup(date, sel.boatName, sel.tripName, {
        guide1: $('[name="t-g1"]').value.trim(),
        guide2: $('[name="t-g2"]').value.trim(),
        guide3: $('[name="t-g3"]').value.trim(),
        cameraMan: $('[name="t-cam"]').value.trim(),
        site1: $('[name="t-s1"]').value.trim(),
        site2: $('[name="t-s2"]').value.trim(),
        site3: $('[name="t-s3"]').value.trim(),
      });
      // Saving the setup is the first half of the flow: the numbers are what the
      // boat list carries, so the list prints straight after the save, with the
      // setup that was just written and not the one the screen was drawn from.
      const saved = await tripSetupFor(date, sel.boatName, sel.tripName);
      // The save is confirmed on its own line before the paper starts: a hurry
      // press must never look like it printed something it did not save.
      toast('إعداد الرحلة اتحفظ ✓ — بيطبع البوت لست');
      printBoatList({ centre: state.centre, date, boatName: sel.boatName, tripName: sel.tripName, setup: saved, rows: boatRows(sel.rows.filter((r) => !r.cancelled)) });
      logFormPrint('BL-01', { date, boatName: sel.boatName, tripName: sel.tripName, count: sel.rows.length });
    };
    // A day with nobody on it has no sheet to print. Pressing the button used to
    // do nothing at all, which left whatever was last in the print area as the
    // thing the browser printed: a guide could walk off with yesterday's list.
    const liveRows = rows.filter((r) => !r.cancelled);
    // A scheduled trip has papers even with nobody on it: the blank boat list is
    // what the boat master carries before the first guest arrives.
    const nothingToPrint = liveRows.length === 0 && groups.length === 0;
    for (const id of ['#p-ds']) {
      const btn = $(id);
      if (!btn) continue;
      btn.disabled = nothingToPrint;
      if (nothingToPrint) btn.title = 'مفيش حجوزات في اليوم ده';
    }
    const noGuests = () => {
      clearPrintArea();
      toast('مفيش حجوزات في اليوم ده — مفيش ورقة تتطبع', 'err');
    };
    $('#p-ds').onclick = () => {
      if (nothingToPrint) return noGuests();
      // Whatever the filter is showing is what prints: one boat chosen means
      // that boat's sheet, even when it has no guests on it.
      printDailyBoatSheet({ centre: state.centre, date, groups, currency: currency(), lang: 'en' });
      logFormPrint('DS-01', { date, boatName: boatFilter, tripName: '', count: liveRows.length });
    };
    // One button, one print job for the whole morning: the day sheet, a boat
    // list for every boat with guests, and a CDWS notice for every one of those
    // boats. Built as a single document and printed once — four dialogs 1.6
    // seconds apart let one sheet land on another, and the notice for the second
    // boat was never printed at all.
    // What came out of the printer, in words, on the screen: the button used to
    // just toggle and a staffer pressed it again into a second copy of the pack.
    const setPackStatus = (txt) => {
      const el = $('#pack-status');
      if (el) el.textContent = txt;
    };
    const packBtn = $('#p-pack');
    if (packBtn)
      packBtn.onclick = async () => {
        if (nothingToPrint) return noGuests();
        const withGuests = groups.filter((g) => g.rows.filter((r) => !r.cancelled).length);
        packBtn.disabled = true;
        setPackStatus('بيطبع…');
        try {
          const boats = [];
          const notices = [];
          for (const g of withGuests) {
            const st = await tripSetupFor(date, g.boatName, g.tripName);
            const rows = boatRows(g.rows.filter((r) => !r.cancelled));
            boats.push({ boatName: g.boatName, tripName: g.tripName, setup: st, rows });
            notices.push({ boatName: g.boatName, tripName: g.tripName, setup: st, rows });
          }
          printMorningPack({
            centre: state.centre,
            date,
            groups,
            currency: currency(),
            lang: 'en',
            boats,
            notices,
            onFinished: () => {
              packBtn.disabled = false;
              setPackStatus(`اتطبع: ورقة اليوم + ${packCount(notices.length, 'notice')} + ${packCount(boats.length, 'list')}`);
            },
          });
          logFormPrint('DS-01', { date, boatName: '', tripName: '', count: liveRows.length });
          for (const b of boats) logFormPrint('BL-01', { date, boatName: b.boatName, tripName: b.tripName, count: b.rows.length });
        } catch (e) {
          packBtn.disabled = false;
          setPackStatus('الطبع وقف — مفيش ورقة اتطبع. جرّب تاني.');
          throw e;
        }
      };
    // A re-print of a saved setup, and only a saved one: the link exists only
    // when this trip already has numbers on it, so it can never print a sheet
    // built from a form he has not saved.
    const reprint = $('#t-reprint');
    if (reprint)
      reprint.onclick = () => {
        if (!sel) return (clearPrintArea(), toast('مفيش رحلة مختارة', 'err'));
        printBoatList({ centre: state.centre, date, boatName: sel.boatName, tripName: sel.tripName, setup, rows: boatRows(sel.rows.filter((r) => !r.cancelled)) });
        logFormPrint('BL-01', { date, boatName: sel.boatName, tripName: sel.tripName, count: sel.rows.length });
      };
    // A trip card is the way into its own setup: the button under the trip opens
    // إعداد الرحلة for that trip, and the boat list prints when he saves it.
    document.querySelectorAll('[data-setup]').forEach((btn) => {
      // A finger that is scrolling starts on the row and ends on it. Only a
      // press that did not travel is a tap; anything else keeps the scroll
      // exactly where his thumb put it.
      let from = null;
      let moved = false;
      btn.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; moved = false; }, { passive: true });
      btn.addEventListener('pointermove', (e) => {
        if (!from) return;
        if (Math.abs(e.clientX - from.x) > 10 || Math.abs(e.clientY - from.y) > 10) moved = true;
      }, { passive: true });
      btn.onclick = async () => {
        if (moved) { moved = false; return; }
        selTrip = btn.dataset.setup;
        await paint();
        // The card is rebuilt a frame later than the call returns; wait for it
        // before putting him in front of it.
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const card = $('#trip-setup-card');
        if (card) {
          card.scrollIntoView({ block: 'start', behavior: 'smooth' });
          card.classList.add('setup-open');
          setTimeout(() => card.classList.remove('setup-open'), 1600);
        }
        const first = $('[name="t-g1"]');
        if (first) first.focus({ preventScroll: true });
      };
    });
  };

  $('#s-date').onchange = () => {
    sheetsDate = $('#s-date').value || todayISO();
    paint();
  };
  $('#s-boat').onchange = () => {
    sheetsBoat = $('#s-boat').value;
    paint();
  };
  await paint();
}

// --- the end of the seller's day --------------------------------------
// What he did today, with the detail in it: the tickets themselves line by
// line, what was cancelled, what went back, and the numbers the office asks him
// for at the door. The screen and the A4 print are drawn from the same figures,
// so what he checks on the phone is what he hands over on paper.
let closeDate = '';
// Whose day the manager is closing: 'all' or a seller's id. A seller always
// sees his own and never this picker.
let closeSeller = 'all';
// What he counted in his hand and why it differs, as he typed it. Kept across
// redraws of the close screen (a sync landing mid-count rebuilds the page) and
// dropped the moment he moves to another day or another seller: a count belongs
// to one drawer on one day.
let closeCounted = '';
// One count per sheet, keyed by the day and who the sheet is for. A manager who
// counts the whole box and then looks at one seller's sheet must not find his
// figure sitting in her count field: it belongs to the sheet it was counted
// against, so each scope keeps its own and an untouched scope stays empty.
const closeCounts = new Map();
let closeReason = '';
let closeCountedKey = '';

// The date as he reads it, with its weekday: «الأربعاء 16 ديسمبر 2026». The
// paper is Arabic whatever the app language is set to, so this does not follow
// the interface language the way the top bar does.
// The same day, in English, for a paper that leaves the building in English.
function englishDateLong(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const wd = new Date(y, m - 1, d).getDay();
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${WD[wd]} ${d} ${MO[m - 1]} ${y}`;
}

function arabicDateLong(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const wd = new Date(y, m - 1, d).getDay();
  return `${AR_WEEKDAY[wd]} ${arDigits(d)} ${AR_MONTH[m - 1]} ${arDigits(y)}`;
}

// A date dropped into a sentence follows the language of that sentence: an
// English screen showing «الأربعاء 23 ديسمبر 2026» reads as a bug, not a date.
function dateLong(iso) {
  return getLang() === 'en' ? englishDateLong(iso) : arabicDateLong(iso);
}

// Everything the day close shows and prints, worked out once.
function closeData(date, sellerId) {
  const rows = visibleBookings().filter((b) => b.tripDate === date && (!sellerId || b.sellerId === sellerId));
  const live = rows.filter((b) => !b.cancelled);
  const dead = rows.filter((b) => b.cancelled);
  const payments = state.payments || [];
  // How the money was taken: the method written with the last collection on the
  // ticket, or the one recorded when the ticket was written. Nothing is guessed
  // — a ticket with neither prints a dash.
  const methodOf = (b) => {
    const mine = payments.filter((p) => p.bookingId === b.id && !p.refund && p.method && (!sellerId || (p.byId || b.sellerId) === sellerId));
    return mine.length ? mine[mine.length - 1].method : b.payMethod || '';
  };
  // Money belongs to the day it was received. The payment rows carry their own
  // day, so a ticket dated 26 Dec and paid on the 27th shows nothing collected
  // on the 26th's sheet; its money is in the 27th's close. A ticket written
  // before the ledger existed has no rows at all, and keeps its own figure.
  const paidOnDay = (b) => {
    // A seller's close counts the money HE took on this day. A collection the
    // manager made on the same ticket is the manager's, and adding it here made
    // the seller's «تحصيل» and «اللي في إيدك» charge him for cash he never held.
    const all = payments.filter((p) => p.bookingId === b.id && !p.refund);
    const mine = sellerId ? all.filter((p) => (p.byId || b.sellerId) === sellerId) : all;
    if (!mine.length) return sellerId && b.sellerId !== sellerId ? 0 : Number(b.amountPaid || 0);
    return Math.round(mine.filter((p) => String(p.day || dayOf(p.at)) === date).reduce((n, p) => n + Number(p.amount || 0), 0) * 100) / 100;
  };
  const liveRows = live.map((b) => ({
    serial: b.serial || '',
    guest: partyLabel(b),
    trip: b.tripName || '',
    boat: boatPair(b.boatName) || b.boatName || '',
    place: [b.hotel, b.room].filter(Boolean).join(' / '),
    pax: partySize(b),
    total: Number(b.price || 0),
    paid: paidOnDay(b),
    // Still owed is never negative on the paper either: a ticket that took in
    // more than its price owes nothing, and the surplus has its own box. A
    // balance the manager wrote off is not owed at all: it carries no figure and
    // is named on its own line, so the paper and the screen say the same thing.
    due: b.writtenOff ? 0 : Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100),
    wo: !!b.writtenOff,
    cur: b.currency || currency(),
    method: methodOf(b),
    // Who sold it. The close paper does not print this, but the accounts file
    // does, and it is the same row of the same day either way.
    seller: b.sellerName || '',
    sellerId: b.sellerId || '',
  }));
  // A balance the manager wrote off is money that never arrived. The record of
  // the day has to carry it line by line, or the paper and the log say a €90
  // ticket came to nothing for no stated reason.
  const woRows = live
    .filter((b) => b.writtenOff)
    .map((b) => {
      const w = b.writtenOff || {};
      return {
        serial: b.serial || '',
        guest: partyLabel(b),
        amount: Number(w.amount || 0),
        cur: w.currency || b.currency || currency(),
        by: w.byName || '',
        reason: w.reason || '',
        at: w.at || '',
      };
    });
  // The gate promises that anything decided after the day was closed is marked
  // «بعد التقفيل» on the screens. The mark is read from the day's saved closes:
  // a row whose own time is later than the first close happened after it.
  const firstCloseAt = (() => {
    const rows = (state.daycloses || []).filter((r) => r.date === date && (sellerId ? r.sellerId === sellerId || r.allSellers : true));
    const times = rows.map((r) => String(r.at || '')).filter(Boolean).sort();
    return times[0] || '';
  })();
  // The times are compared as times: a cancellation is stamped in local time and
  // a saved close in ISO, and string order between the two shapes says nothing.
  const afterClose = (at) => {
    const a = Date.parse(String(at || ''));
    const c = Date.parse(String(firstCloseAt || ''));
    return Number.isFinite(a) && Number.isFinite(c) && a > c;
  };
  const cxlRows = dead.map((b) => {
    const c = b.cancelled || {};
    return {
      serial: b.serial || '',
      guest: partyLabel(b),
      amount: Number(c.moneyAmount || 0),
      cur: c.moneyCurrency || b.currency || currency(),
      by: c.byName || '',
      after: afterClose(c.at),
      reason: `${c.reasonLabel || c.reason || moneyWord(c.money) || ''}${c.movedTo ? ' · → ' + c.movedTo : ''}`.trim(),
      reasonEn: (() => {
        const en = reasonEnglish(c.reasonCode, c.reasonLabel || c.reason);
        if (en) return en + (c.movedTo ? ` · to ${c.movedTo}` : '');
        const note = String(c.reason || '').trim();
        return note + (c.movedTo ? ` · to ${c.movedTo}` : '');
      })(),
    };
  });
  // Money that went back is a row in the ledger, whatever wrote it: a
  // cancellation refund, a price approval, or anything added later. Reading it
  // from the cancellations alone left the price refund off this table and off
  // the total, while the drawer and the net figure — which do read the ledger —
  // counted it, so the same sheet said two different things about one day.
  const dayOf = (iso) => String(iso || '').slice(0, 10);
  const backRows = payments
    .filter((p) => p.refund && (p.day === date || dayOf(p.at) === date))
    .map((p) => {
      const b = state.bookings.find((x) => x.id === p.bookingId) || null;
      // A seller's sheet carries his own money and nothing else: the drawer and
      // the ticket table were already scoped by the ticket's seller, and this
      // table was not, so another seller's refunds printed on his paper while
      // the refund figure above them left them out. Same rule as the drawer: a
      // refund belongs to the ticket it went back on, and a refund with no
      // ticket at all has no seller to hide it behind.
      if (sellerId && b && b.sellerId !== sellerId) return null;
      const c = (b && b.cancelled) || {};
      // The reason names what actually wrote the row: a cancellation says why
      // the guest left, a price approval says the manager approved a new price.
      const refundReason = c.money === 'refunded' && Number(c.moneyAmount || 0) === Math.abs(Number(p.amount || 0))
        ? `${c.reasonLabel || c.reason || ''}`.trim()
        : t('وافق على السعر');
      const reason = refundReason;
      const reasonEn =
        refundReason === t('وافق على السعر')
          ? 'Price approved'
          : reasonEnglish(c.reasonCode, c.reasonLabel || c.reason) || String(c.reason || '').trim();
      return {
        serial: (b && b.serial) || p.serial || '',
        guest: b ? partyLabel(b) : '',
        amount: Math.abs(Number(p.amount || 0)),
        cur: p.currency || (b && b.currency) || currency(),
        method: p.method || '',
        after: afterClose(p.at),
        reason,
        reasonEn,
      };
    })
    .filter(Boolean);
  // Cash that came in today on a ticket from another day: it is not on today's
  // table, because that table is the day's own trips, and it is not on the other
  // day's close either, because it was not received then. It gets its own line
  // and its own place in the collected total.
  const crossRows = payments
    .filter((p) => !p.refund && String(p.day || dayOf(p.at)) === date)
    .map((p) => ({ p, b: state.bookings.find((x) => x.id === p.bookingId) || null }))
    .filter(({ b }) => b && String(b.tripDate || '').slice(0, 10) !== date)
    // The same scope as every other table on this sheet: cash that came in today
    // on another day's ticket is his only if the ticket is his.
    .filter(({ b }) => !(sellerId && b && b.sellerId !== sellerId))
    .map(({ p, b }) => ({
      serial: b.serial || p.serial || '',
      guest: partyLabel(b),
      tripDate: String(b.tripDate || '').slice(0, 10),
      amount: Number(p.amount || 0),
      cur: p.currency || b.currency || currency(),
      method: p.method || '',
    }));
  const crossTotals = (() => {
    const m = new Map();
    for (const r of crossRows) m.set(r.cur, Math.round(((m.get(r.cur) || 0) + r.amount) * 100) / 100);
    return [...m.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  })();
  const addTotals = (a, b2) => {
    const m = new Map();
    for (const r of a) m.set(r.cur, (m.get(r.cur) || 0) + Number(r.total || 0));
    for (const r of b2) m.set(r.cur, (m.get(r.cur) || 0) + Number(r.total || 0));
    return [...m.entries()].map(([cur, total]) => ({ cur, total: Math.round(total * 100) / 100 })).sort(byCur);
  };
  const sums = {
    bookings: live.length,
    guests: live.reduce((n, b) => n + partySize(b), 0),
    cancelled: dead.length,
    // A guest who did not come is part of reconciling the day: the desk reads
    // this sheet to close the drawer, and a no-show was invisible on it.
    noShows: live.filter((b) => b.noShow).length,
    // The Paid column of this table, summed: the same rows the table lists.
    // It used to read the day's gross collected, which also counts money on a
    // ticket that was cancelled and refunded, so a table of one ticket paid
    // 1000 carried a total of 1600 under it. The day's gross has its own line
    // on the sheet and its own counter, so nothing is lost by this.
    // The same function the cash card under this figure uses, so the headline and
    // the card can never print two different numbers for the same money.
    paid: cashOn(date, sellerId || null).map((r) => ({ cur: r.cur, total: r.total })),
    // What was taken on this day's tickets: the Paid column of the table above,
    // added up. It is a different question from what came into the box today,
    // and the card that asks it printed the box figure, so the same paper said
    // €225 at the top and €80 under the table.
    // What came in today on today's tickets. It is the money that moved, not the
    // money on the tickets that survived the day: €15 taken on a ticket that was
    // later cancelled and kept still came in, and the screen showed €0 for it
    // while the paper showed €15 for the same day — two numbers for one word on
    // the same desk. Every payment row of the day's tickets counts, and a refund
    // paid today comes back out of it, so the figure is what stayed.
    taken: (() => {
      const ids = new Set(rows.map((b) => b.id));
      const m = new Map();
      for (const p of payments) {
        if (!ids.has(p.bookingId)) continue;
        if (String(p.day || dayOf(p.at)) !== date) continue;
        // A seller's close counts the money he took. A collection the manager
        // made on the same ticket belongs to the manager: without this line the
        // seller's «تحصيل» and «اللي في إيدك النهاردة» charged him for cash he
        // never held, and asked him to hand it over.
        if (sellerId && p.byId && p.byId !== sellerId) continue;
        const cur = p.currency || currency();
        // A refund row is already written as a negative amount, so it is taken
        // as a refund, never multiplied by its own sign: -35 × -1 read as +35
        // and the day's figure came out at 85 instead of 15.
        const raw = Math.abs(Number(p.amount || 0));
        const v = p.refund ? -raw : raw;
        m.set(cur, Math.round(((m.get(cur) || 0) + v) * 100) / 100);
      }
      return [...m.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
    })(),
    back: refundTotals(rows, date, sellerId || null),
    due: totalsByCurrency(dueOf(live.filter((b) => !b.writtenOff)), 'amountPaid').map((r) => ({ cur: r.cur, total: r.total })),
    wo: (() => {
      const m = new Map();
      for (const b of live) {
        if (!b.writtenOff) continue;
        const cur = (b.writtenOff && b.writtenOff.currency) || b.currency || currency();
        m.set(cur, Math.round(((m.get(cur) || 0) + Number((b.writtenOff && b.writtenOff.amount) || 0)) * 100) / 100);
      }
      return [...m.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
    })(),
    total: totalsByCurrency(live, 'price').map((r) => ({ cur: r.cur, total: r.total })),
  };
  // On the sums as well, because the screen reads the sums object.
  sums.cross = crossTotals;
  return { rows, live, dead, liveRows, cxlRows, backRows, woRows, crossRows, crossTotals, sums };
}

// A figure per currency on its own line: two currencies are never added
// together and one figure is never broken across a line.
function closeFigHtml(list) {
  if (!list.length) return `<span class="cf-fig">${esc(money(0, currency()))}</span>`;
  return list.map((r) => `<span class="cf-fig">${esc(money(r.total, r.cur))}</span>`).join('');
}

function closeTableHtml(d) {
  // The total row of the table above it: the same three figures, summed over the
  // same rows. It printed the pax count and then three empty cells, so a money
  // table ended in a total that was not a total.
  const closeTableSum = (key) => {
    const m = new Map();
    for (const r of d.liveRows) {
      const cur = r.cur || currency();
      m.set(cur, Math.round(((m.get(cur) || 0) + Number(r[key] || 0)) * 100) / 100);
    }
    const list = [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCur);
    if (!list.length) return esc(money(0, currency()));
    return list.map((r) => esc(money(r.total, r.cur))).join(' · ');
  };
  const body = d.liveRows
    .map(
      (r) => `<tr>
        <td class="ct-ser" dir="ltr">${esc(r.serial || '—')}</td>
        <td class="ct-guest">${esc(r.guest || '—')}</td>
        <td>${esc(r.trip || '—')}</td>
        <td>${esc(r.boat || '—')}</td>
        <td class="ct-place">${esc(r.place || '—')}</td>
        <td class="ct-num" dir="ltr">${esc(r.pax)}</td>
        <td class="ct-money" dir="ltr">${esc(money(r.total, r.cur))}</td>
        <td class="ct-money" dir="ltr">${esc(money(r.paid, r.cur))}</td>
        <td class="ct-money" dir="ltr">${esc(money(r.due, r.cur))}</td>
        <td class="ct-method">${esc(payMethodLabel(r.method) || t('مش مسجّل'))}</td>
      </tr>`,
    )
    .join('');
  return `<div class="close-scroll"><table class="close-table">
    <thead><tr>
      <th>السيريال</th><th>اسم الضيف</th><th>الرحلة</th><th>المركب</th><th class="ct-place">الفندق / الأوضة</th>
      <th class="ct-num">أفراد</th><th class="ct-money">الإجمالي</th><th class="ct-money">المدفوع</th><th class="ct-money">الباقي</th><th class="ct-method">الدفع</th>
    </tr></thead>
    <tbody>${body || '<tr><td colspan="10" class="ct-empty">مفيش تكتات على اسمك في اليوم ده</td></tr>'}</tbody>
    <tfoot><tr>
      <td colspan="5">${esc(t('الإجمالي'))} — ${esc(countPhrase(d.liveRows.length, 'ticket'))}</td>
      <td class="ct-num" dir="ltr">${esc(d.liveRows.reduce((n, r) => n + Number(r.pax || 1), 0))}</td>
      <td class="ct-money" dir="ltr">${closeTableSum('total')}</td>
      <td class="ct-money" dir="ltr">${closeTableSum('paid')}</td>
      <td class="ct-money" dir="ltr">${closeTableSum('due')}</td>
      <td></td>
    </tr></tfoot>
  </table></div>`;
}

function closeMiniHtml(title, head, rows, empty) {
  // A table with nothing in it is not a table: «الاسترجاع — 0» followed by «مفيش
  // استرجاع في اليوم ده» takes a card's height on the screen to say nothing.
  if (!rows) return '';
  return `<div class="card close-mini">
    <h3 class="close-mini-head">${esc(title)}</h3>
    <div class="close-scroll"><table class="close-table close-mini-table">
      <thead><tr>${head.map(([label, cls]) => `<th class="${cls || ''}">${esc(label)}</th>`).join('')}</tr></thead>
      <tbody>${rows || `<tr><td colspan="${head.length}" class="ct-empty">${esc(empty)}</td></tr>`}</tbody>
    </table></div>
  </div>`;
}

// One cheap number that changes whenever the money on today's tickets changes:
// how many tickets were written today, what they add up to, and how many payment
// rows and tickets the phone is holding.
function moneyFp() {
  const day = todayISO();
  let count = 0;
  let sum = 0;
  for (const b of state.bookings || []) {
    if (dayOf(b.createdAt) !== day) continue;
    count += 1;
    sum += Math.round(Number(b.amountPaid || 0) * 100);
  }
  return `${count}/${sum}/${(state.payments || []).length}/${(state.bookings || []).length}`;
}

// Which language the next paper prints in: the one picked on the print action,
// or — until one is picked — the app's own language under the standing rule.
function paperLang() {
  return state.printLang === 'ar' ? 'ar' : 'en';
}
// The language choice sits on the print action itself, beside the button that
// prints: a paper is printed by whoever is holding the phone at that moment,
// and the last choice is remembered for the next one.
function printLangSeg(id) {
  return `<div class="seg s2 print-lang" id="${id}">
      <button type="button" class="seg-item${paperLang() === 'ar' ? ' on' : ''}" data-plang="ar">عربي</button>
      <button type="button" class="seg-item${paperLang() === 'en' ? ' on' : ''}" data-plang="en">English</button>
    </div>`;
}
function bindPrintLang(sel) {
  const wrap = typeof sel === 'string' ? $(sel) : sel;
  if (!wrap) return;
  for (const b of wrap.querySelectorAll('[data-plang]')) {
    b.onclick = async () => {
      await setPaperLang(b.dataset.plang);
      for (const x of wrap.querySelectorAll('[data-plang]')) x.classList.toggle('on', x === b);
    };
  }
}
// The slip for one handover, built from the handover record itself: the
// tickets that were handed, the money on each, the day, and who takes it. A
// pending handover has no receiver yet — that line is signed by hand — so the
// slip prints it empty rather than guessing a name.
function handoverSlipFor(h) {
  const rows = (h.tickets || []).map((id) => state.bookings.find((b) => b.id === id)).filter(Boolean);
  const trips = [...new Set(rows.map((b) => b.tripName).filter(Boolean))];
  const boats = [...new Set(rows.map((b) => b.boatName).filter(Boolean))];
  const confirmed = h.status === 'confirmed';
  const recRole = confirmed ? h.receiverRole : '';
  return {
    centre: state.centre,
    date: String(h.day || String(h.at || '').slice(0, 10)).slice(0, 10),
    printTime: fmtTime(h.at || new Date().toISOString()),
    trip: trips.length === 1 ? trips[0] : '',
    boat: boats.length === 1 ? boats[0] : '',
    sellerName: h.sellerName || '',
    receiverName: confirmed ? h.receiverName || '' : '',
    receiverRole: recRole ? roleLabel(recRole) : '',
    tickets: rows.map((b) => ({
      serial: b.serial,
      guest: `${b.firstName || ''} ${b.lastName || ''}`.trim() || b.guestName || '',
      amount: ticketCash(b),
      cur: b.currency || currency(),
    })),
    totals: h.amount || [],
    lang: paperLang(),
  };
}
// «استلمت € 190 من ريم»: one line per pending handover, the height of a stat
// tile, and one small action at the end of it. The slip is not printed from
// here: the papers live in التقارير, under «أوراق التسليم».
function pendingHandoverRows() {
  // The accountant's block alone: the manager does not receive cash.
  if (!isAccountant()) return '';
  const rows = (state.handovers || []).filter((h) => h.status === 'pending');
  if (!rows.length) return '';
  return `<h2 class="section">${esc(t('مستني تأكيدك'))}</h2>
    <div class="card ho-list">
      ${rows
        .map(
          (h) => `<div class="ho-row">
        <div class="ho-row-main">
          <span class="ho-row-who">${esc(t('استلمت'))} <b dir="ltr">${esc(moneyLine(h.amount || []))}</b> ${esc(t('من'))} <b dir="auto">${esc(h.sellerName || '')}</b></span>
          <span class="ho-row-meta">${esc(fmtTime(h.at))} · ${esc(countPhrase((h.tickets || []).length, 'ticket'))}</span>
        </div>
        <button class="chip-btn" data-hv="${esc(h.id)}" type="button">${esc(t('تأكيد'))}</button>
      </div>`,
        )
        .join('')}
    </div>`;
}

// The confirmation that closes the seller's line, wherever the row is shown: the
// home screen and the accounts screen print the same line and the same button.
function bindHandoverConfirm(root = $('#app')) {
  for (const btn of root.querySelectorAll('[data-hv]')) {
    btn.onclick = async () => {
      const hv = (state.handovers || []).find((h) => h.id === btn.dataset.hv);
      if (!hv || hv.status !== 'pending') return;
      const me2 = state.account || {};
      const ok = await askOk({
        title: `${t('استلمت من')} ${hv.sellerName || ''}؟`,
        body: `${moneyLine(hv.amount || [])} — ${countPhrase((hv.tickets || []).length, 'ticket')}. ${t('التأكيد بيتكتب باسمك ووقته، وبيه يتقفل خط البائع.')}`,
        ok: t('استلمت'),
      });
      if (!ok) return;
      const at = new Date().toISOString();
      for (const tid of hv.tickets || []) {
        await patchBk(tid, { handover: { at, byId: me2.id, byName: me2.name, byRole: me2.role || '' } });
      }
      await store.put('handover', { ...hv, status: 'confirmed', receiverId: me2.id, receiverName: me2.name, receiverRole: me2.role || '', confirmedAt: at }, hv.id);
      await logEvent(`${t('استلم')} ${me2.name} ${moneyLine(hv.amount || [])} ${t('من')} ${hv.sellerName || ''}`, { kind: 'handover', targetId: hv.id });
      await reload();
      syncNow();
      toast(t('اتسجل الاستلام'), 'ok');
      route(location.hash || '#/home');
    };
  }
}

async function setPaperLang(v) {
  state.printLang = v === 'ar' ? 'ar' : 'en';
  try {
    await meta.set('printLang', state.printLang);
  } catch (e) {}
}

// The ticket line's date: day and month, no weekday and no year — the screen
// already says the date at the top. It lives here, not inside the close screen,
// because the single-seller screen prints the same line and used to throw
// «shortDay is not defined» when it had a ticket to draw.
function shortDay(iso) {
  return arabicDateLong(String(iso || '').slice(0, 10))
    .replace(/^\S+\s+/, '')
    .replace(/\s+\d{4}$/, '');
}

function renderClose() {
  // This screen is the one that carries print rules of its own: pressing the
  // phone's print here prints the record, not the app around it.
  if (document.body) document.body.classList.add('print-close');
  // While a cancellation's two records are being written the figures are half a
  // story: the refund is on the ticket and not yet in the ledger, or the other
  // way round. Nothing here prints a number it cannot stand behind — it prints
  // «…», and comes back by itself when the write is done.
  // The write is one window; a sync landing right after it is another, and the
  // rows can be half a set for a second while it settles. So the screen also
  // asks the state to hold still: if what it is about to draw differs from what
  // it drew (or saw) a moment ago, it waits and asks again. Figures appear only
  // when two looks agree, which is the closest a screen can come to a promise.
  const fp = moneyFp();
  let settling = !!state.moneyPending;
  if (!settling && state.moneyFp !== fp) {
    settling = true;
    state.moneyFp = fp;
    clearTimeout(renderClose._t);
    renderClose._t = setTimeout(() => {
      if ((location.hash || '').startsWith('#/close')) renderClose();
    }, 800);
  }
  state.moneySettling = settling;
  if (!(isSeller() || isManager() || isAccountant() || isAssistant())) return goHome();
  const date = closeDate || todayISO();
  const me = state.account;
  // A seller closes his own day and only his own. The manager closes whoever he
  // picks, or everybody — summing every seller's tickets under the manager's own
  // name is how an argument starts over the cash box.
  const sellers = sellerChoices();
  // The accountant closes the day, not one seller's share of it: his scope is
  // always the whole centre, and he is not offered a seller to pick.
  // The assistant manager closes the day, the whole day, exactly like the
  // accountant: the seat that covers the manager's day off cannot be weaker than
  // the seller's, which was the finding on live v645.
  const picked = isSeller() ? me.id : isAccountant() || isAssistant() ? 'all' : closeSeller;
  const sellerId = picked === 'all' ? null : picked;
  const ckey = `${date}|${picked}`;
  if (ckey !== closeCountedKey) {
    closeCountedKey = ckey;
    closeCounted = closeCounts.get(ckey) || '';
    closeReason = '';
  }
  const pickedName = picked === 'all' ? 'كل البائعين' : (sellers.find((a) => a.id === picked) || {}).name || me.name;
    // «الاثنين 28 ديسمبر 2026» is too long for the ticket line and broke after
  // the year. The screen already says the date at the top, so the ticket line
  // carries the day and the month only.
  const d = closeData(date, sellerId);
  const f = d.sums;
  page(
    `<h2 class="section">تقفيل اليوم</h2>
    <div class="filters">
      <input type="date" id="cl-date" value="${esc(date)}">
      ${
        isManager()
          ? `<select id="cl-seller">
        <option value="all" ${picked === 'all' ? 'selected' : ''}>كل البائعين</option>
        ${sellers.map((a) => `<option value="${esc(a.id)}" ${picked === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
      </select>`
          : ''
      }
    </div>
    <div class="card">
      <div class="kv">
        ${kv('البائع', pickedName)}
        ${kv('التاريخ', arabicDateLong(date))}
        ${kv('وقت الطباعة', fmtTime(new Date().toISOString()))}
      </div>
    </div>
    ${(() => {
      // A day with nothing in it is one sentence, not six tiles that all say
      // zero and then three that say € 0. The drawer and the save stay, because
      // an empty day is still a day somebody counts and closes.
      const quiet =
        !f.bookings && !f.guests && !f.cancelled && !f.noShows &&
        !(f.taken && f.taken.length) && !(f.paid && f.paid.length) && !(f.back && f.back.length) && !(f.due && f.due.length);
      return quiet ? `<div class="card quiet-day"><div class="empty">${esc(t('مفيش تكتات ولا فلوس في اليوم ده لسه — الفلوس زي ما هي.'))}</div></div>` : '';
    })()}
    <div class="close-band"${(() => {
      const quiet =
        !f.bookings && !f.guests && !f.cancelled && !f.noShows &&
        !(f.taken && f.taken.length) && !(f.paid && f.paid.length) && !(f.back && f.back.length) && !(f.due && f.due.length);
      return quiet ? ' hidden' : '';
    })()}>
      <div class="cf">${statCard(f.bookings, 'booking')}</div>
      <div class="cf">${statCard(f.guests, 'guest')}</div>
      <div class="cf">${statCard(f.cancelled, 'cancel')}</div>
      ${f.noShows ? `<div class="cf">${statCard(f.noShows, 'noshow')}</div>` : ''}
      <div class="cf cf-money">${qmark('collected')}<b>${settling ? '<span class="cf-fig"><i class="spinner"></i></span>' : closeFigHtml(f.taken && f.taken.length ? f.taken : f.paid)}</b><span>${esc(t('تحصيل'))}</span></div>
      <div class="cf cf-money">${qmark('due')}<b>${settling ? '<span class="cf-fig"><i class="spinner"></i></span>' : closeFigHtml(f.due)}</b><span>${esc(t('الباقي'))}</span></div>
      <div class="cf cf-money">${qmark('refunded')}<b>${settling ? '<span class="cf-fig"><i class="spinner"></i></span>' : closeFigHtml(f.back)}</b><span>${esc(t('استرجاع'))}</span></div>
      ${f.wo && f.wo.length ? `<div class="cf cf-money">${qmark('written')}<b>${settling ? '<span class="cf-fig"><i class="spinner"></i></span>' : closeFigHtml(f.wo)}</b><span>${esc(t('مشطوب'))}</span></div>` : ''}
    </div>
    ${''}
    ${(() => {
      // تقفيل اليوم counts today's TRIPS. Money that came in today on an older
      // ticket never touched it, so a seller could hand over cash the screen
      // never mentioned. This card is the drawer: what came in today on any
      // ticket, with the part that belongs to other days named out loud.
      // Any date, not only today: a day closed late still needs its own drawer.
      // A refund writes two records — the ticket's cancelled block and the
      // negative payment row — and the figures only mean something once both are
      // in. Until then the drawer is not a number: it waits, says so, and draws
      // itself the moment the state settles. A figure he reads and hands over is
      // worth more than a figure that is fast.
      if (settling) {
        return `<div class="card cash-card"><div class="list-total">${esc(t('الصافي النهاردة على أي تكت'))}</div><div class="cash-figs"><span class="nw">…</span></div><p class="hint">${esc('بيتحدّث بعد ما الكتابة تخلص.')}</p></div>`;
      }
      // One card, one number. «الصافي النهاردة على أي تكت» was the same cashOn
      // the card above already prints, so the same figure appeared twice on one
      // screen under two names. What is left is the question he actually asks at
      // eight in the evening, in one sentence with its number in it.
      const cash = cashOn(date, sellerId);
      const drawer = cashInDrawer(date, sellerId || null);
      const figs = (list) => list.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join(' · ');
      // The count: what he actually has in his hand, typed by him. Never
      // prefilled — a prefilled count is not a count, it is the app agreeing
      // with itself. The difference and its reason appear only when the two
      // numbers disagree, so a day that balances asks him for one thing.
      const cntRow = drawer.find((r) => r.cur === currency()) || drawer[0] || { cur: currency(), total: 0 };
      // Saving is the last thing in this card and not a button at the foot of a
      // long page: the drawer, the count and the act of recording them are one
      // decision, and a manager who has counted must not have to hunt for it.
      const locked = !!(state.licence && state.licence.mode === 'readonly');
      // One close per day: whoever closes first — the accountant or the manager —
      // the day is closed for everybody, and the other finds it closed. A wrong
      // count is corrected by an amendment that says who, when, and from what to
      // what; a second close is not offered at all.
      const closedRow =
        (state.daycloses || [])
          .filter((r) => r.date === date)
          .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0] || null;
      // A closed day has no count field: the figure is on the record, and the only
      // thing left to do with it is amend it. An empty number box above a closed
      // day invites a second count that has nowhere to go.
      const countedBlock = `<div class="form close-count" style="margin-top:12px">
        ${
          closedRow
            ? ''
            : `<label>${esc(t('اللي عدّيته وسلّمته'))}<input type="number" id="cl-counted" inputmode="decimal" step="0.01" min="0" value="${esc(closeCounted)}" placeholder=""></label>
        <p class="hint" id="cl-diff" data-exp="${esc(String(Number(cntRow.total || 0)))}" data-cur="${esc(cntRow.cur)}"></p>
        <label id="cl-reason-wrap" style="display:none">${esc(t('ليه الفرق؟'))}<input type="text" id="cl-reason" value="${esc(closeReason)}" placeholder=""></label>`
        }
        ${
          isManager() || isAccountant() || isAssistant()
            ? locked
              ? `<p class="hint lockline">${esc(t('الحفظ مقفول — الاشتراك موقوف. التقفيل مش هيتسجل غير لما الاشتراك يرجع.'))}</p>`
              : closedRow
                ? `<div class="card" style="margin:0;padding:10px 12px;border:1px solid rgba(255,255,255,.12)">
                     <div style="font-size:13.5px">${esc(t('اليوم ده اتقفل خلاص'))} — ${esc(closedRow.sellerName || t('كل البائعين'))} · ${esc(fmtTime(closedRow.at))}${closedRow.counted !== null && closedRow.counted !== undefined && closedRow.counted !== '' ? ` · ${esc(t('اللي عدّيته'))} ${esc(money(Number(closedRow.counted), closedRow.countCur || currency()))}` : ''}</div>
                     <p class="hint" style="margin:6px 0 8px">${esc(t('التقفيل محفوظ ومش بيتقفل تاني. لو العدّ غلط، التصحيح بيتكتب تعديل بيقول مين عدّل، وامتى، ومن كام لكام.'))}</p>
                     <button class="chip-btn" id="cl-amend" type="button">${esc(t('عدّل العدّ'))}</button>
                     <div id="cl-amend-wrap" hidden style="margin-top:10px">
                       <label>${esc(t('العدّ الصح'))}<input type="number" id="cl-amend-count" inputmode="decimal" step="0.01" min="0" value="${esc(closedRow.counted === null || closedRow.counted === undefined ? '' : String(closedRow.counted))}"></label>
                       <label>${esc(t('ليه التعديل؟'))}<input type="text" id="cl-amend-reason" value="" placeholder=""></label>
                       <button class="primary" id="cl-amend-save" type="button">${esc(t('سجّل التعديل'))}</button>
                     </div>
                   </div>`
                : `<button class="primary" id="cl-save" type="button">${esc(t('احفظ التقفيل في السجل'))}</button>
                 <p class="hint" id="cl-save-hint">${esc(t('الحفظ بيتم بس لما تكتب اللي عدّيته — والسجل هو اللي بيحفظ اليوم.'))}</p>`
            : ''
        }
      </div>`;
      // An empty drawer is still a drawer he has to count: a seller with nothing
      // in the box signs a close that says zero. This card used to vanish here,
      // and the count field with it, so the one man who needed to write «zero»
      // had nowhere to write it and no way to save his day.
      if (!cash.length && !drawer.length) {
        return `<div class="card cash-card">
      <div class="drawer-big"><span>${dayPhrase('اللي في إيدك النهاردة — اللي هتسلّمه', 'In your hand today — what you hand over', date)}</span><b dir="ltr">${figs([{ cur: currency(), total: 0 }])}</b></div>
      ${countedBlock}
    </div>`;
      }
      // Card and transfer money is named on its own line in both branches: a day
      // that took €35 by card and gave it back by card has no cash in it at all,
      // and with the card line only on the empty-drawer branch a refund day read
      // as if the €35 had gone into the box.
      // Both sides of the machine, always: what the card took and what the card
      // gave back. A net figure alone matched neither the gross nor the day, and
      // a refund-only day printed no line at all.
      // Every card and transfer row of the day, live tickets and refunded ones
      // alike: the machine's own gross. Reading it off the ticket counters gave
      // the live tickets' share only, so a day of four card tickets with two
      // refunded read «in €70» against a terminal that took €140.
      const notCashInMap = new Map();
      for (const p of state.payments || []) {
        if (!p || p.refund) continue;
        if (String(p.day || dayOf(p.at)) !== date) continue;
        const bk = (state.bookings || []).find((b) => b.id === p.bookingId);
        if (sellerId && bk && bk.sellerId !== sellerId) continue;
        const m = p.method || (bk && bk.payMethod) || '';
        if (m !== 'card' && m !== 'transfer') continue;
        const cur = p.currency || (bk && bk.currency) || currency();
        notCashInMap.set(cur, Math.round(((notCashInMap.get(cur) || 0) + Number(p.amount || 0)) * 100) / 100);
      }
      const notCashIn = [...notCashInMap.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
      const notCashOutMap = new Map();
      for (const p of state.payments || []) {
        if (!p || !p.refund) continue;
        if (String(p.day || dayOf(p.at)) !== date) continue;
        const bk = (state.bookings || []).find((b) => b.id === p.bookingId);
        if (sellerId && bk && bk.sellerId !== sellerId) continue;
        const m = p.method || '';
        if (m !== 'card' && m !== 'transfer') continue;
        const cur = p.currency || (bk && bk.currency) || currency();
        notCashOutMap.set(cur, Math.round(((notCashOutMap.get(cur) || 0) + Math.abs(Number(p.amount || 0))) * 100) / 100);
      }
      const notCashOut = [...notCashOutMap.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
      const zeroOf = (list) => (list.length ? list : [{ cur: currency(), total: 0 }]);
      // The machine is one short line, and a day with nothing on the machine says
      // so in four words instead of printing three zeros around the sentence.
      // A row that exists only to say «nothing happened» is a row that should not
      // be there: a day with nothing on the machine says nothing at all, and a
      // day with machine money says it in one short line with no explanation and
      // no marker, because those three words are plain.
      const machineEmpty = !notCashIn.length && !notCashOut.length;
      const notCashLine = machineEmpty
        ? ''
        : `<p class="cash-line">${esc(getLang() === 'en' ? 'Card and transfer' : 'ماكينة وتحويل')}: ${esc(getLang() === 'en' ? 'in' : 'داخل')} ${figs(zeroOf(notCashIn))} · ${esc(getLang() === 'en' ? 'back' : 'رجع')} ${figs(zeroOf(notCashOut))}</p>`;
      // The sentence qualifies the cash line above it, so it names cash only:
      // card and transfer money from another day's ticket is not in that figure
      // and was never in the drawer, and naming it here read as if the box held
      // €180 when €90 of it had gone through the machine.
      const older = cashMethods(date, sellerId)
        .filter((r) => Number((r.oldM || {}).cash) > 0)
        .map((r) => ({ cur: r.cur, total: Number(r.oldM.cash) }));
      if (!drawer.length) {
        // A day that took card money and no cash printed nothing here at all,
        // so the close looked as if the drawer had never been asked about. It
        // says the two things it can stand behind: what came in, and that the
        // box holds nothing because none of it was cash.
        const zero = (cash.length ? cash : [{ cur: currency(), total: 0 }]).map((r) => ({ cur: r.cur, total: 0 }));
        // The lines have to reconcile: cash in is cash, the drawer is cash, and
        // the card money that made the day worth closing is named as itself.
        return `<div class="card cash-card">
      <div class="drawer-big"><span>${esc(dayPhrase('اللي في إيدك النهاردة — اللي هتسلّمه', 'In your hand today — what you hand over', date))}</span><b dir="ltr">${figs(zero)}</b></div>
      <p class="cash-line">${esc(dayPhrase('كاش دخل النهاردة، على أي تكت', 'Cash in today, any ticket', date))} ${figs(zero)} · ${esc(getLang() === 'en' ? 'back to guests' : 'رجع للضيوف')} ${figs(zero)}</p>
      ${countedBlock}
      ${notCashLine}
    </div>`;
      }
      // The same three numbers the paper prints, in the same order: what came in,
      // what went back, what is left. The screen and the A4 said different things
      // about the same drawer because each did its own arithmetic.
      const backMap = new Map();
      for (const p of state.payments || []) {
        if (!p || !p.refund) continue;
        if ((p.day || dayOf(p.at)) !== date) continue;
        const bk = (state.bookings || []).find((b) => b.id === p.bookingId);
        if (sellerId && bk && bk.sellerId !== sellerId) continue;
        // A refund is cash only when its own row says cash. Falling back to the
        // ticket's method called a card refund cash, and the day's «cash in»
        // then read as the money in plus the money that went back — a figure
        // that could not be counted in the box.
        if ((p.method || '') !== 'cash') continue;
        const cur = p.currency || (bk && bk.currency) || currency();
        backMap.set(cur, Math.round(((backMap.get(cur) || 0) + Math.abs(Number(p.amount || 0))) * 100) / 100);
      }
      const backList = [...backMap.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
      const grossList = drawer
        .map((r) => ({ cur: r.cur, total: Math.round((Number(r.total || 0) + (backMap.get(r.cur) || 0)) * 100) / 100 }))
        .sort(byCur);
      return `<div class="card cash-card">
      <div class="drawer-big"><span>${esc(dayPhrase('اللي في إيدك النهاردة — اللي هتسلّمه', 'In your hand today — what you hand over', date))}${qmark('drawer')}</span><b dir="ltr">${figs(drawer)}</b></div>
      <p class="cash-line">${esc(dayPhrase('كاش دخل النهاردة، على أي تكت', 'Cash in today, any ticket', date))} ${figs(grossList)} · ${esc(getLang() === 'en' ? 'back to guests' : 'رجع للضيوف')} ${figs(backList.length ? backList : [{ cur: currency(), total: 0 }])}</p>
      ${
        older.length
          ? `<p class="cash-line">${esc(getLang() === 'en' ? 'of it' : 'منها')} ${figs(older)} ${esc(getLang() === 'en' ? 'came from tickets from other days, not today\'s.' : 'على تكتات من أيام تانية، مش تكتات النهاردة.')}</p>`
          : ''
      }
      ${countedBlock}
      ${notCashLine}
    </div>`;
    })()}
    ${(() => {
      // A day gets closed and then moves: a walk-in at six, a collection on an
      // older ticket, a cancellation. The paper he signed at five no longer
      // matches the drawer, and this screen said nothing about it — the only
      // sign was the «اتقفل قبل كده» dialog at the moment he saved again, which
      // is too late if he already handed the sheet over.
      if (!sellerId) return '';
      const mine = (state.daycloses || []).filter((r) => r.date === date && r.sellerId === sellerId);
      if (!mine.length) return '';
      const last = mine.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
      const after = (state.bookings || []).filter(
        (b) => b.tripDate === date && b.sellerId === sellerId && !b.cancelled && String(b.createdAt || '') > String(last.at || ''),
      );
      const pays = (state.payments || []).filter((p) => (p.day || dayOf(p.at)) === date && String(p.at || '') > String(last.at || ''));
      const inn = new Map();
      const out = new Map();
      for (const p of pays) {
        const cur = p.currency || currency();
        const v = Number(p.amount || 0);
        if (v < 0) out.set(cur, Math.round(((out.get(cur) || 0) - v) * 100) / 100);
        else inn.set(cur, Math.round(((inn.get(cur) || 0) + v) * 100) / 100);
      }
      const figs = (m) => [...m.entries()].map(([cur, v]) => `<span class="nw">${esc(money(v, cur))}</span>`).join(' · ') || esc(money(0, currency()));
      // A label and its figure travel together: «رجع € 0» once broke after the
      // word and left the amount on the next line, reading like a stray zero.
      const pair = (label, v) => `<span class="nw">${esc(label)} ${v}</span>`;
      const moved = after.length > 0 || inn.size > 0 || out.size > 0;
      return `<div class="card close-stale${moved ? ' on' : ''}">
        <div class="list-total">${esc(moved ? t('اليوم ده اتقفل وفيه حركة بعده') : t('اليوم ده اتقفل قبل كده'))}</div>
        <p class="hint">${pair(t('آخر تقفيل محفوظ') + ' ' + fmtTime(last.at), '')} — ${pair(arDigits(last.tickets || 0) + ' ' + t('تكت'), '')} · ${pair(t('محصّل'), figsHtml(last.paid))} · ${pair(t('رجع'), figsHtml(last.refunded))}</p>
        ${moved ? `<p class="hint">${pair(t('بعده') + ':', arDigits(after.length) + ' ' + t('تكت جديد'))} · ${pair(t('دخل'), figs(inn))} · ${pair(t('رجع'), figs(out))}</p>
        <p class="hint">${esc(t('الورقة اللي اتطبعت ساعتها مش فيها ده. اطبعها تاني من سجل التقفيل عشان تبقى مطابقة.'))}</p>` : ''}
      </div>`;
    })()}
    ${
      // An empty table is not a record of nothing, it is a table with its
      // headings crushed into a narrow band over one sentence. On a day with no
      // tickets the sentence is the whole answer.
      d.liveRows.length
        ? `<h2 class="section">تفصيل التكتات</h2>
    <div class="card close-card"><div class="table-wrap">${closeTableHtml(d)}</div></div>`
        : `<div class="card"><div class="empty">${esc(t('مفيش تكتات على اسمك في اليوم ده'))}</div></div>`
    }
    <h2 class="section">الملغي والاسترجاع</h2>
    ${closeMiniHtml(
      `الملغي — ${arDigits(d.cxlRows.length)}`,
      [['السيريال'], ['الضيف'], ['المبلغ', 'ct-money'], ['اللي لغى']],
      d.cxlRows
        .map(
          (r) => `<tr>
            <td class="ct-ser" dir="ltr">${esc(r.serial || '—')}</td>
            <td class="ct-guest"><span class="cell-main">${esc(r.guest || '—')}${r.after ? ` <span class="chip">${esc(t('بعد التقفيل'))}</span>` : ''}</span><span class="cell-sub">${esc(r.reason || '—')}</span></td>
            <td class="ct-money" dir="ltr">${esc(money(r.amount, r.cur))}</td>
            <td>${esc(r.by || '—')}</td>
          </tr>`,
        )
        .join(''),
      'مفيش إلغاء في اليوم ده',
    )}
    ${closeMiniHtml(
      `الاسترجاع — ${arDigits(d.backRows.length)}`,
      [['السيريال'], ['الضيف'], ['المبلغ', 'ct-money'], ['الطريقة', 'ct-method']],
      d.backRows
        .map(
          (r) => `<tr>
            <td class="ct-ser" dir="ltr">${esc(r.serial || '—')}</td>
            <td class="ct-guest"><span class="cell-main">${esc(r.guest || '—')}${r.after ? ` <span class="chip">${esc(t('بعد التقفيل'))}</span>` : ''}</span><span class="cell-sub">${esc(r.reason || '—')}</span></td>
            <td class="ct-money" dir="ltr">${esc(money(r.amount, r.cur))}</td>
            <td class="ct-method">${esc(payMethodLabel(r.method) || t('مش مسجّل'))}</td>
          </tr>`,
        )
        .join(''),
      'مفيش استرجاع في اليوم ده',
    )}
    <p class="hint">${
      sellerId ? `الأرقام دي على تكتات ${esc(dayWords('النهاردة', date, 'ar'))} اللي عليها اسم ${esc(pickedName)}.` : `الأرقام دي على تكتات ${esc(dayWords('النهاردة', date, 'ar'))} لكل البائعين.`
    } الاسترجاع بيتشال من المحصّل، والباقي هو اللي لسه ما اتدفعش.</p>
    <div class="stack">
      <div class="seg s2 print-lang" id="cl-plang">
        <button type="button" class="seg-item${paperLang() === 'ar' ? ' on' : ''}" data-plang="ar">عربي</button>
        <button type="button" class="seg-item${paperLang() === 'en' ? ' on' : ''}" data-plang="en">English</button>
      </div>
      <button class="primary" id="cl-print"> اطبع تقفيل اليوم (A4)</button>
      <button class="ghost" id="cl-history"> سجل تقفيل الأيام</button>
    </div>`,
    { active: '', back: '#/home' },
  );
  $('#cl-date').onchange = (e) => {
    closeDate = e.target.value || todayISO();
    renderClose();
  };
  const historyBtn = $('#cl-history');
  if (historyBtn) historyBtn.onclick = () => (location.hash = '#/closes');
  const sellerSel = $('#cl-seller');
  if (sellerSel)
    sellerSel.onchange = (e) => {
      closeSeller = e.target.value || 'all';
      renderClose();
    };
  // The count on the screen: what he typed, the difference it makes, and the
  // reason the difference asks for. All three read off the same expected figure
  // the drawer line above prints, so the gap he sees is the gap that gets saved.
  const countedInput = $('#cl-counted');
  const diffLine = $('#cl-diff');
  const reasonWrap = $('#cl-reason-wrap');
  const reasonInput = $('#cl-reason');
  const expTotal = diffLine ? Number(diffLine.dataset.exp || 0) : 0;
  const expCur = diffLine ? diffLine.dataset.cur || currency() : currency();
  const countedNow = () => {
    const raw = String((countedInput && countedInput.value) || '').trim();
    if (raw === '' || !isFinite(Number(raw))) return null;
    return Math.round(Number(raw) * 100) / 100;
  };
  const diffNow = () => {
    const c = countedNow();
    return c === null ? null : Math.round((c - expTotal) * 100) / 100;
  };
  const drawDiff = () => {
    if (!diffLine) return;
    const d = diffNow();
    if (d === null || Math.abs(d) < 0.005) {
      diffLine.textContent = '';
      if (reasonWrap) reasonWrap.style.display = 'none';
      return;
    }
    diffLine.innerHTML = `${esc(t('فرق'))}${qmark('diff')}: <b dir="ltr">${esc((d > 0 ? '+' : '−') + money(Math.abs(d), expCur))}</b>`;
    if (reasonWrap) reasonWrap.style.display = '';
  };
  if (countedInput)
    countedInput.oninput = () => {
      countedInput.classList.remove('bad');
      closeCounted = countedInput.value;
      if (closeCountedKey) closeCounts.set(closeCountedKey, closeCounted);
      drawDiff();
    };
  if (reasonInput) reasonInput.oninput = () => (closeReason = reasonInput.value);
  drawDiff();
  const bindPaperLang = (sel, after) => {
    const wrap = $(sel);
    if (!wrap) return;
    for (const b of wrap.querySelectorAll('[data-plang]')) {
      b.onclick = async () => {
        await setPaperLang(b.dataset.plang);
        for (const x of wrap.querySelectorAll('[data-plang]')) x.classList.toggle('on', x === b);
        if (after) after();
      };
    }
  };
  bindPaperLang('#cl-plang');
  // The close of the whole centre is the one act that signs off every seller's
  // money: an account whose role is still in doubt does not do it.
  const clWhole = () => roleInDoubt();
  $('#cl-print').onclick = () => {
    if (clWhole()) return toast(t('الدور لسه مش متأكد على السيرفر — استنى المزامنة تظبطه'), 'err');
    // A sheet that leaves the building with a figure that was still being
    // written is worse than a sheet that waits: the paper is signed, and the
    // paper is what the office keeps. While the money is settling this prints
    // nothing and says why.
    if (state.moneyPending || state.moneySettling) return toast('الأرقام لسه بتتحدّث بعد الاسترجاع — استنى لحظة واطبع', 'err');
    printDayClose({
      centre: state.centre,
      // The paper follows the app's language: Arabic for an Arabic manager,
      // English for an English one. paperDay() picks the same day either way.
      dateLabel: paperDay(date),
      lang: paperLang(),
      dayAr: dayNameAr(date),
      dayEn: dayNameEn(date),
      sellerName: picked === 'all' ? 'All sellers' : pickedName,
      printTime: fmtTime(new Date().toISOString()),
      live: d.liveRows,
      cancelled: d.cxlRows,
      refunds: d.backRows,
      writtenOff: d.woRows,
      sums: d.sums,
      // The drawer, on the paper he signs: today's cash only, for the same
      // seller the sheet is closed for.
      // The buckets, not the total: the paper names cash, card, transfer and
      // «no method written» apart, because the line he signs is a cash count.
      cash: cashMethods(date, sellerId),
      // The paper he hands over carries the same two numbers the screen asked
      // him for: what the drawer should hold, and what he counted.
      counted: countedNow(),
      countCur: expCur,
      diff: diffNow(),
      reason: String((reasonInput && reasonInput.value) || '').trim(),
      currency: currency(),
    });
    logFormPrint('DC-01', { date, boatName: '', tripName: '', count: d.liveRows.length });
  };
  // The amendment: the same day, the same record, a corrected count and the name
  // of the person who corrected it, when, and what it was before.
  const amendBtn = $('#cl-amend');
  if (amendBtn)
    amendBtn.onclick = () => {
      const wrap = $('#cl-amend-wrap');
      if (wrap) wrap.hidden = !wrap.hidden;
    };
  const amendSave = $('#cl-amend-save');
  if (amendSave)
    amendSave.onclick = async () => {
      const row = (state.daycloses || [])
        .filter((r) => r.date === date)
        .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
      if (!row) return toast(t('اليوم ده مش مقفول'), 'err');
      const input = $('#cl-amend-count');
      const whyIn = $('#cl-amend-reason');
      const v = Number(String((input && input.value) || '').replace(',', '.'));
      const why = String((whyIn && whyIn.value) || '').trim();
      if (!Number.isFinite(v) || String((input && input.value) || '').trim() === '') {
        if (input) input.classList.add('bad');
        return toast(t('اكتب العدّ الصح'), 'err');
      }
      if (!why) {
        if (whyIn) {
          whyIn.classList.add('bad');
          try {
            whyIn.focus();
          } catch (e) {}
        }
        return toast(t('اكتب ليه التعديل — كلمة واحدة تكفي'), 'err');
      }
      const from = row.counted === null || row.counted === undefined || row.counted === '' ? null : Number(row.counted);
      const expTotal = Number(((row.expected || [])[0] || {}).total || 0);
      const gap = Math.round((v - expTotal) * 100) / 100;
      const amendment = {
        at: new Date().toISOString(),
        byId: me.id,
        byName: me.name,
        role: me.role || '',
        from,
        to: v,
        diff: gap,
        reason: why,
      };
      const next = {
        ...row,
        counted: v,
        diff: gap,
        reason: why,
        amendments: [...(row.amendments || []), amendment],
      };
      // The amendment lives on the close record itself. Writing it into the log
      // as well printed the same correction twice on the same row, in two
      // different date formats, which is how a log stops being trusted.
      await store.put('dayclose', next, row.id);
      await reload();
      syncNow();
      toast(t('اتسجل التعديل'), 'ok');
      renderClose();
    };
  const saveBtn = $('#cl-save');
  if (saveBtn) saveBtn.onclick = async () => {
    // Same rule for the record: a close saved mid-write is a wrong number in the
    // log that nobody can tell apart from a right one later.
    if (state.moneyPending || state.moneySettling) return toast('الأرقام لسه بتتحدّث بعد الاسترجاع — استنى لحظة واحفظ', 'err');
    // The count is the point of the record: a close saved without it is the
    // app's own figure written down twice. It is asked for here, not in a
    // warning that can be dismissed.
    const counted = countedNow();
    if (counted === null) {
      // The count is the record. Saying so in a toast at the foot of the screen
      // was not enough: the button looked like it had saved and the day stayed
      // out of the log. The field itself says what is missing, and the screen
      // goes to it.
      if (countedInput) {
        countedInput.classList.add('bad');
        try {
          countedInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch (e) {}
        setTimeout(() => countedInput.focus(), 220);
      }
      const hint = $('#cl-save-hint');
      if (hint) hint.textContent = 'اكتب اللي عدّيته وسلّمته الأول — اليوم مش هيتسجل من غير الرقم اللي في إيدك.';
      toast('اكتب اللي عدّيته وسلّمته الأول — اليوم مش هيتسجل من غيره', 'err');
      return;
    }
    const gap = Math.round((counted - expTotal) * 100) / 100;
    const why = String((reasonInput && reasonInput.value) || '').trim();
    if (Math.abs(gap) >= 0.005 && !why) {
      toast('اكتب ليه الفرق — كلمة واحدة تكفي', 'err');
      if (reasonInput) reasonInput.focus();
      return;
    }
    // One close per day, hard. A second row for one day is how the cash box
    // stops reconciling with the paper, so it is refused here rather than asked
    // about: the day is closed, and a wrong figure is corrected by an amendment
    // on the record that already exists.
    const allSellers = !sellerId;
    const already = (state.daycloses || []).filter((r) => r.date === date);
    if (already.length) {
      toast(t('اليوم ده اتقفل خلاص — التصحيح تعديل على التقفيل، مش تقفيل تاني'), 'err');
      const amendBtn = $('#cl-amend');
      if (amendBtn) {
        try {
          amendBtn.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch (e) {}
      }
      return;
    }
    const savedId = await store.put('dayclose', {
      id: uid(),
      date,
      sellerId: me.id,
      sellerName: me.name,
      // Who the day was closed for. A manager closing «كل البائعين» is not
      // closing his own day: the row belongs to the day, not to his name, and
      // the log must not read as if he sold every ticket in it.
      allSellers,
      tickets: f.bookings,
      guests: f.guests,
      // The figure on the screen, not a second sum of the same tickets: the
      // screen draws the collection rows, and the saved record must be the same
      // number or the paper the accountant gets disagrees with the phone.
      paid: f.taken && f.taken.length ? f.taken : f.paid,
      refunded: f.back,
      // Money that never arrived is part of the day's story: without it a saved
      // close says a €90 ticket came to nothing and gives no reason.
      written: f.wo || [],
      writtenCount: d.woRows.length,
      due: f.due,
      // The count and the drawer it was counted against, with the gap and its
      // reason: the log answers «did he hand over the drawer» without the
      // manager re-adding the day. A row written before this field existed has
      // no counted figure, and the log says so rather than inventing one.
      expected: [{ cur: expCur, total: expTotal }],
      counted,
      countCur: expCur,
      diff: gap,
      reason: Math.abs(gap) >= 0.005 ? why : '',
      at: new Date().toISOString(),
    });
    // A write can be refused by the one gate every record goes through — a
    // read-only licence, a build that is not trusted to write. Until now the
    // refusal was silent: the screen said «اتحفظ في السجل» and the log stayed
    // empty, which is a manager believing a day is closed when it is not. A
    // refused save says so and writes nothing.
    if (!savedId) {
      toast('مقدرناش نحفظ التقفيل — الحفظ مقفول دلوقتي. مفيش حاجة اتسجلت.', 'err');
      return;
    }
    const keptPaid = f.taken && f.taken.length ? f.taken : f.paid;
    // The copy follows the close, and it is taken after the close row and its
    // log line are written and the state is re-read: a copy written beside them
    // carried the day but its fingerprint came from a state that had not caught
    // up, so the backup screen said «مش فيها آخر تعديل» for up to three minutes
    // over a copy that did hold the close. Row first, then the reload, then the
    // copy, so the screen's own line is true the moment he looks at it.
    await logEvent(`${allSellers ? 'قفل يوم كل البائعين' : 'قفل يومه'}: ${f.bookings} تكت · ${moneyLine(keptPaid)} محصّل · ${moneyLine(f.back)} رجع${f.wo && f.wo.length ? ` · ${moneyLine(f.wo)} مشطوب` : ''}`, { kind: 'dayclose', targetId: date });
    await reload();
    await autoBackup(true).catch(() => {});
    // The confirmation comes after the redraw: it is its own box, so it stays on
    // the screen instead of going with the page the redraw replaced.
    toast(`${t('اتحفظ التقفيل')} — ${countPhrase(f.bookings, 'ticket')} · ${moneyLine(keptPaid)}`);
    syncNow();
  };
}

// --- close history ------------------------------------------------------
//
// Every day a seller closed, as he closed it: the date, who closed it, how many
// tickets, what was collected, what went back and what was still owed. «احفظ في
// السجل» used to leave no trace he could look at, so a second close of the same
// day was invisible and a lost paper was the only record.
// Each figure on its own, unbreakable: «€ 75 · $ 0» must never come apart with
// the dollar stranded on the next line, which is what a plain join did on a
// narrow phone.
function figsHtml(list) {
  if (!list || !list.length) return esc(money(0, currency()));
  return list.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join(' · ');
}

// A close saved before paid was derived from the rows kept the folded figure in
// the record — the one number a centre hands to an accountant. Opening the log
// recomputes each stored close from the rows it was made of and writes the
// correction back, marked, so nobody wonders why a number moved.
// A saved close is a record of what happened at the moment it was signed: the
// collected figure, what went back, what was owed, the tickets and the guests.
// This used to recompute those from the live rows every time the log opened and
// write the answer back — so a ticket sold after the close turned «محصّل وقت
// التقفيل €90» into €110 while the counted figure and the difference stayed at
// 90 and «مطابق», and a record that no longer added up still claimed it did.
// Nothing is recomputed now: a later sale belongs to the next close, and the
// close screen already says when a closed day has moved since.
function repairClose(r) {
  return r;
}

function renderCloses() {
  // The assistant runs the desk when the manager is away, and the log of the
  // closes is part of that job: his button dropped him on home with no word.
  // The accountant reads the close log: it is where his amendments show, and his
  // home links here. Without him on this gate the button led back to home.
  if (!(isSeller() || isManager() || isAccountant() || isAssistant())) return goHome();
  const mine = (state.daycloses || []).slice().filter((r) => isManager() || isAccountant() || isAssistant() || r.sellerId === state.account.id).map(repairClose);
  // One row per day and seller. A day closed twice used to print two identical
  // rows and leave him guessing which was the last word: the later ones are
  // «تعديل» now, and they carry what changed since the close before them.
  const byKey = new Map();
  for (const r of mine) {
    const k = `${r.date || ''}||${r.sellerId || ''}`;
    const list = byKey.get(k) || [];
    list.push(r);
    byKey.set(k, list);
  }
  const groups = [...byKey.entries()]
    .map(([k, list]) => {
      const sorted = list.slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
      const last = sorted[sorted.length - 1];
      const first = sorted[0];
      const moneyOf = (x) => (Array.isArray(x) ? x : []);
      const diff = (field) => {
        const a = moneyOf(first[field]).map((x) => Number(x.total || 0)).reduce((n, v) => n + v, 0);
        const b = moneyOf(last[field]).map((x) => Number(x.total || 0)).reduce((n, v) => n + v, 0);
        return Math.round((b - a) * 100) / 100;
      };
      return { key: k, date: last.date, last, first, count: sorted.length, dPaid: diff('paid'), dBack: diff('refunded'), dDue: diff('due') };
    })
    .sort((a, b) => String(b.last.at || '').localeCompare(String(a.last.at || '')));
  const signed = (v, cur) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v), cur || currency());
  page(
    `<h2 class="section">سجل تقفيل الأيام</h2>
    ${
      groups.length
        ? `<div class="card list">${groups
            .map((g) => {
              const r = g.last;
              const cur = (Array.isArray(r.paid) && r.paid[0] && r.paid[0].cur) || currency();
              const rev = g.count > 1;
              // The log counts the same rows the close screen counts, so a
              // manager reading «2 تكت · 3 ضيف» on the screen never finds «0»
              // on the record of that same day.
              const scoped = (state.bookings || []).filter(
                (b) => String(b.tripDate || '').slice(0, 10) === r.date && (r.allSellers || b.sellerId === r.sellerId),
              );
              // The counts are the record's own, frozen with it: a ticket sold
              // after the close belongs to the next close, and a saved day that
              // silently grows is a day nobody can reconcile.
              const dayTickets = Number.isFinite(Number(r.tickets)) ? Number(r.tickets) : scoped.filter((b) => !b.cancelled).length;
              const dayGuests = Number.isFinite(Number(r.guests)) ? Number(r.guests) : scoped.filter((b) => !b.cancelled).reduce((n, b) => n + Number(b.pax || 1), 0);
              return `<div class="row stack">
                <span class="row-main">
                  <span class="row-title">${esc(dateLong(r.date))}${rev ? ` <span class="chip">${esc(t('تعديل'))} ${esc(arDigits(g.count))}</span>` : ''}</span>
                  <span class="row-sub">${esc(r.allSellers ? 'كل البائعين' : r.sellerName || '—')} · ${esc(arDigits(dayTickets))} تكت · ${esc(arDigits(dayGuests))} ضيف</span>
                  <span class="row-sub hist-money"><span class="nw">${esc(t('محصّل وقت التقفيل'))} ${figsHtml(r.paid)}</span><span class="nw">${esc(t('رجع وقت التقفيل'))} ${figsHtml(r.refunded)}</span>${Array.isArray(r.written) && r.written.length ? `<span class="nw">${esc(t('مشطوب'))} ${figsHtml(r.written)}</span>` : ''}${Number((Array.isArray(r.due) ? r.due : []).reduce((n, x) => n + Number(x.total || 0), 0)) ? `<span class="nw">${esc(t('الباقي وقت التقفيل'))} ${figsHtml(r.due)}</span>` : ''}</span>
                  ${
                    r.counted !== null && r.counted !== undefined && r.counted !== ''
                      ? `<span class="row-sub hist-money"><span class="nw">${esc(t('المتوقع في إيدك'))} ${figsHtml(r.expected)}</span><span class="nw">${esc(t('اللي عدّيته وسلّمته'))} ${esc(money(Number(r.counted), r.countCur || cur))}</span>${
                          Math.abs(Number(r.diff || 0)) >= 0.005
                            ? `<span class="nw">${esc(t('الفرق'))} ${esc(signed(Number(r.diff), r.countCur || cur))}</span>`
                            : `<span class="nw">${esc(t('الفرق'))} ${esc(money(0, r.countCur || cur))} — ${esc(t('مطابق'))}</span>`
                        }${r.reason ? `<span class="nw">${esc(t('ليه الفرق؟'))} ${esc(r.reason)}</span>` : ''}</span>`
                      : ''
                  }
                  ${rev ? `<span class="row-sub">${esc(t('الفرق عن أول تقفيل'))}${qmark('closediff')}: <span class="nw">محصّل ${esc(signed(g.dPaid, cur))}</span> <span class="nw">رجع ${esc(signed(g.dBack, cur))}</span> <span class="nw">${esc(t('الباقي'))} ${esc(signed(g.dDue, cur))}</span></span>` : ''}
                  <span class="row-sub">اتحفظ ${esc(fmtDate(dayOf(r.at)))} ${esc(fmtTime(r.at))}${r.repairedAt ? ` · ${esc(t('اتظبط من الدفعات'))}${qmark('repaired')}` : ''}</span>
                  ${(r.amendments || [])
                    .map(
                      (a) => `<span class="row-sub">${esc(t('تعديل عدّ'))}: ${esc(a.from === null || a.from === undefined ? '—' : money(Number(a.from), r.countCur || cur))} → ${esc(money(Number(a.to), r.countCur || cur))} · ${esc(a.byName || '')} · ${esc(fmtDate(dayOf(a.at)))} ${esc(fmtTime(a.at))}${a.reason ? ` · ${esc(a.reason)}` : ''}</span>`,
                    )
                    .join('')}
                  ${(state.logs || [])
                    .filter((l) => l.kind === 'afterclose' && l.targetId === r.date)
                    .map((l) => `<span class="row-sub after-close">${esc(l.text)}</span>`)
                    .join('')}
                </span>
              </div>`;
            })
            .join('')}</div>`
        : `<div class="card"><div class="empty">${
            isSeller()
              ? esc(t('مفيش يوم اتقفل لسه — المحاسب أو المدير هو اللي بيقفل يومك، وأول ما يقفله هتلاقيه هنا.'))
              : esc(t('مفيش يوم اتقفل لسه — أول تقفيل تعمله هيظهر هنا بتاريخه ورقمه.'))
          }</div></div>`
    }`,
    { active: '', back: '#/close' },
  );
}

// --- seller month (seller only) ---------------------------------------

// --- my month, as a seller --------------------------------------------
//
// His own sales for one month and nothing else: how many trips, how many
// guests, what he collected, and the trips themselves with the date, the name,
// the guests on each and the money. The old monthly screen mixed bookings,
// rooms and hotels; this one answers the only question he asks himself.
function renderMySales() {
  if (!(isSeller() || isManager())) return goHome();
  const month = state.salesMonth || thisMonth();
  // A seller's own month is what he sold; a manager's own month is what HE sold,
  // not the centre's month — the report is where the centre's month lives.
  // Everybody sees their own month: a seller's screen must agree with her own
  // booking list, and it did not while her filter let the whole centre through.
  const mine = state.bookings
    .filter((b) => b.sellerId === state.account.id)
    .filter((b) => !b.cancelled && String(b.tripDate || '').startsWith(month));
  const guests = sum(mine, (b) => partySize(b));
  const byTrip = new Map();
  for (const b of mine) {
    const key = `${b.tripDate || ''}|${b.tripName || ''}`;
    const cur = byTrip.get(key) || { date: b.tripDate || '', trip: b.tripName || '—', rows: [], guests: 0 };
    cur.rows.push(b);
    cur.guests += partySize(b);
    byTrip.set(key, cur);
  }
  const trips = [...byTrip.values()].sort((a, b) => (a.date === b.date ? String(a.trip).localeCompare(String(b.trip)) : b.date < a.date ? -1 : 1));

  page(
    `<h2 class="section">${esc(t('مبيعاتي الشهرية'))}</h2>
    <div class="card form">
      <label>${esc(t('الشهر'))}<input type="month" id="ms-month" value="${esc(month)}"></label>
    </div>
    <div class="stat-grid">
      <div class="stat">${statCard(trips.length, 'trip')}</div>
      <div class="stat">${statCard(guests, 'guest')}</div>
      <div class="stat rev money"><b>${esc(moneyTotals(mine, 'amountPaid'))}</b><span>${esc(t('محصّل'))}</span></div>
    </div>
    <h2 class="section">${esc(t('رحلاتي'))}</h2>
    <div class="card rank-card">
      ${
        trips.length
          ? trips
              .map(
                (tr) => `<div class="rank-row">
          <span class="rank-main"><b>${esc(tr.trip)}</b><span class="rank-sub">${esc(fmtDate(tr.date))} · ${esc(countPhrase(tr.guests, 'guest'))}</span></span>
          <span class="rank-fig"><b>${esc(moneyTotals(tr.rows, 'amountPaid'))}</b><span>${esc(t('محصّل'))}</span></span>
        </div>`,
              )
              .join('')
          : `<div class="empty">${esc(t('مفيش حجوزات في الشهر ده'))}</div>`
      }
    </div>
    <p class="hint">${esc(t('حجوزاتك إنت بس، والملغي مش محسوب.'))}</p>`,
    { active: 'home', back: '#/home' },
  );

  $('#ms-month').onchange = () => {
    state.salesMonth = $('#ms-month').value || month;
    renderMySales();
  };
}



// --- manager dashboard (manager only) ---------------------------------

// --- the day, per seller --------------------------------------------------
//
// The manager's one-tap answer to "what happened today": who wrote which
// ticket, and who took the money. A ticket counts today when it was written
// today, not when the boat sails — a ticket for next week made this morning is
// this morning's work.
//
// The collected column is built from the same two sources as the home screen's
// «تحصيل النهاردة», so the two can never disagree: the collection records
// stamped today, plus the money taken at the desk when a ticket was written
// today (what it paid, less the collections already recorded against it).
function renderToday() {
  // The day's tickets are the desk's own list; the assistant runs the desk.
  if (!(isManager() || isAssistant())) return goHome();
  const day = todayISO();
  const made = state.bookings
    .filter((b) => b.tripDate === day)
    .sort((a, b) => String(a.serial || '').localeCompare(String(b.serial || '')));
  const live = made.filter((b) => !b.cancelled);
  const guests = sum(live, (b) => Number(b.pax || 1) + Number(b.infants || 0));
  const paymentsToday = (state.payments || []).filter((p) => {
    if (dayOf(p.at) !== day) return false;
    const bk = state.bookings.find((b) => b.id === p.bookingId);
    return !(bk && bk.cancelled);
  });

  // One row per person, keyed by the account id on the ticket. A ticket whose
  // seller no longer has an account keeps its own row and says so, exactly as
  // تقرير مبيعات marks one; a ticket with nobody on it is not a person at all.
  const accountById = new Map(state.accounts.map((a) => [a.id, a]));
  const people = new Map();
  const rowFor = (id, name, role) => {
    const key = id || '';
    if (!people.has(key)) {
      const acc = accountById.get(key);
      people.set(key, {
        id: key,
        name: acc ? acc.name : key ? name || '—' : 'من غير بائع',
        gone: !!key && !acc,
        role: acc ? acc.role : '',
        made: [],
        money: [],
      });
    }
    return people.get(key);
  };
  for (const a of state.accounts) rowFor(a.id, a.name, a.role);
  for (const b of live) rowFor(b.sellerId, b.sellerName, '').made.push(b);
  // The money column is the drawer: what each person took in today, on any
  // ticket, old or new.
  for (const person of people.values()) person.money = cashOn(day, person.id);
  const rows = [...people.values()]
    .filter((p) => p.made.length || p.money.length || p.role === 'seller')
    .sort((a, b) => b.made.length - a.made.length || String(a.name).localeCompare(String(b.name)));
  const allMoney = cashOn(day, null);

  page(
    `<h2 class="section">${esc(t('تكتات النهاردة'))} — ${esc(fmtDate(day))}</h2>
    <div class="stat-grid two">
      <div class="stat">${statCard(live.length, 'booking')}</div>
      <div class="stat">${statCard(guests, 'guest')}</div>
    </div>
    <div class="stat-grid one">
      <div class="stat rev money"><b class="rev-figs">${revFigs(live, 'price')}</b><span>${esc(t('محجوز النهاردة'))}</span></div>
      <div class="stat rev money"><b class="rev-figs">${(allMoney.length ? allMoney : [{ cur: currency(), total: 0 }]).map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join('')}</b><span>${esc(t('تحصيل النهاردة'))}</span></div>
    </div>
    <h2 class="section">${esc(t('البائعين النهاردة'))}</h2>
    <div class="table-wrap"><table class="mini money-table"><thead><tr>
      <th>${esc(t('البائع'))}</th><th>${esc(t('تكتات'))}</th><th>${esc(t('ضيوف'))}</th><th>${esc(t('محجوز'))}</th><th>${esc(t('حصّل'))}</th>
    </tr></thead><tbody>
      ${rows
        .map(
          (p) => `<tr><td dir="auto"><b class="cell-trip">${esc(p.name)}</b>${
            p.role ? `<span class="cell-boat">${esc(roleLabel(p.role))}</span>` : p.gone ? `<span class="cell-boat">${esc(t('محذوف'))}</span>` : ''
          }</td><td dir="auto">${p.made.length}</td><td dir="auto">${sum(p.made, (b) => Number(b.pax || 1) + Number(b.infants || 0))}</td><td dir="auto" class="money-cell">${moneyCell(p.made, 'price')}</td><td dir="auto" class="money-cell">${esc(moneyLine(p.money))}</td></tr>`,
        )
        .join('') || '<tr><td dir="auto" colspan="5">مفيش حركة النهاردة</td></tr>'}
      <tr class="tot-row"><td dir="auto"><b>${esc(t('الإجمالي'))}</b></td><td dir="auto">${live.length}</td><td dir="auto">${guests}</td><td dir="auto" class="money-cell">${moneyCell(live, 'price')}</td><td dir="auto" class="money-cell">${esc(moneyLine(allMoney))}</td></tr>
    </tbody></table></div>
    <h2 class="section">${esc(t('كل تكت على رحلات النهاردة'))}</h2>
    <div class="rows">
      ${made.map((b) => bookingRow(b, { withSeller: true })).join('') || `<div class="empty">${esc(t('مفيش تكتات النهاردة'))}</div>`}
    </div>
    <p class="hint">${esc(t('التكت بيتحسب على تاريخ الرحلة، والفلوس على تاريخ الاستلام — اللي اتدفع النهاردة حتى لو التكت لرحلة يوم تاني.'))}</p>`,
    { active: '', back: '#/manager' },
  );
  bindCancelQueue($('#app'));
}

function renderManager() {
  // The accountant's middle tab points here, so this screen is his too: the
  // dashboard of the day, its money and the way to the reports. His tab used to
  // be dead because the seat was added to the app and not to this gate.
  if (!(isManager() || isAccountant())) return goHome();
  const all = state.bookings;
  // A cancelled ticket is not a departure and not a guest on the boat. The
  // revenue card already left its money out, so counting it here made the
  // dashboard disagree with the rest of the app and with itself.
  const today = all.filter((b) => b.tripDate === todayISO() && !b.cancelled);
  const m = thisMonth();
  const monthRows = all.filter((b) => (b.tripDate || '').startsWith(m));
  const guests = sum(today, (b) => Number(b.pax || 1) + Number(b.infants || 0));
  // The revenue card counts in the money that was actually paid: one figure per
  // currency on today's bookings, each with its own symbol, and no conversion.
  // A currency nobody used today gets no line. The euro total that used to sit
  // beside it is gone: it existed only to force the day into one number.
  // The same money the day close's cash card counts: what came in today, on any
  // ticket, cancelled or not. Counting only today's live tickets' paid amounts
  // dropped a cancelled ticket's money out of the drawer figure, so the panel
  // said €0 while the cash box held the €50 the guest had paid.
  const revCards = netOn(todayISO(), isManager() ? null : (state.account && state.account.id) || null);
  // The card is an ordinary stat card in the row with the other two. Its main
  // figure is the euro total; when another currency was also paid today the
  // euro figure steps down and the others sit under it, smaller, one per line.
  // With no euro paid today the main figure is the currency that was used.
  const eurIdx = revCards.findIndex((r) => r.cur === 'EUR');
  const revMain = eurIdx >= 0 ? revCards[eurIdx] : revCards[0] || { cur: currency(), total: 0 };
  const revRest = revCards.filter((r) => r !== revMain);

  const bySeller = {};
  for (const b of monthRows) {
    const k = b.sellerId || 'unknown';
    bySeller[k] = bySeller[k] || { name: b.sellerName || '—', rows: [] };
    bySeller[k].rows.push(b);
  }
  const chartMax = Math.max(1, ...Array.from({ length: 31 }, (_, i) => monthRows.filter((b) => !b.cancelled && Number(String(b.tripDate || '').slice(8, 10)) === i + 1).length));
  const byTrip = {};
  for (const b of today) {
    const k = `${b.tripName} || ${b.boatName}`;
    byTrip[k] = byTrip[k] || { trip: b.tripName, boat: b.boatName, rows: [] };
    byTrip[k].rows.push(b);
  }

  page(
    `<h2 class="section">لوحة المدير</h2>
    <div class="stat-grid">
      <div class="stat">${statCard(groupTrips(today).length, 'trip')}</div>
      <div class="stat">${statCard(guests, 'guest')}</div>
      ${showMoney() ? `<div class="stat rev money" id="m-rev" role="button" tabindex="0"><b class="rev-figs"><span class="rev-fig main${revRest.length ? ' stepped' : ''}">${esc(money(revMain.total, revMain.cur))}</span>${revRest.map((r) => `<span class="rev-fig sub">${esc(money(r.total, r.cur))}</span>`).join('')}</b><span>${esc(t(isManager() ? 'المحصّل النهاردة — السنتر' : 'المحصّل النهاردة — بتاعك'))}</span><span class="hint tap-hint">اضغط للتفصيل</span></div>` : ''}
    </div>
    <div class="quick-row" style="margin:2px 0 6px">
      <button class="quick" data-go="#/today">${esc(t('تكتات النهاردة'))}</button>
      <button class="quick" data-go="#/report">${esc(t('تقرير مبيعات'))}</button>
      <button class="quick" data-go="#/sellerreport">${esc(t('تقرير البائعين'))}</button>
      <button class="quick" data-go="#/log">${esc(t('السجل'))}</button>
      <button class="quick" data-go="#/rank">${esc(t('الترتيب'))}</button>
      <button class="quick" data-go="#/sellers">${esc(t('الحسابات'))}</button>
      <button class="quick" data-go="#/reception">${esc(t('ورقة الرسابشن'))}</button>
    </div>
    <h2 class="section">${esc(t('الشهر'))} — ${esc(monthLabel(m))}</h2>
    <div class="card chart-card">
      <div class="chart">
        ${Array.from({ length: 31 }, (_, i) => {
          const d = i + 1;
          const n = monthRows.filter((b) => !b.cancelled && Number(String(b.tripDate || '').slice(8, 10)) === d).length;
          return `<i style="height:${Math.round((n / chartMax) * 100)}%" title="${d}: ${n}"></i>`;
        }).join('')}
      </div>
      <div class="chart-axis">${[1, 10, 20, 31].map((n) => `<span>${getLang() === 'en' ? n : arDigits(n)}</span>`).join('')}</div>
      <div class="hint">${esc(countPhrase(monthRows.filter((b) => !b.cancelled).length, 'booking'))} ${esc(t('الشهر ده'))}</div>
    </div>
    <h2 class="section">الرحلات النهاردة</h2>
    <div class="table-wrap"><table class="mini money-table"><thead><tr><th>الرحلة / المركب</th><th>حجوزات</th><th>غرف</th><th>المبلغ</th></tr></thead><tbody>
      ${Object.values(byTrip)
        .map(
          (t) =>
            `<tr><td dir="auto"><b class="cell-trip">${esc(t.trip)}</b><span class="cell-boat">${esc(t.boat)}</span></td><td dir="auto">${t.rows.filter((r) => !r.cancelled).length}</td><td dir="auto">${sum(t.rows.filter((r) => !r.cancelled), (r) => r.roomsCount)}</td><td dir="auto" class="money-cell">${moneyCell(t.rows)}</td></tr>`,
        )
        .join('') || '<tr><td dir="auto" colspan="4">مفيش حجوزات النهاردة</td></tr>'}
    </tbody></table></div>
    <h2 class="section">البائعين — ${esc(monthLabel(m))}</h2>
    <div class="table-wrap"><table class="mini money-table"><thead><tr><th>البائع</th><th>حجوزات</th><th>غرف</th><th>المبلغ</th></tr></thead><tbody>
      ${Object.values(bySeller)
        .map(
          (s) =>
            `<tr><td dir="auto">${esc(s.name)}</td><td dir="auto">${s.rows.filter((r) => !r.cancelled).length}</td><td dir="auto">${sum(s.rows.filter((r) => !r.cancelled), (r) => r.roomsCount)}</td><td dir="auto" class="money-cell">${moneyCell(s.rows)}</td></tr>`,
        )
        .join('') || '<tr><td dir="auto" colspan="4">—</td></tr>'}
    </tbody></table></div>
    <p class="hint">المدير يقدر يعدّل تكت موجود، والتعديل بيتسجل في تاريخ التكت باسمه ووقته. مفيش حذف: التكت بيتلغي ويفضل في السجل.</p>`,
    { active: 'manager', back: '#/home' },
  );
  const revEl = $('#m-rev');
  if (revEl) {
    revEl.onclick = () => revenueSheet(today);
    revEl.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') revenueSheet(today);
    };
  }
}

// The revenue card, opened: per currency, how many bookings, the total, and the
// trips that money came from. No conversion anywhere in it.
function revenueSheet(today) {
  const rows = today.filter((b) => !b.cancelled);
  const per = totalsByCurrency(rows, 'amountPaid');
  const body = per.length
    ? per
        .map((p) => {
          const trips = [
            ...new Set(
              rows.filter((b) => (b.currency || currency()) === p.cur).map((b) => `${b.tripName || '—'} · ${b.boatName || '—'}`),
            ),
          ];
          return `<div class="staff-row">
            <div class="staff-main">
              <div class="staff-name">${esc(money(p.total, p.cur))} — ${countPhrase(p.count, 'booking')}</div>
              <div class="staff-role">${trips.map((t) => esc(t)).join(' · ')}</div>
            </div>
          </div>`;
        })
        .join('')
    : `<div class="empty">مفيش حجوزات النهاردة</div>`;
  sheet(`<h2 class="section">المحصّل النهاردة — ${esc(fmtDate(todayISO()))}</h2>
    <div class="card">${body}</div>
    <p class="hint">كل عملة لوحدها: مفيش جمع بين عملتين، ومفيش تحويل.</p>`);
}

// --- sales report (manager only) --------------------------------------

function renderReport() {
  // The assistant manager runs the desk when the manager is away: the report is
  // the day's numbers, and a desk that cannot read them is not running anything.
  // The accountant reads this report: it is the only place that answers «what
  // did each seller sell, and what did he collect» for a range of days.
  if (!(isManager() || isAssistant() || isAccountant())) return goHome();
  // The picker is the staff list, not the bookings: a seller he added this
  // morning shows up before he has sold anything, and a seller with no sales
  // still gets his own (empty) report.
  // The same people the close offers: a seller, an assistant, and a name that
  // only survives on an old ticket. Ali was pickable on تقفيل اليوم and missing
  // from تقرير مبيعات, so his sales could not be read at all.
  const sellers = sellerChoices().map((a) => [a.id, a.name]);
  const known = new Map(sellers);
  const first = thisMonth() + '-01';
  page(
    `<h2 class="section">تقرير مبيعات</h2>
    <div class="card form">
      <label>البائع
        <select id="r-seller"><option value="">كل البائعين</option>${sellers.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>
      </label>
      <div class="field-grid">
        ${textField('r-from', 'من', first, { type: 'date' })}
        ${textField('r-to', 'إلى', todayISO(), { type: 'date' })}
      </div>
      ${printLangSeg('rp-plang')}
      <button class="primary" id="r-print"> طباعة التقرير (A4)</button>
    </div>
    <div id="r-preview"></div>
    <h2 class="section">${esc(t('أوراق التسليم'))}</h2>
    <div class="card" id="r-ho"></div>`,
    { active: 'manager', back: '#/manager' },
  );
  const paintHandovers = () => {
  // «أوراق التسليم»: the paper for every handover the receiver has confirmed,
  // one line each with its own print, and one button for the whole range. The
  // slip prints both languages on the sheet, so there is nothing to choose.
  const from = ($('[name=r-from]') || {}).value || '';
  const to = ($('[name=r-to]') || {}).value || '';
  const hoRows = (state.handovers || [])
    .filter((h) => h.status === 'confirmed')
    .filter((h) => {
      const d = String(h.day || String(h.at || '').slice(0, 10)).slice(0, 10);
      return (!from || d >= from) && (!to || d <= to);
    })
    .sort((a, b) => (String(a.at || '') < String(b.at || '') ? 1 : -1));
  const hoBox = $('#r-ho');
  if (hoBox) {
    hoBox.innerHTML = hoRows.length
      ? `<div class="ho-list">
          ${hoRows
            .map(
              (h) => `<div class="ho-row">
            <div class="ho-row-main">
              <span class="ho-row-who"><b dir="ltr">${esc(moneyLine(h.amount || []))}</b> ${esc(t('من'))} <b dir="auto">${esc(h.sellerName || '')}</b></span>
              <span class="ho-row-meta">${esc(fmtDate(String(h.day || String(h.at || '').slice(0, 10)).slice(0, 10)))} · ${esc(fmtTime(h.at))} · ${esc(countPhrase((h.tickets || []).length, 'ticket'))}${
                h.receiverName ? ` · ${esc(t('استلمها'))} ${esc(h.receiverName)}` : ''
              }</span>
            </div>
            <button class="chip-btn print" data-hp="${esc(h.id)}" type="button">${icon('print')} ${esc(t('اطبع'))}</button>
          </div>`,
            )
            .join('')}
        </div>
        <button class="ghost" id="r-ho-all" type="button">${icon('print')} ${esc(t('اطبع كل الأوراق'))}</button>`
      : `<div class="empty">${esc(t('مفيش أوراق تسليم في المدى ده'))}</div>`;
    for (const btn of hoBox.querySelectorAll('[data-hp]')) {
      btn.onclick = () => {
        const hv = hoRows.find((h) => h.id === btn.dataset.hp);
        if (hv) printHandoverSlip(handoverSlipFor(hv));
      };
    }
    const allHo = $('#r-ho-all');
    if (allHo) allHo.onclick = () => printHandoverSlips(hoRows.map(handoverSlipFor));
  }
  };
  const paint = () => {
    const sellerId = $('#r-seller').value;
    const from = $('[name=r-from]').value;
    const to = $('[name=r-to]').value;
    const inRange = state.bookings.filter((b) => b.tripDate >= from && b.tripDate <= to);
    // A row with no seller on it is nobody's sale: it counts in the "all
    // sellers" total and is named separately, never against one person.
    const orphans = inRange.filter((b) => !b.sellerId);
    const rows = inRange
      .filter((b) => !sellerId || b.sellerId === sellerId)
      .sort((a, b) => (a.tripDate < b.tripDate ? -1 : 1));
    const liveRows = rows.filter((r) => !r.cancelled);
    // Three figures, the way he reads a range: what was sold, what came in, and
    // what is still owed. Each keeps its own currency, so a day with euros and
    // dollars never adds the two together.
    const revT = totalsByCurrency(liveRows, 'price');
    // تقرير مبيعات stays a SALES report: what was collected on the tickets it
    // counts, not a cash statement. The refund line under it is a cash line and
    // is flagged as such rather than netted into a sales figure.
    // Money on the RECEIVED date: what came in during this range, whatever day
    // its trip is. The counts and the booked figure stay on the trip date, and
    // the sheet prints which is which.
    // The report is one sum, printed and on screen: revenue is the price of the
    // tickets it counts, paid is what those tickets have taken, balance is the
    // difference. Reading the screen's «paid» off the cash ledger made the three
    // numbers on one screen fail to subtract into each other, and made the screen
    // disagree with the paper printed from it.
    const paidT = (() => {
      const m = new Map();
      for (const r of liveRows) {
        const cur = r.currency || currency();
        m.set(cur, Math.round(((m.get(cur) || 0) + Number(r.amountPaid || 0)) * 100) / 100);
      }
      return [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCur);
    })();
    const curs = [...new Set([...revT, ...paidT].map((x) => x.cur))];
    // What is still owed is what each ticket still owes, added up: a ticket that
    // took in more than its price owes nothing, and its surplus must never
    // cancel another ticket's debt — that is how €30 of real money vanished
    // from this report while the الباقي screen still showed it.
    const dueByCur = (cur) =>
      liveRows
        .filter((b) => !b.writtenOff && (b.currency || currency()) === cur)
        .reduce((n, b) => n + Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100), 0);
    const figFor = (list, cur) => (list.find((x) => x.cur === cur) || { total: 0 }).total;
    const owedT = curs
      .map((cur) => ({ cur, total: Math.round(dueByCur(cur) * 100) / 100 }))
      .filter((x) => x.total !== 0);
    const figs = (list) =>
      (list.length ? list : [{ cur: currency(), total: 0 }]).map((r) => `<span class="rev-fig">${esc(money(r.total, r.cur))}</span>`).join('');
    $('#r-preview').innerHTML = `
      <div class="stat-grid">
        <div class="stat rev money">${qmark('revenue')}<b class="rev-figs">${figs(revT)}</b><span>${esc(t('إيراد الرحلات'))}</span></div>
        <div class="stat rev money">${qmark('collected')}<b class="rev-figs">${figs(paidT)}</b><span>${esc(t('المحصل'))}</span></div>
        <div class="stat rev money">${qmark('due')}<b class="rev-figs">${figs(owedT)}</b><span>${esc(t('الباقي'))}</span></div>
        <p class="hint" style="grid-column:1/-1">${esc(t('العد والإيراد بتاريخ الرحلة. المحصّل بتاريخ الاستلام — اللي دخل في الفترة دي.'))}</p>
      </div>
      ${reportCashNote(rows)}
      ${(() => {
        // A balance the manager wrote off is not owed any more, and the report
        // said it was: €170 against the الباقي screen's €125 on the same month.
        // It keeps its own line so the money he decided to drop is still seen.
        const wo = new Map();
        for (const b of rows) {
          if (!b.writtenOff) continue;
          const cur = (b.writtenOff && b.writtenOff.currency) || b.currency || currency();
          wo.set(cur, Math.round(((wo.get(cur) || 0) + Number((b.writtenOff && b.writtenOff.amount) || 0)) * 100) / 100);
        }
        const list = [...wo.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
        if (!list.length) return '';
        return `<p class="hint money-note"><span class="nw">${esc(t('مشطوب'))}${qmark('written')} ${esc(moneyLine(list))}</span></p>`;
      })()}
      <div class="list-total">${countPhrase(liveRows.length, 'booking')}${
        rows.length - liveRows.length ? ` · ${esc(arDigits(rows.length - liveRows.length))} ${esc(t('ملغي'))}` : ''
      }${
        !sellerId && orphans.length ? ` · منها ${orphans.length} من غير بائع` : ''
      }</div>
      <div class="table-wrap"><table class="mini report-table"><thead><tr><th>التاريخ</th><th>الرحلة</th><th>المبلغ</th></tr></thead><tbody>
        ${rows
          .map(
            (r) =>
              `<tr class="${r.cancelled ? 'cancelled-row' : ''}"><td dir="auto" class="nowrap">${esc(fmtDate(r.tripDate))}</td><td dir="auto"><span class="cell-main">${esc(r.tripName)}</span><span class="cell-sub">${esc([r.hotel, r.room ? `${t('غرفة')} ${r.room}` : ''].filter(Boolean).join(' · '))}</span></td><td dir="auto" class="nowrap">${
                r.cancelled
                  ? `<span class="cell-main">${esc(money(r.price, r.currency))}</span><span class="cell-sub">${esc(t('ملغي'))}</span>`
                  : esc(money(r.price, r.currency))
              }</td></tr>`,
          )
          .join('') || '<tr><td dir="auto" colspan="3">مفيش حجوزات</td></tr>'}
      </tbody></table></div>`;
    $('#r-print').onclick = () => {
      // An empty preview has nothing to print: printing it used to send
      // whatever document was left in the print area.
      if (!rows.length) return toast('مفيش حجوزات في المدى ده — التقرير فاضي', 'err');
      const area = $('#print-area');
      if (area) area.innerHTML = '';
      printSalesReport({
        centre: state.centre,
        sellerName: sellerId ? known.get(sellerId) || '' : 'كل البائعين',
        from,
        to,
        rows,
        currency: currency(),
        lang: paperLang(),
      });
    };
    paintHandovers();
  };
  bindPrintLang('#rp-plang');
  ['#r-seller', '[name=r-from]', '[name=r-to]'].forEach((s) => {
    $(s).oninput = paint;
    $(s).onchange = paint;
  });
  paint();
}

// --- who booked and did not turn up ------------------------------------

// One line per missed trip, newest first: name, phone, and the date, trip and
// boat that was missed. The manager can undo a mark from the booking itself.
function renderNoShow() {
  if (!isManager()) return goHome();
  const rows = visibleBookings()
    .filter((b) => b.noShow)
    .sort((a, b) => String(b.tripDate).localeCompare(String(a.tripDate)) || String(b.noShow.at || '').localeCompare(String(a.noShow.at || '')));
  page(
    `<h2 class="section">${esc(t('اللي بيحجز ومبيجيش'))}</h2>
    <div class="card">${
      rows.length
        ? rows
            .map(
              (b) => `<a class="row stack" href="#/booking/${esc(b.id)}">
          <span class="row-main">
            <span class="row-title">${esc(partyLabel(b))}</span>
            <span class="row-sub" dir="ltr">${esc(b.guestPhone || '—')}</span>
            <span class="row-sub">${esc(fmtDate(b.tripDate))} · ${esc(b.tripName || '—')} · ${esc(boatPair(b.boatName) || '—')}</span>
          </span>
          <span class="chip warn">${esc(t('مجاش'))}</span>
        </a>`,
            )
            .join('')
        : `<div class="empty">${esc(t('مفيش حد مجاش'))}</div>`
    }</div>`,
    { active: '', back: '#/home' },
  );
}

// --- staff: sellers and assistant managers (manager only) -------------

async function renderSellers() {
  if (!isManager()) return goHome();
  // Only an account that is actually locked gets the unlock button: a row of
  // «فك القفل» beside accounts that never locked reads as a fault in the app.
  // The lock lives behind an async read, and waiting for it before the screen
  // was drawn left «أضف الموظف» dead for the first moment it was open. The
  // screen is drawn and its buttons bound first; the unlock chip arrives when
  // the answer does.
  const lockedIds = new Set();
  const active = state.accounts.filter((a) => a.active !== false);
  const inactive = state.accounts.filter((a) => a.active === false);

  page(
    `<h2 class="section">الحسابات</h2>
    <div class="card">
      ${active
        .map(
          (a) => `<div class="staff-row" data-acc="${esc(a.id)}">
          <div class="staff-main">
            <div class="staff-name">${esc(a.name)}${a.id === state.account.id ? ' <span class="chip ok">حسابك</span>' : ''}</div>
            <div class="staff-role">${esc(roleLabel(a.role))}${a.createdAt ? ' · اتضاف ' + esc(whenShort(a.createdAt)) : ''}</div>
          </div>
          <div class="staff-actions">
            <button class="chip-btn" data-join-qr="${esc(a.id)}" title="${esc(t('كود دخول'))}">${esc(t('كود'))}</button>
            <button class="chip-btn" data-pin="${esc(a.id)}" title="${esc(t('رقم سري جديد'))}">${esc(t('رقم سري'))}</button>
            ${lockedIds.has(a.id) ? `<button class="chip-btn" data-unlock="${esc(a.id)}" title="${esc(t('فك القفل'))}">${esc(t('فك'))}</button>` : ''}
            ${
              a.id === state.account.id || a.role === 'manager'
                ? ''
                : `<button class="chip-btn danger" data-off="${esc(a.id)}">إيقاف</button>
            <button class="chip-btn danger" data-del-acc="${esc(a.id)}">امسح</button>`
            }
          </div>
        </div>`,
        )
        .join('')}
    </div>
    ${inactive.length
      ? `<h2 class="section">موقوفين</h2>
        <div class="card">
          ${inactive
            .map(
              (a) => `<div class="staff-row">
              <div class="staff-main">
                <div class="staff-name">${esc(a.name)}</div>
                <div class="staff-role">${esc(roleLabel(a.role))}${a.createdAt ? ' · اتضاف ' + esc(whenShort(a.createdAt)) : ''} · موقوف — مش بيدخل، وحجوزاته محفوظة</div>
              </div>
              <div class="staff-actions"><button class="chip-btn" data-on="${esc(a.id)}">رجّعه</button><button class="chip-btn danger" data-del-acc="${esc(a.id)}">امسح</button></div>
            </div>`,
            )
            .join('')}
        </div>`
      : ''}
    <h2 class="section">موظف جديد</h2>
    <div class="card form">
      <div class="field-grid">
        ${textField('n-name', 'الاسم', '', { span2: true })}
        ${selectField('n-role', `الدور`, 'seller', [['seller', 'بائع'], ['assistant', 'مساعد المدير'], ['accountant', 'محاسب']], { span2: true })}
        ${textField('n-pin', t('الرقم السري (4 أرقام)'), '', { span2: true, type: 'password', pin: true })}
      </div>
      <button class="primary" id="n-add">＋ أضف الموظف</button>
      ${
        // The proof that the press worked, where the press was. The row lands
        // above, off-screen on a phone, and a toast is gone in two seconds: he
        // pressed twice and made two identical accountants.
        state.staffAdded && Date.now() - state.staffAdded.at < 120000
          ? `<div class="ok-line" id="staff-ok">اتضاف «${esc(state.staffAdded.name)}» — ${esc(staffLabel(state.staffAdded.role))} · ظاهر في القايمة فوق</div>`
          : ''
      }
    </div>
    <p class="hint">الرقم السري بيتحفظ مشفّر ومش بيظهر تاني. لو نسيه، اعمله رقم جديد من فوق.</p>
    <p class="hint">البائع الموقوف حجوزاته وتكاته بتفضل زي ما هي وبيفضل في تقارير الشهور اللي اشتغل فيها. الاسم بيتحرر، فتقدر تعمل بائع جديد بنفس الاسم.</p>`,
    { active: 'settings', back: parentBack('#/settings') },
  );

  // Same cause as the lists: bound once, or every render adds another handler.
  if (!staffBound) {
    staffBound = true;
  on($('#app'), 'click', '[data-join-qr]', (e, t) => joinQrSheet(state.accounts.find((a) => a.id === t.dataset.joinQr)));
  on($('#app'), 'click', '[data-pin]', (e, t) => resetPinSheet(state.accounts.find((a) => a.id === t.dataset.pin)));
  on($('#app'), 'click', '[data-unlock]', async (e, el) => {
    const acc = state.accounts.find((a) => a.id === el.dataset.unlock);
    if (!acc) return;
    await pinLockSet(acc.id, null);
    await logEvent(`فك قفل الرقم السري عن ${acc.name}`, { kind: 'account', targetId: acc.id });
    toast(t('اتفك القفل'));
    renderSellers();
  });
  on($('#app'), 'click', '[data-off]', async (e, t) => {
    const acc = state.accounts.find((a) => a.id === t.dataset.off);
    if (!acc) return;
    // The confirmation is where a stop is explained now: a «؟» beside the
    // button explained it in a bubble that opened somewhere else on the screen.
    const go = await askOk({
      title: 'توقف الحساب؟',
      body: `${acc.name} — الحساب بيتقفل من الدخول، وحجوزاته وتكاته بتفضل مكانها زي ما هي، ويفضل في تقارير الشهور اللي اشتغل فيها. تقدر ترجّعه في أي وقت.`,
      ok: 'وقفه',
    });
    if (!go) return;
    await store.patch('account', acc.id, { active: false, deactivatedAt: new Date().toISOString() });
    await logEvent(`وقف حساب ${acc.name}`, { kind: 'account', targetId: acc.id });
    if (acc.verifier) await pushAccountSafe({ accountId: acc.id, name: acc.name, role: acc.role, verifier: acc.verifier, active: false });
    await reload();
    syncNow();
    toast('اتوقف');
    renderSellers();
  });
  // Taking an account off the phone for good. A stopped account still sits on
  // the chooser and in the count; this is the way to be rid of one that was made
  // twice. The tickets it wrote keep its name, so the day's papers and the
  // month's reports still read correctly after it is gone.
  on($('#app'), 'click', '[data-del-acc]', async (e, t) => {
    const acc = state.accounts.find((a) => a.id === t.dataset.delAcc);
    if (!acc || acc.id === state.account.id || acc.role === 'manager') return;
    const go = await askOk({
      title: 'امسح الحساب؟',
      body: `${acc.name} — الحساب بيتشال من التليفون ومن قايمة الدخول، ومش هيرجع تاني. تكاته وحجوزاته بتفضل باسمه في التقارير والحسابات.`,
      ok: 'امسحه',
      danger: true,
    });
    if (!go) return;
    await store.remove(acc.id);
    await logEvent(`مسح حساب ${acc.name}`, { kind: 'account', targetId: acc.id });
    // The server is told it is off as well, so a pull does not put it back.
    if (acc.verifier) await pushAccountSafe({ accountId: acc.id, name: acc.name, role: acc.role, verifier: acc.verifier, active: false }).catch(() => null);
    await reload();
    syncNow();
    toast('اتمسح');
    renderSellers();
  });
  on($('#app'), 'click', '[data-on]', async (e, t) => {
    const acc = state.accounts.find((a) => a.id === t.dataset.on);
    if (!acc) return;
    await store.patch('account', acc.id, { active: true });
    await logEvent(`رجّع حساب ${acc.name}`, { kind: 'account', targetId: acc.id });
    if (acc.verifier) await pushAccountSafe({ accountId: acc.id, name: acc.name, role: acc.role, verifier: acc.verifier, active: true });
    await reload();
    syncNow();
    toast('رجع يشتغل');
    renderSellers();
  });
  }

  $('#n-add').onclick = async (ev) => {
    // One press, one account: the button shuts the moment it is pressed, so a
    // second tap on a phone that has not redrawn yet cannot make a twin.
    const btn = ev && ev.currentTarget;
    if (btn && btn.disabled) return;
    if (btn) btn.disabled = true;
    if (await licenceLock('إضافة موظف مقفولة')) { if (btn) btn.disabled = false; return; }
    const name = $('[name="n-name"]').value.trim();
    const role = $('[name="n-role"]').value;
    const pin = $('[name="n-pin"]').value;
    if (!name) { if (btn) btn.disabled = false; return fieldError($('[name="n-name"]'), t('اكتب الاسم')); }
    if (!isPin(pin)) { if (btn) btn.disabled = false; return fieldError($('[name="n-pin"]'), t2('الرقم السري 4 أرقام بالظبط', 'The PIN is exactly 4 digits')); }
    const rec = await newPinRecord(String(pin));
    const id = uid();
    const centreKey = await meta.get('centreKey');
    const verifier = await verifierFor(await deriveAccountKey(centreKey, id, String(pin)));
    // A join token, so this employee can be handed a QR instead of the centre
    // code. It is random, it lives on the account, and it is cleared the first
    // time it is used.
    const joinToken = uid();
    const pinv = await pinVerifier(id, String(pin));
    await store.put('account', { name, role, active: true, createdAt: new Date().toISOString(), ...rec, verifier, pinv, joinToken }, id);
    await logEvent(`ضاف حساب ${name} (${staffLabel(role)})`, { kind: 'account', targetId: id });
    const pushed = await pushAccountSafe({ accountId: id, name, role, verifier, pinv, active: true });
    if (pushed && !pushed.error) await store.put('account', { name, role, active: true, createdAt: new Date().toISOString(), ...rec, verifier, pinv, verifierPushed: true, joinToken }, id);
    await reload();
    // The row he just wrote must be on the screen at once. reload() reads the
    // phone's copy and the server's list, and the server does not know this
    // account until the push lands: the first press cleared the form and showed
    // nothing, and the row turned up a press later. The account is added to the
    // list here if the read came back without it, so the screen agrees with the
    // record the moment it is written.
    if (!state.accounts.some((a) => a && a.id === id)) {
      state.accounts = state.accounts.concat([{ id, name, role, active: true, createdAt: new Date().toISOString() }]);
    }
    // If the server did not know this manager's token yet, the bulk push is what
    // makes the new account reachable from another phone.
    const onServer = !!(pushed && !pushed.error);
    state.staffAdded = { name, role, at: Date.now() };
    if (!onServer) flushVerifiers().catch(() => {});
    syncNow();
    toast(onServer ? `اتضاف ${name} — ${staffLabel(role)}` : `اتضاف ${name} على الجهاز — السيرفر مش متاح دلوقتي، والشاشة زي ما هي`, onServer ? 'ok' : 'warn');
    renderSellers();
    // The form is not wiped under his hands: what he typed stays until the add
    // is confirmed. A name that reached the phone but not the server keeps its
    // fields, so he can press again instead of typing the employee twice.
    if (!onServer) {
      const back = (sel, val) => {
        const el = $(sel);
        if (el) el.value = val;
      };
      back('[name="n-name"]', name);
      back('[name="n-role"]', role);
      back('[name="n-pin"]', String(pin));
    }
  };

  // The lock check, after the screen is up and every button on it is bound.
  (async () => {
    for (const a of state.accounts) {
      const rec = await pinLockOf(a.id).catch(() => null);
      if (!rec || lockMinutesLeft(rec) <= 0) continue;
      const row = document.querySelector(`.staff-row[data-acc="${a.id}"] .staff-actions`);
      if (row && !row.querySelector('[data-unlock]')) {
        row.insertAdjacentHTML('beforeend', `<button class="chip-btn" data-unlock="${esc(a.id)}">${esc(t('فك القفل'))}</button>`);
      }
    }
  })();
}

// --- handing an employee his phone ------------------------------------
//
// The centre code is the centre's secret: handing it to a new seller hands him
// every ticket in the place. A join QR carries the same key — it has to, or the
// phone cannot open the data — but it carries it to one person, together with
// his own account and a token that dies the first time it is used. So the
// manager shows one picture per employee, and a token that leaks is worth
// nothing after the first scan.
const JOIN_PREFIX = 'divebook-join:v1:';

function joinPayloadFor(account, centreKey) {
  const token = String((account && account.joinToken) || '');
  if (!account || !account.id || !token || !centreKey) return '';
  return `${JOIN_PREFIX}${centreKey}:${account.id}:${token}`;
}

// The same code as a link: a phone camera that is not the app still opens
// something. It opens the app, on that one account, and the PIN is all that is
// left to type. Everything after the # stays out of the server's logs.
function joinLinkFor(account, centreKey) {
  const token = String((account && account.joinToken) || '');
  if (!account || !account.id || !token || !centreKey) return '';
  const base = `${location.origin}${location.pathname}`.replace(/index\.html$/, '');
  return `${base}#/join?k=${encodeURIComponent(centreKey)}&a=${encodeURIComponent(account.id)}&t=${encodeURIComponent(token)}`;
}

function joinQrSheet(account) {
  (async () => {
    const centreKey = await meta.get('centreKey');
    const payload = joinPayloadFor(account, centreKey);
    const link = joinLinkFor(account, centreKey);
    const en = getLang() === 'en';
    const s = sheet(`<div class="pad form">
      <h3>${esc(account.name)} — ${esc(en ? 'sign-in code' : 'دخول بكود')}</h3>
      ${
        payload
          ? `<div class="qr-box" style="margin:10px auto">${qrSvg(link || payload, { size: 190 })}</div>
             ${
               link
                 ? `<div class="join-link" dir="ltr" id="jq-link">${esc(link)}</div>
                    <button class="ghost" id="jq-copy">${esc(en ? 'Copy the link' : 'انسخ اللينك')}</button>`
                 : ''
             }
             <p class="hint">${
               en
                 ? 'Photograph this code on his phone: it opens the centre on his own account, and his PIN is asked after that. The code keeps working until you make a new one, so treat a photo of it the way you treat his PIN.'
                 : `صوّر الكود ده من تليفونه: بيفتح السنتر على حسابه هو، والرقم السري بتاعه هيتطلب بعدها.
             الكود بيفضل شغال لحد ما تعمل واحد جديد — فالتعامل مع صورته زي التعامل مع الرقم السري بتاعه.`
             }</p>`
          : `<p class="warn">${esc(en ? 'No code on this account — make a new one.' : 'مفيش كود على الحساب ده — اعمل واحد جديد.')}</p>`
      }
      <button class="ghost" id="jq-new">${esc(en ? 'New code' : 'كود جديد')}</button>
      <button class="ghost" data-close>${esc(en ? 'Back' : 'رجوع')}</button>
    </div>`);
    const cp = s.el.querySelector('#jq-copy');
    if (cp)
      cp.onclick = async () => {
        try {
          await navigator.clipboard.writeText(link);
          toast(getLang() === 'en' ? 'Link copied' : 'اللينك اتنسخ');
        } catch (e) {
          const el = s.el.querySelector('#jq-link');
          if (el && window.getSelection) {
            const r = document.createRange();
            r.selectNodeContents(el);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(r);
            toast(getLang() === 'en' ? 'The link is selected — copy it' : 'اللينك متحدد — انسخه');
          }
        }
      };
    const nu = s.el.querySelector('#jq-new');
    if (nu)
      nu.onclick = async () => {
        await saveAccount(account.id, { joinToken: uid() });
        await reload();
        s.close();
        joinQrSheet(state.accounts.find((a) => a.id === account.id) || account);
        toast('كود جديد جاهز');
      };
  })();
}

// One QR, one frame: the camera opens, the first code that decodes closes it.
function scanQrOnce() {
  return new Promise((resolve) => {
    let done = false;
    let stream = null;
    let raf = 0;
    const s = sheet(`<div class="pad form">
      <h3>صوّر كود الدخول</h3>
      <video id="jq-video" playsinline muted style="width:100%;border-radius:12px;background:#000"></video>
      <label>أو الصق الكود هنا
        <input id="jq-paste" dir="ltr" autocomplete="off" spellcheck="false" placeholder="divebook-join:…">
      </label>
      <button class="ghost" id="jq-paste-go">افتح بالكود ده</button>
      <button class="ghost" data-close>رجوع</button>
    </div>`, { onClose: () => finish('') });
    const video = s.el.querySelector('#jq-video');
    const finish = (text) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      s.close();
      resolve(text);
    };
    const pasteGo = s.el.querySelector('#jq-paste-go');
    if (pasteGo)
      pasteGo.onclick = () => finish(String((s.el.querySelector('#jq-paste') || {}).value || '').trim());
    (async () => {
      try {
        await ensureQrReader();
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          toast('الكاميرا مش متاحة — الصق الكود تحت', 'err');
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream;
        await video.play();
        const canvas = document.createElement('canvas');
        const tick = () => {
          if (done) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && window.jsQR) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = window.jsQR(img.data, img.width, img.height);
            if (code && code.data) return finish(String(code.data));
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (e) {
        /* no camera: the paste field above still works */
      }
    })();
  });
}

// A scanned code, turned into a signed-in phone: the centre key, this one
// account, and the token that proves the manager meant him.
async function joinFromPayload(text) {
  let raw = String(text || '').trim();
  // A camera that is not the app opens the link, which comes back here as
  // #/join?k=…&a=…&t=…; the in-app scanner can also meet the same link. Both
  // become the payload the rest of this function already knows.
  const q = raw.indexOf('#/join?');
  if (q >= 0) {
    const params = new URLSearchParams(raw.slice(q + '#/join?'.length));
    const k = params.get('k') || '';
    const a = params.get('a') || '';
    const tk = params.get('t') || '';
    if (k && a && tk) raw = `${JOIN_PREFIX}${k}:${a}:${tk}`;
  }
  if (!raw.startsWith(JOIN_PREFIX)) return { error: 'not-a-join-code' };
  const [centreKey, accountId, token] = raw.slice(JOIN_PREFIX.length).split(':');
  if (!centreKey || !accountId || !token) return { error: 'bad-code' };
  await setSyncUrl(DEFAULT_SYNC_URL);
  // The code is checked before it is written. A wrong code used to be stored on
  // the phone first and refused a moment later, which left the device holding a
  // centre it does not have and every later invite refusing with «this app
  // already has a centre».
  const r = await fetchAccounts(centreKey);
  if (r.error) return { error: 'network' };
  const acc = (r.accounts || []).find((a) => a.id === accountId);
  if (!acc) return { error: 'no-account' };
  // The token is only enforced where the centre's account list carries one. The
  // sync worker does not carry it yet, so today the QR proves possession of the
  // centre key and the PIN proves the person; the moment the worker stores the
  // token this line starts rejecting a second scan of the same picture.
  if (acc.joinToken && String(acc.joinToken) !== String(token)) return { error: 'used' };
  await meta.set('centreKey', centreKey);
  await setCentreKey(centreKey);
  for (const a of r.accounts) {
    const id = a.id;
    await saveAccount(id, { id, name: a.name, role: a.role, active: a.active !== false, ...(a.joinToken ? { joinToken: a.joinToken } : {}) });
  }
  // One use: the token is cleared on the account itself, and that patch reaches
  // every phone. A screenshot of the same QR is worth nothing after this.
  await saveAccount(accountId, { joinToken: null });
  await reload();
  return { accountId };
}

function resetPinSheet(account) {
  if (!account) return;
  const s = sheet(`<div class="pad form">
    <h3>رقم سري جديد — ${esc(account.name)}</h3>
    <p class="muted">الرقم القديم مش بيتعرض. اكتب رقم جديد واديهوله.</p>
    <label>الرقم الجديد (4 أرقام)<input id="r-pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" data-pin-field></label>
    <button class="primary" id="r-save">احفظ</button>
  </div>`);
  $('#r-save', s.el).onclick = async () => {
    const pin = $('#r-pin', s.el).value;
    if (!isPin(pin)) return toast(t2('الرقم السري 4 أرقام بالظبط', 'The PIN is exactly 4 digits'), 'err');
    const rec = await newPinRecord(String(pin));
    const centreKey = await meta.get('centreKey');
    const verifier = await verifierFor(await deriveAccountKey(centreKey, account.id, String(pin)));
    const pinv = await pinVerifier(account.id, String(pin));
    await saveAccount(account.id, { ...rec, verifier, pinv });
    const pushed = await pushAccountSafe({ accountId: account.id, name: account.name, role: account.role, verifier, pinv, active: account.active !== false });
    if (!pushed || pushed.error) flushVerifiers().catch(() => {});
    await reload();
    syncNow();
    s.close();
    toast('اتغير');
    renderSellers();
  };
}

// --- CDWS daily trip notification: text to copy, never sent by the app ---

function cdwsFacts({ date, boatName, tripName, setup = {}, rows = [] }) {
  const divers = rows.filter((r) => !r.snorkelOnly);
  const snorkelers = rows.filter((r) => r.snorkelOnly);
  const sites = [setup.site1, setup.site2, setup.site3].filter(Boolean).join(' / ');
  const guides = [setup.guide1, setup.guide2, setup.guide3].filter(Boolean).join(' / ');
  const time = rows.map((r) => r.tripTime).filter(Boolean)[0] || (rows[0] && rows[0].slot) || '';
  // What the app could not fill in. The notice is written from what the app
  // holds and nothing is guessed to fill a gap: a blank field stays blank on the
  // paper, and he is told here exactly which ones to write in before he signs.
  const headBlank = [];
  if (!sites) headBlank.push('Sites');
  if (!guides) headBlank.push('Guides');
  if (!time) headBlank.push('Time');
  const guestBlank = [];
  rows.forEach((r, i) => {
    const miss = [];
    const name = `${r.firstName || ''} ${r.lastName || ''}`.trim() || '—';
    if (!r.nationality) miss.push('nationality');
    if (!r.passportNumber) miss.push('passport');
    if (!r.hotel) miss.push('hotel');
    if (!r.room) miss.push('room');
    if (!r.snorkelOnly) {
      if (!r.certLevel) miss.push('cert level');
      if (!r.certOrg) miss.push('cert org');
      if (r.loggedDives == null) miss.push('logged dives');
      if (!r.lastDiveDate) miss.push('last dive');
    }
    if (miss.length) guestBlank.push({ no: i + 1, name, miss });
  });
  return { date, boatName, tripName, divers, snorkelers, sites, guides, time, headBlank, guestBlank, rows };
}

function notifyText({ date, boatName, tripName, setup, rows }) {
  const f = cdwsFacts({ date, boatName, tripName, setup, rows });
  const lines = [];
  lines.push('CDWS DAILY TRIP NOTIFICATION');
  lines.push(`Centre: ${state.centre.name || '—'}`);
  lines.push(`Date: ${fmtDateEn(date)}`);
  lines.push(`Boat: ${boatPair(boatName) || '—'}`);
  lines.push(`Trip: ${tripName || '—'}   Time: ${f.time || '—'}`);
  lines.push(`Sites: ${f.sites || '—'}`);
  lines.push(`Guides: ${f.guides || '—'}`);
  lines.push(`Divers: ${f.divers.length}   Snorkelers: ${f.snorkelers.length}   Total: ${rows.length}`);
  lines.push('');
  lines.push('No. | Name | Nationality | Passport | Hotel | Room | Dive/Snorkel | Cert level | Cert org | Logged dives | Last dive');
  rows.forEach((r, i) => {
    const name = `${r.firstName || ''} ${r.lastName || ''}`.trim();
    lines.push(
      [
        i + 1,
        name || '—',
        r.nationality || '—',
        r.passportNumber || '—',
        r.hotel || '—',
        r.room || '—',
        r.snorkelOnly ? 'Snorkel' : 'Dive',
        r.snorkelOnly ? '—' : r.certLevel || '—',
        r.snorkelOnly ? '—' : r.certOrg || '—',
        r.snorkelOnly ? '—' : r.loggedDives == null ? '—' : r.loggedDives,
        r.snorkelOnly ? '—' : r.lastDiveDate ? fmtDateEn(r.lastDiveDate) : '—',
      ].join(' | '),
    );
  });
  lines.push('');
  lines.push('LEFT BLANK — fill before signing:');
  if (!f.headBlank.length && !f.guestBlank.length) lines.push('- nothing: every field is filled');
  else {
    if (f.headBlank.length) lines.push(`- ${f.headBlank.join(', ')}`);
    for (const g of f.guestBlank) lines.push(`- ${g.no} ${g.name}: ${g.miss.join(', ')}`);
  }
  return lines.join('\n');
}

// The notice as the screen shows it: the same paper the print makes, laid out
// for a phone instead of a text box. Every value comes from the same facts as
// the text, so the screen, the copied text and the paper cannot drift apart.
// The screen's own labels, in the app's language. The notice that is copied and
// printed stays English whatever the app is set to: that is the paper the
// Chamber is filed, not a screen.
const CDWS_WORDS = {
  ar: {
    title: 'إشعار الرحلة اليومي (CDWS)',
    boat: 'المركب', trip: 'الرحلة', time: 'الوقت', sites: 'المواقع', guides: 'المرشدين',
    divers: 'غواصين', snorkel: 'سنوركل', total: 'الإجمالي',
    fill: 'اكتبها قبل التوقيع', ok: 'كل الخانات مليانة — جاهز للتوقيع',
    noname: 'من غير اسم', nodetails: 'من غير بيانات', dive: 'غوص', sn: 'سنوركل',
    words: { Sites: 'المواقع', Guides: 'المرشدين', Time: 'الوقت', nationality: 'الجنسية', passport: 'جواز السفر', hotel: 'الفندق', room: 'الأوضة', 'cert level': 'المستوى', 'cert org': 'جهة الإصدار', 'logged dives': 'عدد الغطسات', 'last dive': 'آخر غطسة' },
  },
  en: {
    title: 'CDWS DAILY TRIP NOTIFICATION',
    boat: 'Boat', trip: 'Trip', time: 'Time', sites: 'Sites', guides: 'Guides',
    divers: 'Divers', snorkel: 'Snorkel', total: 'Total',
    fill: 'Fill before signing', ok: 'Every field is filled — ready to sign',
    noname: 'no name', nodetails: 'no details', dive: 'Dive', sn: 'Snorkel',
    words: {},
  },
};

function cdwsPreview(f, centre = {}) {
  const W = CDWS_WORDS[getLang() === 'en' ? 'en' : 'ar'];
  const word = (k) => W.words[k] || k;
  const gap = `<i class="cdws-gap">${esc(W.noname === 'no name' ? '—' : '—')}</i>`;
  const dash = (v) => (String(v == null ? '' : v).trim() ? esc(String(v).trim()) : gap);
  const guests = f.rows
    .map((r, i) => {
      const name = `${r.firstName || ''} ${r.lastName || ''}`.trim();
      const bits = [r.nationality, r.passportNumber, [r.hotel, r.room].filter(Boolean).join(' ')].filter(Boolean);
      return `<li><span class="cdws-no">${i + 1}</span><span class="cdws-guest"><b>${
        name ? esc(name) : `<i class="cdws-gap">${esc(W.noname)}</i>`
      }</b><span>${bits.length ? esc(bits.join(' · ')) : `<i class="cdws-gap">${esc(W.nodetails)}</i>`}</span></span><span class="cdws-kind ${
        r.snorkelOnly ? 'sn' : 'dv'
      }">${r.snorkelOnly ? W.sn : W.dive}</span></li>`;
    })
    .join('');
  const blank = [];
  if (f.headBlank.length) blank.push(esc(f.headBlank.map(word).join(' · ')));
  for (const g of f.guestBlank) blank.push(`${g.no} ${esc(g.name)}: ${esc(g.miss.map(word).join(' · '))}`);
  const rtl = getLang() !== 'en';
  return `<div class="cdws-paper" dir="${rtl ? 'rtl' : 'ltr'}">
    <div class="cdws-paper-head">
      <div>
        <div class="cdws-paper-title">${esc(W.title)}</div>
        <div class="cdws-paper-sub">${esc(String(centre.name || ''))}${centre.name ? ' · ' : ''}${esc(fmtDateEn(f.date))}</div>
      </div>
    </div>
    <div class="cdws-facts">
      <div><span>${esc(W.boat)}</span><b>${dash(boatPair(f.boatName) || f.boatName)}</b></div>
      <div><span>${esc(W.trip)}</span><b>${dash(f.tripName)}</b></div>
      <div><span>${esc(W.time)}</span><b dir="ltr">${dash(f.time)}</b></div>
      <div><span>${esc(W.sites)}</span><b>${dash(f.sites)}</b></div>
      <div><span>${esc(W.guides)}</span><b>${dash(f.guides)}</b></div>
    </div>
    <div class="cdws-counts">
      <div><b>${f.divers.length}</b><span>${esc(W.divers)}</span></div>
      <div><b>${f.snorkelers.length}</b><span>${esc(W.snorkel)}</span></div>
      <div><b>${f.rows.length}</b><span>${esc(W.total)}</span></div>
    </div>
    <ol class="cdws-guests">${guests}</ol>
    ${
      blank.length
        ? `<div class="cdws-blank"><b>${esc(W.fill)}</b><span>${blank.join(' · ')}</span></div>`
        : `<div class="cdws-ok">${esc(W.ok)}</div>`
    }
  </div>`;
}

// The same notice as a spreadsheet, laid out like the boat list: the header
// block on top (centre, date, boat, trip, time, guides, sites, the three
// counts) and the boat list's guest table under it, one row per guest. Built on
// the phone by xlsx.js: no library, no network, and that file is already in the
// service worker's cache.
function splitGuestName(r) {
  // The printed boat list's rule: the first word is the first name and the rest
  // is the family name, so "Ahmed Mohamed Hassan" does not land in one column.
  const all = `${String((r && r.firstName) || '').trim()} ${String((r && r.lastName) || '').trim()}`.trim();
  if (!all) return { first: '', last: '' };
  const bits = all.split(/\s+/);
  return { first: bits[0] || '', last: bits.slice(1).join(' ') };
}

// The boat list paper's own columns, plus one: Dive / Snorkel, which is the one
// thing the paper cannot say and the notice has to. The certification columns
// that used to follow them are gone — he wants the file to read like the paper,
// and a snorkel trip has nothing to put in them anyway.
const CDWS_COLS = [
  '# Nr.',
  'First Name',
  'Last Name',
  'Birth Date',
  'Country',
  'Sex',
  'Passport No.',
  'Hotel',
  'Room',
  'Dive / Snorkel',
  'S1',
  'S2',
  'S3',
];
// Widths in characters, read against the printed sheet: the two name columns
// carry the width so a name is never cut, the hotel gets room for "Three
// Corners", and the tick columns stay narrow because they hold one mark.
const CDWS_WIDTHS = [6, 17, 19, 12, 9, 6, 15, 25, 8, 12, 5, 5, 5];
// Everything short and factual is centred; names, hotels and certificates read
// from the left.
const CDWS_CENTER = [0, 3, 4, 5, 6, 8, 9, 10, 11, 12];

function cdwsSheet({ date, boatName, tripName, setup, rows }) {
  const divers = rows.filter((r) => !r.snorkelOnly);
  const snorkelers = rows.filter((r) => r.snorkelOnly);
  const time = rows.map((r) => r.tripTime).filter(Boolean)[0] || (rows[0] && rows[0].slot) || '—';
  const out = [];
  const key = (v) => ({ v, s: 'b' });
  out.push([{ v: state.centre.name || '', s: 'b' }]);
  out.push([{ v: 'CDWS DAILY TRIP NOTIFICATION', s: 'b' }]);
  out.push([]);
  // One line per item, in the order the paper prints them. The label sits in
  // the first-name column and the value in the family-name column, the two
  // widest ones: a long site or guide name runs on into the empty cells beside
  // it and is read whole, so nothing is cut off on a phone.
  const kv = (k, v) => out.push(['', key(k), v]);
  kv('Centre', state.centre.name || '—');
  kv('Date', fmtDateEn(date));
  kv('Boat', boatPair(boatName) || '—');
  kv('Trip', tripName || '—');
  kv('Time', time);
  kv('Camera Man', setup.cameraMan || '—');
  kv('Guide 1', setup.guide1 || '—');
  kv('Guide 2', setup.guide2 || '—');
  kv('Guide 3', setup.guide3 || '—');
  kv('Site 1', setup.site1 || '—');
  kv('Site 2', setup.site2 || '—');
  kv('Site 3', setup.site3 || '—');
  kv('Divers', divers.length);
  kv('Snorkelers', snorkelers.length);
  kv('Total', rows.length);
  out.push([]);
  const headRow = out.length;
  out.push(CDWS_COLS.slice());
  rows.forEach((r, i) => {
    const n = splitGuestName(r);
    out.push([
      i + 1,
      n.first,
      n.last,
      fmtDateEn(r.dob),
      iso3(r.nationality),
      r.sex === 'F' ? 'F' : r.sex === 'M' ? 'M' : '',
      r.passportNumber || '',
      r.hotel || '',
      r.room || '',
      r.snorkelOnly ? 'Snorkel' : 'Dive',
      '',
      '',
      '',
    ]);
  });
  return {
    name: `CDWS ${date}`.slice(0, 31),
    rows: out,
    widths: CDWS_WIDTHS,
    headRow,
    body: { from: headRow + 1, count: rows.length, center: CDWS_CENTER },
  };
}

// The ticket picture's route, for a file: the phone's own share sheet when it
// takes one, otherwise the file lands in the downloads and he sends it from
// there. Nothing leaves the device on its own.
async function shareFile(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (e) {
      // He closed the sheet: nothing was sent, and nothing is saved behind his
      // back either.
      if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'saved';
}

// The date and the boat he picked on the CDWS screen. Kept here, and kept on
// the phone, so a print, a tap on the nav or a redraw of the screen never throws
// him back to today: the screen he comes back to is the one he left.
let cdwsSel = null;

async function cdwsSelection() {
  if (cdwsSel) return cdwsSel;
  const saved = (await meta.get('cdwsSel').catch(() => null)) || {};
  // The notice is for the day he is working. It opened on a date he had picked
  // two days earlier and told him to change a date he never chose; today is the
  // default, and the field is right there when he needs another day.
  cdwsSel = {
    date: todayISO(),
    boat: String(saved.boat || ''),
  };
  return cdwsSel;
}

function cdwsRemember() {
  if (!cdwsSel) return;
  meta.set('cdwsSel', cdwsSel).catch(() => null);
}

async function renderNotify() {
  if (!(isManager() || isAssistant())) return goHome();
  const sel0 = await cdwsSelection();
  page(
    `<h2 class="section">إشعار الرحلة اليومي (CDWS)</h2>
    <div class="filters">
      <input type="date" id="n-date" value="${esc(sel0.date)}" aria-label="التاريخ">
      <select id="n-trip" style="min-width:0;width:100%;max-width:100%;text-overflow:ellipsis"><option value="">${esc(t('اختار المركب'))}</option></select>
    </div>
    <div id="n-body"></div>
    <p class="hint">إنت اللي بتبعت الإشعار وتختمه. التطبيق بيكتب النص وبيعمل ملف Excel بس، ومش بيبعت حاجة ولا بيسجل إنه اتبعت.</p>`,
    { active: '', back: '#/home' },
  );

  const paint = async () => {
    const date = $('#n-date').value || todayISO();
    const rows = state.bookings.filter((b) => b.tripDate === date);
    const groups = groupDayRows(rows);
    const sel = $('#n-trip');
    const keep = sel.value || (await cdwsSelection()).boat;
    sel.innerHTML = `<option value="">${esc(t('اختار المركب'))}</option>${groups
      .map((g) => `<option value="${esc(g.key)}">${esc(g.boatName || '—')}</option>`)
      .join('')}`;
    if (groups.some((g) => g.key === keep)) sel.value = keep;
    // The choice is written down before anything can redraw the screen: coming
    // back from the print dialog must land on the same date and the same boat.
    cdwsSel = { date, boat: sel.value || '' };
    cdwsRemember();
    const g = groups.find((x) => x.key === sel.value) || null;
    if (!g) {
      $('#n-body').innerHTML = `<div class="card"><div class="empty">${
        groups.length
          ? esc(t('اختار المركب عشان يظهر الإشعار'))
          : t2(`مفيش ضيوف على ${esc(fmtDate(date))} — غيّر التاريخ`, `No guests on ${esc(fmtDate(date))} — change the date`)
      }</div></div>`;
      return;
    }
    const setup = await tripSetupFor(date, g.boatName, g.tripName);
    const facts = cdwsFacts({ date, boatName: g.boatName, tripName: g.tripName, setup, rows: boatRows(g.rows) });
    const text = notifyText({ date, boatName: g.boatName, tripName: g.tripName, setup, rows: boatRows(g.rows) });
    $('#n-body').innerHTML = `
      ${cdwsPreview(facts, state.centre || {})}
      <div class="btn-row notify-actions">
        <button class="primary" id="n-print">${icon('doc')} اطبع الإشعار (A4)</button>
        <button class="ghost" id="n-copy">${icon('doc')} انسخ النص</button>
        <button class="ghost" id="n-xlsx">${icon('chart')} ملف Excel</button>
      </div>
      <div class="nav-space" aria-hidden="true"></div>`;
    // The screen shows the notice, not its source text: the Excel file carries
    // every field, and «انسخ النص» still copies the exact words that go out.
    // The paper version of this notice, on the same frame as every other sheet:
    // the text is for copying, this is the paper for the clipboard the coast
    // guard asks for.
    const printBtn = $('#n-print');
    if (printBtn)
      printBtn.onclick = () => {
        printCdwsNotice({ centre: state.centre, date, boatName: g.boatName, tripName: g.tripName, setup, rows: boatRows(g.rows) });
        logFormPrint('CDWS', { date, boatName: g.boatName, tripName: g.tripName, count: g.rows.length });
      };

    $('#n-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(text);
        toast('اتنسخ');
      } catch (e) {
        toast('مقدرتش أنسخ — جرّب تاني', 'warn');
      }
    };

    // The same notice as a spreadsheet. Same trip, same guests, same numbers as
    // the preview above it; nothing is recorded and nothing is sent.
    $('#n-xlsx').onclick = async () => {
      const btn = $('#n-xlsx');
      btn.disabled = true;
      try {
        const sheet = cdwsSheet({ date, boatName: g.boatName, tripName: g.tripName, setup, rows: boatRows(g.rows) });
        const safeBoat = String(g.boatName || 'trip').replace(/[\\/:*?"<>|]+/g, '-').trim();
        const filename = `cdws-${date}-${safeBoat}.xlsx`;
        const how = await shareFile(buildXlsx([sheet]), filename);
        if (how === 'shared') toast('اتفتح ملف Excel — ابعته من هناك', 'ok');
        else if (how === 'saved') toast('ملف Excel نزل على الموبايل', 'ok');
      } catch (e) {
        toast('مقدرتش أجهز ملف Excel', 'err');
      } finally {
        btn.disabled = false;
      }
    };
  };
  $('#n-date').onchange = () => {
    cdwsSel = { date: $('#n-date').value || todayISO(), boat: '' };
    cdwsRemember();
    paint();
  };
  $('#n-trip').onchange = paint;
  paint();
}

// --- boarding: scan the guest's QR ------------------------------------

// The payload is the serial and the booking id. The lookup is local: every
// booking this device holds is checked, so a scan works with no signal.
function findByPayload(text) {
  // A ticket that carries the guest's link is the same ticket: the token is the
  // key, and it is on the booking, so this works with no signal.
  const asLink = String(text || '').match(/\/t\/([A-Za-z0-9_-]{20,64})/);
  if (asLink) {
    const hit = state.bookings.find((x) => x.qrToken === asLink[1]);
    if (hit) return { b: hit, serial: hit.serial || '' };
  }
  const lines = String(text || '').trim().split(/\s*\n\s*/).filter(Boolean);
  const id = lines.find((l) => /^[0-9a-f-]{20,}$/i.test(l)) || '';
  const serial = lines.find((l) => l !== id) || '';
  let b = id ? state.bookings.find((x) => x.id === id) : null;
  if (!b && serial) b = state.bookings.find((x) => x.serial === serial);
  // The gangway types what is printed on the ticket, which may be a piece of a
  // long number: the whole serial, its date, or its last digits all land here.
  if (!b && serial) {
    const key = serialKey(serial);
    if (key.length >= 2) {
      const hits = state.bookings.filter((x) => serialKey(x.serial).includes(key) && !x.cancelled);
      if (hits.length === 1) b = hits[0];
    }
  }
  return { b, serial };
}

function scanResult(b, serial) {
  if (!b) {
    return `<div class="card"><div class="empty">التكت ده مش على الجهاز ده.<br><span class="hint" dir="ltr">${esc(serial || '—')}</span></div></div>`;
  }
  const today = todayISO();
  const mineOk = isManager() || isAssistant() || b.sellerId === state.account.id;
  const onToday = b.tripDate === today;
  const gs = guestList(b);
  const at = (v) => (v ? fmtTime(v) : '');
  const next = gs.findIndex((g) => !g.boardedAt);
  const boarded = at(b.boardedAt);
  const due = Number(b.price || 0) - Number(b.amountPaid || 0);
  const ok = onToday && mineOk;
  // A ticket that is not this person's is not his to read either. The gangway
  // scan printed the guest's name, hotel, room and balance for any serial it
  // found, so a seller could hold another seller's QR up to the camera and read
  // his guest. Only the verdict and the serial go back now.
  if (!mineOk) {
    return `<div class="card warn">
      <div class="scan-verdict">${onToday ? ' الحجز ده مش بتاعك' : ' مش على رحلة النهاردة'}</div>
      <div class="kv">${kv('السريل', b.serial || '—')}</div>
      <p class="hint">${esc(t('التكت ده مش بتاعك — بيتفتح لصاحبه أو للمدير بس'))}</p>
    </div>`;
  }
  const partyBlock =
    gs.length > 1
      ? `<div class="scan-party">${gs
          .map(
            (g, i) => `<div class="scan-guest${g.boardedAt ? ' on' : ''}"><span class="sg-n">${i + 1}</span><b dir="auto">${esc(guestName(g))}</b><span class="sg-t">${g.boardedAt ? esc(at(g.boardedAt)) : 'لسه'}</span></div>`,
          )
          .join('')}</div>`
      : '';
  const boardLabel =
    next < 0
      ? `كل الضيوف صعدوا (${gs.length}/${gs.length})`
      : gs.length > 1
        ? `سجّل صعود ${esc(guestName(gs[next]))}`
        : boarded
          ? `اتسجل ${boarded} — سجّله تاني`
          : 'سجّل الصعود';
  return `<div class="card ${ok ? 'ok-card' : 'warn'}">
    <div class="scan-verdict">${ok ? ' على رحلة النهاردة' : onToday ? ' الحجز ده مش بتاعك' : ' مش على رحلة النهاردة'}</div>
    ${partyBlock}
    <div class="kv">
      ${kv('الاسم', guestList(b).map(guestName).filter(Boolean).join(' · '))}
      ${kv('الرحلة', b.tripName || '—')}
      ${kv('المركب', boatPair(b.boatName) || '—')}
      ${kv('التاريخ', fmtDate(b.tripDate))}
      ${kv('الفندق / الغرفة', `${b.hotel || '—'} · ${b.room || '—'}`)}
      ${kv('ضيوف / رضع', `\u2066${b.pax || 1} / ${b.infants || 0}\u2069`)}
      ${kv(t('الباقي'), money(due, b.currency))}
      ${kv('السريل', b.serial || '—')}
    </div>
    ${ok && next >= 0 ? `<button class="primary" id="board-now" data-bid="${esc(b.id)}">${boardLabel}</button>` : ''}
    ${ok && boarded ? `<button class="ghost" id="board-undo" data-bid="${esc(b.id)}">${esc(t('تراجع عن الصعود'))}</button>` : ''}
    ${ok && next < 0 && gs.length > 1 ? `<p class="hint">الكل على المركب. صعد ${gs.length} من ${gs.length}.</p>` : ''}
    ${ok && gs.length < 2 && b.boardedAt ? `<p class="hint">اتسجل قبل كده الساعة ${esc(boarded)}.</p>` : ''}
  </div>`;
}

function renderScan() {
  // Boarding is the desk's job: the assistant at reception, the manager beside
  // him, and the seller who wrote the ticket and has to put his guest on the
  // boat. The screen had no role check at all once, then a check that locked the
  // seller out of his own guest's boarding.
  if (!(isAssistant() || isManager() || isSeller())) return goHome();
  page(
    `<h2 class="section">مسح QR عند الصعود</h2>
    <div class="card">
      <video id="scan-video" playsinline muted style="width:100%;border-radius:14px;background:#000"></video>
      <div class="btn-row">
        <button class="primary" id="scan-start">افتح الكاميرا</button>
        <button class="ghost" id="scan-stop">اقفل</button>
      </div>
      <p class="hint">وجّه الكاميرا على الـ QR اللي على تكت الضيف. البحث على الجهاز نفسه، فمش محتاج نت.</p>
    </div>
    <h2 class="section">${esc(t('أو سجّل من القايمة'))}</h2>
    <div class="card sheet-rows" id="scan-list"></div>
    <p class="hint">${esc(t('دوس على اسم الضيف وخلاص — من غير كاميرا ومن غير نت.'))}</p>
    <div id="scan-out"></div>`,
    { active: 'scan', back: '#/home' },
  );

  let stream = null;
  let raf = null;
  let last = 0;
  let seen = '';
  const out = $('#scan-out');
  const video = $('#scan-video');

  // Barcode reading where the browser offers it: the ticket's mark is Code 39.
  let barcodeReader = null;
  try {
    if (typeof window.BarcodeDetector === 'function') barcodeReader = new window.BarcodeDetector({ formats: ['code_39'] });
  } catch (e) {
    barcodeReader = null;
  }
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    state.cameraLive = false;
  };
  window.addEventListener('hashchange', stop, { once: true });

  const tick = (ts) => {
    raf = requestAnimationFrame(tick);
    if (!video.videoWidth || ts - last < 250) return;
    last = ts;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    const x = c.getContext('2d');
    x.drawImage(video, 0, 0);
    const img = x.getImageData(0, 0, c.width, c.height);
    const code = window.jsQR ? window.jsQR(img.data, c.width, c.height) : null;
    if (code && code.data) {
      if (code.data === seen) return;
      seen = code.data;
      const { b, serial } = findByPayload(code.data);
      out.innerHTML = scanResult(b, serial);
      return;
    }
    // The ticket now carries a barcode of the serial, not a QR. A browser that
    // can read a barcode answers here, and the serial it returns is resolved by
    // the same function that resolves a typed serial, so boarding still works
    // from the paper. Where there is no detector, the QR path above still runs
    // and the guest list below is always one tap.
    if (barcodeReader) {
      barcodeReader
        .detect(c)
        .then((found) => {
          const raw = found && found[0] && found[0].rawValue ? String(found[0].rawValue) : '';
          if (!raw || raw === seen) return;
          seen = raw;
          const { b, serial } = findByPayload(raw);
          out.innerHTML = scanResult(b, serial);
        })
        .catch(() => {});
    }
  };

  // One handler for the whole screen, because the result is redrawn after every
  // tap: a family of four is four taps on the same QR, and the list has to keep
  // answering after the first one.
  // The camera is one way in, not the only way. At the desk the camera fails,
  // or the phone has no camera at all, and the guest is standing there: the
  // same mark is one tap on his name in the list below.
  // Boarding is a tap that changes a record, so it has to come off again: a
  // thumb on the wrong row put a guest on the boat who is still at the hotel,
  // and nothing on the screen could take it back. This is the same tap in
  // reverse, on the last guest boarded, with its own line in the log.
  const boardUndo = async (b) => {
    const list = guestList(b);
    let i = -1;
    for (let k = list.length - 1; k >= 0; k--) if (list[k] && list[k].boardedAt) { i = k; break; }
    if (i < 0) return false;
    const patch = {};
    if (i === 0) patch.boardedAt = null;
    else {
      const extras = (b.guests || []).map((g) => ({ ...g }));
      if (extras[i - 1]) extras[i - 1].boardedAt = null;
      patch.guests = extras;
    }
    await patchBk(b.id, patch);
    await logEvent(`شال صعود ${logWho(b)}`, { kind: 'booking', targetId: b.id });
    await reload();
    syncNow();
    return true;
  };

  const boardNext = async (b) => {
    const list = guestList(b);
    const i = list.findIndex((g) => !g.boardedAt);
    if (i < 0) return false;
    const now = new Date().toISOString();
    const patch = {};
    if (i === 0) patch.boardedAt = now;
    if (i > 0) {
      const extras = (b.guests || []).map((g) => ({ ...g }));
      if (extras[i - 1]) extras[i - 1].boardedAt = now;
      patch.guests = extras;
    }
    await patchBk(b.id, patch);
    await logEvent(`سجّل صعود ${logWho(b)}`, { kind: 'booking', targetId: b.id });
    await reload();
    syncNow();
    return true;
  };

  const paintBoardList = () => {
    const el = $('#scan-list');
    if (!el) return;
    const date = todayISO();
    const rows = visibleBookings().filter((b) => !b.cancelled && b.tripDate === date);
    el.innerHTML = rows.length
      ? rows
          .map((b) => {
            // A row that has already put someone on the boat carries the way back:
            // boarding from this list had no undo at all, only the scanned ticket
            // did, so a thumb on the wrong row was final.
            const someBoarded = !!b.boardedAt || (b.guests || []).some((g) => g.boardedAt);
            return `<div class="sheet-row" data-board-bid="${esc(b.id)}" role="button" tabindex="0">
              <div class="sr-main"><b dir="auto">${esc(`${b.firstName || ''} ${b.lastName || ''}`.trim() || '—')}</b><span dir="auto">${esc(b.boatName || '')}${b.serial ? ` · <span class="nw" dir="ltr">${esc(padSerial(b.serial))}</span>` : ''}</span></div>
              ${someBoarded ? `<button class="chip-btn" data-board-undo="${esc(b.id)}">${esc(t2('تراجع', 'Undo'))}</button>` : ''}
            </div>`;
          })
          .join('')
      : `<div class="empty">${esc(t('مفيش حجوزات النهارده'))}</div>`;
  };
  paintBoardList();

  $('#scan-list').addEventListener('click', async (e) => {
    const undoRow = e.target.closest('[data-board-undo]');
    if (undoRow) {
      const b = state.bookings.find((x) => x.id === undoRow.dataset.boardUndo);
      if (!b) return;
      if (await boardUndo(b)) {
        paintBoardList();
        toast('اتشال الصعود');
      }
      return;
    }
    const row = e.target.closest('[data-board-bid]');
    if (!row) return;
    const b = state.bookings.find((x) => x.id === row.dataset.boardBid);
    if (!b) return;
    const ok = await boardNext(b);
    paintBoardList();
    if (ok) toast(t('اتسجل الصعود'));
  });

  out.addEventListener('click', async (e) => {
    const undoBtn = e.target.closest('#board-undo');
    if (undoBtn) {
      const b = state.bookings.find((x) => x.id === undoBtn.dataset.bid);
      if (!b) return;
      const ok = await boardUndo(b);
      if (!ok) return;
      paintBoardList();
      out.innerHTML = scanResult(state.bookings.find((x) => x.id === b.id), b.serial);
      toast('اتشال الصعود');
      return;
    }
    const btn = e.target.closest('#board-now');
    if (!btn) return;
    const b = state.bookings.find((x) => x.id === btn.dataset.bid);
    if (!b) return;
    const ok = await boardNext(b);
    if (!ok) return;
    paintBoardList();
    out.innerHTML = scanResult(state.bookings.find((x) => x.id === b.id), b.serial);
    toast('اتسجل الصعود');
  });

  $('#scan-start').onclick = async () => {
    await ensureQrReader();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return toast('الكاميرا مش متاحة على الجهاز ده', 'err');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      video.srcObject = stream;
      await video.play();
      raf = requestAnimationFrame(tick);
      // While this is open the screen must not be redrawn and the app must not
      // lock: the camera stays up until he closes it himself.
      state.cameraLive = true;
      armIdle();
      toast('الكاميرا فتحت');
    } catch (e) {
      toast('مش قادر أفتح الكاميرا', 'err');
    }
  };
  $('#scan-stop').onclick = stop;
}

// --- Excel export ------------------------------------------------------

// One currency per row, never a single total across currencies: the sheet has a
// currency column and the totals are printed per currency, each on its own line.
const EXCEL_COLS = [
  'التاريخ',
  'السريل',
  'الاسم',
  'الجنسية',
  'الفندق',
  'الغرفة',
  'الرحلة',
  'المركب',
  'البائع',
  'Pax',
  'Inf',
  'العملة',
  'السعر',
  'المدفوع',
  'الباقي',
  'الحالة',
  'نوع',
  'ملاحظات',
];

function excelRow(b) {
  return [
    b.tripDate || '',
    b.serial || '',
    partyLabel(b),
    b.nationality || '',
    b.hotel || '',
    b.room || '',
    b.tripName || '',
    b.boatName || '',
    b.sellerName || '',
    Number(b.pax || 1),
    Number(b.infants || 0),
    b.currency || currency(),
    Number(b.price || 0),
    Number(b.amountPaid || 0),
    // What is still owed, the same way the handover file and the screen work it
    // out: a cancelled ticket and a written-off balance owe nothing, and a
    // ticket paid past its price owes nothing rather than a negative. The row
    // and the total are the same arithmetic, so they cannot disagree.
    bookingDue(b),
    b.cancelled ? 'ملغي' : b.writtenOff ? 'مشطوب' : b.noShow ? 'مجاش' : 'شغال',
    b.snorkelOnly || tripIsSnorkel(b.tripName) ? 'سنوركل' : 'غوص',
    b.notes || '',
  ];
}

// One place for what a ticket still owes, so the row, the total and the sheet
// cannot drift apart.
function bookingDue(b) {
  if (!b || b.cancelled || b.writtenOff) return 0;
  return Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
}

function totalsRows(rows) {
  const by = new Map();
  for (const b of rows) {
    // A cancelled ticket is not revenue and not debt: it stays in the file with
    // its status, and it stays out of the money at the bottom. This is the
    // difference the review found — the sheet said 470 sold where the app said
    // 310, because cancelled money was being added up as if it had been taken.
    if (b.cancelled) continue;
    const cur = b.currency || currency();
    const t = by.get(cur) || { price: 0, paid: 0, due: 0, count: 0 };
    t.price += Number(b.price || 0);
    t.paid += Number(b.amountPaid || 0);
    t.due += bookingDue(b);
    t.count += 1;
    by.set(cur, t);
  }
  // One cell per column of EXCEL_COLS, all eighteen of them: the sheet gained
  // الحالة and this block kept writing seventeen, so «عدد» landed under الحالة
  // and نوع and ملاحظات were left with nothing under their heads.
  const blank = Array(11).fill('');
  const out = [[...blank, 'العملة', 'السعر', 'المدفوع', 'الباقي', 'عدد', '', '']];
  for (const [cur, t] of by) out.push([...blank, cur, t.price, t.paid, t.due, t.count, '', '']);
  return out;
}

function monthStartISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function monthEndISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()).padStart(2, '0')}`;
}

async function exportExcel({ from, to, perSeller }) {
  const rows = visibleBookings()
    .filter((b) => b.tripDate >= from && b.tripDate <= to)
    .sort((a, b) => String(a.tripDate).localeCompare(String(b.tripDate)) || String(a.serial).localeCompare(String(b.serial)));
  if (!rows.length) return toast('مفيش حجوزات في الفترة دي', 'warn');

  const sheets = [{ name: 'الحجوزات', rows: [EXCEL_COLS, ...rows.map(excelRow), [], ...totalsRows(rows)] }];
  if (perSeller && isManager()) {
    const sellers = [...new Set(rows.map((b) => b.sellerName || '—'))].sort();
    for (const name of sellers) {
      const mine = rows.filter((b) => (b.sellerName || '—') === name);
      sheets.push({
        name: String(name).slice(0, 31),
        rows: [EXCEL_COLS, ...mine.map(excelRow), [], ...totalsRows(mine)],
      });
    }
  }
  // A second sheet of money movement: the bookings sheet answers what was
  // sold, never what came in. Refunds are their own rows, negative, so the
  // net per currency is a sum and not a guess.
  const pays = (state.payments || [])
    .filter((p) => {
      const d = p.day || dayOf(p.at);
      return d >= from && d <= to;
    })
    .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const guestOf = (p) => {
    const b = state.bookings.find((x) => x.id === p.bookingId);
    return b ? partyLabel(b) : '—';
  };
  const cashCols = ['التاريخ', 'السريل', 'الاسم', 'العملة', 'المبلغ', 'الطريقة', 'النوع', 'البائع'];
  const cashRows = pays.map((p) => [
    p.day || dayOf(p.at),
    p.serial || '',
    guestOf(p),
    p.currency || currency(),
    Number(p.amount || 0),
    payMethodLabel(p.method) || '',
    p.refund ? 'استرجاع' : 'تحصيل',
    p.byName || '',
  ]);
  const cashBy = new Map();
  for (const p of pays) {
    const cur = p.currency || currency();
    const t = cashBy.get(cur) || { in: 0, out: 0 };
    const v = Number(p.amount || 0);
    if (v < 0) t.out += -v;
    else t.in += v;
    cashBy.set(cur, t);
  }
  const cashTotals = [['الإجمالي', '', '', 'العملة', 'الصافي', 'داخل', 'خارج', '']];
  for (const [cur, t] of cashBy) {
    cashTotals.push(['', '', '', cur, Math.round((t.in - t.out) * 100) / 100, Math.round(t.in * 100) / 100, Math.round(t.out * 100) / 100, '']);
  }
  if (cashRows.length) sheets.push({ name: 'الفلوس', rows: [cashCols, ...cashRows, [], ...cashTotals] });
  const blob = buildXlsx(sheets);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `divebook-${from}-${to}${perSeller && isManager() ? '-per-seller' : ''}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`${rows.length} حجز في الملف`);
  return rows.length;
}


// ---------------------------------------------------------------------------
// الحسابات — the accountant's screen.
//
// Every figure here comes from closeData(), the same function the day close and
// its paper read, so the screen, the close record and the Excel file cannot
// disagree: one arithmetic, three surfaces. Money is never added across
// currencies — each currency is its own figure in its own cell.
let accountsDate = '';
function accountsFig(list) {
  const rows = (list || []).filter((r) => Math.round(Number(r.total || 0) * 100) !== 0);
  if (!rows.length) return esc(money(0, currency()));
  return rows.map((r) => `<span class="nw">${esc(money(r.total, r.cur))}</span>`).join(' · ');
}
// Cash a seller has taken and not yet said he handed over, by currency. It
// carries across days, which is the point: money in a pocket is money in a
// pocket whatever day it was taken.
function sellerInHand(sellerId) {
  return handoverDue(sellerId);
}
// Cash this seller took on that day's tickets and has not handed over, by
// currency. Day-scoped on purpose: every figure on the accounts screen is about
// the date at the top of it. Money carried from an older ticket is not hidden —
// it is on the per-seller screen, ticket by ticket, where it can be derived.
function sellerInHandOn(date, sellerId) {
  const by = new Map();
  for (const b of state.bookings || []) {
    if (!b || b.sellerId !== sellerId) continue;
    if (String(b.tripDate || '').slice(0, 10) !== date) continue;
    if (ticketHanded(b)) continue;
    const cash = ticketCashOf(b, sellerId);
    if (Math.round(cash * 100) === 0) continue;
    const cur = b.currency || currency();
    by.set(cur, Math.round(((by.get(cur) || 0) + cash) * 100) / 100);
  }
  return [...by.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
}
// What he handed over on this date, by currency: the tickets whose handover was
// recorded on that day.
function sellerHandedOn(date, sellerId) {
  const by = new Map();
  for (const b of state.bookings || []) {
    if (!b || b.sellerId !== sellerId || !ticketHanded(b)) continue;
    if (String((b.handover && b.handover.at) || '').slice(0, 10) !== date) continue;
    const cur = b.currency || currency();
    by.set(cur, Math.round(((by.get(cur) || 0) + ticketCashOf(b, sellerId)) * 100) / 100);
  }
  return [...by.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
}

// The collection's own word for the day it is counting. Today reads exactly as
// it always has — «تحصيل النهاردة» — and any other day names itself, so a screen
// or a file read a week later never calls an old day «النهاردة». Latin digits,
// like every other figure the app prints.
// Any of the accounts card's words that carry «النهاردة»: today keeps the word
// it always had, any other day puts its own date in place of it. One helper for
// the whole screen and the files, so no line is left saying «النهاردة» over a
// date field that says otherwise.
// The chosen day as a short name — «28 ديسمبر» / «28 December» — and empty
// when the chosen day is today, because then the word «النهاردة» is right.
function dayNameAr(iso) {
  const d = String(iso || '').slice(0, 10);
  if (!d || d === todayISO()) return '';
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  return m && day ? `${day} ${AR_MONTH[m - 1] || ''}`.trim() : '';
}
function dayNameEn(iso) {
  const d = String(iso || '').slice(0, 10);
  if (!d || d === todayISO()) return '';
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  return m && day ? `${day} ${EN_MONTH[m - 1] || ''}`.trim() : '';
}
// A line that carries its own English wording (not a dictionary entry): the
// same swap in both languages, and the original text untouched on today.
function dayPhrase(ar, en, iso) {
  const arName = dayNameAr(iso);
  if (!arName) return getLang() === 'en' ? en : ar;
  const enName = dayNameEn(iso);
  const A = String(ar).includes('النهاردة') ? String(ar).replace('النهاردة', arName) : `${ar} ${arName}`;
  const E = /today/i.test(en) ? String(en).replace(/today/i, enName) : `${en} ${enName}`;
  return getLang() === 'en' ? E : A;
}

function dayWords(label, iso, lang) {
  const d = String(iso || '').slice(0, 10);
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  if (!d || d === todayISO() || !m || !day) return (lang || getLang()) === 'en' ? t(label) : String(label);
  const L = lang || getLang();
  const dayTxt = L === 'en' ? `${day} ${EN_MONTH[m - 1] || ''}`.trim() : `${day} ${AR_MONTH[m - 1] || ''}`.trim();
  if (L === 'en') {
    const en = t(label);
    return /today/i.test(en) ? en.replace(/today/i, dayTxt) : `${en} ${dayTxt}`;
  }
  return String(label).includes('النهاردة') ? String(label).replace('النهاردة', dayTxt) : `${label} ${dayTxt}`;
}

function collectedDayLabel(iso, lang) {
  const d = String(iso || '').slice(0, 10);
  const today = !d || d === todayISO();
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  if (today || !m || !day) return t('تحصيل النهاردة');
  const L = lang || getLang();
  return L === 'en' ? `Collected ${day} ${EN_MONTH[m - 1] || ''}`.trim() : `تحصيل ${day} ${AR_MONTH[m - 1] || ''}`.trim();
}

function renderAccounts() {
  if (!(isAccountant() || isManager())) return goHome();
  const date = accountsDate || todayISO();
  const all = closeData(date, null).sums;
  const dayFig = (key) => (all && all[key] && all[key].length ? all[key] : []);
  // Per seller: the day's collection, what he handed over on the day, and what
  // is still in his hand. A seller with nothing on the day and nothing in his
  // hand is not on this table — a row of zeros reads like a claim about him.
  const rows = [];
  for (const sel of sellerChoices()) {
    const s = closeData(date, sel.id).sums;
    const collected = (s.taken && s.taken.length ? s.taken : s.paid) || [];
    // What this seller's tickets of the day still owe: the same `due` the day
    // close and its paper carry, read for one seller instead of the whole day.
    const due = s.due || [];
    const handed = sellerHandedOn(date, sel.id);
    const inHand = sellerInHandOn(date, sel.id);
    const tickets = Number(s.bookings || 0);
    const money = (list) => (list || []).some((r) => Math.round(Number(r.total || 0) * 100) !== 0);
    if (!tickets && !money(collected) && !money(handed) && !money(inHand) && !money(due)) continue;
    rows.push({ id: sel.id, name: sel.name, tickets, collected, handed, due, inHand });
  }
  const totalsInHand = (() => {
    const by = new Map();
    for (const r of rows) for (const m of r.inHand || []) by.set(m.cur, Math.round(((by.get(m.cur) || 0) + m.total) * 100) / 100);
    return [...by.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  })();
  const closed = dayClosedFor(date, null);
  // Money a seller says he has handed over and nobody has confirmed yet. It is
  // the first thing on this screen because it is the only thing on it that is
  // waiting for him.
  const pendingH = (state.handovers || []).filter((h) => h.status === 'pending');
  page(
    `<h2 class="section">الحسابات</h2>
    <div class="filters"><input type="date" id="ac-date" value="${esc(date)}"></div>
    ${pendingH.length ? pendingHandoverRows() : ''}
    <div class="stat-grid home-band">
      <div class="stat">${statCard(Number(all.bookings || 0), 'booking')}</div>
      <div class="stat">${statCard(Number(all.guests || 0), 'guest')}</div>
      <div class="stat rev money inrow"><b class="rev-figs" dir="ltr">${accountsFig(dayFig('taken') && dayFig('taken').length ? dayFig('taken') : dayFig('paid'))}</b><span>${esc(t('تحصيل'))}</span></div>
    </div>
    <div class="card">
      <div class="kv">
        <div class="kv-row"><span>${esc(t('الباقي'))}</span><b dir="ltr">${accountsFig(dayFig('due'))}</b></div>
        <div class="kv-row"><span>${esc(t('استرجاع'))}</span><b dir="ltr">${accountsFig(dayFig('back'))}</b></div>
        <div class="kv-row"><span>${esc(t('مشطوب'))}</span><b dir="ltr">${accountsFig(dayFig('wo'))}</b></div>
      </div>
    </div>
    <h2 class="section">البائعين</h2>
    <div class="card">
      ${rows.length
        ? rows
            .map(
              (r) => `<div class="acc-seller" data-go="#/accseller?s=${encodeURIComponent(r.id)}&d=${encodeURIComponent(date)}" style="padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07);cursor:pointer">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
            <b style="font-size:15px">${esc(r.name)}</b>
            <span style="opacity:.7;font-size:12.5px">${esc(countPhrase(r.tickets, 'ticket'))}</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px;font-size:13px">
            <span>${esc(collectedDayLabel(date))} <b dir="ltr" style="display:inline-block">${accountsFig(r.collected)}</b></span>
            <span>${esc(t('هيحصل كام'))} <b dir="ltr" style="display:inline-block">${accountsFig(r.due)}</b></span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:4px;font-size:12.5px;opacity:.8">
            <span>${esc(dayWords('في إيده من النهاردة', date))} <b dir="ltr" style="display:inline-block">${accountsFig(r.inHand)}</b></span>
          </div>
        </div>`,
            )
            .join('')
        : `<div class="empty">${esc(t('مفيش حركة في اليوم ده'))}</div>`}
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:6px 12px;padding-top:10px">
        <b>${esc(t('الإجمالي'))}</b>
        <span style="font-size:13px">${esc(collectedDayLabel(date))} <b dir="ltr" style="display:inline-block">${accountsFig(dayFig('taken') && dayFig('taken').length ? dayFig('taken') : dayFig('paid'))}</b></span>
        <span style="font-size:13px">${esc(t('هيحصل كام'))} <b dir="ltr" style="display:inline-block">${accountsFig(dayFig('due'))}</b></span>
        <span style="font-size:12.5px;opacity:.8">${esc(dayWords('في إيده من النهاردة', date))} <b dir="ltr" style="display:inline-block">${accountsFig(totalsInHand)}</b></span>
      </div>
    </div>
    <div class="quick-row">
      <button class="quick job" data-go="#/close">${esc(t('تقفيل اليوم'))}</button>
      <button class="quick job" id="ac-day-xlsx">ملف اليوم Excel</button>
      <button class="quick job" id="ac-month-xlsx">ملف الشهر Excel</button>
    </div>
    ${closed.length ? `<p class="hint">${esc(t('اليوم ده اتقفل خلاص — التقفيل محفوظ ومش بيتقفل تاني.'))}</p>` : ''}
    <div style="height:18px"></div>`,
    { active: '', back: '#/home' },
  );
  const dateInput = $('#ac-date');
  if (dateInput) dateInput.onchange = () => {
    accountsDate = dateInput.value || todayISO();
    renderAccounts();
  };
  // «استلمت من [السيلر]» — the confirmation that closes the seller's line. It is
  // written with the receiver's own account, his name and the time, and it is
  // the only thing that marks the tickets as handed.
  bindHandoverConfirm(document);
  // The two files the accountant is paid to produce had no handler at all: the
  // buttons were drawn and nothing was behind them. They call the same writer
  // the Excel screen uses.
  const dayX = $('#ac-day-xlsx');
  if (dayX) dayX.onclick = () => { try { accountsXlsx('day', date); } catch (e) { toast('مش عارف أجهّز الملف — جرّب تاني', 'err'); } };
  const monX = $('#ac-month-xlsx');
  if (monX) monX.onclick = () => { try { accountsXlsx('month', date); } catch (e) { toast('مش عارف أجهّز الملف — جرّب تاني', 'err'); } };
}

// ---------------------------------------------------------------------------
// The accounts file: .xlsx, written by js/xlsx.js — the same writer the CDVS
// export uses, no library and no network.
//
// Two rules hold every sheet together:
//  - money is never added across currencies. Every row carries its own currency
//    and every total is a total per currency, so a day with euros and dollars
//    prints two lines and never one wrong number.
//  - a total is the sum of the rows printed above it, so it can be re-added by
//    hand outside the app and come out the same.
const ACCT_CURS = (map) => [...map.keys()].sort(byCur);
function accountsXlsx(kind, date) {
  const d0 = String(date || todayISO()).slice(0, 10);
  const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
  const bump = (map, cur, v) => {
    if (!cur) return;
    map.set(cur, r2((map.get(cur) || 0) + Number(v || 0)));
  };
  const currencyOf = () => currency();
  const sheets = [];
  const payRowsOf = (from, to) =>
    (state.payments || [])
      .filter((p) => {
        const d = p.day || dayOf(p.at);
        return d >= from && d <= to;
      })
      .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')))
      .map((p) => {
        const b = state.bookings.find((x) => x.id === p.bookingId) || null;
        return {
          date: p.day || dayOf(p.at),
          serial: p.serial || (b && b.serial) || '',
          guest: b ? partyLabel(b) : '—',
          seller: p.byName || (b && b.sellerName) || '',
          cur: p.currency || (b && b.currency) || currencyOf(),
          amount: r2(p.amount || 0),
          method: payMethodLabel(p.method) || '',
          kind: p.refund ? 'استرجاع' : 'تحصيل',
        };
      });
  const PAY_COLS = ['التاريخ', 'السريل', 'الاسم', 'البائع', 'العملة', 'المبلغ', 'الطريقة', 'النوع'];
  const paySheet = (from, to) => {
    const rows = payRowsOf(from, to).map((r) => [r.date, r.serial, r.guest, r.seller, r.cur, r.amount, r.method, r.kind]);
    const net = new Map();
    const inn = new Map();
    const out = new Map();
    for (const r of payRowsOf(from, to)) {
      bump(net, r.cur, r.amount);
      if (r.amount < 0) bump(out, r.cur, -r.amount);
      else bump(inn, r.cur, r.amount);
    }
    const curs = new Set([...net.keys()]);
    const tot = [['الإجمالي', '', '', '', 'العملة', 'الصافي', 'داخل', 'خارج']];
    if (!curs.size) tot.push(['', '', '', '', currencyOf(), 0, 0, 0]);
    for (const cur of ACCT_CURS(new Map([...curs].map((c) => [c, 0])))) {
      tot.push(['', '', '', '', cur, net.get(cur) || 0, inn.get(cur) || 0, out.get(cur) || 0]);
    }
    return { name: 'الفلوس', rows: [PAY_COLS, ...rows, [], ...tot] };
  };
  const closeSheet = (from, to) => {
    const cols = ['التاريخ', 'اللي قفل', 'الدور', 'الوقت', 'تكتات', 'محصّل', 'العملة', 'اللي عدّه', 'الفرق', 'السبب'];
    const rows = (state.daycloses || [])
      .filter((r) => r.date >= from && r.date <= to)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.at || '').localeCompare(String(b.at || '')))
      .map((r) => {
        const list = r.paid || [];
        // One currency is the ordinary case, and it belongs in two cells: the
        // figure under «محصّل» and its code under «العملة». Writing «EUR 165» in
        // the amount cell left the currency column empty and pushed «اللي عدّه»
        // and the rest a column left of their heads.
        const paid = list.length === 1 ? r2(list[0].total) : list.map((x) => `${x.cur} ${r2(x.total)}`).join(' · ');
        const cur = list.length === 1 ? list[0].cur : '';
        return [r.date, r.sellerName || '', r.allSellers ? 'كل البائعين' : 'بائع', fmtTime(r.at), Number(r.tickets || 0), paid, cur, Number(r.counted || 0), Number(r.diff || 0), r.reason || ''];
      });
    return { name: 'التقفيل', rows: [cols, ...rows] };
  };

  if (kind === 'day') {
    const d = closeData(d0, null);
    const cols = ['التاريخ', 'السريل', 'الضيف', 'الرحلة', 'المركب', 'البائع', 'العملة', 'السعر', 'المدفوع في اليوم', 'الباقي', 'المرتجع', 'الطريقة', 'الحالة'];
    const rows = d.liveRows.map((r) => [
      d0, r.serial, r.guest, r.trip, r.boat, r.seller || '', r.cur, r2(r.total), r2(r.paid), r2(r.due), 0, payMethodLabel(r.method) || '', r.wo ? 'مشطوب' : 'شغال',
    ]);
    for (const r of d.cxlRows) rows.push([d0, r.serial, r.guest, '', '', '', r.cur, '', '', '', r2(r.amount), '', 'ملغي']);
    const tPrice = new Map();
    const tPaid = new Map();
    const tDue = new Map();
    const tBack = new Map();
    for (const row of rows) {
      bump(tPrice, row[6], row[7]);
      bump(tPaid, row[6], row[8]);
      bump(tDue, row[6], row[9]);
      bump(tBack, row[6], row[10]);
    }
    const curs = new Set([...tPrice.keys(), ...tPaid.keys(), ...tDue.keys(), ...tBack.keys()]);
    const tot = [['الإجمالي', '', '', '', '', '', 'العملة', 'السعر', 'المدفوع', 'الباقي', 'المرتجع', '', '']];
    if (!curs.size) tot.push(['', '', '', '', '', '', currencyOf(), 0, 0, 0, 0, '', '']);
    for (const cur of [...curs].sort(byCur)) {
      tot.push(['', '', '', '', '', '', cur, tPrice.get(cur) || 0, tPaid.get(cur) || 0, tDue.get(cur) || 0, tBack.get(cur) || 0, '', '']);
    }
    // Per seller, on the day: what he collected and what is still in his hand.
    // «هيخصّل كام» is the column the accountant reads first: what each seller
    // still has to bring in from that day's tickets.
    const sellersCols = ['البائع', 'العملة', collectedDayLabel(d0, 'ar'), 'هيخصّل كام', dayWords('سلّم النهاردة', d0, 'ar'), 'في إيده'];
    const sellerRows = [];
    for (const sel of sellerChoices()) {
      const sums = closeData(d0, sel.id).sums;
      const collected = sums.taken && sums.taken.length ? sums.taken : sums.paid || [];
      const handed = sellerHandedOn(d0, sel.id);
      // The same day-scoped figure the screen shows, so the file and the screen
      // never disagree about what a seller is holding.
      const inHand = sellerInHandOn(d0, sel.id);
      const colMap = new Map();
      for (const x of collected) bump(colMap, x.cur, x.total);
      // What is still owed on that day's tickets. A seller who collected nothing
      // and holds nothing but has money outstanding had no row at all in this
      // sheet — «بائع تاني ٢» was on the screen and missing from the file.
      const dueMap = new Map();
      for (const x of sums.due || []) bump(dueMap, x.cur, x.total);
      const curSet = new Set([...colMap.keys(), ...dueMap.keys(), ...handed.map((x) => x.cur), ...inHand.map((x) => x.cur)]);
      for (const cur of [...curSet].sort((a, b) => curRank(a) - curRank(b) || String(a).localeCompare(String(b)))) {
        sellerRows.push([
          sel.name,
          cur,
          r2(colMap.get(cur) || 0),
          r2(dueMap.get(cur) || 0),
          r2((handed.find((x) => x.cur === cur) || {}).total || 0),
          r2((inHand.find((x) => x.cur === cur) || {}).total || 0),
        ]);
      }
    }
    sheets.push({ name: 'اليوم', rows: [cols, ...rows, [], ...tot] });
    sheets.push({ name: 'البائعين', rows: [sellersCols, ...sellerRows] });
    sheets.push(paySheet(d0, d0));
    sheets.push(closeSheet(d0, d0));
  } else {
    // The month the date falls in, day by day. A month that starts or ends
    // mid-week is nothing special here: every row is one calendar day and the
    // totals are the rows above them.
    const from = d0.slice(0, 8) + '01';
    const last = new Date(Date.parse(from + 'T00:00:00'));
    last.setMonth(last.getMonth() + 1);
    last.setDate(0);
    const to = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
    const cols = ['التاريخ', 'العملة', 'تكتات', 'أفراد', 'تحصيل', 'استرجاع', 'مشطوب', 'الباقي'];
    const rows = [];
    const tCol = new Map();
    const tBack = new Map();
    const tDue = new Map();
    const tWo = new Map();
    const tTickets = new Map();
    const tGuests = new Map();
    for (let t = Date.parse(from + 'T00:00:00'); t <= Date.parse(to + 'T00:00:00'); t += 86400000) {
      const day = new Date(t);
      const ds = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const s = closeData(ds, null).sums;
      const taken = s.taken && s.taken.length ? s.taken : s.paid || [];
      const colMap = new Map();
      for (const x of taken) bump(colMap, x.cur, x.total);
      const curSet = new Set([...colMap.keys(), ...(s.back || []).map((x) => x.cur), ...(s.wo || []).map((x) => x.cur), ...(s.due || []).map((x) => x.cur)]);
      if (!curSet.size) continue;
      // The ticket count belongs to the day, not to a currency: printing it on
      // every currency row of the same day made the column add up to double the
      // day's tickets. It sits on the day's first currency row and nowhere else.
      const curList = [...curSet].sort((a, b) => curRank(a) - curRank(b) || String(a).localeCompare(String(b)));
      for (let ci = 0; ci < curList.length; ci++) {
        const cur = curList[ci];
        const firstOfDay = ci === 0;
        const backV = r2(((s.back || []).find((x) => x.cur === cur) || {}).total || 0);
        const woV = r2(((s.wo || []).find((x) => x.cur === cur) || {}).total || 0);
        const dueV = r2(((s.due || []).find((x) => x.cur === cur) || {}).total || 0);
        const colV = r2(colMap.get(cur) || 0);
        rows.push([ds, cur, firstOfDay ? Number(s.bookings || 0) : '', firstOfDay ? Number(s.guests || 0) : '', colV, backV, woV, dueV]);
        bump(tCol, cur, colV);
        bump(tBack, cur, backV);
        bump(tWo, cur, woV);
        bump(tDue, cur, dueV);
        if (firstOfDay) {
          tTickets.set('__day', (tTickets.get('__day') || 0) + Number(s.bookings || 0));
          tGuests.set('__day', (tGuests.get('__day') || 0) + Number(s.guests || 0));
        }
      }
    }
    const tot = [['الإجمالي', 'العملة', 'تكتات', 'أفراد', 'تحصيل', 'استرجاع', 'مشطوب', 'الباقي']];
    if (!rows.length) tot.push(['', currencyOf(), 0, 0, 0, 0, 0, 0]);
    ACCT_CURS(tCol).forEach((cur, i) => {
      tot.push(['', cur, i === 0 ? tTickets.get('__day') || 0 : '', i === 0 ? tGuests.get('__day') || 0 : '', tCol.get(cur) || 0, tBack.get(cur) || 0, tWo.get(cur) || 0, tDue.get(cur) || 0]);
    });
    // Per seller for the month, from the ledger rows themselves so the file can
    // be re-added by hand: collection, refunds and the net per currency.
    const pays = payRowsOf(from, to);
    const bySeller = new Map();
    for (const r of pays) {
      const key = `${r.seller}||${r.cur}`;
      const cell = bySeller.get(key) || { seller: r.seller || '—', cur: r.cur, inn: 0, out: 0 };
      if (r.amount < 0) cell.out = r2(cell.out + -r.amount);
      else cell.inn = r2(cell.inn + r.amount);
      bySeller.set(key, cell);
    }
    // A seller who owes money and collected nothing in the month was missing
    // from this sheet entirely: the ledger only knows money that moved, and the
    // debt is on the tickets. He is added here with his balance, and every row
    // carries a «الباقي» column so the sheet can be read against the screen.
    const dueOf = (seller, cur) =>
      r2(
        (state.bookings || [])
          .filter((b) => b && !b.cancelled && !b.writtenOff && b.sellerName === seller && (b.currency || currency()) === cur)
          .filter((b) => String(b.tripDate || '') >= from && String(b.tripDate || '') <= to)
          .reduce((n, b) => n + Math.max(0, Number(b.price || 0) - Number(b.amountPaid || 0)), 0),
      );
    const owing = new Map();
    for (const b of state.bookings || []) {
      if (!b || b.cancelled || b.writtenOff) continue;
      if (String(b.tripDate || '') < from || String(b.tripDate || '') > to) continue;
      const due = Math.max(0, Number(b.price || 0) - Number(b.amountPaid || 0));
      if (due <= 0.004) continue;
      const cur = b.currency || currency();
      const key = `${b.sellerName || '—'}||${cur}`;
      owing.set(key, { seller: b.sellerName || '—', cur, due: r2(((owing.get(key) || {}).due || 0) + due) });
    }
    for (const [key, cell] of owing) {
      const have = bySeller.get(key);
      if (have) have.due = cell.due;
      else bySeller.set(key, { seller: cell.seller, cur: cell.cur, inn: 0, out: 0, due: cell.due });
    }
    const sellerRows = [...bySeller.values()]
      .sort((a, b) => String(a.seller).localeCompare(String(b.seller)) || curRank(a.cur) - curRank(b.cur))
      .map((c) => [c.seller, c.cur, c.inn, c.out, r2(c.inn - c.out), Number(c.due || 0)]);
    sheets.push({ name: 'الشهر', rows: [cols, ...rows, [], ...tot] });
    sheets.push({ name: 'البائعين', rows: [['البائع', 'العملة', 'تحصيل', 'استرجاع', 'الصافي', 'الباقي'], ...sellerRows] });
    sheets.push(paySheet(from, to));
    sheets.push(closeSheet(from, to));
  }
  const blob = buildXlsx(sheets);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = kind === 'day' ? `octode-accounts-${d0}.xlsx` : `octode-accounts-${d0.slice(0, 7)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(kind === 'day' ? 'ملف اليوم نزل' : 'ملف الشهر نزل');
}

// ---------------------------------------------------------------------------
// One seller, one day: his tickets, what each still owes, and the three figures
// the paper keeps apart — sold, collected, outstanding — one line per currency.
//
// The three come from the same closeData() the day close, its paper and the
// accounts file read, so this screen cannot hold a number the paper does not.
function renderAccountSeller(arg, query) {
  if (!(isAccountant() || isManager())) return goHome();
  const qp = new URLSearchParams(String(query || '').replace(/^\?/, ''));
  const sellerId = qp.get('s') || '';
  const date = qp.get('d') || accountsDate || todayISO();
  const sel = (state.accounts || []).find((a) => a.id === sellerId) || null;
  if (!sel) return goHome();
  const d = closeData(date, sellerId);
  const s = d.sums;
  const sumOf = (list, key) => {
    const m = new Map();
    for (const r of list) m.set(r.cur, Math.round(((m.get(r.cur) || 0) + Number(r[key] || 0)) * 100) / 100);
    return [...m.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
  };
  const sold = sumOf(d.liveRows, 'total');
  const collected = s.taken && s.taken.length ? s.taken : s.paid || [];
  const outstanding = s.due || [];
  const inHand = sellerInHandOn(date, sellerId);
  const figRow = (label, list, hint) => `<div style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.07)">
    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
      <span style="font-size:13px;opacity:.85">${esc(t(label))}</span>
      <b dir="ltr" style="font-size:15px">${accountsFig(list)}</b>
    </div>
    ${hint ? `<div style="font-size:11.5px;opacity:.55;margin-top:2px">${esc(t(hint))}</div>` : ''}
  </div>`;
  page(
    `<h2 class="section">${esc(sel.name)} — ${esc(arabicDateLong(date))}</h2>
    <div class="card">
      ${figRow('اتبيع', sold, 'قيمة التكتات اللي كتبها، مش الفلوس اللي دخلت')}
      ${figRow('اتحصّل', collected, 'الفلوس اللي دخلت فعلًا على تكتات اليوم ده')}
      ${figRow('هيحصل كام', outstanding, 'اللي لسه على الضيوف من تكتات اليوم ده')}
      ${figRow(dayWords('في إيده من النهاردة', date), inHand, 'كاش عنده لسه ما اتسلّمش')}
    </div>
    <h2 class="section">تكتاته</h2>
    <div class="card">
      ${d.liveRows.length
        ? d.liveRows
            .map(
              (r) => `<div style="padding:9px 0;border-bottom:1px solid rgba(255,255,255,.07)">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
            <b style="font-size:14px">${esc(r.guest || '—')}</b>
            <span dir="ltr" style="font-size:12px;opacity:.7">${esc(r.serial || '')}</span>
          </div>
          <div style="font-size:12px;opacity:.7;margin-top:2px">${esc(r.trip || '—')}${r.boat ? ' · ' + esc(r.boat) : ''} · <span class="nw">${esc(t('تاريخ الرحلة'))} ${esc(shortDay(r.tripDate || date))}</span></div>
          <div style="display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:4px;font-size:12.5px">
            <span>${esc(t('السعر'))} <b dir="ltr" style="display:inline-block">${esc(money(r.total, r.cur))}</b></span>
            <span>${esc(t('المدفوع'))} <b dir="ltr" style="display:inline-block">${esc(money(r.paid, r.cur))}</b></span>
            <span${Math.round(Number(r.due || 0) * 100) ? ' style="color:#f0b429"' : ''}>${esc(t('الباقي'))} <b dir="ltr" style="display:inline-block">${esc(money(r.due, r.cur))}</b></span>
          </div>
        </div>`,
            )
            .join('')
        : `<div class="empty">${esc(t('مفيش تكتات ليه في اليوم ده'))}</div>`}
    </div>
    ${d.cxlRows.length ? `<p class="hint">${esc(d.cxlRows.length === 1 ? t('عنده تكت واحد ملغي في اليوم ده') : `عنده ${arDigits(d.cxlRows.length)} تكتات ملغية في اليوم ده`)}</p>` : ''}
    <div style="height:18px"></div>`,
    { active: '', back: '#/accounts' },
  );
}

function renderExcel() {
  // The manager and the assistant manager take the file; the seller has his own
  // month. The assistant runs the desk when the manager is away, and a desk that
  // cannot export its own day is not running anything.
  // The accountant is the seat that hands the centre's numbers to an
  // accountant: the file is his job, and the screen sent him home.
  if (!(isManager() || isAssistant() || isAccountant())) return goHome();
  const canAll = isManager() || isAccountant();
  page(
    `<h2 class="section">تصدير Excel</h2>
    <div class="card form">
      <div class="field-grid">
        <label>من<input type="date" id="x-from" value="${monthStartISO()}"></label>
        <label>إلى<input type="date" id="x-to" value="${monthEndISO()}"></label>
      </div>
      ${
        canAll
          ? `<label class="row-check"><input type="checkbox" id="x-per" checked> ورقة لكل بائع زيادة عن ورقة الحجوزات</label>`
          : ''
      }
      <button class="primary" id="x-go">نزّل الملف</button>
      <div class="hint" id="x-out"></div>
      <p class="hint">كل عملة لوحدها: عمود للعملة، والإجمالي بيتحسب لكل عملة على سطر. مفيش جمع بين العملات في أي خانة.</p>
      ${canAll ? '' : '<p class="hint">الملف فيه حجوزاتك إنت بس.</p>'}
    </div>`,
    { active: '', back: '#/home' },
  );
  $('#x-go').onclick = async () => {
    const from = $('#x-from').value || monthStartISO();
    const to = $('#x-to').value || monthEndISO();
    const per = canAll && $('#x-per') ? $('#x-per').checked : false;
    const n = await exportExcel({ from, to, perSeller: per });
    // The toast goes with the screen when the app redraws; this line stays until
    // he leaves the screen, so «did it write the file?» has an answer he can
    // still read a minute later.
    const out = $('#x-out');
    if (out) out.textContent = `${t('اتنزّل الملف')} — ${countPhrase(n || 0, 'booking')} · ${fmtDate(from)} → ${fmtDate(to)}`;
  };
}

// --- manager: the schedule -------------------------------------------------

const AR_WEEKDAY = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTH = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
// One digit system, screen and paper: Latin digits everywhere. The date used to
// print Arabic-Indic while the print time printed Latin in the same header, and
// the cancelled cell read «0 ملغي» on the screen against «0 ملغي» on the paper.
// Money, serials and the phone keyboard are Latin already, so Latin is the one
// system that cannot disagree with itself.
const arDigits = (s) => String(s == null ? '' : s);

// What day is the manager looking at: the weekday and the date, or "today" when
// that is the day. It is a label, not a button: the date field does the picking.
// The strip's own day: the weekday and the date, never "today", because the
// strip is the same on every screen and is not a filter.
// The strip follows the interface language like every other line: Arabic
// weekday and month with Arabic digits, or "Wed 16 Dec" in English.
const EN_WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const EN_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The top bar's date is one narrow cell he reads at a glance: short weekday,
// day, short month — "Wed 16 Dec" in English, "الأربعاء 16 ديسمبر" in Arabic.
// The year stays out because the cell is small.
const EN_WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function stripDay(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const wd = new Date(y, m - 1, d).getDay();
  // The strip follows the interface language like every other line on screen.
  if (getLang() === 'ar') return `${AR_WEEKDAY[wd]} ${arDigits(d)} ${AR_MONTH[m - 1]}`;
  return `${EN_WEEKDAY_SHORT[wd]} ${d} ${EN_MONTH_SHORT[m - 1]}`;
}

const pad2 = (n) => String(n).padStart(2, '0');

// The clock is local to the phone, read again every minute.
function paintClock() {
  const el = $('#ts-clock');
  if (!el) return;
  const d = new Date();
  el.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function wxTime(ms) {
  const d = new Date(ms);
  const h = d.getHours() % 12 || 12;
  return `${h}:${pad2(d.getMinutes())} ${d.getHours() < 12 ? 'ص' : 'م'}`;
}

// Weather for the centre's own coordinates from Open-Meteo: free, no key.
// A reading is good for 15 minutes. When the request fails the strip shows a
// dash, and a cached number only ever appears with the time it was read.
async function paintWeather() {
  const el = $('#ts-wx');
  if (!el) return;
  const c = state.centre || {};
  const lat = Number(c.lat || 27.2579);
  const lon = Number(c.lon || 33.8116);
  let cache = null;
  try {
    cache = JSON.parse(localStorage.getItem('wxCache') || 'null');
  } catch (e) {
    cache = null;
  }
  const sameSpot = cache && Math.abs(Number(cache.lat) - lat) < 1e-4 && Math.abs(Number(cache.lon) - lon) < 1e-4;
  const fresh = sameSpot && Date.now() - Number(cache.at || 0) < 15 * 60 * 1000;
  if (fresh) {
    el.textContent = `${cache.temp}° · ${cache.wind} km/h`;
    return;
  }
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,wind_speed_10m&timezone=auto`);
    const j = await r.json();
    const temp = Math.round(Number(j.current.temperature_2m));
    const wind = Math.round(Number(j.current.wind_speed_10m));
    if (!Number.isFinite(temp)) throw new Error('no reading');
    localStorage.setItem('wxCache', JSON.stringify({ temp, wind, at: Date.now(), lat, lon }));
    el.textContent = `${temp}° · ${wind} km/h`;
  } catch (e) {
    // Never a stale number dressed up as the current one.
    el.textContent = sameSpot && cache ? `— · آخر قراءة ${wxTime(cache.at)}` : '—';
  }
}

function startStrip() {
  const d = $('#ts-date');
  if (d) d.textContent = stripDay(todayISO());
  paintClock();
  paintWeather();
  if (!startStrip.started) {
    startStrip.started = true;
    setInterval(paintClock, 60 * 1000);
    setInterval(() => {
      const el = $('#ts-date');
      if (el) el.textContent = stripDay(todayISO());
      paintWeather();
    }, 15 * 60 * 1000);
  }
}

// A language switch repaints the running total on the ticket form, which is
// built from words rather than from markup the walker can reach.
let paintPayCurrent = null;
document.addEventListener('langchange', () => {
  if (paintPayCurrent) paintPayCurrent();
});

// The strip sits outside #app, so a language switch repaints it here.
document.addEventListener('langchange', () => {
  const el = $('#ts-date');
  if (el) el.textContent = stripDay(todayISO());
});

function dayLabel(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const wd = AR_WEEKDAY[new Date(y, m - 1, d).getDay()];
  if (getLang() === 'en') {
    const en = EN_WEEKDAY[new Date(y, m - 1, d).getDay()];
    return iso === todayISO() ? `Today · ${en}` : `${en} ${d} ${EN_MONTH[m - 1]}`;
  }
  if (iso === todayISO()) return `النهارده · ${wd}`;
  return `${wd} ${arDigits(d)} ${AR_MONTH[m - 1]}`;
}

function renderSchedule() {
  if (!(isManager() || isAssistant())) return goHome();
  const date = state.scheduleDate || todayISO();
  const entries = scheduleOn(date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const boats = itemsOf('boat');
  const trips = itemsOf('trip');
  const opt = (list, name) =>
    `<option value="">— اختار —</option>${list
      .map((i) => `<option value="${esc(i.name)}" ${name === i.name ? 'selected' : ''}>${esc(i.nameEn ? `${i.name} — ${i.nameEn}` : i.name)}</option>`)
      .join('')}`;
  page(
    `<h2 class="section">جدول الرحلات</h2>
    <div class="filters"><input type="date" id="sc-date" value="${esc(date)}"><div class="day-label" id="sc-day">${esc(dayLabel(date))}</div></div>
    <div class="card form">
      <div class="field-grid">
        <label class="span2">المركب<select id="sc-boat">${opt(boats)}</select></label>
        <label class="span2">الرحلة<select id="sc-trip">${opt(trips)}</select></label>
        <label>الوقت<input id="sc-time" type="time" dir="ltr" value="08:30"></label>
        <label>أقصى عدد<input id="sc-cap" type="number" inputmode="numeric" min="1" step="1" placeholder="اختياري"></label>
      </div>
      <label class="check"><input type="checkbox" id="sc-private"><span>برايفت — المركب كله لرحلة واحدة</span></label>
      <button class="primary" id="sc-add">أضف للجدول</button>
      <div class="err" id="sc-err"></div>
    </div>
    <h2 class="section">${esc(fmtDate(date))}</h2>
    <div id="sc-list">${
      entries.length
        ? entries
            .map((e) => {
              // Bookings on THIS trip, not on the boat: a boat running two
              // trips was showing the other trip's guests against this one.
              const booked = state.bookings.filter(
                (b) => b.tripDate === e.date && b.boatName === e.boatName && b.tripName === e.tripName,
              ).length;
              return `<div class="row">
                <span class="row-main">
                  <span class="row-title">${esc(e.tripName)}${e.isPrivate ? ' <span class="badge">برايفت</span>' : ''}</span>
                  <span class="row-sub">${esc(boatPair(e.boatName))} · ${esc(e.time || '')}${e.capacity ? ' · ' + esc(e.capacity) + ' ضيف' : ''}</span>
                  <span class="row-sub">${booked ? `${booked} ${booked === 1 ? t('حجز') : t('حجوزات')} ${t('على الرحلة دي')}` : t('مفيش حجوزات')}</span>
                </span>
                <button class="link" data-schedule-del="${esc(e.id)}">حذف</button>
              </div>`;
            })
            .join('')
        : '<div class="empty">مفيش رحلات مجدولة في اليوم ده</div>'
    }</div>`,
    { active: 'manager', back: '#/manager' },
  );

  $('#sc-date').onchange = () => {
    state.scheduleDate = $('#sc-date').value || todayISO();
    renderSchedule();
  };

  $('#sc-add').onclick = async () => {
    if (await licenceLock('إضافة للجدول مقفولة')) return;
    const entry = {
      date: $('#sc-date').value || todayISO(),
      boatName: $('#sc-boat').value,
      tripName: $('#sc-trip').value,
      time: $('#sc-time').value || '',
      capacity: $('#sc-cap').value ? Number($('#sc-cap').value) : null,
      isPrivate: $('#sc-private').checked,
    };
    const bad = !entry.boatName || !entry.tripName ? 'اختار المركب والرحلة' : scheduleConflict(entry);
    if (bad) {
      $('#sc-err').innerHTML = `<div>${esc(bad)}</div>`;
      toast(bad, 'err');
      return;
    }
    const id = scheduleId(entry.date, entry.boatName, entry.tripName, entry.time);
    await store.put('schedule', { id, ...entry, by: state.account.id, byName: state.account.name, createdAt: new Date().toISOString() }, id, { revive: true });
    await reload();
    syncNow();
    toast('اتضاف للجدول');
    renderSchedule();
  };
  $$('[data-schedule-del]').forEach((b) => {
    b.onclick = async () => {
      const entry = state.schedule.find((x) => x.id === b.dataset.scheduleDel);
      if (!entry) return;
      const booked = boatBookingsOn(entry.date, entry.boatName);
      if (booked.length) {
        const msg = `على المركب ${booked.length} حجز في اليوم ده — مش هينفع تشيل الرحلة.`;
        $('#sc-err').innerHTML = `<div>${esc(msg)}</div>`;
        toast(msg, 'err');
        return;
      }
      await store.remove(entry.id);
      await logEvent(`شال من الجدول ${entry.tripName || ''} · ${entry.boatName || ''} — ${fmtDate(entry.date)}`, {
        kind: 'schedule',
        targetId: entry.id,
      });
      await reload();
      syncNow();
      renderSchedule();
    };
  });
}

// --- manager: the fixed lists -----------------------------------------

let listsBound = false;
let staffBound = false;

function renderLists() {
  if (!isManager()) return goHome();

  const section = ([type, label]) => {
    const items = allItemsOf(type).filter((i) => !i.deleted);
    const addForm =
      type === 'trip'
        ? `<div class="field-grid">
            ${textField(`l-name-${type}`, 'اسم الرحلة', '', { span2: true })}
            ${textField(`l-price-${type}`, t('سعر الكبير'), '', { type: 'number', step: '0.01' })}
            ${textField(`l-price-child-${type}`, t('سعر الطفل'), '', { type: 'number', step: '0.01', hint: t('فاضي = زي الكبير') })}
            ${textField(`l-price-infant-${type}`, t('سعر الرضيع'), '', { type: 'number', step: '0.01', hint: t('فاضي = ببلاش'), span2: true })}
            ${selectField(`l-cur-${type}`, 'العملة', currency(), [['EUR', 'EUR €'], ['USD', 'USD $'], ['EGP', 'EGP ج.م']])}
            ${textField(`l-s1-${type}`, 'موقع 1', '')}
            ${textField(`l-s2-${type}`, 'موقع 2', '')}
            ${textField(`l-s3-${type}`, 'موقع 3', '')}
          </div>`
        : type === 'boat'
          ? textField(`l-name-${type}`, 'اسم المركب', '', { span2: true })
          : textField(`l-name-${type}`, 'الاسم', '', { span2: true });

    return `<h2 class="section">${label}</h2>
      <div class="card">
        ${items
          .map(
            (i) => `<div class="staff-row">
            <div class="staff-main">
              <div class="staff-name">${esc(type === 'hotel' ? i.nameEn || i.name : i.name)}${
                type !== 'hotel' && i.nameEn && type !== 'boat' ? `<span class="staff-en" dir="ltr">${esc(i.nameEn)}</span>` : ''
              }${i.active === false ? ' <span class="chip">موقوف</span>' : ''}${i.fromBooking ? ' <span class="chip">من حجز</span>' : ''}</div>
              <div class="staff-role">${
                type === 'trip'
                  ? `<button class="link" data-trip-prices="${esc(i.id)}">${esc(
                      `${i.price != null && i.price !== '' ? `كبير ${money(i.price, i.currency || currency())}` : 'بدون سعر'}${
                        i.priceChild != null && i.priceChild !== '' ? ` · طفل ${money(i.priceChild, i.currency || currency())}` : ''
                      }${
                        i.priceInfant != null && i.priceInfant !== '' ? ` · رضيع ${money(i.priceInfant, i.currency || currency())}` : ''
                      } · ${(i.sites || []).filter(Boolean).join(' · ') || 'بدون مواقع'}`,
                    )}</button>`
                  : ''
              }</div>
            </div>
            <div class="staff-actions">${
              i.active === false
                ? `<button class="chip-btn" data-list-on="${esc(i.id)}">رجّعه</button>`
                : `<button class="chip-btn danger" data-list-off="${esc(i.id)}">إيقاف</button>`
            }${type === 'trip' ? `<button class="chip-btn" data-trip-edit="${esc(i.id)}">تعديل</button>` : ''}${type === 'trip' || type === 'boat' || type === 'hotel' ? `<button class="chip-btn danger-strong" data-list-del="${esc(i.id)}">${esc(t('حذف'))}</button>` : ''}</div>
          </div>`,
          )
          .join('')}
      </div>
      <div class="card form">
        ${addForm}
        <button class="ghost list-add" data-list-add="${type}">＋ ${esc(type === 'hotel' ? 'أضف فندق' : type === 'boat' ? 'أضف مركب' : 'أضف رحلة')}</button>
      </div>`;
  };

  const anyList = (state.lists || []).length > 0;
  page(
    `<h2 class="section">القوائم</h2>
    ${anyList ? '' : `<p class="hint">${esc(t('السنتر بيبدأ فاضي — ضيف مراكبك ورحلاتك وفنادقك من هنا، والبائع هيختار منها.'))}</p>`}
    ${LIST_TYPES.map(section).join('')}
    <p class="hint">البائع بيختار من القوائم دي بس ومش بيضيف فيها. لو وقفت حاجة، بتختفي من الاختيار وكل التكتات القديمة بتفضل زي ما هي.</p>`,
    { active: 'settings', back: parentBack('#/settings') },
  );

  // Bound once, not once per render: a handler added on every render fires once
  // per render, so one tap on حذف raised as many confirmations as the screen had
  // been opened — he had to press OK again and again before the hotel went.
  if (!listsBound) {
    listsBound = true;
  on($('#app'), 'click', '[data-list-off]', async (e, t) => {
    const item = state.lists.find((l) => l.id === t.dataset.listOff);
    if (!item) return;
    await store.patch('list', item.id, { active: false });
    await logEvent(`وقف ${LIST_NOUN[item.type] || ''} ${item.nameEn || item.name}`, { kind: 'list', targetId: item.id });
    await reload();
    syncNow();
    toast('اتوقف');
    renderLists();
  });
  on($('#app'), 'click', '[data-list-on]', async (e, t) => {
    const item = state.lists.find((l) => l.id === t.dataset.listOn);
    if (!item) return;
    await store.patch('list', item.id, { active: true });
    await logEvent(`رجّع ${LIST_NOUN[item.type] || ''} ${item.nameEn || item.name}`, { kind: 'list', targetId: item.id });
    await reload();
    syncNow();
    toast('رجع');
    renderLists();
  });

  on($('#app'), 'click', '[data-list-del]', async (e, t) => {
    const item = state.lists.find((l) => l.id === t.dataset.listDel);
    if (!item) return;
    // A hotel is only a name written on a ticket, never a link to this record,
    // so deleting it cannot break an old ticket, the day sheet, the boat list
    // or a report: those keep the name they were given. It leaves the list and
    // the picker, and the record stays behind as a tombstone so an old ticket
    // cannot quietly put it back. A new ticket may still be typed with the same
    // name, and that ticket keeps it; the picker stays clean.
    if (item.type === 'hotel') {
      // One tap and it is gone, no dialog to press twice. A hotel that carries
      // tickets is not his to delete — the tickets, the day sheet and the
      // reports hold its name — so that one gets a plain answer, not a question.
      const used = state.bookings.filter(
        (b) => String(b.hotel || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase(),
      ).length;
      const shown = item.nameEn || item.name;
      if (used) {
        toast(`«${shown}» عليه ${used} ${used === 1 ? 'تكت' : 'تكتات'} — مش هينفع يتحذف`, 'err');
        return;
      }
      // A confirmation here too. «حذف» sits one thumb-width from «إيقاف» on the
      // same row, and a hotel that goes takes its name out of the picker for
      // every seller without a word.
      const goH = await askOk({
        title: `تحذف الفندق؟`,
        body: `${shown} — مش هيرجع في القايمة. التكتات القديمة بتحتفظ باسمه.`,
        ok: 'احذفه',
      });
      if (!goH) return;
      await store.remove(item.id);
      await logEvent(`حذف فندق ${shown}`, { kind: 'list', targetId: item.id });
      await reload();
      syncNow();
      toast(`«${shown}» اتشال`);
      renderLists();
      return;
    }
    // A trip a booking or a schedule entry still points at is not his to
    // delete: say how many, and where, so he can clear them first.
    // A trip is referenced by its name, a boat by its name too, and the paper
    // and the schedule both carry those names.
    const field = item.type === 'boat' ? 'boatName' : 'tripName';
    const bookings = state.bookings.filter((b) => b[field] === item.name);
    const entries = state.schedule.filter((s) => s[field] === item.name);
    if (bookings.length || entries.length) {
      // The numbers go through the dictionary like every other count: this line
      // used to say «it has 5 حجوزات» on an English screen.
      const bits = [];
      if (bookings.length) bits.push(countPhrase(bookings.length, 'booking'));
      if (entries.length) bits.push(countPhrase(entries.length, 'entry'));
      const en = getLang() === 'en';
      // Built here rather than through t(): in this handler `t` is the element
      // that was tapped, and calling it as a translator killed the tap.
      const msg = en
        ? `Cannot delete "${item.name}" — it has ${bits.join(' and ')}. Remove them first.`
        : `مش هينفع تحذف «${item.name}» — عليه ${bits.join(' و ')}. شيلهم الأول.`;
      toast(msg, 'err');
      return;
    }
    const go = await askOk({
      title: getLang() === 'en'
        ? item.type === 'boat'
          ? 'Delete the boat?'
          : 'Delete the trip?'
        : item.type === 'boat'
          ? 'تحذف المركب؟'
          : 'تحذف الرحلة؟',
      body: `${item.name} — مش هيرجع تاني.`,
      ok: 'احذفه',
    });
    if (!go) return;
    await store.remove(item.id);
    await logEvent(`حذف ${LIST_NOUN[item.type] || ''} ${item.name}`, { kind: 'list', targetId: item.id });
    await reload();
    syncNow();
    toast('اتحذفت');
    renderLists();
  });
  }

  for (const b of document.querySelectorAll('[data-trip-edit]')) {
    b.onclick = () => {
      const item = state.lists.find((l) => l.id === b.dataset.tripEdit);
      if (!item || !isManager()) return;
      tripEditSheet(item, () => renderLists());
    };
  }

  for (const b of document.querySelectorAll('[data-trip-prices]')) {
    b.onclick = () => {
      const item = state.lists.find((l) => l.id === b.dataset.tripPrices);
      if (!item || !isManager()) return;
      tripPricesSheet(item, () => renderLists());
    };
  }

  for (const [type] of LIST_TYPES) {
    const btn = document.querySelector(`[data-list-add="${type}"]`);
    if (!btn) continue;
    btn.onclick = async () => {
      if (await licenceLock('إضافة للقوايم مقفولة')) return;
      const nameEl = document.querySelector(`[name="l-name-${type}"]`);
      const name = String((nameEl && nameEl.value) || '').trim();
      if (!name) return fieldError(nameEl, t('اكتب الاسم'));
      const rec = { id: listId(type, name), type, name, active: true, createdAt: new Date().toISOString() };
      if (type === 'trip') {
        const price = String(document.querySelector(`[name="l-price-${type}"]`).value || '').trim();
        rec.price = price === '' ? null : readNumber(price);
        const child = String(document.querySelector(`[name="l-price-child-${type}"]`).value || '').trim();
        rec.priceChild = child === '' ? null : readNumber(child);
        const infant = String(document.querySelector(`[name="l-price-infant-${type}"]`).value || '').trim();
        rec.priceInfant = infant === '' ? null : readNumber(infant);
        rec.currency = document.querySelector(`[name="l-cur-${type}"]`).value;
        rec.slots = ['AM', 'PM'];
        rec.sites = ['1', '2', '3'].map((n) => String(document.querySelector(`[name="l-s${n}-${type}"]`).value || '').trim());
      }
      await store.put('list', rec, rec.id, { revive: true });
      await logEvent(`ضاف ${LIST_NOUN[type] || ''} ${name}`, { kind: 'list', targetId: rec.id });
      // The row goes into the screen's own list before the reload, not after it:
      // the reload lands a moment later and the screen was redrawn from the state
      // it had before the save, so an added hotel, boat, trip or employee looked
      // like a save that had failed until he left the screen and came back.
      state.lists = [...(state.lists || []).filter((x) => x.id !== rec.id), rec];
      renderLists();
      await reload();
      syncNow();
      toast('اتضاف');
    };
  }
}

// --- the log ----------------------------------------------------------
//
// One line for every change to a booking or to the lists, with the person who
// made it and the time. It is a record of its own (kind 'log'), so it travels
// with the data and it is in the backup. Nothing here is editable and nothing
// is deleted except old lines falling off the end.
const LOG_MAX = 800;

// Was this ticket's day closed already? A day belongs to the whole centre when
// the manager closed «كل البائعين», and to one seller when he closed his own, so
// a ticket is inside a closed day if either row covers it. Read from
// state.daycloses, the same list the close log screen draws.
function dayClosedFor(date, sellerId) {
  const d = String(date || '').slice(0, 10);
  if (!d) return [];
  return (state.daycloses || []).filter((r) => r.date === d && (r.allSellers || (sellerId && r.sellerId === sellerId)));
}

async function logEvent(text, extra = {}) {
  try {
    const acc = state.account || {};
    await store.put('log', {
      id: uid(),
      at: new Date().toISOString(),
      byId: acc.id || '',
      byName: acc.name || '',
      role: acc.role || '',
      text: String(text || '').slice(0, 300),
      ...extra,
    });
    if (state.logs.length > LOG_MAX) {
      const old = state.logs.slice(LOG_MAX - 20).map((r) => r.id);
      await store.drop(old);
    }
    state.logs.unshift({ at: new Date().toISOString(), byName: acc.name || '', text: String(text || '').slice(0, 300), ...extra, id: 'tmp' });
  } catch (e) {
    // The log never blocks the thing it is describing.
  }
}

// The same words everywhere, so two lines about the same act read alike.
const logWho = (b) => (b ? `${b.firstName || ''} ${b.lastName || ''}`.trim() || b.serial || '—' : '—');
const logMoney = (b) => (b && b.price != null ? money(b.price, b.currency || currency()) : '—');

// The log is written once, in the language the app was in at the time, and read
// later in whatever language it is in then. Only the app's own words are
// translated back: a guest's name, a reason the man typed and an amount stay
// exactly as they were written. Anything the app did not write is left alone.
const LOG_HEAD = [
  ['رفض طلب تعديل السعر في تكت', 'Refused the price change on the ticket of'],
  ['رفض طلب إلغاء حجز', 'Refused the cancellation request for'],
  ['طلب إلغاء حجز', 'Cancellation requested for'],
  ['طلب إلغاء حجز', 'Cancellation requested for'],
  ['اتلغى شطب الباقي', 'Undid the written-off balance'],
  ['راجع رقم جواز السفر من جواز السفر', 'Checked the passport number against the passport'],
  ['شال علامة «مجاش» عن', 'Cleared the no-show mark from'],
  ['قفل يوم كل البائعين', 'Closed the day for every seller'],
  ['قفل يومه', 'Closed his own day'],
  ['فك قفل الرقم السري عن', 'Unlocked the PIN of'],
  ['وقف حساب', 'Suspended the account of'],
  ['رجّع حساب', 'Restored the account of'],
  ['ضاف حساب', 'Added the account of'],
  ['حذف فندق', 'Deleted the hotel'],
  ['حذف', 'Deleted'],
  ['ضاف', 'Added'],
  ['وقف', 'Stopped'],
  ['رجّع نسخة احتياطية', 'Restored a backup'],
  ['رجّع', 'Returned'],
  ['شال من الجدول', 'Removed from the schedule'],
  ['شال', 'Removed'],
  ['سجّل صعود', 'Recorded the boarding of'],
  ['سجّل إن', 'Recorded that'],
  ['سجّل', 'Recorded'],
  ['عدّل تكت', 'Edited the ticket of'],
  ['عمل حجز', 'Made the booking of'],
  ['لغى حجز', 'Cancelled the booking of'],
  ['محاولة إضافة', 'Tried to add'],
  ['تحصيل', 'Collected'],
  ['اتظبط رقم', 'Renumbered'],
];
const LOG_ANY = [
  ['للضيف — إلغاء', 'to the guest — cancelling'],
  ['اترجعت للضيف', 'returned to the guest'],
  ['فضلت مع السنتر', 'kept by the centre'],
  ['اتحولت لتكت تاني', 'moved to another ticket'],
  ['بقى معاه جواز سفر', 'now has a passport'],
  ['تكت كان برقم مؤقت — الأرقام الحقيقية وصلت', 'tickets that had a temporary number — the real numbers arrived'],
  ['الفلوس:', 'Money:'],
  ['مرفوضة', 'refused'],
  ['(مساعد المدير)', '(assistant manager)'],
  ['(مدير)', '(manager)'],
  ['(بائع)', '(seller)'],
  ['(مساعد)', '(assistant)'],
  // The balance on a collection line: «Collected EGP 700 — الباقي EGP 0» left
  // one Arabic word in the middle of an English sentence.
  ['الباقي', 'balance'],
];
// Words that sit inside a log line as a value rather than as its head: the noun a
// list item is, whether a guest is a child, and the two halves of the day-close
// sentence. They are swapped before the line is looked up, so the pattern that
// follows sees English and the value keeps its place.
const LOG_WORDS = [
  ['قفل يوم كل البائعين', 'Closed the day for every seller'],
  ['قفل يومه', 'Closed his own day'],
  ['مركب', 'boat'],
  ['رحلة', 'trip'],
  ['فندق', 'hotel'],
  ['طفل', 'child'],
  ['كبير', 'adult'],
  ['رضيع', 'infant'],
];
const logWord = (s) =>
  LOG_WORDS.reduce(
    (out, [ar, en]) => out.replace(new RegExp('(^|[\\s·(])' + ar + '(?=[\\s·)—]|$)', 'g'), (m, pre) => pre + en),
    s,
  );

// Words that survive the sentence patterns because the app wrote them as a value:
// the plural a count carries and the role in brackets. Longest first, so «تكتات»
// is not eaten by «تكت».
const LOG_TAIL = [
  ['تكتات', 'tickets'],
  ['تكت', 'ticket'],
];

function logText(raw) {
  const s = String(raw || '');
  if (getLang() !== 'en') return s;
  // The table first: a line the app wrote from one of its patterns comes back
  // whole, with the guest's name and the amount where they were. The two
  // hand-written tables after it are the fallback, so a line written before the
  // pattern existed still reads in English.
  const swapped = logWord(s);
  let out = t(swapped);
  if (out === swapped) {
    for (const [ar, en] of LOG_HEAD) {
      if (out.startsWith(ar)) {
        out = en + out.slice(ar.length);
        break;
      }
    }
  }
  // What is still Arabic is a value the app itself wrote: the reason a seller
  // picked, the noun of a list item. Each piece of the sentence is asked for on
  // its own, so a reason comes back in English and a name the man typed stays
  // exactly as he typed it.
  out = out
    .split(' — ')
    .map((piece) => t(piece))
    .join(' — ');
  for (const [ar, en] of LOG_TAIL) out = out.split(ar).join(en);
  for (const [ar, en] of LOG_ANY) out = out.split(ar).join(en);
  return out.replace(/ج\.م/g, 'EGP');
}

function renderLog() {
  if (!(isManager() || isAssistant())) return goHome();
  const rows = state.logs.slice(0, 300);
  const groups = [];
  for (const r of rows) {
    const day = dayOf(r.at);
    let g = groups[groups.length - 1];
    if (!g || g.day !== day) {
      g = { day, rows: [] };
      groups.push(g);
    }
    g.rows.push(r);
  }
  page(
    `<h2 class="section">${esc(t('السجل'))}</h2>
    <div class="hint">${esc(t('كل تعديل أو حذف، مين عمله وامتى. الأحدث فوق.'))}</div>
    ${
      groups
        .map(
          (g) => `<div class="card log-day">
      <div class="log-date">${esc(fmtDate(g.day))}</div>
      ${g.rows
        .map(
          (r) => `<div class="log-row">
        <span class="log-time" dir="ltr">${esc(fmtTime(r.at))}</span>
        <span class="log-body"><b>${esc(r.byName || '—')}</b> ${esc(logBodyText(r))}</span>
      </div>`,
        )
        .join('')}
    </div>`,
        )
        .join('') || `<div class="empty">${esc(t('مفيش حاجة اتسجلت لسه'))}</div>`
    }`,
    { active: 'manager', back: '#/manager' },
  );
}

// --- what each seller did ---------------------------------------------
//
// One line per person for a range he picks, counting the bookings that were
// made in that range (the day the booking was taken, not the day of the trip)
// and the money that came in with them. Read-only: nothing here changes a
// booking.
function srRange() {
  const to = state.srTo || todayISO();
  const from = state.srFrom || thisMonth() + '-01';
  return { from, to };
}

function renderSellerReport() {
  if (!isManager()) return goHome();
  const { from, to } = srRange();
  // Counts are the trips that happen in the range (trip date), the money is
  // what came in during the range (received date). The same two bases as the
  // sales report, so the two read the same numbers for the same days.
  const inRange = state.bookings.filter((b) => b.tripDate >= from && b.tripDate <= to);
  const people = new Map();
  for (const a of state.accounts) {
    if (a.role !== 'seller' && a.role !== 'assistant') continue;
    people.set(a.id, { id: a.id, name: a.name, role: a.role, rows: [], cancelled: 0 });
  }
  for (const b of inRange) {
    const k = b.sellerId || 'unknown';
    if (!people.has(k)) people.set(k, { id: k, name: b.sellerName || '—', role: '', rows: [], cancelled: 0 });
    const p = people.get(k);
    if (b.cancelled) p.cancelled += 1;
    else p.rows.push(b);
  }
  // A seller with nothing in the range still gets a line: an empty row is the
  // answer to "what did he do this month", not a name that quietly disappears.
  const list = [...people.values()]
    .filter((p) => p.rows.length || p.cancelled || p.role === 'seller' || p.role === 'assistant')
    .sort((a, b) => b.rows.length - a.rows.length || String(a.name).localeCompare(String(b.name)));
  const live = inRange.filter((b) => !b.cancelled);
  const booked = live.length;
  const guests = sum(live, (b) => Number(b.pax || 1) + Number(b.infants || 0));

  page(
    `<h2 class="section">${esc(t('تقرير البائعين'))}</h2>
    <div class="card form">
      <label>${esc(t('من'))}<input type="date" id="sr-from" value="${esc(from)}"></label>
      <label>${esc(t('إلى'))}<input type="date" id="sr-to" value="${esc(to)}"></label>
      <div class="hint">${esc(t('الحجوزات والضيوف بتاريخ الرحلة. الفلوس بتاريخ الاستلام — اللي اتدفع في الفترة دي، حتى لو التكت لرحلة يوم تاني. الحجز الملغي اللي فلوسه رجعت للضيف مش محسوب في المحصّل؛ اللي اتلغى وفلوسه فضلت مع السنتر محسوب.'))}</div>
    </div>
    <div class="stat-grid">
      <div class="stat">${statCard(booked, 'booking')}</div>
      <div class="stat">${statCard(guests, 'guest')}</div>
      ${showMoney() ? `<div class="stat rev money"><b>${esc(moneyLine(cashInRange(from, to, null)))}</b><span>${esc(t('محصّل'))}</span></div>` : ''}
    </div>
    <h2 class="section">${esc(t('لكل بائع'))}</h2>
    <div class="table-wrap"><table class="mini money-table"><thead><tr><th>${esc(t('البائع'))}</th><th>${esc(t('حجوزات'))}</th><th>${esc(t('محصّل'))}</th><th>${esc(t('الباقي'))}</th></tr></thead><tbody>
      ${
        list
          .map(
            (p) =>
              `<tr><td dir="auto">${esc(p.name)}${
                p.cancelled ? ` <span class="chip">${esc(t('ملغي'))} ${p.cancelled}</span>` : ''
              }</td><td dir="auto">${p.rows.length}</td><td dir="auto" class="money-cell">${esc(moneyLine(cashInRange(from, to, p.id || null)))}</td><td dir="auto" class="money-cell">${moneyCell(dueOf(p.rows.filter((b) => !b.writtenOff)))}</td></tr>`,
          )
          .join('') || '<tr><td dir="auto" colspan="4">مفيش حجوزات في الفترة دي</td></tr>'
      }
    </tbody>
    <tfoot><tr><th>${esc(t('المجموع'))}</th><th>${booked}</th><th class="money-cell">${esc(moneyLine(cashInRange(from, to, null)))}</th><th class="money-cell">${moneyCell(dueOf(live.filter((b) => !b.writtenOff)))}</th></tr></tfoot>
    </table></div>
    <div class="hint">${esc(t('محصّل'))} ${esc(moneyLine(cashInRange(from, to, null)))} · ${esc(t('إجمالي'))} ${esc(moneyTotals(live, 'price'))}</div>
    <p class="hint">${esc(t('قراءة بس — مفيش حجز بيتغير من هنا.'))}</p>`,
    { active: 'manager', back: '#/manager' },
  );

  const redo = () => {
    state.srFrom = $('#sr-from').value || from;
    state.srTo = $('#sr-to').value || to;
    renderSellerReport();
  };
  $('#sr-from').onchange = redo;
  $('#sr-to').onchange = redo;
}

// --- who brought the guests, what sold -------------------------------
//
// Money that came in today. Two parts, because they are two different things:
// what was collected on any ticket today (a balance from last week included),
// and what a ticket written today was paid at the desk. The trip-date figure
// above stays what it is, so both readings are on the card and neither hides
// the other.
// What came in, what went back, and what stayed, for one set of tickets. The
// three are printed together so a refund can never look like a missing sale.
// Money that went back is a row in the ledger, whatever wrote it: a
// cancellation refund, a price approval, or anything added later. Reading the
// cancellations alone left the price refund off this figure, while the drawer
// and the net — which do read the ledger — counted it, so the day close, the
// saved close and the sales report all disagreed with the cash on the same
// sheet. A phone whose ledger has no refund rows yet still reads the
// cancellations, so an older record keeps printing what it always printed.
function refundTotals(rows, onlyDay = '', sellerId = null) {
  const map = new Map();
  const add = (cur, amount) => {
    const row = map.get(cur) || { total: 0, count: 0 };
    row.total += Number(amount || 0);
    row.count += 1;
    map.set(cur, row);
  };
  const days = new Set();
  if (onlyDay) days.add(String(onlyDay).slice(0, 10));
  for (const b of rows || []) {
    const d = b && b.tripDate;
    if (d) days.add(String(d).slice(0, 10));
  }
  const ledger = Array.isArray(state.payments) ? state.payments : [];
  const back = ledger.filter((p) => {
    if (!p || !p.refund) return false;
    const day = String(p.day || String(p.at || '').slice(0, 10)).slice(0, 10);
    if (!days.has(day)) return false;
    // A seller's own close is his drawer: another seller's refund on the same
    // day is not his figure, and showing it beside his own zero cancellations
    // read as one broken number next to another.
    if (!sellerId) return true;
    const owner = (state.bookings.find((x) => x.id === p.bookingId) || {}).sellerId || p.sellerId || '';
    return owner === sellerId;
  });
  if (back.length) {
    for (const p of back) add(p.currency || currency(), Math.abs(Number(p.amount || 0)));
  } else {
    for (const b of rows || []) {
      if (!b.cancelled || b.cancelled.money !== 'refunded') continue;
      add(b.cancelled.moneyCurrency || b.currency || currency(), Number(b.cancelled.moneyAmount || 0));
    }
  }
  return [...map.entries()].map(([cur, v]) => ({ cur, total: Math.round(v.total * 100) / 100, count: v.count })).sort(byCur);
}
// A refund, ticket by ticket, so the report can say which ticket gave the money
// back. refundTotals answers «what went back on this day»; this answers «on
// which ticket», which is what a screen needs when a struck row and a refund of
// the same number sit one above the other.
function refundByBooking(rows) {
  const ids = new Set((rows || []).map((b) => b && b.id).filter(Boolean));
  const map = new Map();
  const ledger = Array.isArray(state.payments) ? state.payments : [];
  for (const p of ledger) {
    if (!p || !p.refund) continue;
    if (!ids.has(p.bookingId)) continue;
    const cur = p.currency || currency();
    const prev = map.get(p.bookingId) || { cur, total: 0 };
    map.set(p.bookingId, { cur, total: Math.round((prev.total + Math.abs(Number(p.amount || 0))) * 100) / 100 });
  }
  // A phone whose ledger has no refund rows yet still reads the cancellation.
  for (const b of rows || []) {
    if (!b || !b.cancelled || b.cancelled.money !== 'refunded') continue;
    if (map.has(b.id)) continue;
    map.set(b.id, {
      cur: b.cancelled.moneyCurrency || b.currency || currency(),
      total: Math.round(Number(b.cancelled.moneyAmount || 0) * 100) / 100,
    });
  }
  return map;
}
function moneyLine(list, empty = money(0, currency())) {
  return list.length ? list.map((r) => money(r.total, r.cur)).join(' · ') : empty;
}
// The three figures on two lines, each label with its own money, and no figure
// ever broken across a line: one line for what came in, one for what went back
// and what stayed.
function moneySummary(rows) {
  const paid = cashIn(rows, 'amountPaid').map((r) => ({ cur: r.cur, total: r.total }));
  const back = refundTotals(rows);
  const net = netTotals(rows);
  const fig = (list) => (list.length ? list.map((r) => `<span class="ml-fig">${esc(money(r.total, r.cur))}</span>`).join(' · ') : `<span class="ml-fig">${esc(money(0, currency()))}</span>`);
  // Label on the right, money on the left, each figure unbroken: the Arabic
  // label and the Latin money are two separate runs, so neither one flips.
  const row = (label, moneyHtml) => `<span class="ml-row"><span class="ml-lb">${esc(label)}</span><span class="ml-figs" dir="ltr">${moneyHtml}</span></span>`;
  // One figure per currency, like رجع and الصافي: two €15 surpluses are €30.
  const overMap = new Map();
  for (const r of overOf(rows)) {
    if (!(Number(r.amountPaid) > 0)) continue;
    const cur = r.currency || currency();
    overMap.set(cur, Math.round(((overMap.get(cur) || 0) + Number(r.amountPaid)) * 100) / 100);
  }
  const over = [...overMap.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  return `<p class="hint money-line">${row(t('رجع'), fig(back))}${row(t('الصافي'), fig(net))}${over.length ? row(t('زيادة'), fig(over)) : ''}</p>`;
}
// تقرير مبيعات is a sales report. The only cash figures it carries are the
// refund, named as cash so it can never be read as part of إيراد الرحلات, and
// the surplus that explains why الباقي is not simply price minus paid. الصافي
// lives on the cash screens — تقفيل اليوم — where the drawer is.
function reportCashNote(rows) {
  // A refund is named by the ticket it came off: the €90 a cancelled ticket gave
  // back and the €90 another ticket is still owed read as the same number on a
  // screen where the cancelled row hid its own price. Two chips, one for the
  // tickets that were cancelled and one for the tickets still running, split
  // ticket by ticket so the two can never add up to more than went back.
  const perTicket = refundByBooking(rows);
  const backOf = (list) => {
    const m = new Map();
    for (const b of list) {
      const r = perTicket.get(b && b.id);
      if (!r) continue;
      m.set(r.cur, Math.round(((m.get(r.cur) || 0) + r.total) * 100) / 100);
    }
    return [...m.entries()].filter(([, v]) => v).map(([cur, total]) => ({ cur, total })).sort(byCur);
  };
  const backCancelled = backOf(rows.filter((r) => r.cancelled));
  const backLive = backOf(rows.filter((r) => !r.cancelled));
  // A refund on a day in the range whose ticket is not in the report (a ticket
  // that left the seller's list, an older row) is still money that went back:
  // it keeps its own chip so the chips always add up to what the day gave back.
  const backAll = refundTotals(rows);
  const backRest = (() => {
    const m = new Map();
    for (const r of backAll) {
      const matched = [...backCancelled, ...backLive].filter((x) => x.cur === r.cur).reduce((n, x) => n + x.total, 0);
      const left = Math.round((r.total - matched) * 100) / 100;
      if (left > 0) m.set(r.cur, left);
    }
    return [...m.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  })();
  const overMap = new Map();
  for (const r of overOf(rows)) {
    if (!(Number(r.amountPaid) > 0)) continue;
    const cur = r.currency || currency();
    overMap.set(cur, Math.round(((overMap.get(cur) || 0) + Number(r.amountPaid)) * 100) / 100);
  }
  const over = [...overMap.entries()].map(([cur, total]) => ({ cur, total })).sort(byCur);
  const bits = [];
  const chip = (label, sub, value) =>
    `<span class="mn"><span class="mn-l">${esc(label)}${sub ? `<span class="mn-s">${esc(sub)}</span>` : ''}</span><b class="mn-v">${esc(value)}</b></span>`;
  // «رجع (نقدي)» said cash on a line that carries every refund whatever the
  // method: the close names the method per row, and this screen has no cash
  // question in it at all. The word goes.
  if (backCancelled.length) bits.push(chip(t('رجع'), t('على تكت ملغي'), moneyLine(backCancelled)));
  if (backLive.length) bits.push(chip(t('رجع'), t('على تكت لسه شغال'), moneyLine(backLive)));
  if (backRest.length) bits.push(chip(t('رجع'), '', moneyLine(backRest)));
  if (over.length) bits.push(chip(t('زيادة'), t('دفع أكتر من السعر'), moneyLine(over)));
  return bits.length ? `<div class="money-notes">${bits.join('')}</div>` : '';
}
function netTotals(rows) {
  const paid = cashIn(rows, 'amountPaid').map((r) => ({ cur: r.cur, total: r.total }));
  const back = refundTotals(rows);
  const curs = [...new Set([...paid.map((r) => r.cur), ...back.map((r) => r.cur)])];
  return curs
    .map((cur) => ({
      cur,
      total: Math.round(((paid.find((r) => r.cur === cur) || { total: 0 }).total - (back.find((r) => r.cur === cur) || { total: 0 }).total) * 100) / 100,
    }))
    .filter((r) => r.total !== 0);
}
function cashToday(sellerId) {
  return cashOn(todayISO(), sellerId);
}

// The drawer for ANY day, on the received date: money that moved that day,
// whatever day the trip is. «تقفيل اليوم» and the reports read this, so a
// remainder paid on trip day lands in the day it was paid — the day the cash
// went into the box.
// What is actually in the drawer at the end of a day: cash taken in, less cash
// given back. Card money never touches the box, so a card refund does not come
// out of it. This is a different question from «how much came in today», which
// is why it is its own line and not a subtraction hidden inside that figure.
// What the machine took on a day, less what it gave back: card and transfer
// rows only, the same way the drawer counts cash only. Named on its own line so
// a seller never reads money that is not in his hand as money he hands over.
function cardOn(day, sellerId) {
  const by = new Map();
  const r2 = (v) => Math.round(v * 100) / 100;
  const byBooking = new Map((state.bookings || []).map((b) => [b.id, b]));
  for (const p of state.payments || []) {
    if (!p || !p.bookingId) continue;
    if (String(p.day || dayOf(p.at) || '') !== day) continue;
    const bk = byBooking.get(p.bookingId);
    if (sellerId && bk && bk.sellerId !== sellerId) continue;
    const method = p.method || (bk && bk.payMethod) || '';
    if (method !== 'card' && method !== 'transfer') continue;
    const cur = p.currency || (bk && bk.currency) || currency();
    by.set(cur, r2((by.get(cur) || 0) + Number(p.amount || 0)));
  }
  return [...by.entries()].filter(([, v]) => Math.abs(v) > 0.004).map(([cur, total]) => ({ cur, total })).sort(byCur);
}

function cashInDrawer(day, sellerId) {
  const by = new Map();
  const r2 = (v) => Math.round(v * 100) / 100;
  const byBooking = new Map(state.bookings.map((b) => [b.id, b]));
  const recorded = new Map();
  // Every collection already written against a ticket is money the desk has on
  // record, whatever day it came and however it was taken. This map is what
  // keeps the ticket's own paid amount from being counted a second time as cash
  // at the desk, so it must hold the card rows as well: leaving them out made a
  // card payment taken the day the ticket was written show up in the drawer as
  // cash, and the paper and the screen then disagreed by exactly that amount.
  for (const p of state.payments || []) {
    if (!p || !p.bookingId || p.refund) continue;
    const bk = byBooking.get(p.bookingId);
    // This map is every collection on the ticket, whoever took it: it exists so
    // the ticket's own paid amount is not counted a second time as cash at the
    // desk, so it must stay complete even when the seller is being counted.
    if (sellerId && bk && bk.sellerId !== sellerId) continue;
    recorded.set(p.bookingId, (recorded.get(p.bookingId) || 0) + Number(p.amount || 0));
  }
  for (const p of state.payments || []) {
    if (!p || !p.bookingId) continue;
    if (String(p.day || String(p.at || '').slice(0, 10)) !== day) continue;
    const bk = byBooking.get(p.bookingId);
    // The money belongs to whoever took it: a manager's collection on a
    // seller's ticket is not cash in the seller's hand.
    if (sellerId && ((p.byId || (bk && bk.sellerId)) !== sellerId)) continue;
    // A refund's method is a fact about the refund: a card refund never came out
    // of the box, so it cannot be read as cash just because the ticket was
    // written with the default method.
    const method = p.refund ? p.method || '' : p.method || (bk && bk.payMethod) || 'cash';
    if (method !== 'cash') continue;
    const cur = p.currency || (bk && bk.currency) || currency();
    // A refund row carries its amount already negative, so adding it is the
    // subtraction: the drawer goes down by what went back to the guest.
    by.set(cur, r2((by.get(cur) || 0) + Number(p.amount || 0)));
  }
  for (const b of state.bookings || []) {
    if (String(b.createdAt || '').slice(0, 10) !== day) continue;
    // The same rule the close uses: the desk's own cash is today's only for a
    // trip that sails today. A ticket written today for another day's trip has
    // its money on that day's sheet, and counting it here put cash in the drawer
    // that the ledger could not point at.
    if (String(b.tripDate || '') !== day) continue;
    if (sellerId && b.sellerId !== sellerId) continue;
    if ((b.payMethod || 'cash') !== 'cash') continue;
    const base = Math.round((Number(b.amountPaid || 0) - (recorded.get(b.id) || 0)) * 100) / 100;
    if (base > 0) {
      const cur = b.currency || currency();
      by.set(cur, r2((by.get(cur) || 0) + base));
    }
  }
  return [...by.entries()].filter(([, v]) => Math.round(v * 100) !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
}

function cashOn(day, sellerId) {
  return cashMethods(day, sellerId).map((r) => ({ cur: r.cur, total: r.total, old: r.old }));
}

// The same money, split by how it was taken. The day close is signed against
// «فرق الكاش», so the figure above that signature has to be the cash he can
// count in the box: card and transfer money inside it made every count wrong,
// and a ticket with no method written was hidden in the same number.
function cashMethods(day, sellerId) {
  const by = new Map();
  const r2 = (v) => Math.round(v * 100) / 100;
  const kindOf = (m) => (m === 'cash' || m === 'card' || m === 'transfer' ? m : 'none');
  // old is money that came in on this day for a trip on another day: it is in
  // the drawer, so it is in the total, and it is named separately so nobody
  // thinks the trip figures above already carry it.
  const add = (cur, v, old, method) => {
    const row = by.get(cur) || { cur, total: 0, old: 0, m: {}, oldM: {} };
    row.total = r2(row.total + v);
    if (old) row.old = r2(row.old + v);
    const k = kindOf(method);
    row.m[k] = r2((row.m[k] || 0) + v);
    if (old) row.oldM[k] = r2((row.oldM[k] || 0) + v);
    by.set(cur, row);
  };
  const byBooking = new Map(state.bookings.map((b) => [b.id, b]));
  const recorded = new Map();
  for (const pay of state.payments || []) {
    if (!pay || !pay.bookingId) continue;
    // Money that came in, not money that went back: a refund subtracted here
    // made a cancelled ticket read as if the desk still held its price, and the
    // drawer figure counted the same euros twice.
    if (pay.refund) continue;
    recorded.set(pay.bookingId, Math.round(((recorded.get(pay.bookingId) || 0) + Number(pay.amount || 0)) * 100) / 100);
  }
  // 1. Every collection stamped with this day, on any ticket, old or new. The
  //    money is the money: it went into the box on this date, whatever day the
  //    boat sails and whatever day the ticket was written.
  for (const pay of state.payments || []) {
    if (!pay || !pay.bookingId) continue;
    if (dayOf(pay.at) !== day) continue;
    const bk = byBooking.get(pay.bookingId);
    if (!bk) continue;
    // Whose money is it? The person who took it. A manager collecting the rest
    // of a seller's ticket was counted as the seller's collection, so the
    // seller's close charged him for money he never held and his «عليك تسلّم»
    // asked him to hand over the manager's cash. A row written before the
    // collector was stamped falls back to the ticket's seller.
    if (sellerId && (pay.byId || bk.sellerId) !== sellerId) continue;
    add(pay.currency || bk.currency || currency(), Number(pay.amount || 0), bk.tripDate !== day, pay.method);
  }
  // 2. What was handed over at the desk when the ticket was written on this day,
  //    for a trip that sails on this day. That money has no collection row of its
  //    own, so it is read off the ticket — less every collection already recorded
  //    against it, or the same euros would be in the drawer twice.
  //    The trip has to be this day's: a ticket written today for another day's
  //    trip and marked paid with no row behind it is money nobody recorded, and
  //    counting it here invented cash in the box and called it «على تكتات من أيام
  //    تانية». Its money shows on its own day's sheet, where it belongs; it is
  //    not cash that arrived today.
  for (const b of state.bookings) {
    if (dayOf(b.createdAt) !== day) continue;
    if (String(b.tripDate || '') !== day) continue;
    if (sellerId && b.sellerId !== sellerId) continue;
    const base = Math.round((Number(b.amountPaid || 0) - (recorded.get(b.id) || 0)) * 100) / 100;
    if (base > 0) add(b.currency || currency(), base, b.tripDate !== day, b.payMethod);
  }
  return [...by.values()].filter((r) => r.total > 0).sort(byCur);
}

// Everything that came in across a range of days, per currency. The reports use
// this instead of adding up what the tickets say they were paid: a ticket sold
// on the 21st for a trip on the 23rd brought its money on the 21st, and the
// report for the 23rd must not claim it.
// What went back to guests on a day, whatever the method: the refund rows.
function refundsOn(day, sellerId) {
  const m = new Map();
  for (const p of state.payments || []) {
    if (!p || !p.refund) continue;
    if (String(p.day || dayOf(p.at)) !== day) continue;
    const bk = (state.bookings || []).find((b) => b.id === p.bookingId);
    // A refund is the money of whoever gave it back, the same rule as a
    // collection: a manager refunding a seller's guest must not empty the
    // seller's day.
    if (sellerId && ((p.byId || (bk && bk.sellerId)) !== sellerId)) continue;
    if (sellerId && bk && bk.sellerId !== sellerId) continue;
    const cur = p.currency || (bk && bk.currency) || currency();
    m.set(cur, Math.round(((m.get(cur) || 0) + Math.abs(Number(p.amount || 0))) * 100) / 100);
  }
  return m;
}

// The money actually in hand for a day: what came in, less what went back. This
// is the figure the dashboard, the sales report and the sellers report all call
// «collected», so the three cannot print three different numbers for one day.
// A cancellation whose money stayed with the centre is still money in hand and
// stays in; one that was refunded is out, because it is not in the box.
function netOn(day, sellerId) {
  const gross = cashOn(day, sellerId);
  const back = refundsOn(day, sellerId);
  const out = new Map();
  for (const r of gross) out.set(r.cur, Number(r.total || 0));
  for (const [cur, total] of back) out.set(cur, (out.get(cur) || 0) - total);
  return [...out.entries()].filter(([, v]) => Math.abs(v) > 0.004).map(([cur, total]) => ({ cur, total: Math.round(total * 100) / 100 })).sort(byCur);
}

function cashInRange(from, to, sellerId) {
  const by = new Map();
  if (!from || !to || from > to) return [];
  let d = from;
  let guard = 0;
  while (d <= to && guard++ < 400) {
    // The same definition of «collected» the day close and the dashboard use:
    // money in, less money back. This function feeds the sales report's headline
    // and the sellers report, and they used to add refunded money as if it had
    // stayed with the centre.
    for (const row of netOn(d, sellerId)) {
      const cur = row.cur;
      by.set(cur, Math.round(((by.get(cur) || 0) + Number(row.total || 0)) * 100) / 100);
    }
    const next = new Date(new Date(d + 'T00:00:00').getTime() + 86400000);
    d = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
  }
  return [...by.entries()].filter(([, v]) => v !== 0).map(([cur, total]) => ({ cur, total })).sort(byCur);
}

// --- a ticket's own history ----------------------------------------------
// Every change the app makes to a booking is written to the log with who did
// it and when. This is that log, for one ticket, in one place. The manager
// sees every entry; a seller sees the history of his own tickets, not another
// seller's.
function bookingHistory(bk) {
  if (!bk) return [];
  return state.logs
    .filter((l) => l.targetId === bk.id)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
}

function historyBlock(bk) {
  if (!isManager() && !isAssistant() && bk.sellerId !== (state.account && state.account.id)) return '';
  const rows = bookingHistory(bk);
  return `<h2 class="section">${esc(t('تاريخ التكت'))}</h2>
    <div class="card hist">
      ${
        rows.length
          ? rows
              .map(
                (l) => `<div class="hist-row">
                  <span class="hist-text">${esc(logTextFor(l.text))}</span>
                  <span class="hist-who">${esc(l.byName || '—')} · ${esc(histStamp(l.at))}</span>
                </div>`,
              )
              .join('')
          : `<div class="empty">${esc(t('مفيش تغييرات على التكت ده'))}</div>`
      }
    </div>`;
}

// The date on a history line is the app's one date form, «26 Dec 2026», with
// the time beside it: it used to print «18/12 14:20», which was a third way of
// writing a date in the same app.
function histStamp(at) {
  const d = new Date(String(at || ''));
  if (isNaN(d.getTime())) return '';
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${fmtDate(iso)} · ${hh}:${mi}`;
}

// A history line was written with the ticket's money in it. The manager sees it
// as written; anybody else sees the same line with the figure taken out, because
// a line that quotes the amount undoes every guard on the screen above it.
const MONEY_IN_TEXT = /(?:€|\$|£|ج\.م)\s?\d[\d.,]*/g;
// One actor and one time per row. Some log sentences were written with the name
// and the clock inside them as well as beside them, so the same row said who and
// when twice. The sentence keeps the action; the row keeps the who and when.
function logBodyText(r) {
  let txt = String((r && r.text) || '');
  const name = String((r && r.byName) || '');
  const time = fmtTime(r && r.at);
  const withName = ` · ${name} · ${time}`;
  if (name && txt.endsWith(withName)) txt = txt.slice(0, -withName.length);
  else if (txt.endsWith(` · ${time}`)) txt = txt.slice(0, -` · ${time}`.length);
  return logTextFor(txt);
}

function logTextFor(text) {
  const t = logText(text);
  return showMoney() ? t : t.replace(MONEY_IN_TEXT, '—');
}

// Taking money on a saved ticket: the seller on his own, the manager on any.
// A cancelled ticket takes nothing, and a ticket with nothing left to pay has
// no button at all.
function canCollect(b) {
  // A written-off balance is closed: taking money against it would put cash in
  // the drawer for a debt the centre already decided to drop.
  return !!b && !b.cancelled && !b.writtenOff && dueOfBooking(b) > 0.004 && (isManager() || canEdit(b));
}

function collectSheet(bk) {
  // Taking money is a write: it asks the same question the button asks, so a
  // future screen cannot open it for a role that may not collect. When the
  // answer is no, it says why: a button that does nothing is a desk that cannot
  // take the rest of a guest's money.
  if (!canCollect(bk)) {
    if (bk && (bk.cancelled || bk.writtenOff)) return toast(t('التكت ده مقفول — مفيش عليه تحصيل'), 'err');
    if (bk && dueOfBooking(bk) <= 0.004) return toast(t('مفيش باقي على التكت ده'), 'warn');
    return toast(t('التحصيل مقفول على التكت ده'), 'err');
  }
  const due = dueOfBooking(bk);
  const cur = bk.currency || currency();
  const s = sheet(`<div class="pad form">
    <h3>${esc(t('تحصيل'))}</h3>
    <p class="hint">${esc(t('الباقي على التكت'))} ${esc(money(due, cur))} — ${esc(t('السعر'))} ${esc(money(bk.price, cur))} · ${esc(t('المدفوع'))} ${esc(money(bk.amountPaid, cur))}</p>
    <label>${esc(t('المبلغ المحصّل'))} <span class="muted">(${esc(cur)})</span>
      <input id="col-amount" type="number" inputmode="decimal" step="0.01" min="0" max="${due}" dir="ltr" autocomplete="off">
    </label>
    <p class="hint" id="col-max-note">${esc(t('الباقي على التكت'))} ${esc(money(due, cur))} — ${esc(t('متقدرش تسجّل أكتر من كده'))}</p>
    <div class="field-block"><span class="lbl-row">طريقة الدفع</span>
      <div class="seg s3" id="col-method">
        ${PAY_METHODS.map(([k, label], i) => `<button type="button" class="seg-item${i === 0 ? ' on' : ''}" data-method="${esc(k)}">${esc(label)}</button>`).join('')}
      </div>
    </div>
    <button class="primary" id="col-go" type="button">${esc(t('سجّل التحصيل'))}</button>
    <button class="ghost" type="button" data-close>${esc(t('رجوع'))}</button>
  </div>`);
  const input = s.el.querySelector('#col-amount');
  let pressed = false;
  watchConfirm(s, '#col-go', () => pressed || !s.el.isConnected, 'الزرار مردش — دوس تاني. لو فضل كده، اقفل الشيت وافتحه من الأول.');
  setTimeout(() => input.focus(), 120);
  let method = (PAY_METHODS[0] || ['cash'])[0];
  s.el.querySelectorAll('[data-method]').forEach((b) => {
    b.onclick = () => {
      method = b.dataset.method;
      s.el.querySelectorAll('[data-method]').forEach((x) => x.classList.toggle('on', x === b));
    };
  });
  on(s.el, 'click', '#col-go', async () => {
    pressed = true;
    if (await licenceLock('التحصيل مقفول')) return;
    const amount = Math.round(readNumber(input.value) * 100) / 100;
    if (!isFinite(amount) || amount <= 0) return fieldError(input, t('اكتب مبلغ أكبر من صفر'));
    // The refusal is said inside the sheet: a toast lands behind the sheet's
    // overlay, so the press looked like it did nothing at all.
    if (amount > due + 0.004) {
      fieldError(input, `${t('المبلغ أكبر من الباقي')} (${money(due, cur)})`);
      const note = s.el.querySelector('#col-max-note');
      if (note) {
        note.textContent = `${t('المبلغ أكبر من الباقي')} (${money(due, cur)}) — ${t('قلّل المبلغ')}`;
        note.classList.add('bad');
      }
      return;
    }
    const left = Math.max(0, Math.round((Number(bk.price || 0) - Number(bk.amountPaid || 0) - amount) * 100) / 100);
    // Its own record, with its own id: two phones collecting at the same time
    // write two rows and both are kept. The booking itself is not touched, so
    // nothing here can overwrite a payment made somewhere else.
    const payId = await store.put('payment', {
      id: uid(),
      bookingId: bk.id,
      serial: bk.serial || '',
      amount,
      currency: cur,
      at: new Date().toISOString(),
      byId: (state.account && state.account.id) || '',
      byName: (state.account && state.account.name) || '',
      day: todayISO(),
      method,
    });
    // A collection that was refused is not a collection: the gate on the write
    // (a read-only licence, a build not trusted to write) used to be answered
    // with «اتسجل التحصيل» over a row that never landed, which is the worst
    // sentence a money screen can say.
    if (!payId) {
      toast(t('التحصيل ما اتسجلش — الحفظ مقفول دلوقتي. مفيش فلوس اتسجلت.'), 'err');
      pressed = false;
      return;
    }
    await logEvent(`تحصيل ${money(amount, cur)} — الباقي ${money(left, cur)}`, {
      kind: 'booking',
      targetId: bk.id,
      collected: amount,
      balanceAfter: left,
    });
    // Money taken on a ticket whose day is already closed: the cash belongs to
    // today's close (the payment row above carries today's day), and the day it
    // was sold on gets the marked line so its saved close stays the number it
    // was signed with.
    if (dayClosedFor(bk.tripDate, bk.sellerId).length) {
      const acc = state.account || {};
      await logEvent(
        `بعد التقفيل: تحصيل تكت ${bk.serial || ''} · ${money(amount, cur)} · ${acc.name || ''} · ${fmtTime(stampLocal())}`,
        { kind: 'afterclose', targetId: String(bk.tripDate || '').slice(0, 10), serial: bk.serial || '', amount, currency: cur },
      );
    }
    await reload();
    syncNow();
    s.close();
    toast(t('اتسجل التحصيل'));
    renderBooking(bk.id);
  });
}

// --- what is still owed, before he closes the day -------------------------
// One list of every ticket with a balance on it, newest trip first, and the
// total at the top. A seller sees his own tickets only, like everywhere else.
function dueOfBooking(b) {
  // Never a negative balance: an overpayment is not money still owed, and a
  // negative here would flow into every total that adds a balance up.
  return Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
}

// Money taken above the price. It is not a balance and it is never silent: the
// ticket screen and the paper name it on its own line.
function overpaidOf(b) {
  return Math.max(0, Math.round((Number(b.amountPaid || 0) - Number(b.price || 0)) * 100) / 100);
}

function owedBookings() {
  return visibleBookings()
    .filter((b) => !b.cancelled && !b.writtenOff && dueOfBooking(b) > 0.004)
    .sort((a, b) => String(b.tripDate || '').localeCompare(String(a.tripDate || '')) || String(b.serial || '').localeCompare(String(a.serial || '')));
}

// How long a balance has been waiting, in words. «0 يوم» under a date read as
// neither «due today» nor «nothing overdue», and a bare number under a date makes
// the reader work out which. Three phrases, and none of them needs decoding.
// How old a balance is, in whole days from its trip date. One function, because
// the words above the list and the buckets in it must count the same days — and
// because this was defined inside the screen while a helper outside it used it,
// so the screen threw before it drew and the tile opened whatever was behind it.
function owedAgeOf(b) {
  const d = new Date(String((b && b.tripDate) || '') + 'T00:00:00');
  if (isNaN(d.getTime())) return 0;
  return Math.max(0, Math.round((new Date(todayISO() + 'T00:00:00') - d) / 86400000));
}

function owedAgeWords(b) {
  const age = owedAgeOf(b);
  if (age <= 0) return t('مستحق النهاردة');
  if (age === 1) return t('متأخر يوم');
  if (age === 2) return t('متأخر يومين');
  return `${arDigits(age)} ${t('أيام متأخرة')}`;
}

function renderOwed() {
  if (!state.account) return goHome();
  // Three seats read this list. The manager and the accountant read every seller
  // and can pick one — the accountant's own question is «هيحصل كام، والفلوس اللي
  // مجتش من مين» — the assistant reads it because it is the screen his التحصيل
  // card opens, and a seller sees his own tickets only (visibleBookings).
  if (!(isSeller() || isManager() || isAssistant() || isAccountant())) return goHome();
  const allOwedRows = owedBookings();
  const picks = isSeller() ? [] : sellerChoices();
  const picked = isSeller() ? state.account.id : state.owedSeller || '';
  const rows = picked ? allOwedRows.filter((b) => b.sellerId === picked) : allOwedRows;
  const sellerNameOf = (b) => b.sellerName || (state.accounts.find((a) => a.id === b.sellerId) || {}).name || '—';
  const totals = new Map();
  for (const b of rows) {
    const cur = b.currency || currency();
    totals.set(cur, (totals.get(cur) || 0) + dueOfBooking(b));
  }
  const totalLine = [...totals.entries()].map(([cur, v]) => money(v, cur)).join(' · ');
  // How old the debt is, because a balance from last week is not the same
  // problem as one from today: three days he will still collect it, a week he
  // has to chase, older than that it is a decision, not a reminder.
  const ageOf = owedAgeOf;
  const BUCKETS = [
    { key: 'd3', label: 'آخر ٣ أيام', test: (n) => n <= 3 },
    { key: 'w1', label: 'أسبوع', test: (n) => n > 3 && n <= 7 },
    { key: 'old', label: 'أقدم', test: (n) => n > 7 },
  ];
  const groups = BUCKETS.map((g) => {
    const mine = rows.filter((b) => g.test(ageOf(b)));
    const by = new Map();
    for (const b of mine) {
      const cur = b.currency || currency();
      by.set(cur, Math.round(((by.get(cur) || 0) + dueOfBooking(b)) * 100) / 100);
    }
    return { ...g, rows: mine, line: [...by.entries()].map(([cur, v]) => money(v, cur)).join(' · ') };
  }).filter((g) => g.rows.length);
  const writtenOff = visibleBookings().filter((b) => b.writtenOff && (!picked || b.sellerId === picked));
  // The row keeps the app's own row layout, and the write-off chip rides inside
  // it the way the cancellation answers already do.
  const rowHtml = (b) => `<a class="row stack" href="#/booking/${esc(b.id)}">
      <span class="row-main">
        <span class="row-title">${esc(partyLabel(b))}</span>
        <span class="row-sub">${esc(b.tripName || '—')} · ${esc(fmtDate(b.tripDate))} · ${esc(owedAgeWords(b))}${
          isSeller() ? '' : ` · ${esc(sellerNameOf(b))}`
        }</span>
      </span>
      <span class="row-amount">${esc(money(dueOfBooking(b), b.currency))}</span>
      ${isManager() ? `<span class="row-cancel"><button class="chip-btn" type="button" data-wo="${esc(b.id)}">${esc(t('شطب'))}</button></span>` : ''}
    </a>`;
  page(
    `<h2 class="section">${esc(isSeller() ? t('الباقي على تكتاتك') : t('الباقي'))}</h2>
    ${
      picks.length
        ? `<div class="filters"><select id="ow-seller"><option value="">${esc(t('كل البائعين'))}</option>${picks
            .map((a) => `<option value="${esc(a.id)}" ${picked === a.id ? 'selected' : ''}>${esc(a.name)}</option>`)
            .join('')}</select></div>`
        : ''
    }
    <div class="card"><div class="list-total">${
      rows.length ? `${countPhrase(rows.length, 'booking')} · ${esc(t('الباقي'))} ${esc(totalLine)}` : esc(isSeller() ? t('مفيش باقي على حد في تكتاتك') : t('مفيش حد عليه باقي'))
    }</div>
    ${
      groups.length > 1
        ? `<div class="owed-ages">${groups
            .map((g) => `<span class="nw">${esc(t(g.label))}: ${esc(arDigits(g.rows.length))} · ${esc(g.line)}</span>`)
            .join('')}</div>`
        : ''
    }</div>
    ${
      groups.length
        ? groups
            .map(
              (g) => `<h2 class="section">${esc(t(g.label))} — ${esc(g.line)}</h2>
      <div class="card list">${g.rows.map(rowHtml).join('')}</div>`,
            )
            .join('')
        : ''
    }
    ${
      writtenOff.length
        ? `<h2 class="section">${esc(t('مشطوب'))}</h2>
      <div class="card list">${writtenOff
        .map(
          (b) => `<a class="row stack" href="#/booking/${esc(b.id)}">
        <span class="row-main"><span class="row-title">${esc(partyLabel(b))}</span>
        <span class="row-sub">${esc(b.tripName || '—')} · ${esc(fmtDate(b.tripDate))} · ${esc((b.writtenOff && b.writtenOff.byName) || '—')}${
          isManager() && b.writtenOff && b.writtenOff.reason ? ' · ' + esc(b.writtenOff.reason) : ''
        }</span></span>
        <span class="row-amount${isManager() ? '' : ' cancelled'}">${esc(
          money((b.writtenOff && b.writtenOff.amount) || 0, (b.writtenOff && b.writtenOff.currency) || b.currency),
        )}</span>
      </a>`,
        )
        .join('')}</div>`
        : ''
    }`,
    { active: '', back: '#/home' },
  );
  const picker = $('#ow-seller');
  if (picker)
    picker.onchange = () => {
      state.owedSeller = picker.value || '';
      renderOwed();
    };
  document.querySelectorAll('[data-wo]').forEach((btn) => {
    btn.onclick = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      writeOffSheet(state.bookings.find((b) => b.id === btn.dataset.wo));
    };
  });
}

// Writing off a balance is the manager's call and it is recorded, never erased:
// the ticket keeps the amount, the reason and who signed it off, and it leaves
// الباقي. A seller never sees the button.
function writeOffSheet(bk) {
  if (!bk || !isManager()) return;
  const due = dueOfBooking(bk);
  const cur = bk.currency || currency();
  let pressed = false;
  const s = sheet(`<div class="pad form">
    <h3>${esc(t('شطب'))}</h3>
    <p class="hint">${esc(partyLabel(bk))} · ${esc(bk.tripName || '—')} · ${esc(money(due, cur))}</p>
    <label>${esc(t('السبب'))}<input id="wo-reason" type="text" autocomplete="off"></label>
    <button class="primary" id="wo-go" type="button">${esc(t('اشطب الباقي'))}</button>
    <button class="ghost" type="button" data-close>${esc(t('رجوع'))}</button>
  </div>`);
  watchConfirm(s, '#wo-go', () => pressed || !s.el.isConnected, 'الزرار مردش — دوس تاني. لو فضل كده، اقفل الشيت وافتحه من الأول.');
  // Delegated on the sheet: a redraw cannot leave this on a node nobody taps.
  on(s.el, 'click', '#wo-go', async () => {
    pressed = true;
    if (await licenceLock(t('الشطب مقفول'))) return;
    const reason = String((s.el.querySelector('#wo-reason') || {}).value || '').trim();
    if (!reason) return fieldError(s.el.querySelector('#wo-reason'), t('اكتب سبب الشطب'));
    const woSaved = await patchBk(bk.id, {
      writtenOff: {
        at: stampLocal(),
        byId: (state.account && state.account.id) || '',
        byName: (state.account && state.account.name) || '',
        reason,
        amount: due,
        currency: cur,
      },
    });
    if (!woSaved) {
      toast(t('الشطب ما اتسجلش — الباقي زي ما هو. جرّب تاني'), 'err');
      pressed = false;
      return;
    }
    // The money is in the log because it happened; the reason is not, because
    // the seller reads his own ticket's history and the reason is the manager's
    // judgement about a guest. It lives on the ticket, where only the manager
    // sees it.
    await logEvent(`شطب الباقي ${money(due, cur)}`, { kind: 'booking', targetId: bk.id, writtenOff: due, reason });
    // The same rule as a cancel: the day's saved close is never touched, and the
    // write-off is written under that day as its own marked line.
    if (dayClosedFor(bk.tripDate, bk.sellerId).length) {
      const acc = state.account || {};
      await logEvent(
        `بعد التقفيل: شطب باقي تكت ${bk.serial || ''} · ${money(due, cur)} · ${acc.name || ''} · ${fmtTime(stampLocal())}`,
        { kind: 'afterclose', targetId: String(bk.tripDate || '').slice(0, 10), serial: bk.serial || '', amount: due, currency: cur },
      );
    }
    await reload();
    syncNow();
    s.close();
    toast(t('اتشطب'));
    renderOwed();
  });
}

// --- one search over every ticket, not just today's ----------------------
// A guest from three months back is found by name or by passport number. The
// list is the bookings already in memory, which is every ticket this device
// holds, filtered to what this account may see.
function renderSearch() {
  if (!state.account) return goHome();
  page(
    `<h2 class="section">${esc(t('دوّر على تكت'))}</h2>
    <div class="card form">
      <input id="q" type="search" dir="auto" autocomplete="off" placeholder="${esc(t('الاسم أو رقم جواز السفر'))}">
      <p class="hint">${esc(
        // The promise has to be the search's own truth: a seller's screen reads
        // the tickets he wrote, whatever their date, and telling him it searches
        // the whole centre sent him looking for a colleague's guest and finding
        // nothing. The manager and the assistant do read the whole centre.
        isSeller()
          ? t2('بيدوّر في كل التكتات اللي كتبتها، مش في حجوزات النهارده بس', 'Searches every ticket you wrote, not just today’s bookings')
          : t('بيدوّر في كل التكتات، مش في حجوزات النهارده بس'),
      )}</p>
    </div>
    <div id="q-results"></div>`,
    { active: '', back: '#/home' },
  );
  const input = $('#q');
  const box = $('#q-results');
  // The row carried the price and nothing else, so «€65» at a desk read as the
  // ticket's price when it was the balance on it. The state says which: what is
  // owed, that it is paid, or that it was cancelled and refunded.
  const searchRowState = (b) => {
    const cur = b.currency || currency();
    if (b.cancelled) {
      const back = Number((b.cancelled && b.cancelled.moneyAmount) || 0);
      return back ? `${t('ملغي — اترجّع')} ${money(back, (b.cancelled && b.cancelled.moneyCurrency) || cur)}` : t('ملغي');
    }
    if (b.writtenOff) return t('مشطوب — مش مستحق');
    const due = Math.max(0, Math.round((Number(b.price || 0) - Number(b.amountPaid || 0)) * 100) / 100);
    if (due > 0.004) return `${t('عليه باقي')} ${money(due, cur)}`;
    return t('مدفوع');
  };
  const rowHtml = (b) => {
    // The name and the party size are two pieces, never one string: «+2» glued
    // to an Arabic name came out as the number sitting inside the name.
    const first = guestList(b)[0] || {};
    const name = [first.firstName, first.lastName].map((v) => String(v || '').trim()).filter(Boolean).join(' ') || '—';
    const pax = partySize(b);
    return `<a class="row stack" href="#/booking/${esc(b.id)}">
      <span class="row-main">
        <span class="row-title">${esc(name)}${b.cancelled ? ` <span class="chip st-chip off">${esc(t('ملغي'))}</span>` : ''}${
          pax > 1 ? ` <span class="chip nw" dir="ltr">+${esc(pax - 1)}</span>` : ''
        }</span>
        <span class="row-sub">${esc(fmtDate(b.tripDate))} · ${esc(b.tripName || '—')} · ${esc(boatPair(b.boatName) || b.boatName || '—')}</span>
        <span class="row-sub">${esc(searchRowState(b))}</span>
      </span>
      <span class="row-amount">${esc(money(b.price, b.currency))}</span>
    </a>`;
  };
  // An empty search box is not an empty screen: a seller who opens it sees the
  // last tickets written, so he can tell at a glance that it works and reach one
  // he wrote this morning without typing a name.
  const recent = () =>
    visibleBookings()
      .slice()
      .sort((a, b) => String(b.createdAt || b.tripDate || '').localeCompare(String(a.createdAt || a.tripDate || '')))
      .slice(0, 12);
  const paint = () => {
    const q = normSearch(input.value);
    if (!q) {
      const rows = recent();
      box.innerHTML = rows.length
        ? `<p class="hint">${esc(t('آخر التكتات'))}</p><div class="card list">${rows.map(rowHtml).join('')}</div>`
        : `<div class="card"><div class="empty">${esc(t('لسه مفيش تكتات'))}</div></div>`;
      return;
    }
    const digits = String(input.value || '').replace(/[^0-9]/g, '');
    // A date typed any of the ways he writes one finds that day's tickets.
    const wanted = parseSearchDate(input.value);
    const rows = visibleBookings()
      .filter((b) => {
        if (wanted && String(b.tripDate || '') === wanted) return true;
        const names = [b.firstName, b.lastName, `${b.firstName || ''} ${b.lastName || ''}`, ...guestList(b).map((g) => `${g.firstName || ''} ${g.lastName || ''}`)]
          .map(normSearch)
          .join(' ');
        const pp = normSearch(b.passportNumber);
        const serial = serialKey(b.serial);
        const typed = serialKey(input.value);
        if (names.includes(q) || (pp && pp.includes(q))) return true;
        if (serial && typed && serial.includes(typed)) return true;
        if (digits.length >= 4) {
          const phone = String(b.guestPhone || '').replace(/[^0-9]/g, '');
          if (phone && phone.includes(digits)) return true;
        }
        return false;
      })
      .sort((a, b) => String(b.tripDate || '').localeCompare(String(a.tripDate || '')))
      .slice(0, 60);
    box.innerHTML = rows.length
      ? `<div class="card list">${rows.map(rowHtml).join('')}</div>`
      : `<div class="card"><div class="empty">${esc(
          wanted
            ? `مفيش تكتات في ${fmtDate(wanted)}`
            : isSeller()
              ? t2('مفيش تكت بالاسم أو الرقم ده في التكتات اللي كتبتها — لو الضيف متسجل على بائع تاني، المدير يلاقيه', 'No ticket under that name or number among the tickets you wrote — if the guest was booked by another seller, the manager can find it')
              : t('مفيش تكت بالاسم أو الرقم ده'),
        )}</div></div>`;
  };
  input.oninput = paint;
  paint();
  setTimeout(() => input.focus(), 120);
}

// Two ordered lists for one month: the hotels that brought the guests, and the
// trips that sold. A list, not a chart: on a phone a row of numbers under a
// name is read in a second, and it can be compared line by line.
function renderRank() {
  if (!isManager()) return goHome();
  const month = state.rankMonth || thisMonth();
  const rows = state.bookings.filter((b) => !b.cancelled && String(b.tripDate || '').slice(0, 7) === month);
  const guestsOf = (b) => Number(b.pax || 1) + Number(b.infants || 0);

  const byHotel = new Map();
  for (const b of rows) {
    // A booking with no hotel did not come through one; it belongs in the
    // totals, not in a hotel's line.
    const k = String(b.hotel || '').trim();
    if (!k) continue;
    const cur = byHotel.get(k) || { name: k, guests: 0, rows: [] };
    cur.guests += guestsOf(b);
    cur.rows.push(b);
    byHotel.set(k, cur);
  }
  const hotels = [...byHotel.values()].sort(
    (a, b) => b.guests - a.guests || b.rows.length - a.rows.length || a.name.localeCompare(b.name),
  );

  const byTrip = new Map();
  for (const b of rows) {
    const k = String(b.tripName || '').trim() || '—';
    const cur = byTrip.get(k) || { name: k, rows: [] };
    cur.rows.push(b);
    byTrip.set(k, cur);
  }
  const trips = [...byTrip.values()].sort(
    (a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name),
  );

  const list = (items, line) =>
    items.length
      ? items.map((it, i) => line(it, i + 1)).join('')
      : `<div class="empty">${esc(t('مفيش حجوزات في الشهر ده'))}</div>`;

  page(
    `<h2 class="section">${esc(t('الترتيب'))}</h2>
    <div class="card form">
      <label>${esc(t('الشهر'))}<input type="month" id="rk-month" value="${esc(month)}"></label>
      <div class="hint">${esc(t('الحجوزات اللي رحلتها في الشهر ده، والملغي مش محسوب.'))}</div>
    </div>
    <div class="stat-grid">
      <div class="stat">${statCard(rows.length, 'booking')}</div>
      <div class="stat">${statCard(sum(rows, guestsOf), 'guest')}</div>
      <div class="stat"><b>${hotels.length}</b><span>${esc(t('فنادق'))}</span></div>
    </div>
    <h2 class="section">${esc(t('الفنادق بعدد الضيوف'))}</h2>
    <div class="card rank-card">
      ${list(
        hotels,
        (h, n) => `<div class="rank-row">
          <span class="rank-n">${n}</span>
          <span class="rank-main"><b>${esc(h.name)}</b><span class="rank-sub">${esc(countPhrase(h.rows.length, 'booking'))}</span></span>
          <span class="rank-fig">${statCard(h.guests, 'guest')}</span>
        </div>`,
      )}
    </div>
    <h2 class="section">${esc(t('الرحلات بعدد الحجوزات'))}</h2>
    <div class="card rank-card">
      ${list(
        trips,
        (tr, n) => `<div class="rank-row">
          <span class="rank-n">${n}</span>
          <span class="rank-main"><b>${esc(tr.name)}</b><span class="rank-sub">${esc(t('محصّل'))} ${esc(moneyTotals(tr.rows, 'amountPaid'))}</span></span>
          <span class="rank-fig">${statCard(tr.rows.length, 'booking')}</span>
        </div>`,
      )}
    </div>
    <p class="hint">${esc(t('قراءة بس — الأرقام من الحجوزات نفسها.'))}</p>`,
    { active: 'manager', back: '#/manager' },
  );

  $('#rk-month').onchange = () => {
    state.rankMonth = $('#rk-month').value || month;
    renderRank();
  };
}

// --- settings ----------------------------------------------------------

// --- بيانات السنتر ------------------------------------------------------
//
// The centre's own identity — name, phone, location, logo — on its own screen,
// behind one row on settings. They were three fields in the middle of the
// settings list, where a seller scrolling for the language switch could change
// the name on every ticket by accident.
async function renderCentreInfo() {
  if (!isManager()) return goHome();
  const syncUrl = await meta.get('syncUrl', '');
  const centreCode = displayCode(await meta.get('centreKey'));
  page(
    `<h2 class="section">بيانات السنتر</h2>
    <div class="card form">
      <label>اسم السنتر<input id="ci-name" dir="auto" value="${esc(state.centre.name || '')}"></label>
      <label>التليفون<input id="ci-phone" type="tel" inputmode="tel" dir="ltr" style="text-align:left" value="${esc(state.centre.phone || '')}"></label>
      <label>الموقع الإلكتروني<input id="ci-site" inputmode="url" autocapitalize="none" spellcheck="false" dir="ltr" style="text-align:left" placeholder="example.com" value="${esc(state.centre.website || state.centre.location || '')}"></label>
      <label>عنوان السنتر — بيطلع تحت الاسم على كل ورقة
        <input id="ci-addr" dir="auto" placeholder="الشارع والمنطقة، مثال: شارع النصر، الغردقة" value="${esc(state.centre.address || '')}">
      </label>
      <label>إيميل السنتر<input id="ci-email" dir="ltr" type="email" inputmode="email" autocapitalize="none" spellcheck="false" autocomplete="off" style="text-align:left" placeholder="info@example.com" value="${esc(state.centre.email || '')}"></label>
      <div class="hint" id="ci-mail-state">${esc(
        mailBroken()
          ? t('إرسال الإيميل من التطبيق مش شغال دلوقتي — السبب عند خدمة الإيميل، وبيتظبط من عند صاحب التطبيق. التكت بيروح واتساب لحد ما يتظبط.')
          : t('إرسال الإيميل شغال — التكت بيروح على إيميل الضيف، وواتساب بيفتح معاه.'),
      )}</div>
      <label>لوجو السنتر (صورة — بتظهر على التكت والورق)
        <span class="file-shell">
          <input type="file" id="ci-logo" class="file-native" accept="image/*">
          <span class="file-face">
            <span class="file-btn">${esc(t('اختار صورة'))}</span>
            <span class="file-name" id="ci-logo-name">${esc(state.centre.logo ? 'الصورة محفوظة' : 'مفيش صورة مختارة')}</span>
          </span>
        </span>
      </label>
      ${
        state.centre.logo
          ? `<div class="hint"><img src="${esc(state.centre.logo)}" alt="" style="height:44px;border-radius:8px"></div>`
          : ''
      }
      <button class="primary" id="ci-save">${esc(t('احفظ'))}</button>
    </div>
    <p class="hint">الاسم واللوجو والعنوان والتليفون والموقع بيطلعوا فوق كل ورقة من ورق التطبيق. اللي تسيبه فاضي مش بيتطبع خالص.</p>
    <h2 class="section">المزامنة والكود</h2>
    <div class="set-list">
      <div class="card form">
        <label>عنوان المزامنة (URL)<input id="s-sync" inputmode="url" autocapitalize="none" spellcheck="false" dir="ltr" placeholder="https://…" value="${esc(syncUrl || DEFAULT_SYNC_URL)}"></label>
        <div class="btn-row">
          <button class="ghost" id="s-sync-save">احفظ العنوان</button>
        </div>
        <div class="hint" id="s-sync-out">${esc(
          // Read at the moment the screen is drawn, from the licence, not from
          // whatever the last round trip said: a centre whose subscription has
          // lapsed must never see «متزامن» under the sync address.
          syncStopped() ? t('المزامنة متوقفة لحد ما الاشتراك يتسجل') : state.syncStatus || ''
        )}</div>
      </div>
      <div class="card form">
        <div class="muted">كود فتح البيانات على جهاز تاني</div>
        <div id="s-code-wrap"><button class="ghost" id="s-code-show" type="button">${esc(t('اعرض كود السنتر'))}</button></div>
      </div>
    </div>
    `,
    { active: 'settings', back: '#/settings' },
  );
  const syncSave = $('#s-sync-save');
  if (syncSave)
    syncSave.onclick = async () => {
      await setSyncUrl($('#s-sync').value);
      toast('اتحفظ عنوان المزامنة');
    };
  // The centre code is a key to every record on the centre's server, and this
  // screen is one anyone can be handed. It stays hidden until he asks for it.
  // Bound once, on the app container, not on the button of this render: the
  // screen redraws itself as the centre's details arrive, and a tap that landed
  // on the button from the previous draw did nothing at all — the manager
  // pressed «اعرض كود السنتر» and the first press was swallowed. Delegation
  // survives every redraw, and the code is read at the moment of the tap.
  if (!codeShowBound) {
    codeShowBound = true;
    on($('#app'), 'click', '#s-code-show', async () => {
      const wrap = $('#s-code-wrap');
      if (!wrap) return;
      const code = displayCode(await meta.get('centreKey').catch(() => null));
      wrap.innerHTML = `<div class="recovery-code small-code">${codeHtml(code)}</div>
        <button class="ghost" id="s-copy" type="button">${esc(t('انسخ الكود'))}</button>`;
      const copy = $('#s-copy');
      if (copy)
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast('اتنسخ');
          } catch (e) {
            toast('انسخه باليد', 'warn');
          }
        };
    });
  }
  // The file field wears the app's own face: the browser's «Choose File» button
  // is the one control on this screen that still looked like a browser.
  const logoEl = $('#ci-logo');
  if (logoEl)
    logoEl.onchange = () => {
      const f = logoEl.files && logoEl.files[0];
      const nm = $('#ci-logo-name');
      if (nm) nm.textContent = f ? f.name : 'مفيش صورة مختارة';
    };
  const save = $('#ci-save');
  if (save)
    save.onclick = async () => {
      if (String($('#ci-phone').value || '').trim() && !phoneLooksReal($('#ci-phone').value)) {
        return toast(PHONE_HELP, 'err');
      }
      state.centre = {
        ...state.centre,
        name: $('#ci-name').value.trim(),
        phone: $('#ci-phone').value.trim(),
        // The website, exactly as he types it: no https:// added, no trailing
        // slash stripped. It prints the way he wrote it.
        website: $('#ci-site').value.trim(),
        address: $('#ci-addr').value.trim(),
        // The paper code is no longer a field on this screen: whatever the
        // centre already had stays as it is (the spread above keeps it), and a
        // centre that never had one prints the bare form number.
        // Kept for the guest's copy of the ticket and for the centre's own
        // records. Nothing sends mail from here: this is an address, not a
        // mail service.
        email: $('#ci-email').value.trim(),
        location: undefined,
      };
      const logoInput = $('#ci-logo');
      const file = logoInput && logoInput.files && logoInput.files[0];
      if (file && file.size) {
        state.centre.logo = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
      }
      await meta.set('centre', state.centre);
      await store.put('centre', state.centre, 'centre');
      reportCentreInfo(state.centre).catch(() => {});
      applyAppName().catch(() => {});
      paintWeather();
      toast('اتحفظ');
      renderCentreInfo();
    };
}

// The language choice, behind the row instead of sitting open on the page: two
// big buttons in the middle of settings made the screen read as a form.
function langPickerSheet() {
  const s = sheet(`<div class="pad form">
    <h3>لغة التطبيق</h3>
    <button class="set-row" data-pick-lang="ar" type="button">
      <span class="set-main"><b>عربي</b></span>
      ${getLang() === 'ar' ? '<span class="set-chev">✓</span>' : '<span class="set-chev">›</span>'}
    </button>
    <button class="set-row" data-pick-lang="en" type="button" style="margin-top:10px">
      <span class="set-main"><b>English</b></span>
      ${getLang() === 'en' ? '<span class="set-chev">✓</span>' : '<span class="set-chev">›</span>'}
    </button>
    <button class="ghost" data-close>رجوع</button>
  </div>`);
  s.el.querySelectorAll('[data-pick-lang]').forEach((b) => {
    b.onclick = async () => {
      await meta.set('lang', b.dataset.pickLang);
      setLang(b.dataset.pickLang);
      s.close();
      // The whole screen, not just the settings list: a switch that only redrew
      // this page left every other screen in the old language until the app was
      // reloaded, which read as strings that had never been translated.
      route(location.hash || '#/home');
    };
  });
}

// --- النسخ الاحتياطي ----------------------------------------------------
//
// Its own page, like بيانات السنتر: the settings list stays a list of doors.
// The automatic copy keeps running on its own exactly as before — this screen
// only says what exists and lets him take one now, download one, or restore one.
async function renderBackup() {
  if (!isManager()) return goHome();
  const list = await autoBackupIndex();
  // Each row says the size of the file that copy makes, so the number on the
  // card and the number in his file manager are the same number.
  for (const b of list) {
    const text = await local.get('autobk:' + b.day).catch(() => null);
    b.fileBytes = text ? sealedFileBytes(text, b.at) : b.bytes;
  }
  const err = await meta.get('autoBackupError');
  const kb = (n) => `${Math.max(1, Math.round(Number(n || 0) / 1024))} ${t('كيلوبايت')}`;
  // Does the newest copy hold the work on this phone right now? The screen said
  // «نسخة كل يوم» and a manager read it as «today is covered» while the newest
  // copy predated every booking he had made. It says what it actually holds.
  const newest = list[0] || null;
  const fpNow = backupFp();
  const bkFreshLine = !newest
    ? t('لسه مفيش نسخة — أول واحدة بتتعمل أول ما التطبيق يفتح.')
    : newest.fp === fpNow
      ? `${t('آخر نسخة فيها كل شغل التليفون لحد دلوقتي')} — ${fmtTime(newest.at)}.`
      : `${t('آخر نسخة مش فيها آخر تعديل')} — ${t('آخر نسخة قبل')} ${backupAgo(newest.at)}. ${t('اعمل نسخة دلوقتي قبل ما تقفل التطبيق.')}`;
  page(
    `<h2 class="section">النسخ الاحتياطي</h2>
    <div class="card">
      <p class="hint" style="margin:0">التطبيق بياخد نسخة لوحده على التليفون ده: بعد كل تقفيل، وأثناء الشغل كل شوية لو فيه حاجة اتغيرت.
      بيحتفظ بآخر ${AUTO_BACKUP_KEEP} نسخ، ولو التليفون اتملى بيشيل الأقدم ويكمّل.
      النسخ دي جوه التطبيق على الجهاز — لو التليفون اتكسر مش هتلاقيها، عشان كده «نزّل نسخة» لسه موجود.</p>
      <p class="hint" style="margin:8px 0 0">${esc(bkFreshLine)}</p>
    </div>
    ${
      err
        ? `<p class="warn">آخر نسخة ما اتعملتش (${esc(fmtDate(err.day))}) — ${
            err.why === 'full' ? 'التليفون مليان' : 'حصلت مشكلة وقت التجهيز'
          }. امسح حاجة من التليفون أو نزّل نسخة بملف.</p>`
        : ''
    }
    <div class="card list">
      ${
        list.length
          ? list
              .map(
                (b) => `<div class="row bk-row">
          <span class="row-main">
            <span class="row-title">${esc(fmtDate(b.day))}</span>
            <span class="row-sub">${esc(countPhrase(b.live, 'record'))} · ${esc(t2('الملف', 'file'))} ${esc(kb(b.fileBytes || b.bytes))} · ${esc(fmtTime(b.at))}</span>
          </span>
          <span class="row-cancel">
            <button class="chip-btn" data-bk-restore="${esc(b.day)}">رجّع</button>
          </span>
        </div>`,
              )
              .join('')
          : '<div class="empty">لسه مفيش نسخة — أول واحدة بتتعمل أول ما التطبيق يفتح في اليوم.</div>'
      }
    </div>
    <button class="primary" id="bk-dl-now">${esc(t2('نزّل (برقم سري)', 'Download (with a passcode)'))}</button>
    <button class="primary" id="bk-restore-file">رجّع من ملف نزّلته</button>
    <button class="ghost" id="bk-now">اعمل نسخة دلوقتي</button>
    ${syncStopped()
      ? `<p class="hint">${esc(t('السيرفر مش عارف السنتر ده لسه، فمفيش حاجة تتنزّل منه. اللي على التليفون هو اللي شغال، ولما الاشتراك يتسجل التنزيل يرجع.'))}</p>`
      : `<button class="ghost" id="bk-pull-all">${esc(t2('نزّل كل البيانات من السيرفر من جديد', 'Download everything from the server again'))}</button>`}
    <p class="hint" id="bk-pull-note" style="margin-top:6px">${esc(t2('بيمسح علامة آخر حاجة اتقرت من السيرفر، وبيرجع يجيب كل حاجة من الأول. ده اللي بيجيب التكتات اللي اتسجلت وقت ما التليفون كان داخل بحساب بائع. بياخد دقيقة أو اتنين حسب النت، ومش بيمسح حاجة من على التليفون.', 'It forgets how far it had read from the server and fetches everything again. This is what brings back tickets recorded while this phone was signed in as a seller. It takes a minute or two, and it deletes nothing on the phone.'))}</p>
    <button class="ghost" id="bk-push-all">${esc(t2('ارفع كل البيانات للسيرفر من جديد', 'Upload everything to the server again'))}</button>
    <p class="hint" id="bk-push-note" style="margin-top:6px">${esc(t2('لو السيرفر ضاع منه حاجة والتطبيق فاكر إنه مزامن، الزرار ده يبعت كل اللي على التليفون تاني.', 'If the server has lost something while the app believed it was in sync, this sends everything on the phone again.'))}</p>
    <p class="hint">${
      getLang() === 'en'
        ? 'The file carries everything: bookings, accounts, the lists and the centre code. Keep it somewhere safe, and do not send it by email or chat: whoever has the file has the centre code and can open this centre\'s data.'
        : 'النسخة فيها كل حاجة: الحجوزات والحسابات والقوائم وكود السنتر. خليها في مكان أمين، وما تبعتهاش على الإيميل ولا الشات — اللي معاه الملف معاه كود السنتر، ويقدر يفتح بيانات السنتر.'
    }</p>`,
    { active: 'settings', back: '#/settings' },
  );
  const pullAll = $('#bk-pull-all');
  if (pullAll)
    pullAll.onclick = async () => {
      const note = $('#bk-pull-note');
      pullAll.disabled = true;
      if (note) note.textContent = t2('بينزّل كل حاجة من السيرفر…', 'Fetching everything from the server…');
      try {
        await meta.set('syncCursors', {});
        await meta.set('lastSeq', 0);
        await meta.set('lastSeqId', null);
        const r = await syncNowFresh({ force: true });
        if (r && r.error) {
          if (note) note.textContent = `ما نزلش (${r.error}). جرّب تاني لما النت يرجع.`;
        } else {
          const got = r && typeof r.pulled === 'number' ? r.pulled : 0;
          if (note) note.textContent = `نزل ${got} سجل من السيرفر. لو السنتر كبير سيب التطبيق مفتوح شوية وهو بيكمّل.`;
          toast(`نزل ${got} سجل`);
          await loadAll();
        }
      } catch (e) {
        if (note) note.textContent = 'ما نزلش — جرّب تاني.';
      }
      pullAll.disabled = false;
    };
  const pushAll = $('#bk-push-all');
  if (pushAll)
    pushAll.onclick = async () => {
      const note = $('#bk-push-note');
      pushAll.disabled = true;
      if (note) note.textContent = t2('بجمع اللي على التليفون…', 'Gathering what is on the phone…');
      try {
        const r = await reuploadEverything();
        const res = r.result || {};
        if (!res.error) await flushVerifiers(true).catch(() => {});
        if (res.error) {
          if (note) note.textContent = `ما اتبعتش (${res.error}). جرّب تاني لما النت يرجع.`;
        } else {
          if (note) note.textContent = `اتبعت ${r.marked} سجل للسيرفر.`;
          toast(`اتبعت ${r.marked} سجل`);
        }
      } catch (e) {
        if (note) note.textContent = 'ما اتبعتش — جرّب تاني.';
      }
      pushAll.disabled = false;
    };
  // The file door, on this screen as well as in البيانات: a manager whose phone
  // is gone is looking at this screen for a way back in, and the daily copies
  // below are on the phone that is gone.
  const restoreFileBtn = $('#bk-restore-file');
  if (restoreFileBtn) restoreFileBtn.onclick = () => pickRestoreFile();
  const now = $('#bk-now');
  if (now)
    now.onclick = async () => {
      const r = await autoBackup(true);
      if (r.error) return toast(r.error === 'full' ? 'التليفون مليان — امسح حاجة وجرّب' : 'النسخة ما اتعملتش', 'err');
      toast(`النسخة اتعملت — ${r.live} سجل`);
      renderBackup();
    };
  document.querySelectorAll('[data-bk-restore]').forEach((btn) => {
    btn.onclick = () => restoreAutoBackup(btn.dataset.bkRestore);
  });
  // One download. It takes a copy at the moment he taps it and hands that one
  // out, because a backup he has to remember to refresh first is not a backup:
  // the screen used to offer him yesterday's snapshot beside today's and let him
  // pick wrong. The rows keep «رجّع» — an old copy is for going back to.
  const downloadSnapshot = async (day) => {
    {
      const text = await local.get('autobk:' + day);
      if (!text) return toast('النسخة دي مش موجودة على الجهاز', 'err');
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch (e) {
        return toast('النسخة دي مش مقروءة', 'err');
      }
      // A file that leaves this phone is sealed, whichever door it went through.
      // The copy on the phone carries the centre key so the app can restore it
      // itself; a file in a chat, on a laptop or on a lost phone must not.
      const sealed = payload && payload.sealed ? payload : await (async () => {
        const passphrase = await askPassphrase({
          confirm: true,
          title: 'نزّل النسخة برقم سري',
          body: 'الملف ده فيه كل حاجة: الحجوزات وجوازات السفر وكود السنتر. بيتقفل برقم سري انت بتختاره — من غيره محدش يقدر يفتحه. اكتبه في مكان تعرفه: من غيره النسخة مش هتترجع.',
        });
        if (!passphrase) return null;
        return sealPayload(payload, passphrase);
      })();
      if (!sealed) return;
      const blob = new Blob([JSON.stringify(sealed, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `divebook-backup-${day}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      // The size he hears is the file's own size, counted off the blob he just
      // got, and the count is the copy's count — the two things he can check.
      const live = ((payload && payload.records) || []).filter((r) => !r.deleted).length;
      toast(`نزل الملف — ${Math.max(1, Math.round(blob.size / 1024))} كيلوبايت · ${countPhrase(live, 'record')}`);
      return { bytes: blob.size, live, at: (payload && payload.at) || null, day };
    }
  };
  const fresh = $('#bk-dl-now');
  if (fresh)
    fresh.onclick = async () => {
      fresh.disabled = true;
      const r = await autoBackup(true).catch(() => null);
      if (!r || r.error) {
        fresh.disabled = false;
        return toast(r && r.error === 'full' ? 'التليفون مليان — امسح حاجة وجرّب' : 'النسخة ما اتعملتش', 'err');
      }
      const list = await autoBackupIndex();
      const newest = list && list[0];
      if (!newest) {
        fresh.disabled = false;
        return toast('النسخة ما اتعملتش', 'err');
      }
      await downloadSnapshot(newest.day);
      fresh.disabled = false;
      renderBackup();
    };
}

// --- the papers -------------------------------------------------------
//
// Every paper the app prints, on one screen: the seven that come off today's
// tickets, then the four blank forms. Each card is the print button — tapping
// it opens what that paper needs under the card itself (a date, a boat, a
// ticket number, a seller, a number of copies) with the print beside it, so
// nothing has to leave this screen to reach a paper.
//
// The list is data: the next paper is one entry here and one print function
// behind it, and this screen does not change shape. Every paper also keeps the
// button it already has on the screen that owns it — this is the one place that
// has all of them, not the only way to reach one.

// The date a paper prints for, already holding today: nine times out of ten
// that is the day the desk wants, and the field is there for the tenth.
// The app's own date control, not the browser's: the native field is invisible
// inside a .date-shell and the echo under it shows the day the way every other
// screen shows a date. A raw <input type="date"> in the middle of a navy card
// reads as a piece of another app.
function paperDateField(id) {
  return `<label><span class="lbl-row">${esc(t('اليوم'))}</span>
      <span class="date-shell">
        <input id="${id}" type="date" value="${todayISO()}">
        <span class="date-echo" dir="ltr">${esc(fmtDate(todayISO()))}</span>
      </span></label>`;
}

// One picker for the papers screen: the field looks like the rest of the app and
// opens the same full-screen search sheet the booking form uses, so a boat, a
// trip or a seller is never chosen from a raw browser list.
const PAPER_PICK = new Map();
function paperPickField(id, label, items) {
  if (!items.length) return `<p class="hint">${esc(t('مفيش حاجة تختارها هنا.'))}</p>`;
  PAPER_PICK.set(id, items);
  return `<div class="field-block">
    <span class="lbl-row">${esc(label)}</span>
    <button type="button" class="pick-field${items[0].value ? '' : ' pick-unset'}" id="${id}" aria-haspopup="dialog"><span class="pk-text">${esc(items[0].label)}</span><span class="pick-caret">\u25be</span></button>
    <input type="hidden" id="${id}-value" value="${esc(items[0].value)}">
  </div>`;
}

function bindPaperPick(id, onChange) {
  const btn = document.getElementById(id);
  const val = document.getElementById(id + '-value');
  const items = PAPER_PICK.get(id) || [];
  if (!btn || !val || !items.length) return;
  const paint = () => {
    const hit = items.find((x) => x.value === val.value) || items[0];
    const span = btn.querySelector('.pk-text');
    if (span) span.textContent = hit ? hit.label : '';
    btn.classList.toggle('pick-unset', !val.value);
  };
  paint();
  btn.onclick = () => {
    const s = sheet(
      `<div class="pick-full" dir="${getComputedStyle(document.body).direction}">
        <div class="pick-head"><b>${esc(t('اختار'))}</b>
          <button class="round-btn" data-close aria-label="${esc(t('قفل'))}">\u2715</button></div>
        <div class="pick-search-wrap"><input id="pp-search" class="pick-search" placeholder="${esc(t('دوّر'))}" autocomplete="off" autocapitalize="words"></div>
        <div class="hotel-list" id="pp-rows"></div>
      </div>`,
      { full: true },
    );
    // The direction the sheet actually renders in, not the attribute someone
    // remembered to set: the app's Arabic is carried by the document element,
    // by the body or by the screen, and all three end up here.
    const rtl = getComputedStyle(document.body).direction === 'rtl';
    const search = s.el.querySelector('#pp-search');
    const rows = s.el.querySelector('#pp-rows');
    const paintRows = () => {
      const q = normSearch(search.value.trim());
      const list = q ? items.filter((x) => normSearch(x.label).includes(q)) : items;
      rows.innerHTML = list.length
        ? list
            .map((x) => {
              const on = x.value === val.value;
              const tick = on ? '<span class="hr-tick">\u2713</span>' : '';
              // The tick sits at the row's trailing edge: the right in English,
              // the left in Arabic, which is the same row mirrored.
              // dir="auto" would let a Latin boat name pull the row back to the
              // left in an Arabic sheet, so in Arabic the name inherits the
              // sheet's direction and starts where the tick is.
              return `<button class="hotel-row${on ? ' on' : ''}" type="button" data-pick="${esc(x.value)}"><b${rtl ? '' : ' dir="auto"'}>${esc(x.label)}</b>${tick}</button>`;
            })
            .join('')
        : `<div class="empty">${esc(t('مفيش حاجة بالاسم ده'))}</div>`;
      rows.querySelectorAll('[data-pick]').forEach((r) => {
        r.onclick = () => {
          val.value = r.dataset.pick;
          paint();
          if (onChange) onChange(val.value);
          s.close();
        };
      });
    };
    search.oninput = paintRows;
    paintRows();
    search.focus();
  };
}

// The boats of one day as the tickets have them: boat — trip. A day with no
// tickets has no boats, and the card says so rather than printing a sheet with
// nobody on it.
function paperBoatPicker(date) {
  const out = [];
  for (const b of visibleBookings()) {
    if (b.cancelled || b.tripDate !== date) continue;
    const k = `${b.boatName}||${b.tripName}`;
    if (!out.some((x) => x.k === k)) out.push({ k, boatName: b.boatName, tripName: b.tripName });
  }
  return out;
}

function paperBoatSelectHtml(id, opts) {
  if (!opts.length) return `<p class="hint">${esc(t('مفيش مراكب في اليوم ده.'))}</p>`;
  return paperPickField(id, t('المركب والرحلة'), opts.map((o) => ({ value: o.k, label: `${o.boatName} — ${o.tripName}` })));
}

// The seller a money paper is closed for: one name, or everybody, which is what
// the manager prints when he closes the drawer for the day.
function paperSellerSelectHtml(id) {
  if (!isManager()) return '';
  const items = [{ value: '', label: t('كل البائعين') }, ...sellerChoices().map((a) => ({ value: a.id, label: a.name }))];
  return paperPickField(id, t('البائع'), items);
}

// A blank form needs two things at most: how many copies, and the language the
// paper is written in. The sheet leaves the printer empty on purpose.
function blankPaperBuild(paper) {
  return (body) => {
    body.innerHTML = `${
      paper.langs
        ? `<div class="field-block"><span class="lbl-row">${esc(t('لغة الورقة'))}</span>
            <div class="seg s3" id="pw-lang">
              <button type="button" class="seg-item on" data-plang="en">English</button>
              <button type="button" class="seg-item" data-plang="de">Deutsch</button>
              <button type="button" class="seg-item" data-plang="ru">Русский</button>
            </div>
            <input type="hidden" id="pw-lang-value" value="en">
          </div>`
        : ''
    }
    <label><span class="lbl-row">${esc(t('عدد النسخ'))}</span>
      <span class="input-wrap"><input id="pw-copies" type="text" inputmode="numeric" dir="ltr" style="text-align:left" maxlength="2" autocomplete="off" value="1"></span></label>
    <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع'))}</button></div>`;
    const langWrap = body.querySelector('#pw-lang');
    if (langWrap) {
      // The paper's language is not the app's: the attribute is its own, so the
      // app's language switch can never answer a tap meant for the paper.
      langWrap.querySelectorAll('[data-plang]').forEach((b) => {
        b.onclick = () => {
          langWrap.querySelectorAll('[data-plang]').forEach((x) => x.classList.toggle('on', x === b));
          body.querySelector('#pw-lang-value').value = b.dataset.plang;
        };
      });
    }
    body.querySelector('#pw-go').onclick = () => {
      const raw = Number(body.querySelector('#pw-copies').value);
      const n = Math.max(1, Math.min(40, Math.round(Number.isFinite(raw) && raw > 0 ? raw : 1)));
      const langEl = body.querySelector('#pw-lang-value');
      printBlankPaper(paper.code, { centre: state.centre, copies: n, lang: langEl ? langEl.value : 'en' });
      logFormPrint(paper.code, { date: todayISO(), boatName: '', tripName: '', count: n });
    };
  };
}

const PAPERS = [
  {
    code: 'DS-01',
    group: 'day',
    name: 'ورقة اليوم',
    line: 'كل تكتات النهاردة على ورقة واحدة — كل مركب واسمه، والملاحظات، والفلوس اللي على كل ضيف.',
    needs: 'محتاجة اليوم بس، وبيتيجي على النهاردة لوحدها.',
    build(body) {
      body.innerHTML = `${paperDateField('pw-ds-date')}
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع ورقة اليوم'))}</button></div>`;
      body.querySelector('#pw-go').onclick = () => {
        const d = body.querySelector('#pw-ds-date').value || todayISO();
        const rows = visibleBookings().filter((b) => !b.cancelled && b.tripDate === d);
        if (!rows.length) return toast(t('مفيش حجوزات في اليوم ده'), 'err');
        printDailyBoatSheet({ centre: state.centre, date: d, groups: groupDayRows(rows), currency: currency() });
        logFormPrint('DS-01', { date: d, boatName: '', tripName: '', count: rows.length });
      };
    },
  },
  {
    code: 'BL-01',
    group: 'day',
    name: 'البوت لست',
    line: 'اللي راكب المركب: الأسماء وجوازات السفر والمواقع والغايد والكاميرا.',
    needs: 'محتاجة اليوم والمركب والرحلة.',
    build(body) {
      body.innerHTML = `${paperDateField('pw-bl-date')}<div id="pw-bl-boats"></div>
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع البوت لست'))}</button></div>`;
      const dateEl = body.querySelector('#pw-bl-date');
      const wrap = body.querySelector('#pw-bl-boats');
      const paint = () => {
        wrap.innerHTML = paperBoatSelectHtml('pw-bl-pick', paperBoatPicker(dateEl.value || todayISO()));
        bindPaperPick('pw-bl-pick');
      };
      paint();
      dateEl.onchange = paint;
      body.querySelector('#pw-go').onclick = async () => {
        const d = dateEl.value || todayISO();
        const pick = wrap.querySelector('#pw-bl-pick-value');
        if (!pick) return toast(t('مفيش مراكب في اليوم ده'), 'err');
        const [bn, tn] = pick.value.split('||');
        const rows = visibleBookings().filter((b) => !b.cancelled && b.tripDate === d && b.boatName === bn && b.tripName === tn);
        const setup = await tripSetupFor(d, bn, tn);
        printBoatList({ centre: state.centre, date: d, boatName: bn, tripName: tn, setup, rows: boatRows(rows) });
        logFormPrint('BL-01', { date: d, boatName: bn, tripName: tn, count: rows.length });
      };
    },
  },
  {
    code: 'DL-01',
    group: 'day',
    name: 'الدايف لست',
    line: 'أسماء الغطاسين وشهاداتهم، والجاز والنسبة والبوكس. الأوقات والأعماق بتتكتب بالقلم على المركب.',
    needs: 'محتاجة اليوم والمركب والرحلة. الجاز والبوكس اللي اتكتبوا قبل كده بيطلعوا معاهم.',
    build(body) {
      body.innerHTML = `${paperDateField('pw-dl-date')}<div id="pw-dl-boats"></div>
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع الدايف لست'))}</button></div>`;
      const dateEl = body.querySelector('#pw-dl-date');
      const wrap = body.querySelector('#pw-dl-boats');
      const paint = () => {
        wrap.innerHTML = paperBoatSelectHtml('pw-dl-pick', paperBoatPicker(dateEl.value || todayISO()));
        bindPaperPick('pw-dl-pick');
      };
      paint();
      dateEl.onchange = paint;
      body.querySelector('#pw-go').onclick = async () => {
        const d = dateEl.value || todayISO();
        const pick = wrap.querySelector('#pw-dl-pick-value');
        if (!pick) return toast(t('مفيش مراكب في اليوم ده'), 'err');
        const [bn, tn] = pick.value.split('||');
        const rows = visibleBookings().filter((b) => !b.cancelled && b.tripDate === d && b.boatName === bn && b.tripName === tn);
        const groups = groupDayRows(rows);
        const g = groups.find((x) => x.boatName === bn && x.tripName === tn);
        const guests = diveGuestRows(g ? g.rows : rows);
        if (!guests.some((r) => !r.snorkelOnly)) return toast(t('مفيش غطاسين في اليوم ده — الدايف لست للغطس'), 'err');
        const setup = await tripSetupFor(d, bn, tn);
        const memo = await diveMemoFor(d, bn, tn);
        const printRows = guests.map((r) => {
          const m = memo[r.dkey] || {};
          const gas = m.gas != null && m.gas !== '' ? m.gas : r.snorkelOnly ? 'SN' : '';
          // The room travels with the diver: the crew matches a diver to the
          // hotel list by it, and it was the one cell on this sheet left empty
          // while the same guest printed «114, 112» on the boat list.
          return { first: r.firstName || '', last: r.lastName || '', room: r.room || '', cert: diveCertOf(r), gas, nx: m.nx || '', box: m.box || '' };
        });
        printDiveList({
          centre: state.centre,
          date: d,
          boatName: bn,
          tripName: tn,
          // The boat list's head: the same record it fills in, read here with
          // the three names called divers instead of guides.
          setup: { diver1: setup.guide1, diver2: setup.guide2, diver3: setup.guide3, site1: setup.site1, site2: setup.site2, site3: setup.site3, cameraMan: setup.cameraMan },
          rows: printRows,
        });
        logFormPrint('DL-01', { date: d, boatName: bn, tripName: tn, count: printRows.length });
      };
    },
  },
  {
    code: 'DT-01',
    group: 'day',
    name: 'التكت',
    line: 'تكت الضيف — نسختين على ورقة واحدة: نسخة الضيف ونسخة المكتب.',
    needs: 'محتاج رقم التكت (السيريال).',
    build(body) {
      body.innerHTML = `<label><span class="lbl-row">${esc(t('رقم التكت'))}</span>
        <span class="input-wrap"><input id="pw-dt-ser" dir="ltr" style="text-align:left" inputmode="text" autocapitalize="characters" autocomplete="off" placeholder="HRG251225 07"></span></label>
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع التكت'))}</button></div>`;
      // The ticket is English, always: his rule, stated Dec 16 and again on
      // Dec 23 — the one paper that gets a language choice is the medical
      // declaration. It was following the guest's passport for a while, which
      // printed a whole Russian ticket nobody asked for.
      body.querySelector('#pw-go').onclick = () => {
        const raw = String(body.querySelector('#pw-dt-ser').value || '').trim();
        if (!raw) return toast(t('اكتب رقم التكت'), 'err');
        const bk = findBookingBySerial(raw);
        if (!bk) return toast(t('مفيش تكت بالرقم ده'), 'err');
        if (bk.cancelled) return toast(t('التكت ده ملغي'), 'err');
        const c = bk.check || null;
        const doubtful = c && (c.docNumber === false || c.composite === false);
        if (doubtful && !bk.ppCheckedAt) return toast(t('راجع رقم جواز السفر الأول — التكت مش هيطلع برقم مش متأكد منه'), 'err');
        if (!bk.snorkelOnly) {
          printDiveTicket({ centre: state.centre, b: bk, currency: currency(), lang: 'en' });
          logFormPrint('DT-01', { date: bk.tripDate, boatName: bk.boatName, tripName: bk.tripName, count: 1 });
          return;
        }
        printTicketPlaceholder({ centre: state.centre, b: bk, currency: currency(), lang: 'en' });
        logFormPrint('DT-01', { date: bk.tripDate, boatName: bk.boatName, tripName: bk.tripName, count: 1 });
      };
    },
  },
  {
    code: 'DC-01',
    group: 'day',
    name: 'تقفيل اليوم',
    line: 'المحصّل والاسترجاع والكاش اللي في الإيد، على تكتات اليوم — الورقة اللي بتتقفل بيها اليوم.',
    needs: 'محتاج اليوم والبائع.',
    build(body) {
      body.innerHTML = `${paperDateField('pw-dc-date')}${paperSellerSelectHtml('pw-dc-seller')}
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع تقفيل اليوم'))}</button></div>`;
      body.querySelector('#pw-go').onclick = () => {
        // A sheet that leaves the building with a figure still being written is
        // worse than a sheet that waits: while the money is settling this
        // prints nothing and says why.
        if (state.moneyPending || state.moneySettling) return toast('الأرقام لسه بتتحدّث بعد الاسترجاع — استنى لحظة واطبع', 'err');
        const d = body.querySelector('#pw-dc-date').value || todayISO();
        const sel = body.querySelector('#pw-dc-seller-value');
        const sellerId = sel ? sel.value || null : me.id;
        const data = closeData(d, sellerId);
        const who = sellerId ? (sellerChoices().find((a) => a.id === sellerId) || {}).name || '' : 'All sellers';
        printDayClose({
          centre: state.centre,
          dateLabel: paperDay(d),
          lang: paperLang(),
          dayAr: dayNameAr(d),
          dayEn: dayNameEn(d),
          sellerName: who,
          printTime: fmtTime(new Date().toISOString()),
          live: data.liveRows,
          cancelled: data.cxlRows,
          refunds: data.backRows,
          writtenOff: data.woRows,
          sums: data.sums,
          cash: cashMethods(d, sellerId),
          currency: currency(),
        });
        logFormPrint('DC-01', { date: d, boatName: '', tripName: '', count: data.liveRows.length });
      };
    },
  },
  {
    code: 'SR-01',
    group: 'day',
    name: 'تقرير مبيعات',
    line: 'من تاريخ لتاريخ: إيراد الرحلات، والمحصّل، والباقي، واللي اتشطب.',
    needs: 'محتاج من تاريخ، لتاريخ، والبائع.',
    build(body) {
      body.innerHTML = `<div class="field-grid">
          <label><span class="lbl-row">${esc(t('من'))}</span><span class="input-wrap"><input id="pw-sr-from" type="date" value="${todayISO().slice(0, 7)}-01"></span></label>
          <label><span class="lbl-row">${esc(t('إلى'))}</span><span class="input-wrap"><input id="pw-sr-to" type="date" value="${todayISO()}"></span></label>
        </div>
        ${paperSellerSelectHtml('pw-sr-seller')}
        ${printLangSeg('pw-plang')}
        <div class="btn-row"><button class="primary" id="pw-go">${icon('print')} ${esc(t('اطبع التقرير'))}</button></div>`;
      bindPrintLang(body.querySelector('#pw-plang'));
      body.querySelector('#pw-go').onclick = () => {
        const from = body.querySelector('#pw-sr-from').value || `${todayISO().slice(0, 7)}-01`;
        const to = body.querySelector('#pw-sr-to').value || todayISO();
        if (from > to) return toast(t('المدى مقلوب — «من» بعد «إلى»'), 'err');
        const sel = body.querySelector('#pw-sr-seller-value');
        const sellerId = sel ? sel.value || null : me.id;
        const rows = state.bookings
          .filter((b) => b.tripDate >= from && b.tripDate <= to && (!sellerId || b.sellerId === sellerId))
          .sort((a, b) => (a.tripDate < b.tripDate ? -1 : 1));
        if (!rows.length) return toast(t('مفيش حجوزات في المدى ده — التقرير فاضي'), 'err');
        const who = sellerId ? (sellerChoices().find((a) => a.id === sellerId) || {}).name || '' : 'كل البائعين';
        printSalesReport({ centre: state.centre, sellerName: who, from, to, rows, currency: currency(), lang: paperLang() });
        logFormPrint('SR-01', { date: to, boatName: '', tripName: '', count: rows.length });
      };
    },
  },
  {
    code: 'MD-01',
    group: 'blank',
    name: 'الإقرار الطبي',
    line: 'أسئلة الصحة اللي الضيف بيجاوب عليها بنفسه قبل ما ينزل.',
    needs: 'محتاج اللغة وعدد النسخ.',
    langs: true,
  },
  {
    code: 'RL-01',
    group: 'blank',
    name: 'إخلاء المسؤولية',
    line: 'الورقة اللي الضيف بيوقّعها قبل أول غطسة في الرحلة.',
    needs: 'محتاج اللغة وعدد النسخ.',
    langs: true,
  },
  {
    code: 'DR-01',
    group: 'blank',
    name: 'تشيك إن الضيف',
    line: 'بيانات الضيف اللي الغرفة بتطلبها — ضيفين في الورقة.',
    needs: 'محتاج عدد النسخ.',
  },
  {
    code: 'NX-01',
    group: 'blank',
    name: 'سجل النيتروكس',
    line: 'كل أسطوانة بتتحلل وتتوقّع قبل ما تسيب المحطة.',
    needs: 'محتاج اللغة وعدد النسخ.',
  },
].map((p) => ({ ...p, build: p.build || blankPaperBuild(p) }));

// The door in settings: one card, and every paper lives behind it. A list of
// rows put the whole set in the settings page itself, which is a page about
// the app, not about the paper on the desk.
function papersEntryHtml() {
  return `<button class="card set-row" id="papers-open" type="button">
      <span class="set-ico">${icon('doc')}</span>
      <span class="set-main">
        <b>${esc(t('أوراق السنتر'))}</b>
        <span class="set-sub">${esc(t('كل ورق التطبيق في مكان واحد — اطبع أي ورقة في أي وقت.'))}</span>
      </span>
      <span class="set-chev">›</span>
    </button>`;
}

// One card: the name, one line saying what the paper is, a small line saying
// what it needs before it prints, and the form code small at the foot. The card
// is the button; the paper's body opens under it.
function paperCardHtml(p) {
  return `<div class="card paper-card" data-paper="${esc(p.code)}">
    <button class="paper-head" type="button" data-open="${esc(p.code)}" aria-expanded="false">
      <span class="set-ico">${icon('doc')}</span>
      <span class="paper-main">
        <b dir="auto">${esc(t(p.name))}</b>
        <span class="paper-line" dir="auto">${esc(t(p.line))}</span>
        <span class="paper-needs" dir="auto">${esc(t(p.needs))}</span>
      </span>
      <span class="set-chev">›</span>
    </button>
    <div class="paper-body" hidden></div>
  </div>`;
}

// The assistant keeps the desk's own papers, all of them: the day sheet is the
// reception desk's paper, and the close and the report are the ones he hands the
// manager at the end of the day. Hiding them left him with no way to print the
// day he ran. What stays away from him is the collection sheet's own actions,
// not the paper that lists the day. A seller has no papers hub here at all.
function papersForRole() {
  if (!isManager() && !isAssistant()) return [];
  return PAPERS.slice();
}

function renderPapers() {
  const visible = papersForRole();
  if (!visible.length) {
    location.hash = '#/home';
    return;
  }
  const day = visible.filter((p) => p.group === 'day');
  const blank = visible.filter((p) => p.group === 'blank');
  page(
    `<h2 class="section">${esc(t('أوراق السنتر'))}</h2>
    <p class="hint">${esc(t('كل ورقة التطبيق في مكان واحد. اضغط على الورقة، واملا اللي ناقصها، واطبع.'))}</p>
    <h3 class="section">${esc(t('أوراق النهاردة'))}</h3>
    <div class="set-list">${day.map(paperCardHtml).join('')}</div>
    <div class="set-list">${blank.map(paperCardHtml).join('')}</div>`,
    { active: 'settings', back: parentBack('#/settings') },
  );
  for (const card of $$('.paper-card')) {
    const paper = PAPERS.find((p) => p.code === card.dataset.paper);
    if (!paper) continue;
    const head = card.querySelector('.paper-head');
    const body = card.querySelector('.paper-body');
    // The whole card opens the paper, not only the strip with its name on it: a
    // card that is mostly empty space under the title reads as dead, and it was
    // reported as a card that does nothing.
    card.onclick = (e) => {
      // A tap on the head already fires the head's own handler; forwarding it
      // again made every tap toggle twice — open, then shut — so the card looked
      // dead on a phone while a click from a test opened it fine. Only the empty
      // part of the card forwards.
      if (e.target.closest('.paper-body') || e.target.closest('.paper-head')) return;
      head.click();
    };
    head.onclick = () => {
      // One tap, one toggle. A phone can deliver the click twice — the touch and
      // the click it synthesises — and two toggles shut the card the person just
      // opened, which is how it looked like it closed by itself.
      const now = Date.now();
      if (now - (head._tapAt || 0) < 350) return;
      head._tapAt = now;
      const wasOpen = !body.hidden;
      // One card open at a time: two papers half-filled on one screen is how the
      // desk prints the wrong day on the right boat.
      for (const other of $$('.paper-card')) {
        other.classList.remove('open');
        other.querySelector('.paper-body').hidden = true;
        other.querySelector('.paper-head').setAttribute('aria-expanded', 'false');
      }
      if (wasOpen) {
        state.openPaper = '';
        return;
      }
      state.openPaper = paper.code;
      card.classList.add('open');
      head.setAttribute('aria-expanded', 'true');
      body.hidden = false;
      body.innerHTML = '';
      paper.build(body);
      // Whatever the card built, it uses the app's own controls: the date echo
      // follows the native field, and every picker opens the app's own sheet.
      upgradeDates(body);
      bindDates(body);
      for (const pid of ['pw-bl-pick', 'pw-dl-pick', 'pw-dc-seller', 'pw-sr-seller']) bindPaperPick(pid);
    };
  }
  // The list was just rebuilt. If a paper was open when that happened, open it
  // again instead of dropping it: a card that shuts itself while the person is
  // filling it is the defect he reported, and it only showed up sometimes —
  // when a sync or a refresh landed in the second after the tap.
  if (state.openPaper) {
    const open = $$('.paper-card').find((c) => c.dataset.paper === state.openPaper);
    const head = open && open.querySelector('.paper-head');
    // A redraw that follows a redraw is not a reason to rebuild the card again:
    // after a handful of restores in a row the screen is being redrawn for some
    // other reason and the paper stays shut until the next tap.
    const at = Date.now();
    if (!state.paperRestore || at - state.paperRestore.at > 5000) state.paperRestore = { n: 0, at };
    if (head && state.paperRestore.n < 6) {
      state.paperRestore.n++;
      head._tapAt = 0;
      head.click();
    } else if (!head) {
      state.openPaper = '';
    }
  }
}

// Everything he keeps a copy of, behind one row. The four were rows in the
// settings list, which is a page about the app, not about his data; the manager
// asked for one entry named البيانات with the four in front of him, and that is
// what this is. The rows and their words are the ones that were there before.
function dataSheet() {
  const sh = sheet(
    `<div class="sheet-head"><b>البيانات</b>
      <button class="round-btn" data-close aria-label="قفل">✕</button></div>
    <div class="set-list">
      <button class="card set-row danger" id="ds-restore" type="button">
        <span class="set-ico">${icon('warn')}</span>
        <span class="set-main">
          <b>${esc(t('رجّع من ملف نزّلته'))}</b>
          <span class="set-sub">${esc(t2('اختار ملف النسخة اللي نزّلته قبل كده، واكتب الرقم السري بتاعه. ده الطريق اللي بيرجّع السنتر على تليفون جديد.', 'Pick a backup file you downloaded before and type its passcode. This is the way a centre comes back on a new phone.'))}</span>
        </span>
        <span class="set-chev">›</span>
      </button>
      <button class="card set-row" id="ds-export" type="button">
        <span class="set-ico">${icon('download')}</span>
        <span class="set-main">
          <b>${esc(t2('نزّل نسخة', 'Download a copy'))}</b>
          <span class="set-sub">${esc(t2('نسخة كاملة من كل حاجة على التليفون، تحتفظ بيها بره التطبيق. هيسألك على رقم سري تختاره — بيه بيتقفل الملف، ومن غيره مش هيفتح.', 'A full copy of everything on the phone, to keep outside the app. It asks for a passcode you choose — the file is locked with it, and will not open without it.'))}</span>
        </span>
        <span class="set-chev">›</span>
      </button>
      <button class="card set-row" id="ds-handover" type="button">
        <span class="set-ico">${icon('doc')}</span>
        <span class="set-main">
          <b>${esc(t2('نزّل ملف المدير (Excel)', 'Download the manager file (Excel)'))}</b>
          <span class="set-sub">${esc(t2('كل الحجوزات والبائعين والقوائم والدفعات في ملف واحد يفتح على الكمبيوتر.', 'Every booking, seller, list and payment in one file that opens on a computer.'))}</span>
        </span>
        <span class="set-chev">›</span>
      </button>
      <button class="card set-row" id="ds-push-all" type="button">
        <span class="set-ico">${icon('backup')}</span>
        <span class="set-main">
          <b>${esc(t2('ارفع كل البيانات للسيرفر من جديد', 'Upload everything to the server again'))}</b>
          <span class="set-sub">${esc(t2('لو السيرفر ضاع منه حاجة والتطبيق فاكر إنه مزامن، ده يبعت كل اللي على التليفون تاني.', 'If the server has lost something while the app believed it was in sync, this sends everything on the phone again.'))}</span>
        </span>
        <span class="set-chev">›</span>
      </button>
      <button class="card set-row" id="ds-backup" type="button">
        <span class="set-ico">${icon('backup')}</span>
        <span class="set-main">
          <b>${esc(t2('النسخ اليومية', 'Daily backups'))}</b>
          <span class="set-sub">${esc(t2('نسخة لوحدها كل يوم، بيحتفظ بآخر ٧ أيام.', 'One copy a day, the last seven days are kept.'))}</span>
          <span class="set-sub-state" id="ds-autobk-sum">${esc(state.backupSummary || 'لسه مفيش نسخة')}</span>
        </span>
        <span class="set-chev">›</span>
      </button>
    </div>`,
    { full: true },
  );
  sh.el.querySelector('#ds-handover').onclick = () => exportHandover();
  sh.el.querySelector('#ds-export').onclick = () => exportBackup();
  sh.el.querySelector('#ds-restore').onclick = () => {
    sh.close();
    pickRestoreFile();
  };
  sh.el.querySelector('#ds-push-all').onclick = async () => {
    const row = sh.el.querySelector('#ds-push-all .set-sub');
    if (row) row.textContent = t2('بجمع اللي على التليفون…', 'Gathering what is on the phone…');
    try {
      const r = await reuploadEverything();
      const res = r.result || {};
      if (!res.error) await flushVerifiers(true).catch(() => {});
      if (row)
        row.textContent = res.error
          ? `ما اتبعتش (${res.error}). جرّب تاني لما النت يرجع.`
          : `اتبعت ${r.marked} سجل للسيرفر.`;
      if (!res.error) toast(`اتبعت ${r.marked} سجل`);
    } catch (e) {
      if (row) row.textContent = 'ما اتبعتش — جرّب تاني.';
    }
  };
  sh.el.querySelector('#ds-backup').onclick = () => {
    sh.close();
    location.hash = '#/backup';
  };
  // The newest daily copy, in one grey line on its row.
  (async () => {
    const list = await autoBackupIndex();
    const el = sh.el.querySelector('#ds-autobk-sum');
    if (!el) return;
    const newest = list[0];
    el.textContent = newest
      // One shape for one fact: the same order and the same four parts as the
      // Backups screen, time included — a manager picking a copy wants to know
      // which one is from this morning.
      ? `${fmtDate(newest.day)} · ${countPhrase(newest.live, 'record')} · ${Math.max(1, Math.round(Number(newest.bytes || 0) / 1024))} ${t('كيلوبايت')} · ${fmtTime(newest.at)}`
      : t('لسه مفيش نسخة');
  })();
}

// The device lock, offered where the phone can do it, and the sheet says plainly
// which of the two states it is in. Registration is the test: a phone with no
// lock refuses to make a credential, and the sheet says so rather than promising
// a button that will not be there. A phone that refused one when the PIN was set
// — because its screen had not been unlocked since it started — can be put right
// from here, by him, on the phone in his hand.
async function deviceLockSheet() {
  const cred = await meta.get('deviceBio', null);
  const s = sheet(`<h2 class="section">${esc(t('فتح التطبيق بقفل الجهاز'))}</h2>
    <div class="card">
      <p class="hint">${esc(t('قفل الجهاز نفسه يفتح التطبيق — بصمة أو وش أو رقم. الرقم السري بتاع التطبيق بيفضل شغال، وهو اللي يفتح لو القفل ما فتحش.'))}</p>
      <div class="muted" id="dl-state">${esc(cred ? t('مفعّل على الجهاز ده') : t('مش مفعّل على الجهاز ده'))}</div>
      ${
        cred
          ? `<button class="ghost" id="dl-off" type="button">${esc(t('شيله من الجهاز'))}</button>`
          : `<button class="primary" id="dl-on" type="button">${esc(t('فعّله على الجهاز ده'))}</button>`
      }
      <button class="ghost" data-close type="button">${esc(t('تمام'))}</button>
    </div>`);
  const on = $('#dl-on');
  if (on)
    on.onclick = async () => {
      on.disabled = true;
      const ok = await bioRegister();
      on.disabled = false;
      if (ok) {
        toast(t('مفعّل — القفل هيفتح التطبيق من المرة الجاية'));
        s.close();
      } else {
        toast(t('الجهاز ما رضيش يعمله — اتأكد إن على الجهاز بصمة أو رقم قفل'), 'err');
      }
    };
  const off = $('#dl-off');
  if (off)
    off.onclick = async () => {
      await meta.set('deviceBio', null);
      await meta.set('deviceBioWorked', false);
      await meta.set('deviceBioCapable', false);
      toast(t('اتشال — الرقم السري هو اللي هيفتح'));
      s.close();
    };
}

async function renderSettings() {
  // The device lock's state, read once so the row can say it without a second
  // trip into the store while the screen is being drawn.
  const bioCred = await meta.get('deviceBio', null).catch(() => null);
  // The centre's own record — its name, phone, serial prefix, logo — and the
  // address the data syncs to belong to the manager. A seller sees his own
  // account and nothing he could point at another server.
  page(
    `<h2 class="section set-head">${esc(t('الإعدادات'))}<button type="button" class="upd-link" id="build-upd">${esc(t('تحديث'))}</button></h2>
    <div class="set-list">
    ${
      isManager()
        ? `<button class="card set-row" data-go="#/centreinfo">
      <span class="set-ico">${icon('gear')}</span>
      <span class="set-main">
        <b>بيانات السنتر</b>
        <span class="set-sub">
          <span class="set-sub-name" dir="auto">${esc(state.centre.name || '—')}</span>
          <span class="set-sub-meta">${[state.centre.phone, state.centre.website || state.centre.location].filter(Boolean).map((v) => `<span dir="ltr" style="unicode-bidi:isolate">${esc(v)}</span>`).join('<span class="set-dot">·</span>')}</span>
        </span>
      </span>
      <span class="set-chev">›</span>
    </button>`
        : ''
    }
    <div class="card set-line">
      ${kv('الحساب', `${state.account.name} — ${roleLabel(state.account.role)}`)}
      ${kv('النسخة', BUILD)}
    </div>
    <button class="card set-row" id="dl-open" type="button">
      <span class="set-main">
        <b>${esc(t('فتح التطبيق بقفل الجهاز'))}</b>
        <span class="set-sub">${esc(bioCred ? t('مفعّل') : t('مش مفعّل'))}</span>
      </span>
      <span class="set-chev">›</span>
    </button>
    <button class="card set-row" id="lang-open" type="button">
      <span class="set-main">
        <b>لغة التطبيق</b>
        <span class="set-sub">${esc(getLang() === 'en' ? 'English' : 'عربي')}</span>
      </span>
      <span class="set-chev">›</span>
    </button>
    ${isManager() || isAssistant() ? papersEntryHtml() : ''}
    ${
      isManager()
        ? `    <button class="card set-row" data-go="#/sellers">
      <span class="set-main"><b>إدارة الحسابات</b></span>
      <span class="set-chev">›</span>
    </button>
    <button class="card set-row" data-go="#/lists">
      <span class="set-ico">${icon('list')}</span>
      <span class="set-main"><b>القوائم (فنادق / مراكب / رحلات)</b></span>
      <span class="set-chev">›</span>
    </button>`
        : ''
    }

    ${
      isManager()
        ? `<button class="card set-row" id="data-open" type="button">
      <span class="set-ico">${icon('download')}</span>
      <span class="set-main">
        <b>البيانات</b>
        <span class="set-sub">ملف المدير (Excel)، ونسخة كاملة، والرجوع من ملف، والنسخ اليومية.</span>
      </span>
      <span class="set-chev">›</span>
    </button>
    <input type="file" id="s-restore-file" accept="application/json,.json" hidden>
    <button class="card set-row" id="reset-start" type="button">
      <span class="set-main">
        <b>بدء من جديد</b>
        <span class="set-sub">${esc(t2('يمسح حجوزات السنتر وضيوفه وتكتاته وتحصيلاته وتقاريره، من التليفون ومن السيرفر. الحسابات والفنادق والرحلات والمراكب وكود السنتر بيفضلوا. بياخد نسخة احتياطية الأول.', 'Erases the centre\'s bookings, guests, tickets, takings and reports, from the phone and from the server. Accounts, hotels, trips, boats and the centre code stay. It takes a backup first.'))}</span>
      </span>
      <span class="set-chev">›</span>
    </button>`
        : ''
    }
    <div class="btn-row">
      <button class="ghost" id="s-out">خروج</button>
    </div>
    </div>`,
    { active: '', back: '#/home' },
  );

  const buildUpd = $('#build-upd');
  if (buildUpd) buildUpd.onclick = () => (window.__swApplyUpdate ? window.__swApplyUpdate() : updateToNewest());

  const langOpen = $('#lang-open');
  if (langOpen) langOpen.onclick = () => langPickerSheet();
  const dlOpen = $('#dl-open');
  if (dlOpen) dlOpen.onclick = () => deviceLockSheet();
  const papersOpen = $('#papers-open');
  if (papersOpen) papersOpen.onclick = () => (location.hash = '#/papers');
  const dataOpen = $('#data-open');
  if (dataOpen) dataOpen.onclick = () => dataSheet();
  $('#s-out').onclick = async () => {
    state.account = null;
    setSession(null);
    forgetSessionForCentre().catch(() => null);
    location.hash = '#/login';
  };
  const resetBtn = $('#reset-start');
  if (resetBtn) resetBtn.onclick = startReset;
  // The restore reads the file the picker hands it; the picker itself sits
  // behind the البيانات sheet, so the input stays on the page and only the
  // reading lives here.
  const restoreFile = $('#s-restore-file');
  if (restoreFile)
    restoreFile.onchange = async () => {
      const f = restoreFile.files && restoreFile.files[0];
      restoreFile.value = '';
      if (!f) return;
      await restoreBackup(f);
    };


}

// Everything this phone holds, in one file he can keep. The records go in as
// they are stored (encrypted) and the file carries the centre code, because a
// backup without the key cannot be read back on any phone, including this one
// after a reinstall.
// The same payload the download writes, built without touching the disk: the
// automatic backup needs exactly what the manual one produces, or two files of
// the same centre would restore differently.
async function buildBackupPayload() {
  const all = await new Promise((resolve) => {
    openDb().then((db) => {
      const t = db.transaction('records', 'readonly');
      const req = t.objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result);
    });
  });
  const rows = await meta.all();
  const key = await meta.get('centreKey');
  const at = new Date();
  return {
    app: 'divebook',
    format: 2,
    at: at.toISOString(),
    centre: state.centre || (await meta.get('centre')) || {},
    centreCode: displayCode(key),
    centreKey: key,
    syncUrl: (await meta.get('syncUrl', '')) || '',
    // Everything the app keeps about itself, minus the sign-in: a restored
    // phone signs in again instead of waking up as whoever made the backup.
    meta: rows.filter((r) => r.k !== 'session'),
    records: all,
  };
}

// --- the backup file is sealed with a passphrase -----------------------
//
// A backup used to carry the centre key in clear text beside the records it
// opens, so the file was a credential: anybody who got it — a forwarded
// message, a lost phone, a laptop — could read every guest's passport in it.
// The whole payload is now sealed with a passphrase the manager chooses, and
// the key, the code and every record sit inside the ciphertext.
//
// Format 3 is the sealed file: { app, format: 3, sealed: true, kdf, iv, ct }.
// Format 2 (older files) is still read, and the app says plainly that such a
// file carries its key in the clear.
const SEAL_ITERATIONS = 250000;
const b64e = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const b64d = (s) => Uint8Array.from(atob(String(s || '')), (c) => c.charCodeAt(0));

async function sealPayload(payload, passphrase) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: SEAL_ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload)));
  return {
    app: 'divebook',
    format: 3,
    sealed: true,
    at: payload.at,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: SEAL_ITERATIONS, salt: b64e(salt) },
    iv: b64e(iv),
    ct: b64e(ct),
  };
}

async function openSealed(file, passphrase) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64d(file.kdf.salt), iterations: Number(file.kdf.iterations) || SEAL_ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(file.iv) }, key, b64d(file.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

// The passphrase a manager chooses for the file, and the one a restore needs.
// It is never stored anywhere: lose it and the file is unreadable, which is the
// point of it.
function askPassphrase({ confirm = false, title, body }) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet(
      `<div class="pad form">
        <h3>${esc(title)}</h3>
        <p class="hint" dir="auto">${esc(body)}</p>
        <label>${esc('الرقم السري للملف')}<input id="pp-1" type="password" dir="ltr" autocomplete="new-password" spellcheck="false"></label>
        ${confirm ? `<label>${esc('اكتبه تاني')}<input id="pp-2" type="password" dir="ltr" autocomplete="new-password" spellcheck="false"></label>` : ''}
        <div class="err" id="pp-err"></div>
        <button class="primary" id="pp-go" type="button">${esc('تمام')}</button>
        <button class="ghost" type="button" data-close>${esc('إلغاء')}</button>
      </div>`,
      { onClose: () => { if (!answered) { answered = true; resolve(null); } } },
    );
    const err = (m) => {
      const el = s.el.querySelector('#pp-err');
      if (el) el.textContent = m;
    };
    s.el.querySelector('#pp-go').onclick = () => {
      const one = String(s.el.querySelector('#pp-1').value || '');
      const two = confirm ? String((s.el.querySelector('#pp-2') || {}).value || '') : one;
      if (one.trim().length < 8) return err('الرقم السري لازم ٨ حروف أو أرقام على الأقل');
      if (confirm && one !== two) return err('الرقمين مش زي بعض');
      answered = true;
      s.close();
      resolve(one);
    };
  });
}

async function exportBackup() {
  // A file with the centre key in it is the manager's to take.
  if (!isManager()) return null;
  const passphrase = await askPassphrase({
    confirm: true,
    title: 'النسخة الاحتياطية برقم سري',
    body: 'الملف ده فيه كل حاجة: الحجوزات وجوازات السفر وكود السنتر. عشان كده بيتقفل برقم سري انت بتختاره — من غيره محدش يقدر يفتحه، ولا انت. اكتبه في مكان تعرفه: من غيره النسخة مش هتترجع.',
  });
  if (!passphrase) return null;
  const all = await new Promise((resolve) => {
    openDb().then((db) => {
      const t = db.transaction('records', 'readonly');
      const req = t.objectStore('records').getAll();
      req.onsuccess = () => resolve(req.result);
    });
  });
  const at = new Date();
  const payload = await buildBackupPayload();
  const sealed = await sealPayload(payload, passphrase);
  const blob = new Blob([JSON.stringify(sealed, null, 1)], { type: 'application/json' });
  const hhmm = String(at.getHours()).padStart(2, '0') + String(at.getMinutes()).padStart(2, '0');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `divebook-backup-${todayISO()}-${hhmm}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  const live = all.filter((r) => !r.deleted).length;
  toast(`نزلت النسخة — ${live} سجل`);
  // The reset needs to know the file was actually made before it deletes
  // anything: a backup that silently failed is not a backup.
  return { live, total: all.length, file: a.download };
}

// --- the backup the app takes by itself --------------------------------
//
// Once a day, without him doing anything, kept for several days, and visible on
// the screen: a backup nobody can see is a backup nobody trusts.
//
// Where it lives: this phone's own local store (the same IndexedDB database as
// the records, but the local table), so seven copies of the centre never travel
// to the server or to another phone. Each copy is the same encrypted payload the
// «نزّل نسخة» button writes, so a restore from either behaves the same.
// How many: the last seven days; the eighth-oldest is dropped on the next run.
// If the phone is full: the oldest copy is dropped and the write is tried once
// more; if it still fails the settings screen says so instead of pretending.
const AUTO_BACKUP_KEEP = 7;
const AUTO_BACKUP_KEY = 'autoBackups';

// What this copy becomes when it leaves as a file: the payload is encrypted, so
// the ciphertext is the payload plus the AES-GCM tag, base64'd, inside the
// format-3 envelope. Counted here exactly rather than guessed, because the card
// used to print the payload's size over a file that was a third larger.
function sealedFileBytes(text, at) {
  const plain = new TextEncoder().encode(String(text || '')).length;
  const ctChars = 4 * Math.ceil((plain + 16) / 3);
  const fake = { app: 'divebook', format: 3, sealed: true };
  if (at) fake.at = at;
  fake.kdf = { name: 'PBKDF2', hash: 'SHA-256', iterations: SEAL_ITERATIONS, salt: 'A'.repeat(24) };
  fake.iv = 'A'.repeat(16);
  fake.ct = 'A'.repeat(ctChars);
  return new Blob([JSON.stringify(fake, null, 1)]).size;
}

// How long ago a copy was taken, in words a manager reads, true at every
// distance: a copy taken seconds ago is not «قبل دقيقة», and one taken two
// minutes ago is not «دقيقة» either. Minutes, then hours, then days.
function backupAgo(at) {
  const ms = Date.now() - Date.parse(String(at || ''));
  if (!Number.isFinite(ms) || ms < 45000) return t('لحظة');
  const min = Math.round(ms / 60000);
  if (min < 2) return t('دقيقة');
  if (min < 60) return min === 2 ? t('دقيقتين') : `${arDigits(min)} ${t('دقايق')}`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return hrs === 1 ? t('ساعة') : hrs === 2 ? t('ساعتين') : `${arDigits(hrs)} ${t('ساعات')}`;
  const days = Math.round(hrs / 24);
  return days === 1 ? t('يوم') : days === 2 ? t('يومين') : `${arDigits(days)} ${t('أيام')}`;
}

async function autoBackupIndex() {
  return (await meta.get(AUTO_BACKUP_KEY)) || [];
}

// What the copy must hold to be worth anything: the shape of the work on this
// phone right now. A copy taken at midnight does not hold the day's bookings,
// and the screen used to call it today's copy because the date matched.
function backupFp() {
  const n = (a) => (Array.isArray(a) ? a.length : 0);
  const newest = (state.logs || []).reduce((m, l) => Math.max(m, Date.parse(l.at) || 0), 0);
  return [n(state.bookings), n(state.payments), n(state.daycloses), n(state.accounts), n(state.handovers), newest].join(':');
}
// How often the automatic copy may rewrite itself while the app is open. Short
// enough that a day's work is never more than a couple of minutes from a copy,
// long enough that a busy morning does not rewrite the whole payload per tap.
const AUTO_BACKUP_MIN_GAP_MIN = 2;

async function autoBackup(force = false) {
  if (!(await meta.get('centreKey'))) return { skipped: 'no-centre' };
  const day = todayISO();
  const index = await autoBackupIndex();
  const fp = backupFp();
  const todayCopy = index.find((b) => b.day === day);
  const lastAt = await meta.get('autoBackupAt');
  const ageMin = lastAt ? (Date.now() - Date.parse(lastAt)) / 60000 : Infinity;
  // Unchanged since the newest copy: nothing to write.
  if (!force && todayCopy && todayCopy.fp === fp) return { skipped: 'unchanged', day };
  // Changed, but the last copy is too fresh to rewrite yet.
  if (!force && todayCopy && ageMin < AUTO_BACKUP_MIN_GAP_MIN) return { skipped: 'too-soon', day };
  let payload = null;
  try {
    payload = await buildBackupPayload();
  } catch (e) {
    await meta.set('autoBackupError', { day, at: new Date().toISOString(), why: 'build' });
    return { error: 'build' };
  }
  const text = JSON.stringify(payload);
  const live = (payload.records || []).filter((r) => !r.deleted).length;
  const entry = { day, at: new Date().toISOString(), live, bytes: text.length, fp };
  const write = () => local.put('autobk:' + day, text);
  try {
    await write();
  } catch (e) {
    const oldest = index.slice().sort((a, b) => (a.day < b.day ? -1 : 1))[0];
    if (oldest) await local.remove('autobk:' + oldest.day).catch(() => {});
    try {
      await write();
    } catch (e2) {
      await meta.set('autoBackupError', { day, at: new Date().toISOString(), why: 'full' });
      return { error: 'full' };
    }
  }
  const next = [...index.filter((b) => b.day !== day), entry].sort((a, b) => (a.day < b.day ? 1 : -1));
  const keep = next.slice(0, AUTO_BACKUP_KEEP);
  for (const gone of next.slice(AUTO_BACKUP_KEEP)) await local.remove('autobk:' + gone.day).catch(() => {});
  await meta.set(AUTO_BACKUP_KEY, keep);
  await meta.set('autoBackupAt', entry.at);
  await meta.set('autoBackupFp', fp);
  await meta.set('autoBackupError', null);
  return { day, live, bytes: text.length, kept: keep.length };
}

async function restoreAutoBackup(day) {
  const text = await local.get('autobk:' + day);
  if (!text) return toast('النسخة دي مش موجودة على الجهاز', 'err');
  const f = new File([text], `divebook-backup-${day}.json`, { type: 'application/json' });
  await restoreBackup(f);
}

// The file the centre keeps, not the file the app keeps. A manager taking his
// bookings back wants a spreadsheet he can open anywhere: what was sold, to
// whom, for which boat, and who sold it — plus his people and his lists. It
// carries no centre key and no PIN material, because it is going to a person
// outside the app. The backup (نزّل نسخة) is the other file: the app's own, with
// the key in it, and it never leaves his hands.
async function exportHandover() {
  if (!isManager()) return;
  const rows = (state.bookings || [])
    .slice()
    .sort((a, b) => String(a.tripDate || '').localeCompare(String(b.tripDate || '')) || String(a.serial || '').localeCompare(String(b.serial || '')));
  if (!rows.length) return toast('مفيش حجوزات في السنتر', 'warn');
  const cols = ['التاريخ', 'السريل', 'الاسم', 'الجنسية', 'جواز السفر', 'الفندق', 'الغرفة', 'الرحلة', 'المركب', 'البائع', 'أفراد', 'رضّع', 'العملة', 'السعر', 'المدفوع', 'الباقي', 'الحالة', 'ملاحظات'];
  const line = (b) => [
    b.tripDate || '',
    b.serial || '',
    partyLabel(b),
    b.nationality || '',
    b.passportNumber || '',
    b.hotel || '',
    b.room || '',
    b.tripName || '',
    boatPair(b.boatName) || b.boatName || '',
    b.sellerName || '',
    Number(b.pax || 1),
    Number(b.infants || 0),
    b.currency || currency(),
    Number(b.price || 0),
    Number(b.amountPaid || 0),
    b.writtenOff ? 0 : Math.max(0, Number(b.price || 0) - Number(b.amountPaid || 0)),
    b.cancelled ? 'ملغي' : b.writtenOff ? 'مشطوب' : b.noShow ? 'مجاش' : 'شغال',
    b.notes || '',
  ];
  const roleAr = { manager: 'مدير', seller: 'بائع', assistant: 'مساعد' };
  const people = (state.accounts || []).map((a) => [a.name || '', roleAr[a.role] || roleLabel(a.role) || '', a.active === false ? 'موقوف' : 'شغال']);
  const lists = [];
  for (const [type, label] of LIST_TYPES) {
    for (const it of (state.lists || []).filter((l) => l.type === type)) lists.push([label, it.name || '', it.active === false ? 'موقوف' : 'شغال']);
  }
  const pays = (state.payments || []).slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  const guestOf = (p) => {
    const b = (state.bookings || []).find((x) => x.id === p.bookingId);
    return b ? partyLabel(b) : '—';
  };
  const cashCols = ['التاريخ', 'السريل', 'الاسم', 'العملة', 'المبلغ', 'الطريقة', 'النوع', 'البائع'];
  const cashRows = pays.map((p) => [
    p.day || dayOf(p.at),
    p.serial || '',
    guestOf(p),
    p.currency || currency(),
    Number(p.amount || 0),
    payMethodLabel(p.method) || '',
    p.refund ? 'استرجاع' : 'تحصيل',
    p.byName || '',
  ]);
  const sheets = [
    { name: 'الحجوزات', rows: [cols, ...rows.map(line)] },
    { name: 'البائعين', rows: [['الاسم', 'الدور', 'الحالة'], ...people] },
    { name: 'القوائم', rows: [['النوع', 'الاسم', 'الحالة'], ...lists] },
    { name: 'الدفعات', rows: [cashCols, ...cashRows] },
  ];
  const blob = buildXlsx(sheets);
  const name = String((state.centre && state.centre.name) || 'centre').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 40) || 'centre';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `divebook-${name}-${todayISO()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`ملف المدير نزل — ${rows.length} حجز و${people.length} حساب`);
}

// «بدء من جديد»: the centre's own records go, its setup stays.
//
// Three steps and no shortcuts. The backup runs first and the reset refuses to
// go on without it — a file that never downloaded is not something he can fall
// back on. Then one screen says exactly what goes and what stays. Then the
// records are deleted the way the app deletes any record (a tombstone that
// syncs), so the server drops them and the next sync cannot bring them back.
// One delegated binding for the centre-code button: see renderCentreInfo.
let codeShowBound = false;

const RESET_KINDS = ['booking', 'payment', 'capture', 'formprint', 'dayclose', 'log'];
const RESET_KEEP = 'الحسابات، الفنادق، الرحلات، المراكب، اسم السنتر ولوجو، كود السنتر، الاشتراك';

async function wipeCentreData() {
  if (!isManager()) return 0;
  let n = 0;
  for (const kind of RESET_KINDS) {
    const rows = await store.list(kind).catch(() => []);
    for (const row of rows) {
      await store.remove(row.id);
      n += 1;
    }
  }
  return n;
}

async function startReset() {
  if (!isManager()) return toast('ده للمدير بس', 'err');
  let backup = null;
  try {
    backup = await exportBackup();
  } catch (e) {
    backup = null;
  }
  if (!backup || !backup.file) {
    toast('النسخة الاحتياطية ما نزلتش — مفيش حاجة اتمسحت', 'err');
    return;
  }
  const counts = {};
  for (const kind of RESET_KINDS) counts[kind] = (await store.list(kind).catch(() => [])).length;
  const bits = [];
  if (counts.booking) bits.push(`${counts.booking} حجز`);
  if (counts.payment) bits.push(`${counts.payment} تحصيل`);
  if (counts.capture) bits.push(`${counts.capture} صورة جواز سفر`);
  if (counts.log) bits.push(`${counts.log} حركة في السجل`);
  const s = sheet(`<div class="pad form">
    <h3>بدء من جديد</h3>
    <p>هيتشال خالص من التليفون ومن السيرفر: ${bits.length ? esc(bits.join(' · ')) : 'مفيش حاجة'}.</p>
    <p class="hint">الضيوف والتكتات والتقارير كلها بتتبني من الحجوزات، فهي بتروح معاها.</p>
    <p>هيفضل زي ما هو: ${esc(RESET_KEEP)}.</p>
    <p class="hint">النسخة الاحتياطية نزلت: ${esc(backup.file)} — احتفظ بيها، هي الطريقة الوحيدة ترجّع بيها البيانات.</p>
    <label>اكتب كود السنتر عشان تأكد
      <input id="reset-code" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-…">
    </label>
    <div class="code-echo" id="reset-echo" dir="ltr"></div>
    <div class="err" id="reset-err" role="alert"></div>
    <p class="hint">الكود هو اللي في الإعدادات ← اعرض كود السنتر. مفيش مسح من غيره.</p>
    <button class="primary danger-btn" id="reset-go">امسح وابدأ من جديد</button>
    <button class="ghost" id="reset-cancel">إلغاء</button>
  </div>`);
  const cancel = $('#reset-cancel');
  if (cancel) cancel.onclick = () => s.close();
  // The field is narrower than the code, so it hid its own tail: a manager read
  // «…-6M2C» and could not tell what he had typed on the screen that wipes a
  // centre. Everything typed is echoed under it, in full.
  const codeIn = $('#reset-code');
  const echo = $('#reset-echo');
  const errEl = $('#reset-err');
  const paintEcho = () => {
    if (!echo) return;
    const raw = String((codeIn || {}).value || '').toUpperCase().replace(/\s+/g, '');
    echo.textContent = raw;
  };
  if (codeIn) codeIn.addEventListener('input', paintEcho);
  const go = $('#reset-go');
  if (go)
    go.onclick = async () => {
      // The last thing between a mis-tap and a wiped centre: he types the
      // centre's own code. A wrong code wipes nothing and says so.
      // The code is compared as a key, not as a string of letters: the app prints
      // it with «OCTODE-» in front and the gate used to strip only the characters
      // it did not like, so the brand stayed in the typed value and the code the
      // app had just handed him was refused. Both forms are one code now.
      const typedRaw = String(($('#reset-code') || {}).value || '').trim();
      const wantKey = await meta.get('centreKey');
      const typedKey = codeToKey(typedRaw);
      if (!typedRaw || !typedKey || typedKey !== wantKey) {
        // The only feedback on the most destructive button in the product stays
        // on the screen until he types again: a toast was gone in two seconds.
        if (errEl) errEl.textContent = 'الكود غلط — مفيش حاجة اتمسحت';
        toast('الكود غلط — مفيش حاجة اتمسحت', 'err');
        return;
      }
      if (errEl) errEl.textContent = '';
      go.disabled = true;
      go.textContent = 'بيمسح…';
      let n = 0;
      try {
        n = await wipeCentreData();
      } catch (e) {
        toast('حصلت مشكلة في المسح — النسخة معاك، جرّب تاني', 'err');
        go.disabled = false;
        go.textContent = 'امسح وابدأ من جديد';
        return;
      }
      s.close();
      await syncNow({ force: true }).catch(() => null);
      await reload();
      toast(`اتمسح ${n} سجل — السنتر بدأ من جديد`);
      location.hash = '#/home';
      route('#/home');
    };
}

// Put a backup back. It replaces what is on the phone, in one transaction, so
// a failure leaves the old data untouched rather than half of each. A delete
// made after the backup was taken stays deleted: a restore is not a way to
// bring back something somebody removed on purpose.
// Choosing the file to restore from. A plain <input type="file"> in the sheet
// itself, not a hidden input clicked by script and not the File System Access
// API: a native picker that script cannot open is a button that does nothing on
// Firefox, on an older Android WebView and on an older Safari, and a manager on
// one of those phones would press it and see nothing happen.
function pickRestoreFile() {
  const s = sheet(`<div class="pad form">
      <h3>رجّع من ملف نزّلته</h3>
      <p class="hint" dir="auto">اختار ملف النسخة اللي نزّلته من التطبيق (بينتهي بـ .json)، وبعدها اكتب الرقم السري بتاعه. اللي على التليفون هيتستبدل باللي في الملف.</p>
      <span class="file-shell">
        <input type="file" id="restore-pick" class="file-native" accept="application/json,.json">
        <span class="file-face">
          <span class="file-btn">اختار ملف</span>
          <span class="file-name" id="restore-pick-name">مفيش ملف مختار</span>
        </span>
      </span>
      <button class="ghost" type="button" data-close>إلغاء</button>
    </div>`);
  const inp = s.el.querySelector('#restore-pick');
  if (!inp) return;
  const nm = s.el.querySelector('#restore-pick-name');
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (nm) nm.textContent = f ? f.name : 'مفيش ملف مختار';
    if (!f) return;
    s.close();
    await restoreBackup(f);
  };
}

async function restoreBackup(file) {
  // Restoring replaces every record on this phone and pushes it to the centre.
  if (!isManager()) return toast('ده للمدير بس', 'err');
  let raw = null;
  try {
    raw = JSON.parse(await file.text());
  } catch (e) {
    return toast('الملف مش مقروء', 'err');
  }
  if (!raw || raw.app !== 'divebook') return toast('الملف ده مش نسخة من التطبيق', 'err');
  let data = raw;
  if (raw.sealed) {
    // Nothing on this phone is touched until the file has been opened: the
    // passphrase is checked against the file itself, and a wrong one stops here
    // with the phone exactly as it was.
    const passphrase = await askPassphrase({
      title: 'الملف مقفول برقم سري',
      body: 'اكتب الرقم السري اللي اتكتب وقت ما نزلت النسخة.',
    });
    if (!passphrase) return;
    try {
      data = await openSealed(raw, passphrase);
    } catch (e) {
      return toast('الرقم السري غلط — الملف ما اتفتحش، واللي على التليفون زي ما هو', 'err');
    }
  }
  if (!data || data.app !== 'divebook' || !Array.isArray(data.records)) {
    return toast('الملف ده مش نسخة من التطبيق', 'err');
  }
  const key = data.centreKey || codeToKey(data.centreCode || '');
  if (!key) return toast('الملف مش فيه كود السنتر', 'err');
  const recs = data.records.filter((r) => r && r.id);
  const live = recs.filter((r) => !r.deleted).length;
  const bookings = recs.filter((r) => r.kind === 'booking' && !r.deleted).length;
  const when = data.at ? fmtDate(dayOf(data.at)) : '';
  const centreName = (data.centre && (data.centre.name || data.centre.phone)) || data.centreCode || '—';
  const here = state.bookings.length;
  const ok = await askOk({
    title: 'تستورد النسخة دي؟',
    body: `هيتمسح كل اللي على الجهاز ده ويتحط مكانه اللي في الملف. الملف: سنتر «${centreName}» — ${when}، فيه ${live} سجل حي من ${recs.length} سطر في الملف (منهم ${bookings} حجز). على الجهاز دلوقتي: ${here} حجز. اللي اتكتب على تليفون تاني بعد تاريخ النسخة مش في الملف، وهيرجع للتليفون ده مع أول مزامنة. مفيش رجوع بعد كده.`,
    ok: 'امسح وحط النسخة',
    danger: true,
  });
  if (!ok) return;
  // What the sheet promises is what happens: everything on this device becomes
  // the file's. Nothing of the device's survives — not a newer edit, not a
  // tombstone, not a row the device added after the export. The restored rows
  // are stamped now and marked to push, so the server is rolled back too; a
  // restore that only moved the phone would be undone by the next sync.
  const session = await meta.get('session').catch(() => null);
  // The phone's own language stays. A backup carries the language of the phone
  // that made it, and restoring one onto an English phone used to hand it back
  // in Arabic with no way to tell why.
  const phoneLang = getLang();
  const stamp = new Date().toISOString();
  const records = recs.map((r) => ({ ...r, updatedAt: stamp, dirty: 1 }));
  const metaRows = (data.meta || []).filter((m) => m && m.k && m.k !== 'session' && m.k !== 'centreKey');
  metaRows.push({ k: 'centreKey', v: key });
  try {
    await replaceAll({ records, meta: metaRows });
  } catch (e) {
    return toast('الرجوع فشل — البيانات القديمة زي ما هي', 'err');
  }
  await setCentreKey(key);
  await meta.set('lang', phoneLang).catch(() => {});
  setLang(phoneLang);
  // The file carries the device tag and the block of numbers the phone was
  // selling from. Restored onto a second phone, both would mint the same
  // offline serials — the same ticket number on two boats. This phone gets its
  // own tag and takes a fresh block from the centre, so the two can never
  // collide, and the numbers already on the file's tickets are protected by the
  // floor the server is asked for.
  await meta.set('deviceTag', null).catch(() => {});
  await meta.set('serialBlocks', {}).catch(() => {});
  await meta.set('serialBlocksTried', 0).catch(() => {});
  // The patches this phone was holding describe the data that has just been
  // replaced: replaying them over the file is what corrupted the restore.
  await store.clearPatches().catch(() => {});
  // Which rows are the file's, and from when. A patch older than this is not
  // applied to them, on this phone or on any phone that pulls them.
  await store.markRestored(records.map((r) => r.id), stamp).catch(() => {});
  // A delete made after the file was written is still a delete. The file holds
  // that ticket as a live row and knows nothing about the delete, so pushing it
  // would overwrite the server's tombstone — the one thing that keeps the
  // ticket off every other phone — and the ticket would come back everywhere on
  // the next pull. The server is asked which ids it holds as deleted, and those
  // rows are written back as deletes here before anything is pushed. A server
  // that cannot be asked leaves the restore exactly as it was.
  const stayDeleted = new Set();
  try {
    const gone = await serverDeletedIds();
    if (gone && gone.length) {
      const kept = await store.markDeletedIds(gone);
      if (kept) for (const id of gone) stayDeleted.add(id);
    }
  } catch (e) {
    /* the restore goes ahead; the pull still carries any delete it hears about */
  }
  // The session comes back only for the push, then it is gone: the restored
  // accounts are the file's, and the phone has to sign in against them.
  try {
    if (session) {
      await meta.set('session', session);
      const pushed = await syncNowFresh({ force: true });
      // The cursor goes to the version this phone has just written, so nothing
      // older than the restore is ever replayed on it.
      // Every account's pull cursor starts again: the file is the authority, and
      // a cursor from before the restore describes a centre this phone no
      // longer matches.
      await meta.set('syncCursors', {}).catch(() => null);
      await meta.set('lastSeq', 0).catch(() => null);
      await meta.set('lastSeqId', null).catch(() => null);
    }
  } catch (e) {
    /* the file is on the device; the server catches up on the next sync */
  }
  await meta.set('session', null).catch(() => {});
  // The file is the authority on a restore. A record the file holds can be
  // missing or marked deleted a moment later — by the tombstone of a delete
  // this phone made before the restore, or by a pull that carried it — and a
  // restore that reports «رجّع» while a row stays gone is worse than a refusal:
  // the manager believes his data is back. So every live row in the file is put
  // back once more, its tombstone forgotten, and pushed again.
  let putBack = 0;
  let unreadable = 0;
  try {
    const wantIds = records.filter((r) => r && !r.deleted && !stayDeleted.has(r.id)).map((r) => r.id);
    await forgetDeletedMany(wantIds);
    const now = await snapshotRecords();
    const have = new Map(now.map((r) => [r.id, r]));
    const missing = records.filter((r) => r && !r.deleted && !stayDeleted.has(r.id) && (!have.has(r.id) || have.get(r.id).deleted));
    if (missing.length) {
      await putRecords(missing.map((r) => ({ ...r, deleted: 0, dirty: 1, updatedAt: stamp })));
      putBack = missing.length;
      await syncNowFresh({ force: true }).catch(() => null);
    }
    const wantLive = records.filter((r) => r && !r.deleted && !stayDeleted.has(r.id)).length;
    const rowsNow = await snapshotRecords();
    unreadable = Math.max(0, wantLive - rowsNow.filter((r) => r && !r.deleted).length);
  } catch (e) {
    /* the rows are on the device; the next sync carries them */
  }
  await logEvent(
    `رجّع نسخة احتياطية (${live} سجل من ${when})${putBack ? ` — واتصلّح ${putBack} سجل كان ناقص` : ''}${
      stayDeleted.size ? ` — و${stayDeleted.size} حاجة كانت متمسوحة فضلت متمسوحة` : ''
    }`,
    { kind: 'backup' },
  ).catch(() => {});
  // What happened, in his own words, on the screen after the reload: the
  // restore used to wipe the phone, sign him out and leave him at the account
  // picker with no word about it.
  try {
    sessionStorage.setItem(
      'restore-done',
      `رجعت النسخة: ${live} سجل من ${when}${putBack ? ` — واتصلّح ${putBack} سجل كان ناقص` : ''}${
        unreadable ? ` — و${unreadable} سجل مش مقروء، غالبًا من سنتر تاني` : ''
      }. ادخل بالرقم السري.`,
    );
  } catch (e) {}
  toast('رجعت — ادخل بالرقم السري');
  setTimeout(() => location.reload(), 700);
}

// --- start -------------------------------------------------------------

boot().catch((e) => {
  console.error(e);
  app(`<div class="screen center"><h1>خطأ</h1><pre>${esc(String(e))}</pre></div>`);
});
