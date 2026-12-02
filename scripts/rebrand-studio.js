import { createDb } from "../src/db.js";
import { readConfig } from "../src/config.js";
import { draftSchema } from "../src/content-schema.js";

// Replace branding in text fields without renaming record IDs or media locations.
function rebrand(value, field = "") {
  if (typeof value === "string") {
    if (["id", "src", "poster", "images", "instagramUrl"].includes(field)) return value;
    const contact = value.replace(/hello@djiwaruang\.studio/gi, "hello@sdkatelier.id");
    if (field === "email") return contact;
    if (/^(?:https?:|asset:|blob:|\/)/i.test(contact)) return contact;
    return contact.replace(/\bdjiwaruang(?:\s+studio)?\b/gi, "SDK Atelier");
  }
  if (Array.isArray(value)) return value.map((item) => rebrand(item, field));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rebrand(item, key)]));
  return value;
}

const db = createDb(readConfig().DATABASE_URL);
try {
  await db.$transaction(async (tx) => {
    const workspace = await tx.workspace.findUnique({ where: { id: 1 } });
    if (!workspace) { console.log("Belum ada workspace; seed baru sudah memakai SDK Atelier."); return; }
    const draft = rebrand(workspace.draft);
    const published = workspace.published ? rebrand(workspace.published) : null;
    draftSchema.parse(draft);
    if (published) draftSchema.parse(published);
    const draftChanged = JSON.stringify(draft) !== JSON.stringify(workspace.draft);
    const publishedChanged = JSON.stringify(published) !== JSON.stringify(workspace.published);
    const summary = { draftNeedsUpdate: draftChanged, publishedNeedsUpdate: publishedChanged, draftProjects: draft.projects.length, publishedProjects: published?.projects.length ?? 0 };
    if (process.argv.includes("--check") || (!draftChanged && !publishedChanged)) { console.log(JSON.stringify(summary)); return; }
    const result = await tx.workspace.updateMany({
      where: { id: 1, revision: workspace.revision },
      data: { ...(draftChanged ? { draft, savedAt: new Date() } : {}), ...(publishedChanged ? { published } : {}), revision: { increment: 1 } },
    });
    if (result.count !== 1) throw new Error("Draft berubah di tab lain; jalankan ulang setelah memuat versi terbaru.");
    const updated = await tx.workspace.findUnique({ where: { id: 1 } });
    if (JSON.stringify(updated.draft) !== JSON.stringify(draft) || JSON.stringify(updated.published) !== JSON.stringify(published)) {
      // JSONB key order may differ. Compare content with sorted object keys.
      const stable = (value) => JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
      if (stable(updated.draft) !== stable(draft) || stable(updated.published) !== stable(published)) throw new Error("Verifikasi konten gagal; perubahan dibatalkan.");
    }
    console.log(JSON.stringify({ updated: true, ...summary, publishedAtPreserved: String(updated.publishedAt) === String(workspace.publishedAt) }));
  });
} catch (error) {
  console.error("Rebrand gagal:", error.code || error.name, error instanceof Error && !error.code ? error.message.split("\n").at(-1) : "");
  process.exitCode = 1;
} finally { await db.$disconnect(); }
