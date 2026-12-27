// What a licence means for the phone in his hand. Pure: no storage and no
// network, so the same rules can be checked without an app around them.
//
// The rule the whole thing is built on: a centre that cannot reach the licence
// server is never cut off on the spot. A dive centre sells at the door and on a
// boat, often with no signal, and stopping the counter because a router died
// would cost him more than the licence does. So the phone keeps the last answer
// it got and keeps working for a while; only a licence server that says
// «suspended», or a long silence, takes the pen away.
export const OFFLINE_GRACE_DAYS = 14;
// Two numbers that were one by accident. How long the app keeps working after
// paidUntil without a payment (grace), and how long before paidUntil the manager
// starts hearing about it (warning). They move independently: he may want a
// month of warning and a week of grace, or the reverse.
export const EXPIRY_GRACE_DAYS = 10;
export const EXPIRY_WARN_DAYS = 10;
// After the grace, the app does not stop at once. For this long the seller keeps
// recording exactly as before, and the manager's screens stop taking new work:
// nothing is lost, and on renewal everything the centre did in the meantime
// arrives at once. Past this line the app stops recording altogether.
export const EXPIRY_BLIND_DAYS = 20;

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
//   readonly  the app keeps showing and printing what it has, and stops taking
//             new bookings, payments and cancellations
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
    return { mode: 'readonly', reason: 'deleted', paidUntil, daysLeft, detail: 'السنتر ده مقفول' };
  }

  if (String(licence.state || 'active') === 'suspended') {
    return { mode: 'readonly', reason: 'suspended', paidUntil, daysLeft, detail: 'الاشتراك موقوف' };
  }

  if (until && daysLeft < -EXPIRY_BLIND_DAYS) {
    return { mode: 'readonly', reason: 'expired', paidUntil, daysLeft, detail: 'الاشتراك خلص' };
  }

  // The window he described: the paid date has gone by more than the grace, so
  // the manager's screens stop receiving, and the seller carries on. The app is
  // not stopped and nothing is deleted.
  if (until && daysLeft < -EXPIRY_GRACE_DAYS) {
    return { mode: 'held', reason: 'lapsed', paidUntil, daysLeft, detail: 'الاشتراك خلص — البائع بيسجل، والمدير مش شايف لحد ما يتجدد' };
  }

  // Inside the grace: everything works and the manager is told how long he has.
  if (until && daysLeft < 0) {
    return { mode: 'warn', reason: 'grace', paidUntil, daysLeft, detail: 'المهلة شغالة — جدد قبل ما تخلص' };
  }


  if (!until || daysLeft <= EXPIRY_WARN_DAYS) {
    return { mode: 'warn', reason: 'expiring', paidUntil, daysLeft, detail: 'الاشتراك هينتهي قريب' };
  }

  if (silence > OFFLINE_GRACE_DAYS - 4) {
    return { mode: 'warn', reason: 'offline-soon', paidUntil, daysLeft, detail: 'الاشتراك محتاج نت عشان يتأكد' };
  }

  return { mode: 'ok', reason: 'ok', paidUntil, daysLeft, detail: '' };
}
