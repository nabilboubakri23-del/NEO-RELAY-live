import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { trpc } from "@/lib/trpc";
const AdminPanel = lazy(() => import("./AdminPanel"));
const StorageManager = lazy(() => import("./StorageManager"));
import AuthCard from "./AuthCard";
import {
  Activity, Archive, ArrowDownLeft, ArrowDownToLine, ArrowUpRight, BarChart3,
  Bell, Bot, Check, ChevronDown, CircleHelp, Clock3, Command, Database,
  Globe2, HardDrive, Home, Languages, LayoutDashboard, Link2, LoaderCircle,
  LogOut, Menu, Moon, Plus, QrCode, RefreshCw, Search, Settings, ShieldCheck,
  Smartphone, Sparkles, Sun, Trash2, Wifi, WifiOff, X
} from "lucide-react";
import "../relay.css";

type User = { id: number; email: string; name: string; isAdmin?: boolean };
type PublicConfig = { googleEnabled: boolean; emailEnabled: boolean; botConfigured: boolean };
type Session = { state: string; method: string | null; expiresAt: string | null; qrDataUrl: string | null; pairingCode: string | null; message: string | null } | null;
type LinkItem = { id: number; provider: string; number: string; label: string | null; linkStatus: "active" | "pending"; session: Session };
type Locale = "ar" | "en";
type Page = "overview" | "sessions" | "activity" | "bots" | "analytics" | "database" | "trash" | "settings" | "help" | "admin";
type Copy = { [K in keyof typeof COPY.ar]: string };

