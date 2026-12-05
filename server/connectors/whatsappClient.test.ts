import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whatsappClient } from "./whatsappClient";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("BOT_CONTROL_API_URL", "https://bot.example.test/");
  vi.stubEnv("BOT_CONTROL_API_TOKEN", "test-control-token-not-a-secret");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("whatsappClient.start", () => {
  it("calls the Runtime dashboard alias with a bearer token and accepts a starting session", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, session: { state: "starting", method: "qr", qrDataUrl: null } }), { status: 200 }));

    const result = await whatsappClient.start("212600000000", "qr");

    expect(result.session.state).toBe("starting");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://bot.example.test/dashboard/v1/sessions/start",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ authorization: "Bearer test-control-token-not-a-secret" }),
      }),
    );
  });

  it.each([
    ["missing session", { ok: true, session: null }],
    ["missing success flag", { session: { state: "starting" } }],
    ["missing state", { ok: true, session: { method: "qr" } }],
  ])("rejects a 2xx response with %s", async (_caseName, body) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

    await expect(whatsappClient.start("212600000000", "phone")).rejects.toThrow("BOT_CONTROL_INVALID_RESPONSE");
  });

  it("preserves the HTTP status in the returned error code", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }));

    await expect(whatsappClient.start("212600000000", "qr")).rejects.toThrow("BOT_CONTROL_HTTP_401");
  });

  it("rejects a successful response that is not JSON", async () => {
    fetchMock.mockResolvedValue(new Response("not-json", { status: 200 }));

    await expect(whatsappClient.start("212600000000", "qr")).rejects.toThrow("BOT_CONTROL_INVALID_RESPONSE");
  });
});
