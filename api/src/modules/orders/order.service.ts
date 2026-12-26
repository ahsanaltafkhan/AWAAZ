// Everything that can happen to an order. Buttons, the owner's voice and the customer's page all end here.
// Accepting takes the items out of the stock, delivering writes the bill, and cancelling puts the items back.
import { isValidObjectId, type ClientSession } from 'mongoose';
import { Business } from '../businesses/business.model';
import { Customer } from '../customers/customer.model';
import { dues } from '../khata/credit';
import { announceInvoice, writeInvoice } from '../invoices/invoice.service';
import { Product } from '../products/product.model';
import { changeStock, takeStock } from '../products/product.service';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { emitToCustomer, emitToTenant } from '../../platform/realtime';
import { dayRange } from '../../platform/time';
import { inTransaction } from '../../platform/tx';
import { CHANGEABLE, OPEN, Order, nextSteps, type OrderStatus, type Side } from './order.model';

type Line = { qty: number; unitPrice: number; finished?: boolean | null };
export const orderLineTotal = (l: Line) => (l.finished ? 0 : Math.round(l.qty * l.unitPrice));
export const orderTotal = (lines: Line[]) => lines.reduce((a, l) => a + orderLineTotal(l), 0);

export const orderView = (o: any) => ({
  id: String(o._id), shopId: String(o.tenantId), shopName: o.businessName ?? null, customerId: String(o.customerId), customerName: o.customerName,
  status: o.status as OrderStatus, deliver: o.deliver, pay: o.pay, address: o.address ?? null, reason: o.reason ?? null, createdAt: o.createdAt,
  lines: o.lines.map((l: any) => ({ productId: String(l.productId), name: l.name, unit: l.unit, image: l.image ?? null, qty: l.qty, unitPrice: l.unitPrice, finished: !!l.finished, total: orderLineTotal(l) })),
  total: orderTotal(o.lines),
});

/** Live on both screens at once, and an event for the chat message, the audit log and the stock screens. */
async function tell(o: any, change: OrderStatus | 'changed', by: Side, note?: string) {
  const live = { id: String(o._id), status: o.status, change };
  emitToTenant(String(o.tenantId), 'order', live);
  emitToCustomer(o.customerPhone, 'order', live);
  await publishDomainEvent('order.changed', {
    orderId: String(o._id), change, by, note, customerId: String(o.customerId), customerPhone: o.customerPhone, total: orderTotal(o.lines),
    items: change === 'new' ? o.lines.map((l: any) => ({ name: l.name, qty: l.qty })) : [],
  });
}

