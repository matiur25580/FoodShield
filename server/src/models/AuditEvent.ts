import { Schema, model, models, Types, type Model } from "mongoose";

const auditEventSchema = new Schema({
  organizationId: { type: Types.ObjectId, ref: "Organization", required: true, index: true },
  actorUserId: { type: Types.ObjectId, ref: "User", required: true },
  action: { type: String, required: true, maxlength: 100 },
  entityType: { type: String, required: true, maxlength: 80 },
  entityId: { type: String, required: true, maxlength: 80 },
  metadata: { type: Schema.Types.Mixed, default: {} },
  occurredAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });
auditEventSchema.index({ organizationId: 1, occurredAt: -1 });
export const AuditEvent = (models.AuditEvent || model("AuditEvent", auditEventSchema)) as Model<any>;