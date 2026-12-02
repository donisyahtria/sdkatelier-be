import { Router } from "express";
import { z } from "zod";
import { HttpError } from "./errors.js";
import { draftSchema, publishedSnapshot } from "./content-schema.js";
const revisionSchema = z.number().int().positive();
export function contentRouter(db) {
  const router = Router();
  router.get("/", async (req, res) => {
    const workspace = await db.workspace.findUnique({ where: { id: 1 } });
    if (!workspace) throw new HttpError(404, "Jalankan seed konten terlebih dahulu.");
    res.json(workspace);
  });
  router.put("/", async (req, res) => {
    const { content, revision } = z.object({ content: draftSchema, revision: revisionSchema }).parse(req.body);
    const savedAt = new Date();
    const result = await db.workspace.updateMany({
      where: { id: 1, revision }, data: { draft: content, savedAt, revision: { increment: 1 } },
    });
    if (!result.count) throw new HttpError(409, "Konten telah berubah. Muat ulang sebelum menyimpan.");
    res.json({ draft: content, savedAt, revision: revision + 1 });
  });
  router.post("/publish", async (req, res) => {
    const { revision } = z.object({ revision: revisionSchema }).parse(req.body);
    const result = await db.$transaction(async (tx) => {
      const workspace = await tx.workspace.findUnique({ where: { id: 1 } });
      if (!workspace || workspace.revision !== revision) throw new HttpError(409, "Draft telah berubah. Muat ulang sebelum publish.");
      const published = publishedSnapshot(workspace.draft);
      const publishedAt = new Date();
      const update = await tx.workspace.updateMany({
        where: { id: 1, revision }, data: { published, publishedAt, revision: { increment: 1 } },
      });
      if (!update.count) throw new HttpError(409, "Draft telah berubah. Muat ulang sebelum publish.");
      return { revision: revision + 1, publishedAt };
    });
    res.json(result);
  });
  return router;
}
