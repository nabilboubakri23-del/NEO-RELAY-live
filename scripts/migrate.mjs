// Creates the database if needed and applies drizzle migrations before the server starts.
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { mysqlOptions } from "./dbOptions.mjs";

const uri = process.env.DATABASE_URL;
if (!uri) { console.warn("[migrate] DATABASE_URL not set, skipping"); process.exit(0); }
const { _database, ...base } = mysqlOptions(uri, { withDatabase: false });
if (_database) {
  const admin = await mysql.createConnection(base);
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${_database.replace(/`/g, "")}\``);
  await admin.end();
}
const conn = await mysql.createConnection({ ...base, database: _database, multipleStatements: true });
await migrate(drizzle(conn), { migrationsFolder: "./drizzle" });
await conn.end();
console.log(`[migrate] database ${_database} ready`);
