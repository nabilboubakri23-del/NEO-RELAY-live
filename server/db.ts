import { createHash } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, lte, lt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
// @ts-ignore plain ESM helper shared with scripts/migrate.mjs
import { mysqlOptions } from "../scripts/dbOptions.mjs";
import { botKeyEnvelopes, botLinks, relayAdminAuthAttempts, relayEmailCodes, relayOauthStates, relaySessions, relayUsers, users, type BotLink, type InsertUser, type RelayUser, type User } from "../drizzle/schema";

const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql = typeof query === "string" ? query : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

function createDb(uri: string) {
  const { _database, ...connection } = mysqlOptions(uri);
  const pool = mysql.createPool({
    ...connection,
    connectionLimit: 10,
    maxIdle: 5,
    idleTimeout: IDLE_TIMEOUT_MS,
  });
  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (...args: unknown[]) => Promise<unknown>;
    Object.assign(pool, {
      [method]: async (...args: unknown[]) => {
        try {
          return await run(...args);
        } catch (error) {
          if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
          return run(...args);
        }
      },
    });
  }
  return drizzle(pool);
}

let _db: ReturnType<typeof createDb> | null = null;
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// Legacy template compatibility; application authentication uses relayUsers exclusively.
export async function getUserByOpenId(openId: string): Promise<User | undefined> {
  const db = await getDb(); if (!db) return undefined;
  return (await db.select().from(users).where(eq(users.openId, openId)).limit(1))[0];
}
export async function upsertUser(input: InsertUser): Promise<void> {
  const db = await getDb(); if (!db) throw new Error("Database is not available");
  await db.insert(users).values(input).onDuplicateKeyUpdate({ set: { name: input.name, email: input.email, loginMethod: input.loginMethod, lastSignedIn: new Date() } });
}

export async function findRelayUserByEmail(email: string): Promise<RelayUser | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return (await db.select().from(relayUsers).where(eq(relayUsers.email, email)).limit(1))[0];
}

export async function findRelayUserByGoogleSub(googleSub: string): Promise<RelayUser | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return (await db.select().from(relayUsers).where(eq(relayUsers.googleSub, googleSub)).limit(1))[0];
}

export async function createEmailUser(input: { email: string; passwordHash: string; name: string }): Promise<RelayUser> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(relayUsers).values(input);
  const user = await findRelayUserByEmail(input.email);
  if (!user) throw new Error("Account could not be created");
  return user;
}

export async function setRelayUserPassword(userId: number, passwordHash: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(relayUsers).set({ passwordHash }).where(eq(relayUsers.id, userId));
}

export type EmailCodePurpose = "signup" | "reset";
export async function saveEmailCode(input: { email: string; purpose: EmailCodePurpose; codeHash: string; expiresAt: Date }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relayEmailCodes).where(lt(relayEmailCodes.expiresAt, new Date()));
  await db.insert(relayEmailCodes).values({ ...input, attempts: 0 }).onDuplicateKeyUpdate({ set: { codeHash: input.codeHash, expiresAt: input.expiresAt, attempts: 0, createdAt: new Date() } });
}
export async function findEmailCode(email: string, purpose: EmailCodePurpose) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return (await db.select().from(relayEmailCodes).where(and(eq(relayEmailCodes.email, email), eq(relayEmailCodes.purpose, purpose))).limit(1))[0];
}
export async function incrementEmailCodeAttempts(email: string, purpose: EmailCodePurpose): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(relayEmailCodes).set({ attempts: sql`${relayEmailCodes.attempts} + 1` }).where(and(eq(relayEmailCodes.email, email), eq(relayEmailCodes.purpose, purpose)));
}
export async function deleteEmailCode(email: string, purpose: EmailCodePurpose): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relayEmailCodes).where(and(eq(relayEmailCodes.email, email), eq(relayEmailCodes.purpose, purpose)));
}

export async function signInWithGoogle(input: { email: string; googleSub: string; name: string }): Promise<RelayUser> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const bySubject = await findRelayUserByGoogleSub(input.googleSub);
  if (bySubject) {
    await db.update(relayUsers).set({ name: input.name }).where(eq(relayUsers.id, bySubject.id));
    return (await findRelayUserByGoogleSub(input.googleSub))!;
  }

  const byEmail = await findRelayUserByEmail(input.email);
  if (byEmail) {
    if (byEmail.googleSub && byEmail.googleSub !== input.googleSub) throw new Error("GOOGLE_ACCOUNT_CONFLICT");
    await db.update(relayUsers).set({ googleSub: input.googleSub, name: input.name }).where(eq(relayUsers.id, byEmail.id));
    return (await findRelayUserByEmail(input.email))!;
  }

  await db.insert(relayUsers).values({ email: input.email, googleSub: input.googleSub, name: input.name, passwordHash: null });
  const created = await findRelayUserByGoogleSub(input.googleSub);
  if (!created) throw new Error("Google account could not be created");
  return created;
}

