// Shared MySQL connection options for hosts outside Manus (TiDB Cloud, Aiven, etc.).
// TiDB public endpoints require TLS; the database name can be forced with DB_NAME.
export function mysqlOptions(uri, { withDatabase = true } = {}) {
  const url = new URL(uri);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  const database = process.env.DB_NAME || decodeURIComponent(url.pathname.replace(/^\//, "")) || undefined;
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: withDatabase ? database : undefined,
    ssl: local || process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2", rejectUnauthorized: true },
    _database: database,
  };
}
