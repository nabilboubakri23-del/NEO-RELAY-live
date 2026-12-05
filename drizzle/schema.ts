import { int, mysqlEnum, mysqlTable, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

/** Starter table retained for migration compatibility; Relay uses its own auth tables below. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn", { mode: "date" }).defaultNow().notNull(),
});

export const relayUsers = mysqlTable("relay_users", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }),
  googleSub: varchar("google_sub", { length: 255 }).unique(),
  name: varchar("name", { length: 160 }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().onUpdateNow().notNull(),
});

export const relaySessions = mysqlTable("relay_sessions", {
  tokenHash: varchar("token_hash", { length: 64 }).primaryKey(),
  userId: int("user_id").notNull().references(() => relayUsers.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
}, (table) => ({ userIdx: uniqueIndex("relay_sessions_user_token_idx").on(table.userId, table.tokenHash) }));

export const relayAdminAuthAttempts = mysqlTable("relay_admin_auth_attempts", {
  userId: int("user_id").primaryKey().references(() => relayUsers.id, { onDelete: "cascade" }),
  failureCount: int("failure_count").default(0).notNull(),
  windowStartedAt: timestamp("window_started_at", { mode: "date" }).defaultNow().notNull(),
  lockedUntil: timestamp("locked_until", { mode: "date" }),
});

export const relayOauthStates = mysqlTable("relay_oauth_states", {
  stateHash: varchar("state_hash", { length: 64 }).primaryKey(),
  nonceHash: varchar("nonce_hash", { length: 64 }).notNull(),
  redirectUri: varchar("redirect_uri", { length: 1024 }).notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
});

export const relayEmailCodes = mysqlTable("relay_email_codes", {
  email: varchar("email", { length: 320 }).notNull(),
  purpose: mysqlEnum("purpose", ["signup", "reset"]).notNull(),
  codeHash: varchar("code_hash", { length: 64 }).notNull(),
  attempts: int("attempts").default(0).notNull(),
  expiresAt: timestamp("expires_at", { mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
}, (table) => ({ emailPurposeIdx: uniqueIndex("relay_email_codes_email_purpose_idx").on(table.email, table.purpose) }));

export const botLinks = mysqlTable("relay_bot_links", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("user_id").notNull().references(() => relayUsers.id, { onDelete: "cascade" }),
  ownerNumber: varchar("owner_number", { length: 15 }).notNull().unique(),
  provider: mysqlEnum("provider", ["whatsapp", "telegram"]).default("whatsapp").notNull(),
  label: varchar("label", { length: 80 }),
  linkStatus: varchar("link_status", { length: 16 }).default("active").notNull(),
  pendingExpiresAt: timestamp("pending_expires_at", { mode: "date" }),
  deletedAt: timestamp("deleted_at", { mode: "date" }),
  statusBeforeTrash: varchar("status_before_trash", { length: 16 }),
  lastConnectedAt: timestamp("last_connected_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" }).defaultNow().onUpdateNow().notNull(),
}, (table) => ({ userIdx: uniqueIndex("relay_bot_links_user_number_idx").on(table.userId, table.ownerNumber) }));

export const botKeyEnvelopes = mysqlTable("relay_bot_key_envelopes", {
  botLinkId: int("bot_link_id").primaryKey().references(() => botLinks.id, { onDelete: "cascade" }),
  wrappedKey: varchar("wrapped_key", { length: 128 }).notNull(),
  nonce: varchar("nonce", { length: 32 }).notNull(),
  authTag: varchar("auth_tag", { length: 32 }).notNull(),
  keyVersion: int("key_version").default(1).notNull(),
  createdAt: timestamp("created_at", { mode: "date" }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type RelayUser = typeof relayUsers.$inferSelect;
export type BotLink = typeof botLinks.$inferSelect;
