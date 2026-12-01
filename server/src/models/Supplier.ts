import { Schema, model, models, Types, type Model } from "mongoose";

const supplierSchema = new Schema({
  organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
  supplierCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 24 },
  legalName: { type: String, required: true, trim: true, maxlength: 160 },
  contactName: { type: String, trim: true, maxlength: 100 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  country: { type: String, required: true, trim: true },
  categories: { type: [String], default: [] },
  riskTier: { type: String, enum: ["low", "medium", "high", "critical"], default: "medium" },
  approvalStatus: { type: String, enum: ["pending", "approved", "conditional", "suspended"], default: "pending" },
  certificationExpiry: { type: Date }
}, { timestamps: true });
supplierSchema.index({ organizationId: 1, supplierCode: 1 }, { unique: true });
supplierSchema.index({ organizationId: 1, legalName: 1 });
export const Supplier = (models.Supplier || model("Supplier", supplierSchema)) as Model<any>;