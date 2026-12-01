import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4100),
  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/foodshield"),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:5174"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug"]).default("info"),
  JWT_SECRET: z.string().min(32).default("foodshield-local-development-secret-change-before-production")
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
if (parsed.data.NODE_ENV === "production" && parsed.data.JWT_SECRET === "foodshield-local-development-secret-change-before-production") {
  throw new Error("JWT_SECRET must be set to a unique secret in production");
}
export const env = parsed.data;