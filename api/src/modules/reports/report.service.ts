// Answers to the owner's questions, computed from MongoDB with aggregation pipelines.
// Every pipeline is tenant-scoped by the plugin (it prepends { $match: { tenantId } }).
import { Invoice, SALES } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';
import { Product } from '../products/product.model';
import { Customer } from '../customers/customer.model';
import { dayRange, pktDate, periodStart } from '../../platform/time';
import { cached, cacheKeysForTenant } from './dashboardCache';
import { CashEntry, drawer } from '../cash/cash.module';
import { dues } from '../khata/credit';

const sumIn = async (model: typeof Invoice | typeof Payment, field: string, dateField: string, start: Date, end: Date, match: object) => {
  const [r] = await (model as typeof Invoice).aggregate([
    { $match: { [dateField]: { $gte: start, $lt: end }, ...match } },
    { $group: { _id: null, total: { $sum: `$${field}` }, count: { $sum: 1 } } },
  ]);
  return { total: r?.total ?? 0, count: r?.count ?? 0 };
};

export async function dailySales(date = pktDate()) {
  const { start, end } = dayRange(date);
  const [sales, cash, received] = await Promise.all([sumIn(Invoice, 'total', 'date', start, end, SALES), sumIn(Invoice, 'cashPaid', 'date', start, end, SALES), sumIn(Payment, 'amount', 'receivedAt', start, end, { cancelledAt: null })]);
  return { date, salesTotal: sales.total, invoiceCount: sales.count, paymentsReceived: received.total + cash.total, paymentCount: received.count };
}

export async function pendingDues(limit = 10) {
  const rows = await Invoice.aggregate([
    { $match: { balance: { $gt: 0 } } },
    { $group: { _id: '$customerId', customerName: { $first: '$customerName' }, due: { $sum: '$balance' }, invoices: { $sum: 1 }, oldest: { $min: '$date' } } },
    { $sort: { due: -1 } },
    { $facet: { top: [{ $limit: limit }], totals: [{ $group: { _id: null, total: { $sum: '$due' }, customers: { $sum: 1 } } }] } },
  ]);
  const { top, totals } = rows[0];
  return {
    totalDue: totals[0]?.total ?? 0,
    customerCount: totals[0]?.customers ?? 0,
    customers: top.map((r: any) => ({ customerId: r._id, customerName: r.customerName, due: r.due, invoices: r.invoices, oldest: r.oldest })),
  };
}

export async function bestCustomers(period: 'today' | 'week' | 'month' | 'all' = 'month', limit = 5) {
  const rows = await Invoice.aggregate([
    { $match: { date: { $gte: periodStart(period) }, customerId: { $ne: null }, ...SALES } },
    { $group: { _id: '$customerId', customerName: { $first: '$customerName' }, spent: { $sum: '$total' }, invoices: { $sum: 1 } } },
    { $sort: { spent: -1, invoices: -1 } },
    { $limit: limit },
  ]);
  return { period, customers: rows.map((r) => ({ customerId: r._id, customerName: r.customerName, spent: r.spent, invoices: r.invoices })) };
}

export async function inventoryReport() {
  const products = await Product.find().sort({ name: 1 }).lean();
  const items = products.map((p) => ({
    productId: p._id, name: p.name, unit: p.unit, stockQty: p.stockQty, price: p.price ?? null,
    stockValue: p.price ? Math.round(p.stockQty * p.price) : null, lowStock: p.stockQty <= (p.lowStockThreshold ?? 5),
  }));
  return {
    productCount: items.length,
    lowStockCount: items.filter((i) => i.lowStock).length,
    totalStockValue: items.reduce((a, i) => a + (i.stockValue ?? 0), 0),
    items,
  };
}

export async function dailySummary(date = pktDate()) {
  const { start, end } = dayRange(date);
  const [sales, dues, inv, newCustomers] = await Promise.all([
    dailySales(date), pendingDues(3), inventoryReport(), Customer.countDocuments({ createdAt: { $gte: start, $lt: end } }),
  ]);
  return {
    ...sales,
    pendingDuesTotal: dues.totalDue, topDebtors: dues.customers,
    lowStockCount: inv.lowStockCount, lowStockItems: inv.items.filter((i) => i.lowStock).map((i) => i.name),
    newCustomers,
  };
}

