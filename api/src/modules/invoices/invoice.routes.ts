import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { Errors } from '../../platform/errors';
import * as S from '../../platform/schemas';
import { dayRange } from '../../platform/time';
import { INVOICE_STATUSES, Invoice } from './invoice.model';
import * as svc from './invoice.service';

const line = z.object({ productId: S.objectId.optional(), name: z.string().trim().min(1).max(80).optional(), qty: S.qty, unitPrice: S.moneyOrZero.optional() })
  .refine((l) => l.productId || l.name, 'Each item needs a product or a name');
export const invoiceCreateSchema = z.object({
  customerId: S.objectId, items: z.array(line).min(1).max(50), discount: S.moneyOrZero.optional(), notes: z.string().max(300).optional(),
});
export const discountSchema = z.object({ amount: S.money, invoiceId: S.objectId.optional(), customerId: S.objectId.optional() })
  .refine((v) => v.invoiceId || v.customerId, 'Give invoiceId or customerId');

export const invoiceRouter = Router();
invoiceRouter.post('/', async (req, res) => { res.status(201).json(await svc.createInvoice(parse(invoiceCreateSchema, req.body))); });

invoiceRouter.get('/', async (req, res) => {
  const q = parse(z.object({
    status: z.enum(INVOICE_STATUSES).optional(), customerId: S.objectId.optional(), number: z.string().max(20).optional(),
    from: S.isoDate.optional(), to: S.isoDate.optional(), limit: S.limit, skip: z.coerce.number().int().min(0).max(10_000).default(0),
  }), req.query);
  res.json({ items: await svc.listInvoices({
    ...q, from: q.from ? dayRange(q.from).start : undefined, to: q.to ? dayRange(q.to).end : undefined,
  }) });
});

invoiceRouter.get('/:idOrNumber', async (req, res) => {
  const inv = await svc.getInvoice(req.params.idOrNumber);
  if (!inv) throw Errors.notFound('Invoice');
  res.json(inv);
});

// Who took the items. It changes no money, so it needs no confirmation.
invoiceRouter.patch('/:id/taken-by', async (req, res) => {
  const { takenBy } = parse(z.object({ takenBy: z.string().trim().max(80) }).strict(), req.body);
  const inv = parse(S.objectId, req.params.id) && await Invoice.findOneAndUpdate({ _id: req.params.id }, takenBy ? { takenBy } : { $unset: { takenBy: 1 } }, { new: true }).lean();
  if (!inv) throw Errors.notFound('Invoice');
  res.json({ id: String(inv._id), takenBy: inv.takenBy ?? null });
});

invoiceRouter.post('/discount', async (req, res) => { res.json(await svc.applyDiscount(parse(discountSchema, req.body))); });
