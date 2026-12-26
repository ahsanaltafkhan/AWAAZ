// The chat module: both sides of a conversation, unread counts, and isolation between shops and customers.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, login, newPhone, onboardedOwner } from '../helpers';
import { memoryTransport } from '../../src/platform/bus';
import { registerConsumers } from '../../src/modules/events/consumers';

registerConsumers();
type Auth = { Authorization: string };
const as = (auth: Auth) => ({
  get: (u: string, status = 200) => request(app).get(`/api/v1${u}`).set(auth).expect(status),
  post: (u: string, body: object = {}, status = 201) => request(app).post(`/api/v1${u}`).set(auth).send(body).expect(status),
  patch: (u: string, body: object) => request(app).patch(`/api/v1${u}`).set(auth).send(body).expect(200),
});
let shop: Auth, otherShop: Auth, buyer: Auth, stranger: Auth, customerId: string, shopId: string;

beforeAll(async () => {
  const phone = newPhone();
  shop = (await onboardedOwner('ریاض سلائی مشین')).auth;
  otherShop = (await onboardedOwner('Other Shop')).auth;
  buyer = { Authorization: `Bearer ${(await login('customer', phone)).accessToken}` };
  stranger = { Authorization: `Bearer ${(await login('customer')).accessToken}` };
  customerId = (await as(shop).post('/customers', { name: 'احمد', phone })).body._id;
  shopId = (await as(shop).get('/me')).body.business.id;
});

describe('a conversation', () => {
  it('the owner writes, the customer sees the shop with one unread message', async () => {
    await as(shop).post(`/chats/${customerId}/messages`, { text: 'مشین آ گئی ہے' });
    const { items } = (await as(buyer).get('/portal/chats')).body;
    expect(items).toMatchObject([{ id: shopId, name: 'ریاض سلائی مشین', unread: 1, due: 0, last: { text: 'مشین آ گئی ہے', from: 'owner' } }]);
  });

  it('the customer reads it and replies; the owner sees the reply as unread', async () => {
    await as(buyer).post(`/portal/chats/${shopId}/read`, {}, 200);
    await as(buyer).post(`/portal/chats/${shopId}/messages`, { text: 'شکریہ' });
    expect((await as(buyer).get('/portal/chats')).body.items[0].unread).toBe(0);
    expect((await as(shop).get('/chats')).body.items[0]).toMatchObject({ name: 'احمد', unread: 1, last: { text: 'شکریہ', from: 'customer' } });
    await as(shop).post(`/chats/${customerId}/read`, {}, 200);
    expect((await as(shop).get('/chats')).body.items[0].unread).toBe(0);
  });

  it('a bill becomes a card on both sides and shows its present status after a payment', async () => {
    await as(shop).post('/invoices', { customerId, items: [{ name: 'سلائی مشین', qty: 1, unitPrice: 12000 }] });
    await as(shop).post('/payments', { customerId, amount: 2000 });
    await memoryTransport.drain();
    for (const path of [[shop, `/chats/${customerId}/messages`], [buyer, `/portal/chats/${shopId}/messages`]] as const) {
      const { items } = (await as(path[0]).get(path[1])).body;
      expect(items.map((m: { type: string }) => m.type)).toEqual(['text', 'text', 'invoice.created', 'payment.recorded']);
      expect(items[2]).toMatchObject({ amount: 12000, items: [{ name: 'سلائی مشین', qty: 1 }], invoiceStatus: 'partly_paid', invoiceBalance: 10000 });
    }
    expect((await as(shop).get('/chats')).body.items[0].due).toBe(10000);
  });

  it('refuses an empty or very long message', async () => {
    await as(shop).post(`/chats/${customerId}/messages`, { text: '  ' }, 400);
    await as(shop).post(`/chats/${customerId}/messages`, { text: 'x'.repeat(501) }, 400);
  });
});

describe('isolation', () => {
  it("another shop cannot read, write or see this shop's chat", async () => {
    await as(otherShop).get(`/chats/${customerId}/messages`, 404);
    await as(otherShop).post(`/chats/${customerId}/messages`, { text: 'x' }, 404);
    expect((await as(otherShop).get('/chats')).body.items).toEqual([]);
  });

  it('another customer cannot read the chat or write to a shop that does not know them', async () => {
    expect((await as(stranger).get('/portal/chats')).body.items).toEqual([]);
    expect((await as(stranger).get(`/portal/chats/${shopId}/messages`)).body.items).toEqual([]);
    await as(stranger).post(`/portal/chats/${shopId}/messages`, { text: 'x' }, 404);
  });

  it('roles are kept apart', async () => {
    await as(buyer).get('/chats', 403);
    await as(shop).get('/portal/chats', 403);
  });

  it('a new phone number moves the chat to the new number', async () => {
    const phone = newPhone();
    await as(shop).patch(`/customers/${customerId}`, { phone });
    expect((await as(buyer).get('/portal/chats')).body.items).toEqual([]);
    const now = { Authorization: `Bearer ${(await login('customer', phone)).accessToken}` };
    expect((await as(now).get('/portal/chats')).body.items).toHaveLength(1);
  });
});
