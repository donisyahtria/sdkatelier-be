import { mkdir } from "node:fs/promises";
import { readConfig } from "./config.js";
import { createDb } from "./db.js";
import { createApp } from "./app.js";
let db;
try {
  const config = readConfig();
  db = createDb(config.DATABASE_URL);
  await mkdir(config.uploadDir, { recursive: true });
  await db.$queryRaw`SELECT 1`;
  const app = createApp({ db, config });
  const server = app.listen(config.PORT, config.HOST, () => console.log("Backend: " + config.PUBLIC_API_URL));
  const stop = () => {
    server.close(async () => { await db.$disconnect(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
} catch (error) {
  console.error(error.message.startsWith("Periksa") || error.message.includes("harus HTTPS") ? error.message :
    "Backend belum bisa tersambung. Periksa DATABASE_URL, layanan PostgreSQL, dan migrasi.");
  await db?.$disconnect();
  process.exitCode = 1;
}
