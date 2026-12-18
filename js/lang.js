// Arabic and English. Arabic is the app's first language and the source of
// every string; this file holds the English for each one, plus a handful of
// patterns for the lines that are built with numbers in them.
//
// German is not an app language: it lives on the printed paper (the boat list's
// column labels, the Bootsliste heading) because that paper is read by the boat
// master and the port. Nothing here touches a print template.

export const DICT = {
  'اختار': 'Choose',
  'الحساب مقفول مؤقتًا': 'Account locked for now',
  'جرّب بعد': 'Try again in',
  'دقيقة': 'min',
  'محاولات فاضلة': 'tries left',
  'محاولة واحدة فاضلة': 'one try left',
  'دقايق': 'min',
  'فك القفل': 'Clear the lock',
  'اتفك القفل': 'Lock cleared',
  'التكت ده مش بتاعك — بيتفتح لصاحبه أو للمدير بس': 'This ticket is not yours. Only its seller or the manager can open it',
  'إيراد رحلات النهاردة': "Today's trips",
  'تحصيل النهاردة': 'Collected today',
  'منها باقي تكتات قديمة': 'includes older balances',
  'تحصيل': 'Collect',
  'الباقي على التكت': 'Still owed on this ticket',
  'السعر': 'Price',
  'المدفوع': 'Paid',
  'المبلغ المحصّل': 'Amount collected',
  'سجّل التحصيل': 'Record the collection',
  'رجوع': 'Back',
  'اكتب مبلغ أكبر من صفر': 'Enter an amount above zero',
  'المبلغ أكبر من الباقي': 'That is more than the balance',
  'اتسجل التحصيل': 'Collection recorded',
  'تاريخ التكت': 'Ticket history',
  'مفيش تغييرات على التكت ده': 'No changes on this ticket',
  'باقي فلوس': 'Money still owed',
  'الباقي': 'Balance',
  'مفيش حد عليه باقي': 'Nobody owes anything',
  'دوّر على تكت': 'Find a ticket',
  'الاسم أو رقم الباسبور': 'Name or passport number',
  'بيدوّر في كل التكتات، مش في حجوزات النهارده بس': 'Searches every ticket, not only today',
  'مفيش تكت بالاسم ده': 'No ticket by that name',
  'اختار من جهات الاتصال': 'Pick from contacts',
  'اختار رقم من جهات الاتصال': 'Pick a number from contacts',
  'مقدرتش أفتح جهات الاتصال': 'Could not open contacts',
  'التكت ده فات — الإلغاء مقفول': 'This ticket has passed. Cancellation is closed',
  'الإضافة دي للمدير بس': 'Only the manager can add this',
  'مسح الاختيار': 'Clear the choice',
  'ضيف جديد': 'Add a new one',
  'اكتب الاسم الأول': 'Type the name first',
  'مفيش حاجة بالاسم ده': 'Nothing by that name',
  'إلغاء': 'Cancel',
  'دوّر بالاسم — عربي أو إنجليزي': 'Search by name, Arabic or English',
  'لسه متحجزش': 'not used yet',
  'مرحبا، اختار حسابك': 'Welcome, choose your account',
  'اكتب الرمز (٤ أرقام)': 'Enter your PIN (4 digits)',
  'دخول': 'Sign in',
  'سيبت صف فاضي — مش محسوب في عدد الضيوف': 'You left a guest row empty. It is not counted as a guest.',
  'مبيعاتي الشهرية': 'My monthly sales',
  'رحلاتي': 'My trips',
  'حجوزاتك إنت بس، والملغي مش محسوب.': 'Your own bookings only. Cancelled ones are not counted.',
  'مدفوع': 'Paid',
  'ناقص': 'Part paid',
  'كبير': 'Adult',
  'كبير ولا طفل': 'Adult or child',
  'دوس على الاسم لو هو طفل أو كبير.': 'Tap a name to mark that guest as a child or an adult.',
  'الترتيب': 'Ranking',
  'الفنادق بعدد الضيوف': 'Hotels by guests',
  'الرحلات بعدد الحجوزات': 'Trips by bookings',
  'فنادق': 'hotels',
  'الحجوزات اللي رحلتها في الشهر ده، والملغي مش محسوب.': 'Bookings whose trip is in this month. Cancelled ones are not counted.',
  'مفيش حجوزات في الشهر ده': 'No bookings this month',
  'قراءة بس — الأرقام من الحجوزات نفسها.': 'Read only. The figures come from the bookings themselves.',
  'الفئة': 'Category',
  'أسعار الرحلة': 'Trip prices',
  'اختار الرحلة الأول': 'Pick the trip first',
  'طفل': 'Child',
  'السعر لـ': 'Price for',
  'الشهر': 'Month',
  'الشهر ده': 'this month',
  'السجل': 'Log',
  'كل تعديل أو حذف، مين عمله وامتى. الأحدث فوق.': 'Every change and delete: who did it and when. Newest first.',
  'مفيش حاجة اتسجلت لسه': 'Nothing recorded yet',
  'المجموع': 'Total',
  'حصّل': 'Collected',
  'تقرير البائعين': 'Sellers report',
  'لكل بائع': 'Per seller',
  'بالتاريخ اللي اتعمل فيه الحجز. الحجز الملغي مش محسوب في الفلوس.': 'By the date the booking was taken. A cancelled booking is not counted in the money.',
  'قراءة بس — مفيش حجز بيتغير من هنا.': 'Read only. No booking changes from here.',
  'نزّل نسخة': 'Download a backup',
  'رجّع من ملف': 'Restore from a file',
  'النسخة فيها كل حاجة: الحجوزات والحسابات والقوايم. خليها في مكان أمين — فيها كود فتح البيانات.': 'The file holds everything: bookings, accounts and lists. Keep it somewhere safe, it contains the code that opens the data.',
  'الرئيسية': 'Home',
  'نسي الباسورد؟': 'Forgot password?',
  'الإيرادات': 'Revenue',
  'الإجمالي باليورو': 'Total in EUR',
  'الإجمالي باليورو (محوّل)': 'Total in EUR (converted)',
  'اضغط للتفصيل': 'Tap for the breakdown',
  'كل عملة لوحدها: مفيش جمع بين عملتين، ومفيش تحويل.': 'Each currency on its own: no two currencies are added together, and nothing is converted.',
  'سعر التحويل بتاريخ': 'Rate of',
  'مركب': 'Boat',
  'غرفة': 'Room',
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
  'جودة قراءة الباسبورات': 'Passport read quality',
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
  'اسم / باسبور / سريل': 'Name / passport / serial',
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
  'الباسبور': 'Passport',
  'رقم الباسبور': 'Passport number',
  'انتهاء الباسبور': 'Passport expiry',
  'ينتهي في': 'Expires',
  'بيانات الباسبور': 'Passport details',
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
  'رجوع للباسبور': 'Back to passport',
  'خروج': 'Sign out',
  'تمام، كمّل': 'OK, continue',
  'صورة تانية': 'Another photo',
  'من صورة': 'From a photo',
  '⌨ اكتب السطرين': '⌨ Type the two lines',
  'اكتب سطرين الـ MRZ': 'Type the two MRZ lines',
  'تصوير الباسبور': 'Photograph the passport',
  'افتح الكاميرا': 'Open the camera',
  'مسح': 'Scan',
  'مسح باسبور': 'Scan passport',
  'مسح باسبور وحجز جديد': 'Scan passport and book',
  'مسح QR للصعود': 'QR scan for boarding',
  'مسح QR عند الصعود': 'QR scan at boarding',
  'صعدوا': 'Boarded',
  'مطابق': 'Match',
  'تحقق': 'Check',
  'مش معاه باسبور': 'No passport',
  'أضف الباسبور دلوقتي': 'Add the passport now',
  'التالي: الرحلة': 'Next: the trip',
  'إنشاء التكت': 'Create ticket',
  'إرسال صورة التكت': 'Send the ticket image',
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
  'إنت اللي بتبعت الإشعار وتختمه. التطبيق بيكتب النص وبيعمل ملف Excel بس، ومش بيبعت حاجة ولا بيسجل إنه اتبعت.': 'You send and stamp the notice. The app only writes the text and makes the Excel file; it sends nothing and records nothing.',
  'ملف Excel': 'Excel file',
  'انسخ النص': 'Copy text',
  'اتفتح ملف Excel — ابعته من هناك': 'Excel file opened — send it from there',
  'ملف Excel نزل على الموبايل': 'Excel file saved to the phone',
  'مقدرتش أجهز ملف Excel': "Couldn't build the Excel file",
  'إعداد الرحلة': 'Trip setup',
  'البيانات دي بتتطبع في هيدر SW-BL-01. بتتحفظ للتاريخ والمركب والرحلة دول.': 'These go in the header of SW-BL-01, saved for this date, boat and trip.',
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
  'حجز من غير باسبور: اكتب الاسم زي ما السائح قاله. تقدر تضيف الباسبور بعدين من شاشة الحجز، والورق هيوضح إن الضيف ده مش متشيك على الباسبور.': 'Booking without a passport: type the name as the guest said it. The passport can be added later from the booking screen, and the paper will say this guest was not checked.',
  'الضيف ده محجوز من غير باسبور — الاسم مكتوب بالإيد. الباسبور مش متشيك.': 'This guest is booked without a passport; the name was typed. The passport was not checked.',
  'القراءة بتتسجل أول ما البائع يحفظ التكت.': 'The read is recorded the moment the seller saves the ticket.',
  'القراءة كتبتها بنفسك — راجع الأرقام قبل ما تكمّل.': 'You typed this yourself — check the numbers before going on.',
  'كتبتها بنفسك': 'typed by you',
  'من الكاميرا': 'the camera',
  'من صورة': 'a photo',
  'القراءة من سطرين الـ MRZ': 'Reading the two MRZ lines',
  'القراءة من سطرين الـ MRZ اللي تحت في صفحة الباسبور. لو خانة طلعت غلط، التطبيق بيقولك أنهي واحدة ويخليك تكتبها.': 'The two MRZ lines at the bottom of the passport page. If a field is wrong the app tells you which one and lets you type it.',
  'السطرين اللي تحت في صفحة الباسبور، 44 حرف كل سطر. التطبيق هيتحقق من الأرقام.': 'The two lines at the bottom of the passport page, 44 characters each. The app checks the digits.',
  'وجّه الباسبور داخل الإطار': 'Hold the passport inside the frame',
  'القراءة من سطرين الـ MRZ': 'Reading from the two MRZ lines',
  'وجّه الكاميرا على الـ QR اللي على تكت الضيف. البحث على الجهاز نفسه، فمش محتاج نت.': "Point the camera at the QR on the guest's ticket. The search is on the device, so no network is needed.",
  'راجعت الاسم والدولة والنوع على صورة الباسبور (دول مش محميين برقم تحقق)': 'I checked the name, country and sex against the passport photo (they carry no check digit)',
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
  '＋ ضيف': '+ Guest',
  'حذف': 'Delete',
  'اختار المركب والرحلة': 'Choose the boat and the trip',

  'الرحلات النهاردة': "Today's trips",
  'إيراد EUR': 'Revenue EUR',
  'إيراد USD': 'Revenue USD',
  'إيراد EGP': 'Revenue EGP',
  'تعذر المزامنة': 'Sync failed',
  'تم': 'Done',
  "اتحدّث التطبيق — اضغط لإعادة التحميل": "App updated — tap to reload",
  "لغة التطبيق": "App language",
  "رقم واتساب المدير": "Manager's WhatsApp",
  "رحلة": "Trip",
  "امسح": "Remove",
  "EGP ج.م": "EGP",
  "موقع ١": "Site 1",
  "موقع ٢": "Site 2",
  "موقع ٣": "Site 3",
  "SW-BL-01 — قائمة المركب · A4 عرضي": "SW-BL-01 — Boat list · A4 landscape",
  "ورقة اليوم بتطلع A4 طولي، وفيها ٤ مراكب في الورقة ولو أكتر من ٤ بيطلع ورقة تانية.": "The day sheet prints A4 portrait, four boats to a sheet; more than four and a second sheet follows.",
  "قائمة المركب بتطلع A4 عرضي، ٢٠ سطر في الصفحة، ولو الضيوف أكتر بتكمّل في صفحة تانية.": "The boat list prints A4 landscape, twenty rows to a page; more guests and it continues on a second page.",
  "أو صورة من الجهاز": "or a photo from the device",
  "⌨ اكتب البيانات بالإيد": "⌨ Type the details by hand",
  "ابعت التكت": "Send the ticket",
  "ابعت التكت على واتساب العميل": "Send the ticket to the guest on WhatsApp",
  "أنثى": "Female",
  "غير محدد": "Unspecified",
  "ذكر": "Male",
  "عليه باقي": "Owes",
  "اللي مجاش": "No-shows",
  "اللي بيحجز ومبيجيش": "Booked and did not turn up",
  "مفيش حد مجاش": "Nobody has missed a trip",
  "الضيف مجاش": "Guest did not turn up",
  "مجاش": "No-show",
  "اتسجل إنه مجاش": "Marked as a no-show",
  "اتشال": "Removed",
  "سبب الإلغاء": "Cancellation reason",
  "تفاصيل (اختياري)": "Details (optional)",
  "ابعت الطلب للمدير": "Send the request to the manager",
  "رجوع": "Back",
  "السبب": "Reason",
  "مرض": "Sick",
  "الطقس": "Weather",
  "غيّر رأيه": "Changed his mind",
  "مشكلة فلوس": "Money problem",
  "مشكلة في الباسبور": "Passport problem",
  "سبب تاني": "Other reason",
  "الفندق اتشال من القايمة": "The hotel is off the list",
  "اللي جاي: رسالة العميل كاملة، جاهزة للإرسال": "Next: the full guest message, ready to send",
  "المتصفح منع فتح واتساب لوحده — اضغط الزر ده عشان يفتح.": "The browser blocked WhatsApp — tap this button to open it.",
  "اللي جاي: رسالة العميل بالإنجليزي": "Next: the customer message in English",
  "مفيش رقم واتساب للعميل على الحجز ده — زوّده من بيانات الحجز عشان الزر يشتغل.": "No WhatsApp number for this guest on the booking — add it in the booking details to enable the button.",
  "ضيوف / رضع": "Guests / Infants",
  "بدون باسبور": "no passport",
  "مفيش باسبور": "no passport",
  "تحت ١٨": "U18",
  "رحلة النهاردة": "Today's trips",
  "ضيف النهاردة": "Today's guests",
  "مفيش حجوزات النهاردة": "No bookings today",
  "مفيش حجوزات في اليوم ده لسه": "No bookings on this day yet",
  "مفيش حجوزات في اليوم ده لسه.": "No bookings on this day yet.",
  "اختار مركب فوق عشان تطبع قائمته وتسجّل بيانات الرحلة — الورقة بتطلع فاضية عادي.": "Pick a boat above to print its list and record the trip — the sheet prints blank just the same.",
  "شوف كل التواريخ": "See all dates",
  "الحجز مش موجود": "Booking not found",
  "حسابك": "Your account",
  "اكتب البيانات بالإيد": "Type the details by hand",
  "أسرع طريقة: الصق سطرين الـ MRZ اللي تحت في صفحة الباسبور — التطبيق يقرأ الاسم وتاريخ الميلاد والنوع والجنسية ورقم الباسبور من غير ما تكتبهم. السطرين 44 حرف كل سطر.": "Fastest way: paste the two MRZ lines from the passport page — the app reads the name, date of birth, sex, nationality and passport number without you typing them. Each line is 44 characters.",
  "اقرأ السطرين وكمّل": "Read the two lines and continue",
  "مش معايا الباسبور — كمّل بالاسم": "I don't have the passport — continue with the name",
  "اختار الدولة": "Country",
  "الجنس": "Sex",
  "اختار الفندق": "Choose the hotel",
  "الحقول دي هي نفسها اللي الباسبور بيملاها، وبتتطبع في قائمة المركب. مش إجبارية — سيبها فاضية لو الضيف مش عارف، والورق هيطلع فاضي في الخانة.": "These are the same fields the passport fills, and they print on the boat list. They are not required — leave them empty if the guest does not know, and the paper prints that box empty.",
  "من قايمة الفنادق — أو اكتب اسم مش موجود وبيتضاف للقايمة": "From the hotel list — or type a name that is not there and it is added to the list",
  "عدد الضيوف على التكت": "Guests on the ticket",
  "قائمة المركب ٢٠ سطر في الصفحة — لو الضيوف أكتر بتكمّل في صفحة تانية.": "The boat list takes twenty rows a page — more guests continue on a second page.",
  "أطفال رضع (Inf)": "Infants (Inf)",
  "الرضّع ليهم سطور على قائمة المركب، ومش بيغيّروا السعر.": "Infants get their own rows on the boat list and do not change the price.",
  "كود الدولة بيتحط لوحده من جنسية الباسبور — وتقدر تغيّره. الرقم نفسه هو اللي بيتحفظ.": "The country code is filled in from the passport nationality — you can change it. The number itself is what is saved.",
  "ملاحظات الضيف": "Guest notes",
  "ملاحظات (اختياري)": "Notes (optional)",
  "بتروح مع الحجز وبتظهر على كارت الضيف. مش بتتطبع على قائمة المركب.": "Travels with the booking and shows on the guest card. It is not printed on the boat list.",
  "الضيوف على التكت": "Guests on the ticket",
  "ضيف واحد على التكت. زوّد ضيف لو العيلة بتحجز مع بعض.": "One guest on the ticket. Add a guest if the family books together.",
  "رقم الباسبور (اختياري)": "Passport number (optional)",
  "التكت الواحد بياخد العيلة: سعر ومدفوع ومتبقي للعائلة مرة واحدة، وكل ضيف بيطلع في سطر لوحده على قائمة المركب.": "One ticket carries the family: one price, one paid amount and one balance for the family, and each guest gets their own row on the boat list.",
  "امسح المسودة وأبدأ من جديد": "Discard the draft and start again",
  "الإلغاء أو استرجاع الفلوس محتاج موافقة المدير.": "Cancelling or refunding needs the manager's approval.",
  "قبطان المركب": "Boat master",
  "مرشد ١": "Guide 1",
  "مرشد ٢": "Guide 2",
  "مرشد ٣": "Guide 3",
  "المصوّر": "Camera man",
  "اختياري": "optional",
  "ضيف أقل": "one guest less",
  "ضيف أكتر": "one guest more",
  "رضيع أقل": "one infant less",
  "رضيع أكتر": "one infant more",
  "كود الدولة": "country code",
  "أي حاجة الضيف قالها — عربي أو إنجليزي": "Anything the guest said — Arabic or English",
  "عربي أو إنجليزي": "Arabic or English",
  "بدون سعر": "no price",
  "بدون مواقع": "no sites",
  "مفيش حجوزات في اليوم ده": "No bookings on this day",
  "ضيف": "Guest",
  "ضيفين": "Guests",
  "رحلتين": "Trips",
  "ضيف لسه عليه فلوس": "guest still owes money",
  "حجز جديد": "New booking",
  "تقريري الشهري": "My monthly report",
  "لسه محصلش مزامنة على الجهاز ده — البيانات محفوظة هنا": "Not synced on this device yet — the data is saved here",
  "جرّب تاني": "Try again",
  "حجزين": "Bookings",
  "البيانات مش بتتزامن": "The data is not syncing",
  "رفع": "up",
  "تنزيل": "down",
  // The one bar that says a new version has landed. It is written from the
  // inline script in index.html, so it needs its English here with everything
  // else that is on a screen.
  "فيه نسخة جديدة من التطبيق — اضغط للتحديث": "A new version of the app is ready — tap to reload",
  "اتحدّث التطبيق — اضغط لإعادة التحميل": "The app has updated — tap to reload",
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
  [new RegExp("^ورقة اليوم — (.+)$"), "Day sheet — $1"],
  [new RegExp("^الضيوف \\((\\d+)\\)$"), "Guests ($1)"],
  [new RegExp("^الضيوف \\((\\d+)\\) — صعد (\\d+) من (\\d+)$"), "Guests ($1) — boarded $2 of $3"],
  [new RegExp("^مفيش حجوزات في (\\S+)$"), "No bookings on $1"],
  [new RegExp("^رضيع (\\d+)$"), "Infant $1"],
  [new RegExp("^سعر واحد للعائلة: (.+?)\\. مسح ضيف مش بيغيّر السعر ولا المدفوع\\. قائمة المركب بتطلع سطر لكل ضيف — والإقرار الطبي بيتكتب ويتوقع على ورقة السنتر\\.$"), "One price for the family: $1. Removing a guest changes neither the price nor what was paid. The boat list prints a row per guest — the medical declaration is written and signed on the centre's paper."],
  [new RegExp("^بدون سعر · (.*)$"), "no price · $1"],
  [new RegExp("· بدون مواقع$"), "· no sites"],
  [new RegExp("· (\\d+) ضيف$"), "· $1 pax"],
  [new RegExp("^تسجيل الخروج من (.+)$"), "Sign out $1"],
  [new RegExp("^(رحلتين|رحلات|رحلة) النهاردة$"), "Trips today"],
  [new RegExp("^(ضيفين|ضيوف|ضيف) النهاردة$"), "Guests today"],
  [new RegExp("^متبقي للتحصيل (.+)$"), "Left to collect $1"],
  [new RegExp("^رحلات النهارده \\((\\d+)\\)$"), "Today's trips ($1)"],
  [new RegExp("^الإيرادات — (.+)$"), 'Revenue — $1'],
  [new RegExp("^القراءة (.+) — راجع الخانات قبل ما تكمّل\\.$"), "Check the fields, then go on."],
  [new RegExp("^مقروءش من الصورة: (.+) — اكتبها من الباسبور\\.$"), "Not read from the photo: $1 — type it from the passport."],
  [new RegExp("^محتاج (.+) قبل ما تكمّل$"), "Need $1 before you go on"],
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
  document.dispatchEvent(new CustomEvent('langchange', { detail: lang }));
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
// The ticket is English whatever the app language is, so the ticket card runs
// through this instead of applyLang: same table, no language check. Guest data
// is untouched because only strings the table knows are replaced.
export function applyEnglish(root) {
  const area = root || document.body;
  let n = 0;
  const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const node of nodes) {
    const el = node.parentElement;
    if (!el || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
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
    if (out != null && out !== key) {
      node.nodeValue = raw.replace(key, out);
      n++;
    }
  }
  for (const el of area.querySelectorAll('[title],[aria-label]')) {
    for (const attr of ['title', 'aria-label']) {
      const v = el.getAttribute(attr);
      if (!v) continue;
      const out = DICT[v.trim()];
      if (out && out !== v.trim()) el.setAttribute(attr, out);
    }
  }
  return n;
}

export function watchLang() {
  if (watching || typeof MutationObserver === 'undefined') return;
  watching = true;
  const mo = new MutationObserver(() => {
    if (lang !== 'en') return;
    applyLang();
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
}
