import { Schema, model, models, Types, type Model } from "mongoose";

const facilitySchema = new Schema({
  organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 24 },
  name: { type: String, required: true, trim: true, maxlength: 140 },
  type: { type: String, enum: ["manufacturing", "processing", "warehouse", "distribution", "retail", "other"], default: "other" },
  address: { line1: { type: String, required: true, trim: true }, city: { type: String, required: true, trim: true }, region: { type: String, trim: true }, postalCode: { type: String, trim: true }, country: { type: String, required: true, trim: true } },
  timezone: { type: String, default: "UTC" },
  status: { type: String, enum: ["active", "inactive"], default: "active" }
}, { timestamps: true });
facilitySchema.index({ organizationId: 1, code: 1 }, { unique: true });
facilitySchema.index({ organizationId: 1, name: 1 });
export const Facility = (models.Facility || model("Facility", facilitySchema)) as Model<any>;