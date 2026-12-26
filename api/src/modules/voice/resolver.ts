// Stage after validation: turn names into database records and decide what to ask the owner.
//
//   missing / invalid value   -> clarification question ("What is the price of the dupatta?")
//   ambiguous or unknown name -> choice ("Which Ahmed?" ... or "Add new customer")
//   rule would fail           -> rejected with a clear reason (paying more than owed, not enough stock)
//   otherwise                 -> resolved actions for the confirmation card (or an answer, for questions)
//
// Everything here only reads. Nothing is written before the owner confirms.
import { dueOf } from '../khata/credit';
import { openClaim } from '../chat/claims';
import { Payment } from '../payments/payment.module';
import { dateOf } from '../../platform/time';
import { type ActionKind, type ActionType, type ValidatedAction } from './catalogue';
import { Customer } from '../customers/customer.model';
import { findByName, findBySound } from '../customers/customer.service';
import { Product } from '../products/product.model';
import { findProductByName } from '../products/product.service';
import { Invoice } from '../invoices/invoice.model';
import { findOpenBill } from '../bills/bill.module';
import { CHANGEABLE, OPEN, Order, nextSteps, type OrderStatus } from '../orders/order.model';
import { orderLineTotal, orderTotal } from '../orders/order.service';
import { drawer, lastCashOut } from '../cash/cash.module';
import { inUnitOf } from './units';
import { commonItemFor } from '../products/commonItems';
import { nameSound, normalizeName } from '../../platform/text';

export interface Message { code: string; text: string; vars?: Record<string, unknown> }
export interface Ref { id?: string; name: string; isNew?: boolean }
export interface ResolvedItem { productId?: string; name: string; qty: number; unitPrice?: number | null; lineTotal?: number; isNew?: boolean; unit?: string; image?: string | null; lineId?: string; finished?: boolean }
export interface ResolvedAction {
  type: ActionType; kind: ActionKind; params: Record<string, any>;
  index: number;   // its place in the command, to change one part of it later
  customer?: Ref & { due?: number; phone?: string | null };
  product?: Ref & { stockQty?: number; unit?: string; price?: number | null };
  items?: ResolvedItem[];
  total?: number;
  bill?: { id: string; given: number | null };   // the open bill this action finishes
  lineId?: string;                               // the line of the open bill this action changes
  invoice?: { id: string; number: string; balance: number };
  entry?: { id: string };                        // the bill, payment, request or order this action is about
  drawer?: { expected: number; difference: number };
  order?: { deliver: string; pay: string; address: string | null; to?: OrderStatus };
}
export interface ChoiceOption { id: string; label: string; detail?: string }
export type Resolution =
  | { state: 'ready'; actions: ResolvedAction[]; notes: Message[] }
  | { state: 'clarify'; clarification: { actionIndex: number; missing: string[]; invalid: string[]; question: Message; options?: string[] } }
  | { state: 'choose'; choice: { actionIndex: number; path: string; entity: 'customer' | 'product'; query: string; options: ChoiceOption[]; allowNew: boolean; question: Message } }
  | { state: 'reject'; message: Message };

export type Overrides = Record<string, string>; // `${actionIndex}:${path}` -> record id | 'new'

const NEW = 'new';
/** From which steps an order action is possible. */
const ORDER_FROM: Record<string, OrderStatus[]> = {
  'order.accept': ['new'], 'order.refuse': OPEN, 'order.ready': ['accepted'], 'order.onway': ['ready'], 'order.delivered': ['onway', 'ready'], 'order.finished': CHANGEABLE, 'order.change': CHANGEABLE,
};
const ORDER_TO: Record<string, OrderStatus> = { 'order.accept': 'accepted', 'order.ready': 'ready', 'order.onway': 'onway', 'order.delivered': 'delivered' };
type OrderRow = NonNullable<Awaited<ReturnType<typeof findOrder>>>;
const findOrder = (filter: object) => Order.findOne(filter).sort({ createdAt: 1 }).lean();
class Stop { constructor(public result: Exclude<Resolution, { state: 'ready' }>) {} }

/** The names of the products in this shop's inventory, for the owner to pick from. */
const productNames = async () => (await Product.find({}, { name: 1 }).sort({ name: 1 }).limit(40).lean()).map((p) => p.name);

