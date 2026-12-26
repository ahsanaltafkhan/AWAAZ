// The search box in the navbar: customers and items together. A name matches when it contains what was typed, or when
// it sounds the same in another script (Ahmed finds احمد).
import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { nameMatches } from '../../platform/text';
import { Customer } from '../customers/customer.model';
import { Product } from '../products/product.model';

export const searchRouter = Router();
searchRouter.get('/', async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().min(1).max(80) }), req.query);
  // One shop has at most some hundreds of each, so they are compared here: MongoDB cannot compare sounds.
  const [customers, products] = await Promise.all([
    Customer.find({}, { name: 1 }).sort({ name: 1 }).limit(1000).lean(),
    Product.find({}, { name: 1, unit: 1, price: 1, stockQty: 1, image: 1 }).sort({ name: 1 }).limit(1000).lean(),
  ]);
  res.json({
    customers: customers.filter((c) => nameMatches(c.name, q)).slice(0, 8).map((c) => ({ id: String(c._id), name: c.name })),
    products: products.filter((p) => nameMatches(p.name, q)).slice(0, 8).map((p) => ({ id: String(p._id), name: p.name, unit: p.unit, price: p.price ?? null, stockQty: p.stockQty, image: p.image ?? null })),
  });
});
