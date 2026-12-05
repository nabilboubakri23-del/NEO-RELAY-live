import type { Express, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { signInWithGoogle, saveOAuthState, consumeOAuthState, findRelayUserByEmail, createEmailUser, setRelayUserPassword, saveEmailCode, findEmailCode, incrementEmailCodeAttempts, deleteEmailCode, adminRevokeUserSessions } from "../db";
import { csrfOriginAllowed, createOpaqueToken, digest, hashPassword, issueSession, publicUser, revokeCurrentSession, verifyPassword } from "./session";
import { revokeAdminSession } from "./admin";
import { emailConfigured, sendVerificationCode } from "./mailer";
import { clientIp, rateLimited } from "./rateLimit";

const CODE_TTL_MS = 10 * 60_000;
const MAX_CODE_ATTEMPTS = 5;
const emailSchema = z.string().trim().toLowerCase().email().max(320);
const passwordSchema = z.string().min(10).max(128);
const localeOf = (value: unknown): "ar" | "en" => (value === "ar" ? "ar" : "en");
// A fixed dummy hash keeps login timing similar whether or not the account exists.
let dummyHash: string | null = null;
async function burnPasswordCheck(password: string) {
  dummyHash ??= await hashPassword("neo-relay-dummy-password");
  await verifyPassword(password, dummyHash);
}
function codesMatch(code: string, storedHash: string): boolean {
  const a = Buffer.from(digest(code), "hex"); const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
function msg(locale: "ar" | "en", ar: string, en: string) { return locale === "ar" ? ar : en; }

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
function appOrigin(req: Request): string {
  const configured = process.env.NEO_PUBLIC_APP_URL?.trim();
  const origin = configured || `${req.protocol}://${req.get("host")}`;
  const url = new URL(origin);
  if (url.protocol !== "https:" && process.env.NODE_ENV === "production") throw new Error("PUBLIC_URL_MUST_USE_HTTPS");
  return url.origin;
}
function clearOAuthCookies(res: Response) {
  res.clearCookie("neo_relay_oauth_state", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google" });
  res.clearCookie("neo_relay_oauth_nonce", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google" });
}
export function registerAuthRoutes(app: Express) {
  app.get("/api/auth/config", (_req, res) => res.set("Cache-Control", "no-store").json({
    googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()),
    emailEnabled: emailConfigured(),
    botConfigured: Boolean(process.env.BOT_CONTROL_API_URL?.trim() && process.env.BOT_CONTROL_API_TOKEN?.trim())
  }));
  app.get("/api/auth/me", async (req, res) => {
    try {
      const { currentUser } = await import("./session");
      const user = await currentUser(req);
      res.set("Cache-Control", "no-store").json({ user: user ? publicUser(user) : null });
    } catch { res.status(503).json({ error: "تعذر التحقق من الجلسة." }); }
  });
  // Step 1 of email sign-up or password reset: send a 6-digit code to the address.
  app.post("/api/auth/email/request-code", async (req, res) => {
    const locale = localeOf(req.body?.locale);
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: msg(locale, "طلب غير صالح.", "Invalid request.") });
    if (!emailConfigured()) return res.status(503).json({ error: msg(locale, "التسجيل بالبريد غير مهيأ بعد.", "Email sign-up is not configured yet.") });
    const parsed = z.object({ email: emailSchema, purpose: z.enum(["signup", "reset"]) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: msg(locale, "أدخل بريداً إلكترونياً صحيحاً.", "Enter a valid email address.") });
    const { email, purpose } = parsed.data;
    if (rateLimited(`code-ip:${clientIp(req)}`, 8, 15 * 60_000) || rateLimited(`code-email:${email}`, 3, 15 * 60_000)) {
      return res.status(429).json({ error: msg(locale, "طلبات كثيرة. انتظر قليلاً ثم حاول مجدداً.", "Too many requests. Please wait and try again.") });
    }
    try {
      const existing = await findRelayUserByEmail(email);
      if (purpose === "signup" && existing?.passwordHash) {
        return res.status(409).json({ error: msg(locale, "هذا البريد مسجّل بالفعل. سجّل الدخول بدلاً من ذلك.", "This email is already registered. Sign in instead.") });
      }
      // For resets, answer the same way whether or not the account exists.
      if (purpose === "reset" && !existing) return res.json({ ok: true });
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      await saveEmailCode({ email, purpose, codeHash: digest(code), expiresAt: new Date(Date.now() + CODE_TTL_MS) });
      await sendVerificationCode(email, code, purpose, locale);
      return res.json({ ok: true });
    } catch (error) {
      console.error("[Auth] request-code failed", (error as Error).message);
      return res.status(503).json({ error: msg(locale, "تعذر إرسال الرمز الآن.", "Could not send the code right now.") });
    }
  });

  // Step 2: verify the code and create the account (signup) or set a new password (reset).
  app.post("/api/auth/email/verify", async (req, res) => {
    const locale = localeOf(req.body?.locale);
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: msg(locale, "طلب غير صالح.", "Invalid request.") });
    const parsed = z.object({
      email: emailSchema,
      purpose: z.enum(["signup", "reset"]),
      code: z.string().trim().regex(/^\d{6}$/),
      password: passwordSchema,
      name: z.string().trim().min(1).max(160).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: msg(locale, "تحقق من الرمز وكلمة المرور (10 أحرف على الأقل).", "Check the code and password (at least 10 characters).") });
    const { email, purpose, code, password, name } = parsed.data;
    if (rateLimited(`verify-ip:${clientIp(req)}`, 20, 15 * 60_000)) return res.status(429).json({ error: msg(locale, "محاولات كثيرة. انتظر قليلاً.", "Too many attempts. Please wait.") });
    try {
      const record = await findEmailCode(email, purpose);
      const invalid = msg(locale, "الرمز غير صحيح أو منتهي الصلاحية.", "The code is invalid or has expired.");
      if (!record || record.expiresAt.getTime() < Date.now() || record.attempts >= MAX_CODE_ATTEMPTS) return res.status(400).json({ error: invalid });
      if (!codesMatch(code, record.codeHash)) { await incrementEmailCodeAttempts(email, purpose); return res.status(400).json({ error: invalid }); }
      await deleteEmailCode(email, purpose);
      const passwordHash = await hashPassword(password);
      let user = await findRelayUserByEmail(email);
      if (purpose === "signup") {
        if (user?.passwordHash) return res.status(409).json({ error: msg(locale, "هذا البريد مسجّل بالفعل.", "This email is already registered.") });
        if (user) { await setRelayUserPassword(user.id, passwordHash); user = await findRelayUserByEmail(email); }
        else user = await createEmailUser({ email, passwordHash, name: name || email.split("@")[0]! });
      } else {
        if (!user) return res.status(400).json({ error: invalid });
        await setRelayUserPassword(user.id, passwordHash);
        await adminRevokeUserSessions(user.id); // sign out every other device after a reset
        user = await findRelayUserByEmail(email);
      }
      await issueSession(res, user!);
      return res.json({ user: publicUser(user!) });
    } catch (error) {
      console.error("[Auth] verify failed", (error as Error).message);
      return res.status(503).json({ error: msg(locale, "تعذر إكمال الطلب الآن.", "Could not complete the request right now.") });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const locale = localeOf(req.body?.locale);
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: msg(locale, "طلب غير صالح.", "Invalid request.") });
    const parsed = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).safeParse(req.body);
    const wrong = msg(locale, "البريد أو كلمة المرور غير صحيحة.", "Incorrect email or password.");
    if (!parsed.success) return res.status(400).json({ error: wrong });
    const { email, password } = parsed.data;
    if (rateLimited(`login-ip:${clientIp(req)}`, 10, 15 * 60_000) || rateLimited(`login-email:${email}`, 8, 15 * 60_000)) {
      return res.status(429).json({ error: msg(locale, "محاولات كثيرة. انتظر 15 دقيقة.", "Too many attempts. Wait 15 minutes.") });
    }
    try {
      const user = await findRelayUserByEmail(email);
      if (!user?.passwordHash) { await burnPasswordCheck(password); return res.status(401).json({ error: wrong }); }
      if (!(await verifyPassword(password, user.passwordHash))) return res.status(401).json({ error: wrong });
      await issueSession(res, user);
      return res.json({ user: publicUser(user) });
    } catch (error) {
      console.error("[Auth] login failed", (error as Error).message);
      return res.status(503).json({ error: msg(locale, "تعذر تسجيل الدخول الآن.", "Could not sign in right now.") });
    }
  });
  app.post("/api/auth/logout", async (req, res) => {
    if (!csrfOriginAllowed(req)) return res.status(403).json({ error: "طلب غير صالح." });
    await revokeCurrentSession(req, res);
    await revokeAdminSession(req, res);
    res.json({ ok: true });
  });
  app.get("/api/auth/google/start", async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId || !process.env.GOOGLE_CLIENT_SECRET) return res.redirect("/?auth_error=google_unconfigured");
    try {
      const state = createOpaqueToken(); const nonce = digest(`${state}:nonce`); // derived so the callback works even if the browser drops the cookie
      const redirectUri = `${appOrigin(req)}/api/auth/google/callback`;
      await saveOAuthState({ stateHash: digest(state), nonceHash: digest(nonce), redirectUri, expiresAt: new Date(Date.now() + 10 * 60_000) });
      res.cookie("neo_relay_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google", maxAge: 10 * 60_000 });
      res.cookie("neo_relay_oauth_nonce", nonce, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/auth/google", maxAge: 10 * 60_000 });
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile", state, nonce, prompt: "select_account" }).toString();
      return res.redirect(url.toString());
    } catch (error) { console.error("[Auth] Google start failed", (error as Error).message); return res.redirect("/?auth_error=google_unavailable"); }
  });
  app.get("/api/auth/google/callback", async (req, res) => {
    const stateValue = typeof req.query.state === "string" ? req.query.state : "";
    const cookieState = req.cookies?.neo_relay_oauth_state ?? req.headers.cookie?.split(";").map((part: string) => part.trim()).find((part: string) => part.startsWith("neo_relay_oauth_state="))?.split("=").slice(1).join("=");
    try {
      // The state is single-use and stored server-side; the cookie is only an extra binding when the browser keeps it.
      if (!stateValue || (cookieState && decodeURIComponent(cookieState) !== stateValue) || typeof req.query.code !== "string") throw new Error("OAuth state mismatch");
      const expectedNonce = digest(`${stateValue}:nonce`);
      const state = await consumeOAuthState(digest(stateValue));
      if (!state || digest(expectedNonce) !== state.nonceHash) throw new Error("OAuth state expired");
      const clientId = process.env.GOOGLE_CLIENT_ID; const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
      if (!clientId || !clientSecret) throw new Error("Google OAuth not configured");
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", { method: "POST", redirect: "error", signal: AbortSignal.timeout(10_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code: req.query.code, client_id: clientId, client_secret: clientSecret, redirect_uri: state.redirectUri, grant_type: "authorization_code" }) });
      if (!tokenResponse.ok) throw new Error("Google token exchange failed");
      const tokenBody = await tokenResponse.json() as { id_token?: string };
      if (!tokenBody.id_token) throw new Error("Google ID token missing");
      const { payload } = await jwtVerify(tokenBody.id_token, googleKeys, { audience: clientId, issuer: ["https://accounts.google.com", "accounts.google.com"] });
      if (payload.nonce !== expectedNonce || payload.email_verified !== true || typeof payload.email !== "string" || typeof payload.sub !== "string") throw new Error("Google identity validation failed");
      const user = await signInWithGoogle({ email: payload.email.toLowerCase(), googleSub: payload.sub, name: typeof payload.name === "string" ? payload.name.slice(0, 160) : payload.email });
      await issueSession(res, user);
      clearOAuthCookies(res);
      return res.redirect(`${new URL(state.redirectUri).origin}/`);
    } catch (error) { console.warn("[Auth] Google callback rejected", (error as Error).message); clearOAuthCookies(res); return res.redirect("/?auth_error=google_failed"); }
  });
}
