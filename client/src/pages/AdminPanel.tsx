import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Activity, AlertTriangle, Database, Download, Eye, EyeOff, KeyRound, LockKeyhole, LogOut, Play, RefreshCw, ShieldCheck, Trash2, UserRound, Users, Wifi, WifiOff, X } from "lucide-react";

type Locale = "ar" | "en";
type AdminStatus = { allowed: boolean; unlocked: boolean };
type AdminUser = { id: number; email: string; name: string; createdAt: string };
type AdminSession = { userId: number; email: string; name: string; tokenLabel: string; createdAt: string; expiresAt: string };
type BotSession = { state: string; method: string | null; createdAt: string | null; expiresAt: string | null; message: string | null } | null;
type AdminLink = { id: number; userId: number; email: string; name: string; ownerNumber: string; provider: string; label: string | null; linkStatus: string; createdAt: string; session: BotSession; statusError: boolean };
type AdminData = { ownerEmail: string | null; counts: { users: number; links: number; appSessions: number }; users: AdminUser[]; sessions: AdminSession[]; links: AdminLink[] };
type StartResult = { state: string; method: string | null; createdAt: string | null; expiresAt: string | null; qrDataUrl: string | null; pairingCode: string | null; message: string | null } | null;

const TEXT = {
  ar: {
    title: "لوحة الإدارة", subtitle: "إدارة آمنة ومحدودة بمالك النظام فقط.", unlockTitle: "تحقق إضافي مطلوب", unlockText: "أدخل كلمة مرور الإدارة لفتح الجلسة لمدة 15 دقيقة.", password: "كلمة مرور الإدارة", unlock: "فتح اللوحة", unlocking: "جارٍ التحقق…", ownerOnly: "هذا الحساب لا يملك صلاحية الإدارة.", notReady: "لوحة الإدارة غير مهيأة بعد. أضف سراً قوياً في إعدادات Render.", expired: "انتهت جلسة الإدارة أو تم قفلها. افتحها مجدداً للمتابعة.", refresh: "تحديث", lock: "قفل اللوحة", accounts: "الحسابات", bots: "روابط البوتات", sessions: "جلسات الموقع", allAccounts: "حسابات المستخدمين", allBots: "جلسات/روابط WhatsApp", appSessions: "جلسات تسجيل الدخول", name: "الاسم", email: "البريد", created: "تاريخ الإنشاء", number: "رقم المالك", state: "الحالة", actions: "الإجراءات", none: "لا توجد بيانات لعرضها.", revoke: "إنهاء كل الجلسات", deleteUser: "حذف الحساب", startQr: "بدء QR", startPhone: "بدء برقم الهاتف", stop: "إيقاف", deleteLink: "حذف الربط", statusError: "تعذر جلب الحالة", unavailable: "غير متاح", online: "متصل", offline: "غير متصل", pending: "قيد الربط", confirmRevoke: "هل تريد إنهاء كل جلسات تسجيل الدخول لهذا الحساب؟", confirmDeleteUser: "حذف الحساب وبيانات الربط نهائياً؟ لا يمكن التراجع عن ذلك.", confirmDeleteLink: "حذف هذا الربط نهائياً؟ سيتم إيقاف جلسته أولاً.", confirmStop: "إيقاف جلسة WhatsApp الآن؟", actionFailed: "تعذر تنفيذ الإجراء.", export: "تصدير بيانات الإدارة", appSessionList: "جلسات تسجيل دخول التطبيق", tokenLabel: "معرّف جزئي", expires: "تنتهي", qr: "رمز QR لإعادة الربط", pairing: "رمز الاقتران", close: "إغلاق", noQr: "بدأت الجلسة. إذا لم يظهر رمز، حدّث الحالة أو راجع خادم البوت.", locked: "مقفلة", secureNote: "لا تعرض هذه اللوحة كلمات المرور أو رموز الجلسات. تبقى بيانات الاعتماد في الخادم.", owner: "المالك", connections: "الاتصالات", system: "النظام"
  },
  en: {
    title: "Admin panel", subtitle: "Secure controls limited to the system owner.", unlockTitle: "Additional verification required", unlockText: "Enter the admin password to unlock for 15 minutes.", password: "Admin password", unlock: "Unlock panel", unlocking: "Verifying…", ownerOnly: "This account is not authorized for administration.", notReady: "Admin access is not configured. Add a strong secret in Render settings.", expired: "The admin session expired or was locked. Unlock again to continue.", refresh: "Refresh", lock: "Lock panel", accounts: "Accounts", bots: "Bot links", sessions: "App sessions", allAccounts: "User accounts", allBots: "WhatsApp links/sessions", appSessions: "Login sessions", name: "Name", email: "Email", created: "Created", number: "Owner number", state: "State", actions: "Actions", none: "Nothing to display.", revoke: "Revoke all sessions", deleteUser: "Delete account", startQr: "Start QR", startPhone: "Start by phone", stop: "Stop", deleteLink: "Delete link", statusError: "Status unavailable", unavailable: "Unavailable", online: "Connected", offline: "Offline", pending: "Linking", confirmRevoke: "Revoke all login sessions for this account?", confirmDeleteUser: "Permanently delete this account and its link data? This cannot be undone.", confirmDeleteLink: "Permanently delete this link? Its session will be stopped first.", confirmStop: "Stop this WhatsApp session now?", actionFailed: "The action could not be completed.", export: "Export admin data", appSessionList: "Application login sessions", tokenLabel: "Partial ID", expires: "Expires", qr: "QR for relinking", pairing: "Pairing code", close: "Close", noQr: "The session was started. If no code appears, refresh or check the bot service.", locked: "Locked", secureNote: "This panel never displays passwords or session tokens. Credentials remain on the server.", owner: "Owner", connections: "Connections", system: "System"
  }
} as const;

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: "include", cache: "no-store", ...init, headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Request failed");
  return body as T;
}

