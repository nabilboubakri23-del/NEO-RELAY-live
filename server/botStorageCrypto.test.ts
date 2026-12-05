import { describe, expect, it } from "vitest";
import { botDatabaseName } from "./botStorage";
import {
  botStorageMasterKey,
  decryptBotDocument,
  encryptBotDocument,
  newBotDataKey,
  unwrapBotDataKey,
  wrapBotDataKey,
} from "./botStorageCrypto";

describe("bot storage encryption", () => {
  it("generates isolated logical database names and rejects unsafe identifiers", () => {
    expect(botDatabaseName(41, { BOT_DATA_NAMESPACE: "prod" })).toBe("neo_bot_prod_41");
    expect(() => botDatabaseName(0, { BOT_DATA_NAMESPACE: "prod" })).toThrow("BOT_STORAGE_ID_INVALID");
    expect(botDatabaseName(41, { BOT_DATA_NAMESPACE: "Prod" })).toBe("neo_bot_prod_41");
    expect(() => botDatabaseName(41, { BOT_DATA_NAMESPACE: "prod-west" })).toThrow("BOT_STORAGE_NAMESPACE_INVALID");
  });

  it("accepts only a 32-byte Base64 master key", () => {
    expect(botStorageMasterKey(Buffer.alloc(32, 7).toString("base64"))).toHaveLength(32);
    expect(() => botStorageMasterKey("not-a-key")).toThrow("BOT_STORAGE_MASTER_KEY_INVALID");
  });

  it("wraps a unique data key and encrypts a document for its bot", () => {
    const masterKey = newBotDataKey();
    const dataKey = newBotDataKey();
    try {
      const envelope = wrapBotDataKey(dataKey, masterKey, 41);
      const unwrapped = unwrapBotDataKey(envelope, masterKey, 41);
      try {
        const value = { guild: "123", settings: { welcome: true }, xp: 900 };
        const sealed = encryptBotDocument(unwrapped, 41, "guild:123", value);
        expect(decryptBotDocument(unwrapped, 41, "guild:123", sealed)).toEqual(value);
        expect(() => unwrapBotDataKey(envelope, masterKey, 42)).toThrow();
      } finally {
        unwrapped.fill(0);
      }
    } finally {
      masterKey.fill(0);
      dataKey.fill(0);
    }
  });

  it("rejects document ciphertext moved to a different bot or key", () => {
    const key = newBotDataKey();
    const otherKey = newBotDataKey();
    try {
      const sealed = encryptBotDocument(key, 8, "settings", { safe: true });
      expect(() => decryptBotDocument(key, 9, "settings", sealed)).toThrow();
      expect(() => decryptBotDocument(otherKey, 8, "settings", sealed)).toThrow();
      expect(() => decryptBotDocument(key, 8, "other-settings", sealed)).toThrow();
    } finally {
      key.fill(0);
      otherKey.fill(0);
    }
  });
});
