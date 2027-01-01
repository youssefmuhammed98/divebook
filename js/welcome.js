// The words that go to the guest, in the guest's own language. They live in
// their own module so the same builder can be read and rendered outside the
// app: a message is a thing you can look at before you send it.
export const WELCOME_LOCALE = { en: 'en-GB', de: 'de-DE', ru: 'ru-RU', ar: 'ar-EG' };

export function welcomeLang(b = {}) {
  // A language the seller picked himself wins over the passport: he may know
  // the guest speaks English whatever his nationality says.
  const forced = String((b && b.waLang) || '').trim().toLowerCase();
  if (WELCOME_LOCALE[forced]) return forced;
  const nat = String(b.nationality || '').trim().toUpperCase();
  // German for Germany, Austria and Switzerland; Russian for Russia, Belarus
  // and Kazakhstan. Ukraine stays on English on purpose: a Ukrainian guest may
  // well prefer English to Russian, and that is his choice to make, not ours.
  if (['DEU', 'AUT', 'CHE'].includes(nat)) return 'de';
  if (['RUS', 'BLR', 'KAZ'].includes(nat)) return 'ru';
  if (nat === 'EGY') return 'ar';
  return 'en';
}

export function welcomeDate(iso, lang) {
  const d = new Date(String(iso || ''));
  if (Number.isNaN(d.getTime())) return String(iso || '');
  try {
    // Russian ends the date with «г.», and the sentence after it already has its
    // full stop: one period, not two.
    return d.toLocaleDateString(WELCOME_LOCALE[lang] || 'en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).replace(/\.$/, '');
  } catch (e) {
    return String(iso || '');
  }
}

// One text per language: the guest's name, the centre's thank you, the trip on
// its own line, the ticket, the phone when there is one, and a closing line.
// The three are written in their own voice, not translated from one another.
export const WELCOME_TEXTS = {
  en: {
    greet: (guest) => `Dear ${guest},`,
    thanks: 'Thank you for choosing us. We are delighted to welcome you aboard and to have the chance to take you out on the water.',
    trip: (trip, boat, date) => `Your place is booked on ${trip}, aboard ${boat}, on ${date}.`,
    ticket: 'Your ticket is attached to this message. Please keep it with you and show it at reception on arrival, and again on the boat; it carries everything our team needs for the day.',
    ticketLink: (url) => `Your ticket: ${url}\nPlease keep this link with you and show it at reception on arrival, and again on the boat; the page carries everything our team needs for the day.`,
    phone: (phone) => `If anything comes up before the trip, or if you need anything on the day, please message the centre on WhatsApp at any time and we will reply as soon as we can \u2014 ${phone}.`,
    closing: 'We look forward to welcoming you aboard, and to a wonderful day on the water.',
    // The last line of the WhatsApp text: his sentence, in the guest's own
    // language, with the centre's number after it.
    closingLine: (phone) => `If you need anything, message the centre on WhatsApp any time: ${phone}`,
  },
  de: {
    greet: (guest) => `Guten Tag ${guest},`,
    thanks: 'Vielen Dank f\u00fcr Ihr Vertrauen. Wir freuen uns sehr, Sie an Bord willkommen zu hei\u00dfen und mit Ihnen hinaus aufs Wasser zu fahren.',
    trip: (trip, boat, date) => `Ihr Platz ist gebucht: ${trip}, an Bord von ${boat}, am ${date}.`,
    ticket: 'Ihre Buchung ist dieser Nachricht beigef\u00fcgt. Bitte f\u00fchren Sie sie mit sich und zeigen Sie sie bei der Ankunft am Empfang und erneut auf dem Boot vor; sie enth\u00e4lt alles, was unser Team f\u00fcr den Tag braucht.',
    ticketLink: (url) => `Ihr Ticket: ${url}\nBitte behalten Sie diesen Link und zeigen Sie ihn bei der Ankunft am Empfang und erneut auf dem Boot; die Seite enth\u00e4lt alles, was unser Team f\u00fcr den Tag braucht.`,
    phone: (phone) => `Sollte sich vor der Fahrt etwas \u00e4ndern oder brauchen Sie am Tag selbst Hilfe, schreiben Sie dem Zentrum jederzeit \u00fcber WhatsApp \u2013 wir antworten so schnell wie m\u00f6glich: ${phone}.`,
    closing: 'Wir freuen uns darauf, Sie an Bord willkommen zu hei\u00dfen, und auf einen wundersch\u00f6nen Tag auf dem Wasser.',
    closingLine: (phone) => `Wenn Sie etwas brauchen, schreiben Sie dem Zentrum jederzeit \u00fcber WhatsApp: ${phone}`,
  },
  ar: {
    greet: (guest) => `\u0623\u0647\u0644\u0627\u064b \u0648\u0633\u0647\u0644\u0627\u064b ${guest}\u060c`,
    thanks: '\u0634\u0643\u0631\u0627\u064b \u0644\u0627\u062e\u062a\u064a\u0627\u0631\u0643 \u0644\u0646\u0627. \u064a\u0633\u0639\u062f\u0646\u0627 \u0627\u0644\u062a\u0631\u062d\u064a\u0628 \u0628\u0643 \u0639\u0644\u0649 \u0645\u062a\u0646 \u0627\u0644\u0645\u0631\u0643\u0628 \u0648\u0623\u0646 \u0646\u0635\u062d\u0628\u0643 \u0641\u064a \u0631\u062d\u0644\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0627\u0621.',
    // Each piece is wrapped in its own isolate, so the date, the trip and the
    // boat keep the order the ticket shows instead of being flipped by the
    // right-to-left line around them. Latin names are isolated left-to-right so
    // they keep their own order; the Arabic date is isolated right-to-left,
    // because inside a left-to-right isolate the year jumps in front of the
    // month and the guest reads a different date from the one on the ticket.
    trip: (trip, boat, date) => {
      const iso = (x) => (/[\u0600-\u06FF]/.test(x) ? `\u2067${x}\u2069` : `\u2066${x}\u2069`);
      return `\u062d\u062c\u0632\u0643 \u0645\u0624\u0643\u062f: ${iso(trip)} \u0639\u0644\u0649 \u0645\u062a\u0646 ${iso(boat)} \u0628\u062a\u0627\u0631\u064a\u062e ${iso(date)}.`;
    },
    ticket: '\u062a\u0643\u062a \u0627\u0644\u062d\u062c\u0632 \u0645\u0631\u0641\u0642 \u0628\u0647\u0630\u0647 \u0627\u0644\u0631\u0633\u0627\u0644\u0629. \u0646\u0631\u062c\u0648 \u0627\u0644\u0627\u062d\u062a\u0641\u0627\u0638 \u0628\u0647 \u0648\u0625\u0638\u0647\u0627\u0631\u0647 \u0641\u064a \u0627\u0644\u0627\u0633\u062a\u0642\u0628\u0627\u0644 \u0639\u0646\u062f \u0627\u0644\u0648\u0635\u0648\u0644 \u0648\u0645\u0631\u0629 \u0623\u062e\u0631\u0649 \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u0643\u0628\u061b \u0641\u0647\u0648 \u064a\u062d\u0645\u0644 \u0643\u0644 \u0645\u0627 \u064a\u062d\u062a\u0627\u062c\u0647 \u0641\u0631\u064a\u0642\u0646\u0627 \u0641\u064a \u0627\u0644\u064a\u0648\u0645.',
    ticketLink: (url) => `\u062a\u0643\u062a \u0627\u0644\u062d\u062c\u0632: ${url}\n\u0627\u062d\u062a\u0641\u0638 \u0628\u0627\u0644\u0644\u064a\u0646\u0643 \u062f\u0647 \u0648\u0627\u0639\u0631\u0636\u0647 \u0641\u064a \u0627\u0644\u0627\u0633\u062a\u0642\u0628\u0627\u0644 \u0639\u0646\u062f \u0627\u0644\u0648\u0635\u0648\u0644 \u0648\u0645\u0631\u0629 \u062a\u0627\u0646\u064a\u0629 \u0639\u0644\u0649 \u0627\u0644\u0645\u0631\u0643\u0628\u061b \u0627\u0644\u0635\u0641\u062d\u0629 \u0641\u064a\u0647\u0627 \u0643\u0644 \u0627\u0644\u0644\u064a \u0641\u0631\u064a\u0642\u0646\u0627 \u0645\u062d\u062a\u0627\u062c\u0647 \u0641\u064a \u0627\u0644\u064a\u0648\u0645.`,
    phone: (phone) => `\u0625\u0630\u0627 \u062c\u062f\u0651 \u0623\u064a \u062c\u062f\u064a\u062f \u0642\u0628\u0644 \u0627\u0644\u0631\u062d\u0644\u0629 \u0623\u0648 \u0627\u062d\u062a\u062c\u062a \u0623\u064a \u0645\u0633\u0627\u0639\u062f\u0629 \u0641\u064a \u064a\u0648\u0645\u0647\u0627\u060c \u0631\u0627\u0633\u0644 \u0627\u0644\u0633\u0646\u062a\u0631 \u0639\u0644\u0649 \u0648\u0627\u062a\u0633\u0627\u0628 \u0641\u064a \u0623\u064a \u0648\u0642\u062a \u0648\u0633\u0646\u0631\u062f \u0639\u0644\u064a\u0643 \u0641\u064a \u0623\u0642\u0631\u0628 \u0641\u0631\u0635\u0629 \u2014 \u2066${phone}\u2069.`,
    closing: '\u0646\u062a\u0637\u0644\u0639 \u0625\u0644\u0649 \u0627\u0644\u062a\u0631\u062d\u064a\u0628 \u0628\u0643 \u0639\u0644\u0649 \u0645\u062a\u0646 \u0627\u0644\u0645\u0631\u0643\u0628\u060c \u0648\u0625\u0644\u0649 \u064a\u0648\u0645 \u062c\u0645\u064a\u0644 \u0639\u0644\u0649 \u0627\u0644\u0645\u0627\u0621.',
    closingLine: (phone) => `\u0644\u0648 \u0645\u062d\u062a\u0627\u062c \u0627\u064a \u062d\u0627\u062c\u0647 \u0627\u0628\u0639\u062a \u0639\u0644\u064a \u0648\u062a\u0633 \u0627\u0644\u0633\u0646\u062a\u0631 \u0641\u064a \u0623\u064a \u0648\u0642\u062a... ${phone}`,
  },
  ru: {
    greet: (guest) => `\u0417\u0434\u0440\u0430\u0432\u0441\u0442\u0432\u0443\u0439\u0442\u0435, ${guest}!`,
    thanks: '\u0411\u043b\u0430\u0433\u043e\u0434\u0430\u0440\u0438\u043c \u0437\u0430 \u0432\u0430\u0448 \u0432\u044b\u0431\u043e\u0440. \u041c\u044b \u0440\u0430\u0434\u044b \u043f\u0440\u0438\u0432\u0435\u0442\u0441\u0442\u0432\u043e\u0432\u0430\u0442\u044c \u0432\u0430\u0441 \u043d\u0430 \u0431\u043e\u0440\u0442\u0443 \u0438 \u043f\u0440\u0438\u0433\u043b\u0430\u0441\u0438\u0442\u044c \u0432\u0430\u0441 \u0432 \u043f\u0443\u0442\u0435\u0448\u0435\u0441\u0442\u0432\u0438\u0435 \u043f\u043e \u043c\u043e\u0440\u044e.',
    trip: (trip, boat, date) => `\u0412\u0430\u0448\u0435 \u0431\u0440\u043e\u043d\u0438\u0440\u043e\u0432\u0430\u043d\u0438\u0435 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u043e: ${trip}, \u0431\u043e\u0440\u0442 ${boat}, ${date}.`,
    ticket: '\u0412\u0430\u0448 \u0431\u0438\u043b\u0435\u0442 \u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d \u043a \u044d\u0442\u043e\u043c\u0443 \u043f\u0438\u0441\u044c\u043c\u0443. \u041f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430, \u0441\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u0435 \u0435\u0433\u043e \u0438 \u043f\u0440\u0435\u0434\u044a\u044f\u0432\u0438\u0442\u0435 \u043d\u0430 \u0440\u0435\u0441\u0435\u043f\u0448\u0435\u043d\u0435 \u043f\u043e \u043f\u0440\u0438\u0431\u044b\u0442\u0438\u0438, \u0430 \u0437\u0430\u0442\u0435\u043c \u043d\u0430 \u0431\u043e\u0440\u0442\u0443; \u0432 \u043d\u0451\u043c \u0435\u0441\u0442\u044c \u0432\u0441\u0451, \u0447\u0442\u043e \u043d\u0443\u0436\u043d\u043e \u043d\u0430\u0448\u0435\u0439 \u043a\u043e\u043c\u0430\u043d\u0434\u0435 \u0432 \u044d\u0442\u043e\u0442 \u0434\u0435\u043d\u044c.',
    ticketLink: (url) => `\u0412\u0430\u0448 \u0431\u0438\u043b\u0435\u0442: ${url}\n\u041f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430, \u0441\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u0435 \u044d\u0442\u0443 \u0441\u0441\u044b\u043b\u043a\u0443 \u0438 \u043f\u043e\u043a\u0430\u0436\u0438\u0442\u0435 \u0435\u0451 \u043d\u0430 \u0440\u0435\u0441\u0435\u043f\u0448\u0435\u043d\u0435 \u043f\u043e \u043f\u0440\u0438\u0431\u044b\u0442\u0438\u0438, \u0430 \u0437\u0430\u0442\u0435\u043c \u043d\u0430 \u0431\u043e\u0440\u0442\u0443; \u043d\u0430 \u0441\u0442\u0440\u0430\u043d\u0438\u0446\u0435 \u0435\u0441\u0442\u044c \u0432\u0441\u0451, \u0447\u0442\u043e \u043d\u0443\u0436\u043d\u043e \u043d\u0430\u0448\u0435\u0439 \u043a\u043e\u043c\u0430\u043d\u0434\u0435 \u0432 \u044d\u0442\u043e\u0442 \u0434\u0435\u043d\u044c.`,
    phone: (phone) => `\u0415\u0441\u043b\u0438 \u0434\u043e \u043f\u043e\u0435\u0437\u0434\u043a\u0438 \u0447\u0442\u043e-\u0442\u043e \u0438\u0437\u043c\u0435\u043d\u0438\u0442\u0441\u044f \u0438\u043b\u0438 \u0432\u0430\u043c \u043f\u043e\u043d\u0430\u0434\u043e\u0431\u0438\u0442\u0441\u044f \u043f\u043e\u043c\u043e\u0449\u044c \u0432 \u044d\u0442\u043e\u0442 \u0434\u0435\u043d\u044c, \u043d\u0430\u043f\u0438\u0448\u0438\u0442\u0435 \u0446\u0435\u043d\u0442\u0440\u0443 \u0432 WhatsApp \u0432 \u043b\u044e\u0431\u043e\u0435 \u0432\u0440\u0435\u043c\u044f, \u0438 \u043c\u044b \u043e\u0442\u0432\u0435\u0442\u0438\u043c, \u043a\u0430\u043a \u0442\u043e\u043b\u044c\u043a\u043e \u0441\u043c\u043e\u0436\u0435\u043c \u2014 ${phone}.`,
    closing: '\u041c\u044b \u0441 \u043d\u0435\u0442\u0435\u0440\u043f\u0435\u043d\u0438\u0435\u043c \u0436\u0434\u0451\u043c \u0432\u0441\u0442\u0440\u0435\u0447\u0438 \u0441 \u0432\u0430\u043c\u0438 \u043d\u0430 \u0431\u043e\u0440\u0442\u0443 \u0438 \u043f\u0440\u0435\u043a\u0440\u0430\u0441\u043d\u043e\u0433\u043e \u0434\u043d\u044f \u043d\u0430 \u0432\u043e\u0434\u0435.',
    closingLine: (phone) => `\u0415\u0441\u043b\u0438 \u0432\u0430\u043c \u0447\u0442\u043e-\u0442\u043e \u043d\u0443\u0436\u043d\u043e, \u043d\u0430\u043f\u0438\u0448\u0438\u0442\u0435 \u0446\u0435\u043d\u0442\u0440\u0443 \u0432 WhatsApp \u0432 \u043b\u044e\u0431\u043e\u0435 \u0432\u0440\u0435\u043c\u044f: ${phone}`,
  },
};

// The letter's pieces, kept apart so the same words can be laid out twice: as
// plain lines for WhatsApp, and as a letter with its own paragraphs for email.
export function welcomeParts(b, centre = {}, url = '') {
  const lang = welcomeLang(b);
  const T = WELCOME_TEXTS[lang] || WELCOME_TEXTS.en;
  const name = String(centre.name || '').trim();
  const phone = String(centre.phone || '').trim();
  // The guest's own name opens the message. With no name on the ticket the
  // message opens on the centre's line instead, so it never starts blank.
  const guest = [b.firstName, b.lastName].map((x) => String(x || '').trim()).filter(Boolean).join(' ');
  return {
    lang,
    greet: guest ? T.greet(guest) : '',
    // The centre's name is not inside the sentence any more: it reads in the
    // subject, the sender line and the footer, and the sentence stays the one
    // language the guest reads.
    thanks: T.thanks,
    trip: T.trip(String(b.tripName || '').trim(), String(b.boatName || '').trim(), welcomeDate(b.tripDate, lang)),
    // A link is what WhatsApp carries. The picture is what the letter carries.
    // The same words either way, with only the line about the ticket changing.
    ticket: url && T.ticketLink ? T.ticketLink(url) : T.ticket,
    phone: phone ? T.phone(phone) : '',
    closing: T.closing,
  };
}

export function welcomeMessage(b, centre = {}, url = '') {
  const p = welcomeParts(b, centre, url);
  return [p.greet, p.thanks, p.trip, p.ticket, p.phone, p.closing].filter(Boolean).join('\n');
}

// The last line of the WhatsApp text: his sentence, in the guest's own language,
// with the centre's number after it. The Arabic one is only for an Arabic guest.
// The number is isolated left-to-right and its spaces are non-breaking: inside
// an Arabic line the plus otherwise jumps to the wrong side of the digits, and a
// chat bubble is narrow enough to break a number between its groups.
export function closingLine(centre = {}, lang = 'en') {
  const phone = String((centre && centre.phone) || '').trim();
  const T = WELCOME_TEXTS[lang] || WELCOME_TEXTS.en;
  if (!phone) return '';
  const solid = phone.replace(/ /g, '\u00a0');
  // The isolate is for an Arabic line, where the plus otherwise jumps to the
  // wrong side of the digits. In English, German and Russian the number is
  // already left-to-right, and the marks only open a gap: a guest read
  // «at  +201002746193 .» — two spaces that are not spaces, around a full stop
  // that belongs to the sentence.
  return T.closingLine(lang === 'ar' ? `\u2066${solid}\u2069` : solid);
}

// The WhatsApp message: six lines, and the same six in every language. One
// greeting, one booking line, the ticket, one line about keeping it, one about
// the rating, and one contact line that carries the close. Nothing repeats:
// the boat is named once, the link once, the number once.
const isoIn = (x) => (/[\u0600-\u06FF]/.test(x) ? `\u2067${x}\u2069` : `\u2066${x}\u2069`);
export const WA_LINES = {
  ar: {
    greet: (g) => `أهلاً ${g}،`,
    trip: (t, b, d) => `حجزك مؤكد: رحلة ${isoIn(t)} على متن ${isoIn(b)} بتاريخ ${isoIn(d)}.`,
    ticket: (u) => `تكت الحجز: ${u}`,
    keep: 'احتفظ باللينك واعرضه عند الاستقبال وعند الصعود؛ فيه كل ما تحتاجه في يوم الرحلة.',
    rate: 'وفي آخر الرحلة تقدر تحط تقييمك للتجربة من نفس اللينك.',
    contact: (p) => `ولأي استفسار قبل الرحلة راسلنا على واتساب ${p}، ونتمنى لك يوماً جميلاً وتجربة جديدة معنا في الماء.`,
    close: 'نتمنى لك يوماً جميلاً وتجربة جديدة معنا في الماء.',
  },
  en: {
    greet: (g) => `Dear ${g},`,
    trip: (t, b, d) => `Your booking is confirmed: ${t}, on board ${b}, on ${d}.`,
    ticket: (u) => `Your ticket: ${u}`,
    keep: 'Keep this link and show it at reception and when you board; everything you need for the day is in it.',
    rate: 'At the end of the day you can rate your trip from the same link.',
    contact: (p) => `For anything you need before the trip, message us on WhatsApp at ${p}. We wish you a lovely day and a new experience with us on the water.`,
    close: 'We wish you a lovely day and a new experience with us on the water.',
  },
  de: {
    greet: (g) => `Guten Tag ${g},`,
    trip: (t, b, d) => `Ihre Buchung ist bestätigt: ${t} am ${d} mit dem Boot ${b}.`,
    ticket: (u) => `Ihr Ticket: ${u}`,
    keep: 'Bitte behalten Sie diesen Link und zeigen Sie ihn am Empfang und beim Einsteigen; alles, was Sie für den Tag brauchen, finden Sie darin.',
    rate: 'Am Ende des Tages können Sie Ihre Fahrt über denselben Link bewerten.',
    contact: (p) => `Wenn Sie vor der Fahrt etwas brauchen, schreiben Sie uns auf WhatsApp: ${p}. Wir wünschen Ihnen einen schönen Tag und ein neues Erlebnis mit uns auf dem Wasser.`,
    close: 'Wir wünschen Ihnen einen schönen Tag und ein neues Erlebnis mit uns auf dem Wasser.',
  },
  ru: {
    greet: (g) => `Здравствуйте, ${g}!`,
    trip: (t, b, d) => `Ваше бронирование подтверждено: ${t}, катер «${b}», ${d}.`,
    ticket: (u) => `Ваш билет: ${u}`,
    keep: 'Сохраните эту ссылку и покажите её на ресепшене и при посадке: в ней всё, что нужно в этот день.',
    rate: 'В конце дня вы сможете оценить поездку по той же ссылке.',
    contact: (p) => `Если перед поездкой вам что-то понадобится, напишите нам в WhatsApp: ${p}. Желаем вам прекрасного дня и нового опыта вместе с нами на воде.`,
    close: 'Желаем вам прекрасного дня и нового опыта вместе с нами на воде.',
  },
};

export function whatsappMessage(b, centre = {}, url = '') {
  const lang = welcomeLang(b);
  const L = WA_LINES[lang] || WA_LINES.en;
  const guest = [b.firstName, b.lastName].map((x) => String(x || '').trim()).filter(Boolean).join(' ');
  const phone = String((centre && centre.phone) || '').trim().replace(/ /g, '\u00a0');
  const lines = [
    guest ? L.greet(guest) : '',
    L.trip(String(b.tripName || '').trim(), String(b.boatName || '').trim(), welcomeDate(b.tripDate, lang)),
    url ? L.ticket(url) : '',
    L.keep,
    L.rate,
    phone ? L.contact(lang === 'ar' ? `\u2066${phone}\u2069` : phone) : L.close,
  ];
  return lines.filter(Boolean).join('\n');
}
