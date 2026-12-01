import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { currentUser } from "../auth/session";
import type { RelayUser } from "../../drizzle/schema";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: RelayUser | null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  let user: RelayUser | null = null;
  try { user = await currentUser(opts.req); } catch { user = null; }
  return { req: opts.req, res: opts.res, user };
}
