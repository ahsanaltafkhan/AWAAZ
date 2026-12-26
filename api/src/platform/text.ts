// Name normalisation used for matching what the owner said against stored names.
// Honorifics are dropped so "Mr. Ahmed", "Ahmed Sahib" and "ahmed bhai" all match "ahmed".
const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'sahib', 'sahab', 'saab', 'bhai', 'ji', 'janab', 'mian', 'chaudhry', 'baji', 'bibi', 'sb',
  'صاحب', 'بھائی', 'جی', 'جناب', 'میاں', 'چوہدری', 'باجی', 'بی بی', 'صاحبہ', 'صیب', 'ڀائی']);

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670]/g, '')                 // Arabic vowel marks
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')              // the same letter typed on an Arabic keyboard
    .replace(/[.,،۔'"()\-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !HONORIFICS.has(w))
    .join(' ')
    .trim();
}

// The same name can be saved in English letters and spoken in Urdu letters ("Ahmed" and "احمد"). nameSound() keeps only
// the consonants, written the same way for both, so these two both give "hmd". Different names can also sound alike
// ("Hamid"), so the result is only used to ASK the owner, never to choose for them.
const SOUNDS: [RegExp, string][] = [
  [/sh|[شښ]/g, 'x'], [/ch|[چڇ]/g, 'c'], [/kh|[خقکڪq]/g, 'k'], [/gh|[غگګڳڱږ]/g, 'g'], [/ph|ف/g, 'f'],
  [/[بٻڀ]/g, 'b'], [/پ/g, 'p'], [/[تطٹټٽٿٺ]/g, 't'], [/[ثسصڅ]/g, 's'], [/[جڄڃ]/g, 'j'], [/[حہه]/g, 'h'], [/[دڈډڊڌڏݙ]/g, 'd'],
  [/[رڑړڙ]/g, 'r'], [/[زذضظژځ]/g, 'z'], [/ل/g, 'l'], [/م/g, 'm'], [/[نںڻݨڼ]/g, 'n'],
];
export function nameSound(name: string): string {
  const latin = SOUNDS.reduce((s, [letters, sound]) => s.replace(letters, sound), normalizeName(name));
  return latin.replace(/(?<=[btdpj])h/g, '').replace(/[^bcdfghjklmnpqrstxz]/g, '').replace(/(.)\1+/g, '$1').replace(/h$/, '');
}

/** For search boxes: does this name contain what was typed or said, in the same letters or by sound? */
export function nameMatches(name: string, query: string): boolean {
  const q = normalizeName(query);
  if (!q) return false;
  if (normalizeName(name).includes(q)) return true;
  const sound = nameSound(q);
  return sound.length >= 2 && [name, ...name.split(/\s+/)].some((part) => nameSound(part).startsWith(sound));
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
