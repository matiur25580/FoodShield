import { Schema, model, models, type Model } from "mongoose";

const organizationSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, lowercase: true, trim: true },
  status: { type: String, enum: ["active", "suspended"], default: "active" }
}, { timestamps: true });
organizationSchema.index({ slug: 1 }, { unique: true });
export const Organization = (models.Organization || model("Organization", organizationSchema)) as Model<any>;