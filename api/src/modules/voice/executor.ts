// Executes resolved actions by calling the SAME service functions as the REST API.
// Only catalogue types reach this switch; there is no generic "run whatever the AI said".
import { Invoice } from '../invoices/invoice.model';
import { createInvoice, applyDiscount, listInvoices, getInvoice } from '../invoices/invoice.service';
import { createCustomer, updateCustomer, searchCustomers } from '../customers/customer.service';
import { addStarterItems, createProduct, updateProduct, stockAction, searchProducts } from '../products/product.service';
import { addLine, billTotal, findOpenBill, finishBill, holdBill, lineTotal, reopenBill, setBill, setLine } from '../bills/bill.module';
import { Product } from '../products/product.model';
import { setShopping, shoppingList } from '../products/shopping';
import { Business } from '../businesses/business.model';
import { getContext } from '../../platform/context';
import { recordPayment } from '../payments/payment.module';
import { sendReminder } from '../reminders/reminder.module';
import { refusePaid, sendMessage } from '../chat/chat.module';
import * as reports from '../reports/report.service';
import { AppError } from '../../platform/errors';
import { normalizeName } from '../../platform/text';
import { dateOf } from '../../platform/time';
import { cancelInvoice, cancelPayment, ledger, openKhata } from '../khata/khata.module';
import { changeOrderLine, moveOrder, ownerOrders, setOrdersClosed } from '../orders/order.service';
import { cancelCash, closeDay, setOpening, takeCash } from '../cash/cash.module';
import type { Message, ResolvedAction } from './resolver';

export interface ActionResult { type: string; ok: boolean; ref?: Record<string, unknown>; error?: { code: string; message: string } }

/** Read-only questions: answered straight away from MongoDB. */
export async function answerQueries(actions: ResolvedAction[]) {
  const answers = [];
  for (const a of actions) {
    const p = a.params;
    let data: unknown;
    switch (a.type) {
      case 'customer.account': data = await ledger(a.customer!.id!); break;
      case 'customer.search': data = await searchCustomers(p.query ?? undefined, 10); break;
      case 'report.collect': data = await reports.toCollect(10); break;
      case 'report.orders': data = (await ownerOrders()).items.filter((o) => o.status !== 'delivered'); break;
      case 'report.shopping': data = await shoppingList(); break;
      case 'product.search': data = await searchProducts(p.query ?? undefined, 10); break;
      case 'invoice.search':
        data = p.customerName && !a.customer?.id ? [] : await listInvoices({ customerId: a.customer?.id, status: p.status ?? undefined, limit: 10 });
        break;
      case 'invoice.get':
        data = p.invoiceNumber ? await getInvoice(p.invoiceNumber)
          : a.customer?.id ? await Invoice.findOne({ customerId: a.customer.id }).sort({ date: -1 }).lean() : null;
        break;
      case 'report.daily_sales': data = await reports.dailySales(dateOf(p.date)); break;
      case 'report.pending_dues': data = await reports.pendingDues(10); break;
      case 'report.best_customer': data = await reports.bestCustomers(p.period ?? 'month', 5); break;
      case 'report.inventory': data = await reports.inventoryReport(); break;
      case 'report.daily_summary': data = await reports.dailySummary(dateOf(p.date)); break;
      default: throw new Error(`not a query: ${a.type}`);
    }
    answers.push({ type: a.type, data });
  }
  return answers;
}

/** Changes of the unsaved bill on the screen. They write no business record, so they need no confirmation. */
export async function executeBill(actions: ResolvedAction[]) {
  for (const a of actions) {
    switch (a.type) {
      case 'bill.add': for (const it of a.items!) await addLine({ productId: it.productId, name: it.name, qty: it.qty, unitPrice: it.unitPrice ?? undefined }); break;
      case 'bill.change': await setLine(a.lineId!, a.params.qty); break;
      case 'bill.remove': await setLine(a.lineId!, 0); break;
      case 'bill.given': await setBill({ given: a.params.amount }); break;
      case 'bill.hold': await holdBill(); break;
      case 'bill.reopen': await reopenBill(); break;
      default: throw new Error(`not a bill action: ${a.type}`);
    }
  }
}

