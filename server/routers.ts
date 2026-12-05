import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  activateBotLink,
  deleteBotLink,
  findBotLinkByOwnerNumber,
  findOwnedBotLink,
  listBotLinks,
  listTrashedBotLinks,
  markBotLinkConnected,
  moveBotLinkToTrash,
  createPendingBotLink,
  releasePendingBotLink,
  restoreBotLinkFromTrash,
} from "./db";
import { revokeAdminSession } from "./auth/admin";
import { revokeCurrentSession, publicUser } from "./auth/session";
import { whatsappClient, type RemoteSession } from "./connectors/whatsappClient";
import { getBotStorageStatus, initializeBotStorage, permanentlyDeleteBotStorage } from "./botStorage";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

function maskNumber(number: string) { return number.length < 6 ? "••••" : `${number.slice(0, 3)}••••${number.slice(-3)}`; }
function publicSession(session: RemoteSession | null) {
  if (!session) return null;
  return { state: session.state, method: session.method ?? null, createdAt: session.createdAt ?? null, expiresAt: session.expiresAt ?? null, qrDataUrl: session.qrDataUrl ?? null, pairingCode: session.pairingCode ?? null, message: session.message ?? null };
}
const TERMINAL_SESSION_STATES = ["failed", "stopped", "expired"];
/**
 * Release a pending link whose session ended, but keep a freshly failed one
 * until its ten-minute claim expires: deleting the row at once makes the open
 * linking modal lose the bot's real error and show a generic status message.
 * Retrying with the same number reuses the kept row, so nothing is blocked.
 */
function shouldReleasePending(link: { linkStatus: string; pendingExpiresAt: Date | null }, session: RemoteSession | null) {
  if (link.linkStatus !== "pending" || !TERMINAL_SESSION_STATES.includes(session?.state ?? "")) return false;
  if (session?.state !== "failed") return true;
  const claimUntil = link.pendingExpiresAt ? new Date(link.pendingExpiresAt).getTime() : 0;
  return claimUntil <= Date.now();
}

async function sessionFor(ownerNumber: string) {
  if (!whatsappClient.configured()) return null;
  try { return (await whatsappClient.status(ownerNumber)).session; } catch { return null; }
}
function connectedAt(session: RemoteSession | null): Date | null {
  if (session?.state !== "connected" || !session.createdAt) return null;
  const value = new Date(session.createdAt);
  return Number.isNaN(value.getTime()) ? null : value;
}
function publicStorageStatus(status: Awaited<ReturnType<typeof getBotStorageStatus>>) {
  return { ...status, lastUpdatedAt: status.lastUpdatedAt?.toISOString() ?? null };
}

async function requireBotStopped(ownerNumber: string) {
  if (!whatsappClient.configured()) {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذر التحقق من إيقاف جلسة البوت؛ لم يُنقل البوت إلى المحذوفات." });
  }
  try {
    const previousSession = (await whatsappClient.status(ownerNumber)).session;
    await whatsappClient.stop(ownerNumber);
    const session = (await whatsappClient.status(ownerNumber)).session;
    if (session && !["stopped", "expired", "failed", "disconnected"].includes(session.state)) {
      throw new Error("BOT_SESSION_STILL_ACTIVE");
    }
    return previousSession?.state?.slice(0, 16) || "disconnected";
  } catch {
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذر تأكيد إيقاف جلسة WhatsApp؛ لم يُنقل البوت إلى المحذوفات." });
  }
}

async function trashOwnedBot(userId: number, id: number) {
  const link = await findOwnedBotLink(userId, id);
  if (!link) throw new TRPCError({ code: "NOT_FOUND" });
  const previousStatus = await requireBotStopped(link.ownerNumber);
  await moveBotLinkToTrash(userId, id, previousStatus);
  return { ok: true } as const;
}

async function restoreOwnedBot(userId: number, id: number) {
  const link = await findOwnedBotLink(userId, id, true);
  if (!link?.deletedAt) throw new TRPCError({ code: "NOT_FOUND" });
  await restoreBotLinkFromTrash(userId, id);
  return { ok: true } as const;
}

async function permanentlyDeleteOwnedBot(userId: number, id: number) {
  const link = await findOwnedBotLink(userId, id, true);
  if (!link?.deletedAt) throw new TRPCError({ code: "NOT_FOUND" });
  try {
    await permanentlyDeleteBotStorage(id);
    await deleteBotLink(userId, id);
  } catch (error) {
    const code = (error as { message?: unknown } | null)?.message;
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: code === "BOT_STORAGE_NOT_CONFIGURED"
        ? "يلزم إعداد اتصال التخزين الخارجي قبل الحذف النهائي؛ بقيت البيانات في المحذوفات."
        : "تعذر إكمال الحذف النهائي؛ بقي سجل البوت في المحذوفات حتى لا تضيع إمكانية المحاولة مجدداً.",
    });
  }
  return { ok: true } as const;
}

