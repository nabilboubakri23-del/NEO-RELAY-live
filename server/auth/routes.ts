import type { Express, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createEmailUser, findRelayUserByEmail, signInWithGoogle, saveOAuthState, consumeOAuthState } from "../db";
import { csrfOriginAllowed, createOpaqueToken, digest, hashPassword, issueSession, publicUser, revokeCurrentSession, verifyPassword } from "./session";

const AUTH_WINDOW_MS = 15 * 60_000;
const authAttempts = new Map<string, { startedAt: number; count: number }>();
function rateLimited(req: Request, action: "login" | "register", limit: number): boolean {
  const now = Date.now();
  const key = `${action}:${req.ip || req.socket.remoteAddress || "unknown"}`;
  const bucket = authAttempts.get(key);
  if (!bucket || now - bucket.startedAt >= AUTH_WINDOW_MS) {
    authAttempts.set(key, { startedAt: now, count: 1 });
    if (authAttempts.size > 10_000) {
      for (const [candidate, value] of authAttempts) if (now - value.startedAt >= AUTH_WINDOW_MS) authAttempts.delete(candidate);
    }
    return false;
  }
  if (bucket.count >= limit) return true;
  bucket.count += 1;
  return false;
}
function rateLimitResponse(res: Response) {
  return res.set("Retry-After", String(AUTH_WINDOW_MS / 1000)).status(429).json({ error: "محاولات كثيرة. حاول مجدداً بعد 15 دقيقة." });
}

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
function appOrigin(req: Request): string {
  const configured = process.env.NEO_PUBLIC_APP_URL?.trim();
  const origin = configured || `${req.protocol}://${req.get("host")}`;
  const url = new URL(origin);
  if (url.protocol !== "https:" && process.env.NODE_ENV === "production") throw new Error("PUBLIC_URL_MUST_USE_HTTPS");
  return url.origin;
}
function validEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function clearOAuthCookies(res: Response) {
  res.clearCookie("neo_relay_oauth_state", { httpOnly: true, secure: true, sameSite: "none", path: "/api/auth/google" });
  res.clearCookie("neo_relay_oauth_nonce", { httpOnly: true, secure: true, sameSite: "none", path: "/api/auth/google" });
}
export function registerAuthRoutes(app: Express) {
  app.get("/api/auth/config", (_req, res) => res.set("Cache-Control", "no-store").json({
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()),
    emailEnabled: true,
    botConfigured: Boolean(process.env.BOT_CONTROL_API_URL?.trim() && process.env.BOT_CONTROL_API_TOKEN?.trim())
  }));
  app.get("/api/auth/me", async (req, res) => {
    try {
      const { currentUser } = await import("./session");
      const user = await currentUser(req);
      res.set("Cache-Control", "no-store").json({ user: user ? publicUser(user) : null });
    } catch { res.status(503).json({ error: "تعذر التحقق من الجلسة." }); }
  });
  app.post("/api/auth/register", async (req, res) => {
    if (rateLimited(req, "register", 6)) return rateLimitResponse(res);
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 160) : "";
    const password = req.body?.password;
    if (!validEmail(email) || !name || typeof password !== "string" || password.length < 12 || password.length > 256) return res.status(400).json({ error: "أدخل بريداً صحيحاً، اسماً، وكلمة مرور من 12 حرفاً على الأقل." });
    try {
      if (await findRelayUserByEmail(email)) return res.status(409).json({ error: "تعذر إنشاء الحساب بهذه البيانات." });
      const user = await createEmailUser({ email, name, passwordHash: await hashPassword(password) });
      await issueSession(res, user);
      return res.status(201).json({ user: publicUser(user) });
    } catch (error) { console.error("[Auth] Registration failed", (error as Error).message); return res.status(503).json({ error: "تعذر إنشاء الحساب حالياً." }); }
  });
  app.post("/api/auth/login", async (req, res) => {
    if (rateLimited(req, "login", 12)) return rateLimitResponse(res);
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body?.password;
    if (!validEmail(email) || typeof password !== "string" || password.length > 256) return res.status(401).json({ error: "البريد أو كلمة المرور غير صحيحين." });
    try {
      const user = await findRelayUserByEmail(email);
      if (!user || !(await verifyPassword(password, user.passwordHash))) return res.status(401).json({ error: "البريد أو كلمة المرور غير صحيحين." });
      await issueSession(res, user);
      return res.json({ user: publicUser(user) });
    } catch { return res.status(503).json({ error: "تعذر تسجيل الدخول حالياً." }); }
  });
  app.post("/api/auth/logout", async (req, res) => {
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    await revokeCurrentSession(req, res);
    res.json({ ok: true });
  });
  app.get("/api/auth/google/start", async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return res.redirect("/?auth_error=google_unconfigured");
    try {
      const state = createOpaqueToken(); const nonce = createOpaqueToken();
      const redirectUri = `${appOrigin(req)}/api/auth/google/callback`;
      await saveOAuthState({ stateHash: digest(state), nonceHash: digest(nonce), redirectUri, expiresAt: new Date(Date.now() + 10 * 60_000) });
      res.cookie("neo_relay_oauth_state", state, { httpOnly: true, secure: true, sameSite: "none", path: "/api/auth/google", maxAge: 10 * 60_000 });
      res.cookie("neo_relay_oauth_nonce", nonce, { httpOnly: true, secure: true, sameSite: "none", path: "/api/auth/google", maxAge: 10 * 60_000 });
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state, nonce, prompt: "select_account" }).toString();
      return res.redirect(url.toString());
    } catch (error) { console.error("[Auth] Google start failed", (error as Error).message); return res.redirect("/?auth_error=google_unavailable"); }
  });
  app.get("/api/auth/google/callback", async (req, res) => {
    const stateValue = typeof req.query.state === "string" ? req.query.state : "";
    const cookieState = req.cookies?.neo_relay_oauth_state ?? req.headers.cookie?.split(";").map((part: string) => part.trim()).find((part: string) => part.startsWith("neo_relay_oauth_state="))?.split("=").slice(1).join("=");
    const nonceValue = req.cookies?.neo_relay_oauth_nonce ?? req.headers.cookie?.split(";").map((part: string) => part.trim()).find((part: string) => part.startsWith("neo_relay_oauth_nonce="))?.split("=").slice(1).join("=" );
    try {
      if (!stateValue || !cookieState || decodeURIComponent(cookieState) !== stateValue || typeof req.query.code !== "string") throw new Error("OAuth state mismatch");
      const state = await consumeOAuthState(digest(stateValue));
      if (!state || !nonceValue || digest(decodeURIComponent(nonceValue)) !== state.nonceHash) throw new Error("OAuth state expired");
      const clientId = process.env.GOOGLE_CLIENT_ID; const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
      if (!clientId || !clientSecret) throw new Error("Google OAuth not configured");
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code: req.query.code, client_id: clientId, client_secret: clientSecret, redirect_uri: state.redirectUri, grant_type: "authorization_code" }) });
      if (!tokenResponse.ok) throw new Error("Google token exchange failed");
      const tokenBody = await tokenResponse.json() as { id_token?: string };
      if (!tokenBody.id_token) throw new Error("Google ID token missing");
      const { payload } = await jwtVerify(tokenBody.id_token, googleKeys, { audience: clientId, issuer: ["https://accounts.google.com", "accounts.google.com"] });
      if (payload.nonce !== decodeURIComponent(nonceValue) || payload.email_verified !== true || typeof payload.email !== "string" || typeof payload.sub !== "string") throw new Error("Google identity validation failed");
      const user = await signInWithGoogle({ email: payload.email.toLowerCase(), googleSub: payload.sub, name: typeof payload.name === "string" ? payload.name.slice(0, 160) : payload.email });
      await issueSession(res, user);
      clearOAuthCookies(res);
      return res.redirect(`${new URL(state.redirectUri).origin}/`);
    } catch (error) { console.warn("[Auth] Google callback rejected", (error as Error).message); clearOAuthCookies(res); return res.redirect("/?auth_error=google_failed"); }
  });
}
