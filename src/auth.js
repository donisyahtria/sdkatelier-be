import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { HttpError } from "./errors.js";
const scrypt = promisify(scryptCallback);
const COOKIE = "djiwa_session";
const SESSION_MS = 8 * 60 * 60 * 1000;
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return salt + ":" + key.toString("hex");
}
export async function verifyPassword(password, stored) {
  const [salt, encoded] = stored.split(":");
  const actual = await scrypt(password, salt, 64);
  const expected = Buffer.from(encoded, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");

export function createAuth(db, config) {
  const cookieOptions = { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: "strict", path: "/" };
  const dummyHash = hashPassword(randomBytes(32).toString("hex"));
  async function identify(req) {
    const token = req.cookies?.[COOKIE];
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return null;
    const session = await db.session.findUnique({ where: { tokenHash: tokenHash(token) }, include: { admin: true } });
    return session && session.expiresAt > new Date() ? session : null;
  }
  async function requireAdmin(req, res, next) {
    const session = await identify(req);
    if (!session) throw new HttpError(401, "Silakan login sebagai admin.");
    req.admin = { id: session.admin.id, email: session.admin.email };
    next();
  }
  const router = Router();
  router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.post("/login", rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false,
    message: { error: "Terlalu banyak percobaan login. Coba lagi nanti." },
  }), async (req, res) => {
    const input = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).parse(req.body);
    const admin = await db.admin.findUnique({ where: { id: 1 } });
    const valid = await verifyPassword(input.password, admin?.passwordHash || await dummyHash);
    if (!admin || !valid || admin.email !== input.email.toLowerCase()) throw new HttpError(401, "Email atau password salah.");
    const token = randomBytes(32).toString("hex");
    await db.$transaction(async (tx) => {
      await tx.session.deleteMany({ where: { OR: [
        { expiresAt: { lte: new Date() } },
        ...(req.cookies[COOKIE] ? [{ tokenHash: tokenHash(String(req.cookies[COOKIE])) }] : []),
      ] } });
      await tx.session.create({ data: { tokenHash: tokenHash(token), adminId: 1, expiresAt: new Date(Date.now() + SESSION_MS) } });
    });
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_MS });
    res.json({ admin: { id: admin.id, email: admin.email } });
  });
  router.get("/me", requireAdmin, (req, res) => res.json({ admin: req.admin }));
  router.post("/logout", async (req, res) => {
    const token = req.cookies?.[COOKIE];
    if (typeof token === "string") await db.session.deleteMany({ where: { tokenHash: tokenHash(token) } });
    res.clearCookie(COOKIE, cookieOptions);
    res.status(204).end();
  });
  return { router, requireAdmin, identify };
}
