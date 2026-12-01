import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4100),
  MONGODB_URI: z.string().min(1).default("mongodb://localhost:27017/foodshield"),
  CLIENT_ORIGIN: z.string().url().default("http://localhost:5174"),
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug"]).default("info")
});

export const env = schema.parse(process.env);