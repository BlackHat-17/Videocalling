import { Pool, QueryResultRow } from "pg";
import { config } from "../shared/config";
import { logger } from "../shared/logger";

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on("error", (err) => {
  logger.error({ service: "db", message: "Unexpected database pool error", error: err.message });
});

export async function query<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params?: unknown[]
): Promise<import("pg").QueryResult<T>> {
  const start = Date.now();
  const result = await pool.query<T>(text, params);
  const duration = Date.now() - start;
  logger.debug({ service: "db", query: text, duration, rows: result.rowCount });
  return result;
}

export async function getClient() {
  return pool.connect();
}
