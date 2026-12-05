export type MysqlOptions = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string | undefined;
  ssl: { minVersion: "TLSv1.2"; rejectUnauthorized: true } | undefined;
  _database: string | undefined;
};

export function mysqlOptions(
  uri: string,
  options?: { withDatabase?: boolean },
): MysqlOptions;
