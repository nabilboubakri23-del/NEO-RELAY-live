import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { activateBotLink, deleteBotLink, findBotLinkByOwnerNumber, listBotLinks, createPendingBotLink, releasePendingBotLink } from "./db";
import { revokeAdminSession } from "./auth/admin";
import { revokeCurrentSession, publicUser } from "./auth/session";
import { whatsappClient, type RemoteSession } from "./connectors/whatsappClient";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

function maskNumber(number: string) { return number.length < 6 ? "••••" : `${number.slice(0, 3)}••••${number.slice(-3)}`; }
function publicSession(session: RemoteSession | null) {
  if (!session) return null;
  return { state: session.state, method: session.method ?? null, createdAt: session.createdAt ?? null, expiresAt: session.expiresAt ?? null, qrDataUrl: session.qrDataUrl ?? null, pairingCode: session.pairingCode ?? null, message: session.message ?? null };
}
async function sessionFor(ownerNumber: string) {
  if (!whatsappClient.configured()) return null;
  try { return (await whatsappClient.status(ownerNumber)).session; } catch { return null; }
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
        if (link.linkStatus === "pending" && session?.state === "connected") await activateBotLink(ctx.user.id, link.id);
        if (link.linkStatus === "pending" && ["failed", "stopped", "expired"].includes(session?.state ?? "")) await releasePendingBotLink(ctx.user.id, link.id);
        return { id: link.id, provider: link.provider, number: maskNumber(link.ownerNumber), label: link.label, createdAt: link.createdAt, linkStatus: session?.state === "connected" ? "active" : link.linkStatus, session: publicSession(session) };
      }));
    }),
    start: protectedProcedure.input(z.object({ ownerNumber: z.string().regex(/^\+?[1-9]\d{6,14}$/), method: z.enum(["qr", "phone"]), label: z.string().trim().max(80).optional() })).mutation(async ({ ctx, input }) => {
      const number = input.ownerNumber.replace(/^\+/, "");
      const existing = await findBotLinkByOwnerNumber(number);
      if (existing && existing.userId !== ctx.user.id) throw new TRPCError({ code: "FORBIDDEN", message: "هذا الرقم مرتبط بحساب آخر." });
      let link = existing;
      if (!link) {
        const owned = await listBotLinks(ctx.user.id);
        if (owned.length >= 10) throw new TRPCError({ code: "FORBIDDEN", message: "الحد الأقصى عشرة حسابات لكل مالك." });
        try {
          link = await createPendingBotLink({ userId: ctx.user.id, ownerNumber: number, provider: "whatsapp", label: input.label ?? null, pendingExpiresAt: new Date(Date.now() + 10 * 60_000) });
        } catch {
          const claimed = await findBotLinkByOwnerNumber(number);
          if (claimed?.userId !== ctx.user.id) throw new TRPCError({ code: "CONFLICT", message: "بدأ ربط هذا الرقم من حساب آخر؛ تنتهي المطالبة المؤقتة خلال عشر دقائق." });
          link = claimed;
        }
      }
      try {
        const result = await whatsappClient.start(number, input.method);
        if (result.session?.state === "connected" && link?.linkStatus === "pending") await activateBotLink(ctx.user.id, link.id);
        return { number: maskNumber(number), linkStatus: result.session?.state === "connected" ? "active" : "pending", session: publicSession(result.session), ok: true };
      } catch (error) {
        if (link?.linkStatus === "pending") await releasePendingBotLink(ctx.user.id, link.id).catch(() => {});
        const code = (error as Error).message;
        console.warn("[Bot] start failed:", code);
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: code === "BOT_CONTROL_NOT_CONFIGURED" ? "واجهة البوت غير مهيأة بعد. يلزم إعداد رابط API ورمزه في الأسرار." : "تعذر الاتصال بخادم البوت. تحقق من إعداد API وحالته." });
      }
    }),
    status: protectedProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const links = await listBotLinks(ctx.user.id);
      const link = links.find(item => item.id === input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      const session = await sessionFor(link.ownerNumber);
      if (link.linkStatus === "pending" && session?.state === "connected") await activateBotLink(ctx.user.id, link.id);
      if (link.linkStatus === "pending" && ["failed", "stopped", "expired"].includes(session?.state ?? "")) await releasePendingBotLink(ctx.user.id, link.id);
      return { linkStatus: session?.state === "connected" ? "active" : link.linkStatus, session: publicSession(session) };
    }),
    stop: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const link = (await listBotLinks(ctx.user.id)).find(item => item.id === input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      try { await whatsappClient.stop(link.ownerNumber); }
      catch { throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذر إيقاف الجلسة من خادم البوت." }); }
      if (link.linkStatus === "pending") await releasePendingBotLink(ctx.user.id, link.id);
      return { ok: true };
    }),
    unlink: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
      const link = (await listBotLinks(ctx.user.id)).find(item => item.id === input.id);
      if (!link) throw new TRPCError({ code: "NOT_FOUND" });
      try { if (whatsappClient.configured()) await whatsappClient.stop(link.ownerNumber); } catch { throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "تعذر إيقاف الجلسة؛ لم يُحذف الربط." }); }
      await deleteBotLink(ctx.user.id, link.id);
      return { ok: true };
    }),
  }),
});

export type AppRouter = typeof appRouter;
