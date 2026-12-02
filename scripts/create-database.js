import "dotenv/config";
import pg from "pg";

const raw = process.env.DATABASE_URL;
let client;
try {
  if (!raw) throw new Error("Isi DATABASE_URL di be/.env terlebih dahulu.");
  let url;
  try { url = new URL(raw); } catch { throw new Error("Format DATABASE_URL tidak valid."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("DATABASE_URL harus menggunakan PostgreSQL.");
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!database || Buffer.byteLength(database, "utf8") > 63 ||
      ["postgres", "template0", "template1"].includes(database) || /[\x00-\x1f]/.test(database)) {
    throw new Error("Gunakan nama database aplikasi tersendiri, misalnya sdkatelier.");
  }
  // Connect to the maintenance database first: the target does not exist yet.
  url.pathname = "/postgres";
  url.searchParams.delete("schema");
  client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 5000 });
  await client.connect();
  const result = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (result.rowCount) {
    console.log("Database " + database + " sudah ada; tidak dibuat ulang atau dihapus.");
  } else {
    const identifier = '"' + database.replaceAll('"', '""') + '"';
    await client.query("CREATE DATABASE " + identifier);
    console.log("Database " + database + " berhasil dibuat.");
  }
} catch (error) {
  const known = {
    "28P01": "Password PostgreSQL tidak sesuai. Periksa DATABASE_URL.",
    "28000": "Akses PostgreSQL ditolak. Periksa akun koneksi.",
    "42501": "Akun PostgreSQL belum memiliki izin CREATE DATABASE.",
    "ECONNREFUSED": "PostgreSQL tidak dapat dihubungi pada host/port yang dikonfigurasi.",
    "42P04": "Database sudah dibuat oleh proses lain; tidak diubah.",
  };
  const safeConfigError = ["Isi DATABASE_URL", "Format DATABASE_URL", "DATABASE_URL harus", "Gunakan nama database"].some((prefix) => error.message.startsWith(prefix));
  console.error(known[error.code] || (safeConfigError ? error.message : "Pembuatan database gagal. Periksa koneksi dan kredensial PostgreSQL di .env."));
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
