import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { hashPassword, verifyPassword } from "../src/auth.js";
import { draftSchema, publishedSnapshot } from "../src/content-schema.js";
import { readConfig } from "../src/config.js";
const fixture = JSON.parse(await readFile(new URL("../prisma/content.seed.json", import.meta.url), "utf8"));

test("publish validates full content, allows unfinished drafts, and never leaks draft projects", () => {
  const draft = structuredClone(fixture);
  draft.projects.push({ ...draft.projects[0], id: "private", status: "draft", name: "", images: [] });
  const published = publishedSnapshot(draft);
  assert.equal(published.projects.length, fixture.projects.length);
  assert.equal(draft.projects.length, fixture.projects.length + 1);
  draft.projects[0].images = [];
  assert.throws(() => publishedSnapshot(draft));
  draft.projects[0].images = ["blob:browser-only"];
  assert.equal(draftSchema.safeParse(draft).success, false);
  draft.projects[0].images = ["javascript:alert(1)"];
  assert.equal(draftSchema.safeParse(draft).success, false);
});

test("draft rejects duplicate IDs and unsupported categories", () => {
  const draft = structuredClone(fixture);
  draft.projects.push(draft.projects[0]);
  assert.equal(draftSchema.safeParse(draft).success, false);
  draft.projects.pop();
  draft.projects[0].category = "invalid";
  assert.equal(draftSchema.safeParse(draft).success, false);
});

test("passwords use independent salts and cannot authenticate with the wrong password", async () => {
  const first = await hashPassword("test-password-only");
  const second = await hashPassword("test-password-only");
  assert.notEqual(first, second);
  assert.equal(await verifyPassword("test-password-only", first), true);
  assert.equal(await verifyPassword("different-password", first), false);
});

test("configuration refuses missing DB and insecure production origins", () => {
  assert.throws(() => readConfig({ DATABASE_URL: "" }), /DATABASE_URL/);
  assert.throws(() => readConfig({ DATABASE_URL: "postgresql://localhost/test", NODE_ENV: "production" }), /HTTPS/);
});

// Repository double: exercises the real HTTP middleware/routes, not PostgreSQL persistence.
async function fixtureApp() {
  const uploadDir = await mkdtemp(join(tmpdir(), "sdkatelier-be-test-"));
  const state = {
    workspace: { id: 1, draft: structuredClone(fixture), published: null, revision: 1 },
    sessions: new Map(), media: [],
    admin: { id: 1, email: "admin@example.test", passwordHash: await hashPassword("test-password-only") },
  };
  const db = {
    admin: { findUnique: async () => state.admin },
    session: {
      findUnique: async ({ where }) => {
        const row = state.sessions.get(where.tokenHash);
        return row ? { ...row, admin: state.admin } : null;
      },
      create: async ({ data }) => { state.sessions.set(data.tokenHash, data); return data; },
      deleteMany: async ({ where }) => {
        for (const [key, row] of state.sessions) {
          if (key === where.tokenHash || where.OR?.some((rule) => key === rule.tokenHash ||
              (rule.expiresAt && row.expiresAt <= rule.expiresAt.lte))) state.sessions.delete(key);
        }
      },
    },
    workspace: {
      findUnique: async () => structuredClone(state.workspace),
      updateMany: async ({ where, data }) => {
        if (where.revision !== state.workspace.revision) return { count: 0 };
        const { revision, ...rest } = data;
        Object.assign(state.workspace, structuredClone(rest));
        state.workspace.revision += revision.increment;
        return { count: 1 };
      },
    },
    media: {
      findUnique: async ({ where }) => state.media.find((row) => row.filename === where.filename) || null,
      findMany: async () => state.media,
      create: async ({ data }) => { const row = { id: "test-media", ...data }; state.media.push(row); return row; },
    },
    $queryRaw: async () => [{ "?column?": 1 }],
    $transaction: async (callback) => callback(db),
  };
  const config = { NODE_ENV: "test", TRUST_PROXY_HOPS: 0, FRONTEND_ORIGIN: "http://localhost:5173", PUBLIC_API_URL: "http://localhost:4000", uploadDir };
  return { app: createApp({ db, config }), state, config, clean: () => rm(uploadDir, { recursive: true, force: true }) };
}