export async function createSession(input: { tokenHash: string; userId: number; expiresAt: Date }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relaySessions).where(lt(relaySessions.expiresAt, new Date()));
  await db.insert(relaySessions).values(input);
}

export async function isAdminAuthLocked(userId: number): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const record = (await db.select({ lockedUntil: relayAdminAuthAttempts.lockedUntil })
    .from(relayAdminAuthAttempts).where(eq(relayAdminAuthAttempts.userId, userId)).limit(1))[0];
  return Boolean(record?.lockedUntil && record.lockedUntil.getTime() > Date.now());
}

export async function recordAdminAuthFailure(
  userId: number,
  maximum: number,
  windowMs: number,
  lockMs: number,
): Promise<{ remaining: number; locked: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowMs);
  const lockedUntil = new Date(now.getTime() + lockMs);
  await db.insert(relayAdminAuthAttempts).values({
    userId,
    failureCount: 1,
    windowStartedAt: now,
    lockedUntil: null,
  }).onDuplicateKeyUpdate({ set: {
    lockedUntil: sql`CASE WHEN ${relayAdminAuthAttempts.windowStartedAt} <= ${cutoff} THEN NULL WHEN ${relayAdminAuthAttempts.failureCount} + 1 >= ${maximum} THEN ${lockedUntil} ELSE ${relayAdminAuthAttempts.lockedUntil} END`,
    failureCount: sql`CASE WHEN ${relayAdminAuthAttempts.windowStartedAt} <= ${cutoff} THEN 1 ELSE LEAST(${relayAdminAuthAttempts.failureCount} + 1, ${maximum}) END`,
    windowStartedAt: sql`CASE WHEN ${relayAdminAuthAttempts.windowStartedAt} <= ${cutoff} THEN ${now} ELSE ${relayAdminAuthAttempts.windowStartedAt} END`,
  } });
  const record = (await db.select().from(relayAdminAuthAttempts)
    .where(eq(relayAdminAuthAttempts.userId, userId)).limit(1))[0];
  const failures = Math.min(maximum, record?.failureCount ?? maximum);
  return {
    remaining: Math.max(0, maximum - failures),
    locked: Boolean(record?.lockedUntil && record.lockedUntil.getTime() > Date.now()),
  };
}

export async function clearAdminAuthFailures(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relayAdminAuthAttempts).where(eq(relayAdminAuthAttempts.userId, userId));
}

export async function findSessionUser(tokenHash: string): Promise<{ session: typeof relaySessions.$inferSelect; user: RelayUser } | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const session = (await db.select().from(relaySessions).where(and(eq(relaySessions.tokenHash, tokenHash), gt(relaySessions.expiresAt, new Date()))).limit(1))[0];
  if (!session) return undefined;
  const user = (await db.select().from(relayUsers).where(eq(relayUsers.id, session.userId)).limit(1))[0];
  if (!user) return undefined;
  return { session, user };
}

export async function deleteSession(tokenHash: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete(relaySessions).where(eq(relaySessions.tokenHash, tokenHash));
}

export async function saveOAuthState(input: { stateHash: string; nonceHash: string; redirectUri: string; expiresAt: Date }): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relayOauthStates).where(lt(relayOauthStates.expiresAt, new Date()));
  await db.insert(relayOauthStates).values(input);
}

export async function consumeOAuthState(stateHash: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const state = (await db.select().from(relayOauthStates).where(and(eq(relayOauthStates.stateHash, stateHash), gt(relayOauthStates.expiresAt, new Date()))).limit(1))[0];
  await db.delete(relayOauthStates).where(eq(relayOauthStates.stateHash, stateHash));
  return state;
}

export async function listBotLinks(userId: number): Promise<BotLink[]> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(and(eq(botLinks.linkStatus, "pending"), isNull(botLinks.deletedAt), lte(botLinks.pendingExpiresAt, new Date())));
  return db.select().from(botLinks).where(and(eq(botLinks.userId, userId), isNull(botLinks.deletedAt)));
}

export async function findBotLinkByOwnerNumber(ownerNumber: string): Promise<BotLink | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(and(eq(botLinks.ownerNumber, ownerNumber), eq(botLinks.linkStatus, "pending"), isNull(botLinks.deletedAt), lte(botLinks.pendingExpiresAt, new Date())));
  return (await db.select().from(botLinks).where(eq(botLinks.ownerNumber, ownerNumber)).limit(1))[0];
}

export async function findOwnedBotLink(userId: number, id: number, includeTrash = false): Promise<BotLink | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const conditions = [eq(botLinks.userId, userId), eq(botLinks.id, id)];
  if (!includeTrash) conditions.push(isNull(botLinks.deletedAt));
  return (await db.select().from(botLinks).where(and(...conditions)).limit(1))[0];
}

export async function listTrashedBotLinks(userId: number): Promise<BotLink[]> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(botLinks).where(and(eq(botLinks.userId, userId), isNotNull(botLinks.deletedAt)));
}

