export type RelayMethod = "qr" | "phone";
export type RemoteSession = { ownerNumber: string; state: string; method?: RelayMethod; createdAt?: string; expiresAt?: string; qrDataUrl?: string; pairingCode?: string; message?: string };

function config() {
  const raw = process.env.BOT_CONTROL_API_URL?.trim();
  const token = process.env.BOT_CONTROL_API_TOKEN?.trim();
  if (!raw || !token) throw new Error("BOT_CONTROL_NOT_CONFIGURED");
  const base = new URL(raw);
  if (base.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(base.hostname))) {
    throw new Error("BOT_CONTROL_REQUIRES_HTTPS");
  }
  if (base.username || base.password || base.search || base.hash) throw new Error("BOT_CONTROL_URL_INVALID");
  return { base: base.toString().replace(/\/$/, ""), token };
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { base, token } = config();
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init, redirect: "error", signal: AbortSignal.timeout(path.includes("/start") ? 90_000 : 20_000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "cache-control": "no-store", ...init.headers },
    });
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    console.warn(`[Bot] ${init.method ?? "GET"} ${path.split("?")[0]} -> ${name ?? "network error"}`);
    throw new Error(name === "TimeoutError" || name === "AbortError" ? "BOT_CONTROL_TIMEOUT" : "BOT_CONTROL_UNREACHABLE");
  }
  if (!response.ok) {
    console.warn(`[Bot] ${init.method ?? "GET"} ${path.split("?")[0]} -> HTTP ${response.status}`);
    const message = response.status === 404 ? "BOT_CONTROL_ENDPOINT_MISSING" : `BOT_CONTROL_HTTP_${response.status}`;
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}
export const whatsappClient = {
  configured(): boolean { return Boolean(process.env.BOT_CONTROL_API_URL?.trim() && process.env.BOT_CONTROL_API_TOKEN?.trim()); },
  async start(ownerNumber: string, method: RelayMethod) {
    return request<{ ok: boolean; session: RemoteSession }>("/dashboard/v1/sessions/start", { method: "POST", body: JSON.stringify({ ownerNumber, method }) });
  },
  async status(ownerNumber: string) {
    return request<{ ok: boolean; session: RemoteSession | null }>(`/dashboard/v1/sessions/status?ownerNumber=${encodeURIComponent(ownerNumber)}`, { method: "GET" });
  },
  async stop(ownerNumber: string) {
    return request<{ ok: boolean }>("/dashboard/v1/sessions/stop", { method: "POST", body: JSON.stringify({ ownerNumber }) });
  },
};
