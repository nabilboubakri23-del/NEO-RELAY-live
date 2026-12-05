import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import {
  adminDeleteBotLink,
  adminDeleteRelayUser,
  adminListBotLinks,
  adminListRelaySessions,
  adminListUsers,
  adminRevokeUserSessions,
  adminUserById,
  clearAdminAuthFailures,
  createSession,
  deleteSession,
  findSessionUser,
  isAdminAuthLocked,
  recordAdminAuthFailure,
} from "../db";
import { whatsappClient } from "../connectors/whatsappClient";
import { permanentlyDeleteBotStorage } from "../botStorage";
import { isOwnerEmail } from "./access";
import { currentUser, currentUserRaw, csrfOriginAllowed, digest } from "./session";

const ADMIN_COOKIE = "neo_relay_admin";
const ADMIN_TTL_MS = 15 * 60_000;

function cookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) {
      try { return decodeURIComponent(value.join("=")); } catch { return undefined; }
    }
  }
  return undefined;
}

function configuredAdminPassword(): string | null {
  const value = process.env.ADMIN_PANEL_PASSWORD;
  // Fail closed unless the Render secret is long enough to resist online guessing.
  return value && Buffer.byteLength(value, "utf8") >= 24 && Buffer.byteLength(value, "utf8") <= 256 ? value : null;
}

function constantTimeSecretMatch(input: string, expected: string): boolean {
  const supplied = createHash("sha256").update(input, "utf8").digest();
  const configured = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(supplied, configured) && Buffer.byteLength(input, "utf8") === Buffer.byteLength(expected, "utf8");
}

async function isAdminUnlocked(req: Request): Promise<boolean> {
  const owner = await currentUser(req);
  const token = cookie(req, ADMIN_COOKIE);
  if (!owner || !isOwnerEmail(owner.email) || !token || token.length > 128) return false;
  const found = await findSessionUser(digest(token));
  return Boolean(found && found.user.id === owner.id && found.session.expiresAt.getTime() > Date.now());
}

function setAdminCookie(res: Response, token: string) {
  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/api/admin",
    maxAge: ADMIN_TTL_MS,
  });
}

export async function revokeAdminSession(req: Request, res: Response): Promise<void> {
  const token = cookie(req, ADMIN_COOKIE);
  if (token && token.length <= 128) await deleteSession(digest(token));
  res.clearCookie(ADMIN_COOKIE, { httpOnly: true, secure: true, sameSite: "strict", path: "/api/admin" });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start-bot"), id: z.number().int().positive(), method: z.enum(["qr", "phone"]) }),
  z.object({ action: z.literal("stop-bot"), id: z.number().int().positive() }),
  z.object({ action: z.literal("delete-link"), id: z.number().int().positive() }),
  z.object({ action: z.literal("revoke-user-sessions"), userId: z.number().int().positive() }),
  z.object({ action: z.literal("delete-user"), userId: z.number().int().positive() }),
]);

