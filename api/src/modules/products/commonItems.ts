// Items that almost every kiryana shop sells. Used to:
//   1. give a new item a picture and a category when its name is one of these (in any language);
//   2. offer a starting list to a new shop. It never contains prices: only the owner knows them.
// Names are in the order of LANGUAGES (ur, pa, ps, sd, skr, en).
// Punjabi, Pashto, Sindhi and Saraiki names need checking by a native speaker.
import { normalizeName } from '../../platform/text';

export const CATEGORIES = ['vegetables', 'staples', 'dairy', 'spices', 'cleaning', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
/** Pictures in web/public/products (MIT licence, see CREDITS.txt there). */
export const PICTURES = ['beans', 'bread', 'butter', 'chilli', 'cookie', 'egg', 'flour', 'milk', 'oil', 'onion', 'potato', 'rice', 'salt', 'shampoo', 'soap', 'tea', 'tomato'] as const;

type Unit = 'piece' | 'packet' | 'kg' | 'litre' | 'dozen' | 'bottle';
export interface CommonItem { key: string; names: readonly string[]; category: Category; unit: Unit; image?: (typeof PICTURES)[number] }
const item = (key: string, category: Category, unit: Unit, image: CommonItem['image'] | undefined, ...names: string[]): CommonItem => ({ key, category, unit, image, names });

export const COMMON_ITEMS: CommonItem[] = [
  item('potato', 'vegetables', 'kg', 'potato', 'آلو', 'آلو', 'الو', 'پٽاٽا', 'آلو', 'Potato'),
  item('onion', 'vegetables', 'kg', 'onion', 'پیاز', 'گنڈا', 'پیاز', 'بصر', 'وسل', 'Onion'),
  item('tomato', 'vegetables', 'kg', 'tomato', 'ٹماٹر', 'ٹماٹر', 'رومیان', 'ٽماٽا', 'ٹماٹر', 'Tomato'),
  item('flour', 'staples', 'kg', 'flour', 'آٹا', 'آٹا', 'اوړه', 'اٽو', 'اٹا', 'Flour'),
  item('rice', 'staples', 'kg', 'rice', 'چاول', 'چول', 'وریژې', 'چانور', 'چاول', 'Rice'),
  item('beans', 'staples', 'kg', 'beans', 'لوبیا', 'لوبیا', 'لوبیا', 'لوبيا', 'لوبیا', 'Beans'),
  item('lentils', 'staples', 'kg', undefined, 'دال', 'دال', 'دال', 'دال', 'ݙال', 'Lentils'),
  item('sugar', 'staples', 'kg', undefined, 'چینی', 'کھنڈ', 'بوره', 'کنڊ', 'کھنڈ', 'Sugar'),
  item('oil', 'staples', 'litre', 'oil', 'تیل', 'تیل', 'غوړي', 'تيل', 'تیل', 'Cooking oil'),
  item('milk', 'dairy', 'litre', 'milk', 'دودھ', 'دُدھ', 'شیدې', 'کير', 'کھیر', 'Milk'),
  item('egg', 'dairy', 'piece', 'egg', 'انڈے', 'آنڈے', 'هګۍ', 'آنا', 'آنے', 'Eggs'),
  item('yogurt', 'dairy', 'kg', undefined, 'دہی', 'دہی', 'مستې', 'ڏهي', 'ݙہی', 'Yogurt'),
  item('butter', 'dairy', 'packet', 'butter', 'مکھن', 'مکھن', 'کوچ', 'مکڻ', 'مکھݨ', 'Butter'),
  item('salt', 'spices', 'packet', 'salt', 'نمک', 'لون', 'مالګه', 'لوڻ', 'لوݨ', 'Salt'),
  item('chilli', 'spices', 'packet', 'chilli', 'مرچ', 'مرچ', 'مرچ', 'مرچ', 'مرچ', 'Chilli'),
  item('turmeric', 'spices', 'packet', undefined, 'ہلدی', 'ہلدی', 'کورکمن', 'هيڊ', 'ہلدی', 'Turmeric'),
  item('soap', 'cleaning', 'piece', 'soap', 'صابن', 'صابن', 'صابون', 'صابڻ', 'صابݨ', 'Soap'),
  item('shampoo', 'cleaning', 'piece', 'shampoo', 'شیمپو', 'شیمپو', 'شامپو', 'شيمپو', 'شیمپو', 'Shampoo'),
  item('detergent', 'cleaning', 'packet', undefined, 'سرف', 'سرف', 'سرف', 'سرف', 'سرف', 'Washing powder'),
  item('tea', 'other', 'packet', 'tea', 'چائے پتی', 'چاہ پتی', 'چای', 'چانهه پتي', 'چاہ پتی', 'Tea'),
  item('bread', 'other', 'piece', 'bread', 'ڈبل روٹی', 'ڈبل روٹی', 'ډبل ډوډۍ', 'ڊبل روٽي', 'ڈبل روٹی', 'Bread'),
  item('biscuit', 'other', 'packet', 'cookie', 'بسکٹ', 'بسکٹ', 'بسکټ', 'بسڪيٽ', 'بسکٹ', 'Biscuit'),
];

// Other everyday words for the same things.
const ALSO: Record<string, string> = { چائے: 'tea', دودہ: 'milk', انڈا: 'egg', egg: 'egg', milk: 'milk', oil: 'oil', گھی: 'oil', biscuits: 'biscuit', cookie: 'biscuit', سرخ: 'chilli',
  potatoes: 'potato', onions: 'onion', tomatoes: 'tomato', bean: 'beans', lentil: 'lentils', daal: 'lentils', atta: 'flour', yoghurt: 'yogurt', chillies: 'chilli', soaps: 'soap', breads: 'bread', detergent: 'detergent', surf: 'detergent' };
const byName = new Map<string, CommonItem>();
for (const i of COMMON_ITEMS) for (const n of i.names) byName.set(normalizeName(n), i);
for (const [word, key] of Object.entries(ALSO)) byName.set(normalizeName(word), COMMON_ITEMS.find((i) => i.key === key)!);

/** "تازہ دودھ" and "Milk 1 litre" are both milk: the whole name first, then each run of two words, then each word. */
export function commonItemFor(name: string): CommonItem | undefined {
  const words = normalizeName(name).split(' ');
  const tries = [words.join(' '), ...words.slice(1).map((w, i) => `${words[i]} ${w}`), ...words];
  return tries.map((x) => byName.get(x)).find(Boolean);
}
