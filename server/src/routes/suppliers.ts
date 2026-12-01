import { Router } from "express";
import { z } from "zod";
import { authenticate, allowRoles } from "../middleware/auth.js";
import { Supplier } from "../models/Supplier.js";
import { recordAudit } from "../services/audit.js";

export const supplierRouter = Router();
supplierRouter.use(authenticate);
const schema = z.object({
  supplierCode: z.string().trim().min(2).max(24).regex(/^[a-zA-Z0-9-]+$/),
  legalName: z.string().trim().min(2).max(160),
  contactName: z.string().trim().max(100).optional(),
  email: z.string().trim().email().max(254).optional(),
  country: z.string().trim().min(2).max(100),
  categories: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  riskTier: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  approvalStatus: z.enum(["pending", "approved", "conditional", "suspended"]).default("pending"),
  certificationExpiry: z.coerce.date().optional()
});
supplierRouter.get("/", async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (search) filter.$or = [{ legalName: { $regex: search, $options: "i" } }, { supplierCode: { $regex: search, $options: "i" } }];
    if (["pending", "approved", "conditional", "suspended"].includes(String(req.query.approvalStatus))) filter.approvalStatus = req.query.approvalStatus;
    const [items, total] = await Promise.all([Supplier.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Supplier.countDocuments(filter)]);
    res.json({ data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});
supplierRouter.post("/", allowRoles("owner", "admin", "quality_manager"), async (req, res, next) => {
  try {
    const input = schema.parse(req.body);
    const supplier = await Supplier.create({ ...input, organizationId: req.auth!.organizationId });
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "supplier.created", entityType: "supplier", entityId: supplier.id, metadata: { supplierCode: supplier.supplierCode } });
    res.status(201).json({ data: supplier });
  } catch (error) { next(error); }
});
supplierRouter.patch("/:id", allowRoles("owner", "admin", "quality_manager"), async (req, res, next) => {
  try {
    const input = schema.partial().strict().parse(req.body);
    const supplier = await Supplier.findOneAndUpdate({ _id: req.params.id, organizationId: req.auth!.organizationId }, { $set: input }, { new: true, runValidators: true });
    if (!supplier) { res.status(404).json({ error: { code: "SUPPLIER_NOT_FOUND", message: "Supplier not found" } }); return; }
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "supplier.updated", entityType: "supplier", entityId: supplier.id, metadata: { fields: Object.keys(input) } });
    res.json({ data: supplier });
  } catch (error) { next(error); }
});