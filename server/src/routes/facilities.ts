import { Router } from "express";
import { z } from "zod";
import { authenticate, allowRoles } from "../middleware/auth.js";
import { Facility } from "../models/Facility.js";
import { recordAudit } from "../services/audit.js";

export const facilityRouter = Router();
facilityRouter.use(authenticate);
const schema = z.object({
  code: z.string().trim().min(2).max(24).regex(/^[a-zA-Z0-9-]+$/),
  name: z.string().trim().min(2).max(140),
  type: z.enum(["manufacturing", "processing", "warehouse", "distribution", "retail", "other"]).default("other"),
  address: z.object({ line1: z.string().trim().min(2), city: z.string().trim().min(2), region: z.string().optional(), postalCode: z.string().optional(), country: z.string().trim().min(2) }),
  timezone: z.string().trim().min(1).max(64).default("UTC")
});
facilityRouter.get("/", async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 100) : "";
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (search) filter.$or = [{ name: { $regex: search, $options: "i" } }, { code: { $regex: search, $options: "i" } }];
    if (req.query.status === "active" || req.query.status === "inactive") filter.status = req.query.status;
    const [items, total] = await Promise.all([Facility.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Facility.countDocuments(filter)]);
    res.json({ data: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) { next(error); }
});
facilityRouter.post("/", allowRoles("owner", "admin", "quality_manager", "facility_manager"), async (req, res, next) => {
  try {
    const input = schema.parse(req.body);
    const facility = await Facility.create({ ...input, organizationId: req.auth!.organizationId });
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "facility.created", entityType: "facility", entityId: facility.id, metadata: { code: facility.code } });
    res.status(201).json({ data: facility });
  } catch (error) { next(error); }
});
facilityRouter.patch("/:id", allowRoles("owner", "admin", "quality_manager", "facility_manager"), async (req, res, next) => {
  try {
    const input = schema.partial().extend({ status: z.enum(["active", "inactive"]).optional() }).strict().parse(req.body);
    const facility = await Facility.findOneAndUpdate({ _id: req.params.id, organizationId: req.auth!.organizationId }, { $set: input }, { new: true, runValidators: true });
    if (!facility) { res.status(404).json({ error: { code: "FACILITY_NOT_FOUND", message: "Facility not found" } }); return; }
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "facility.updated", entityType: "facility", entityId: facility.id, metadata: { fields: Object.keys(input) } });
    res.json({ data: facility });
  } catch (error) { next(error); }
});