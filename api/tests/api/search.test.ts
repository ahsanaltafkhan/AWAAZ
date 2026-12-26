// The navbar search, item pictures, and speech for text fields.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner, wav } from '../helpers';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { commonItemFor } from '../../src/modules/products/commonItems';
import { nameMatches } from '../../src/platform/text';

let O: Awaited<ReturnType<typeof onboardedOwner>>;
const post = (u: string, b: object) => request(app).post(u).set(O.auth).send(b).expect(201);
const search = async (q: string, auth = O.auth) => (await request(app).get('/api/v1/search').query({ q }).set(auth).expect(200)).body;

beforeAll(async () => {
  O = await onboardedOwner('Search Shop');
  await post('/api/v1/customers', { name: 'احمد' });
  await post('/api/v1/customers', { name: 'Bilal' });
  await post('/api/v1/products', { name: 'تازہ دودھ', unit: 'litre', price: 220 });
});

describe('search', () => {
  it('finds a customer in another script: Ahmed finds احمد, بلال finds Bilal', async () => {
    expect((await search('Ahmed')).customers.map((c: any) => c.name)).toEqual(['احمد']);
    expect((await search('بلال')).customers.map((c: any) => c.name)).toEqual(['Bilal']);
  });
  it('finds items by part of the name', async () => {
    const r = await search('دودھ');
    expect(r.products).toMatchObject([{ name: 'تازہ دودھ', price: 220, image: 'milk' }]);
    expect(r.customers).toEqual([]);
  });
  it('never shows another shop\'s customers', async () => {
    const other = await onboardedOwner('Another');
    expect(await search('Ahmed', other.auth)).toEqual({ customers: [], products: [] });
  });
  it('one sound is not enough to match', () => {
    expect(nameMatches('احمد', 'M')).toBe(false);
    expect(nameMatches('محمد احمد', 'Ahmed')).toBe(true);
  });
});

describe('item pictures', () => {
  it('a known name brings its picture and category; an unknown one has neither', async () => {
    expect(commonItemFor('Potato')?.key).toBe('potato');
    expect(commonItemFor('لپٹن چائے پتی')?.key).toBe('tea');
    expect(commonItemFor('سلائی مشین')).toBeUndefined();
    const p = (await post('/api/v1/products', { name: 'Sewing machine' })).body;
    expect(p.category).toBe('other');
    expect(p.image).toBeUndefined();
  });
});

describe('speech for a text field', () => {
  it('returns the words and does nothing else', async () => {
    setAiClient({ transcribe: async () => ({ transcript: 'احمد۔', clear: true, model: 'x' }), translate: async () => { throw new Error('not used'); }, understand: async () => { throw new Error('not used'); } });
    const r = await request(app).post('/api/v1/voice/speech').set(O.auth).attach('audio', wav(1), { filename: 'a.wav', contentType: 'audio/wav' }).expect(200);
    expect(r.body).toEqual({ transcript: 'احمد' });
    expect((await request(app).get('/api/v1/voice/commands').set(O.auth)).body.items).toEqual([]);
  });
});
