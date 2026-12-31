// What a licence means for the phone in his hand. Pure: no storage and no
// network, so the same rules can be checked without an app around them.
//
// The rule the whole thing is built on: a centre that cannot reach the licence
// server is never cut off on the spot. A dive centre sells at the door and on a
// boat, often with no signal, and stopping the counter because a router died
// would cost him more than the licence does. So the phone keeps the last answer
// it got and keeps working for a while; only a licence server that says
// «suspended», the owner deleting the centre, or a licence that has run out and
// stayed unpaid takes the app away.
//
// The four states he described, in his order:
//   1. before the paid date, a mark at the top saying it is about to end, with
//      the end date written;
//   2. after the paid date with no renewal, a bar reading «معاك ١٠ أيام» and the
//      app works exactly as before for those days, and keeps selling;
//   3. after them, the app locks for every account at the centre, with
//      the manager able to download the centre's data as Excel from the lock
//      screen;
//   4. a centre the owner deletes or suspends lands on that same screen at once.

// The one place the numbers and the switches live. Everything below reads them,
// so a rule changes in one line and nowhere else.
export const LICENCE_RULES = {
  // How long before the paid date the manager starts hearing about it. He has
  // not answered yet; 7 is what was proposed to him.
  warnDays: 7,
  // The days after the paid date: the app works, the bar counts down. He chose
  // seven, and a centre inside them keeps selling: the grace is a countdown,
  // not a stop. One value, and every screen reads it from here.
  graceDays: 10,
  // How long a phone may go without reaching the licence server before the pen
  // stops. Fourteen, his number of 23 December: the app had ten, and this is his
  // rule restored rather than a new one. The behaviour is unchanged — the pen
  // stops and the app keeps reading.
  offlineDays: 14,
  // A panel stop is the middle state, not the lock: the owner stops a centre
  // because he means it, and the centre feels it the same day — it can still
  // read, print and collect what it is owed, and cannot write new business.
  // Delete always locks: a deleted centre is gone.
  holdOnSuspend: true,
  // The middle state ends here: ten days of grace and ten of it, counted from
  // the paid date itself. Main's reading of his note; he is being asked.
  holdDays: 20,
  lockOnDelete: true,
};

export const OFFLINE_GRACE_DAYS = LICENCE_RULES.offlineDays;
export const EXPIRY_GRACE_DAYS = LICENCE_RULES.graceDays;
export const EXPIRY_WARN_DAYS = LICENCE_RULES.warnDays;
// Kept for the files that still import it. There is no blind window any more:
// past the grace the app locks, it does not half-work for another twenty days.
export const EXPIRY_BLIND_DAYS = 0;

const DAY = 24 * 60 * 60 * 1000;
const asDate = (iso) => {
  const d = new Date(String(iso || ''));
  return Number.isFinite(d.getTime()) ? d : null;
};
const daysSince = (fromIso, now) => {
  const from = asDate(fromIso);
  if (!from) return Infinity;
  return (now.getTime() - from.getTime()) / DAY;
};

