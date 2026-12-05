import { createHash, timingSafeEqual } from "node:crypto";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { findBotLinkByOwnerNumber } from "./db";
import { deleteBotDocument, getBotDocument, putBotDocument } from "./botStorage";

const ownerNumberSchema = z.string().regex(/^\+?[1-9]\d{6,14}$/);
const documentKeySchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const identitySchema = z.object({ ownerNumber: ownerNumberSchema, key: documentKeySchema }).strict();

function tokenIsValid(req: Request): boolean {
  const expected = process.env.BOT_CONTROL_API_TOKEN?.trim() ?? "";
  const header = req.get("authorization") ?? "";
  const match = /^Bearer ([^\s]{1,512})$/i.exec(header);
  if (!match || Buffer.byteLength(expected, "utf8") < 32) return false;
  const supplied = match[1];
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const suppliedDigest = createHash("sha256").update(supplied, "utf8").digest();
  return timingSafeEqual(expectedDigest, suppliedDigest) && Buffer.byteLength(expected, "utf8") === Buffer.byteLength(supplied, "utf8");
}

function sendError(res: Response, error: unknown) {
  const code = (error as { message?: unknown } | null)?.message;
  if (code === "BOT_STORAGE_NOT_CONFIGURED" || code === "BOT_STORAGE_MASTER_KEY_INVALID") {
    return res.status(503).json({ error: "BOT_STORAGE_UNAVAILABLE" });
  }
  if (code === "BOT_STORAGE_NOT_INITIALIZED") return res.status(409).json({ error: "BOT_STORAGE_NOT_INITIALIZED" });
  if (code === "BOT_STORAGE_DOCUMENT_KEY_INVALID" || code === "BOT_STORAGE_VALUE_INVALID") {
    return res.status(400).json({ error: "INVALID_DOCUMENT" });
  }
  if (code === "BOT_STORAGE_DOCUMENT_TOO_LARGE") return res.status(413).json({ error: "DOCUMENT_TOO_LARGE" });
  console.warn("[BotStorage] data request failed:", typeof code === "string" && code.startsWith("BOT_STORAGE_") ? code : "INTERNAL");
  return res.status(500).json({ error: "BOT_STORAGE_OPERATION_FAILED" });
}

async function resolveActiveBot(ownerNumberInput: string, res: Response) {
  const ownerNumber = ownerNumberInput.replace(/^\+/, "");
  const link = await findBotLinkByOwnerNumber(ownerNumber);
  if (!link) {
    res.status(404).json({ error: "BOT_NOT_FOUND" });
    return null;
  }
  if (link.deletedAt) {
    res.status(410).json({ error: "BOT_IN_TRASH" });
    return null;
  }
  if (link.linkStatus !== "active") {
    res.status(409).json({ error: "BOT_NOT_ACTIVE" });
    return null;
  }
  return link;
}

export function registerBotStorageRoutes(app: Express) {
  const guard = (req: Request, res: Response): boolean => {
    res.set("Cache-Control", "no-store");
    if (!process.env.BOT_CONTROL_API_TOKEN?.trim()) {
      res.status(503).json({ error: "BOT_STORAGE_AUTH_UNAVAILABLE" });
      return false;
    }
    if (!tokenIsValid(req)) {
      res.status(401).json({ error: "UNAUTHORIZED" });
      return false;
    }
    return true;
  };

  app.post("/api/bot-storage/v1/documents/get", async (req, res) => {
    if (!guard(req, res)) return;
    const parsed = identitySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "INVALID_REQUEST" });
    try {
      const link = await resolveActiveBot(parsed.data.ownerNumber, res);
      if (!link) return;
      const result = await getBotDocument(link.id, parsed.data.key);
      return res.json({ ok: true, ...result });
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.post("/api/bot-storage/v1/documents/put", async (req, res) => {
    if (!guard(req, res)) return;
    const parsed = identitySchema.extend({ value: z.unknown() }).strict().safeParse(req.body);
    if (!parsed.success || !Object.hasOwn(req.body ?? {}, "value")) return res.status(400).json({ error: "INVALID_REQUEST" });
    try {
      const link = await resolveActiveBot(parsed.data.ownerNumber, res);
      if (!link) return;
      const updatedAt = await putBotDocument(link.id, parsed.data.key, parsed.data.value);
      return res.json({ ok: true, updatedAt: updatedAt.toISOString() });
    } catch (error) {
      return sendError(res, error);
    }
  });

  app.post("/api/bot-storage/v1/documents/delete", async (req, res) => {
    if (!guard(req, res)) return;
    const parsed = identitySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "INVALID_REQUEST" });
    try {
      const link = await resolveActiveBot(parsed.data.ownerNumber, res);
      if (!link) return;
      await deleteBotDocument(link.id, parsed.data.key);
      return res.json({ ok: true });
    } catch (error) {
      return sendError(res, error);
    }
  });
}
