import { Schema, model, type InferSchemaType, Types } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { normalizeName } from '../../platform/text';

const customerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameNormalized: { type: String, required: true },  // for matching spoken names ("Ahmed sahib" ~ "ahmed")
    phone: { type: String },                           // E.164; links the customer to their portal login
    notes: { type: String, maxlength: 300 },
    promiseDate: { type: String },                     // 'YYYY-MM-DD': when they said they would pay
    address: { type: String, trim: true, maxlength: 200 },
    family: { type: [String], default: [] },           // who else may buy on this khata
    openingId: { type: Schema.Types.ObjectId },        // the old balance brought from the paper khata (one per customer)
  },
  { timestamps: true },
);
customerSchema.plugin(tenantPlugin, { customerField: 'phone' });
// Uniqueness is per tenant: two businesses may both have a customer with the same phone.
customerSchema.index({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
customerSchema.index({ tenantId: 1, nameNormalized: 1 });
customerSchema.pre('validate', function () { if (this.name) this.nameNormalized = normalizeName(this.name); });

export type CustomerDoc = InferSchemaType<typeof customerSchema> & { _id: Types.ObjectId; tenantId: Types.ObjectId };
export const Customer = model('Customer', customerSchema);
