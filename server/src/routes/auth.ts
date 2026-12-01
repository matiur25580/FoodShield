import { Router } from "express";
import { z } from "zod";
import { Organization } from "../models/Organization.js";
import { User } from "../models/User.js";
import { hashPassword, verifyPassword } from "../security/password.js";
import { issueAccessToken } from "../security/token.js";

export const authRouter = Router();
const registerSchema = z.object({
  organizationName: z.string().trim().min(2).max(120),
  organizationSlug: z.string().trim().min(3).max(48).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128)
});
const loginSchema = z.object({
  organizationSlug: z.string().trim().min(3).max(48),
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});

authRouter.post("/register", async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const organization = await Organization.create({ name: input.organizationName, slug: input.organizationSlug });
    try {
      const user = await User.create({
        organizationId: organization._id, name: input.name, email: input.email.toLowerCase(),
        passwordHash: await hashPassword(input.password), role: "owner"
      });
      const token = issueAccessToken({ sub: user.id, organizationId: organization.id, role: user.role });
      res.status(201).json({ data: { accessToken: token, tokenType: "Bearer", expiresIn: 1800, user: { id: user.id, name: user.name, email: user.email, role: user.role }, organization: { id: organization.id, name: organization.name, slug: organization.slug } } });
    } catch (error) {
      await Organization.deleteOne({ _id: organization._id });
      throw error;
    }
  } catch (error) { next(error); }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const organization = await Organization.findOne({ slug: input.organizationSlug, status: "active" }).select("_id name slug");
    if (!organization) { res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Organization or credentials are invalid" } }); return; }
    const user = await User.findOne({ organizationId: organization._id, email: input.email.toLowerCase(), status: "active" }).select("+passwordHash");
    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Organization or credentials are invalid" } }); return;
    }
    const token = issueAccessToken({ sub: user.id, organizationId: organization.id, role: user.role });
    res.json({ data: { accessToken: token, tokenType: "Bearer", expiresIn: 1800, user: { id: user.id, name: user.name, email: user.email, role: user.role }, organization: { id: organization.id, name: organization.name, slug: organization.slug } } });
  } catch (error) { next(error); }
});

authRouter.get("/me", async (req, res, next) => {
  try {
    const { authenticate } = await import("../middleware/auth.js");
    authenticate(req, res, async () => {
      const user = await User.findOne({ _id: req.auth?.sub, organizationId: req.auth?.organizationId, status: "active" }).select("name email role organizationId");
      if (!user) { res.status(401).json({ error: { code: "ACCOUNT_UNAVAILABLE", message: "Account is unavailable" } }); return; }
      res.json({ data: { id: user.id, name: user.name, email: user.email, role: user.role, organizationId: user.organizationId } });
    });
  } catch (error) { next(error); }
});