import { spawn } from "node:child_process";
import { createDb } from "../src/db.js";
import { readConfig } from "../src/config.js";

function run(file, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { stdio: "inherit", env: process.env });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error("Deployment setup failed: " + file)));
  });
}
try {
  const config = readConfig();
  if ((process.env.RAILWAY_PROJECT_ID || process.env.RAILWAY_ENVIRONMENT_ID) &&
      ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(new URL(config.DATABASE_URL).hostname.toLowerCase())) {
    throw new Error("Konfigurasi database: DATABASE_URL masih menunjuk localhost. Isi connection string Neon di Variables service backend Railway.");
  }
  // Safe to repeat: deploy never resets the database and seed never overwrites content.
  await run("node_modules/prisma/build/index.js", ["migrate", "deploy"]);
  await run("prisma/seed.js");
  if (process.env.BOOTSTRAP_ADMIN === "true") {
    const db = createDb(config.DATABASE_URL);
    let exists;
    try { exists = await db.admin.findUnique({ where: { id: 1 }, select: { id: true } }); }
    finally { await db.$disconnect(); }
    if (!exists) await run("scripts/create-admin.js");
    else console.log("Admin already exists; credentials remain unchanged.");
  }
  // Load in this process so Railway termination signals reach the HTTP server.
  await import("../src/server.js");
} catch (error) {
  if (error.message?.startsWith("Konfigurasi database") || error.message?.startsWith("Periksa konfigurasi") || error.message?.includes("harus HTTPS")) console.error(error.message);
  console.error("Deployment setup gagal. Periksa log migrasi, Neon dan akun admin.");
  process.exitCode = 1;
}
