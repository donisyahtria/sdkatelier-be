import { Router } from "express";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { HttpError } from "./errors.js";
import { referencesMedia } from "./content-schema.js";
const types = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
  ["image/gif", "gif"], ["video/mp4", "mp4"], ["video/webm", "webm"],
]);
export function mediaRouter(db, config) {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024, files: 1, fields: 0, parts: 1 } });
  router.get("/", async (req, res) => {
    const rows = await db.media.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
    res.json({ items: rows.map((row) => ({ ...row, url: config.PUBLIC_API_URL + "/media/" + row.filename })) });
  });
  router.post("/", upload.single("file"), async (req, res) => {
    if (!req.file) throw new HttpError(400, "Pilih satu file pada field file.");
    const type = await fileTypeFromBuffer(req.file.buffer).catch(() => undefined);
    if (!type || !types.has(type.mime)) throw new HttpError(415, "File harus JPG, PNG, WebP, GIF, MP4, atau WebM.");
    if (type.mime.startsWith("image/") && req.file.size > 8 * 1024 * 1024) throw new HttpError(413, "Foto maksimal 8 MB.");
    const filename = randomUUID() + "." + types.get(type.mime);
    const path = join(config.uploadDir, filename);
    await writeFile(path, req.file.buffer, { flag: "wx" });
    let media;
    try {
      media = await db.media.create({ data: {
        filename, originalName: req.file.originalname.slice(0, 255), mimeType: type.mime, size: req.file.size,
      } });
    } catch (error) { await unlink(path).catch(() => {}); throw error; }
    res.status(201).json({ ...media, url: config.PUBLIC_API_URL + "/media/" + filename });
  });
  return router;
}
export function serveMedia(db, config, identify) {
  return async (req, res) => {
    const media = await db.media.findUnique({ where: { filename: req.params.filename } });
    if (!media) throw new HttpError(404, "Media tidak ditemukan.");
    const workspace = await db.workspace.findUnique({ where: { id: 1 }, select: { published: true } });
    const isPublic = referencesMedia(workspace?.published, config.PUBLIC_API_URL + "/media/" + media.filename);
    if (!isPublic && !await identify(req)) throw new HttpError(404, "Media tidak ditemukan.");
    // Keep draft uploads private, including after a previously published file is withdrawn.
    res.set("Cache-Control", "private, no-store");
    res.type(media.mimeType);
    res.sendFile(media.filename, { root: config.uploadDir, dotfiles: "deny" }, (error) => {
      if (error && !res.headersSent) res.status(error.statusCode === 404 ? 404 : 500).json({ error: "Media tidak tersedia." });
    });
  };
}
