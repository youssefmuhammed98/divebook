// The rules that are a decision rather than a fact, in one place, so the other
// reading of any of them is a value and not a rewrite.
export const MONEY_RULES = {
  // A cancel, a refund or a write-off on a day that is already closed.
  //   'manager' — refused for sellers and the assistant, with the message that
  //               the day is closed and only the manager can change it; the
  //               manager does it, and it is written as its own marked line
  //               («بعد التقفيل») under that day. The saved close never changes.
  //   'anyone'  — anyone may do it, and it is recorded the same way.
  // The safest reading is the one he chose.
  cancelAfterClose: 'manager',
};
