// Arabic and English. Arabic is the app's first language and the source of
// every string; this file holds the English for each one, plus a handful of
// patterns for the lines that are built with numbers in them.
//
// German is not an app language: it lives on the printed paper (the boat list's
// column labels, the Bootsliste heading) because that paper is read by the boat
// master and the port. Nothing here touches a print template.

export const DICT = {
  'الرئيسية': 'Home',
  'نسي الباسورد؟': 'Forgot password?',
  'الإيرادات': 'Revenue',
  'الإجمالي باليورو': 'Total in EUR',
  'سعر التحويل بتاريخ': 'Rate of',
  'مركب': 'Boat',
  'غرفة': 'Room',
  'حجز': 'booking',
  'حجوزات': 'bookings',
  'عربي': 'Arabic',
  'بائع': 'Seller',
  'مدير': 'Manager',
  'مساعد المدير': 'Assistant manager',
  'مفيش حجوزات': 'No bookings',
  'مفيش طلبات إلغاء': 'No cancellation requests',
  'من حجز': 'from a booking',
  'اسم المركب': 'Boat name',
  'بدون سعر': 'no price',
  'بدون مواقع': 'no sites',
  'محصّل': 'collected',
  'إجمالي': 'booked',
  'متبقي للتحصيل': 'Left to collect',
  'شغلك النهارده': 'Your work today',
  'كل حاجة': 'Everything else',
  'إلغاء الحجز': 'Cancel booking',
  'طلب إلغاء': 'Ask to cancel',
  'ملغي': 'Cancelled',
  'على المركب': 'on the boat',
  'آخر الأخطاء على الجهاز ده': 'Recent errors on this device',
  'مفيش حسابات على الجهاز ده': 'No accounts on this device',
  'رحلات النهاردة': "Today's trips",
  'رحلات النهارده': "Today's trips",
  'ضيوف النهاردة': "Today's guests",
  'ضيوف': 'Guests',
  'رحلات': 'Trips',
  'الرحلات': 'Trips',
  'التكت': 'Ticket',
  'تكت': 'Ticket',
  'اليومية': 'Daily',
  'البوت لست': 'Boat List',
  'مديكل': 'Medical',
  'الإقرار': 'Waiver',
  'الأوراق': 'Papers',
  'الطباعة': 'Printing',
  'التقارير': 'Reports',
  'الإعدادات': 'Settings',
  'البيانات': 'Data',
  'الحساب': 'Account',
  'الحسابات': 'Staff',
  'البائعين': 'Sellers',
  'القوائم': 'Lists',
  'الفنادق': 'Hotels',
  'المراكب': 'Boats',
  'الرحلات': 'Trips',
  'أيام فيها شغل': 'Working days',
  'آخر القراءات': 'Latest reads',
  'إجمالي القراءات': 'Reads in total',
  'أنهي خانة فشلت': 'Which field failed',
  'فيها خانة فشلت': 'has a failed field',
  'عدّت من أول مرة': 'passed first time',
  'الخانة': 'Field',
  'عدد': 'Count',
  'مرات': 'times',
  'اليوم': 'Day',
  'مفيش فشل': 'No failures',
  'مفيش قراءات لسه': 'No reads yet',
  'مفيش حاجة لسه': 'Nothing yet',
  'مفيش حسابات على الجهاز ده': 'No staff on this device',
  'مفيش رحلات متسجلة النهاردة': 'No trips today',
  'متوسط وقت القراءة': 'Average read time',
  'جودة القراءة': 'Read quality',
  'جودة قراءة الباسورات': 'Passport read quality',
  'إجمالي': 'Total',
  'تحصيل': 'Collected',
  'متبقي': 'Balance',
  'المتبقي': 'Balance',
  'المدفوع': 'Paid',
  'مدفوع': 'Paid',
  'المبلغ': 'Amount',
  'السعر': 'Price',
  'السعر الافتراضي': 'Default price',
  'العملة': 'Currency',
  'عملة البيع': 'Selling currency',
  'حجز': 'Booking',
  'حجوزات': 'Bookings',
  'كل التواريخ': 'All dates',
  'كل الرحلات': 'All trips',
  'كل المراكب': 'All boats',
  'كل البائعين': 'All sellers',
  'بالتاريخ': 'By date',
  'اسم / باسور / سريل': 'Name / passport / serial',
  'اسم الرحلة': 'Trip name',
  'اسم السنتر': 'Centre name',
  'اسم العائلة': 'Last name',
  'اسم المدير': 'Manager name',
  'اسمك': 'Your name',
  'الاسم': 'Name',
  'الاسم الأول': 'First name',
  'الاسم بالإنجليزي': 'Name in English',
  'الاسم بالعربي': 'Name in Arabic',
  'الاسم مقروءش (السطر الأول)': 'The name line could not be read',
  'اسم مقروءش (السطر الأول)': 'The name line could not be read',
  'التاريخ': 'Date',
  'الميلاد': 'Birth',
  'تاريخ الميلاد': 'Date of birth',
  'تاريخ آخر غطسة': 'Last dive',
  'الجنسية': 'Nationality',
  'البلد': 'Country',
  'الدولة': 'Country',
  'الدولة (٣ حروف)': 'Country (3 letters)',
  'بلد الإصدار': 'Issuing country',
  'النوع': 'Sex',
  'نوع': 'Sex',
  'نوع الرحلة': 'Trip type',
  'ذكر M': 'Male M',
  'أنثى F': 'Female F',
  'غير محدد X': 'Unspecified X',
  'الغرفة': 'Room',
  'رقم الغرفة': 'Room number',
  'غرف': 'Rooms',
  'الفندق': 'Hotel',
  'الرحلة': 'Trip',
  'المركب': 'Boat',
  'الرحلة / المركب': 'Trip / boat',
  'الباسور': 'Passport',
  'رقم الباسور': 'Passport number',
  'انتهاء الباسور': 'Passport expiry',
  'ينتهي في': 'Expires',
  'بيانات الباسور': 'Passport details',
  'بيانات الحجز': 'Booking details',
  'البائع': 'Seller',
  'بائع': 'Seller',
  'مدير': 'Manager',
  'مساعد المدير': 'Assistant manager',
  'الدور': 'Role',
  'موظف جديد': 'New staff',
  '＋ أضف الموظف': '+ Add staff',
  '＋ أضف': '+ Add',
  'إيقاف': 'Stop',
  'رجّعه': 'Reinstate',
  'موقوف': 'Stopped',
  'اتضاف': 'Added',
  'احفظ': 'Save',
  'احفظ إعداد الرحلة': 'Save trip setup',
  'احفظ العنوان': 'Save address',
  'اختبر': 'Test',
  'ابدا': 'Start',
  'ابدأ': 'Start',
  'اقفل': 'Close',
  'رجوع': 'Back',
  'رجوع للباسور': 'Back to passport',
  'خروج': 'Sign out',
  'تمام، كمّل': 'OK, continue',
  'صورة تانية': 'Another photo',
  'من صورة': 'From a photo',
  '⌨ اكتب السطرين': '⌨ Type the two lines',
  'اكتب سطرين الـ MRZ': 'Type the two MRZ lines',
  'تصوير الباسور': 'Photograph the passport',
  'افتح الكاميرا': 'Open the camera',
  'مسح': 'Scan',
  'مسح باصور': 'Scan passport',
  'مسح باصور وحجز جديد': 'Scan passport and book',
  'مسح QR للصعود': 'QR scan for boarding',
  'مسح QR عند الصعود': 'QR scan at boarding',
  'صعدوا': 'Boarded',
  'مطابق': 'Match',
  'تحقق': 'Check',
  'السائح مش معاه باسور — اكتب الاسم بس': 'No passport — type the name only',
  'أضف الباسور دلوقتي': 'Add the passport now',
  'التالي: الرحلة': 'Next: the trip',
  'إنشاء التكت': 'Create ticket',
  'إرسال للسائق': 'Send ticket',
  'الإرسال بيطلع صورة التكت للواتساب.': 'Sending makes the ticket image for WhatsApp.',
  'طباعة التكت (A4)': 'Print ticket (A4)',
  'حذف الحجز': 'Delete booking',
  'اختيار الرحلة': 'Choose the trip',
  'اختار الرحلة': 'Choose the trip',
  'اختار رحلة عشان يظهر النص': 'Choose a trip to see the text',
  'ورقة اليوم': 'Daily sheet',
  'قائمة المركب': 'Boat list',
  'SW-DS-01 — ورقة اليوم': 'SW-DS-01 — Daily sheet',
  'SW-BL-01 — قائمة المركب': 'SW-BL-01 — Boat list',
  'SW-RF-01 — الإقرار الطبي': 'SW-RF-01 — Medical waiver',
  'ورقة اليوم (A4)': 'Daily sheet (A4)',
  'قائمة المركب (A4)': 'Boat list (A4)',
  'الإقرار الطبي (A4)': 'Medical waiver (A4)',
  'طباعة التقرير (A4)': 'Print report (A4)',
  'ورقة الرسابشن': 'Registration sheet',
  'ورقة اليوم والطباعة': 'Daily sheet and printing',
  'الطباعة بتطلع كل اللي ظاهر في الفلتر.': 'Printing shows whatever the filter shows.',
  'ورقة اليوم بتتطبع من حساب المساعد أو المدير.': 'The daily sheet prints from an assistant or manager account.',
  'قائمة المركب بتتطبع من حساب المساعد أو المدير.': 'The boat list prints from an assistant or manager account.',
  'الإقرار الطبي بيتطبع من حساب المساعد أو المدير.': 'The medical waiver prints from an assistant or manager account.',
  'ورقة اليوم فيها ٤ مراكب في الورقة، ولو أكتر من ٤ بيطلع ورقة تانية.': 'The daily sheet holds four boats; more than four prints another sheet.',
  'البيك أب والمراكب والدفع، أربع مراكب في الورقة.': 'Pick-up, boats and payment; four boats per sheet.',
  '٢٠ سطر، والأعمدة S1 / S2 / S3 والتوقيع بيتعلموا بالقلم.': '20 rows; S1 / S2 / S3 and the signature are ticked by hand.',
  '١ ضيف على الرحلة دي. التيكات والتوقيع بيتعلموا بالقلم على الورق، والتطبيق بيسجل بس إن الورقة اتطبعت.': 'One guest on this trip. Tickets and signatures are ticked on paper; the app only records that the sheet was printed.',
  'إشعار CDWS': 'CDWS notice',
  'إشعار CDWS للنص': 'CDWS text notice',
  'إشعار الرحلة اليومي (CDWS)': 'Daily trip notice (CDWS)',
  'إنت اللي بتبعت الإشعار وتختمه. التطبيق بيكتب النص بس ومش بيبعت حاجة ولا بيسجل إنه اتبعت.': 'You send and stamp the notice. The app only writes the text; it sends nothing and records nothing.',
  'إعداد الرحلة': 'Trip setup',
  'البيانات دي بتتطبع في هيدر SW-BL-01 و SW-RF-01. بتتحفظ للتاريخ والمركب والرحلة دول.': 'These go in the header of SW-BL-01 and SW-RF-01, saved for this date, boat and trip.',
  'البيك أب': 'Pick-up',
  'ملاحظات': 'Notes',
  'واتساب السائح': 'Guest WhatsApp',
  'وقت الرحلة': 'Trip time',
  'بيانات الغوص (ملف الضيف — CDWS)': 'Dive details (guest file — CDWS)',
  'مستوى الشهادة': 'Certification level',
  'جهة الإصدار': 'Certifying body',
  'عدد الغطسات': 'Logged dives',
  'عدد الغطسات المسجلة': 'Logged dives',
  'السنوركل بس مش محتاج شهادة، فالحقول دي بتتقفل لو اخترت سنوركل.': 'Snorkelling needs no certificate, so these close when you pick snorkel.',
  'غوص': 'Dive',
  'سنوركل': 'Snorkel',
  'الرقم السري (٤ أرقام أو أكتر)': 'PIN (4 digits or more)',
  'رقم سري للمدير (٤ أرقام أو أكتر)': 'Manager PIN (4 digits or more)',
  'رقم سري جديد': 'New PIN',
  'الرقم السري بيتحفظ مشفّر ومش بيظهر تاني. لو نسيه، اعمله رقم جديد من فوق.': 'The PIN is stored encrypted and never shown again. If it is forgotten, set a new one above.',
  'اختار اسمك واكتب الرقم السري': 'Pick your name and enter the PIN',
  'المدير نسي الرقم السري؟': 'Manager forgot the PIN?',
  'أول تشغيل على هذا الجهاز. اعمل حساب المدير الأول.': 'First run on this device. Create the manager account.',
  'جهاز جديد؟ ادخل كود السنتر': 'New device? Enter the centre code',
  'عندي كود السنتر — جهاز تاني': 'I have the centre code — another device',
  'كود فتح البيانات على جهاز تاني': 'Code to open the data on another device',
  'انسخ الكود': 'Copy the code',
  'انسخ كود السنتر': 'Copy the centre code',
  'انسخ كود استرجاع المدير': 'Copy the manager recovery code',
  'الأكواد بتاعتك': 'Your codes',
  'كود السنتر بيفتح نفس البيانات على تليفون تاني. كود استرجاع المدير هو اللي بيرجّع حساب المدير لو نسي الرقم السري — محدش غيرك يعرفه.': 'The centre code opens the same data on another phone. The manager recovery code brings the manager account back if the PIN is lost; nobody else knows it.',
  'التليفون': 'Phone',
  'رقم التليفون (يظهر على التكت)': 'Phone number (shown on the ticket)',
  'بادئة السريل': 'Serial prefix',
  'لوجو السنتر (اختياري — بيظهر على التكت)': 'Centre logo (optional — shown on the ticket)',
  'لوجو السنتر (صورة — بتظهر على التكت)': 'Centre logo (image — shown on the ticket)',
  'عنوان المزامنة (URL)': 'Sync address (URL)',
  'مزامنة دلوقتي': 'Sync now',
  'متزامن': 'Synced',
  'نسخة احتياطية': 'Backup',
  'مستخدم 18.4 ميجا من 10258 ميجا': 'Using 18.4 MB of 10258 MB',
  'إدارة الحسابات': 'Manage staff',
  'القوائم (فنادق / مراكب / رحلات)': 'Lists (hotels / boats / trips)',
  'البائع بيختار من القوايم دي بس ومش بيضيف فيها. لو وقفت حاجة، بتختفي من الاختيار وكل التكتات القديمة بتفضل زي ما هي.': 'A seller picks from these lists and cannot add to them. Stopping an item hides it from the picker; old tickets stay as they are.',
  'البائع الموقوف حجوزاته وتكاته بتفضل زي ما هي وبيفضل في تقارير الشهور اللي اشتغل فيها. الاسم بيتحرر، فتقدر تعمل بائع جديد بنفس الاسم.': 'A stopped seller keeps his bookings and tickets and stays in the months he worked. The name is freed, so a new seller can take it.',
  'حساب المدير للقراءة فقط في الحجوزات: مفيش تعديل ولا حذف.': 'The manager reads bookings only: no editing, no deleting.',
  'لوحة المدير': 'Manager panel',
  'تقارير البائعين': 'Seller reports',
  'تقرير مبيعات': 'Sales report',
  'تصدير Excel': 'Excel export',
  'نزّل الملف': 'Download the file',
  'الملف فيه حجوزاتك إنت بس.': 'The file holds your own bookings only.',
  'كل عملة لوحدها: عمود للعملة، والإجمالي بيتحسب لكل عملة على سطر. مفيش جمع بين العملات في أي خانة.': 'Each currency on its own: a currency column and a total per currency. No two currencies are ever added together.',
  'ورقة لكل بائع زيادة عن ورقة الحجوزات': 'One sheet per seller in addition to the bookings sheet',
  'من': 'From',
  'إلى': 'To',
  'شهري': 'Monthly',
  'الرحلة كاملة: مسح ← رحلة ← تكت ← ورقتين': 'The whole trip: scan → trip → ticket → two sheets',
  'في النسخة الحقيقية: إرسال واتساب وطباعة A4 وتصدير PDF': 'In the real app: WhatsApp send, A4 print and PDF export',
  'حجز من غير باسور: اكتب الاسم زي ما السائح قاله. تقدر تضيف الباسور بعدين من شاشة الحجز، والورق هيوضح إن الضيف ده مش متشيك على الباسور.': 'Booking without a passport: type the name as the guest said it. The passport can be added later from the booking screen, and the paper will say this guest was not checked.',
  'الضيف ده محجوز من غير باسور — الاسم مكتوب بالإيد. الباسور مش متشيك.': 'This guest is booked without a passport; the name was typed. The passport was not checked.',
  'القراءة بتتسجل أول ما البائع يحفظ التكت.': 'The read is recorded the moment the seller saves the ticket.',
  'القراءة كتبتها بنفسك — راجع الأرقام قبل ما تكمّل.': 'You typed this yourself — check the numbers before going on.',
  'القراءة من سطرين الـ MRZ': 'Reading the two MRZ lines',
  'القراءة من سطرين الـ MRZ اللي تحت في صفحة الباسور. لو خانة طلعت غلط، التطبيق بيقولك أنهي واحدة ويخليك تكتبها.': 'The two MRZ lines at the bottom of the passport page. If a field is wrong the app tells you which one and lets you type it.',
  'السطرين اللي تحت في صفحة الباسور، 44 حرف كل سطر. التطبيق هيتحقق من الأرقام.': 'The two lines at the bottom of the passport page, 44 characters each. The app checks the digits.',
  'وجّه الباسور داخل الإطار': 'Hold the passport inside the frame',
  'القراءة من سطرين الـ MRZ': 'Reading from the two MRZ lines',
  'وجّه الكاميرا على الـ QR اللي على تكت الضيف. البحث على الجهاز نفسه، فمش محتاج نت.': "Point the camera at the QR on the guest's ticket. The search is on the device, so no network is needed.",
  'راجعت الاسم والدولة والنوع على صورة الباسور (دول مش محميين برقم تحقق)': 'I checked the name, country and sex against the passport photo (they carry no check digit)',
  'لسه فيه حاجات ناقصة': 'Something is still missing',
  'ناقص': 'missing',
  'الأكواد': 'Codes',
  'ركوب المركب': 'Boarding',
  'الأوراق': 'Papers',
  'التيكات': 'Tickets',
  'مطابق': 'Match',
  'عدد': 'Count',
  'تمام': 'OK',
  'السعر بيتعبّى في الحجز': 'The price is typed at booking',
  'سعر الرحلة (بيتعبّى في الحجز)': 'Trip price (typed at booking)',
  'فاضي = السعر كامل': 'Empty = the full price',
  'أكتر من غرفة: 112, 114': 'More than one room: 112, 114',
  'Inf (أطفال رضع)': 'Inf (infants)',
  'Pax (بالغين)': 'Pax (adults)',
  'Pax / Inf': 'Pax / Inf',
  'AM / PM': 'AM / PM',
  'اسمك': 'Your name',
  '— اختار —': '— choose —',
  '—': '—',
  'كود السنتر': 'Centre code',
  'نسخ': 'Copy',
  'السنتر': 'Centre',
  'مفيش نت': 'No network',
  'جدول الرحلات': 'Schedule',
  'الوقت': 'Time',
  'أقصى عدد': 'Max pax',
  'أضف للجدول': 'Add to the schedule',
  'برايفت — المركب كله لرحلة واحدة': 'Private — the whole boat for one trip',
  'برايفت — المركب كله للضيوف دول': 'Private — the whole boat for these guests',
  'برايفت': 'Private',
  'النهارده': 'Today',
  'مفيش رحلات مجدولة في اليوم ده': 'No trips scheduled for this day',
  'حجوزات': 'bookings',
  'مفيش حجوزات': 'no bookings',
  '＋ ضيف': '+ Guest',
  'حذف': 'Delete',
  'اختار المركب والرحلة': 'Choose the boat and the trip',

  'الرحلات النهاردة': "Today's trips",
  'إيراد EUR': 'Revenue EUR',
  'إيراد USD': 'Revenue USD',
  'إيراد EGP': 'Revenue EGP',
  'تعذر المزامنة': 'Sync failed',
  'تم': 'Done',
};

