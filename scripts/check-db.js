import { readConfig } from "../src/config.js";
import { createDb } from "../src/db.js";
let db;
try {
  db = createDb(readConfig().DATABASE_URL);
  await db.$queryRaw`SELECT 1`;
  console.log("PostgreSQL tersambung.");
} catch {
  console.error("Belum tersambung. Periksa DATABASE_URL di be/.env dan pastikan database sudah dibuat.");
  process.exitCode = 1;
} finally { await db?.$disconnect(); }