export function registerAdminRoutes(app: Express) {
  app.get("/api/admin/status", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const user = await currentUserRaw(req);
      const owner = Boolean(user && isOwnerEmail(user.email));
      return res.json({ allowed: owner, unlocked: owner ? await isAdminUnlocked(req) : false });
    } catch {
      return res.status(503).json({ allowed: false, unlocked: false });
    }
  });

  app.post("/api/admin/unlock", async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    try {
      const user = await currentUserRaw(req);
      if (!user) return res.status(401).json({ error: "سجّل الدخول أولاً." });
      if (await isAdminAuthLocked(user.id)) return res.status(423).json({ error: "تم تعليق الوصول إلى لوحة الإدارة مؤقتاً." });

      if (!isOwnerEmail(user.email)) {
        const attempt = await recordAdminAuthFailure(user.id, 3, 24 * 60 * 60_000, 30 * 24 * 60 * 60_000);
        return res.status(attempt.locked ? 423 : 403).json({ error: attempt.locked ? "تم تعليق الوصول إلى لوحة الإدارة لهذا الحساب." : "لا يملك هذا الحساب صلاحية الوصول إلى لوحة الإدارة." });
      }

      const expected = configuredAdminPassword();
      const supplied = typeof req.body?.password === "string" ? req.body.password : "";
      const valid = Boolean(expected && supplied.length <= 256 && constantTimeSecretMatch(supplied, expected));
      if (!valid) {
        const attempt = await recordAdminAuthFailure(user.id, 5, 15 * 60_000, 15 * 60_000);
        const message = attempt.locked ? "تم تعليق الوصول إلى لوحة الإدارة مؤقتاً." : expected ? "كلمة المرور غير صحيحة." : "لوحة الإدارة غير مهيّأة بعد. أضف سراً قوياً في إعدادات Render.";
        return res.status(attempt.locked ? 423 : 401).json({ error: message });
      }

      if (await isAdminAuthLocked(user.id)) return res.status(423).json({ error: "تم تعليق الوصول إلى لوحة الإدارة مؤقتاً." });
      await clearAdminAuthFailures(user.id);
      const token = randomBytes(32).toString("base64url");
      await createSession({ tokenHash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + ADMIN_TTL_MS) });
      setAdminCookie(res, token);
      return res.json({ ok: true, expiresInSeconds: ADMIN_TTL_MS / 1000 });
    } catch {
      return res.status(503).json({ error: "تعذر فتح لوحة الإدارة حالياً." });
    }
  });

  app.post("/api/admin/lock", async (req, res) => {
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    try { await revokeAdminSession(req, res); return res.json({ ok: true }); }
    catch { return res.status(503).json({ error: "تعذر إنهاء جلسة الإدارة." }); }
  });

  app.get("/api/admin/data", async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      if (!await isAdminUnlocked(req)) return res.status(403).json({ error: "يلزم فتح لوحة الإدارة أولاً." });
      const [users, links, sessions] = await Promise.all([adminListUsers(), adminListBotLinks(), adminListRelaySessions()]);
      const botSessions = await Promise.all(links.map(async (link) => {
        let session = null;
        let statusError = false;
        if (whatsappClient.configured()) {
          try {
            const result = await whatsappClient.status(link.ownerNumber);
            session = result.session ? {
              state: result.session.state,
              method: result.session.method ?? null,
              createdAt: result.session.createdAt ?? null,
              expiresAt: result.session.expiresAt ?? null,
              message: result.session.message ?? null,
            } : null;
          } catch { statusError = true; }
        }
        return { ...link, session, statusError };
      }));
      return res.json({ ownerEmail: (await currentUser(req))?.email ?? null, counts: { users: users.length, links: links.length, appSessions: sessions.length }, users, sessions, links: botSessions });
    } catch {
      return res.status(503).json({ error: "تعذر تحميل بيانات الإدارة." });
    }
  });

  app.post("/api/admin/action", async (req, res) => {
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    try {
      if (!await isAdminUnlocked(req)) return res.status(403).json({ error: "يلزم فتح لوحة الإدارة أولاً." });
      const parsed = actionSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "إجراء أو بيانات غير صالحة." });
      const input = parsed.data;

      if (input.action === "start-bot" || input.action === "stop-bot" || input.action === "delete-link") {
        const link = (await adminListBotLinks()).find((item) => item.id === input.id);
        if (!link) return res.status(404).json({ error: "الرابط غير موجود." });
        if (input.action === "start-bot") {
          const result = await whatsappClient.start(link.ownerNumber, input.method);
          return res.json({ ok: true, session: result.session ? { state: result.session.state, method: result.session.method ?? null, createdAt: result.session.createdAt ?? null, expiresAt: result.session.expiresAt ?? null, qrDataUrl: result.session.qrDataUrl ?? null, pairingCode: result.session.pairingCode ?? null, message: result.session.message ?? null } : null });
        }
        if (input.action === "stop-bot") {
          await whatsappClient.stop(link.ownerNumber);
          return res.json({ ok: true });
        }
        if (!whatsappClient.configured()) return res.status(503).json({ error: "تعذر التحقق من إيقاف جلسة البوت؛ لم يُحذف الرابط." });
        await whatsappClient.stop(link.ownerNumber);
        const stoppedSession = (await whatsappClient.status(link.ownerNumber)).session;
        if (stoppedSession && !["stopped", "expired", "failed", "disconnected"].includes(stoppedSession.state)) {
          return res.status(503).json({ error: "ما زالت جلسة البوت نشطة؛ لم يُحذف الرابط أو التخزين." });
        }
        await permanentlyDeleteBotStorage(input.id);
        await adminDeleteBotLink(input.id);
        return res.json({ ok: true });
      }

      const target = await adminUserById(input.userId);
      if (!target) return res.status(404).json({ error: "الحساب غير موجود." });
      if (isOwnerEmail(target.email)) return res.status(403).json({ error: "لا يمكن حذف أو إنهاء جلسات حساب المالك من هذه اللوحة." });
      if (input.action === "revoke-user-sessions") {
        await adminRevokeUserSessions(input.userId);
        return res.json({ ok: true });
      }
      const ownedLinks = (await adminListBotLinks()).filter((link) => link.userId === input.userId);
      if (ownedLinks.length > 0 && !whatsappClient.configured()) {
        return res.status(503).json({ error: "تعذر التحقق من إيقاف جلسات البوت؛ لم يُحذف الحساب." });
      }
      for (const link of ownedLinks) {
        await whatsappClient.stop(link.ownerNumber);
        const session = (await whatsappClient.status(link.ownerNumber)).session;
        if (session && !["stopped", "expired", "failed", "disconnected"].includes(session.state)) {
          return res.status(503).json({ error: "ما زالت جلسة أحد البوتات نشطة؛ لم يُحذف الحساب أو التخزين." });
        }
      }
      for (const link of ownedLinks) await permanentlyDeleteBotStorage(link.id);
      await adminDeleteRelayUser(input.userId);
      return res.json({ ok: true });
    } catch (error) {
      const message = (error as Error).message;
      if (message === "BOT_CONTROL_NOT_CONFIGURED" || message === "BOT_CONTROL_ENDPOINT_MISSING") return res.status(503).json({ error: "تكامل خادم البوت غير مهيأ أو غير متاح." });
      return res.status(503).json({ error: "تعذر تنفيذ الإجراء. لم يُحذف الحساب إذا تعذر إيقاف جلساته." });
    }
  });
}
