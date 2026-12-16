// Short native-script labels for the owner interface (1–2 words, always shown with an icon) and the
// customer portal. Strings were drafted by the development team (AI-assisted) and are listed for
// native-speaker review in the report. Missing keys fall back to Urdu, then English.
export const LANGS = ['ur', 'pa', 'ps', 'bal', 'sd', 'skr'] as const;
export type Lang = (typeof LANGS)[number];
export type UiLang = Lang | 'en';

export const LANG_INFO: Record<Lang, { native: string; english: string; voice: boolean }> = {
  ur: { native: 'اردو', english: 'Urdu', voice: true },
  pa: { native: 'پنجابی', english: 'Punjabi', voice: true },
  ps: { native: 'پښتو', english: 'Pashto', voice: true },
  bal: { native: 'بلوچی', english: 'Balochi', voice: true },
  sd: { native: 'سنڌي', english: 'Sindhi', voice: true },
  skr: { native: 'سرائیکی', english: 'Saraiki', voice: false },
};

const en = {
  appName: 'Awaaz Business', owner: 'Shop owner', customer: 'Customer',
  phone: 'Mobile number', sendCode: 'Send code', code: '6-digit code', verify: 'Continue', codeSent: 'Code sent. In development it is printed in the API console.',
  chooseLanguage: 'Choose language', sayBusinessName: 'Say your shop name', isThisRight: 'Is this right?', welcome: 'Welcome',
  tapToSpeak: 'Speak', listening: 'Listening…', uploading: 'Sending…', understanding: 'Understanding…', stop: 'Stop',
  youSaid: 'You said', confirm: 'Confirm', cancel: 'Cancel', tryAgain: 'Say again', chooseOne: 'Choose one', addNew: 'Add new',
  done: 'Done', failed: 'Not done', cancelled: 'Cancelled', expired: 'Time up', answered: 'Answer', rejected: "Can't do",
  awaiting: 'Check and confirm', partly: 'Partly done', expiresIn: 'Expires in',
  today: 'Today', sales: 'Sales', received: 'Received', dues: 'Dues', bills: 'bills', customers: 'Customers', history: 'Recent',
  home: 'Home', invoices: 'Bills', products: 'Stock', reports: 'Reports', settings: 'Settings', signOut: 'Sign out',
  nothingYet: 'Nothing yet', paid: 'Paid', partlyPaid: 'Part paid', unpaid: 'Unpaid', total: 'Total', balance: 'Left',
  micDenied: 'Microphone is blocked. Allow it in the browser.', voiceUnavailable: 'Voice is not available right now.',
  voiceNotSupported: 'Voice is not available yet in this language.', typeInstead: 'Type (testing)', send: 'Send',
  notifications: 'Notifications', payments: 'Payments', reminders: 'Reminders', newBill: 'New bill', paymentReceived: 'Payment recorded',
  reminder: 'Reminder', discount: 'Discount', from: 'from', markRead: 'Mark all read', live: 'Live',
  qty: 'Qty', price: 'Price', amount: 'Amount', customerLabel: 'Customer', productLabel: 'Item', question: 'Question',
  retry: 'Retry', offline: 'Server not reachable',
};
export type Key = keyof typeof en;

