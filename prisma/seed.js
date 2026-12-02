import { readFile } from "node:fs/promises";
import { createDb } from "../src/db.js";
import { readConfig } from "../src/config.js";
import { draftSchema } from "../src/content-schema.js";
const db = createDb(readConfig().DATABASE_URL);
try {
  const content = draftSchema.parse(JSON.parse(await readFile(new URL("./content.seed.json", import.meta.url), "utf8")));
  await db.workspace.upsert({ where: { id: 1 }, update: {}, create: { id: 1, draft: content } });
  console.log("Draft awal tersedia. Seed tidak menimpa konten yang sudah ada dan tidak menerbitkan otomatis.");
} catch (error) {
  console.error("Seed gagal:", error.code || error.name);
  process.exitCode = 1;
} finally { await db.$disconnect(); }