const orb = "/neo-relay-orb.webp";
const COPY = {
  ar: {
    brandLine: "مساحة اتصالات مستقلة", more: "المزيد", manage: "الإدارة", system: "النظام",
    overview: "نظرة عامة", sessions: "الجلسات", activity: "النشاط", bots: "البوتات الفرعية", admin: "لوحة الإدارة",
    databaseTitle: "إدارة قواعد البيانات", trashTitle: "سلة المحذوفات",
    analytics: "التحليلات", settings: "الإعدادات", help: "المساعدة", workspace: "مساحة العمل",
    integrations: "الخدمات", whatsapp: "WhatsApp", telegramSoon: "Telegram · قريباً",
    safeSpace: "اتصالاتك تحت سيطرتك", safeSpaceText: "إدارة واضحة لجلساتك واتصالاتك من مكان واحد.",
    signOut: "تسجيل الخروج", greeting: "مرحباً", overviewIntro: "هذه نظرة سريعة على حالة اتصالاتك.",
    addBot: "إضافة بوت جديد", addSubBot: "ربط بوت فرعي", search: "ابحث بالاسم أو الرقم...",
    totalBots: "كل البوتات", connected: "متصل الآن", sessionLimit: "الحد لكل جلسة", isolation: "حالة العزل",
    centralManagement: "إدارة مركزية", liveConnection: "اتصال حي", expiresAutomatically: "تنتهي تلقائياً",
    isolatedStorage: "مساحة منفصلة لكل مالك", active: "نشط", protected: "محمي", connections: "الاتصالات",
    yourBots: "بوتاتك الفرعية", manageBots: "إدارة البوتات", all: "الكل", online: "متصل", waiting: "قيد الربط",
    offline: "غير متصل", bot: "البوت", phone: "رقم الهاتف", status: "الحالة", method: "طريقة الربط",
    expiry: "انتهاء الجلسة", actions: "الإجراءات", stop: "إيقاف", noBots: "لا توجد بوتات مرتبطة بعد",
    noBotsText: "أنشئ أول جلسة WhatsApp مستقلة. ستظهر تفاصيل الاتصال هنا.",
    noResults: "لا توجد نتائج مطابقة", noResultsText: "جرّب البحث باسم البوت أو رقم الهاتف.",
    integrationTitle: "تكامل البوت يحتاج إلى إعداد", integrationText: "تعمل لوحة الحساب، لكن بدء جلسة WhatsApp يتطلب إعداد عنوان HTTPS ورمز API على خادم البوت.",
    quickActions: "إجراءات سريعة", quickAdd: "ربط اتصال جديد", quickSessions: "عرض الجلسات", quickSettings: "تخصيص المساحة",
    currentActivity: "الحالة الحالية للاتصالات", activityNote: "تعرض هذه الصفحة الحالة الحالية للجلسات. سجل الأحداث التاريخي غير متاح من واجهة الخادم الحالية.",
    currentState: "الحالة الآن", lastKnownState: "الحالة التي أبلغت بها الجلسة", sessionCount: "جلسة",
    analyticsIntro: "ملخص مبني على بيانات اتصالاتك الحالية فقط، دون تقدير نسب التشغيل أو بيانات غير متاحة.",
    distribution: "توزيع الاتصالات", total: "الإجمالي", connectionRate: "نسبة الاتصال الحالية",
    settingsIntro: "خصص طريقة عرض لوحة التحكم على هذا الجهاز.",
    appearance: "المظهر", darkMode: "الوضع الداكن", darkModeDesc: "ألوان داكنة مريحة للعمل في الإضاءة المنخفضة.",
    compactMode: "الوضع المضغوط", compactModeDesc: "تقليل المسافات لعرض مزيد من المعلومات.",
    sidebarMode: "طي القائمة الجانبية", sidebarModeDesc: "إتاحة مساحة أكبر للمحتوى على الشاشات الكبيرة.",
    language: "اللغة", languageDesc: "اختر لغة واجهة لوحة التحكم.", arabic: "العربية", english: "English",
    savedLocally: "تُحفظ هذه التفضيلات محلياً على هذا الجهاز.", settingsNotice: "لا تؤثر هذه التفضيلات على جلسات WhatsApp أو بيانات الحساب.",
    helpIntro: "إرشادات سريعة لاستخدام NEO RELAY.", connectGuide: "ربط بوت فرعي", qrGuide: "باستخدام QR", phoneGuide: "باستخدام رقم الهاتف",
    qrGuideText: "اختر إضافة بوت جديد، ثم QR، وبعد ظهور الرمز امسحه من الأجهزة المرتبطة في تطبيق WhatsApp.",
    phoneGuideText: "اختر طريقة رقم الهاتف، أدخل الرقم مع رمز الدولة، ثم أدخل رمز الإقران في WhatsApp عند ظهوره.",
    sessionGuide: "مدة الجلسة", sessionGuideText: "الحد المعروض للجلسة أربع ساعات. راقب وقت الانتهاء من بطاقة الاتصال.",
    securityGuide: "الخصوصية والعزل", securityGuideText: "تعرض اللوحة حالة الجلسة ومعلومات الربط المتاحة من الخادم. لا تشارك رموز الإقران أو رموز QR مع الآخرين.",
    notifications: "التنبيهات", noNotifications: "لا توجد تنبيهات جديدة", notificationNote: "لا يوفر الخادم حالياً سجل تنبيهات منفصلاً.",
    close: "إغلاق", cancel: "إلغاء", continue: "متابعة الربط", connectingNow: "جارٍ بدء الربط...",
    connectionRequestSent: "وصل طلب الربط إلى خادم البوت.", waitingForPairing: "ننتظر رمز الربط من خادم البوت...", readyToLink: "بيانات الربط جاهزة",
    keepConnectionOpen: "اترك هذه النافذة مفتوحة؛ يتم تحديث الحالة تلقائياً.", linkFailed: "تعذر بدء ربط WhatsApp.", sessionEnded: "انتهت محاولة الربط أو أُوقفت.",
    statusUnavailable: "تعذر تحديث حالة الجلسة الآن. أعد فتح هذه النافذة بعد لحظات.", addAnotherBot: "إضافة بوت آخر", retryLinking: "إعادة المحاولة",
    newConnection: "اتصال جديد", addWhatsapp: "أضف بوت WhatsApp", numberWithCode: "أدخل الرقم كاملاً مع رمز الدولة.",
    qrMethod: "رمز QR", phoneMethod: "رقم الهاتف", scanWhatsapp: "امسح عبر WhatsApp", oneTimeCode: "رمز إقران لمرة واحدة",
    maxFourHours: "مدة الجلسة القصوى أربع ساعات", temporaryCode: "رمز الربط المؤقت",
    scanLinkedDevices: "امسح الرمز من الأجهزة المرتبطة في WhatsApp", sessionEnds: "ينتهي",
    durationFourHours: "المدة 4 ساعات", owner: "مالك", searchLabel: "البحث عن بوت", clearSearch: "مسح البحث",
    loginTitle: "عد إلى مساحة عملك", registerTitle: "ابدأ مساحة عملك",
    loginSubtitle: "سجّل الدخول بحساب Google أو ببريدك.", registerSubtitle: "أنشئ حسابك لإدارة اتصالاتك المستقلة.",
    platform: "منصة إدارة الاتصالات", fullName: "الاسم الكامل", yourName: "اسمك", email: "البريد الإلكتروني",
    password: "كلمة المرور", passwordMin: "12 حرفاً على الأقل", login: "تسجيل الدخول", register: "إنشاء الحساب",
    newUser: "مستخدم جديد؟", existingUser: "لديك حساب بالفعل؟", createAccount: "أنشئ حساباً",
    returnLogin: "سجّل الدخول", googleContinue: "المتابعة باستخدام Google", googleDisabled: "Google غير مهيّأ بعد",
    orEmail: "أو باستخدام البريد الإلكتروني", secureNote: "كلمات المرور مشفّرة · جلسات آمنة",
    privacyFooter: "خصوصيتك أولاً", loading: "جارٍ تهيئة المساحة...", loginError: "تعذّر تسجيل الدخول",
    googleError: "تعذر إكمال تسجيل Google. تحقق من إعداد OAuth ثم حاول مجدداً.",
    googleSetupError: "تسجيل Google غير مهيّأ بعد.",
    genericError: "حدث خطأ. حاول مرة أخرى.", connect: "ربط", botStopped: "تم إرسال طلب إيقاف الجلسة.",
    connectedStatus: "متصل", connectingStatus: "قيد الربط", pendingStatus: "بانتظار الربط", offlineStatus: "غير متصل",
    today: "اليوم", noData: "لا توجد بيانات كافية بعد.", overviewSubtitle: "مركز التحكم في اتصالاتك المستقلة.",
    notificationsButton: "فتح التنبيهات", openMenu: "فتح القائمة", collapseSidebar: "طي القائمة الجانبية",
    desktopHint: "مصمم للشاشات الكبيرة والهاتف", statusHint: "تحديث تلقائي لحالة الاتصال"
  },
  en: {
    brandLine: "Private connection workspace", more: "More", manage: "Manage", system: "System",
    overview: "Overview", sessions: "Sessions", activity: "Activity", bots: "Sub-bots", admin: "Admin panel",
    databaseTitle: "Database Management", trashTitle: "Trash",
    analytics: "Analytics", settings: "Settings", help: "Help", workspace: "Workspace",
    integrations: "Integrations", whatsapp: "WhatsApp", telegramSoon: "Telegram · Soon",
    safeSpace: "Your connections, under control", safeSpaceText: "A clear workspace for managing sessions and connections in one place.",
    signOut: "Sign out", greeting: "Welcome", overviewIntro: "Here is a quick view of your connection status.",
    addBot: "Add new bot", addSubBot: "Connect a sub-bot", search: "Search by name or number...",
    totalBots: "Total bots", connected: "Connected now", sessionLimit: "Session limit", isolation: "Isolation",
    centralManagement: "Central management", liveConnection: "Live connection", expiresAutomatically: "Expires automatically",
    isolatedStorage: "Separate storage per owner", active: "Active", protected: "Protected", connections: "Connections",
    yourBots: "Your sub-bots", manageBots: "Manage bots", all: "All", online: "Connected", waiting: "Connecting",
    offline: "Offline", bot: "Bot", phone: "Phone number", status: "Status", method: "Method",
    expiry: "Session expiry", actions: "Actions", stop: "Stop", noBots: "No bots connected yet",
    noBotsText: "Create your first isolated WhatsApp session. Connection details will appear here.",
    noResults: "No matching results", noResultsText: "Try searching by bot name or phone number.",
    integrationTitle: "Bot integration needs setup", integrationText: "Your account dashboard is available, but starting WhatsApp sessions requires an HTTPS endpoint and API token on your bot server.",
    quickActions: "Quick actions", quickAdd: "Connect a new session", quickSessions: "View sessions", quickSettings: "Customize workspace",
    currentActivity: "Current connection state", activityNote: "This page shows the current state of sessions. A historical event log is not exposed by the current server API.",
    currentState: "Current state", lastKnownState: "State reported by the session", sessionCount: "sessions",
    analyticsIntro: "A summary based only on your current connection data, without estimated uptime or unavailable metrics.",
    distribution: "Connection distribution", total: "Total", connectionRate: "Current connection rate",
    settingsIntro: "Customize how the dashboard appears on this device.",
    appearance: "Appearance", darkMode: "Dark mode", darkModeDesc: "A darker palette for low-light environments.",
    compactMode: "Compact density", compactModeDesc: "Reduce spacing to fit more information.",
    sidebarMode: "Collapse sidebar", sidebarModeDesc: "Give content more room on larger screens.",
    language: "Language", languageDesc: "Choose your dashboard language.", arabic: "العربية", english: "English",
    savedLocally: "These preferences are saved locally on this device.", settingsNotice: "These preferences do not change WhatsApp sessions or account data.",
    helpIntro: "Quick guidance for using NEO RELAY.", connectGuide: "Connect a sub-bot", qrGuide: "Using QR", phoneGuide: "Using phone number",
    qrGuideText: "Choose Add new bot, select QR, then scan the displayed code from Linked Devices in WhatsApp.",
    phoneGuideText: "Choose the phone method, enter the number with country code, then enter the pairing code in WhatsApp when it appears.",
    sessionGuide: "Session duration", sessionGuideText: "The displayed session limit is four hours. Check the expiry time on each connection card.",
    securityGuide: "Privacy and isolation", securityGuideText: "The dashboard displays session status and connection details provided by the server. Do not share pairing codes or QR codes.",
    notifications: "Notifications", noNotifications: "No new notifications", notificationNote: "The server does not currently expose a separate notification history.",
    close: "Close", cancel: "Cancel", continue: "Continue linking", connectingNow: "Starting connection...",
    connectionRequestSent: "The bot server accepted the link request.", waitingForPairing: "Waiting for the bot server to provide a pairing code...", readyToLink: "Connection details are ready",
    keepConnectionOpen: "Keep this window open; the session status refreshes automatically.", linkFailed: "WhatsApp linking could not be completed.", sessionEnded: "The linking attempt ended or was stopped.",
    statusUnavailable: "The session status could not be refreshed. Reopen this window in a moment.", addAnotherBot: "Add another bot", retryLinking: "Try again",
    newConnection: "New connection", addWhatsapp: "Add WhatsApp bot", numberWithCode: "Enter the full number, including country code.",
    qrMethod: "QR code", phoneMethod: "Phone number", scanWhatsapp: "Scan with WhatsApp", oneTimeCode: "One-time pairing code",
    maxFourHours: "Maximum session duration: four hours", temporaryCode: "Temporary pairing code",
    scanLinkedDevices: "Scan from Linked Devices in WhatsApp", sessionEnds: "Expires",
    durationFourHours: "4-hour duration", owner: "Owner", searchLabel: "Search bots", clearSearch: "Clear search",
    loginTitle: "Welcome back", registerTitle: "Create your workspace",
    loginSubtitle: "Sign in with Google or your email.", registerSubtitle: "Create an account to manage your independent connections.",
    platform: "Connection management platform", fullName: "Full name", yourName: "Your name", email: "Email address",
    password: "Password", passwordMin: "At least 12 characters", login: "Sign in", register: "Create account",
    newUser: "New here?", existingUser: "Already have an account?", createAccount: "Create an account",
    returnLogin: "Sign in", googleContinue: "Continue with Google", googleDisabled: "Google is not configured",
    orEmail: "Or continue with email", secureNote: "Encrypted passwords · Secure sessions",
    privacyFooter: "Privacy first", loading: "Preparing your workspace...", loginError: "Unable to sign in",
    googleError: "Google sign-in could not be completed. Check OAuth configuration and try again.",
    googleSetupError: "Google sign-in is not configured yet.",
    genericError: "Something went wrong. Please try again.", connect: "Connect", botStopped: "A request to stop the session was sent.",
    connectedStatus: "Connected", connectingStatus: "Connecting", pendingStatus: "Pending link", offlineStatus: "Offline",
    today: "Today", noData: "Not enough data yet.", overviewSubtitle: "Control center for your independent connections.",
    notificationsButton: "Open notifications", openMenu: "Open menu", collapseSidebar: "Collapse sidebar",
    desktopHint: "Designed for desktop and mobile", statusHint: "Connection status refreshes automatically"
  }
} as const;