const ur: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دکاندار', customer: 'گاہک', phone: 'موبائل نمبر', sendCode: 'کوڈ بھیجیں', code: '6 ہندسوں کا کوڈ', verify: 'آگے',
  chooseLanguage: 'زبان چنیں', sayBusinessName: 'اپنی دکان کا نام بولیں', isThisRight: 'کیا یہ ٹھیک ہے؟', welcome: 'خوش آمدید',
  tapToSpeak: 'بولیں', listening: 'سن رہا ہے…', uploading: 'بھیج رہا ہے…', understanding: 'سمجھ رہا ہے…', stop: 'بس',
  youSaid: 'آپ نے کہا', confirm: 'ٹھیک ہے', cancel: 'منسوخ', tryAgain: 'دوبارہ بولیں', chooseOne: 'ایک چنیں', addNew: 'نیا بنائیں',
  done: 'ہو گیا', failed: 'نہیں ہو سکا', cancelled: 'منسوخ ہوا', expired: 'وقت ختم', answered: 'جواب', rejected: 'نہیں ہو سکتا',
  awaiting: 'دیکھ کر تصدیق کریں', partly: 'کچھ ہو گیا', expiresIn: 'باقی وقت',
  today: 'آج', sales: 'فروخت', received: 'وصول', dues: 'بقایا', bills: 'بل', customers: 'گاہک', history: 'حالیہ',
  home: 'گھر', invoices: 'بل', products: 'سامان', reports: 'رپورٹ', settings: 'ترتیبات', signOut: 'باہر نکلیں',
  nothingYet: 'ابھی کچھ نہیں', paid: 'ادا', partlyPaid: 'کچھ ادا', unpaid: 'باقی', total: 'کل', balance: 'باقی',
  micDenied: 'مائیک بند ہے۔ براؤزر میں اجازت دیں۔', voiceUnavailable: 'آواز کی سروس ابھی بند ہے۔', voiceNotSupported: 'اس زبان میں آواز ابھی دستیاب نہیں۔',
  qty: 'تعداد', price: 'قیمت', amount: 'رقم', customerLabel: 'گاہک', productLabel: 'چیز', question: 'سوال', retry: 'دوبارہ', offline: 'سرور سے رابطہ نہیں',
  live: 'لائیو',
};
const pa: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دکاندار', customer: 'گاہک', chooseLanguage: 'بولی چُنو', sayBusinessName: 'اپنی دکان دا ناں بولو',
  isThisRight: 'کیہ ایہہ ٹھیک اے؟', welcome: 'جی آیاں نوں', tapToSpeak: 'بولو', listening: 'سُن رہیا اے…', understanding: 'سمجھ رہیا اے…',
  youSaid: 'تُسیں آکھیا', confirm: 'ٹھیک اے', cancel: 'رہن دیو', tryAgain: 'فیر بولو', chooseOne: 'اِک چُنو', addNew: 'نواں بناؤ',
  done: 'ہو گیا', failed: 'نئیں ہویا', cancelled: 'رہن دِتا', expired: 'ویلا مُک گیا', today: 'اَج', sales: 'وِکری', dues: 'بقایا',
  history: 'پچھلے', home: 'گھر', invoices: 'بِل', products: 'سامان', signOut: 'باہر', nothingYet: 'حالے کُجھ نئیں', received: 'لبھے',
};
const ps: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دوکاندار', customer: 'پېرودونکی', chooseLanguage: 'ژبه وټاکئ', sayBusinessName: 'د خپل دوکان نوم ووایاست',
  isThisRight: 'آیا دا سم دی؟', welcome: 'ښه راغلاست', tapToSpeak: 'ووایاست', listening: 'اورم…', understanding: 'پوهېږم…',
  youSaid: 'تاسو وویل', confirm: 'سمه ده', cancel: 'لغوه', tryAgain: 'بیا ووایاست', chooseOne: 'یو وټاکئ', addNew: 'نوی جوړ کړئ',
  done: 'وشو', failed: 'ونشو', cancelled: 'لغوه شو', expired: 'وخت تېر شو', today: 'نن', sales: 'خرڅلاو', dues: 'پور',
  history: 'وروستي', home: 'کور', invoices: 'بلونه', products: 'توکي', customers: 'پېرودونکي', signOut: 'وتل', nothingYet: 'لا هېڅ نشته', received: 'ترلاسه',
};
const bal: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دکاندار', customer: 'گراک', chooseLanguage: 'زبان گچین کنیت', sayBusinessName: 'وتی دکانءِ نامءَ بگوشیت',
  isThisRight: 'اے راست اِنت؟', welcome: 'وش آتکے', tapToSpeak: 'بگوشیت', listening: 'گوش دارگا اِنت…', understanding: 'سرپد بیگا اِنت…',
  youSaid: 'شما گوشت', confirm: 'جوان اِنت', cancel: 'بِلیت', tryAgain: 'پدا بگوشیت', chooseOne: 'یکّے گچین کنیت', addNew: 'نوکیں',
  done: 'بوت', failed: 'نبوت', today: 'مرچی', sales: 'بها', dues: 'وام', home: 'لوگ', invoices: 'بِل', customers: 'گراک', products: 'سامان',
  history: 'پیسریگ', nothingYet: 'هچ نیست',
};
const sd: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دڪاندار', customer: 'گراهڪ', chooseLanguage: 'ٻولي چونڊيو', sayBusinessName: 'پنهنجي دڪان جو نالو ٻڌايو',
  isThisRight: 'ڇا هي صحيح آهي؟', welcome: 'ڀلي ڪري آيا', tapToSpeak: 'ڳالهايو', listening: 'ٻڌي رهيو آهي…', understanding: 'سمجهي رهيو آهي…',
  youSaid: 'توهان چيو', confirm: 'ٺيڪ آهي', cancel: 'رد ڪريو', tryAgain: 'ٻيهر ڳالهايو', chooseOne: 'هڪ چونڊيو', addNew: 'نئون ٺاهيو',
  done: 'ٿي ويو', failed: 'نه ٿيو', cancelled: 'رد ٿيو', expired: 'وقت پورو', today: 'اڄ', sales: 'وڪرو', dues: 'بقايا',
  history: 'تازا', home: 'گهر', invoices: 'بل', customers: 'گراهڪ', products: 'سامان', signOut: 'ٻاهر', nothingYet: 'اڃا ڪجهه ناهي', received: 'مليو',
};
const skr: Partial<Record<Key, string>> = {
  appName: 'آواز بزنس', owner: 'دکاندار', customer: 'گاہک', chooseLanguage: 'زبان چُݨو', sayBusinessName: 'اپݨی دکان دا ناں الاوو',
  isThisRight: 'کیا ایہ ٹھیک ہے؟', welcome: 'جی آیاں کوں', tapToSpeak: 'الاوو', youSaid: 'تُساں آکھیا', confirm: 'ٹھیک ہے', cancel: 'رہݨ ݙیو',
  today: 'اڄ', sales: 'وِکری', dues: 'بقایا', home: 'گھر', invoices: 'بل', products: 'سامان', signOut: 'ٻاہر',
  voiceNotSupported: 'سرائیکی آواز ہݨ تئیں دستیاب کائنی۔ اُردو آواز ورتو۔',
};

