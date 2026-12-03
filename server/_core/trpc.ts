import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { csrfOriginAllowed } from "../auth/session";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure.use(({ ctx, type, next }) => {
  if (type === "mutation" && !csrfOriginAllowed(ctx.req)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Invalid request origin." });
  }
  return next();
});
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: "UNAUTHORIZED", message: "سجّل الدخول للمتابعة." });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
export const adminProcedure = protectedProcedure;
