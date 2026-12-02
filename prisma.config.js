import "dotenv/config";
import { defineConfig } from "prisma/config";

const railway = Boolean(process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_ID);
const setting = process.env.DIRECT_URL?.trim() ? "DIRECT_URL" : "DATABASE_URL";
let databaseUrl = process.env[setting]?.trim();
if (!databaseUrl) {
  if (process.env.NODE_ENV === "production" || railway) {
    throw new Error("Konfigurasi database belum lengkap. Isi DATABASE_URL dan DIRECT_URL dari Neon di Variables service backend Railway, lalu deploy ulang.");
  }
  databaseUrl = "postgresql://localhost:5432/sdkatelier";
}
let parsed;
try { parsed = new URL(databaseUrl); }
catch { throw new Error("Konfigurasi database: " + setting + " harus berupa connection string PostgreSQL yang valid."); }
if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
  throw new Error("Konfigurasi database: " + setting + " harus memakai protokol PostgreSQL.");
}
if (railway && ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(parsed.hostname.toLowerCase())) {
  throw new Error("Konfigurasi database: " + setting + " masih menunjuk localhost. Ganti dengan connection string Neon di Variables service backend Railway.");
}
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "node prisma/seed.js" },
  datasource: { url: databaseUrl },
});
