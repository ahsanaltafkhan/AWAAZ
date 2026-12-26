// An order the customer sent from their own page. It becomes a bill only when it is delivered.
import { Schema, model } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';

export const ORDER_STATUS = ['new', 'accepted', 'ready', 'onway', 'delivered', 'refused', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];
export type Side = 'owner' | 'customer';

/** The only steps there are. An order that is picked up at the shop is never "on the way". */
export function nextSteps(order: { status: OrderStatus; deliver: string }, by: Side): OrderStatus[] {
  if (by === 'customer') return order.status === 'new' ? ['cancelled'] : [];
  switch (order.status) {
    case 'new': return ['accepted', 'refused'];
    case 'accepted': return ['ready', 'cancelled'];
    case 'ready': return [order.deliver === 'home' ? 'onway' : 'delivered', 'cancelled'];
    case 'onway': return ['delivered', 'cancelled'];
    default: return [];
  }
}
/** The items can still be changed until the order leaves the shop. */
export const CHANGEABLE: OrderStatus[] = ['new', 'accepted', 'ready'];
export const OPEN: OrderStatus[] = ['new', 'accepted', 'ready', 'onway'];

const orderSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true },
    businessName: { type: String },
    lines: [{
      _id: false, productId: { type: Schema.Types.ObjectId, required: true }, name: { type: String, required: true }, unit: String, image: String,
      qty: { type: Number, required: true, min: 0 },
      unitPrice: { type: Number, required: true, min: 0 },   // the price at the moment of ordering
      finished: { type: Boolean, default: false },           // the shop does not have it: not counted, not sent
      stockTaken: { type: Number, default: 0 },              // what accepting took out of the stock
    }],
    status: { type: String, enum: ORDER_STATUS, default: 'new' },
    times: { type: Map, of: Date, default: {} },             // when each step happened
    deliver: { type: String, enum: ['home', 'pickup'], required: true },
    pay: { type: String, enum: ['khata', 'cash'], required: true },
    address: { type: String, maxlength: 200 },
    reason: { type: String, maxlength: 200 },
    invoiceId: { type: Schema.Types.ObjectId },
    key: { type: String, required: true },                   // made by the page for one press of "send"
  },
  { timestamps: true },
);
orderSchema.plugin(tenantPlugin);
orderSchema.index({ tenantId: 1, customerId: 1, key: 1 }, { unique: true });   // a second press can never make a second order
orderSchema.index({ tenantId: 1, status: 1, createdAt: 1 });
orderSchema.index({ customerPhone: 1, tenantId: 1, createdAt: -1 });
export const Order = model('Order', orderSchema);
