import { Schema, model, models, Types, type Model } from "mongoose";

export const organizationRoles = ["owner", "admin", "quality_manager", "facility_manager", "auditor", "viewer"] as const;
const userSchema = new Schema({
  organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: organizationRoles, default: "viewer" },
  status: { type: String, enum: ["active", "invited", "disabled"], default: "active" }
}, { timestamps: true });
userSchema.index({ organizationId: 1, email: 1 }, { unique: true });
export const User = (models.User || model("User", userSchema)) as Model<any>;