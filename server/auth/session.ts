import { createHash, randomBytes, scrypt as nodeScrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response } from "express";
import { createSession, deleteSession, findSessionUser } from "../db";
import type { RelayUser } from "../../drizzle/schema";
import { isOwnerEmail } from "./access";

const scrypt = promisify(nodeScrypt);
export const RELAY_SESSION_COOKIE_NAME = "neo_relay_session";
const SESSION_DAYS = 7;

export type PublicUser = Pick<RelayUser, "id" | "email" | "name" | "createdAt">;
export function publicUser(user: RelayUser): PublicUser {
  return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt };
}
export function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt$${salt}$${key.toString("hex")}`;
}
export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  if (!encoded) return false;
  const [scheme, salt, storedHex] = encoded.split("$");
  if (scheme !== "scrypt" || !salt || !storedHex || !/^[a-f0-9]{128}$/i.test(storedHex)) return false;
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  const stored = Buffer.from(storedHex, "hex");
  return stored.length === derived.length && timingSafeEqual(stored, derived);
}
export function sessionCookieOptions() {
  return { httpOnly: true, secure: true, sameSite: "none" as const, path: "/", maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 };
}
function cookieValue(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === RELAY_SESSION_COOKIE_NAME) {
      try { return decodeURIComponent(value.join("=")); } catch { return undefined; }
    }
  }
  return undefined;
}
export async function issueSession(res: Response, user: RelayUser): Promise<void> {
  if (!isOwnerEmail(user.email)) throw new Error("ACCOUNT_NOT_ALLOWED");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await createSession({ tokenHash: digest(token), userId: user.id, expiresAt });
  res.cookie(RELAY_SESSION_COOKIE_NAME, token, sessionCookieOptions());
}
export async function currentUserRaw(req: Request): Promise<RelayUser | null> {
  const token = cookieValue(req);
  if (!token || token.length > 128) return null;
  const found = await findSessionUser(digest(token));
  return found?.user ?? null;
}
export async function currentUser(req: Request): Promise<RelayUser | null> {
  const user = await currentUserRaw(req);
  return user && isOwnerEmail(user.email) ? user : null;
}
export async function revokeCurrentSession(req: Request, res: Response): Promise<void> {
  const token = cookieValue(req);
  if (token && token.length <= 128) await deleteSession(digest(token));
  res.clearCookie(RELAY_SESSION_COOKIE_NAME, { httpOnly: true, secure: true, sameSite: "none", path: "/" });
}
export function createOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
export function csrfOriginAllowed(req: Request): boolean {
  const origin = req.get("origin");
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const expectedHost = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
    const forwardedProto = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const expectedProto = forwardedProto || req.protocol;
    return Boolean(expectedHost && parsed.host === expectedHost && parsed.protocol === `${expectedProto}:`);
  } catch { return false; }
}
