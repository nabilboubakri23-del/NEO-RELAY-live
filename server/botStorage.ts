import type { RowDataPacket } from "mysql2";
import { createConnection, createPool, type Pool } from "mysql2/promise";
import { mysqlOptions } from "../scripts/dbOptions.mjs";
import { getBotKeyEnvelope, saveBotKeyEnvelopeIfAbsent } from "./db";
import {
  botStorageMasterKey,
  decryptBotDocument,
  encryptBotDocument,
  newBotDataKey,
  unwrapBotDataKey,
  wrapBotDataKey,
  type SealedBytes,
} from "./botStorageCrypto";

const MAX_DOCUMENT_BYTES = 192 * 1024;
type DatabasePool = { pool: Pool };
type CountRow = RowDataPacket & { document_count: number };
type StorageStatsRow = RowDataPacket & { document_count: number; encrypted_bytes: number; last_updated_at: Date | null };
type CiphertextRow = RowDataPacket & { ciphertext: Buffer; nonce: Buffer; auth_tag: Buffer };
type UpdatedAtRow = RowDataPacket & { updated_at: Date };
const pools = new Map<string, DatabasePool>();
const readyDatabases = new Set<string>();
const preparing = new Map<string, Promise<void>>();

export type BotStorageStatus = {
  configured: boolean;
  initialized: boolean;
  available: boolean;
  dbName: string;
  documentCount: number;
  encryptedBytes: number;
  lastUpdatedAt: Date | null;
};

export function botDatabaseName(botLinkId: number, env: NodeJS.ProcessEnv = process.env): string {
  if (!Number.isSafeInteger(botLinkId) || botLinkId < 1) throw new Error("BOT_STORAGE_ID_INVALID");
  const namespace = (env.BOT_DATA_NAMESPACE || (env.NODE_ENV === "production" ? "prod" : "dev")).toLowerCase();
  if (!/^[a-z0-9_]{1,16}$/.test(namespace)) throw new Error("BOT_STORAGE_NAMESPACE_INVALID");
  return `neo_bot_${namespace}_${botLinkId}`;
}

function externalMysqlOptions() {
  const uri = process.env.BOT_DATA_DATABASE_URL?.trim();
  if (!uri) throw new Error("BOT_STORAGE_NOT_CONFIGURED");
  const { _database: _ignoredDatabase, ...options } = mysqlOptions(uri, { withDatabase: false });
  return options;
}

export function isBotStorageConfigured(): boolean {
  let masterKey: Buffer | undefined;
  try {
    externalMysqlOptions();
    masterKey = botStorageMasterKey();
    return true;
  } catch {
    return false;
  } finally {
    masterKey?.fill(0);
  }
}

function getPool(botLinkId: number): Pool {
  const database = botDatabaseName(botLinkId);
  const current = pools.get(database);
  if (current) return current.pool;
  const pool = createPool({
    ...externalMysqlOptions(),
    database,
    connectionLimit: 2,
    maxIdle: 1,
    idleTimeout: 240_000,
    waitForConnections: true,
    queueLimit: 16,
    connectTimeout: 10_000,
  });
  pools.set(database, { pool });
  return pool;
}

