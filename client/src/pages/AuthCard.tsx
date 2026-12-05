import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowUpRight, LoaderCircle, MailCheck, ShieldCheck } from "lucide-react";

type Locale = "ar" | "en";
type Mode = "login" | "signup" | "reset";
type AuthUser = { id: number; email: string; name: string; isAdmin?: boolean };
type Props = {
  locale: Locale;
  googleEnabled: boolean;
  emailEnabled: boolean;
  googleIcon: ReactNode;
  onSignedIn: (user: AuthUser) => void;
};

const TEXT = {
  ar: {
    platform: "منصة إدارة الاتصالات",
    loginTitle: "عد إلى مساحة عملك", loginSub: "سجّل الدخول بحساب Google أو ببريدك وكلمة المرور.",
    signupTitle: "أنشئ حسابك", signupSub: "سجّل بحساب Google أو ببريدك، وسنرسل لك رمز تحقق.",
    resetTitle: "استعادة كلمة المرور", resetSub: "أدخل بريدك وسنرسل رمزاً لتعيين كلمة مرور جديدة.",
    google: "المتابعة باستخدام Google", or: "أو باستخدام البريد الإلكتروني",
    name: "الاسم", email: "البريد الإلكتروني", password: "كلمة المرور", newPassword: "كلمة مرور جديدة",
    passwordHint: "10 أحرف على الأقل", code: "رمز التحقق", codeSent: "أرسلنا رمزاً من 6 أرقام إلى",
    login: "تسجيل الدخول", sendCode: "إرسال الرمز", createAccount: "إنشاء الحساب", savePassword: "حفظ كلمة المرور",
    resend: "إعادة إرسال الرمز", changeEmail: "تغيير البريد",
    noAccount: "ليس لديك حساب؟", haveAccount: "لديك حساب بالفعل؟", signupLink: "أنشئ حساباً", loginLink: "سجّل الدخول",
    forgot: "نسيت كلمة المرور؟", googleOff: "تسجيل Google غير مهيأ بعد.", emailOff: "التسجيل بالبريد غير مهيأ بعد.",
    googleError: "تعذر إكمال تسجيل Google. حاول مجدداً.", generic: "حدث خطأ. حاول مرة أخرى.",
    secure: "كلمات المرور مشفّرة · جلسات آمنة",
  },
  en: {
    platform: "Connection management platform",
    loginTitle: "Welcome back", loginSub: "Sign in with Google or with your email and password.",
    signupTitle: "Create your account", signupSub: "Sign up with Google or your email; we'll send you a verification code.",
    resetTitle: "Reset your password", resetSub: "Enter your email and we'll send a code to set a new password.",
    google: "Continue with Google", or: "Or continue with email",
    name: "Name", email: "Email address", password: "Password", newPassword: "New password",
    passwordHint: "At least 10 characters", code: "Verification code", codeSent: "We sent a 6-digit code to",
    login: "Sign in", sendCode: "Send code", createAccount: "Create account", savePassword: "Save password",
    resend: "Resend code", changeEmail: "Change email",
    noAccount: "New here?", haveAccount: "Already have an account?", signupLink: "Create an account", loginLink: "Sign in",
    forgot: "Forgot password?", googleOff: "Google sign-in is not configured yet.", emailOff: "Email sign-up is not configured yet.",
    googleError: "Google sign-in could not be completed. Please try again.", generic: "Something went wrong. Please try again.",
    secure: "Encrypted passwords · Secure sessions",
  },
} as const;

async function post(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "");
  return data;
}

export default function AuthCard({ locale, googleEnabled, emailEnabled, googleIcon, onSignedIn }: Props) {
  const t = TEXT[locale];
  const [mode, setMode] = useState<Mode>("login");
  const [codeSent, setCodeSent] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => new URLSearchParams(location.search).get("auth_error") ? TEXT[locale].googleError : "");
  const [info, setInfo] = useState("");

  function switchMode(next: Mode) {
    setMode(next); setCodeSent(false); setCode(""); setPassword(""); setError(""); setInfo("");
  }

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setInfo("");
    try { await action(); } catch (e) { setError((e as Error).message || t.generic); } finally { setBusy(false); }
  }

  const requestCode = () => run(async () => {
    await post("/api/auth/email/request-code", { email, purpose: mode === "reset" ? "reset" : "signup", locale });
    setCodeSent(true); setInfo(`${t.codeSent} ${email}`);
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (mode === "login") return void run(async () => { const data = await post("/api/auth/login", { email, password, locale }); onSignedIn(data.user); });
    if (!codeSent) return void requestCode();
    return void run(async () => {
      const data = await post("/api/auth/email/verify", { email, code, password, name: name || undefined, purpose: mode === "reset" ? "reset" : "signup", locale });
      onSignedIn(data.user);
    });
  }

  const title = mode === "login" ? t.loginTitle : mode === "signup" ? t.signupTitle : t.resetTitle;
  const subtitle = mode === "login" ? t.loginSub : mode === "signup" ? t.signupSub : t.resetSub;
  const submitLabel = mode === "login" ? t.login : !codeSent ? t.sendCode : mode === "signup" ? t.createAccount : t.savePassword;
  const showPassword = mode === "login" || codeSent;

  return <div className="auth-card">
    <span className="eyebrow">{t.platform}</span><h2>{title}</h2><p className="muted">{subtitle}</p>
    {mode !== "reset" && (googleEnabled
      ? <a className="google-button" href="/api/auth/google/start">{googleIcon}{t.google}<ArrowUpRight size={16} /></a>
      : <div className="notice">{t.googleOff}</div>)}
    {mode !== "reset" && <div className="separator">{t.or}</div>}
    {!emailEnabled && mode !== "login" ? <div className="notice">{t.emailOff}</div> :
    <form className="auth-form" onSubmit={submit} noValidate>
      {mode === "signup" && !codeSent && <label>{t.name}<input value={name} onChange={e => setName(e.target.value)} autoComplete="name" maxLength={160} /></label>}
      <label>{t.email}<input type="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required disabled={codeSent} /></label>
      {codeSent && <label>{t.code}<input inputMode="numeric" dir="ltr" pattern="\d{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} autoComplete="one-time-code" required /></label>}
      {showPassword && <label>{mode === "reset" ? t.newPassword : t.password}<input type="password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 10} placeholder={mode === "login" ? "" : t.passwordHint} required /></label>}
      {info && <div className="auth-info"><MailCheck size={14} />{info}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <button className="primary-button" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : submitLabel}</button>
      {codeSent && <div className="auth-links"><button type="button" onClick={() => void requestCode()} disabled={busy}>{t.resend}</button><button type="button" onClick={() => { setCodeSent(false); setCode(""); setInfo(""); }}>{t.changeEmail}</button></div>}
      {mode === "login" && <div className="auth-links"><button type="button" onClick={() => switchMode("reset")}>{t.forgot}</button></div>}
    </form>}
    <div className="switch-auth">{mode === "login"
      ? <>{t.noAccount} <button type="button" onClick={() => switchMode("signup")}>{t.signupLink}</button></>
      : <>{t.haveAccount} <button type="button" onClick={() => switchMode("login")}>{t.loginLink}</button></>}</div>
    <div className="security-note"><ShieldCheck size={16} />{t.secure}</div>
  </div>;
}
