// Items: photos, expiry, the shopping list, and the starting list of a new shop.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { registerConsumers } from '../../src/modules/events/consumers';
import { memoryTransport } from '../../src/platform/bus';
import { setAiClient } from '../../src/modules/voice/aiClient';
import { mockClient } from '../../src/modules/voice/mockClient';
import { COMMON_ITEMS, commonItemFor } from '../../src/modules/products/commonItems';
import { PHOTO_MAX_BYTES } from '../../src/modules/products/photos';
import { suggestQty } from '../../src/modules/products/shopping';
import sentences from '../../src/modules/voice/mockSentences.json';

type Auth = { Authorization: string };
let shop: Auth;
const call = async (method: 'get' | 'post' | 'patch' | 'put', url: string, body?: object, status = method === 'post' ? 201 : 200, auth = shop) => {
  const r = await request(app)[method](`/api/v1${url}`).set(auth).send(body);
  expect(r.status, `${url} ${JSON.stringify(r.body)}`).toBe(status);
  await memoryTransport.drain();
  return r.body;
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
const upload = (body: Buffer, filename = 'a.png', contentType = 'image/png', auth = shop) => request(app).post('/api/v1/products/photo').set(auth).attach('photo', body, { filename, contentType });
const milk = (stockQty = 0) => call('post', '/products', { name: 'دودھ', unit: 'litre', price: 220, stockQty });
const list = async () => (await call('get', '/products/shopping')).items;

beforeAll(() => { setAiClient(mockClient); registerConsumers(); });
beforeEach(async () => { shop = (await onboardedOwner()).auth; });

describe('photos', () => {
  it('an uploaded photo is kept and shown; it belongs to one shop', async () => {
    const { image } = (await upload(PNG).expect(201)).body;
    const p = await milk();
    expect((await call('patch', `/products/${p._id}`, { image })).image).toBe(image);
    const seen = await request(app).get(`/api/v1/photos/${image}`).expect(200);
    expect(seen.headers['content-type']).toBe('image/png');
    expect(seen.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(seen.body, PNG)).toBe(0);
    const other = (await onboardedOwner('Other')).auth;
    const theirs = await call('post', '/products', { name: 'X' }, 201, other);
    await call('patch', `/products/${theirs._id}`, { image }, 400, other);
    await call('patch', `/products/${p._id}`, { image: 'tea' });
  });
  it.each([
    ['a text file called png', Buffer.from('<script>alert(1)</script>'), 415], ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 415],
    ['a file over 2 MB', Buffer.concat([PNG, Buffer.alloc(PHOTO_MAX_BYTES)]), 413],
  ])('refuses %s', async (_n, body, status) => { await upload(body).expect(status); });
  it('never reads another file', async () => {
    for (const bad of ['..%2f..%2f.env/x.png', 'aaaaaaaaaaaaaaaaaaaaaaaa/..%2f..%2fpackage.json', 'aaaaaaaaaaaaaaaaaaaaaaaa/11111111-1111-1111-1111-111111111111.png']) await request(app).get(`/api/v1/photos/${bad}`).expect(404);
    const p = await milk();
    await call('patch', `/products/${p._id}`, { image: '../../.env' }, 400);
    await request(app).post('/api/v1/products/photo').attach('photo', PNG, 'a.png').expect(401);
  });
});

describe('an item', () => {
  it('keeps an expiry date and a kind, and both can be changed', async () => {
    const p = await milk();
    expect(await call('patch', `/products/${p._id}`, { expiry: '2099-01-05', category: 'other' })).toMatchObject({ expiry: '2099-01-05', category: 'other' });
    expect((await call('patch', `/products/${p._id}`, { expiry: null })).expiry).toBeUndefined();
    await call('patch', `/products/${p._id}`, { expiry: 'soon' }, 400);
  });
  it('cannot take the name of another item', async () => {
    await milk(); const tea = await call('post', '/products', { name: 'چائے' });
    await call('patch', `/products/${tea._id}`, { name: 'دودھ' }, 409);
  });
});

