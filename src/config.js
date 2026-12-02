import "dotenv/config";
import { resolve } from "node:path";
import { z } from "zod";

export function readConfig(env = process.env) {
  const schema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().default(env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    UPLOAD_DIR: z.string().min(1).default("uploads"),
    DATABASE_URL: z.string().url().refine((value) => /^postgres(ql)?:/.test(value)),
    FRONTEND_ORIGIN: z.string().url().default("http://localhost:5173"),
    PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  });
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error("Periksa konfigurasi .env: " + result.error.issues.map((i) => i.path.join(".")).join(", "));
  }
  const config = result.data;
  config.FRONTEND_ORIGIN = new URL(config.FRONTEND_ORIGIN).origin;
  config.PUBLIC_API_URL = config.PUBLIC_API_URL.replace(/\/$/, "");
  if (config.NODE_ENV === "production" &&
      (![config.FRONTEND_ORIGIN, config.PUBLIC_API_URL].every((url) => url.startsWith("https://")))) {
    throw new Error("FRONTEND_ORIGIN dan PUBLIC_API_URL harus HTTPS di production.");
  }
  config.uploadDir = resolve(config.UPLOAD_DIR);
  return config;
}