function Brand() {
  return <div className="brand"><img className="brand-mark" src="/neo-relay-profile.webp" alt="NEO RELAY" /><span className="brand-word">NEO <b>RELAY</b></span></div>;
}
function GoogleIcon() {
  return <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.1v5h6.7c3.9-3.6 6-8.8 6-14.8z"/><path fill="#34A853" d="M24 44c5.5 0 10.2-1.8 13.6-4.8l-6.7-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.7v5.1A20 20 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.6 27.8a12 12 0 0 1 0-7.6v-5.1H5.7a20 20 0 0 0 0 17.8l6.9-5.1z"/><path fill="#EA4335" d="M24 11.8c3 0 5.7 1 7.8 3l5.9-5.9C34.2 5.7 29.5 4 24 4A20 20 0 0 0 5.7 15.1l6.9 5.1C14.2 15.4 18.7 11.8 24 11.8z"/></svg>;
}
function StatCard({ icon, label, value, note, accent }: { icon: ReactNode; label: string; value: string; note: string; accent?: boolean }) {
  return <article className="stat-card"><span className="stat-icon">{icon}</span><span className="stat-label">{label}</span><strong>{value}</strong><span className={accent ? "stat-note positive" : "stat-note"}>{accent && <Check size={13} />} {note}</span></article>;
}
function pageTitle(page: Page, t: Copy) {
  return ({ overview: t.overview, sessions: t.sessions, activity: t.activity, bots: t.bots, analytics: t.analytics, database: t.databaseTitle, trash: t.trashTitle, settings: t.settings, help: t.help, admin: t.admin })[page];
}

