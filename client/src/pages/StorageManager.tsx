import { useMemo, useState } from "react";
import {
  Archive,
  ArrowDownToLine,
  Check,
  ChevronRight,
  Database,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import "./StorageManager.css";

type Props = { mode: "database" | "trash"; locale: "ar" | "en" };
type ConfirmAction = "trash" | "permanentlyDelete";
type Notice = { type: "success" | "error"; text: string };

const copy = {
  ar: {
    eyebrow: "NEO RELAY · التخزين",
    databaseTitle: "إدارة قواعد البيانات",
    databaseSubtitle: "راقب تهيئة التخزين المنفصل وحجمه لكل بوت فرعي.",
    trashTitle: "سلة المحذوفات",
    trashSubtitle: "استعد قواعد البيانات المحذوفة أو احذفها نهائياً.",
    databases: "قواعد البيانات",
    trash: "في السلة",
    documents: "الوثائق",
    encryptedStorage: "حجم ciphertext",
    search: "ابحث بالاسم أو الرقم أو اسم قاعدة البيانات…",
    searchTrash: "ابحث بالاسم أو الرقم…",
    refresh: "تحديث",
    bot: "البوت الفرعي",
    database: "قاعدة البيانات",
    status: "الحالة",
    updated: "آخر تحديث",
    size: "الحجم المشفّر",
    actions: "الإجراءات",
    deleted: "تاريخ النقل للسلة",
    lastConnected: "آخر اتصال",
    previousStatus: "الحالة السابقة",
    initialize: "تهيئة قاعدة البيانات",
    initializing: "جارٍ التهيئة…",
    moveToTrash: "نقل إلى السلة",
    restore: "استعادة",
    deleteForever: "حذف نهائي",
    ready: "مهيّأة",
    notReady: "غير مهيّأة",
    notConfigured: "يلزم إعداد TiDB",
    unavailable: "غير متاحة الآن",
    connected: "متصل",
    connecting: "قيد الاتصال",
    offline: "غير متصل",
    emptyDb: "لا توجد قواعد بيانات بعد",
    emptyDbText: "ستظهر هنا قواعد التخزين المنفصل المرتبطة بالبوتات الفرعية.",
    emptyTrash: "السلة فارغة",
    emptyTrashText: "لا توجد قواعد بيانات محذوفة حالياً.",
    loading: "جارٍ تحميل بيانات التخزين…",
    loadError: "تعذّر تحميل البيانات. تحقق من الاتصال ثم حاول مجدداً.",
    retry: "إعادة المحاولة",
    noResults: "لا توجد نتائج مطابقة",
    successInit: "تمت تهيئة قاعدة البيانات بنجاح.",
    successTrash: "تم نقل قاعدة البيانات إلى السلة.",
    successRestore: "تمت استعادة قاعدة البيانات.",
    successDelete: "تم حذف قاعدة البيانات نهائياً.",
    actionError: "تعذّر إكمال الإجراء. حاول مجدداً.",
    closeNotice: "إغلاق التنبيه",
    confirmTrashTitle: "نقل قاعدة البيانات إلى السلة؟",
    confirmTrashBody:
      "سيُنقل تخزين هذا البوت إلى سلة المحذوفات. يمكنك استعادته لاحقاً.",
    confirmDeleteTitle: "حذف قاعدة البيانات نهائياً؟",
    confirmDeleteBody:
      "هذا الإجراء دائم ولا يمكن التراجع عنه. سيُحذف سجل قاعدة البيانات من النظام.",
    confirmMove: "نقل إلى السلة",
    confirmDelete: "حذف نهائي",
    cancel: "إلغاء",
    safeNote:
      "تعرض هذه الصفحة حالة التهيئة، عدد الوثائق، وحجم البيانات المشفّرة فقط.",
    never: "—",
    countUnit: "وثيقة",
    fromTrash: "منذ",
  },
  en: {
    eyebrow: "NEO RELAY · STORAGE",
    databaseTitle: "Database manager",
    databaseSubtitle:
      "Monitor isolated storage initialization and ciphertext size for each sub-bot.",
    trashTitle: "Trash",
    trashSubtitle: "Restore removed databases or permanently delete them.",
    databases: "Databases",
    trash: "In trash",
    documents: "Documents",
    encryptedStorage: "Ciphertext size",
    search: "Search by name, number, or database…",
    searchTrash: "Search by name or number…",
    refresh: "Refresh",
    bot: "Sub-bot",
    database: "Database",
    status: "Status",
    updated: "Last updated",
    size: "Encrypted size",
    actions: "Actions",
    deleted: "Moved to trash",
    lastConnected: "Last connected",
    previousStatus: "Previous status",
    initialize: "Initialize database",
    initializing: "Initializing…",
    moveToTrash: "Move to trash",
    restore: "Restore",
    deleteForever: "Delete forever",
    ready: "Initialized",
    notReady: "Not initialized",
    notConfigured: "TiDB setup required",
    unavailable: "Temporarily unavailable",
    connected: "Connected",
    connecting: "Connecting",
    offline: "Offline",
    emptyDb: "No databases yet",
    emptyDbText: "Isolated storage for your sub-bots will appear here.",
    emptyTrash: "Trash is empty",
    emptyTrashText: "There are no deleted databases right now.",
    loading: "Loading storage data…",
    loadError:
      "Could not load storage data. Check your connection and try again.",
    retry: "Try again",
    noResults: "No matching results",
    successInit: "Database initialized successfully.",
    successTrash: "Database moved to trash.",
    successRestore: "Database restored.",
    successDelete: "Database permanently deleted.",
    actionError: "Could not complete the action. Please try again.",
    closeNotice: "Dismiss notification",
    confirmTrashTitle: "Move this database to trash?",
    confirmTrashBody:
      "This sub-bot's database will move to trash. You can restore it later.",
    confirmDeleteTitle: "Permanently delete this database?",
    confirmDeleteBody:
      "This action is permanent and cannot be undone. The database record will be removed from the system.",
    confirmMove: "Move to trash",
    confirmDelete: "Delete forever",
    cancel: "Cancel",
    safeNote:
      "Only initialization status, document count, and encrypted data size are shown here.",
    never: "—",
    countUnit: "documents",
    fromTrash: "since",
  },
} as const;

function formatBytes(bytes: number, locale: "ar" | "en") {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const amount = bytes / 1024 ** index;
  return `${new Intl.NumberFormat(locale === "ar" ? "ar" : "en", { maximumFractionDigits: amount < 10 ? 1 : 0 }).format(amount)} ${units[index]}`;
}

function formatDate(
  value: string | null | undefined,
  locale: "ar" | "en",
  fallback: string
) {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function StorageManager({ mode, locale }: Props) {
  const t = copy[locale];
  const isTrash = mode === "trash";
  const [searchText, setSearchText] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [confirm, setConfirm] = useState<{
    action: ConfirmAction;
    entry: { id: number; name: string; number: string };
  } | null>(null);
  const [busy, setBusy] = useState<{ id: number; action: string } | null>(null);

  const databaseQuery = trpc.subbots.databaseList.useQuery(undefined, {
    enabled: !isTrash,
    retry: 1,
  });
  const trashQuery = trpc.subbots.trashList.useQuery(undefined, {
    enabled: isTrash,
    retry: 1,
  });
  const utils = trpc.useUtils();
  const initMutation = trpc.subbots.databaseInitialize.useMutation();
  const trashMutation = trpc.subbots.trash.useMutation();
  const restoreMutation = trpc.subbots.restore.useMutation();
  const deleteMutation = trpc.subbots.permanentlyDelete.useMutation();

  const rows = isTrash
    ? (trashQuery.data ?? [])
    : (databaseQuery.data ?? []);
  const isLoading = isTrash ? trashQuery.isLoading : databaseQuery.isLoading;
  const isError = isTrash ? trashQuery.isError : databaseQuery.isError;
  const refetch = isTrash ? trashQuery.refetch : databaseQuery.refetch;
  const filteredRows = useMemo(() => {
    const term = searchText.trim().toLocaleLowerCase(locale);
    if (!term) return rows;
    return rows.filter(item =>
      [
        item.name,
        item.number,
        ...(isTrash ? [] : ["dbName" in item ? item.dbName : ""]),
      ].some(value => value.toLocaleLowerCase(locale).includes(term))
    );
  }, [isTrash, locale, rows, searchText]);

  const runAction = async (
    id: number,
    action: "initialize" | "trash" | "restore" | "permanentlyDelete"
  ) => {
    setBusy({ id, action });
    setNotice(null);
    try {
      if (action === "initialize") {
        await initMutation.mutateAsync({ id });
        setNotice({ type: "success", text: t.successInit });
      } else if (action === "trash") {
        await trashMutation.mutateAsync({ id });
        setNotice({ type: "success", text: t.successTrash });
      } else if (action === "restore") {
        await restoreMutation.mutateAsync({ id });
        setNotice({ type: "success", text: t.successRestore });
      } else {
        await deleteMutation.mutateAsync({ id });
        setNotice({ type: "success", text: t.successDelete });
      }
      await Promise.all([
        utils.subbots.databaseList.invalidate(),
        utils.subbots.trashList.invalidate(),
      ]);
      setConfirm(null);
    } catch {
      setNotice({ type: "error", text: t.actionError });
    } finally {
      setBusy(null);
    }
  };

  const confirmAction = () => {
    if (!confirm) return;
    void runAction(confirm.entry.id, confirm.action);
  };

  const connectedLabel = (status: string) => {
    const value = status.toLocaleLowerCase();
    if (["connected", "online", "متصل"].includes(value))
      return { text: t.connected, className: "connected" };
    if (["connecting", "pending", "قيد الربط", "قيد الاتصال"].includes(value))
      return { text: t.connecting, className: "connecting" };
    return { text: t.offline, className: "offline" };
  };

  const totalDocuments = rows.reduce(
    (sum, item) => sum + item.documentCount,
    0
  );
  const totalBytes = rows.reduce((sum, item) => sum + item.encryptedBytes, 0);
  const title = isTrash ? t.trashTitle : t.databaseTitle;
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && confirm && !busy) setConfirm(null);
  };

  return (
    <div
      className="storage-manager"
      dir={locale === "ar" ? "rtl" : "ltr"}
      lang={locale}
      onKeyDown={handleKeyDown}
    >
      <div className="storage-frame">
        <header className="storage-topline">
          <div className="storage-brand" aria-label="NEO RELAY">
            <span className="storage-brand-mark">
              <Database size={18} />
            </span>
            <span>
              NEO <b>RELAY</b>
            </span>
          </div>
          <div className="storage-crumb">
            <span>{t.eyebrow}</span>
            <ChevronRight size={14} />
            <strong>{title}</strong>
          </div>
        </header>

        <section className="storage-heading">
          <div>
            <span className="storage-eyebrow">{t.eyebrow}</span>
            <h1>{title}</h1>
            <p>{isTrash ? t.trashSubtitle : t.databaseSubtitle}</p>
          </div>
          <button
            className="storage-refresh"
            type="button"
            onClick={() => void refetch()}
            disabled={isLoading}
          >
            <RefreshCw size={15} className={isLoading ? "storage-spin" : ""} />
            {t.refresh}
          </button>
        </section>

        <section
          className="storage-stats"
          aria-label={isTrash ? t.trash : t.databases}
        >
          <article className="storage-stat">
            <span className="storage-stat-icon">
              <Database size={18} />
            </span>
            <div>
              <small>{isTrash ? t.trash : t.databases}</small>
              <strong>
                {new Intl.NumberFormat(locale).format(rows.length)}
              </strong>
            </div>
          </article>
          <article className="storage-stat">
            <span className="storage-stat-icon">
              <Archive size={18} />
            </span>
            <div>
              <small>{t.documents}</small>
              <strong>
                {new Intl.NumberFormat(locale).format(totalDocuments)}
              </strong>
            </div>
          </article>
          <article className="storage-stat">
            <span className="storage-stat-icon">
              <HardDrive size={18} />
            </span>
            <div>
              <small>{t.encryptedStorage}</small>
              <strong>{formatBytes(totalBytes, locale)}</strong>
            </div>
          </article>
        </section>

        {notice && (
          <div
            className={`storage-notice ${notice.type}`}
            role="status"
            aria-live="polite"
          >
            <span>
              {notice.type === "success" ? (
                <Check size={16} />
              ) : (
                <X size={16} />
              )}
              {notice.text}
            </span>
            <button
              type="button"
              aria-label={t.closeNotice}
              onClick={() => setNotice(null)}
            >
              <X size={15} />
            </button>
          </div>
        )}

        <section className="storage-panel">
          <div className="storage-panel-head">
            <div className="storage-panel-title">
              <span className="storage-panel-icon">
                {isTrash ? <Trash2 size={17} /> : <ShieldCheck size={17} />}
              </span>
              <div>
                <h2>{isTrash ? t.trash : t.databases}</h2>
                <p>{t.safeNote}</p>
              </div>
            </div>
            <label className="storage-search">
              <Search size={16} />
              <span className="storage-visually-hidden">
                {isTrash ? t.searchTrash : t.search}
              </span>
              <input
                value={searchText}
                onChange={event => setSearchText(event.target.value)}
                placeholder={isTrash ? t.searchTrash : t.search}
              />
            </label>
          </div>

          {isLoading ? (
            <div className="storage-state" role="status">
              <LoaderCircle size={22} className="storage-spin" />
              <span>{t.loading}</span>
            </div>
          ) : isError ? (
            <div className="storage-state storage-error" role="alert">
              <span>{t.loadError}</span>
              <button
                className="storage-button subtle"
                type="button"
                onClick={() => void refetch()}
              >
                <RefreshCw size={14} />
                {t.retry}
              </button>
            </div>
          ) : filteredRows.length === 0 ? (
            <div className="storage-state storage-empty">
              <span className="storage-empty-icon">
                {isTrash ? <Trash2 size={22} /> : <Database size={22} />}
              </span>
              <h3>
                {rows.length === 0
                  ? isTrash
                    ? t.emptyTrash
                    : t.emptyDb
                  : t.noResults}
              </h3>
              <p>
                {rows.length === 0
                  ? isTrash
                    ? t.emptyTrashText
                    : t.emptyDbText
                  : t.noResults}
              </p>
            </div>
          ) : (
            <div className="storage-table-wrap">
              <table className="storage-table">
                <thead>
                  <tr>
                    <th>{t.bot}</th>
                    {!isTrash && <th>{t.database}</th>}
                    <th>{isTrash ? t.previousStatus : t.status}</th>
                    {isTrash && <th>{t.deleted}</th>}
                    <th>{t.documents}</th>
                    <th>{t.size}</th>
                    {!isTrash && <th>{t.updated}</th>}
                    {isTrash && <th>{t.lastConnected}</th>}
                    <th>{t.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map(item => {
                    const archived = "deletedAt" in item ? item : null;
                    const database = "dbName" in item ? item : null;
                    const status = connectedLabel(
                      archived?.statusBeforeTrash ?? "offline"
                    );
                    const databaseStatus = !database?.configured
                      ? "not-ready"
                      : database.available
                        ? "ready"
                        : database.initialized
                          ? "unavailable"
                          : "not-ready";
                    const actionBusy = busy?.id === item.id;
                    return (
                      <tr key={item.id}>
                        <td>
                          <div className="storage-bot">
                            <span className="storage-bot-avatar">
                              <Database size={17} />
                            </span>
                            <span>
                              <b>{item.name}</b>
                              <small dir="ltr">{item.number}</small>
                            </span>
                          </div>
                        </td>
                        {!isTrash && (
                          <td>
                            <code className="storage-db-name" dir="ltr">
                              {database?.dbName}
                            </code>
                          </td>
                        )}
                        <td>
                          {isTrash ? (
                            <span
                              className={`storage-pill ${status.className}`}
                            >
                              <i />
                              {status.text}
                            </span>
                          ) : (
                            <span
                              className={`storage-pill ${databaseStatus}`}
                            >
                              <i />
                              {!database?.configured
                                ? t.notConfigured
                                : database.available
                                  ? t.ready
                                  : database.initialized
                                    ? t.unavailable
                                    : t.notReady}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="storage-count">
                            {new Intl.NumberFormat(locale).format(
                              item.documentCount
                            )}
                          </span>
                        </td>
                        <td>
                          <span className="storage-size">
                            {formatBytes(item.encryptedBytes, locale)}
                          </span>
                        </td>
                        {!isTrash && (
                          <td className="storage-date">
                            {formatDate(
                              database?.lastUpdatedAt ?? null,
                              locale,
                              t.never
                            )}
                          </td>
                        )}
                        {isTrash && (
                          <td className="storage-date">
                            {formatDate(archived?.deletedAt, locale, t.never)}
                          </td>
                        )}
                        {isTrash && (
                          <td className="storage-date">
                            {formatDate(archived?.lastConnectedAt, locale, t.never)}
                          </td>
                        )}
                        <td>
                          <div className="storage-actions">
                            {isTrash ? (
                              <>
                                <button
                                  className="storage-button restore"
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() =>
                                    void runAction(item.id, "restore")
                                  }
                                >
                                  <ArrowDownToLine size={14} />
                                  {t.restore}
                                </button>
                                <button
                                  className="storage-button danger"
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() =>
                                    setConfirm({
                                      action: "permanentlyDelete",
                                      entry: item,
                                    })
                                  }
                                >
                                  <Trash2 size={14} />
                                  {t.deleteForever}
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  className="storage-button subtle"
                                  type="button"
                                  disabled={
                                    Boolean(busy) ||
                                    !database?.configured ||
                                    Boolean(database?.initialized)
                                  }
                                  onClick={() =>
                                    void runAction(item.id, "initialize")
                                  }
                                >
                                  {actionBusy &&
                                  busy?.action === "initialize" ? (
                                    <LoaderCircle
                                      size={14}
                                      className="storage-spin"
                                    />
                                  ) : (
                                    <Database size={14} />
                                  )}
                                  {actionBusy && busy?.action === "initialize"
                                    ? t.initializing
                                    : t.initialize}
                                </button>
                                <button
                                  className="storage-button danger"
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() =>
                                    setConfirm({ action: "trash", entry: item })
                                  }
                                >
                                  <Trash2 size={14} />
                                  {t.moveToTrash}
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <footer className="storage-footer">
          <span>
            <ShieldCheck size={14} />
            {t.safeNote}
          </span>
          <span>
            NEO RELAY <i>·</i> {isTrash ? t.trash : t.databases}
          </span>
        </footer>
      </div>

      {confirm && (
        <div
          className="storage-modal-backdrop"
          onMouseDown={event => {
            if (event.target === event.currentTarget && !busy) setConfirm(null);
          }}
        >
          <section
            className="storage-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="storage-modal-title"
            aria-describedby="storage-modal-description"
          >
            <button
              className="storage-modal-close"
              type="button"
              aria-label={t.cancel}
              onClick={() => setConfirm(null)}
              disabled={Boolean(busy)}
            >
              <X size={17} />
            </button>
            <span
              className={`storage-modal-icon ${confirm.action === "permanentlyDelete" ? "danger" : ""}`}
            >
              {confirm.action === "permanentlyDelete" ? (
                <Trash2 size={21} />
              ) : (
                <Archive size={21} />
              )}
            </span>
            <h2 id="storage-modal-title">
              {confirm.action === "trash"
                ? t.confirmTrashTitle
                : t.confirmDeleteTitle}
            </h2>
            <p id="storage-modal-description">
              {confirm.action === "trash"
                ? t.confirmTrashBody
                : t.confirmDeleteBody}
            </p>
            <div className="storage-modal-target">
              <b>{confirm.entry.name}</b>
              <small dir="ltr">{confirm.entry.number}</small>
            </div>
            <div className="storage-modal-actions">
              <button
                className="storage-button subtle"
                type="button"
                onClick={() => setConfirm(null)}
                disabled={Boolean(busy)}
              >
                {t.cancel}
              </button>
              <button
                className={`storage-button ${confirm.action === "permanentlyDelete" ? "danger-solid" : "danger-solid"}`}
                type="button"
                onClick={confirmAction}
                disabled={Boolean(busy)}
              >
                {busy ? (
                  <LoaderCircle size={15} className="storage-spin" />
                ) : confirm.action === "trash" ? (
                  <Archive size={15} />
                ) : (
                  <Trash2 size={15} />
                )}
                {confirm.action === "trash" ? t.confirmMove : t.confirmDelete}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
