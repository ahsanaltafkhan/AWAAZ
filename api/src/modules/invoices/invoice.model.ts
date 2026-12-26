import { Schema, model, type InferSchemaType, type Types } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';

export const INVOICE_STATUSES = ['unpaid', 'partly_paid', 'paid', 'cancelled'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

const lineSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product' }, // absent for free-text items ("sewing machine")
    name: { type: String, required: true, maxlength: 80 },
    qty: { type: Number, required: true, min: 0.001 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
    stockTaken: { type: Number, min: 0 },      // what really left the stock (less than qty when the stock was too low)
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true },          // INV-000001, unique within the business
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: function (this: { cashPaid?: number }) { return !this.cashPaid; } },   // a cash sale needs no customer
    customerName: { type: String, default: '' },              // snapshot at the time of sale
    customerPhone: { type: String },                          // links the invoice to the customer portal
    businessName: { type: String },                           // snapshot shown in the customer portal
    items: { type: [lineSchema], validate: [function (this: { opening?: boolean }, v: unknown[]) { return v.length > 0 || !!this.opening; }, 'At least one item'] },
    opening: { type: Boolean },                               // the old balance from the paper khata: a debt, not a sale
    takenBy: { type: String, maxlength: 80 },                 // who took the items ("Ali took milk")
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    paid: { type: Number, default: 0, min: 0 },
    balance: { type: Number, required: true, min: 0 },
    cashPaid: { type: Number, default: 0, min: 0 },           // paid at the counter, in the drawer (not a khata payment)
    status: { type: String, enum: INVOICE_STATUSES, required: true },
    date: { type: Date, required: true, default: () => new Date() },
    notes: { type: String, maxlength: 300 },
    voiceCommandId: { type: Schema.Types.ObjectId },          // set when created by a confirmed voice command
  },
  { timestamps: true },
);
invoiceSchema.plugin(tenantPlugin);
invoiceSchema.index({ tenantId: 1, invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ tenantId: 1, date: -1 });                        // list / daily sales
invoiceSchema.index({ tenantId: 1, customerId: 1, date: -1 });         // a customer's bills, "last bill"
invoiceSchema.index({ tenantId: 1, status: 1, date: -1 });             // list filtered by status
invoiceSchema.index({ tenantId: 1, balance: 1 });                      // pending dues (balance > 0)
invoiceSchema.index({ customerPhone: 1, date: -1 });                   // customer portal (cross-business)

export type InvoiceDoc = InferSchemaType<typeof invoiceSchema> & { _id: Types.ObjectId; tenantId: Types.ObjectId };
export const Invoice = model('Invoice', invoiceSchema);

/** What counts as a sale in the reports: not a cancelled bill, and not an old balance. */
export const SALES = { status: { $ne: 'cancelled' }, opening: { $ne: true } };

/** The single rule for invoice status (a cancelled bill has balance 0 and is never changed again). */
export function statusFor(total: number, paid: number): InvoiceStatus {
  if (paid >= total) return 'paid';
  return paid > 0 ? 'partly_paid' : 'unpaid';
}
