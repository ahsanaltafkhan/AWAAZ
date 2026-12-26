// The action catalogue: the ONLY things a voice command can ever do.
//
// One descriptor per action generates three things, so they can never drift apart:
//   1. the text and JSON Schema given to the AI, so it knows what it may answer,
//   2. the strict structural check applied to whatever JSON the AI returns,
//   3. the per-field business validation (amounts are positive whole rupees, phones are valid, ...).
// AI output is data, never code: anything that is not exactly one of these shapes is rejected.
import { z } from 'zod';
import * as S from '../../platform/schemas';
import { CATEGORIES } from '../products/commonItems';
import { UNITS } from '../products/product.model';
import { PAYMENT_METHODS } from '../payments/payment.module';
import { KEYWORDS } from './keywords';

type Field =
  | { kind: 'text' | 'message' | 'phone' | 'money' | 'qty' | 'date'; required?: boolean; zero?: boolean; description: string }   // zero: "nothing in the drawer" is an answer
  | { kind: 'enum'; values: readonly string[]; required?: boolean; description: string }
  | { kind: 'items'; item: Record<string, Field>; required?: boolean; description: string };

const f = {
  text: (description: string, required = false): Field => ({ kind: 'text', description, required }),
  phone: (description = 'mobile number, digits only', required = false): Field => ({ kind: 'phone', description, required }),
  money: (description: string, required = false, zero = false): Field => ({ kind: 'money', description, required, zero }),
  qty: (description = 'quantity', required = false): Field => ({ kind: 'qty', description, required }),
  date: (description = '"today", "yesterday" or YYYY-MM-DD'): Field => ({ kind: 'date', description }),
  enumOf: (values: readonly string[], description: string, required = false): Field => ({ kind: 'enum', values, description, required }),
  items: (item: Record<string, Field>, description: string): Field => ({ kind: 'items', item, description, required: true }),
};

/** change: business records, needs confirmation. bill: the unsaved bill on the screen, done at once. query: read-only. none: nothing to do. */
export type ActionKind = 'change' | 'bill' | 'query' | 'none';
export interface ActionDef { kind: ActionKind; description: string; params: Record<string, Field> }

const saleItem = { productName: f.text('product or item name', true), qty: f.qty('quantity; can be a decimal such as 0.5 or 1.25; 1 if the owner says "a" or "one"; leave out if the owner only gave the bill amount'), unitPrice: f.money('price per unit in rupees, only if the owner said it') };
const billItem = { ...saleItem, unit: f.enumOf(UNITS, 'only if the owner said a unit: "250 gram" is qty 250, unit gram; "half a kilo" is qty 0.5, unit kg') };
const takenBy = f.text('family member who took the items, if said ("Ali took it")');
const PERIODS = ['today', 'week', 'month', 'all'] as const;

