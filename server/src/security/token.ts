import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
export interface TokenClaims { sub: string; organizationId: string; role: string; exp: number }
const encode = (value: object | string) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
export function issueAccessToken(claims: Omit<TokenClaims, "exp">): string {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ ...claims, exp: Math.floor(Date.now() / 1000) + 60 * 30 });
  const input = `${header}.${payload}`;
  const signature = createHmac("sha256", env.JWT_SECRET).update(input).digest("base64url");
  return `${input}.${signature}`;
}
export function verifyAccessToken(token: string): TokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;
  const input = `${header}.${payload}`;
  const expected = createHmac("sha256", env.JWT_SECRET).update(input).digest();
  let actual: Buffer;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TokenClaims;
    if (!decoded.sub || !decoded.organizationId || !decoded.role || decoded.exp <= Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch { return null; }
}