/** Who to ask for money today: a promise for today or already passed comes first, then the oldest debt. */
export async function toCollect(limit = 20) {
  const owed = new Map([...await dues()].filter(([, due]) => due > 0));
  const [customers, oldest] = await Promise.all([
    Customer.find({ _id: { $in: [...owed.keys()] } }, { name: 1, promiseDate: 1 }).lean(),
    Invoice.aggregate([{ $match: { balance: { $gt: 0 } } }, { $group: { _id: '$customerId', since: { $min: '$date' } } }]),
  ]);
  const since = new Map(oldest.map((o) => [String(o._id), o.since as Date])), today = pktDate();
  const days = (d: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000);
  return customers.map((c) => ({
    customerId: String(c._id), name: c.name, due: owed.get(String(c._id))!, promiseDate: c.promiseDate ?? null,
    promised: !!c.promiseDate && c.promiseDate <= today, days: days(pktDate(since.get(String(c._id)))),
  })).sort((a, b) => Number(b.promised) - Number(a.promised) || (a.promised ? a.promiseDate!.localeCompare(b.promiseDate!) : b.days - a.days)).slice(0, limit);
}

/** Everything on the "today" screen. */
export async function todayScreen() {
  const date = pktDate(), { start, end } = dayRange(date), between = { $gte: start, $lt: end };
  const weekAgo = new Date(start.getTime() - 6 * 86_400_000);
  const [byDay, collect, cash, bills, payments, entries] = await Promise.all([
    Invoice.aggregate([
      { $match: { date: { $gte: weekAgo, $lt: end }, ...SALES } },
      { $group: { _id: { $dateToString: { date: '$date', format: '%Y-%m-%d', timezone: 'Asia/Karachi' } }, total: { $sum: '$total' }, cash: { $sum: '$cashPaid' }, count: { $sum: 1 } } },
    ]),
    toCollect(), drawer(date),
    Invoice.find({ createdAt: between }).sort({ createdAt: -1 }).limit(30).lean(),
    Payment.find({ createdAt: between }).sort({ createdAt: -1 }).limit(30).lean(),
    CashEntry.find({ createdAt: between, kind: { $ne: 'opening' } }).sort({ createdAt: -1 }).limit(60).lean(),
  ]);
  const at = (d: object) => (d as { createdAt: Date }).createdAt;
  const back = new Set(entries.map((e) => String(e.refId)));
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = pktDate(new Date(weekAgo.getTime() + i * 86_400_000)), d = byDay.find((x) => x._id === day);
    return { date: day, total: d?.total ?? 0, cash: d?.cash ?? 0, khata: (d?.total ?? 0) - (d?.cash ?? 0), bills: d?.count ?? 0 };
  });
  const written = [
    ...bills.map((b) => ({ id: String(b._id), kind: b.opening ? 'opening' : b.cashPaid >= b.total ? 'cash' : 'bill', name: b.customerName ?? '', amount: b.total, at: at(b), cancelled: b.status === 'cancelled' })),
    ...payments.map((p) => ({ id: String(p._id), kind: 'payment', name: p.customerName, amount: p.amount, at: at(p), cancelled: !!p.cancelledAt })),
    ...entries.filter((e) => e.kind === 'out').map((e) => ({ id: String(e._id), kind: 'out', name: e.reason ?? '', amount: e.amount, at: at(e), cancelled: back.has(String(e._id)) })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 30);
  return { today: week[6], yesterday: week[5], week, collect, written, drawer: cash };
}

/**
 * Dashboard tiles: today's sales and pending dues, through the Redis cache (dashboardCache.ts).
 * `cache` reports HIT/MISS/BYPASS and the time taken, as evidence for the report and for testing.
 */
export async function dashboardSummary() {
  const keys = cacheKeysForTenant();
  const [today, dues] = await Promise.all([cached(keys.sales, () => dailySales()), cached(keys.dues, () => pendingDues(5))]);
  return {
    today: today.value, dues: dues.value,
    cache: { sales: { status: today.cache, ms: today.ms }, dues: { status: dues.cache, ms: dues.ms } },
  };
}
