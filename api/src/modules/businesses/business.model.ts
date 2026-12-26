// The business IS the tenant: its _id is the tenantId on every tenant-owned record.
import { Schema, model, type InferSchemaType, Types } from 'mongoose';

// Language codes: Urdu, Punjabi (Shahmukhi script), Pashto, Sindhi, Saraiki, English.
export const LANGUAGES = ['ur', 'pa', 'ps', 'sd', 'skr', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

const businessSchema = new Schema(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, trim: true, maxlength: 120 },
    nameTranscript: { type: String, maxlength: 300 },   // what the owner actually said
    language: { type: String, enum: LANGUAGES },
    onboarded: { type: Boolean, default: false },
    ordersClosed: { type: Boolean, default: false },   // the owner takes no online orders for a while
    invoiceSeq: { type: Number, default: 0 },          // atomic per-tenant invoice counter
  },
  { timestamps: true },
);

export type BusinessDoc = InferSchemaType<typeof businessSchema> & { _id: Types.ObjectId };
export const Business = model('Business', businessSchema);