// Lines built with numbers or names inside them.
export const RULES = [
  [/^(\d+) حجز في ([\d/]+) · (\d+) مركب$/, '$1 bookings on $2 · $3 boats'],
  [/^(\d+) حجز في ([\d/]+)$/, '$1 bookings on $2'],
  [/^(\d+) حجز · الإجمالي (.*)$/, '$1 bookings · total $2'],
  [/^(\d+) حجز · (.*)$/, '$1 bookings · $2'],
  [/^1 حجز$/, '1 booking'],
  [/^(\d+) حجز$/, '$1 bookings'],
  [/^1 رحلة$/, '1 trip'],
  [/^2 رحلتين$/, '2 trips'],
  [/^(\d+) رحلة$/, '$1 trips'],
  [/^(\d+) رحلتين$/, '2 trips'],
  [/^(\d+) رحلات$/, '$1 trips'],
  [/^1 ضيف$/, '1 guest'],
  [/^2 ضيفين$/, '2 guests'],
  [/^(\d+) ضيف$/, '$1 guests'],
  [/^(\d+) ضيفين$/, '2 guests'],
  [/^(\d+) ضيوف$/, '$1 guests'],
  [/^1 يوم$/, '1 day'],
  [/^(\d+) يوم$/, '$1 days'],
  [/^(\d+) مللي ثانية$/, '$1 ms'],
  [/^(\d+) من (\d+)$/, '$1 of $2'],
  [/^(\d+) %$/, '$1 %'],
  [/^مستخدم (.*) من (.*)$/, 'Using $1 of $2'],
  [/^(\d+) (قراءة|قراءات)$/, '$1 reads'],
  [/^البائعين — (\S+) (\d+)$/, 'Sellers — $1 $2'],
  [/^إيراد ([A-Z]{3})$/, 'Revenue $1'],
  [/(.*) \(محذوف\)$/, '$1 (removed)'],
  [/· منها (\d+) من غير بائع$/, '· $1 without a seller'],
  [/^تحصيل ([A-Z]{3})$/, 'Collected $1'],
];