async function createLogicalDatabase(botLinkId: number): Promise<void> {
  const database = botDatabaseName(botLinkId);
  const pending = preparing.get(database);
  if (pending) return pending;
  const task = (async () => {
    const connection = await createConnection({ ...externalMysqlOptions(), connectTimeout: 10_000 });
    try {
      await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      const pool = getPool(botLinkId);
      await pool.query(`CREATE TABLE IF NOT EXISTS \`${database}\`.\`bot_documents\` (
        \`document_key\` varchar(128) NOT NULL,
        \`ciphertext\` mediumblob NOT NULL,
        \`nonce\` binary(12) NOT NULL,
        \`auth_tag\` binary(16) NOT NULL,
        \`updated_at\` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`document_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      readyDatabases.add(database);
    } finally {
      await connection.end();
    }
  })();
  preparing.set(database, task);
  try {
    await task;
  } finally {
    preparing.delete(database);
  }
}

async function ensureLogicalDatabase(botLinkId: number): Promise<void> {
  const database = botDatabaseName(botLinkId);
  if (readyDatabases.has(database)) return;
  await getPool(botLinkId).query("SELECT 1 FROM `bot_documents` LIMIT 0");
  readyDatabases.add(database);
}

function requireEnvelopeKey(envelope: Awaited<ReturnType<typeof getBotKeyEnvelope>>, botLinkId: number): Buffer {
  if (!envelope) throw new Error("BOT_STORAGE_NOT_INITIALIZED");
  const masterKey = botStorageMasterKey();
  try {
    return unwrapBotDataKey({
      wrappedKey: envelope.wrappedKey,
      nonce: envelope.nonce,
      authTag: envelope.authTag,
      keyVersion: envelope.keyVersion,
    }, masterKey, botLinkId);
  } finally {
    masterKey.fill(0);
  }
}

function normalizeDocumentKey(key: string): string {
  if (typeof key !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) {
    throw new Error("BOT_STORAGE_DOCUMENT_KEY_INVALID");
  }
  return key;
}

function validateDocumentSize(value: unknown): void {
  let serialized: string | undefined;
  try { serialized = JSON.stringify(value); } catch { throw new Error("BOT_STORAGE_VALUE_INVALID"); }
  if (serialized === undefined) throw new Error("BOT_STORAGE_VALUE_INVALID");
  if (Buffer.byteLength(serialized, "utf8") > MAX_DOCUMENT_BYTES) throw new Error("BOT_STORAGE_DOCUMENT_TOO_LARGE");
}

function assertCiphertextRow(row: Record<string, unknown>): SealedBytes {
  const ciphertext = row.ciphertext;
  const nonce = row.nonce;
  const authTag = row.auth_tag;
  if (!Buffer.isBuffer(ciphertext) || !Buffer.isBuffer(nonce) || !Buffer.isBuffer(authTag)) {
    throw new Error("BOT_STORAGE_CIPHERTEXT_INVALID");
  }
  return { ciphertext, nonce, authTag };
}

export async function initializeBotStorage(botLinkId: number): Promise<BotStorageStatus> {
  const masterKey = botStorageMasterKey();
  try {
    externalMysqlOptions();
    let envelope = await getBotKeyEnvelope(botLinkId);
    if (envelope) {
      await ensureLogicalDatabase(botLinkId);
      const dataKey = unwrapBotDataKey({
        wrappedKey: envelope.wrappedKey,
        nonce: envelope.nonce,
        authTag: envelope.authTag,
        keyVersion: envelope.keyVersion,
      }, masterKey, botLinkId);
      dataKey.fill(0);
    } else {
      await createLogicalDatabase(botLinkId);
      const pool = getPool(botLinkId);
      const [rows] = await pool.query<CountRow[]>(
        "SELECT COUNT(*) AS document_count FROM `bot_documents`",
      );
      if (Number(rows[0]?.document_count ?? 0) > 0) throw new Error("BOT_STORAGE_KEY_ENVELOPE_MISSING");
      const dataKey = newBotDataKey();
      try {
        const wrapped = wrapBotDataKey(dataKey, masterKey, botLinkId);
        await saveBotKeyEnvelopeIfAbsent({ botLinkId, ...wrapped });
      } finally {
        dataKey.fill(0);
      }
      envelope = await getBotKeyEnvelope(botLinkId);
      if (!envelope) throw new Error("BOT_STORAGE_KEY_ENVELOPE_MISSING");
      const checkKey = unwrapBotDataKey({
        wrappedKey: envelope.wrappedKey,
        nonce: envelope.nonce,
        authTag: envelope.authTag,
        keyVersion: envelope.keyVersion,
      }, masterKey, botLinkId);
      checkKey.fill(0);
    }
  } finally {
    masterKey.fill(0);
  }
  return getBotStorageStatus(botLinkId);
}

export async function getBotStorageStatus(botLinkId: number): Promise<BotStorageStatus> {
  const dbName = botDatabaseName(botLinkId);
  const base: BotStorageStatus = {
    configured: isBotStorageConfigured(),
    initialized: false,
    available: false,
    dbName,
    documentCount: 0,
    encryptedBytes: 0,
    lastUpdatedAt: null,
  };
  if (!base.configured) return base;
  const envelope = await getBotKeyEnvelope(botLinkId);
  if (!envelope) return base;
  base.initialized = true;
  try {
    await ensureLogicalDatabase(botLinkId);
    const pool = getPool(botLinkId);
    const [rows] = await pool.query<StorageStatsRow[]>(
      "SELECT COUNT(*) AS document_count, COALESCE(SUM(OCTET_LENGTH(`ciphertext`)), 0) AS encrypted_bytes, MAX(`updated_at`) AS last_updated_at FROM `bot_documents`",
    );
    const row = rows[0];
    base.available = true;
    base.documentCount = Number(row?.document_count ?? 0);
    base.encryptedBytes = Number(row?.encrypted_bytes ?? 0);
    base.lastUpdatedAt = row?.last_updated_at ? new Date(row.last_updated_at) : null;
    return base;
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    console.warn("[BotStorage] status query failed:", typeof code === "string" ? code : "UNKNOWN");
    return base;
  }
}

export async function getBotDocument(botLinkId: number, rawKey: string): Promise<{ found: false } | { found: true; value: unknown }> {
  const key = normalizeDocumentKey(rawKey);
  const envelope = await getBotKeyEnvelope(botLinkId);
  const dataKey = requireEnvelopeKey(envelope, botLinkId);
  try {
    await ensureLogicalDatabase(botLinkId);
    const pool = getPool(botLinkId);
    const [rows] = await pool.execute<CiphertextRow[]>(
      "SELECT `ciphertext`, `nonce`, `auth_tag` FROM `bot_documents` WHERE `document_key` = ? LIMIT 1",
      [key],
    );
    const row = rows[0];
    if (!row) return { found: false };
    return { found: true, value: decryptBotDocument(dataKey, botLinkId, key, assertCiphertextRow(row)) };
  } finally {
    dataKey.fill(0);
  }
}

export async function putBotDocument(botLinkId: number, rawKey: string, value: unknown): Promise<Date> {
  const key = normalizeDocumentKey(rawKey);
  validateDocumentSize(value);
  const envelope = await getBotKeyEnvelope(botLinkId);
  const dataKey = requireEnvelopeKey(envelope, botLinkId);
  try {
    await ensureLogicalDatabase(botLinkId);
    const sealed = encryptBotDocument(dataKey, botLinkId, key, value);
    const pool = getPool(botLinkId);
    await pool.execute(
      "INSERT INTO `bot_documents` (`document_key`, `ciphertext`, `nonce`, `auth_tag`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `ciphertext` = VALUES(`ciphertext`), `nonce` = VALUES(`nonce`), `auth_tag` = VALUES(`auth_tag`), `updated_at` = CURRENT_TIMESTAMP",
      [key, sealed.ciphertext, sealed.nonce, sealed.authTag],
    );
    const [rows] = await pool.execute<UpdatedAtRow[]>(
      "SELECT `updated_at` FROM `bot_documents` WHERE `document_key` = ? LIMIT 1", [key],
    );
    return new Date(rows[0]?.updated_at ?? Date.now());
  } finally {
    dataKey.fill(0);
  }
}

export async function deleteBotDocument(botLinkId: number, rawKey: string): Promise<void> {
  const key = normalizeDocumentKey(rawKey);
  const envelope = await getBotKeyEnvelope(botLinkId);
  const dataKey = requireEnvelopeKey(envelope, botLinkId);
  try {
    await ensureLogicalDatabase(botLinkId);
    await getPool(botLinkId).execute("DELETE FROM `bot_documents` WHERE `document_key` = ?", [key]);
  } finally {
    dataKey.fill(0);
  }
}

export async function permanentlyDeleteBotStorage(botLinkId: number): Promise<void> {
  const database = botDatabaseName(botLinkId);
  const uri = process.env.BOT_DATA_DATABASE_URL?.trim();
  const envelope = await getBotKeyEnvelope(botLinkId);
  if (uri) {
    const connection = await createConnection({ ...externalMysqlOptions(), connectTimeout: 10_000 });
    try {
      await connection.query(`DROP DATABASE IF EXISTS \`${database}\``);
    } finally {
      await connection.end();
    }
  } else if (envelope) {
    throw new Error("BOT_STORAGE_NOT_CONFIGURED");
  }
  readyDatabases.delete(database);
  const entry = pools.get(database);
  if (entry) {
    pools.delete(database);
    await entry.pool.end();
  }
}

export async function closeBotStoragePools(): Promise<void> {
  const entries = [...pools.values()];
  pools.clear();
  readyDatabases.clear();
  await Promise.all(entries.map(({ pool }) => pool.end()));
}