/** Shows the owner exactly what finishing the open bill will save. Returns warnings about stock. */
export async function attachBill(actions: ResolvedAction[]) {
  const notes: Message[] = [];
  for (const a of actions.filter((x) => x.type === 'bill.cash' || x.type === 'bill.khata')) {
    const bill = await findOpenBill();
    if (!bill?.lines.length) throw new AppError(422, 'EMPTY_BILL', 'There is nothing on the bill');
    const products = new Map((await Product.find({ _id: { $in: bill.lines.map((l) => l.productId).filter(Boolean) } }).lean()).map((p) => [String(p._id), p]));
    a.bill = { id: String(bill._id), given: bill.given ?? null };
    a.total = billTotal(bill.lines);
    a.items = bill.lines.map((l) => {
      const p = products.get(String(l.productId));
      if (p && l.qty > p.stockQty) notes.push({ code: 'LOW_STOCK', text: `Only ${p.stockQty} ${p.unit} of ${p.name} in stock.`, vars: { product: p.name, available: p.stockQty } });
      return { lineId: String(l._id), productId: l.productId ? String(l.productId) : undefined, name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: lineTotal(l), unit: p?.unit, image: p?.image ?? null };
    });
  }
  return notes;
}

/** Business changes, in the order the owner said them. Runs only after confirmation. */
export async function executeChanges(actions: ResolvedAction[], voiceCommandId: string): Promise<ActionResult[]> {
  const createdCustomers = new Map<string, string>();  // normalised name -> id (created earlier in this command)
  const results: ActionResult[] = [];
  const customerId = async (a: ResolvedAction) => {
    const c = a.customer!;
    if (c.id) return c.id;
    const key = normalizeName(c.name);
    if (!createdCustomers.has(key)) createdCustomers.set(key, String((await createCustomer({ name: c.name })) ._id));
    return createdCustomers.get(key)!;
  };

  for (const a of actions) {
    const p = a.params;
    try {
      let ref: Record<string, unknown> = {};
      switch (a.type) {
        case 'customer.create': {
          const c = await createCustomer({ name: p.name, phone: p.phone ?? undefined });
          createdCustomers.set(normalizeName(p.name), String(c._id));
          ref = { customerId: String(c._id), name: c.name };
          break;
        }
        case 'customer.update': {
          const c = await updateCustomer(a.customer!.id!, { ...(p.newName && { name: p.newName }), ...(p.phone && { phone: p.phone }), ...(p.promiseDate && { promiseDate: p.promiseDate }), ...(p.address && { address: p.address }), ...(p.familyName && { addFamily: p.familyName }) });
          ref = { customerId: String(c._id), name: c.name };
          break;
        }
        case 'product.create': {
          const x = await createProduct({ name: p.name, unit: p.unit ?? undefined, price: p.price ?? undefined, stockQty: p.stockQty ?? undefined });
          ref = { productId: String(x._id), name: x.name };
          break;
        }
        case 'product.update': {
          const x = await updateProduct(a.product!.id!, { ...(p.price != null && { price: p.price }), ...(p.newName && { name: p.newName }), ...(p.unit && { unit: p.unit }), ...(p.category && { category: p.category }), ...(p.expiry && { expiry: p.expiry }) });
          ref = { productId: String(x._id), price: x.price };
          break;
        }
        case 'product.starter': ref = { added: await addStarterItems((await Business.findById(getContext()!.tenantId).lean())?.language ?? 'ur') }; break;
        case 'shopping.set': await setShopping(a.product!.id!, p.qty); break;
        case 'shopping.remove': await setShopping(a.product!.id!, 0); break;
        case 'stock.add': case 'stock.reduce': case 'stock.adjust': {
          const action = a.type.split('.')[1] as 'add' | 'reduce' | 'adjust';
          const x = a.product!.isNew
            ? await createProduct({ name: a.product!.name, stockQty: p.qty, price: p.unitPrice ?? undefined })
            : await stockAction(action, a.product!.id!, p.qty, { reason: p.reason ?? undefined, unitPrice: p.unitPrice ?? undefined });
          ref = { productId: String(x._id), stockQty: x.stockQty };
          break;
        }
        case 'invoice.create': {
          const inv = await createInvoice({
            customerId: await customerId(a), voiceCommandId, allowShort: true, takenBy: p.takenBy,
            items: a.items!.map((it) => (it.productId ? { productId: it.productId, qty: it.qty, unitPrice: it.unitPrice ?? undefined } : { name: it.name, qty: it.qty, unitPrice: it.unitPrice ?? undefined })),
          });
          if (p.paid === 'paid') await recordPayment({ customerId: String(inv.customerId), amount: inv.total, invoiceId: String(inv._id), voiceCommandId });
          const billed = p.paid === 'paid' ? await Invoice.findById(inv._id).lean() : inv;
          ref = { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, total: inv.total, status: billed?.status };
          break;
        }
        case 'bill.cash': case 'bill.khata': {
          const { invoice: inv, change } = await finishBill({
            billId: a.bill!.id, expectedTotal: a.total, voiceCommandId, ...(a.type === 'bill.cash' ? { to: 'cash' } : { to: 'khata', customerId: await customerId(a), takenBy: p.takenBy }),
          });
          ref = { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, total: inv.total, status: inv.status, change };
          break;
        }
        case 'invoice.discount': {
          const inv = await applyDiscount({ amount: p.amount, invoiceId: a.invoice!.id });
          ref = { invoiceNumber: inv.invoiceNumber, total: inv.total, balance: inv.balance };
          break;
        }
        case 'payment.record': {
          const pay = await recordPayment({ customerId: await customerId(a), amount: p.amount, method: p.method ?? undefined, voiceCommandId });
          ref = { paymentId: String(pay._id), allocations: pay.allocations };
          break;
        }
        case 'khata.opening': ref = { invoiceId: String((await openKhata({ customerId: await customerId(a), amount: p.amount, voiceCommandId }))._id) }; break;
        case 'claim.accept': ref = { paymentId: String((await recordPayment({ customerId: a.customer!.id!, amount: a.total!, claimId: a.entry!.id, voiceCommandId }))._id) }; break;
        case 'claim.refuse': await refusePaid(a.entry!.id); break;
        case 'invoice.cancel': ref = { cancellationId: String((await cancelInvoice({ id: a.entry!.id, reason: p.reason, voiceCommandId }))._id) }; break;
        case 'payment.cancel': ref = { cancellationId: String((await cancelPayment({ id: a.entry!.id, reason: p.reason, voiceCommandId }))._id) }; break;
        case 'order.finished': case 'order.change': await changeOrderLine({ id: a.entry!.id, productId: a.product!.id!, qty: a.type === 'order.finished' ? 0 : p.qty }); break;
        case 'order.accept': case 'order.refuse': case 'order.ready': case 'order.onway': case 'order.delivered': {
          const o = await moveOrder({ id: a.entry!.id, to: a.order!.to!, by: 'owner', reason: p.reason ?? undefined, voiceCommandId, ...(['order.accept', 'order.delivered'].includes(a.type) && { expectedTotal: a.total }) });
          ref = { orderId: o.id, status: o.status, invoiceNumber: o.invoiceNumber };
          break;
        }
        case 'cash.opening': await setOpening({ amount: p.amount, voiceCommandId }); break;
        case 'cash.out': ref = { cashId: String((await takeCash({ amount: p.amount, reason: p.reason ?? undefined, voiceCommandId }))._id) }; break;
        case 'cash.cancel': await cancelCash({ id: a.entry!.id, voiceCommandId }); break;
        case 'day.close': { const c = await closeDay({ counted: p.amount, voiceCommandId }); ref = { expected: c.expected, counted: c.counted }; break; }
        case 'orders.close': case 'orders.open': await setOrdersClosed(a.type === 'orders.close'); break;
        case 'reminder.send': {
          const r = await sendReminder({ customerId: await customerId(a), voiceCommandId });
          ref = { reminderId: String(r._id), amountDue: r.amountDue };
          break;
        }
        case 'message.send': {
          const m = await sendMessage({ customerId: await customerId(a), from: 'owner', text: p.text });
          ref = { messageId: m.id, text: m.text };
          break;
        }
        default:
          throw new Error(`not a change action: ${a.type}`);
      }
      results.push({ type: a.type, ok: true, ref: { ...ref, ...(a.customer && { customerId: await customerId(a) }) } });
    } catch (err) {
      const e = err instanceof AppError ? { code: err.code, message: err.message } : { code: 'INTERNAL', message: 'Could not complete this action' };
      results.push({ type: a.type, ok: false, error: e });
    }
  }
  return results;
}
