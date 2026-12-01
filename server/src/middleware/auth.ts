import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken, type TokenClaims } from "../security/token.js";
declare global { namespace Express { interface Request { auth?: TokenClaims } } }
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const value = req.header("authorization");
  if (!value?.startsWith("Bearer ")) { res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "A valid bearer token is required" } }); return; }
  const claims = verifyAccessToken(value.slice(7));
  if (!claims) { res.status(401).json({ error: { code: "INVALID_TOKEN", message: "The access token is invalid or expired" } }); return; }
  req.auth = claims;
  next();
}
export function allowRoles(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || !roles.includes(req.auth.role)) { res.status(403).json({ error: { code: "FORBIDDEN", message: "Your role cannot perform this action" } }); return; }
    next();
  };
}