const DICTS: Record<UiLang, Partial<Record<Key, string>>> = { en, ur, pa, ps, bal, sd, skr };

export function t(lang: UiLang | null | undefined, key: Key): string {
  const l = lang ?? 'ur';
  return DICTS[l]?.[key] ?? (l !== 'en' ? ur[key] : undefined) ?? en[key];
}
export const isRtl = (lang: UiLang | null | undefined) => lang !== 'en';

/** Short action names for the confirmation card, per language (fallback Urdu, then English). */
const ACTIONS: Record<string, Partial<Record<UiLang, string>>> = {
  'invoice.create': { en: 'New bill', ur: 'نیا بل', pa: 'نواں بِل', ps: 'نوی بل', bal: 'نوکیں بِل', sd: 'نئون بل', skr: 'نواں بل' },
  'payment.record': { en: 'Payment received', ur: 'رقم وصول', pa: 'پیسے لبھے', ps: 'پیسې ترلاسه', bal: 'زر رسِت', sd: 'رقم ملي', skr: 'پیسے ملے' },
  'invoice.discount': { en: 'Discount', ur: 'رعایت', pa: 'رعایت', ps: 'تخفیف', bal: 'رعایت', sd: 'رعايت', skr: 'رعایت' },
  'customer.create': { en: 'New customer', ur: 'نیا گاہک', pa: 'نواں گاہک', ps: 'نوی پېرودونکی', bal: 'نوکیں گراک', sd: 'نئون گراهڪ', skr: 'نواں گاہک' },
  'customer.update': { en: 'Update customer', ur: 'گاہک بدلیں' },
  'supplier.create': { en: 'New supplier', ur: 'نیا سپلائر' },
  'product.create': { en: 'New item', ur: 'نئی چیز' },
  'product.update': { en: 'Update item', ur: 'چیز بدلیں' },
  'stock.add': { en: 'Stock in', ur: 'سامان آیا', pa: 'سامان آیا', ps: 'توکي راغلل', sd: 'سامان آيو' },
  'stock.reduce': { en: 'Stock out', ur: 'سامان کم' },
  'stock.adjust': { en: 'Stock count', ur: 'سامان گنتی' },
  'purchase.record': { en: 'Purchase', ur: 'خریداری' },
  'expense.record': { en: 'Expense', ur: 'خرچہ', pa: 'خرچہ', ps: 'لګښت', sd: 'خرچ' },
  'reminder.send': { en: 'Reminder', ur: 'یاد دہانی', pa: 'یاد کرانا', ps: 'یادونه', sd: 'ياد ڏيارڻ' },
  'customer.search': { en: 'Find customer', ur: 'گاہک تلاش' },
  'supplier.search': { en: 'Find supplier', ur: 'سپلائر تلاش' },
  'product.search': { en: 'Find item', ur: 'سامان تلاش' },
  'invoice.search': { en: 'Find bills', ur: 'بل تلاش' },
  'invoice.get': { en: 'Show bill', ur: 'بل دکھائیں' },
  'report.daily_sales': { en: 'Sales report', ur: 'فروخت رپورٹ' },
  'report.pending_dues': { en: 'Dues report', ur: 'بقایا رپورٹ' },
  'report.best_customer': { en: 'Best customers', ur: 'بہترین گاہک' },
  'report.inventory': { en: 'Stock report', ur: 'سامان رپورٹ' },
  'report.daily_summary': { en: 'Day summary', ur: 'دن کا خلاصہ' },
};
export const actionName = (type: string, lang: UiLang | null | undefined) =>
  ACTIONS[type]?.[lang ?? 'ur'] ?? ACTIONS[type]?.ur ?? ACTIONS[type]?.en ?? type;

export const rs = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `Rs ${Math.round(n).toLocaleString('en-PK')}`);