function date(value: string | null | undefined, locale: Locale) {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : "en-US", { dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

export default function AdminPanel({ locale }: { locale: Locale }) {
  const t = TEXT[locale];
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionKey, setActionKey] = useState("");
  const [error, setError] = useState("");
  const [data, setData] = useState<AdminData | null>(null);
  const [started, setStarted] = useState<StartResult>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api<AdminData>("/api/admin/data");
      setData(result);
      setError("");
    } catch (e) {
      setData(null);
      const message = (e as Error).message;
      setError(message);
      if (message.includes("فتح لوحة") || message.includes("unlock")) setStatus((current) => current ? { ...current, unlocked: false } : current);
    }
  }, []);

  useEffect(() => {
    let live = true;
    api<AdminStatus>("/api/admin/status").then((result) => { if (live) setStatus(result); }).catch(() => { if (live) setStatus({ allowed: false, unlocked: false }); }).finally(() => { if (live) setChecking(false); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!status?.unlocked) return;
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 20_000);
    return () => window.clearInterval(timer);
  }, [status?.unlocked, refresh]);

  async function unlock(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      await api("/api/admin/unlock", { method: "POST", body: JSON.stringify({ password }) });
      setPassword(""); setShowPassword(false); setStatus({ allowed: true, unlocked: true });
    } catch (e) { setError((e as Error).message || t.actionFailed); }
    finally { setBusy(false); }
  }

  async function lock() {
    setBusy(true);
    try { await api("/api/admin/lock", { method: "POST" }); } catch { /* lock locally even if network is interrupted */ }
    setData(null); setStarted(null); setStatus((current) => current ? { ...current, unlocked: false } : current); setBusy(false);
  }

  async function runAction(payload: Record<string, unknown>, key: string) {
    setActionKey(key); setError("");
    try {
      const result = await api<{ ok: boolean; session?: StartResult }>("/api/admin/action", { method: "POST", body: JSON.stringify(payload) });
      if (result.session) setStarted(result.session);
      await refresh();
    } catch (e) { setError((e as Error).message || t.actionFailed); }
    finally { setActionKey(""); }
  }

  function exportData() {
    if (!data) return;
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `neo-relay-admin-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
  }

  if (checking) return <section className="admin-card"><div className="loading-panel">{locale === "ar" ? "جارٍ التحقق من الصلاحية…" : "Checking access…"}</div></section>;
  if (!status?.allowed) return <section className="admin-card admin-denied"><span className="admin-icon danger"><LockKeyhole size={20} /></span><h2>{t.ownerOnly}</h2><p>{t.secureNote}</p></section>;

  if (!status.unlocked) return <section className="admin-unlock-wrap">
    <form className="admin-card admin-unlock" onSubmit={unlock}>
      <span className="admin-icon"><KeyRound size={21} /></span><span className="eyebrow">NEO RELAY · {t.owner}</span><h2>{t.unlockTitle}</h2><p>{t.unlockText}</p>
      <label htmlFor="admin-password">{t.password}</label>
      <div className="admin-password-field"><input id="admin-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required maxLength={256} autoFocus /><button type="button" className="admin-password-toggle" onClick={() => setShowPassword((visible) => !visible)} aria-label={locale === "ar" ? (showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور") : (showPassword ? "Hide password" : "Show password")} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
      {error && <div className="admin-error" role="alert">{error}</div>}
      <button className="primary-button admin-submit" disabled={busy}>{busy ? t.unlocking : <><ShieldCheck size={16} />{t.unlock}</>}</button>
      <small><LockKeyhole size={14} />{t.secureNote}</small>
    </form>
  </section>;

  return <div className="admin-page" dir={locale === "ar" ? "rtl" : "ltr"}>
    <div className="page-heading-row admin-heading"><div><span className="eyebrow">NEO RELAY · {t.system}</span><h1>{t.title}</h1><p>{t.subtitle}</p></div><div className="admin-toolbar"><button className="table-action" onClick={() => void refresh()} disabled={Boolean(actionKey)}><RefreshCw size={15} />{t.refresh}</button><button className="table-action" onClick={exportData} disabled={!data}><Download size={15} />{t.export}</button><button className="table-action admin-lock-button" onClick={() => void lock()} disabled={busy}><LogOut size={15} />{t.lock}</button></div></div>
    {error && <div className="admin-error admin-banner" role="alert"><AlertTriangle size={17} />{error}</div>}
    <div className="admin-stats">
      <article className="admin-stat"><span><Users size={18} /></span><small>{t.allAccounts}</small><b>{data?.counts.users ?? "—"}</b></article>
      <article className="admin-stat"><span><Wifi size={18} /></span><small>{t.allBots}</small><b>{data?.counts.links ?? "—"}</b></article>
      <article className="admin-stat"><span><Activity size={18} /></span><small>{t.appSessions}</small><b>{data?.counts.appSessions ?? "—"}</b></article>
    </div>
    {started && <section className="admin-card admin-start-result"><button className="admin-dismiss" onClick={() => setStarted(null)} aria-label={t.close}><X size={16} /></button><h3>{t.state}: {started.state || "—"}</h3>{started.qrDataUrl ? <div className="admin-qr"><img src={started.qrDataUrl} alt={t.qr} /><span>{t.qr}</span></div> : started.pairingCode ? <div className="admin-pairing"><small>{t.pairing}</small><b dir="ltr">{started.pairingCode}</b></div> : <p>{started.message || t.noQr}</p>}</section>}

    <section className="admin-card admin-section"><div className="admin-section-title"><div><span className="admin-icon"><UserRound size={18} /></span><div><h2>{t.allAccounts}</h2><p>{data?.users.length ?? 0} · {t.accounts}</p></div></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t.name}</th><th>{t.email}</th><th>{t.created}</th><th>{t.actions}</th></tr></thead><tbody>{data?.users.map((user) => <tr key={user.id}><td>{user.name}<small>#{user.id}</small></td><td dir="ltr">{user.email}</td><td>{date(user.createdAt, locale)}</td><td><div className="admin-row-actions"><button className="table-action" disabled={Boolean(actionKey) || user.email.toLowerCase() === (data.ownerEmail ?? "").toLowerCase()} onClick={() => window.confirm(t.confirmRevoke) && void runAction({ action: "revoke-user-sessions", userId: user.id }, `revoke-${user.id}`)}><LogOut size={14} />{t.revoke}</button><button className="table-action admin-danger" disabled={Boolean(actionKey) || user.email.toLowerCase() === (data.ownerEmail ?? "").toLowerCase()} onClick={() => window.confirm(t.confirmDeleteUser) && void runAction({ action: "delete-user", userId: user.id }, `user-${user.id}`)}><Trash2 size={14} />{t.deleteUser}</button></div></td></tr>)}</tbody></table>{!data?.users.length && <div className="admin-empty">{t.none}</div>}</div>
    </section>

    <section className="admin-card admin-section"><div className="admin-section-title"><div><span className="admin-icon"><Database size={18} /></span><div><h2>{t.allBots}</h2><p>{data?.links.length ?? 0} · {t.connections}</p></div></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t.email}</th><th>{t.number}</th><th>{t.state}</th><th>{t.actions}</th></tr></thead><tbody>{data?.links.map((link) => { const state = link.statusError ? t.statusError : link.session?.state || t.offline; return <tr key={link.id}><td>{link.name}<small>{link.email}</small></td><td dir="ltr">{link.ownerNumber}</td><td><span className={`admin-status ${link.session?.state === "connected" ? "connected" : link.session ? "connecting" : "offline"}`}><i />{state}</span></td><td><div className="admin-row-actions"><button className="table-action" disabled={Boolean(actionKey)} onClick={() => void runAction({ action: "start-bot", id: link.id, method: "qr" }, `start-${link.id}`)}><Play size={14} />{t.startQr}</button><button className="table-action" disabled={Boolean(actionKey)} onClick={() => void runAction({ action: "start-bot", id: link.id, method: "phone" }, `phone-${link.id}`)}><Play size={14} />{t.startPhone}</button><button className="table-action" disabled={Boolean(actionKey) || !link.session} onClick={() => window.confirm(t.confirmStop) && void runAction({ action: "stop-bot", id: link.id }, `stop-${link.id}`)}><WifiOff size={14} />{t.stop}</button><button className="table-action admin-danger" disabled={Boolean(actionKey)} onClick={() => window.confirm(t.confirmDeleteLink) && void runAction({ action: "delete-link", id: link.id }, `link-${link.id}`)}><Trash2 size={14} />{t.deleteLink}</button></div></td></tr>; })}</tbody></table>{!data?.links.length && <div className="admin-empty">{t.none}</div>}</div>
    </section>

    <section className="admin-card admin-section"><div className="admin-section-title"><div><span className="admin-icon"><Activity size={18} /></span><div><h2>{t.appSessionList}</h2><p>{data?.sessions.length ?? 0} · {t.sessions}</p></div></div></div>
      <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>{t.name}</th><th>{t.email}</th><th>{t.tokenLabel}</th><th>{t.created}</th><th>{t.expires}</th></tr></thead><tbody>{data?.sessions.map((session, index) => <tr key={`${session.userId}-${session.tokenLabel}-${index}`}><td>{session.name}<small>#{session.userId}</small></td><td dir="ltr">{session.email}</td><td dir="ltr">{session.tokenLabel}…</td><td>{date(session.createdAt, locale)}</td><td>{date(session.expiresAt, locale)}</td></tr>)}</tbody></table>{!data?.sessions.length && <div className="admin-empty">{t.none}</div>}</div>
    </section>
    <div className="admin-footnote"><ShieldCheck size={15} />{t.secureNote}</div>
  </div>;
}
