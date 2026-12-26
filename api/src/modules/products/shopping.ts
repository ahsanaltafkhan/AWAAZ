// What to buy from the wholesaler: items that are low or finished, with an amount from last week's sales.
// Only the owner's own changes are stored. New stock coming in clears them.
import { Router } from 'express';
import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Errors } from '../../platform/errors';
import * as S from '../../platform/schemas';
import { parse } from '../../platform/validate';
import { InventoryTransaction, Product } from './product.model';

const entrySchema = new Schema({ productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true }, qty: { type: Number, required: true, min: 0 } });   // 0: the owner took it off the list
entrySchema.plugin(tenantPlugin);
entrySchema.index({ tenantId: 1, productId: 1 }, { unique: true });
export const ShoppingEntry = model('ShoppingEntry', entrySchema);

/** Enough for one more week like the last one, and never less than the "low" mark. */
export const suggestQty = (soldLastWeek: number, stock: number, low: number) => Math.max(1, Math.ceil(Math.max(soldLastWeek - stock, low)));

export async function shoppingList() {
  const [own, sold] = await Promise.all([
    ShoppingEntry.find().lean(),
    InventoryTransaction.aggregate([{ $match: { type: { $in: ['sale', 'return'] }, createdAt: { $gte: new Date(Date.now() - 7 * 86_400_000) } } }, { $group: { _id: '$productId', qty: { $sum: '$qtyChange' } } }]),
  ]);
  const mine = new Map(own.map((e) => [String(e.productId), e.qty])), week = new Map<string, number>(sold.map((s) => [String(s._id), Math.max(0, -s.qty)]));
  const products = await Product.find({ $or: [{ $expr: { $lte: ['$stockQty', '$lowStockThreshold'] } }, { _id: { $in: own.map((e) => e.productId) } }] }).sort({ stockQty: 1, name: 1 }).lean();
  return products
    .map((p) => ({ productId: String(p._id), name: p.name, unit: p.unit, image: p.image ?? null, stockQty: p.stockQty, sold: week.get(String(p._id)) ?? 0, qty: mine.get(String(p._id)) ?? suggestQty(week.get(String(p._id)) ?? 0, p.stockQty, p.lowStockThreshold) }))
    .filter((x) => x.qty > 0);
}
export async function setShopping(productId: string, qty: number) {
  if (!(await Product.exists({ _id: productId }))) throw Errors.notFound('Product');
  await ShoppingEntry.findOneAndUpdate({ productId }, { $set: { qty } }, { upsert: true, setDefaultsOnInsert: true });
}

export const shoppingRouter = Router();
shoppingRouter.get('/shopping', async (_req, res) => { res.json({ items: await shoppingList() }); });
// The list changes no stock and no money, so its buttons need no confirmation.
shoppingRouter.put('/shopping/:id', async (req, res) => {
  const { qty } = parse(z.object({ qty: z.number().min(0).max(100_000) }).strict(), req.body);
  await setShopping(parse(S.objectId, req.params.id), qty);
  res.json({ items: await shoppingList() });
});
