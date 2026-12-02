# SDK Atelier backend

Node.js (JavaScript ESM), Express 5, Prisma 7 dan PostgreSQL. Backend disiapkan terpisah dari frontend Vite di ../fe.

## Status

Kode API, Prisma Client, migrasi awal, seed draft, dan tes HTTP tersedia. Database lokal sdkatelier sudah terhubung, migrasi awal sudah diterapkan, dan seed draft tersedia. Satu akun admin sudah dibuat. Login, pemeriksaan sesi dan logout frontend sudah memakai API backend. Tahap 1-4 terhubung: dashboard membaca/menyimpan draft PostgreSQL, upload, preview privat dan publikasi. Homepage serta daftar proyek membaca snapshot terbit dari API. IndexedDB hanya dipertahankan untuk pemindahan draft lama.

## Menjalankan ketika database siap

Gunakan Node.js 22.12+ (jalur 22) atau 24+. Perintah PowerShell berikut dijalankan dari folder be:

1. Gunakan akun PostgreSQL yang memiliki izin CREATE DATABASE, atau buat database kosong khusus proyek melalui pgAdmin.
2. Isi DATABASE_URL di .env, contoh format:
   postgresql://USER:PASSWORD@localhost:5432/sdkatelier?schema=public
   URL-encode karakter khusus dalam password. Jangan taruh kredensial di fe atau VITE_*.
3. Jalankan:

~~~powershell
npm.cmd ci
npm.cmd run db:generate
npm.cmd run db:create
npm.cmd run db:check
npm.cmd run db:migrate
npm.cmd run db:seed
~~~

4. Isi ADMIN_EMAIL dan ADMIN_PASSWORD (12-128 karakter) di .env, lalu:

~~~powershell
npm.cmd run admin:create
npm.cmd run dev
~~~

Hapus ADMIN_PASSWORD dari .env setelah akun berhasil dibuat. Script admin:create tidak menimpa akun yang ada. Tidak ada registrasi publik. Kendala CHECK di migrasi membatasi Admin dan Workspace ke satu baris id=1.

Backend default: http://localhost:4000. GET /api/health memeriksa koneksi DB; server gagal start dengan pesan ringkas jika DATABASE_URL belum valid. npm run start digunakan untuk proses biasa. HOST default hanya loopback; atur sesuai deployment. Database dibuat secara eksplisit lewat db:create sesuai nama pada DATABASE_URL; jika sudah ada, script tidak membuat ulang atau menghapusnya. Seed tidak menimpa data lama atau menerbitkan konten.

## API

| Method | Path | Akses / tujuan |
| --- | --- | --- |
| GET | /api/health | Status koneksi database |
| GET | /api/content | JSON konten terbit untuk landing |
| POST | /api/auth/login | Email/password; menghasilkan cookie sesi |
| GET | /api/auth/me | Admin yang sedang login |
| POST | /api/auth/logout | Mencabut sesi saat ini |
| GET | /api/admin/content | Draft, published, revision, waktu simpan |
| PUT | /api/admin/content | Simpan seluruh draft: { content, revision } |
| POST | /api/admin/content/publish | Terbitkan draft: { revision } |
| GET | /api/admin/media | 100 upload terbaru |
| POST | /api/admin/media | Multipart satu file, field file |
| GET | /media/:filename | Media terbit, atau upload private untuk admin |

Semua operasi tulis membutuhkan header Origin yang sama dengan FRONTEND_ORIGIN, termasuk login dan upload. Frontend harus memakai fetch dengan credentials: "include" untuk API admin. Request JSON perlu Content-Type: application/json. Cookie sesi HttpOnly, SameSite=Strict, berlaku 8 jam; token sesi acak disimpan sebagai hash di database. Rate limit login 10 percobaan/15 menit per IP.

Contoh login dari frontend:

~~~js
await fetch("http://localhost:4000/api/auth/login", {
  method: "POST",
  credentials: "include",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password }),
});
~~~

Alur edit: GET admin/content -> ubah draft -> PUT dengan revision terakhir. PUT mengembalikan { draft, savedAt, revision } agar editor menerima versi server. Preview menyimpan perubahan sebelum membaca draft dengan sesi admin. Setelah draft disimpan, tombol Terbitkan meminta konfirmasi lalu mengirim POST publish dengan revision terakhir. Hasilnya { revision, publishedAt }; snapshot publik hanya berubah setelah transaksi berhasil. HTTP 409 berarti draft berubah sejak dibaca; jangan menimpa otomatis. Endpoint mengembalikan HTTP 422 dengan issues untuk validasi. Proyek status draft boleh belum lengkap dan tidak pernah masuk JSON publik.

Proyek, layanan, hero, About dan kontak berada di satu dokumen JSONB sesuai model CMS frontend. Pemisahan draft/published dan cek revision menjaga publikasi satu snapshot secara atomik. Penambahan/edit/hapus/urutan proyek dilakukan dengan mengubah array projects di draft. Ini bukan model tabel proyek terpisah; pencarian SQL/reporting kompleks dapat dinormalisasi nanti.

## Media