export async function markBotLinkConnected(userId: number, id: number, connectedAt: Date): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(botLinks).set({ lastConnectedAt: connectedAt }).where(and(
    eq(botLinks.userId, userId), eq(botLinks.id, id), isNull(botLinks.deletedAt),
    sql`(${botLinks.lastConnectedAt} IS NULL OR ${botLinks.lastConnectedAt} < ${connectedAt})`,
  ));
}

export async function moveBotLinkToTrash(userId: number, id: number, previousStatus?: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const link = await findOwnedBotLink(userId, id);
  if (!link) throw new Error("BOT_LINK_NOT_FOUND");
  await db.update(botLinks).set({
    deletedAt: new Date(),
    statusBeforeTrash: (previousStatus || link.linkStatus).slice(0, 16),
    linkStatus: "active",
    pendingExpiresAt: null,
  }).where(and(eq(botLinks.userId, userId), eq(botLinks.id, id), isNull(botLinks.deletedAt)));
}

export async function restoreBotLinkFromTrash(userId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(botLinks).set({ deletedAt: null, statusBeforeTrash: null, linkStatus: "active", pendingExpiresAt: null }).where(and(
    eq(botLinks.userId, userId), eq(botLinks.id, id), isNotNull(botLinks.deletedAt),
  ));
}

export async function getBotKeyEnvelope(botLinkId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return (await db.select().from(botKeyEnvelopes).where(eq(botKeyEnvelopes.botLinkId, botLinkId)).limit(1))[0];
}

export async function saveBotKeyEnvelopeIfAbsent(input: {
  botLinkId: number; wrappedKey: string; nonce: string; authTag: string; keyVersion: number;
}): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(botKeyEnvelopes).values(input).onDuplicateKeyUpdate({
    set: { botLinkId: sql`${botKeyEnvelopes.botLinkId}` },
  });
}

export async function createPendingBotLink(input: { userId: number; ownerNumber: string; provider: "whatsapp"; label?: string | null; pendingExpiresAt: Date }): Promise<BotLink> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(botLinks).values({ ...input, linkStatus: "pending" });
  const created = await findBotLinkByOwnerNumber(input.ownerNumber);
  if (!created) throw new Error("Bot account could not be linked");
  return created;
}

export async function activateBotLink(userId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.update(botLinks).set({ linkStatus: "active", pendingExpiresAt: null }).where(and(eq(botLinks.userId, userId), eq(botLinks.id, id), eq(botLinks.linkStatus, "pending")));
}

export async function releasePendingBotLink(userId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(and(eq(botLinks.userId, userId), eq(botLinks.id, id), eq(botLinks.linkStatus, "pending")));
}

export async function deleteBotLink(userId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(and(eq(botLinks.userId, userId), eq(botLinks.id, id)));
}

export async function adminListUsers() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select({ id: relayUsers.id, email: relayUsers.email, name: relayUsers.name, createdAt: relayUsers.createdAt }).from(relayUsers);
}

export async function adminUserById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return (await db.select({ id: relayUsers.id, email: relayUsers.email, name: relayUsers.name }).from(relayUsers).where(eq(relayUsers.id, id)).limit(1))[0];
}

export async function adminListBotLinks() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select({
    id: botLinks.id,
    userId: botLinks.userId,
    email: relayUsers.email,
    name: relayUsers.name,
    ownerNumber: botLinks.ownerNumber,
    provider: botLinks.provider,
    label: botLinks.label,
    linkStatus: botLinks.linkStatus,
    createdAt: botLinks.createdAt,
  }).from(botLinks).innerJoin(relayUsers, eq(botLinks.userId, relayUsers.id));
}

export async function adminListRelaySessions() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select({
    userId: relaySessions.userId,
    email: relayUsers.email,
    name: relayUsers.name,
    tokenHash: relaySessions.tokenHash,
    createdAt: relaySessions.createdAt,
    expiresAt: relaySessions.expiresAt,
  }).from(relaySessions).innerJoin(relayUsers, eq(relaySessions.userId, relayUsers.id)).where(gt(relaySessions.expiresAt, new Date()));
  const internalHashes = new Set(rows.flatMap(({ userId }) =>
    [0, 1, 2, 3, 4, 5].map((index) =>
      createHash("sha256")
        .update(index === 0 ? `neo-relay:admin-lock:v1:${userId}` : `neo-relay:admin-attempt:v1:${userId}:${index}`)
        .digest("hex"),
    ),
  ));
  return rows.filter(({ tokenHash }) => !internalHashes.has(tokenHash)).map(({ tokenHash, ...session }) => ({ ...session, tokenLabel: tokenHash.slice(0, 10) }));
}

export async function adminRevokeUserSessions(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relaySessions).where(eq(relaySessions.userId, userId));
}

export async function adminDeleteRelayUser(userId: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(relayUsers).where(eq(relayUsers.id, userId));
}

export async function adminDeleteBotLink(id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(eq(botLinks.id, id));
}