test("HTTP auth, CSRF, private draft, revision conflicts, publication, uploads and logout", async () => {
  const { app, state, config, clean } = await fixtureApp();
  const agent = request.agent(app);
  const origin = config.FRONTEND_ORIGIN;
  try {
    await request(app).get("/api/health").expect(200);
    await request(app).get("/api/admin/content").expect(401);
    await request(app).get("/api/content").expect(404);
    await request(app).post("/api/auth/login").send({ email: state.admin.email, password: "test-password-only" }).expect(403);
    await agent.post("/api/auth/login").set("Origin", origin).send({ email: state.admin.email, password: "wrong" }).expect(401);
    const login = await agent.post("/api/auth/login").set("Origin", origin).send({ email: state.admin.email, password: "test-password-only" }).expect(200);
    assert.match(login.headers["set-cookie"][0], /HttpOnly/);
    assert.match(login.headers["set-cookie"][0], /SameSite=Strict/);
    assert.equal(JSON.stringify(login.body).includes("passwordHash"), false);
    await agent.get("/api/auth/me").expect(200);
    await agent.put("/api/admin/content").set("Origin", "https://untrusted.example").send({}).expect(403);

    const content = structuredClone(fixture);
    content.studio.name = "Draft studio";
    content.projects.push({ ...content.projects[0], id: "secret", name: "", images: [], status: "draft" });
    await agent.put("/api/admin/content").set("Origin", origin).send({ content, revision: 1 }).expect(200);
    await request(app).get("/api/content").expect(404);
    await agent.put("/api/admin/content").set("Origin", origin).send({ content, revision: 1 }).expect(409);
    await agent.post("/api/admin/content/publish").set("Origin", origin).send({ revision: 2 }).expect(200);
    const publicContent = await request(app).get("/api/content").expect(200);
    assert.equal(publicContent.body.studio.name, "Draft studio");
    assert.equal(publicContent.body.projects.some((project) => project.id === "secret"), false);
    const incomplete = structuredClone(content);
    incomplete.studio.email = "";
    await agent.put("/api/admin/content").set("Origin", origin).send({ content: incomplete, revision: 3 }).expect(200);
    await agent.post("/api/admin/content/publish").set("Origin", origin).send({ revision: 4 }).expect(422);
    assert.equal((await request(app).get("/api/content")).body.studio.email, fixture.studio.email);
    await agent.post("/api/admin/content/publish").set("Origin", origin).send({ revision: 3 }).expect(409);

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    await request(app).post("/api/admin/media").set("Origin", origin).attach("file", png, "pixel.png").expect(401);
    await agent.post("/api/admin/media").set("Origin", origin).attach("file", Buffer.from("<svg></svg>"), "fake.png").expect(415);
    const uploaded = await agent.post("/api/admin/media").set("Origin", origin).attach("file", png, "../../pixel.png").expect(201);
    const path = new URL(uploaded.body.url).pathname;
    assert.match(uploaded.body.filename, /^[a-f0-9-]+\.png$/);
    await request(app).get(path).expect(404);
    await agent.get(path).expect(200);
    content.projects[0].images = [uploaded.body.url];
    await agent.put("/api/admin/content").set("Origin", origin).send({ content, revision: 4 }).expect(200);
    await agent.post("/api/admin/content/publish").set("Origin", origin).send({ revision: 5 }).expect(200);
    const media = await request(app).get(path).expect(200);
    assert.match(media.headers["cache-control"], /no-store/);
    assert.equal(media.headers["content-type"], "image/png");
    await agent.post("/api/auth/logout").set("Origin", origin).expect(204);
    await agent.get("/api/auth/me").expect(401);
    assert.equal(state.sessions.size, 0);
  } finally { await clean(); }
});

test("deployment config binds publicly and honors persistent upload mount without weakening local defaults", () => {
  const env = { DATABASE_URL: "postgresql://localhost/test", FRONTEND_ORIGIN: "https://sdkatelier-fe.vercel.app", PUBLIC_API_URL: "https://sdkatelier-fe.vercel.app", NODE_ENV: "production", UPLOAD_DIR: "/data/uploads", PORT: "8080" };
  const production = readConfig(env);
  assert.equal(production.HOST, "0.0.0.0");
  assert.equal(production.PORT, 8080);
  assert.match(production.uploadDir.replaceAll("\\", "/"), /\/data\/uploads$/);
  assert.equal(readConfig({ DATABASE_URL: env.DATABASE_URL }).HOST, "127.0.0.1");
  assert.throws(() => readConfig({ ...env, UPLOAD_DIR: "" }), /UPLOAD_DIR/);
});