Foto JPG/PNG/WebP/GIF maksimal 8 MB; video MP4/WebM maksimal 40 MB. Tipe diperiksa dari isi file. SVG dan nama path dari pengguna tidak digunakan untuk menyimpan file. File mendapat UUID, disimpan di uploads, metadata di PostgreSQL. Upload dikirim satu per request; galeri multi-file bisa mengirim beberapa request berurutan.

URL dari upload berbentuk absolut PUBLIC_API_URL/media/UUID.ext. URL baru hanya bisa diakses admin sampai dipakai dalam snapshot terbit. Respons media memakai no-store agar file yang ditarik dari publik tidak terus disajikan cache aplikasi. File yang sudah diunduh pengunjung tentu tidak dapat ditarik kembali.

Belum ada penghapusan file otomatis: melepas foto dari draft tidak menghapus file yang masih dipakai published. Siapkan backup uploads bersama database. PUBLIC_API_URL harus stabil; perubahan domain membutuhkan pembaruan URL konten. Foto seed /images/... berasal dari public/images frontend.

## Integrasi frontend

Halaman publik menggunakan VITE_API_URL + /api/content secara default, tanpa cookie admin dan tanpa snapshot IndexedDB. VITE_CMS_CONTENT_URL hanya diperlukan untuk mengganti endpoint baca publik. Respons 404 sebelum publikasi pertama menampilkan halaman persiapan; kegagalan jaringan atau format konten menyediakan coba lagi tanpa data demo. Dashboard memakai auth, draft, upload dan publish melalui VITE_API_URL. Jika draft lokal lama tersedia, pengguna dapat menyalinnya ke editor; media diunggah dan referensi diganti URL permanen sebelum simpan eksplisit. Konflik 409 mempertahankan isian dengan pilihan unduh JSON atau muat versi server. Preview /preview memerlukan sesi dan membaca GET /api/admin/content; daftar proyek preview menyertakan draft. Simpan maupun Terbitkan menolak revision lama. Publikasi mengubah seluruh snapshot dan memfilter proyek yang masih draft.

Deploy frontend/backend pada situs yang sama (misalnya www.example.com dan api.example.com) agar SameSite=Strict bekerja; gunakan hostname lokal yang konsisten (localhost untuk keduanya, bukan campur 127.0.0.1). NODE_ENV=production mengharuskan HTTPS dan mengaktifkan Secure pada cookie. Atur TRUST_PROXY_HOPS hanya sesuai jumlah reverse proxy yang dipercaya. Rate limit saat ini tersimpan di memori satu proses; multi-instance memerlukan store bersama.

## Verifikasi

~~~powershell
npm.cmd test
npm.cmd run db:validate
npm.cmd run db:generate
~~~

Tes schema/password dan HTTP menjalankan middleware serta route nyata dengan repository pengganti di memori. Tes mencakup akses admin, pemeriksaan Origin, sesi/logout, pemisahan draft/published, konflik revision, validasi publish, upload palsu, dan akses file private/publik. Tes repository di memori tidak membuktikan transaksi PostgreSQL. Verifikasi browser tahap 3 juga telah dijalankan terhadap PostgreSQL asli menggunakan schema dan folder upload uji terpisah, mencakup simpan/reload, urutan foto, kegagalan sebagian upload, konflik revision, pemindahan data lokal, sesi kedaluwarsa dan gangguan jaringan. Tahap 4 juga diuji di browser dengan schema terpisah: preview privat/desktop/mobile, simpan sebelum preview, publikasi/batal/validasi/konflik, penghapusan proyek, privasi media, halaman publik dan pagination. Pengujian tidak menerbitkan draft proyek asli. File upload tes dibuat di direktori sementara tersendiri dan dibersihkan sesudah tes.

Migrasi awal dibuat dari schema tanpa database dan diberi CHECK singleton. Jalankan migrate deploy, bukan reset, untuk menerapkannya. Lockfile dipertahankan; override deepmerge-ts dan mysql2 memperbaiki advisory transitif Prisma dan sudah diuji lewat validate/generate.

Konfigurasi Prisma mengikuti [referensi resmi](https://docs.prisma.io/docs/orm/reference/prisma-config-reference); sesi dan header mengikuti [panduan keamanan Express](https://expressjs.com/en/advanced/best-practice-security/).

## Railway deployment

Dockerfile dan railway.json siap untuk satu service backend. Mount volume di /data, set UPLOAD_DIR=/data/uploads, DATABASE_URL ke Neon pooled, DIRECT_URL ke Neon direct, FRONTEND_ORIGIN dan PUBLIC_API_URL ke https://sdkatelier-fe.vercel.app. Jalankan start:deploy: migrasi deploy + seed idempotent, lalu bootstrap admin jika BOOTSTRAP_ADMIN=true dan belum ada admin. Hapus password dan flag bootstrap setelah akun dibuat. Seed tidak menerbitkan konten atau menyalin data lokal.

Frontend menggunakan proxy Vercel untuk /api dan /media supaya cookie Strict tetap bekerja. Di repository frontend, jalankan node scripts/configure-vercel-backend.mjs https://NAMA-API.up.railway.app setelah domain Railway tersedia, kemudian push dan redeploy frontend terbaru. Panduan lengkap ada di fe/docs/deploy-railway.md pada workspace.