// ------------------------------------------------------------------ questions
const FIELD_LABEL: Record<string, string> = {
  customerName: 'customer name', name: 'name', productName: 'product', amount: 'amount',
  unitPrice: 'price', qty: 'quantity', text: 'message', items: 'items', phone: 'phone number',
  newName: 'new name', price: 'price', date: 'date', period: 'period', method: 'payment method', invoiceNumber: 'bill number',
};
function fieldOf(path: string) { return path.replace(/^.*\./, '').replace(/\[\d+\]$/, ''); }
function itemNameAt(a: ValidatedAction, path: string) {
  const m = /^items\[(\d+)\]\./.exec(path);
  return m ? a.params.items?.[Number(m[1])]?.productName ?? 'the item' : a.params.productName ?? a.params.name ?? 'it';
}
function question(a: ValidatedAction, path: string, invalid: boolean): Message {
  const field = fieldOf(path);
  if (invalid) return { code: 'REPEAT_FIELD', text: `Please say the ${FIELD_LABEL[field] ?? field} again.`, vars: { field } };
  const product = itemNameAt(a, path);
  switch (field) {
    case 'customerName': return { code: 'ASK_CUSTOMER', text: 'Which customer?' };
    case 'productName': return { code: 'ASK_PRODUCT', text: 'Which product?' };
    case 'name': return a.type === 'product.create' ? { code: 'ASK_PRODUCT_NAME', text: 'What is the product name?' } : { code: 'ASK_NAME', text: 'What is the name?' };
    case 'unit': return { code: 'ASK_UNIT', text: 'What is the unit? (piece, packet, kg, ...)' };
    case 'paid': return { code: 'ASK_PAID', text: 'Is it paid, or to be paid?' };
    case 'amount': return { code: 'ASK_AMOUNT', text: 'How much, in rupees?' };
    case 'unitPrice': case 'price': return { code: 'ASK_PRICE', text: `What is the price of ${product}?`, vars: { product } };
    case 'qty': return { code: 'ASK_QTY', text: `How many ${product}?`, vars: { product } };
    case 'text': return { code: 'ASK_MESSAGE', text: 'What should the message say?' };
    case 'items': return { code: 'ASK_ITEMS', text: 'What was bought?' };
    case 'reason': return { code: 'ASK_REASON', text: 'Why?' };
    case 'phone': return { code: 'ASK_PHONE', text: 'What is the phone number?' };
    case 'newName': return { code: 'ASK_WHAT_TO_CHANGE', text: 'What should be changed?' };
    default: return { code: 'ASK_DETAIL', text: `Please tell me the ${FIELD_LABEL[field] ?? field}.`, vars: { field } };
  }
}

// ------------------------------------------------------------------ lookups
const customerOption = async (c: { _id: unknown; name: string; phone?: string | null }) => {
  const due = await dueOf(String(c._id));
  return { id: String(c._id), label: c.name, detail: [c.phone ? `…${c.phone.slice(-4)}` : null, due ? `owes Rs ${due}` : null].filter(Boolean).join(' · ') || undefined };
};