let lang = 'ar';

export function getLang() {
  return lang;
}

export function setLang(l, { apply = true } = {}) {
  lang = l === 'en' ? 'en' : 'ar';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  if (apply) applyLang();
}

export function t(ar) {
  if (lang !== 'en') return ar;
  return DICT[ar] || ar;
}

// Walk what is on the screen and put the English in place of the Arabic. Only a
// text node that is exactly a known string is touched, so a guest called أحمد
// stays أحمد and a trip name is never rewritten.
export function applyLang(root) {
  const area = root || document.body;
  if (lang !== 'en') return 0;
  let n = 0;
  const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const node of nodes) {
    const el = node.parentElement;
    if (!el || (el.closest && el.closest('#print-area'))) continue;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    const raw = node.nodeValue;
    const key = raw.trim();
    if (!key) continue;
    let out = DICT[key];
    if (out == null) {
      for (const [re, rep] of RULES) {
        if (re.test(key)) {
          out = key.replace(re, rep);
          break;
        }
      }
    }
    if (out != null) out = out.replace(/ميجا/g, 'MB');
    if (out != null && out !== key) {
      node.nodeValue = raw.replace(key, out);
      n++;
    }
  }
  for (const el of area.querySelectorAll('[placeholder],[aria-label],[title]')) {
    if (el.closest && el.closest('#print-area')) continue;
    for (const attr of ['placeholder', 'aria-label', 'title']) {
      const v = el.getAttribute(attr);
      if (!v) continue;
      const key = v.trim();
      const out = DICT[key];
      if (out && out !== key) {
        el.setAttribute(attr, out);
        n++;
      }
    }
  }
  return n;
}

// The screens redraw themselves constantly; this keeps the English in place
// without every screen having to remember to ask.
let watching = false;
export function watchLang() {
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  const mo = new MutationObserver(() => {
    if (lang !== 'en') return;
    applyLang();
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
}
