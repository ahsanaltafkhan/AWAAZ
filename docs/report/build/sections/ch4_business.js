// Sections 4.6 (invoices and payments) and 4.7 (other business modules), written from apps/api in Phase 4.
const { h2, h3, p, bullet, table, code } = require('../lib');

exports.invoices = () => [
  h2('Invoices and payments'),
  p('An invoice belongs to one customer and has one or more line items. A line is either a catalogue product (its price defaults to the product price and its quantity is taken from stock) or a free-text item with an explicit price, such as "the sewing machine he bought". If no price is known, the API answers 422 PRICE_REQUIRED, so the voice layer asks the owner instead of guessing.'),
  ...table(['Field', 'Rule'], [
    ['invoiceNumber', 'INV-000001…, from an atomic per-business counter ($inc on businesses.invoiceSeq); unique index { tenantId, invoiceNumber }'],
    ['items[]', 'productId? · name · qty · unitPrice · lineTotal = round(qty × unitPrice); at least one line'],
    ['subtotal / discount / total', 'total = subtotal − discount; a discount can never exceed the bill or the remaining balance'],
    ['paid / balance', 'balance = total − paid'],
    ['status', 'statusFor(total, paid): paid if paid ≥ total, partly_paid if paid > 0, otherwise unpaid'],
    ['date', 'sale date (Pakistan business day used by reports)'],
    ['snapshots', 'customerName, customerPhone and businessName are copied at sale time for the customer portal'],
  ], [1.6, 6], 'Invoice fields and rules'),
  p('Creating an invoice, taking stock for its product lines and incrementing the counter happen in one MongoDB transaction. A test asks for more sugar than is in stock: the request fails with INSUFFICIENT_STOCK, no invoice is stored, and the next invoice still receives the next number because the counter increment was rolled back too.'),
  code(`const invoice = await inTransaction(async (session) => {
  const biz = await Business.findOneAndUpdate({ _id: tenantOid() }, { $inc: { invoiceSeq: 1 } }, { new: true, session });
  const invoiceNumber = \`INV-\${String(biz!.invoiceSeq).padStart(6, '0')}\`;
  const [inv] = await Invoice.create([{ invoiceNumber, ..., status: statusFor(total, 0) }], { session });
  for (const l of lines) if (l.productId) await changeStock(l.productId, -l.qty, 'sale', { refId: inv._id, session });
  return inv.toObject();
});`),
  p('A spoken payment such as "Ahmed has paid Rs 2,000 today" usually does not name a bill. The payment is therefore allocated to the customer\'s unpaid invoices oldest-first, and each touched invoice gets its new paid amount, balance and status in the same transaction as the payment record. Paying more than is owed (OVERPAYMENT) or paying when nothing is owed (NO_DUES) is refused, and the owner is told the outstanding amount.'),
  ...table(['Step', 'Invoice INV-000001 (Rs 12,000)', 'Status'], [
    ['Invoice created', 'paid 0, balance 12,000', 'unpaid'],
    ['Discount Rs 500 on "his last bill"', 'total 11,500, balance 11,500', 'unpaid'],
    ['Payment Rs 2,000', 'paid 2,000, balance 9,500', 'partly_paid'],
    ['Payment Rs 10,000 (FIFO: 9,500 here, 500 to INV-000004)', 'paid 11,500, balance 0', 'paid'],
  ], [3, 3, 1.2], 'Invoice status transitions verified by the API tests'),
  p('The invoice list returns the newest invoices with the customer\'s current name and phone. To avoid the N+1 problem, the list is a single aggregation with a $lookup into customers. The $lookup also matches tenantId, so the join cannot cross tenants. A test records every database command while the list endpoint runs and asserts that exactly one command (invoices.aggregate) touched invoices or customers.'),
];

exports.others = () => [
  h2('Other business modules'),
  ...table(['Module', 'Endpoints (/api/v1)', 'Business rules'], [
    ['Customers', 'GET/POST /customers, GET/PATCH /customers/:id', 'phone unique per business; names normalised for matching ("Mr. Ahmed" = "ahmed")'],
    ['Suppliers', 'GET/POST /suppliers, GET /suppliers/:id', 'phone unique per business; search by name'],
    ['Products', 'GET/POST /products, GET/PATCH /products/:id', 'name unique per business; price optional until known; opening stock recorded as a stock movement'],
    ['Inventory', 'POST /inventory/stock {add|reduce|adjust}, GET /inventory/transactions', 'atomic conditional $inc: a reduction succeeds only if enough stock exists; "adjust" sets the counted quantity; every change writes an inventoryTransactions row'],
    ['Invoices', 'POST/GET /invoices, GET /invoices/:idOrNumber, POST /invoices/discount', 'see section above'],
    ['Payments', 'POST/GET /payments', 'FIFO allocation; overpayment and no-dues refused'],
    ['Purchases', 'POST/GET /purchases', 'adds stock; unknown items become new products'],
    ['Expenses', 'POST/GET /expenses', 'fixed category list (rent, electricity, salary, …); whole rupees'],
    ['Reminders', 'POST/GET /reminders', 'only when something is due; stored for the customer portal; delivery simulated in-app'],
    ['Reports', 'GET /reports/daily-sales, /pending-dues, /best-customers, /inventory, /daily-summary; GET /dashboard/summary', 'MongoDB aggregation pipelines, tenant-scoped by the plugin; days are Pakistan days (UTC+5)'],
  ], [1.3, 3.2, 4], 'Business modules and their rules'),
  p('All money values are whole rupees (integers), which avoids floating-point rounding in totals. Every module keeps its logic in a service function that takes plain values (no HTTP objects). The REST routes call these services, and in Phase 5 the voice-action executor calls the same functions after the owner confirms. Each successful change publishes a domain event (invoice.created, payment.recorded, stock.changed, reminder.sent, purchase.recorded, expense.recorded); Phase 6 connects these events to Kafka.'),
];