const BOT_START_ERRORS: Record<string, string> = {
  BOT_CONTROL_NOT_CONFIGURED: "واجهة البوت غير مهيأة بعد. يلزم إعداد رابط API ورمزه في الأسرار.",
  BOT_CONTROL_REQUIRES_HTTPS: "رابط خادم البوت يجب أن يبدأ بـ https://.",
  BOT_CONTROL_URL_INVALID: "رابط خادم البوت غير صالح؛ استخدم الرابط الأساسي فقط دون مسار أو معاملات.",
  BOT_CONTROL_ENDPOINT_MISSING: "خادم البوت لا يحتوي على واجهة الربط (404). تحقق من رابط BOT_CONTROL_API_URL وأن البوت محدث.",
  BOT_CONTROL_HTTP_401: "رمز BOT_CONTROL_API_TOKEN لا يطابق SUBBOT_CONTROL_TOKEN أو WEB_SETUP_TOKEN في البوت.",
  BOT_CONTROL_HTTP_503: "واجهة الربط غير مهيأة في خادم البوت؛ اضبط SUBBOT_CONTROL_TOKEN أو WEB_SETUP_TOKEN (16 حرفاً على الأقل).",
  BOT_CONTROL_HTTP_409: "رفض البوت بدء الربط (قد يكون الحد الأقصى للبوتات الفرعية ممتلئاً أو هناك جلسة قيد التشغيل).",
  BOT_CONTROL_HTTP_400: "رفض البوت رقم الهاتف أو طريقة الربط.",
  BOT_CONTROL_TIMEOUT: "خادم البوت لم يرد في الوقت المحدد؛ قد يكون نائماً. انتظر دقيقة ثم أعد المحاولة.",
  BOT_CONTROL_UNREACHABLE: "تعذر الوصول إلى خادم البوت؛ تحقق من الرابط وأن الخدمة تعمل.",
  BOT_CONTROL_INVALID_RESPONSE: "أعاد خادم البوت رداً غير مكتمل؛ أبقينا نافذة الربط مفتوحة. تحقق من توافق Runtime ثم أعد المحاولة.",
};
function botStartError(code: string) {
  return BOT_START_ERRORS[code] ?? `تعذر الاتصال بخادم البوت (${code.slice(0, 40)}).`;
}