export const CATALOGUE = {
  // ---- changes (always need the owner's confirmation)
  'customer.create': { kind: 'change', description: 'Add a new customer', params: { name: f.text('customer name', true), phone: f.phone() } },
  'customer.update': { kind: 'change', description: "Change a customer's name or phone, or write the day they promised to pay, their address, or a family member who may buy on their khata", params: { customerName: f.text('current customer name', true), newName: f.text('new name'), phone: f.phone('new mobile number'), promiseDate: f.date('the day they promised to pay, "today", "tomorrow" or YYYY-MM-DD'), address: f.text('address'), familyName: f.text('name of the family member who may buy') } },
  'khata.opening': { kind: 'change', description: 'Write the old balance from the paper khata', params: { customerName: f.text('customer name', true), amount: f.money('old balance in rupees', true) } },
  'product.create': { kind: 'change', description: 'Add a new product', params: { name: f.text('product name', true), unit: f.enumOf(UNITS, 'unit: piece, packet, kg, gram, litre, metre, dozen, box, bag, bottle or suit', true), price: f.money('selling price per unit', true), stockQty: f.qty('opening stock') } },
  'product.update': { kind: 'change', description: "Change a product's price (\"potatoes are now 90\"), name, unit, kind or expiry date", params: { productName: f.text('current product name', true), price: f.money('new selling price per unit'), newName: f.text('new name'), unit: f.enumOf(UNITS, 'unit'), category: f.enumOf(CATEGORIES, 'kind of item'), expiry: f.date('expiry date, YYYY-MM-DD') } },
  'product.starter': { kind: 'change', description: 'Add the common kiryana items to a new shop, without prices', params: {} },
  'shopping.set': { kind: 'change', description: 'Write an item on the list of things to buy from the wholesaler', params: { productName: f.text('product name', true), qty: f.qty('quantity to buy', true) } },
  'shopping.remove': { kind: 'change', description: 'Take an item off the list of things to buy', params: { productName: f.text('product name', true) } },
  'stock.add': { kind: 'change', description: 'Stock came in', params: { productName: f.text('product name', true), qty: f.qty('quantity added', true), unitPrice: f.money('selling price per unit, if said') } },
  'stock.reduce': { kind: 'change', description: 'Stock went out (damaged, used, lost)', params: { productName: f.text('product name', true), qty: f.qty('quantity removed', true), reason: f.text('reason') } },
  'stock.adjust': { kind: 'change', description: 'Set stock to the counted quantity', params: { productName: f.text('product name', true), qty: f.qty('counted quantity now in stock', true) } },
  'invoice.create': { kind: 'change', description: 'Sale to a customer (creates a bill)', params: { customerName: f.text('customer name', true), items: f.items(billItem, 'items sold'), amount: f.money('total bill amount in rupees, when the owner gives an amount and no quantity (for one item the quantity is worked out from it)'), paid:f.enumOf(['paid', 'unpaid'], 'paid now (paid) or to be paid later (unpaid)', true), takenBy } },
  'invoice.discount': { kind: 'change', description: 'Discount on a bill', params: { customerName: f.text('customer name', true), amount: f.money('discount in rupees', true), invoiceNumber: f.text('bill number like INV-000012, if said') } },
  'payment.record': { kind: 'change', description: 'Customer paid money', params: { customerName: f.text('customer name', true), amount: f.money('amount paid in rupees', true), method: f.enumOf(PAYMENT_METHODS, 'how they paid') } },
  'invoice.cancel': { kind: 'change', description: 'Cancel a bill that was written by mistake or whose items came back', params: { customerName: f.text('customer name'), invoiceNumber: f.text('bill number like INV-000012, if said'), reason: f.text('why, in the owner\'s words', true) } },
  'payment.cancel': { kind: 'change', description: 'Cancel a payment that was written by mistake', params: { customerName: f.text('customer name'), amount: f.money('amount of that payment, if said'), reason: f.text('why, in the owner\'s words', true) } },
  'claim.accept': { kind: 'change', description: 'Accept a customer\'s "I paid" request: the money really came', params: { customerName: f.text('customer name', true) } },
  'claim.refuse': { kind: 'change', description: 'Refuse a customer\'s "I paid" request: the money did not come', params: { customerName: f.text('customer name', true) } },
  'message.send': { kind: 'change', description: 'Send a chat message to a customer', params: { customerName: f.text('customer name', true), text: { kind: 'message', required: true, description: 'the message, as the owner would say it to the customer' } } },
  'reminder.send': { kind: 'change', description: 'Send a payment reminder to a customer', params: { customerName: f.text('customer name', true) } },
  // ---- orders that customers sent from their own page
  'order.accept': { kind: 'change', description: "Accept a customer's order. If an item is not there, add order.finished for it too", params: { customerName: f.text('customer name', true) } },
  'order.refuse': { kind: 'change', description: "Refuse or cancel a customer's order", params: { customerName: f.text('customer name', true), reason: f.text('why, if said') } },
  'order.finished': { kind: 'change', description: "An item of a customer's order is finished in the shop", params: { customerName: f.text('customer name', true), productName: f.text('product name', true) } },
  'order.change': { kind: 'change', description: "Change the quantity of an item in a customer's order", params: { customerName: f.text('customer name', true), productName: f.text('product name', true), qty: f.qty('new quantity', true), unit: billItem.unit } },
  'order.ready': { kind: 'change', description: "A customer's order is packed and ready", params: { customerName: f.text('customer name', true) } },
  'order.onway': { kind: 'change', description: "A customer's order left the shop and is on the way", params: { customerName: f.text('customer name', true) } },
  'order.delivered': { kind: 'change', description: "A customer got their order", params: { customerName: f.text('customer name', true) } },
  'orders.close': { kind: 'change', description: 'Take no online orders for now', params: {} },
  'orders.open': { kind: 'change', description: 'Take online orders again', params: {} },
  // ---- the cash drawer and the end of the day
  'cash.opening': { kind: 'change', description: 'How much cash was in the drawer when the shop opened today', params: { amount: f.money('cash at opening in rupees', true, true) } },
  'cash.out': { kind: 'change', description: 'The owner took cash out of the drawer (for home, a supplier, a bill)', params: { amount: f.money('rupees taken out', true), reason: f.text('what for, if said') } },
  'cash.cancel': { kind: 'change', description: 'Cancel "cash taken out" that was written by mistake', params: { amount: f.money('the amount that was written, if said') } },
  'day.close': { kind: 'change', description: 'Close the day: the owner counted the cash in the drawer ("there are 17110 rupees in the drawer")', params: { amount: f.money('counted cash in rupees', true, true) } },
  // ---- the bill open on the sale screen
  'bill.add': { kind: 'bill', description: 'Put items on the open bill: the owner lists items and names NO customer ("two kilo potatoes, one tea, six eggs")', params: { items: f.items(billItem, 'items to add') } },
  'bill.change': { kind: 'bill', description: 'Change the quantity of an item already on the open bill', params: { productName: f.text('product name', true), qty: f.qty('new quantity', true), unit: billItem.unit } },
  'bill.remove': { kind: 'bill', description: 'Take an item off the open bill', params: { productName: f.text('product name', true) } },
  'bill.given': { kind: 'bill', description: 'How much cash the customer handed over, to work out the change; no customer is named', params: { amount: f.money('amount handed over in rupees', true) } },
  'bill.hold': { kind: 'bill', description: 'Put the open bill aside for later', params: {} },
  'bill.reopen': { kind: 'bill', description: 'Open the bill that was put aside', params: {} },
  'bill.cash': { kind: 'change', description: 'The open bill is paid in cash: finish it', params: {} },
  'bill.khata': { kind: 'change', description: 'Write the open bill in a customer\'s khata (to be paid later)', params: { customerName: f.text('customer name', true), takenBy } },
  // ---- questions (read-only: answered from MongoDB straight away, no confirmation)
  'customer.account': { kind: 'query', description: 'The account of one customer: what they owe, took and paid', params: { customerName: f.text('customer name', true) } },
  'customer.search': { kind: 'query', description: 'Find customers', params: { query: f.text('name to look for') } },
  'report.collect': { kind: 'query', description: 'From whom to collect money today: promises for today, then the oldest debts', params: {} },
  'report.orders': { kind: 'query', description: 'Which orders came from customers', params: {} },
  'report.shopping': { kind: 'query', description: 'What should be bought from the wholesaler', params: {} },
  'product.search': { kind: 'query', description: 'Find products / check stock of a product', params: { query: f.text('product name') } },
  'invoice.search': { kind: 'query', description: 'List bills', params: { customerName: f.text('customer name'), status: f.enumOf(['unpaid', 'partly_paid', 'paid'], 'bill status') } },
  'invoice.get': { kind: 'query', description: 'Show one bill (by number, or a customer\'s last bill)', params: { invoiceNumber: f.text('bill number like INV-000012'), customerName: f.text('customer name, for their last bill') } },
  'report.daily_sales': { kind: 'query', description: 'Sales of a day', params: { date: f.date() } },
  'report.pending_dues': { kind: 'query', description: 'Who owes money / total dues', params: {} },
  'report.best_customer': { kind: 'query', description: 'Best customers by spending', params: { period: f.enumOf(PERIODS, 'period') } },
  'report.inventory': { kind: 'query', description: 'Stock report / low stock', params: {} },
  'report.daily_summary': { kind: 'query', description: 'Summary of the business day', params: { date: f.date() } },
  // ---- non-executable outcomes
  'unsupported': { kind: 'none', description: 'A business request this app cannot do', params: { request: f.text('what was asked, in English') } },
  'unrelated': { kind: 'none', description: 'Not about the business (chat, weather, jokes, ...)', params: {} },
} satisfies Record<string, ActionDef>;

