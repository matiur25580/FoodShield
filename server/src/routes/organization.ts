import { Router } from "express";
import { z } from "zod";
import { authenticate, allowRoles } from "../middleware/auth.js";
import { Organization } from "../models/Organization.js";
import { User, organizationRoles } from "../models/User.js";
import { hashPassword } from "../security/password.js";
import { recordAudit } from "../services/audit.js";

export const organizationRouter = Router();
organizationRouter.use(authenticate);
organizationRouter.get("/", async (req, res, next) => {
  try {
    const organization = await Organization.findById(req.auth!.organizationId).select("name slug status createdAt").lean();
    if (!organization) { res.status(404).json({ error: { code: "ORGANIZATION_NOT_FOUND", message: "Organization not found" } }); return; }
    res.json({ data: organization });
  } catch (error) { next(error); }
});
organizationRouter.get("/members", allowRoles("owner", "admin"), async (req, res, next) => {
  try {
    const members = await User.find({ organizationId: req.auth!.organizationId }).select("name email role status createdAt").sort({ createdAt: 1 }).lean();
    res.json({ data: members });
  } catch (error) { next(error); }
});
const memberSchema = z.object({
  name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  role: z.enum(organizationRoles).refine(role => role !== "owner", "Owner role cannot be assigned through member creation")
});
organizationRouter.post("/members", allowRoles("owner", "admin"), async (req, res, next) => {
  try {
    const input = memberSchema.parse(req.body);
    const member = await User.create({ organizationId: req.auth!.organizationId, name: input.name, email: input.email.toLowerCase(), passwordHash: await hashPassword(input.password), role: input.role });
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "member.created", entityType: "user", entityId: member.id, metadata: { role: member.role } });
    res.status(201).json({ data: { id: member.id, name: member.name, email: member.email, role: member.role, status: member.status } });
  } catch (error) { next(error); }
});
organizationRouter.patch("/members/:id/role", allowRoles("owner", "admin"), async (req, res, next) => {
  try {
    const input = z.object({ role: z.enum(organizationRoles).refine(role => role !== "owner") }).parse(req.body);
    const member = await User.findOne({ _id: req.params.id, organizationId: req.auth!.organizationId });
    if (!member || member.role === "owner") { res.status(404).json({ error: { code: "MEMBER_NOT_FOUND", message: "Member not found" } }); return; }
    if (req.auth!.role === "admin" && ["admin", "owner"].includes(input.role)) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Administrators cannot grant administrator privileges" } }); return; }
    const previousRole = member.role; member.role = input.role; await member.save();
    await recordAudit({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.sub, action: "member.role_changed", entityType: "user", entityId: member.id, metadata: { previousRole, role: member.role } });
    res.json({ data: { id: member.id, name: member.name, email: member.email, role: member.role } });
  } catch (error) { next(error); }
});