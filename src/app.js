import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { ZodError } from "zod";
import { createAuth } from "./auth.js";
import { contentRouter } from "./content-routes.js";
import { mediaRouter, serveMedia } from "./media-routes.js";
import { HttpError } from "./errors.js";

export function createApp({ db, config }) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: config.FRONTEND_ORIGIN, credentials: true }));
  app.use(cookieParser());
  app.use("/api", rateLimit({ windowMs: 60000, limit: 200, standardHeaders: "draft-8", legacyHeaders: false }));
  app.use("/api", (req, res, next) => {
    // Require the known frontend origin for every write, including login and multipart uploads.
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.get("Origin") !== config.FRONTEND_ORIGIN) {
      throw new HttpError(403, "Origin permintaan tidak diizinkan.");
    }
    next();
  });
  app.use(express.json({ limit: "2mb" }));
  const auth = createAuth(db, config);
  app.get("/api/health", async (req, res) => {
    try { await db.$queryRaw`SELECT 1`; res.json({ status: "ok", database: "connected" }); }
    catch { res.status(503).json({ status: "unavailable", database: "disconnected" }); }
  });
  app.get("/api/content", async (req, res) => {
    const workspace = await db.workspace.findUnique({ where: { id: 1 }, select: { published: true } });
    if (!workspace?.published) throw new HttpError(404, "Konten belum diterbitkan.");
    res.set("Cache-Control", "no-cache").json(workspace.published);
  });
  app.use("/api/auth", auth.router);
  app.use("/api/admin", auth.requireAdmin, (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use("/api/admin/content", contentRouter(db));
  app.use("/api/admin/media", mediaRouter(db, config));
  app.get("/media/:filename", serveMedia(db, config, auth.identify));
  app.use((req, res) => res.status(404).json({ error: "Endpoint tidak ditemukan." }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ZodError) return res.status(422).json({ error: "Data belum valid.", issues: error.issues.map(({ path, message }) => ({ path, message })) });
    if (error instanceof multer.MulterError) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Upload tidak valid atau melebihi batas." });
    if (error.type === "entity.too.large") return res.status(413).json({ error: "Konten terlalu besar." });
    if (error.type === "entity.parse.failed") return res.status(400).json({ error: "JSON tidak valid." });
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error("API error:", error.code || error.name || "UnknownError");
    res.status(500).json({ error: "Terjadi kesalahan pada server." });
  });
  return app;
}