export type ActionType = keyof typeof CATALOGUE;
export const ACTION_TYPES = Object.keys(CATALOGUE) as ActionType[];
export const MAX_ACTIONS = 5;
export const isChange = (t: ActionType) => CATALOGUE[t].kind === 'change';

// ---------------------------------------------------------------- 1. What the AI is told
/** The catalogue as short lines for the prompt: `payment.record: Customer paid money. customerName* (customer name), ...` */
export function catalogueText() {
  const fields = (params: Record<string, Field>): string => Object.entries(params)
    .map(([k, fd]) => `${k}${fd.required ? '*' : ''} (${fd.description}${fd.kind === 'items' ? `: ${fields(fd.item)}` : ''})`).join(', ');
  const keywords = (t: ActionType) => (KEYWORDS[t] ? ` Keywords (ur | pa | ps | sd | skr | en): ${KEYWORDS[t].join(' | ')}.` : '');
  return ACTION_TYPES.map((t) => `- ${t}: ${CATALOGUE[t].description}.${keywords(t)} ${fields(CATALOGUE[t].params) || 'no fields'}`).join('\n') + '\n* = needed';
}

function fieldSchema(fd: Field): object {
  switch (fd.kind) {
    case 'money': return { type: 'integer' };
    case 'qty': return { type: 'number' };
    case 'enum': return { type: 'string', enum: [...fd.values] };
    case 'items': return { type: 'array', maxItems: 20, items: objectSchema(fd.item) };
    default: return { type: 'string' };
  }
}
const objectSchema = (params: Record<string, Field>) => ({
  type: 'object', properties: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, fieldSchema(v)])),
});