export default function Relay() {
  const [user, setUser] = useState<User | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [connectionBotId, setConnectionBotId] = useState<number | null>(null);
  const [phone, setPhone] = useState("");
  const [method, setMethod] = useState<"qr" | "phone">("qr");
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem("neo-relay-theme") !== "light");
  const [compactMode, setCompactMode] = useState(() => localStorage.getItem("neo-relay-compact") === "true");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem("neo-relay-sidebar") === "collapsed");
  const [locale, setLocale] = useState<Locale>(() => localStorage.getItem("neo-relay-language") === "ar" ? "ar" : "en");
  const [page, setPage] = useState<Page>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "connected" | "connecting" | "offline">("all");
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const utils = trpc.useUtils();
  const list = trpc.subbots.list.useQuery(undefined, { enabled: Boolean(user), refetchInterval: 7000 });
  const connection = trpc.subbots.status.useQuery({ id: connectionBotId ?? 0 }, {
    enabled: connectionBotId !== null && showAdd,
    refetchInterval: connectionBotId !== null && showAdd ? 2500 : false,
  });
  const start = trpc.subbots.start.useMutation({
    onSuccess: result => {
      setConnectionBotId(result.id);
      setError("");
      void utils.subbots.list.invalidate();
      void utils.subbots.status.invalidate({ id: result.id });
    },
    onError: e => setError(e.message)
  });
  const stop = trpc.subbots.stop.useMutation({
    onSuccess: () => utils.subbots.list.invalidate(),
    onError: e => setError(e.message)
  });
  const t = COPY[locale];
  const bots = (list.data ?? []) as LinkItem[];
  const connectionSession = connection.data?.session ?? null;
  const connectedBots = useMemo(() => bots.filter(b => b.session?.state === "connected"), [bots]);
  const pendingBots = useMemo(() => bots.filter(b => b.session ? b.session.state !== "connected" : b.linkStatus === "pending"), [bots]);
  const offlineBots = useMemo(() => bots.filter(b => !b.session && b.linkStatus !== "pending"), [bots]);
  const filteredBots = useMemo(() => bots.filter(b => {
    const matchesText = (String(b.label || "") + " " + String(b.number || "")).toLowerCase().includes(searchQuery.toLowerCase());
    const state = b.session?.state === "connected" ? "connected" : b.session || b.linkStatus === "pending" ? "connecting" : "offline";
    return matchesText && (statusFilter === "all" || statusFilter === state);
  }), [bots, searchQuery, statusFilter]);

  useEffect(() => {
    fetch("/api/auth/config", { cache: "no-store" }).then(r => r.json()).then(setPublicConfig).catch(() => setPublicConfig({ googleEnabled: false, emailEnabled: false, botConfigured: false }));
    fetch("/api/auth/me", { credentials: "include", cache: "no-store" }).then(r => r.json()).then(d => setUser(d.user)).catch(() => {}).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!user) return;
    const timer = setInterval(() => utils.subbots.list.invalidate(), 6000);
    return () => clearInterval(timer);
  }, [user, utils]);
  useEffect(() => { localStorage.setItem("neo-relay-theme", darkMode ? "dark" : "light"); }, [darkMode]);
  useEffect(() => { localStorage.setItem("neo-relay-compact", String(compactMode)); }, [compactMode]);
  useEffect(() => { localStorage.setItem("neo-relay-sidebar", sidebarCollapsed ? "collapsed" : "expanded"); }, [sidebarCollapsed]);
  useEffect(() => {
    localStorage.setItem("neo-relay-language", locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  async function logout() {
    try { await fetch("/api/auth/logout", { method: "POST", credentials: "include" }); }
    finally { setUser(null); setPage("overview"); }
  }
  function navigate(next: Page) {
    setPage(next);
    setShowMobileMenu(false);
    setShowNotifications(false);
  }
  function openAdd() {
    setShowAdd(true);
    setError("");
  }
  function closeAdd() {
    setShowAdd(false);
    setError("");
  }
  function statusLabel(bot: LinkItem) {
    if (bot.session?.state === "connected") return t.connectedStatus;
    if (bot.session) return t.connectingStatus;
    if (bot.linkStatus === "pending") return t.pendingStatus;
    return t.offlineStatus;
  }
  function statusKind(bot: LinkItem) {
    if (bot.session?.state === "connected") return "connected";
    if (bot.session || bot.linkStatus === "pending") return "connecting";
    return "offline";
  }
  function renderTable(items: LinkItem[], compact = false) {
    if (!items.length) {
      const hasFilter = Boolean(searchQuery) || statusFilter !== "all";
      return <div className="empty-state"><div className="empty-icon"><Bot size={21} /></div><h3>{hasFilter ? t.noResults : t.noBots}</h3><p>{hasFilter ? t.noResultsText : t.noBotsText}</p>{!hasFilter && <button className="primary-button" onClick={openAdd}><Plus size={16} />{t.addBot}</button>}</div>;
    }
    return <div className="table-wrap"><table className={compact ? "bot-table compact-table" : "bot-table"}><thead><tr><th>{t.bot}</th><th>{t.phone}</th><th>{t.status}</th><th>{t.method}</th><th>{t.expiry}</th><th>{t.actions}</th></tr></thead><tbody>
      {items.map(bot => <tr key={bot.id}>
        <td><span className="table-bot"><span className="table-bot-icon"><Smartphone size={16} /></span><span><b>{bot.label || t.whatsapp + " " + t.bot}</b><small>ID · {bot.id}</small></span></span></td>
        <td><span className="phone-value" dir="ltr">{bot.number}</span></td>
        <td><span className={"status-pill " + statusKind(bot)}><i />{statusLabel(bot)}</span></td>
        <td>{bot.session?.method || (bot.session ? "—" : "—")}</td>
        <td>{bot.session?.expiresAt ? new Date(bot.session.expiresAt).toLocaleTimeString(locale === "ar" ? "ar" : "en", { hour: "2-digit", minute: "2-digit" }) : t.durationFourHours}</td>
        <td><button className="table-action" onClick={() => stop.mutate({ id: bot.id })} disabled={stop.isPending || !bot.session} aria-label={t.stop}><X size={15} />{t.stop}</button></td>
      </tr>)}
    </tbody></table></div>;
  }

  const navItems: { id: Page; label: string; icon: React.ReactNode; group: "main" | "manage" | "system" }[] = [
    { id: "overview", label: t.overview, icon: <LayoutDashboard size={18} />, group: "main" },
    { id: "sessions", label: t.sessions, icon: <Link2 size={18} />, group: "main" },
    { id: "activity", label: t.activity, icon: <Activity size={18} />, group: "main" },
    { id: "bots", label: t.bots, icon: <Bot size={18} />, group: "manage" },
    { id: "analytics", label: t.analytics, icon: <BarChart3 size={18} />, group: "manage" },
    { id: "database", label: t.databaseTitle, icon: <Database size={18} />, group: "manage" },
    { id: "trash", label: t.trashTitle, icon: <Trash2 size={18} />, group: "manage" },
    { id: "settings", label: t.settings, icon: <Settings size={18} />, group: "system" },
    ...(user?.isAdmin ? [{ id: "admin" as const, label: t.admin, icon: <ShieldCheck size={18} />, group: "system" as const }] : []),
    { id: "help", label: t.help, icon: <CircleHelp size={18} />, group: "system" }
  ];
  const renderNav = () => <>{(["main", "manage", "system"] as const).map(group => <div className="nav-group" key={group}>
    <span className="nav-label">{group === "main" ? t.workspace : group === "manage" ? t.manage : t.system}</span>
    {navItems.filter(item => item.group === group).map(item => <button key={item.id} className={"nav-item " + (page === item.id ? "active" : "")} onClick={() => navigate(item.id)}>{item.icon}<span>{item.label}</span>{page === item.id && <i className="nav-current" />}</button>)}
  </div>)}</>;

  if (loading) return <div className="relay-loading"><img className="brand-mark" src="/neo-relay-profile.webp" alt="NEO RELAY" />{t.loading}</div>;
  if (!user) return <main className={"auth-shell " + (darkMode ? "theme-dark" : "")} dir={locale === "ar" ? "rtl" : "ltr"}>
    <section className="auth-art"><div className="auth-top"><Brand /><span className="art-caption">PRIVATE RELAY NETWORK <i /></span></div><img className="orb-art" src={orb} alt="Emerald glass orb" /><div className="art-copy"><span className="eyebrow">{t.safeSpace}</span><h1>{locale === "ar" ? <>كل بوتٍ فرعي،<br />عالمه الخاص.</> : <>Every sub-bot,<br />its own world.</>}</h1><p>{t.safeSpaceText}</p></div><div className="art-foot"><span>01 / PRIVATE BY DESIGN</span><span>NEO SYSTEMS · 2026</span></div></section>
    <section className="auth-panel"><div className="auth-mobile-brand"><Brand /><button className="language-quick" onClick={() => setLocale(locale === "ar" ? "en" : "ar")}><Languages size={15} />{locale === "ar" ? "English" : "العربية"}</button></div><AuthCard locale={locale} googleEnabled={Boolean(publicConfig?.googleEnabled)} emailEnabled={Boolean(publicConfig?.emailEnabled)} googleIcon={<GoogleIcon />} onSignedIn={(signedIn) => { history.replaceState(null, "", "/"); setUser(signedIn); }} /><div className="auth-bottom">© NEO RELAY <span>·</span> {t.privacyFooter}</div></section>
  </main>;

  const pct = (n: number) => bots.length ? Math.round((n / bots.length) * 100) : 0;
  const pageHeading = pageTitle(page, t);

  return <div className={"app-shell " + (darkMode ? "theme-dark " : "") + (compactMode ? "compact-mode " : "") + (sidebarCollapsed ? "sidebar-collapsed" : "")} dir={locale === "ar" ? "rtl" : "ltr"}>
    <aside className="sidebar">
      <div className="sidebar-brand-row"><Brand /><button className="sidebar-toggle" onClick={() => setSidebarCollapsed(v => !v)} aria-label={t.collapseSidebar}><Menu size={17} /></button></div>
      <div className="workspace-switch"><img className="workspace-avatar" src="/neo-relay-profile.webp" alt="NEO RELAY" /><span><b>{user.name || "NEO RELAY"}</b><small>{t.brandLine}</small></span><ChevronDown size={15} /></div>
      {renderNav()}
      <div className="sidebar-bottom">
        <div className="help-card"><Sparkles size={16} /><b>{t.safeSpace}</b><p>{t.safeSpaceText}</p></div>
        <button className="user-card" onClick={logout}><img className="user-avatar" src="/neo-relay-profile.webp" alt="NEO RELAY" /><span><b>{user.name}</b><small>{user.email}</small></span><LogOut size={16} /></button>
      </div>
    </aside>

    {showMobileMenu && <div className="drawer-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setShowMobileMenu(false); }}><aside className="mobile-drawer"><div className="drawer-head"><Brand /><button className="icon-button" onClick={() => setShowMobileMenu(false)}><X size={18} /></button></div><div className="workspace-switch"><img className="workspace-avatar" src="/neo-relay-profile.webp" alt="NEO RELAY" /><span><b>{user.name}</b><small>{t.brandLine}</small></span></div>{renderNav()}<button className="user-card drawer-user" onClick={logout}><img className="user-avatar" src="/neo-relay-profile.webp" alt="NEO RELAY" /><span><b>{user.name}</b><small>{user.email}</small></span><LogOut size={16} /></button></aside></div>}

    <main className="main-area">
      <header className="topbar">
        <div className="topbar-start"><button className="mobile-menu-button icon-button" onClick={() => setShowMobileMenu(true)} aria-label={t.openMenu}><Menu size={19} /></button><div className="breadcrumb">{t.workspace}<span>/</span><b>{pageHeading}</b></div></div>
        <div className="topbar-actions">
          <label className="global-search"><Search size={16} /><input ref={searchRef} aria-label={t.searchLabel} placeholder={t.search} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} /><kbd>⌘ K</kbd></label>
          <button className="icon-button notification-button" onClick={() => setShowNotifications(v => !v)} aria-label={t.notificationsButton}><Bell size={18} /></button>
          <button className="primary-button top-add-button" onClick={openAdd}><Plus size={16} />{t.addBot}</button>
        </div>
      </header>

      {showNotifications && <div className="notification-popover"><div className="popover-head"><b>{t.notifications}</b><button className="icon-button" onClick={() => setShowNotifications(false)}><X size={15} /></button></div><div className="notification-empty"><Bell size={20} /><b>{t.noNotifications}</b><p>{t.notificationNote}</p></div></div>}
      {!publicConfig?.botConfigured && <div className="integration-banner"><ShieldCheck size={19} /><div><b>{t.integrationTitle}</b><p>{t.integrationText}</p></div></div>}

      <div className="page-content">
        {page === "overview" && <>
          <div className="page-heading-row"><div><span className="eyebrow">{new Intl.DateTimeFormat(locale === "ar" ? "ar-MA" : "en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date())}</span><h1>{t.greeting}, {user.name?.split(" ")[0] || "there"}<span className="green-period">.</span></h1><p>{t.overviewIntro}</p></div><button className="primary-button page-add-button" onClick={openAdd}><Plus size={17} />{t.addSubBot}</button></div>
          <section className="stats-row">
            <StatCard icon={<Activity size={19} />} label={t.connected} value={String(connectedBots.length).padStart(2, "0")} note={t.liveConnection} accent />
            <StatCard icon={<Bot size={19} />} label={t.totalBots} value={String(bots.length).padStart(2, "0")} note={t.centralManagement} />
            <StatCard icon={<Clock3 size={19} />} label={t.sessionLimit} value="04:00" note={t.expiresAutomatically} />
            <StatCard icon={<ShieldCheck size={19} />} label={t.isolation} value={t.active} note={t.isolatedStorage} accent />
          </section>
          <section className="section-block">
            <div className="section-heading"><div><span className="eyebrow">{t.connections}</span><h2>{t.yourBots}</h2></div><button className="text-button" onClick={() => navigate("bots")}>{t.manageBots}<ArrowUpRight size={15} /></button></div>
            {list.isLoading ? <div className="loading-panel">{t.loading}</div> : renderTable(filteredBots.slice(0, 5), true)}
          </section>
          <section className="quick-actions"><div className="section-heading"><div><span className="eyebrow">NEO RELAY</span><h2>{t.quickActions}</h2></div></div><div className="quick-grid">
            <button onClick={openAdd}><span><Plus size={18} /></span><b>{t.quickAdd}</b><small>{t.addSubBot}</small></button>
            <button onClick={() => navigate("sessions")}><span><Link2 size={18} /></span><b>{t.quickSessions}</b><small>{t.sessions}</small></button>
            <button onClick={() => navigate("settings")}><span><Settings size={18} /></span><b>{t.quickSettings}</b><small>{t.settings}</small></button>
          </div></section>
        </>}

        {page === "sessions" && <><div className="page-heading-row"><div><span className="eyebrow">{t.connections}</span><h1>{t.sessions}</h1><p>{t.statusHint}</p></div><button className="primary-button page-add-button" onClick={openAdd}><Plus size={17} />{t.addBot}</button></div><div className="filter-row">{(["all", "connected", "connecting", "offline"] as const).map(filter => <button key={filter} className={statusFilter === filter ? "filter-chip selected" : "filter-chip"} onClick={() => setStatusFilter(filter)}>{filter === "all" ? t.all : filter === "connected" ? t.online : filter === "connecting" ? t.waiting : t.offline}<span>{filter === "all" ? bots.length : filter === "connected" ? connectedBots.length : filter === "connecting" ? pendingBots.length : offlineBots.length}</span></button>)}</div>{list.isLoading ? <div className="loading-panel">{t.loading}</div> : renderTable(filteredBots)}</>}

        {page === "bots" && <><div className="page-heading-row"><div><span className="eyebrow">{t.workspace}</span><h1>{t.bots}</h1><p>{t.overviewSubtitle}</p></div><button className="primary-button page-add-button" onClick={openAdd}><Plus size={17} />{t.addBot}</button></div><div className="bot-summary-strip"><span><Bot size={17} />{t.totalBots}<b>{bots.length}</b></span><span><Wifi size={17} />{t.connected}<b>{connectedBots.length}</b></span><span><WifiOff size={17} />{t.offline}<b>{offlineBots.length}</b></span></div>{list.isLoading ? <div className="loading-panel">{t.loading}</div> : renderTable(filteredBots)}</>}

        {page === "activity" && <><div className="page-heading-row"><div><span className="eyebrow">{t.connections}</span><h1>{t.activity}</h1><p>{t.currentActivity}</p></div><span className="live-indicator"><i />{t.statusHint}</span></div><div className="info-banner"><Activity size={18} /><p>{t.activityNote}</p></div><div className="activity-list">{bots.length ? bots.map(bot => <article className="activity-item" key={bot.id}><span className={"activity-dot " + statusKind(bot)}>{statusKind(bot) === "connected" ? <Wifi size={16} /> : <Clock3 size={16} />}</span><div><b>{bot.label || t.whatsapp + " " + t.bot}</b><p><span dir="ltr">{bot.number}</span> · {t.currentState}: <strong>{statusLabel(bot)}</strong></p></div><small>{bot.session?.expiresAt ? t.sessionEnds + " " + new Date(bot.session.expiresAt).toLocaleTimeString(locale === "ar" ? "ar" : "en", { hour: "2-digit", minute: "2-digit" }) : t.lastKnownState}</small></article>) : <div className="empty-state"><h3>{t.noBots}</h3><p>{t.noBotsText}</p></div>}</div></>}

        {page === "analytics" && <><div className="page-heading-row"><div><span className="eyebrow">NEO RELAY</span><h1>{t.analytics}</h1><p>{t.analyticsIntro}</p></div><span className="analytics-total"><b>{bots.length}</b>{t.total}</span></div><div className="stats-row analytics-stats"><StatCard icon={<Bot size={19} />} label={t.totalBots} value={String(bots.length).padStart(2, "0")} note={t.centralManagement} /><StatCard icon={<Wifi size={19} />} label={t.online} value={String(connectedBots.length).padStart(2, "0")} note={pct(connectedBots.length) + "%"} accent /><StatCard icon={<Clock3 size={19} />} label={t.waiting} value={String(pendingBots.length).padStart(2, "0")} note={pct(pendingBots.length) + "%"} /><StatCard icon={<WifiOff size={19} />} label={t.offline} value={String(offlineBots.length).padStart(2, "0")} note={pct(offlineBots.length) + "%"} /></div><section className="analytics-card"><div className="section-heading"><div><span className="eyebrow">{t.connections}</span><h2>{t.distribution}</h2></div><span className="analytics-total"><b>{bots.length}</b>{t.total}</span></div><div className="distribution-row"><div><span className="legend-dot connected" />{t.online}</div><b>{pct(connectedBots.length)}%</b><div className="distribution-track"><i className="connected" style={{ width: pct(connectedBots.length) + "%" }} /></div></div><div className="distribution-row"><div><span className="legend-dot connecting" />{t.waiting}</div><b>{pct(pendingBots.length)}%</b><div className="distribution-track"><i className="connecting" style={{ width: pct(pendingBots.length) + "%" }} /></div></div><div className="distribution-row"><div><span className="legend-dot offline" />{t.offline}</div><b>{pct(offlineBots.length)}%</b><div className="distribution-track"><i className="offline" style={{ width: pct(offlineBots.length) + "%" }} /></div></div><p className="analytics-footnote">{t.analyticsIntro}</p></section></>}

        {(page === "database" || page === "trash") && <Suspense fallback={null}><StorageManager mode={page} locale={locale} /></Suspense>}

        {page === "settings" && <><div className="page-heading-row"><div><span className="eyebrow">{t.workspace}</span><h1>{t.settings}</h1><p>{t.settingsIntro}</p></div><span className="settings-badge"><Settings size={16} />{t.savedLocally}</span></div><div className="settings-layout">
          <section className="settings-card"><div className="settings-card-title"><span className="settings-icon"><Sun size={18} /></span><div><h2>{t.appearance}</h2><p>{t.settingsIntro}</p></div></div><SettingRow icon={darkMode ? <Moon size={18} /> : <Sun size={18} />} title={t.darkMode} description={t.darkModeDesc} value={darkMode} onChange={() => setDarkMode(v => !v)} /><SettingRow icon={<Command size={18} />} title={t.compactMode} description={t.compactModeDesc} value={compactMode} onChange={() => setCompactMode(v => !v)} /><SettingRow icon={<Menu size={18} />} title={t.sidebarMode} description={t.sidebarModeDesc} value={sidebarCollapsed} onChange={() => setSidebarCollapsed(v => !v)} /></section>
          <section className="settings-card"><div className="settings-card-title"><span className="settings-icon"><Languages size={18} /></span><div><h2>{t.language}</h2><p>{t.languageDesc}</p></div></div><div className="language-options"><button className={locale === "ar" ? "language-option selected" : "language-option"} onClick={() => setLocale("ar")}><span>ع</span><b>{t.arabic}</b><small>RTL</small>{locale === "ar" && <Check size={16} />}</button><button className={locale === "en" ? "language-option selected" : "language-option"} onClick={() => setLocale("en")}><span>A</span><b>{t.english}</b><small>LTR</small>{locale === "en" && <Check size={16} />}</button></div><div className="settings-note"><Globe2 size={16} /><span>{t.savedLocally}</span></div></section>
        </div><div className="info-banner"><ShieldCheck size={18} /><p>{t.settingsNotice}</p></div></>}

        {page === "help" && <><div className="page-heading-row"><div><span className="eyebrow">NEO RELAY</span><h1>{t.help}</h1><p>{t.helpIntro}</p></div><CircleHelp size={28} className="help-heading-icon" /></div><div className="help-grid">
          <article className="help-card-light"><span className="help-step">01</span><span className="help-card-icon"><QrCode size={20} /></span><h2>{t.qrGuide}</h2><p>{t.qrGuideText}</p></article>
          <article className="help-card-light"><span className="help-step">02</span><span className="help-card-icon"><Smartphone size={20} /></span><h2>{t.phoneGuide}</h2><p>{t.phoneGuideText}</p></article>
          <article className="help-card-light"><span className="help-step">03</span><span className="help-card-icon"><Clock3 size={20} /></span><h2>{t.sessionGuide}</h2><p>{t.sessionGuideText}</p></article>
          <article className="help-card-light"><span className="help-step">04</span><span className="help-card-icon"><ShieldCheck size={20} /></span><h2>{t.securityGuide}</h2><p>{t.securityGuideText}</p></article>
        </div></>}
        {page === "admin" && user.isAdmin && <Suspense fallback={null}><AdminPanel locale={locale} /></Suspense>}
        <footer className="dashboard-footer"><span>NEO RELAY <i>·</i> {t.brandLine}</span><span>{t.desktopHint}</span></footer>
      </div>
    </main>

    <nav className="mobile-bottom-nav">
      <button className={page === "overview" ? "active" : ""} onClick={() => navigate("overview")}><Home size={18} /><span>{t.overview}</span></button>
      <button className={page === "sessions" ? "active" : ""} onClick={() => navigate("sessions")}><Link2 size={18} /><span>{t.sessions}</span></button>
      <button className={page === "bots" ? "active" : ""} onClick={() => navigate("bots")}><Bot size={18} /><span>{t.bots}</span></button>
      <button className={page === "settings" ? "active" : ""} onClick={() => navigate("settings")}><Settings size={18} /><span>{t.settings}</span></button>
      <button onClick={() => setShowMobileMenu(true)}><Menu size={18} /><span>{t.more}</span></button>
    </nav>

    {showAdd && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && connectionBotId === null) closeAdd(); }}>
      <section className="connect-modal" dir={locale === "ar" ? "rtl" : "ltr"}>
        <button className="modal-close" onClick={closeAdd} aria-label={t.close}><X size={18} /></button>
        {connectionBotId !== null ? <>
          <span className="eyebrow">{t.newConnection}</span>
          <h2>{t.connectionRequestSent}</h2>
          <p>{t.keepConnectionOpen}</p>
          {connection.isError && <div className="form-error">{t.statusUnavailable}</div>}
          <div className={`connection-result ${connectionSession?.state === "connected" ? "success" : ["failed", "stopped", "expired"].includes(connectionSession?.state ?? "") ? "error" : ""}`} role="status" aria-live="polite">
            {connectionSession?.state === "connected" ? <><Check size={18} /><b>{t.connectedStatus}</b></> : ["failed", "stopped", "expired"].includes(connectionSession?.state ?? "") ? <><WifiOff size={18} /><b>{connectionSession?.message || (connectionSession?.state === "failed" ? t.linkFailed : t.sessionEnded)}</b></> : <><LoaderCircle size={18} className="connection-spinner" /><b>{connectionSession?.state === "pairing" ? t.readyToLink : t.waitingForPairing}</b></>}
          </div>
          {connectionSession?.qrDataUrl && <div className="connection-qr"><img src={connectionSession.qrDataUrl} alt={t.qrMethod} /><p>{connectionSession.message || t.scanLinkedDevices}</p></div>}
          {connectionSession?.pairingCode && <div className="connection-pairing"><small>{t.temporaryCode}</small><b dir="ltr">{connectionSession.pairingCode}</b><p>{connectionSession.message || t.phoneGuideText}</p></div>}
          {connectionSession && ["connected", "failed", "stopped", "expired"].includes(connectionSession.state) && <div className="connection-actions"><button className="primary-button modal-submit" onClick={() => { setConnectionBotId(null); setPhone(""); setError(""); start.reset(); }}>{connectionSession.state === "connected" ? t.addAnotherBot : t.retryLinking}</button></div>}
          <button className="primary-button modal-submit connection-close" onClick={closeAdd}>{t.close}</button>
        </> : <>
          <span className="eyebrow">{t.newConnection}</span>
          <h2>{t.addWhatsapp}</h2>
          <p>{t.numberWithCode}</p>
          <label>{t.phone}<input dir="ltr" inputMode="tel" placeholder="212600000000" value={phone} onChange={e => setPhone(e.target.value.replace(/[^0-9+]/g, ""))} /></label>
          <div className="method-label">{t.method}</div>
          <div className="method-switch">
            <button className={method === "qr" ? "chosen" : ""} onClick={() => setMethod("qr")}><QrCode size={18} /><b>{t.qrMethod}</b><small>{t.scanWhatsapp}</small></button>
            <button className={method === "phone" ? "chosen" : ""} onClick={() => setMethod("phone")}><Smartphone size={18} /><b>{t.phoneMethod}</b><small>{t.oneTimeCode}</small></button>
          </div>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-note"><Clock3 size={15} />{t.maxFourHours}</div>
          <button className="primary-button modal-submit" disabled={start.isPending || phone.replace(/[^0-9]/g, "").length < 7} onClick={() => start.mutate({ ownerNumber: phone, method })}>{start.isPending ? t.connectingNow : t.continue}<ArrowDownLeft size={16} /></button>
        </>}
      </section>
    </div>}
  </div>;
}

function SettingRow({ icon, title, description, value, onChange }: { icon: React.ReactNode; title: string; description: string; value: boolean; onChange: () => void }) {
  return <div className="setting-row"><span className="setting-icon">{icon}</span><span className="setting-copy"><b>{title}</b><small>{description}</small></span><button className={"setting-switch " + (value ? "on" : "")} role="switch" aria-checked={value} onClick={onChange}><i /></button></div>;
}