describe('the shopping list', () => {
  it('suggests from last week: enough for one more week, never less than the low mark', () => {
    expect([suggestQty(40, 2, 5), suggestQty(0, 0, 5), suggestQty(0.5, 0, 0)]).toEqual([38, 5, 1]);
  });
  it('has low and finished items; the owner can change it; new stock clears that', async () => {
    const p = await milk(30);
    expect(await list()).toEqual([]);
    const c = await call('post', '/customers', { name: 'احمد' });
    await call('post', '/invoices', { customerId: c._id, items: [{ productId: p._id, qty: 28 }] });
    expect(await list()).toMatchObject([{ name: 'دودھ', stockQty: 2, sold: 28, qty: 26 }]);
    expect((await call('put', `/products/shopping/${p._id}`, { qty: 40 })).items[0].qty).toBe(40);
    expect((await call('put', `/products/shopping/${p._id}`, { qty: 0 })).items).toEqual([]);
    await call('post', '/inventory/stock', { productId: p._id, action: 'add', qty: 1 }, 200);
    expect((await list())[0].qty).toBe(25);
    await call('put', `/products/shopping/${p._id}`, { qty: 1 }, 404, (await onboardedOwner('Other')).auth);
  });
});

describe('the starting list', () => {
  it.each(['ur', 'pa', 'ps', 'sd', 'skr', 'en'])('%s: every item once, with no price, also when pressed twice at once', async (language) => {
    await call('put', '/business/language', { language });
    await milk();
    await Promise.all([1, 2].map(() => request(app).post('/api/v1/products/starter').set(shop).send({}).expect(201)));
    const { items } = await call('get', '/products?limit=1000');
    expect(items.length).toBe(COMMON_ITEMS.length + (language === 'ur' ? 0 : 1));
    expect(items.filter((i: any) => i.price != null)).toHaveLength(1);
    expect((await call('post', '/products/starter', {})).added).toBe(0);
  });
  it('English names, and an English word finds an item that has an Urdu name', async () => {
    await call('put', '/business/language', { language: 'en' });
    await milk();   // دودھ
    const c = await call('post', '/voice/commands', { text: '40 litres of milk came', language: 'en' }, 202);
    expect(await call('get', `/voice/commands/${c.id}`)).toMatchObject({ actions: [{ product: { name: 'دودھ' } }] });
    await call('post', '/products/starter', { keys: ['potato'] });
    expect((await call('get', '/products?limit=1000')).items.map((p: any) => p.name)).toContain('Potato');
    expect([commonItemFor('potatoes')?.key, commonItemFor('آلو')?.key]).toEqual(['potato', 'potato']);
  });
  it('only the chosen ones', async () => {
    expect((await call('post', '/products/starter', { keys: ['milk', 'tea'] })).added).toBe(2);
  });
});

describe('by voice, in every language', () => {
  it.each(['ur', 'pa', 'ps', 'sd', 'skr', 'en'] as const)('%s', async (L) => {
    const say = async (type: string, field?: string) => {
      const s = sentences.findLast((x) => x.actions[0].type === type && (!field || field in x.actions[0].params))!;
      const c = await call('post', '/voice/commands', { text: (s.say as Record<string, string>)[L], language: L }, 202);
      const now = await call('get', `/voice/commands/${c.id}`);
      if (now.status !== 'awaiting_confirmation') return now;
      await call('post', `/voice/commands/${c.id}/confirm`, {}, 202);
      return call('get', `/voice/commands/${c.id}`);
    };
    const ok = async (type: string, field?: string) => { const c = await say(type, field); expect(c.status, `${type} ${JSON.stringify(c.message)}`).toBe('executed'); };
    await ok('product.starter');
    const at = async (name: RegExp) => (await call('get', '/products?limit=1000')).items.find((p: any) => name.test(p.image));
    await ok('product.update', 'price'); expect((await at(/potato/)).price).toBe(90);
    await ok('shopping.set');
    expect((await list()).find((x: any) => x.image === 'milk').qty).toBe(20);
    expect(await say('report.shopping')).toMatchObject({ status: 'answered' });
    await ok('shopping.remove');
    expect((await list()).some((x: any) => x.image === 'milk')).toBe(false);
    await ok('stock.add', 'qty'); expect((await at(/milk/)).stockQty).toBe(40);
    await ok('product.update', 'expiry'); expect((await at(/milk/)).expiry).toBe('2099-01-05');
  });
});