/**
 * JSON Schema of the AI's answer. It lists every action type and every field once, because one
 * branch per action is too large for the model's schema limit. Which field belongs to which
 * action is checked strictly by validateIntent() below, so a mix-up is rejected, never executed.
 */
export function intentJsonSchema() {
  const allParams = Object.assign({}, ...Object.values(CATALOGUE).map((c) => c.params)) as Record<string, Field>;
  return {
    type: 'object', required: ['actions'],
    properties: { actions: { type: 'array', maxItems: MAX_ACTIONS, items: {
      type: 'object', required: ['type', 'params'],
      properties: { type: { type: 'string', enum: ACTION_TYPES }, params: objectSchema(allParams) },
    } } },
  };
}

// ---------------------------------------------------------------- 2 + 3. Validation of AI output
const fieldValidators: Record<Exclude<Field['kind'], 'enum' | 'items'>, z.ZodTypeAny> = {
  text: S.name,
  message: z.string().min(1).max(500),
  phone: S.phone,
  money: S.money,
  qty: S.qty,
  date: z.union([z.enum(['today', 'yesterday', 'tomorrow']), S.isoDate]),
};
const jsonTypeOk = (fd: Field, v: unknown) =>
  fd.kind === 'items' ? Array.isArray(v)
    : fd.kind === 'money' || fd.kind === 'qty' ? typeof v === 'number' && Number.isFinite(v)
      : typeof v === 'string';