// modes:
//   off       the gate is not switched on in this build (no licence address)
//   ok        licensed and in touch
//   warn      still working, but he should hear about it
//   held      past the grace, and the switch says a suspension only half-stops
//             the app: the manager's screens stop taking new work, the seller
//             keeps recording, nothing is lost
//   readonly  the app keeps showing and printing what it has, and stops taking
//             new bookings, payments and cancellations
//   locked    the whole app is closed to every account at the centre until the
//             subscription is renewed: one screen, in the app's own colours,
//             with the manager's Excel download on it
export function decideLicence({ licence, lastCheckAt, now = new Date(), configured = true } = {}) {
  if (!configured) return { mode: 'off', reason: 'off', paidUntil: '', daysLeft: null };

  // A device that has never checked is at its first check, not at the end of a
  // silence it never had: an empty stamp is not fourteen days of nothing.
  const checked = !!asDate(lastCheckAt);
  const silence = checked ? daysSince(lastCheckAt, now) : 0;
  const offlineTooLong = checked && silence > OFFLINE_GRACE_DAYS;

  if (!checked) {
    return {
      mode: 'warn',
      reason: 'first-check',
      paidUntil: (licence && licence.paidUntil) || '',
      daysLeft: null,
      detail: 'لسه ما اتأكدش من الاشتراك — شغال عادي',
    };
  }

  if (offlineTooLong) {
    return {
      mode: 'readonly',
      reason: 'offline',
      paidUntil: (licence && licence.paidUntil) || '',
      daysLeft: null,
      // How long the phone has been silent, for the sentence on the strip: the
      // banner says «for 15 days», not «for days».
      silentDays: Math.floor(silence),
      detail: `مفيش اتصال بسرفر الاشتراك بقاله ${Math.floor(silence)} يوم`,
    };
  }

  if (!licence || !licence.centre) {
    return {
      mode: 'readonly',
      reason: 'no-licence',
      paidUntil: '',
      daysLeft: null,
      detail: 'مفيش اشتراك متسجل للسنتر ده',
    };
  }

  const paidUntil = String(licence.paidUntil || '');
  const until = asDate(paidUntil);
  // Counted in whole calendar days, not elapsed hours: a licence paid to
  // 2027-01-01 has one day left on 2026-12-31 whatever the time of day.
  const dayStart = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const daysLeft = until ? Math.round((dayStart(until) - dayStart(now)) / DAY) : null;

  // A centre the owner deleted answers «suspended» with a deleted flag, because
  // the tombstone is what tells the phone it is gone. It must not be told the
  // manager will switch it back on: he deleted it, and that sentence would keep
  // a closed centre waiting instead of calling.
  if (licence.deleted === true || String(licence.state || '') === 'deleted') {
    if (LICENCE_RULES.lockOnDelete) {
      return { mode: 'locked', reason: 'deleted', paidUntil, daysLeft, detail: 'السنتر ده مقفول' };
    }
    return { mode: 'readonly', reason: 'deleted', paidUntil, daysLeft, detail: 'السنتر ده مقفول' };
  }

  if (String(licence.state || 'active') === 'suspended') {
    if (LICENCE_RULES.holdOnSuspend) {
      // No grace on a panel stop: he means it today.
      return { mode: 'held', reason: 'suspended', paidUntil, daysLeft, detail: 'الاشتراك موقوف' };
    }
    return { mode: 'readonly', reason: 'suspended', paidUntil, daysLeft, detail: 'الاشتراك موقوف' };
  }

  // Past the grace and not yet at the full stop: the middle state. The seller
  // keeps recording, nothing reaches the manager, and the manager's own screens
  // say it is stopped until it is renewed.
  if (until && daysLeft < -EXPIRY_GRACE_DAYS && -daysLeft <= LICENCE_RULES.holdDays) {
    return {
      mode: 'held',
      reason: 'expired-held',
      paidUntil,
      daysLeft,
      daysOver: -daysLeft,
      detail: 'الاشتراك واقف مؤقتًا',
    };
  }

  // Twenty days past the paid date with no payment: every account at the centre
  // stops on the same screen. Nothing is deleted, and the manager can take the
  // whole centre out of the app as Excel from that screen.
  if (until && daysLeft < -LICENCE_RULES.holdDays) {
    return {
      mode: 'locked',
      reason: 'expired',
      paidUntil,
      daysLeft,
      daysOver: -daysLeft - EXPIRY_GRACE_DAYS,
      detail: 'الاشتراك خلص',
    };
  }

  // Inside the grace: everything works exactly as before — new bookings
  // included — and the bar says how many days are left. graceLeft is what the
  // bar prints: seven on the day it lapses, one on the last working day.
  if (until && daysLeft < 0) {
    return {
      mode: 'warn',
      reason: 'grace',
      paidUntil,
      daysLeft,
      graceLeft: Math.max(0, EXPIRY_GRACE_DAYS + daysLeft),
      detail: 'المهلة شغالة — جدد قبل ما تخلص',
    };
  }

  if (!until || daysLeft <= EXPIRY_WARN_DAYS) {
    return { mode: 'warn', reason: 'expiring', paidUntil, daysLeft, detail: 'الاشتراك هينتهي قريب' };
  }

  if (silence > OFFLINE_GRACE_DAYS - 4) {
    return { mode: 'warn', reason: 'offline-soon', paidUntil, daysLeft, detail: 'الاشتراك محتاج نت عشان يتأكد' };
  }

  return { mode: 'ok', reason: 'ok', paidUntil, daysLeft, detail: '' };
}