// ------------------------------------------------------------------ main
export async function resolve(validated: ValidatedAction[], overrides: Overrides = {}, chatCustomerId?: string): Promise<Resolution> {
  const real = validated.filter((a) => a.kind !== 'none');
  const none = validated.filter((a) => a.kind === 'none');
  const chat = chatCustomerId ? await Customer.findById(chatCustomerId).lean() : null;   // the customer whose chat is open
  const notes: Message[] = [];
  const openBill = validated.some((a) => a.type.startsWith('bill.')) ? await findOpenBill() : null;
  if (!real.length) {
    const unsupported = none.find((a) => a.type === 'unsupported');
    return { state: 'reject', message: unsupported
      ? { code: 'UNSUPPORTED', text: 'Sorry, I cannot do that yet.', vars: { request: unsupported.params.request ?? null } }
      : { code: 'UNRELATED', text: 'That is not about your business. Please say a business command.' } };
  }
  if (none.length) notes.push({ code: 'PART_IGNORED', text: 'Part of what you said is not something I can do; I ignored that part.' });

  // 1. Missing or invalid values: ask, never guess.
  for (const [i, a] of real.entries()) {
    const first = a.invalid[0] ?? a.missing[0];
    if (first) {
      // No item named in a sale: show the inventory so the owner can pick one.
      const options = first === 'items' ? await productNames() : undefined;
      return { state: 'clarify', clarification: { actionIndex: i, missing: a.missing, invalid: a.invalid, question: question(a, first, !!a.invalid.length), ...(options && { options }) } };
    }
  }

  // 2. Names -> records.
  const newCustomers = new Map<string, number>();   // normalised name -> action index creating it
  const saleTotals = new Map<string, number>();     // customer key -> total of bills created in this command
  const orders = new Map<string, OrderRow>();        // customer -> the order this command is about
  const out: ResolvedAction[] = [];
  try {
    for (const [i, a] of real.entries()) {
      const r: ResolvedAction = { index: i, type: a.type, kind: a.kind, params: a.params };
      const ov = (path: string) => overrides[`${i}:${path}`];
      const cust = async (path: string, name: string, mode: 'sale' | 'existing' | 'query') => {
        const key = normalizeName(name);
        const o = ov(path);
        if (o === NEW && mode === 'sale') { newCustomers.set(key, i); return { name, isNew: true }; }
        if (o && o !== NEW) {
          const c = await Customer.findById(o).lean();
          if (c) return { id: String(c._id), name: c.name, phone: c.phone ?? null };
        }
        // The open chat's customer: the same name always means that customer, even if others share it.
        if (chat && key === normalizeName(chat.name)) return { id: String(chat._id), name: chat.name, phone: chat.phone ?? null };
        if (newCustomers.has(key)) return { name, isNew: true };
        let matches = await findByName(name);
        if (matches.length === 1) return { id: String(matches[0]._id), name: matches[0].name, phone: matches[0].phone ?? null };
        if (!matches.length && chat && nameSound(name) === nameSound(chat.name)) return { id: String(chat._id), name: chat.name, phone: chat.phone ?? null };
        if (!matches.length) matches = await findBySound(name);   // "Ahmed" saved, "احمد" spoken: ask, do not assume
        if (!matches.length && mode === 'query') return { name };
        if (!matches.length && mode === 'existing') throw new Stop({ state: 'reject', message: { code: 'NO_SUCH_CUSTOMER', text: `There is no customer named ${name}.`, vars: { name } } });
        throw new Stop({ state: 'choose', choice: {
          actionIndex: i, path, entity: 'customer', query: name, options: await Promise.all(matches.map(customerOption)), allowNew: mode === 'sale',
          question: matches.length ? { code: 'CHOOSE_CUSTOMER', text: `Which ${name}?`, vars: { name } } : { code: 'NEW_CUSTOMER', text: `${name} is not a customer yet. Add as a new customer?`, vars: { name } },
        } });
      };
      const prod = async (path: string, name: string, mode: 'sale' | 'bill' | 'create' | 'existing') => {
        const o = ov(path);
        if (o === NEW) return { name, isNew: true };
        if (o) { const p = await Product.findById(o).lean(); if (p) return p; }
        const matches = await findProductByName(name);
        if (matches.length === 1) return matches[0];
        if (!matches.length) {
          if (mode === 'existing') throw new Stop({ state: 'reject', message: { code: 'NO_SUCH_PRODUCT', text: `There is no product named ${name}.`, vars: { name } } });
          // A sale only uses items in the inventory: say so, and offer the list.
          if (mode === 'sale') throw new Stop({ state: 'clarify', clarification: { actionIndex: i, missing: [path], invalid: [], question: { code: 'NOT_IN_INVENTORY', text: `${name} is not in your inventory. Choose from the list.`, vars: { name } }, options: await productNames() } });
          return { name, isNew: true };
        }
        throw new Stop({ state: 'choose', choice: {
          actionIndex: i, path, entity: 'product', query: name, allowNew: mode !== 'existing',
          options: matches.map((p) => ({ id: String(p._id), label: p.name, detail: `${p.stockQty} ${p.unit}${p.price != null ? ` · Rs ${p.price}` : ''}` })),
          question: { code: 'CHOOSE_PRODUCT', text: `Which ${name}?`, vars: { name } },
        } });
      };
      const p = a.params;
      const dueFor = async (c: Ref) => (c.id ? await dueOf(c.id) : 0) + (saleTotals.get(c.id ?? normalizeName(c.name)) ?? 0);

      switch (a.type) {
        case 'customer.create': {
          // "Add Ahmed" next to a bill for Ahmed, when Ahmed already exists once: the bill is what was meant.
          const sameNameElsewhere = real.some((b) => b !== a && !!b.params.customerName && normalizeName(b.params.customerName) === normalizeName(p.name));
          if (!p.phone && sameNameElsewhere && (await findByName(p.name)).length === 1) continue;
          // The phone number is how the customer logs in, so ask for it. The owner may skip it.
          if (!p.phone && ov('phone') !== 'skip') return { state: 'clarify', clarification: { actionIndex: i, missing: ['phone'], invalid: [], question: question(a, 'phone', false) } };
          if (p.phone && (await Customer.exists({ phone: p.phone }))) throw new Stop({ state: 'reject', message: { code: 'DUPLICATE_PHONE', text: 'A customer with this phone number already exists.' } });
          if ((await findByName(p.name)).some((c) => normalizeName(c.name) === normalizeName(p.name))) notes.push({ code: 'SAME_NAME_EXISTS', text: `You already have a customer named ${p.name}.`, vars: { name: p.name } });
          newCustomers.set(normalizeName(p.name), i);
          r.customer = { name: p.name, isNew: true, phone: p.phone ?? null };
          break;
        }
        case 'customer.update':
          if (!p.newName && !p.phone && !p.promiseDate && !p.address && !p.familyName) return { state: 'clarify', clarification: { actionIndex: i, missing: ['newName'], invalid: [], question: question(a, 'newName', false) } };
          if (p.promiseDate) {
            p.promiseDate = dateOf(p.promiseDate);
            if (p.promiseDate < dateOf('today')) throw new Stop({ state: 'reject', message: { code: 'PROMISE_PAST', text: 'That day has already passed.' } });
          }
          r.customer = await cust('customerName', p.customerName, 'existing');
          break;
        case 'product.create':
          if ((await findProductByName(p.name)).some((x) => x.nameNormalized === normalizeName(p.name))) throw new Stop({ state: 'reject', message: { code: 'PRODUCT_EXISTS', text: `${p.name} is already in your products.`, vars: { name: p.name } } });
          r.product = { name: p.name, isNew: true, unit: p.unit ?? 'piece', price: p.price ?? null, stockQty: p.stockQty ?? 0 };
          break;
        case 'product.update': {
          if (p.price == null && !p.newName && !p.unit && !p.category && !p.expiry) return { state: 'clarify', clarification: { actionIndex: i, missing: ['price'], invalid: [], question: question(a, 'price', false) } };
          if (p.expiry) p.expiry = dateOf(p.expiry);
          const x = await prod('productName', p.productName, 'existing') as any;
          r.product = { id: String(x._id), name: x.name, stockQty: x.stockQty, unit: x.unit, price: x.price ?? null };
          break;
        }
        case 'shopping.set': case 'shopping.remove': {
          const x = await prod('productName', p.productName, 'existing') as any;
          r.product = { id: String(x._id), name: x.name, stockQty: x.stockQty, unit: x.unit, price: x.price ?? null };
          break;
        }
        case 'stock.add': case 'stock.reduce': case 'stock.adjust': {
          const x = await prod('productName', p.productName, a.type === 'stock.add' ? 'create' : 'existing') as any;
          r.product = x.isNew ? { name: x.name, isNew: true, stockQty: 0, unit: 'piece', price: null } : { id: String(x._id), name: x.name, stockQty: x.stockQty, unit: x.unit, price: x.price ?? null };
          if (a.type === 'stock.reduce' && p.qty > (r.product.stockQty ?? 0)) {
            throw new Stop({ state: 'reject', message: { code: 'INSUFFICIENT_STOCK', text: `Only ${r.product.stockQty} ${r.product.unit} of ${r.product.name} in stock.`, vars: { product: r.product.name, available: r.product.stockQty } } });
          }
          break;
        }
        case 'invoice.create': {
          r.customer = await cust('customerName', p.customerName, 'sale');
          r.items = [];
          const single = (p.items as any[]).length === 1;
          for (const [k, it] of (p.items as any[]).entries()) {
            const x = await prod(`items[${k}].productName`, it.productName, 'sale') as any;
            const unitPrice = it.unitPrice ?? (x.isNew ? null : x.price ?? null);
            if (unitPrice == null) {
              return { state: 'clarify', clarification: { actionIndex: i, missing: [`items[${k}].unitPrice`], invalid: [], question: question(a, `items[${k}].unitPrice`, false) } };
            }
            // One item and a bill amount, no quantity: quantity = amount / price, to 3 decimals (1000 at 1200 = 0.833).
            const qty = it.qty != null ? inUnitOf(it.qty, it.unit, x.unit) : (single && p.amount != null ? Math.round((p.amount / unitPrice) * 1000) / 1000 : null);
            if (qty == null) {
              return { state: 'clarify', clarification: { actionIndex: i, missing: [`items[${k}].qty`], invalid: [], question: question(a, `items[${k}].qty`, false) } };
            }
            if (!x.isNew && qty > x.stockQty) {
              // The goods are in the owner's hand, whatever the stock says: warn, and let the owner decide.
              notes.push({ code: 'LOW_STOCK', text: `Only ${x.stockQty} ${x.unit} of ${x.name} in stock.`, vars: { product: x.name, available: x.stockQty } });
            }
            r.items.push(x.isNew ? { name: it.productName, qty, unitPrice, lineTotal: Math.round(qty * unitPrice), isNew: true }
              : { productId: String(x._id), name: x.name, qty, unitPrice, lineTotal: Math.round(qty * unitPrice), unit: x.unit, image: x.image ?? null });
          }
          r.total = r.items.reduce((s, it) => s + (it.lineTotal ?? 0), 0);
          const key = r.customer.id ?? normalizeName(r.customer.name);
          saleTotals.set(key, (saleTotals.get(key) ?? 0) + r.total);
          break;
        }
        case 'bill.add':
          r.items = [];
          for (const [k, it] of (p.items as any[]).entries()) {
            const x = await prod(`items[${k}].productName`, it.productName, 'bill') as any;
            const unitPrice = it.unitPrice ?? (x.isNew ? null : x.price ?? null);
            const ask = unitPrice == null ? 'unitPrice' : it.qty == null ? 'qty' : null;
            if (ask) return { state: 'clarify', clarification: { actionIndex: i, missing: [`items[${k}].${ask}`], invalid: [], question: question(a, `items[${k}].${ask}`, false) } };
            const qty = inUnitOf(it.qty, it.unit, x.unit);
            r.items.push({ productId: x.isNew ? undefined : String(x._id), name: x.name, qty, unitPrice: it.unitPrice, isNew: x.isNew, unit: x.unit });
          }
          break;
        case 'bill.change': case 'bill.remove': {
          const wanted = normalizeName(p.productName), known = commonItemFor(p.productName)?.key;
          const line = openBill?.lines.find((l) => normalizeName(l.name) === wanted) ?? openBill?.lines.find((l) => normalizeName(l.name).startsWith(wanted) || (known && commonItemFor(l.name)?.key === known));
          if (!line) throw new Stop({ state: 'reject', message: { code: 'NOT_ON_BILL', text: `${p.productName} is not on the bill.`, vars: { product: p.productName } } });
          r.lineId = String(line._id);
          if (a.type === 'bill.change' && p.unit && line.productId) p.qty = inUnitOf(p.qty, p.unit, (await Product.findById(line.productId).lean())?.unit);
          break;
        }
        case 'bill.hold': case 'bill.cash': case 'bill.khata':
          if (!openBill?.lines.length && !real.some((b) => b.type === 'bill.add')) throw new Stop({ state: 'reject', message: { code: 'EMPTY_BILL', text: 'There is nothing on the bill.' } });
          if (a.type === 'bill.khata') r.customer = await cust('customerName', p.customerName, 'sale');
          break;   // the items and total are read from the bill after the items said now are on it (pipeline.ts)
        case 'invoice.discount': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          const inv = await Invoice.findOne({ customerId: r.customer.id, balance: { $gt: 0 }, ...(p.invoiceNumber && { invoiceNumber: String(p.invoiceNumber).toUpperCase() }) }).sort({ date: -1 }).lean();
          if (!inv) throw new Stop({ state: 'reject', message: { code: 'NO_UNPAID_BILL', text: `${r.customer.name} has no unpaid bill.`, vars: { name: r.customer.name } } });
          if (p.amount > inv.balance) throw new Stop({ state: 'reject', message: { code: 'DISCOUNT_TOO_LARGE', text: `The bill has only Rs ${inv.balance} left.`, vars: { balance: inv.balance } } });
          r.invoice = { id: String(inv._id), number: inv.invoiceNumber, balance: inv.balance };
          break;
        }
        case 'payment.record': case 'reminder.send': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          r.customer.due = await dueFor(r.customer);
          if (!r.customer.due) throw new Stop({ state: 'reject', message: { code: 'NO_DUES', text: `${r.customer.name} has nothing to pay.`, vars: { name: r.customer.name } } });
          if (a.type === 'payment.record' && p.amount > r.customer.due) {
            throw new Stop({ state: 'reject', message: { code: 'OVERPAYMENT', text: `${r.customer.name} owes only Rs ${r.customer.due}.`, vars: { name: r.customer.name, due: r.customer.due } } });
          }
          break;
        }
        case 'khata.opening':
          r.customer = await cust('customerName', p.customerName, 'sale');
          if (r.customer.id && (await Customer.findById(r.customer.id).lean())?.openingId) throw new Stop({ state: 'reject', message: { code: 'OPENING_EXISTS', text: `The old balance of ${r.customer.name} is already written.`, vars: { name: r.customer.name } } });
          break;
        case 'claim.accept': case 'claim.refuse': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          const claim = await openClaim(r.customer.id, ov('entry'));
          if (!claim) throw new Stop({ state: 'reject', message: { code: 'NO_CLAIM', text: `${r.customer.name} has no open request.`, vars: { name: r.customer.name } } });
          r.entry = { id: String(claim._id) };
          r.total = claim.amount!;
          const due = await dueOf(r.customer.id!);
          if (a.type === 'claim.accept' && r.total > due) throw new Stop({ state: 'reject', message: { code: due > 0 ? 'OVERPAYMENT' : 'NO_DUES', text: `${r.customer.name} owes only Rs ${due}.`, vars: { name: r.customer.name, due } } });
          break;
        }
        case 'invoice.cancel': case 'payment.cancel': {
          // The entry the owner pressed, the bill with this number, or the last one (of this customer).
          if (p.customerName) r.customer = await cust('customerName', p.customerName, 'existing');
          const of = r.customer?.id && { customerId: r.customer.id }, entry = ov('entry');
          const found = a.type === 'invoice.cancel'
            ? await Invoice.findOne({ status: { $ne: 'cancelled' }, ...(entry ? { _id: entry } : p.invoiceNumber ? { invoiceNumber: String(p.invoiceNumber).toUpperCase(), ...of } : { opening: { $ne: true }, ...of }) }).sort({ createdAt: -1 }).lean()
            : await Payment.findOne({ cancelledAt: null, ...(entry ? { _id: entry } : { ...of, ...(p.amount && { amount: p.amount }) }) }).sort({ createdAt: -1 }).lean();
          if (!found) throw new Stop({ state: 'reject', message: { code: 'NOTHING_TO_CANCEL', text: 'There is no such entry to cancel.' } });
          r.entry = { id: String(found._id) };
          if (found.customerId) r.customer = { id: String(found.customerId), name: found.customerName ?? '' };
          if ('items' in found) {
            r.invoice = { id: String(found._id), number: found.invoiceNumber, balance: found.balance };
            r.items = found.items.map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: l.lineTotal }));
            r.total = found.total;
          } else r.total = found.amount;
          break;
        }
        case 'order.accept': case 'order.refuse': case 'order.finished': case 'order.change': case 'order.ready': case 'order.onway': case 'order.delivered': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          const id = r.customer.id!, edit = a.type === 'order.finished' || a.type === 'order.change', entry = ov('entry');
          // "Accept Sana's order, there is no milk": both parts are about the order that is waiting.
          const from = edit && real.some((b) => b.type === 'order.accept') ? ORDER_FROM['order.accept'] : ORDER_FROM[a.type];
          let o = orders.get(id);
          if (!o || !from.includes(o.status)) o = (await findOrder({ customerId: id, status: { $in: from }, ...(entry && { _id: entry }) })) ?? undefined;
          const to = a.type === 'order.refuse' ? (o?.status === 'new' ? 'refused' : 'cancelled') : edit ? undefined : ORDER_TO[a.type];
          if (!o || (to && !nextSteps(o, 'owner').includes(to))) throw new Stop({ state: 'reject', message: { code: 'NO_ORDER', text: `${r.customer.name} has no order for this.`, vars: { name: r.customer.name } } });
          orders.set(id, o);
          r.entry = { id: String(o._id) };
          r.order = { deliver: o.deliver, pay: o.pay, address: o.address ?? null, to };
          if (edit) {
            const wanted = normalizeName(p.productName), known = commonItemFor(p.productName)?.key, chosen = ov('productName');
            const line = o.lines.find((l) => (chosen ? String(l.productId) === chosen : normalizeName(l.name) === wanted)) ?? o.lines.find((l) => normalizeName(l.name).startsWith(wanted) || (known && commonItemFor(l.name)?.key === known));
            if (!line) throw new Stop({ state: 'reject', message: { code: 'NOT_ON_ORDER', text: `${p.productName} is not in the order.`, vars: { product: p.productName } } });
            if (a.type === 'order.change') p.qty = inUnitOf(p.qty, p.unit, line.unit ?? undefined);
            r.product = { id: String(line.productId), name: line.name, unit: line.unit ?? undefined };
            // The rest of this command, and the window, see the order as it will be.
            line.finished = a.type === 'order.finished';
            if (!line.finished) line.qty = p.qty;
          }
          break;
        }
        case 'cash.opening': case 'day.close': {
          const d = await drawer();
          if (d.counted !== null) throw new Stop({ state: 'reject', message: { code: 'DAY_CLOSED', text: "Today's account is already closed." } });
          if (a.type === 'day.close') r.drawer = { expected: d.expected, difference: p.amount - d.expected };
          break;
        }
        case 'cash.cancel': {
          const entry = ov('entry'), found = await lastCashOut(entry ? { _id: entry } : p.amount ? { amount: p.amount } : {});
          if (!found) throw new Stop({ state: 'reject', message: { code: 'NOTHING_TO_CANCEL', text: 'There is no such entry to cancel.' } });
          r.entry = { id: String(found._id) };
          r.total = found.amount;
          break;
        }
        case 'customer.account':
          r.customer = await cust('customerName', p.customerName, 'existing');
          break;
        case 'message.send':
          r.customer = await cust('customerName', p.customerName, 'existing');
          break;
        case 'invoice.search': case 'invoice.get':
          if (p.customerName) r.customer = await cust('customerName', p.customerName, 'query');
          break;
        default:
          break; // the remaining questions need no lookups
      }
      out.push(r);
    }
    // Orders: item changes come first, and the window shows the order after them.
    for (const r of out) {
      const o = r.order && orders.get(r.customer!.id!);
      if (!o || r.product) continue;   // a changed item shows only itself
      r.items = o.lines.map((l) => ({ productId: String(l.productId), name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: orderLineTotal(l), unit: l.unit ?? undefined, image: l.image ?? null, finished: !!l.finished }));
      r.total = orderTotal(o.lines);
      if (r.type === 'order.accept') {
        if (o.lines.every((l) => l.finished)) throw new Stop({ state: 'reject', message: { code: 'EMPTY_ORDER', text: 'Nothing is left in this order.' } });
        const have = new Map((await Product.find({ _id: { $in: o.lines.map((l) => l.productId) } }).lean()).map((x) => [String(x._id), x]));
        for (const l of o.lines) { const x = have.get(String(l.productId)); if (x && !l.finished && l.qty > x.stockQty) notes.push({ code: 'LOW_STOCK', text: `Only ${x.stockQty} ${x.unit} of ${x.name} in stock.`, vars: { product: x.name, available: x.stockQty } }); }
      }
    }
    const first = (r: ResolvedAction) => (r.type === 'order.finished' || r.type === 'order.change' ? 0 : 1);
    out.sort((x, y) => first(x) - first(y));
  } catch (e) {
    if (e instanceof Stop) return e.result;
    throw e;
  }
  return { state: 'ready', actions: out, notes };
}