export interface ValidatedAction {
  type: ActionType;
  kind: ActionKind;
  params: Record<string, any>;
  missing: string[];   // required but not said => ask the owner
  invalid: string[];   // said, but not a valid value (e.g. negative amount) => ask again
}
export type IntentResult = { ok: true; actions: ValidatedAction[] } | { ok: false; reason: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkParams(defs: Record<string, Field>, raw: Record<string, unknown>, prefix: string, out: ValidatedAction): Record<string, any> | string {
  const unknownKeys = Object.keys(raw).filter((k) => !Object.hasOwn(defs, k));   // not `k in defs`: that is true for "__proto__"
  if (unknownKeys.length) return `unknown field ${prefix}${unknownKeys[0]}`;
  const params: Record<string, any> = {};
  for (const [key, fd] of Object.entries(defs)) {
    const v = raw[key];
    const path = `${prefix}${key}`;
    if (v === undefined || v === null || v === '') { if (fd.required) out.missing.push(path); continue; }
    if (!jsonTypeOk(fd, v)) return `wrong type for ${path}`;
    if (fd.kind === 'items') {
      const arr = v as unknown[];
      if (arr.length === 0) { out.missing.push(path); continue; }
      if (arr.length > 20) return `too many ${path}`;
      const items = [];
      for (const [i, it] of arr.entries()) {
        if (!isPlainObject(it)) return `wrong type for ${path}[${i}]`;
        const r = checkParams(fd.item, it, `${path}[${i}].`, out);
        if (typeof r === 'string') return r;
        items.push(r);
      }
      params[key] = items;
      continue;
    }
    const validator = fd.kind === 'enum' ? z.enum(fd.values as [string, ...string[]]) : fd.kind === 'money' && fd.zero ? S.moneyOrZero : fieldValidators[fd.kind];
    const r = validator.safeParse(typeof v === 'string' ? v.trim() : v);
    if (r.success) params[key] = r.data; else out.invalid.push(path);
  }
  return params;
}

/** Strictly validates the AI's JSON. Never throws; anything unexpected => { ok: false }. */
export function validateIntent(raw: unknown): IntentResult {
  if (!isPlainObject(raw)) return { ok: false, reason: 'not an object' };
  const extra = Object.keys(raw).filter((k) => k !== 'actions');
  if (extra.length) return { ok: false, reason: `unknown top-level field ${extra[0]}` };
  const list = raw.actions;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, reason: 'no actions' };
  if (list.length > MAX_ACTIONS) return { ok: false, reason: `more than ${MAX_ACTIONS} actions` };
  const actions: ValidatedAction[] = [];
  for (const a of list) {
    if (!isPlainObject(a)) return { ok: false, reason: 'action is not an object' };
    const keys = Object.keys(a);
    if (keys.some((k) => k !== 'type' && k !== 'params')) return { ok: false, reason: 'unknown field in action' };
    if (typeof a.type !== 'string' || !Object.hasOwn(CATALOGUE, a.type)) return { ok: false, reason: `unknown action type ${String(a.type).slice(0, 40)}` };
    const type = a.type as ActionType;
    const rawParams = a.params ?? {};
    if (!isPlainObject(rawParams)) return { ok: false, reason: 'params is not an object' };
    const out: ValidatedAction = { type, kind: CATALOGUE[type].kind, params: {}, missing: [], invalid: [] };
    const params = checkParams(CATALOGUE[type].params as Record<string, Field>, rawParams, '', out);
    if (typeof params === 'string') return { ok: false, reason: params };
    out.params = params;
    actions.push(out);
  }
  return { ok: true, actions };
}