export const appRouter = router({
  auth: router({
    me: publicProcedure.query(({ ctx }) => ctx.user ? publicUser(ctx.user) : null),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      await revokeCurrentSession(ctx.req, ctx.res);
      await revokeAdminSession(ctx.req, ctx.res);
      return { success: true } as const;
    }),
  }),
  subbots: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const links = await listBotLinks(ctx.user.id);
      return Promise.all(links.map(async link => {
        const session = await sessionFor(link.ownerNumber);
        const since = connectedAt(session);
        if (since) await markBotLinkConnected(ctx.user.id, link.id, since);
        if (link.linkStatus === "pending" && session?.state === "connected") await activateBotLink(ctx.user.id, link.id);
        if (shouldReleasePending(link, session)) await releasePendingBotLink(ctx.user.id, link.id);
        return { id: link.id, provider: link.provider, number: maskNumber(link.ownerNumber), label: link.label, createdAt: link.createdAt, linkStatus: session?.state === "connected" ? "active" : link.linkStatus, session: publicSession(session) };
      }));
    }),
    start: protectedProcedure.input(z.object({ ownerNumber: z.string().regex(/^\+?[1-9]\d{6,14}$/), method: z.enum(["qr", "phone"]), label: z.string().trim().max(80).optional() })).mutation(async ({ ctx, input }) => {
      const number = input.ownerNumber.replace(/^\+/, "");
      const existing = await findBotLinkByOwnerNumber(number);
      if (existing?.deletedAt) throw new TRPCError({ code: "CONFLICT", message: "هذا البوت في المحذوفات؛ استعده أولاً قبل إعادة الربط." });
      if (existing && existing.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "هذا الرقم مرتبط بحساب آخر." });
      let link = existing;
      if (!link) {
        const owned = await listBotLinks(ctx.user.id);
        if (owned.length >= 10) throw new TRPCError({ code: "FORBIDDEN", message: "الحد الأقصى عشرة حسابات لكل مالك." });
        try {
          link = await createPendingBotLink({ userId: ctx.user.id, ownerNumber: number, provider: "whatsapp", label: input.label ?? null, pendingExpiresAt: new Date(Date.now() + 10 * 60_000) });
        } catch {
          const claimed = await findBotLinkByOwnerNumber(number);
          if (claimed?.deletedAt) throw new TRPCError({ code: "CONFLICT", message: "هذا البوت في المحذوفات؛ استعده أولاً قبل إعادة الربط." });
          if (claimed?.userId !== ctx.user.id) throw new TRPCError({ code: "CONFLICT", message: "بدأ ربط هذا الرقم من حساب آخر؛ تنتهي المطالبة المؤقتة خلال عشر دقائق." });
          link = claimed;
        }
      }
      if (!link) throw new TRPCError({ code: "CONFLICT", message: "تعذر حجز هذا الرقم للربط؛ أعد المحاولة." });
      try {
        const result = await whatsappClient.start(number, input.method);
        if (result.session?.state === "connected" && link?.linkStatus === "pending") await activateBotLink(ctx.user.id, link.id);
        const since = connectedAt(result.session);
        if (since && link) await markBotLinkConnected(ctx.user.id, link.id, since);
        return { id: link.id, number: maskNumber(number), linkStatus: result.session.state === "connected" ? "active" : "pending", session: publicSession(result.session), ok: true };
      } catch (error) {
        if (link?.linkStatus === "pending") await releasePendingBotLink(ctx.user.id, link.id).catch(() => {});
        const code = (error as Error).message;
        console.warn("[Bot] start failed:", code);
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: botStartError(code) });
      }
    }),
    status: protectedProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const link = await findOwnedBotLink(ctx.user.id, input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      const session = await sessionFor(link.ownerNumber);
      const since = connectedAt(session);
      if (since) await markBotLinkConnected(ctx.user.id, link.id, since);
      if (link.linkStatus === "pending" && session?.state === "connected") await activateBotLink(ctx.user.id, link.id);
      if (shouldReleasePending(link, session)) await releasePendingBotLink(ctx.user.id, link.id);
      return { linkStatus: session?.state === "connected" ? "active" : link.linkStatus, session: publicSession(session) };
    }),
    stop: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const link = await findOwnedBotLink(ctx.user.id, input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      try { await whatsappClient.stop(link.ownerNumber); }
      catch { throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذر إيقاف الجلسة من خادم البوت." }); }
      if (link.linkStatus === "pending") await releasePendingBotLink(ctx.user.id, link.id);
      return { ok: true };
    }),
    unlink: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => trashOwnedBot(ctx.user.id, input.id)),
    trash: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => trashOwnedBot(ctx.user.id, input.id)),
    restore: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => restoreOwnedBot(ctx.user.id, input.id)),
    permanentlyDelete: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => permanentlyDeleteOwnedBot(ctx.user.id, input.id)),
    databaseList: protectedProcedure.query(async ({ ctx }) => {
      const links = await listBotLinks(ctx.user.id);
      return Promise.all(links.map(async link => {
        const storage = await getBotStorageStatus(link.id);
        return {
          id: link.id,
          name: link.label || `WhatsApp bot ${link.id}`,
          number: maskNumber(link.ownerNumber),
          createdAt: link.createdAt.toISOString(),
          linkStatus: link.linkStatus,
          ...publicStorageStatus(storage),
        };
      }));
    }),
    databaseInitialize: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const link = await findOwnedBotLink(ctx.user.id, input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      try {
        const status = await initializeBotStorage(link.id);
        return { ok: true, status: publicStorageStatus(status) };
      } catch (error) {
        const code = (error as { message?: unknown } | null)?.message;
        const message = code === "BOT_STORAGE_NOT_CONFIGURED" || code === "BOT_STORAGE_MASTER_KEY_INVALID"
          ? "أضف اتصال TiDB الخارجي ومفتاح BOT_DATA_MASTER_KEY إلى أسرار الخادم أولاً."
          : "تعذر تهيئة قاعدة البوت؛ تحقق من صلاحية إنشاء قواعد البيانات واتصال TiDB.";
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message });
      }
    }),
    trashList: protectedProcedure.query(async ({ ctx }) => {
      const links = await listTrashedBotLinks(ctx.user.id);
      return Promise.all(links.map(async link => {
        const storage = await getBotStorageStatus(link.id);
        return {
          id: link.id,
          name: link.label || `WhatsApp bot ${link.id}`,
          number: maskNumber(link.ownerNumber),
          deletedAt: link.deletedAt?.toISOString() ?? new Date(0).toISOString(),
          lastConnectedAt: link.lastConnectedAt?.toISOString() ?? null,
          statusBeforeTrash: link.statusBeforeTrash || link.linkStatus,
          ...publicStorageStatus(storage),
        };
      }));
    }),
  }),
});

export type AppRouter = typeof appRouter;
