// Owner: the list of orders (every step goes through the confirmation in /voice/actions).
// Customer: the shop's items, the basket by voice, sending an order, cancelling it before it is accepted, and the account.
import fs from 'node:fs/promises';
import { Router } from 'express';
import { z } from 'zod';
import { Business, LANGUAGES } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { asCustomer, shopChat } from '../chat/chat.module';
import { dueOf, dues } from '../khata/credit';
import { ledger } from '../khata/khata.module';
import { Product } from '../products/product.model';
import { portalAudioUpload } from '../voice/voice.routes';
import { basketFrom } from './basket';
import { getContext, runWithTenant } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { hitCounter } from '../../platform/redis';
import * as S from '../../platform/schemas';
import { parse } from '../../platform/validate';
import { Order } from './order.model';
import { moveOrder, orderView, ownerOrders, placeOrder } from './order.service';

export const orderRouter = Router();
orderRouter.get('/', async (_req, res) => { res.json(await ownerOrders()); });

// ------------------------------------------------------------------ customer (/portal/shops, /portal/orders)
/** Runs `fn` inside one shop, only if that shop saved this customer's verified number. */
async function inShop<T>(shopId: string, fn: (customerId: string) => Promise<T>) {
  const { customerId } = await shopChat(shopId);
  return runWithTenant(shopId, getContext()!.requestId, () => fn(customerId));
}

export const portalShopRouter = Router();
/** Every shop that saved this phone number. */
portalShopRouter.get('/', async (_req, res) => {
  const rows: any[] = await Customer.find({}, { tenantId: 1, address: 1, promiseDate: 1 }).setOptions(asCustomer).sort({ createdAt: 1 }).limit(50).lean();
  const [shops, dueBy] = await Promise.all([Business.find({ _id: { $in: rows.map((r) => r.tenantId) }, onboarded: true }, { name: 1, ordersClosed: 1 }).lean(), dues('tenantId', {}, asCustomer)]);
  const by = new Map(shops.map((s) => [String(s._id), s]));
  res.json({ items: rows.filter((r) => by.has(String(r.tenantId))).map((r) => {
    const id = String(r.tenantId), s = by.get(id)!;
    return { id, name: s.name ?? '', closed: !!s.ordersClosed, due: dueBy.get(id) ?? 0, address: r.address ?? null, promiseDate: r.promiseDate ?? null };
  }) });
});
/** What can be bought. How much the shop has in stock is its own business: only "finished" is told. */
portalShopRouter.get('/:id/products', async (req, res) => {
  const items = await inShop(req.params.id, async () => (await Product.find({ price: { $ne: null } }, { name: 1, unit: 1, price: 1, image: 1, category: 1, stockQty: 1 }).sort({ name: 1 }).limit(500).lean())
    .map(({ stockQty, tenantId: _t, ...p }: any) => ({ _id: String(p._id), name: p.name, unit: p.unit, price: p.price, image: p.image ?? null, category: p.category, finished: stockQty <= 0 })));
  res.json({ items });
});
portalShopRouter.get('/:id/account', async (req, res) => {
  const { month } = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }), req.query);
  res.json(await inShop(req.params.id, async (customerId) => {
    const { customer: _c, ...account } = await ledger(customerId, month);
    return { ...account, due: await dueOf(customerId) };
  }));
});
const orderBody = z.object({
  key: z.string().min(8).max(64), deliver: z.enum(['home', 'pickup']), pay: z.enum(['khata', 'cash']), address: z.string().trim().max(200).optional(),
  lines: z.array(z.object({ productId: S.objectId, qty: S.qty }).strict()).min(1).max(50),
}).strict();
portalShopRouter.post('/:id/orders', async (req, res) => {
  const body = parse(orderBody, req.body);
  res.status(201).json(await inShop(req.params.id, (customerId) => placeOrder({ ...body, customerId })));
});

const SPOKEN_LIMIT = 10, SPOKEN_WINDOW_SEC = 10 * 60;
/** "Two kilo potatoes, six eggs": fills the basket on the screen. Nothing is ordered until the customer presses send. */
portalShopRouter.post('/:id/basket', portalAudioUpload, async (req, res) => {
  const wav = req.file ? await fs.readFile(req.file.path).finally(() => fs.rm(req.file!.path, { force: true })) : undefined;   // the recording is gone before anything else happens
  const { language, text } = parse(z.object({ language: z.enum(LANGUAGES), text: z.string().trim().min(1).max(500).optional() }), req.body);
  if (!wav && !text) throw Errors.badRequest('Audio is required');
  if (await hitCounter(`basket:rl:${getContext()!.userId}`, SPOKEN_WINDOW_SEC) > SPOKEN_LIMIT) throw new AppError(429, 'TOO_MANY_RECORDINGS', 'Too many recordings. Please wait a few minutes and try again.');
  res.json(await inShop(String(req.params.id), () => basketFrom({ wav, text }, language)));
});

export const portalOrderRouter = Router();
portalOrderRouter.get('/', async (req, res) => {
  const { shop } = parse(z.object({ shop: S.objectId }), req.query);
  res.json({ items: (await Order.find({ tenantId: shop }).setOptions(asCustomer).sort({ createdAt: -1 }).limit(30).lean()).map(orderView) });
});
portalOrderRouter.post('/:id/cancel', async (req, res) => {
  const o: any = await Order.findOne({ _id: parse(S.objectId, req.params.id) }).setOptions(asCustomer).lean();
  if (!o) throw Errors.notFound('Order');   // another customer's order looks exactly like a missing one
  res.json(await runWithTenant(String(o.tenantId), getContext()!.requestId, () => moveOrder({ id: String(o._id), to: 'cancelled', by: 'customer' })));
});
