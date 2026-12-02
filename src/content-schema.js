import { z } from "zod";
const text = z.string().max(20000);
const short = z.string().max(300);
const mediaUrl = z.string().max(2048).refine((value) => {
  if (!value) return true;
  if (/^\/(?!\/)/.test(value)) return true;
  try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
}, "Gunakan URL http(s) atau path /media; blob: dan asset: lokal harus diunggah ulang.");
const image = z.object({ src: mediaUrl, alt: short });
const project = z.object({
  id: z.string().min(1).max(100),
  name: short, category: z.enum(["Residential", "Commercial"]),
  location: short, year: short, description: text,
  images: z.array(mediaUrl).max(100),
  status: z.enum(["draft", "published"]),
  featured: z.boolean(), order: z.number().int().min(0).max(1000000),
});
export const draftSchema = z.object({
  studio: z.object({ name: short, email: short, location: short, instagramUrl: mediaUrl }),
  hero: z.object({
    eyebrow: short, caption: short, title: z.tuple([short, short]),
    media: z.object({ type: z.enum(["image", "gif", "video"]), src: mediaUrl, poster: mediaUrl.optional(), alt: short }),
  }),
  about: z.object({ heading: z.tuple([short, short, short]), text, more: text, images: z.tuple([image, image]) }),
  portfolio: z.object({ featuredLimit: z.union([z.literal(4), z.literal(6)]) }),
  projects: z.array(project).max(1000),
  services: z.array(z.object({ title: short, stage: short, description: text })).min(1).max(20),
  journal: z.object({ title: short, caption: short, images: z.tuple([image, image]) }),
}).superRefine((content, ctx) => {
  if (new Set(content.projects.map((p) => p.id)).size !== content.projects.length) {
    ctx.addIssue({ code: "custom", path: ["projects"], message: "ID proyek harus unik." });
  }
});
export const publishSchema = draftSchema.superRefine((content, ctx) => {
  const required = (value, path) => {
    if (!value?.trim()) ctx.addIssue({ code: "custom", path, message: "Wajib diisi sebelum publish." });
  };
  const visit = (value, path = []) => {
    if (typeof value === "string") {
      if (!["instagramUrl", "poster"].includes(path.at(-1))) required(value, path);
    } else if (Array.isArray(value)) value.forEach((item, index) => visit(item, [...path, index]));
    else if (value && typeof value === "object") Object.entries(value).forEach(([key, item]) => visit(item, [...path, key]));
  };
  visit({ ...content, projects: content.projects.filter((p) => p.status === "published") });
  if (!z.email().safeParse(content.studio.email).success) ctx.addIssue({ code: "custom", path: ["studio", "email"], message: "Email tidak valid." });
  if (content.hero.media.type !== "image") required(content.hero.media.poster, ["hero", "media", "poster"]);
  content.projects.forEach((p, i) => {
    if (p.status === "published" && !p.images.length) ctx.addIssue({ code: "custom", path: ["projects", i, "images"], message: "Tambahkan minimal satu foto." });
  });
});
export function publishedSnapshot(draft) {
  const content = publishSchema.parse(draft);
  return { ...content, projects: content.projects.filter((p) => p.status === "published") };
}
export function referencesMedia(value, url) {
  if (typeof value === "string") return value === url;
  if (Array.isArray(value)) return value.some((item) => referencesMedia(item, url));
  return value && typeof value === "object" && Object.values(value).some((item) => referencesMedia(item, url));
}
