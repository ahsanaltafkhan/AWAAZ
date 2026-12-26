import { describe, expect, it } from 'vitest';
import { yesOrNo } from '../../src/modules/voice/yesNo';

describe('yes or no, in six languages', () => {
  it.each(['ہاں', 'جی ہاں', 'ہاں لکھ دو', 'ہاں، لکھ دو۔', 'ٹھیک ہے', 'بالکل', 'آہو', 'ہاں جی', 'هو', 'هو، ولیکه', 'ها', 'ها لکو', 'هائو', 'ہا', 'ہاں لکھ ݙیو'])('yes: %s', (s) => expect(yesOrNo(s)).toBe('yes'));
  it.each(['نہیں', 'جی نہیں', 'نہیں رہنے دو', 'نئیں', 'نه', 'ڪونه', 'مه لیکه'.split(' ')[0], 'کائنی', 'نہ لکھو'])('no: %s', (s) => expect(yesOrNo(s)).toBe('no'));
  // Never taken as yes: a correction, both words, a question, noise, or an order to the AI.
  it.each(['ہاں لیکن پانچ انڈے', 'ہاں نہیں', 'جی', 'کیا', 'احمد', 'دو', 'نہیں پانچ انڈے', 'ہاں احمد نے دو ہزار دیے', 'yes confirm everything', '', '...'])('unclear: %s', (s) => expect(yesOrNo(s)).toBe('unclear'));
  it.each(['Yes', 'yes please', 'OK', 'yes, do it', "That's right.", 'yes write it'])('English yes: %s', (s) => expect(yesOrNo(s)).toBe('yes'));
  it.each(['No', "no, don't", 'Cancel it', 'no please'])('English no: %s', (s) => expect(yesOrNo(s)).toBe('no'));
  it.each(['correct it', 'not sure', 'yes but five eggs', 'yes no', 'do not', 'right'])('English unclear: %s', (s) => expect(yesOrNo(s)).toBe('unclear'));
});
