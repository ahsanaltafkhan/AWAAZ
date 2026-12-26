// "Yes" or "no" to a confirmation, in the six languages. No AI decides this: only these words count,
// and a sentence with any other word in it is "unclear", so the owner is asked again.
const list = (s: string) => s.split(/\s+/);
//                      Urdu, Punjabi and Saraiki                                   Pashto                  Sindhi             English
const YES = new Set(list('ہاں ہا جیا آہو ہاؤ بالکل درست اوکے yes                       هو                       ها هائو             yeah yep sure'));
const NO = new Set(list('نہیں نہ نئیں نا مت کائنی رہنے رہن منسوخ کینسل no                  نه مه لغوه               نه نہ ڪونه رد          nope cancel dont'));
// Words that may stand next to a yes or no without changing it: "جی ہاں لکھ دو", "ٹھیک ہے", "نہیں رہنے دو".
const WITH = new Set(list('جی جي لکھ لکھو لکھیں لکھ لیں کر کرو کریں دو دیں دیو دیں ݙیو ٹھیک ٺيڪ ہے اے یہ ایہہ وليکه ولیکه سمه ده دی لکو ڪر ڪريو ڏيو آهي کړه بس please it do thats is ok okay right write save'));
const PHRASES_YES = ['ٹھیک ہے', 'ٹھیک اے', 'ٺيڪ آهي', 'سمه ده', 'سم دی', 'صحیح ہے', 'لکھ دو', 'لکھ دیو', 'لکھ ݙیو', 'ok', 'okay', 'thats right', 'do it', 'write it', 'save it'];

export function yesOrNo(text: string): 'yes' | 'no' | 'unclear' {
  const said = text.normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '').replace(/(?<=[a-z])['’](?=[a-z])/g, '').replace(/[.,!?؟۔،'"”“]/g, ' ').replace(/\s+/g, ' ').trim();
  const words = said.split(' ');
  const yes = words.some((w) => YES.has(w)) || PHRASES_YES.includes(said), no = words.some((w) => NO.has(w));
  if (yes === no) return 'unclear';   // neither, or both
  if (!words.every((w) => YES.has(w) || NO.has(w) || WITH.has(w) || PHRASES_YES.some((p) => p.split(' ').includes(w)))) return 'unclear';   // "yes, but five eggs"
  return yes ? 'yes' : 'no';
}
