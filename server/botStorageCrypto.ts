import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type SealedBytes = {
  ciphertext: Buffer;
  nonce: Buffer;
  authTag: Buffer;
};

export type WrappedBotKey = {
  wrappedKey: string;
  nonce: string;
  authTag: string;
  keyVersion: number;
};

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_VERSION = 1;

export function botStorageMasterKey(raw = process.env.BOT_DATA_MASTER_KEY): Buffer {
  const value = raw?.trim() ?? "";
  if (!value) throw new Error("BOT_STORAGE_NOT_CONFIGURED");
  const key = Buffer.from(value, "base64");
  if (key.length !== KEY_BYTES || key.toString("base64") !== value) {
    throw new Error("BOT_STORAGE_MASTER_KEY_INVALID");
  }
  return key;
}

export function sealBytes(key: Buffer, plaintext: Buffer, associatedData: string): SealedBytes {
  if (key.length !== KEY_BYTES) throw new Error("BOT_STORAGE_KEY_INVALID");
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: AUTH_TAG_BYTES });
  cipher.setAAD(Buffer.from(associatedData, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, nonce, authTag: cipher.getAuthTag() };
}

export function openBytes(key: Buffer, sealed: SealedBytes, associatedData: string): Buffer {
  if (key.length !== KEY_BYTES || sealed.nonce.length !== NONCE_BYTES || sealed.authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("BOT_STORAGE_CIPHERTEXT_INVALID");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.nonce, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAAD(Buffer.from(associatedData, "utf8"));
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
}

export function wrapBotDataKey(dataKey: Buffer, masterKey: Buffer, botLinkId: number): WrappedBotKey {
  const sealed = sealBytes(masterKey, dataKey, `neo-relay:bot-key:v${KEY_VERSION}:${botLinkId}`);
  return {
    wrappedKey: sealed.ciphertext.toString("base64"),
    nonce: sealed.nonce.toString("base64"),
    authTag: sealed.authTag.toString("base64"),
    keyVersion: KEY_VERSION,
  };
}

export function unwrapBotDataKey(envelope: WrappedBotKey, masterKey: Buffer, botLinkId: number): Buffer {
  if (envelope.keyVersion !== KEY_VERSION) throw new Error("BOT_STORAGE_KEY_VERSION_UNSUPPORTED");
  const dataKey = openBytes(masterKey, {
    ciphertext: Buffer.from(envelope.wrappedKey, "base64"),
    nonce: Buffer.from(envelope.nonce, "base64"),
    authTag: Buffer.from(envelope.authTag, "base64"),
  }, `neo-relay:bot-key:v${KEY_VERSION}:${botLinkId}`);
  if (dataKey.length !== KEY_BYTES) throw new Error("BOT_STORAGE_KEY_INVALID");
  return dataKey;
}

export function encryptBotDocument(dataKey: Buffer, botLinkId: number, documentKey: string, value: unknown): SealedBytes {
  let json: string;
  try {
    json = JSON.stringify(value);
  } catch {
    throw new Error("BOT_STORAGE_VALUE_INVALID");
  }
  if (json === undefined) throw new Error("BOT_STORAGE_VALUE_INVALID");
  const plaintext = Buffer.from(json, "utf8");
  try {
    return sealBytes(dataKey, plaintext, `neo-relay:bot-document:v${KEY_VERSION}:${botLinkId}:${documentKey}`);
  } finally {
    plaintext.fill(0);
  }
}

export function decryptBotDocument(dataKey: Buffer, botLinkId: number, documentKey: string, sealed: SealedBytes): unknown {
  const plaintext = openBytes(dataKey, sealed, `neo-relay:bot-document:v${KEY_VERSION}:${botLinkId}:${documentKey}`);
  try {
    return JSON.parse(plaintext.toString("utf8")) as unknown;
  } catch {
    throw new Error("BOT_STORAGE_DOCUMENT_CORRUPT");
  } finally {
    plaintext.fill(0);
  }
}

export function newBotDataKey(): Buffer {
  return randomBytes(KEY_BYTES);
}
