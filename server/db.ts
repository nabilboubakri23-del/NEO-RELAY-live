import { and, eq, gt, lte, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
// @ts-ignore plain ESM helper shared with scripts/migrate.mjs
import { mysqlOptions } from "../scripts/dbOptions.mjs";
import { botLinks, relayOauthStates, relaySessions, relayUsers, users, type BotLink, type InsertUser, type RelayUser, type User } from "../drizzle/schema";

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
  await db.delete(botLinks).where(and(eq(botLinks.linkStatus, "pending"), lte(botLinks.pendingExpiresAt, new Date())));
  return db.select().from(botLinks).where(eq(botLinks.userId, userId));
}

export async function findBotLinkByOwnerNumber(ownerNumber: string): Promise<BotLink | undefined> {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.delete(botLinks).where(and(eq(botLinks.ownerNumber, ownerNumber), eq(botLinks.linkStatus, "pending"), lte(botLinks.pendingExpiresAt, new Date())));
  return (await db.select().from(botLinks).where(eq(botLinks.ownerNumber, ownerNumber)).limit(1))[0];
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
