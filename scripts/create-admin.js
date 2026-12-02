import { z } from "zod";
import { createDb } from "../src/db.js";
import { readConfig } from "../src/config.js";
import { hashPassword } from "../src/auth.js";
const config = readConfig();
const credentials = z.object({
  ADMIN_EMAIL: z.email().max(254),
  ADMIN_PASSWORD: z.string().min(12).max(128),
}).safeParse(process.env);
if (!credentials.success) {
  console.error("Isi ADMIN_EMAIL dan ADMIN_PASSWORD (12-128 karakter) di .env.");
  process.exit(1);
}
const db = createDb(config.DATABASE_URL);
try {
  await db.admin.create({ data: {
    id: 1, email: credentials.data.ADMIN_EMAIL.toLowerCase(),
    passwordHash: await hashPassword(credentials.data.ADMIN_PASSWORD),
  } });
  console.log("Satu akun admin berhasil dibuat. Hapus ADMIN_PASSWORD dari .env setelah ini.");
} catch (error) {
  console.error(error.code === "P2002" ? "Admin sudah ada. Akun tidak diubah." : "Pembuatan admin gagal; periksa koneksi dan migrasi.");
  process.exitCode = 1;
} finally { await db.$disconnect(); }
