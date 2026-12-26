import { isValidObjectId, type ClientSession, type Types } from 'mongoose';
import { Product, InventoryTransaction } from './product.model';
import { Errors, AppError } from '../../platform/errors';
import { COMMON_ITEMS, commonItemFor, type Category } from './commonItems';
import { isOwnPicture } from './photos';
import { ShoppingEntry } from './shopping';
import { LANGUAGES, type Language } from '../businesses/business.model';
import { escapeRegex, normalizeName } from '../../platform/text';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';

type Unit = (typeof import('./product.model').UNITS)[number];

export async function createProduct(input: { name: string; unit?: Unit; price?: number; stockQty?: number; lowStockThreshold?: number }) {
  if (await Product.exists({ nameNormalized: normalizeName(input.name) })) throw Errors.conflict(`Product "${input.name}" already exists`);
  const { stockQty = 0, ...rest } = input;
  const p = await inTransaction(async (session) => {
    const [doc] = await Product.create([{ ...rest, stockQty: 0 }], { session });
    if (stockQty > 0) await changeStock(doc._id, stockQty, 'add', { reason: 'opening stock', session });
    return Product.findById(doc._id).session(session).lean();
  });
  await publishDomainEvent('product.created', { productId: String(p!._id), name: p!.name });
  return p!;
}

export async function updateProduct(id: string, patch: { name?: string; unit?: Unit; price?: number; lowStockThreshold?: number; category?: Category; image?: string; expiry?: string | null }) {
  if (patch.image && !isOwnPicture(patch.image)) throw Errors.badRequest('Unknown picture');
  const p = isValidObjectId(id) ? await Product.findById(id) : null;
  if (!p) throw Errors.notFound('Product');
  if (patch.name && await Product.exists({ _id: { $ne: p._id }, nameNormalized: normalizeName(patch.name) })) throw Errors.conflict(`Product "${patch.name}" already exists`);
  Object.assign(p, patch, patch.expiry === null && { expiry: undefined });
  await p.save();
  await publishDomainEvent('product.updated', { productId: id, fields: Object.keys(patch) });
  return p.toObject();
}

export async function searchProducts(q?: string, limit = 50) {
  const filter = q ? { nameNormalized: { $regex: escapeRegex(normalizeName(q)) } } : {};
  return Product.find(filter).sort({ name: 1 }).limit(limit).lean();
}

export async function getProduct(id: string) {
  return isValidObjectId(id) ? Product.findById(id).lean() : null;
}

/** Exact name, then its beginning, then the same everyday item under another name ("دودھ" finds "تازہ دودھ"). */
export async function findProductByName(name: string) {
  const n = normalizeName(name);
  const exact = await Product.find({ nameNormalized: n }).limit(5).lean();
  if (exact.length) return exact;
  const starts = await Product.find({ nameNormalized: { $regex: `^${escapeRegex(n)}` } }).limit(5).lean();
  const known = starts.length ? undefined : commonItemFor(name);
  if (!known) return starts;
  return (await Product.find().limit(1000).lean()).filter((p) => commonItemFor(p.name)?.key === known.key).slice(0, 5);
}

/**
 * Atomic stock change. A reduction only succeeds if enough stock exists (checked inside the same
 * update, so two concurrent sales cannot both take the last item). Writes an inventory transaction.
 */
export async function changeStock(
  productId: Types.ObjectId | string, delta: number, type: 'add' | 'reduce' | 'adjust' | 'sale' | 'return',
  opts: { reason?: string; refType?: 'invoice' | 'order'; refId?: Types.ObjectId; session?: ClientSession } = {},
) {
  const filter: Record<string, unknown> = { _id: productId };
  if (delta < 0) filter.stockQty = { $gte: -delta };
  const p = await Product.findOneAndUpdate(filter, { $inc: { stockQty: delta } }, { new: true, session: opts.session });
  if (!p) {
    const exists = await Product.findById(productId).session(opts.session ?? null).lean();
    if (!exists) throw Errors.notFound('Product');
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${exists.stockQty} ${exists.unit} of ${exists.name} in stock`, { available: exists.stockQty, product: exists.name });
  }
  if (type === 'add') await ShoppingEntry.deleteOne({ productId: p._id }, { session: opts.session });   // it was bought
  await InventoryTransaction.create([{
    productId: p._id, productName: p.name, type, qtyChange: delta, qtyAfter: p.stockQty, reason: opts.reason, refType: opts.refType, refId: opts.refId,
  }], { session: opts.session });
  return p.toObject();
}

/** The everyday items of a kiryana shop in the shop's language, without prices. Items the shop already has are left alone. */
export async function addStarterItems(language: Language, keys?: string[]) {
  const at = LANGUAGES.indexOf(language), have = new Set((await Product.find({}, { nameNormalized: 1 }).lean()).map((p) => p.nameNormalized));
  const fresh = COMMON_ITEMS.filter((i) => (!keys || keys.includes(i.key)) && !have.has(normalizeName(i.names[at])));
  let added = 0;
  for (const i of fresh) {
    try { await Product.create({ name: i.names[at], unit: i.unit, category: i.category, image: i.image }); added++; } catch (e) { if ((e as { code?: number }).code !== 11000) throw e; }   // 11000: a second click added it already
  }
  if (added) await publishDomainEvent('product.created', { starter: true, added });
  return added;
}

/** For a sale the owner wants to finish although the stock says there is too little: takes what is there. Returns what was taken. */
export async function takeStock(productId: Types.ObjectId, qty: number, opts: { reason: string; refType: 'invoice' | 'order'; refId: Types.ObjectId; session: ClientSession }) {
  const p = await Product.findById(productId).session(opts.session).lean();
  if (!p) throw Errors.notFound('Product');
  const taken = Math.min(qty, p.stockQty);
  if (taken > 0) await changeStock(productId, -taken, 'sale', opts);
  return taken;
}

/** The items sold most often in the last 30 days, best first. */
export async function bestSellers(limit = 15): Promise<string[]> {
  const rows = await InventoryTransaction.aggregate([
    { $match: { type: 'sale', createdAt: { $gte: new Date(Date.now() - 30 * 86_400_000) } } },
    { $group: { _id: '$productId', times: { $sum: 1 } } }, { $sort: { times: -1, _id: 1 } }, { $limit: limit },
  ]);
  return rows.map((r) => String(r._id));
}

/** Voice/REST actions stock.add / stock.reduce / stock.adjust. "adjust" sets the counted quantity. */
export async function stockAction(action: 'add' | 'reduce' | 'adjust', productId: string, qty: number, extra: { reason?: string; unitPrice?: number } = {}) {
  const product = await getProduct(productId);
  if (!product) throw Errors.notFound('Product');
  const delta = action === 'add' ? qty : action === 'reduce' ? -qty : qty - product.stockQty;
  const updated = await inTransaction(async (session) => {
    const p = delta === 0 ? product : await changeStock(product._id, delta, action, { reason: extra.reason, session });
    // "Add 50 packets of tea at Rs 400 each" also sets the price.
    if (extra.unitPrice !== undefined) await Product.updateOne({ _id: product._id }, { price: extra.unitPrice }, { session });
    return (await Product.findById(product._id).session(session).lean()) ?? p;
  });
  await publishDomainEvent('stock.changed', { productId, action, delta, qtyAfter: updated!.stockQty });
  return updated!;
}

export async function listInventoryTransactions(productId?: string, limit = 50) {
  const filter = productId ? { productId } : {};
  return InventoryTransaction.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}