export interface NewOrder { customerId: string; lines: { productId: string; qty: number }[]; deliver: 'home' | 'pickup'; pay: 'khata' | 'cash'; address?: string; key: string }
/** Runs in the shop's context. The browser says only which items and how many: names and prices are the shop's. */
export async function placeOrder(input: NewOrder) {
  const again = await Order.findOne({ customerId: input.customerId, key: input.key }).lean();
  if (again) return orderView(again);
  const [customer, business] = await Promise.all([Customer.findById(input.customerId).lean(), Business.findById(getContext()!.tenantId).lean()]);
  if (!customer?.phone || !business) throw Errors.notFound('Shop');
  if (business.ordersClosed) throw new AppError(409, 'ORDERS_CLOSED', 'The shop takes no orders right now');
  const address = input.address || customer.address;
  if (input.deliver === 'home' && !address) throw new AppError(422, 'ADDRESS_REQUIRED', 'An address is needed');
  const wanted = new Map<string, number>();
  for (const l of input.lines) wanted.set(l.productId, (wanted.get(l.productId) ?? 0) + l.qty);
  const products = await Product.find({ _id: { $in: [...wanted.keys()] } }).lean();
  if (products.length !== wanted.size) throw Errors.notFound('Product');
  const lines = products.map((p) => {
    const qty = Math.round(wanted.get(String(p._id))! * 1000) / 1000;
    if (p.price == null || p.stockQty <= 0) throw new AppError(409, 'ITEM_FINISHED', `${p.name} is finished`, { product: p.name });
    if (qty > p.stockQty) throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${p.stockQty} ${p.unit} of ${p.name} in stock`, { product: p.name, available: p.stockQty });
    return { productId: p._id, name: p.name, unit: p.unit, image: p.image ?? undefined, qty, unitPrice: p.price };
  });
  try {
    const o = (await Order.create({
      customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: business.name,
      lines, deliver: input.deliver, pay: input.pay, address: input.deliver === 'home' ? address : undefined, key: input.key, times: { new: new Date() },
    })).toObject();
    await tell(o, 'new', 'customer');
    return orderView(o);
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err;
    return orderView(await Order.findOne({ customerId: input.customerId, key: input.key }).lean());   // the same press twice at the same moment
  }
}

const ref = (o: { _id: any }, session: ClientSession) => ({ reason: 'order', refType: 'order' as const, refId: o._id, session });
const wrongStep = () => new AppError(409, 'ORDER_STEP', 'This step is not possible for this order now');

export interface Move { id: string; to: OrderStatus; by: Side; reason?: string; expectedTotal?: number; voiceCommandId?: string }
/** One step of an order. The step, the stock and the bill are saved together or not at all, so nothing can happen twice. */
export async function moveOrder({ id, to, by, reason, expectedTotal, voiceCommandId }: Move) {
  const { order, invoice } = await inTransaction(async (session) => {
    const o = isValidObjectId(id) ? await Order.findById(id).session(session) : null;
    if (!o) throw Errors.notFound('Order');
    if (!nextSteps(o, by).includes(to)) throw wrongStep();
    const total = orderTotal(o.lines);
    if (expectedTotal !== undefined && expectedTotal !== total) throw new AppError(409, 'BILL_CHANGED', 'The order changed. Please check it again.');
    let bill = null;
    if (to === 'accepted') {
      if (o.lines.every((l) => l.finished)) throw new AppError(422, 'EMPTY_ORDER', 'Nothing is left in this order');
      for (const l of o.lines) if (!l.finished) l.stockTaken = await takeStock(l.productId, l.qty, ref(o, session));
    }
    if (to === 'cancelled') {
      for (const l of o.lines) if (l.stockTaken) { await changeStock(l.productId, l.stockTaken, 'return', ref(o, session)); l.stockTaken = 0; }
    }
    if (to === 'delivered') {
      const customer = await Customer.findById(o.customerId).session(session).lean();
      bill = await writeInvoice(session, {
        customer, cash: o.pay === 'cash', voiceCommandId,
        lines: o.lines.filter((l) => !l.finished).map((l) => ({ productId: l.productId, name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: orderLineTotal(l), stockTaken: l.stockTaken })),
      });
      o.invoiceId = bill._id;
    }
    o.status = to;
    o.times.set(to, new Date());
    if (reason) o.reason = reason;
    await o.save({ session });   // two presses at once: the second one conflicts, runs again and finds the step already done
    return { order: o.toObject(), invoice: bill };
  });
  await tell(order, to, by, reason);
  if (invoice) await announceInvoice(invoice);
  return { ...orderView(order), invoiceNumber: invoice?.invoiceNumber };
}

/** The owner changes how much of an item is sent, or says it is finished (qty 0). The stock follows if it was already taken. */
export async function changeOrderLine({ id, productId, qty }: { id: string; productId: string; qty: number }) {
  const { order, line } = await inTransaction(async (session) => {
    const o = isValidObjectId(id) ? await Order.findById(id).session(session) : null;
    if (!o) throw Errors.notFound('Order');
    if (!CHANGEABLE.includes(o.status)) throw wrongStep();
    const l = o.lines.find((x) => String(x.productId) === productId);
    if (!l) throw new AppError(404, 'NOT_ON_ORDER', 'This item is not in the order');
    if (o.status !== 'new' && !qty && o.lines.every((x) => x === l || x.finished)) throw new AppError(422, 'EMPTY_ORDER', 'Nothing is left in this order');
    if (o.status !== 'new') {
      const more = Math.round((qty - l.stockTaken) * 1000) / 1000;
      if (more > 0) l.stockTaken += await takeStock(l.productId, more, ref(o, session));
      if (more < 0) { await changeStock(l.productId, -more, 'return', ref(o, session)); l.stockTaken = qty; }
    }
    l.finished = qty === 0;
    if (qty) l.qty = qty;
    await o.save({ session });
    return { order: o.toObject(), line: { name: l.name, qty } };
  });
  await tell(order, 'changed', 'owner', `${line.name}: ${line.qty || '✕'}`);
  return orderView(order);
}

/** The owner's list: every open order, and those delivered today. */
export async function ownerOrders() {
  const { start } = dayRange();
  const [rows, business, dueBy] = await Promise.all([
    Order.find({ $or: [{ status: { $in: OPEN } }, { status: 'delivered', 'times.delivered': { $gte: start } }] }).sort({ createdAt: -1 }).limit(200).lean(),
    Business.findById(getContext()!.tenantId, { ordersClosed: 1 }).lean(),
    dues(),
  ]);
  return { closed: !!business?.ordersClosed, items: rows.map((o) => ({ ...orderView(o), due: dueBy.get(String(o.customerId)) ?? 0 })) };
}

export async function setOrdersClosed(closed: boolean) {
  await Business.updateOne({ _id: getContext()!.tenantId }, { ordersClosed: closed });
  await publishDomainEvent(closed ? 'orders.closed' : 'orders.opened', {});
  // Customers who have the shop open see it at once.
  for (const c of await Customer.find({ phone: { $type: 'string' } }, { phone: 1 }).lean()) emitToCustomer(c.phone!, 'order', { change: closed ? 'closed' : 'opened' });
}
