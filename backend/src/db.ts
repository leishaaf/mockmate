// Aurora PostgreSQL access through the RDS Data API (HTTPS, no VPC, no connection pool).
import {
  ExecuteStatementCommand,
  RDSDataClient,
  type SqlParameter,
  type TypeHint,
} from '@aws-sdk/client-rds-data';
import { HttpError, log, metric, sleep } from './util.js';

const client = new RDSDataClient({});

type Value = string | number | boolean | null | undefined;

/** Builds a named SQL parameter. Use typeHint 'UUID' for uuid columns. */
export function p(name: string, value: Value, typeHint?: TypeHint): SqlParameter {
  if (value === null || value === undefined) return { name, value: { isNull: true } };
  if (typeof value === 'boolean') return { name, value: { booleanValue: value } };
  if (typeof value === 'number') {
    if (Number.isInteger(value) && !typeHint) return { name, value: { longValue: value } };
    return { name, value: { stringValue: String(value) }, typeHint: typeHint ?? 'DECIMAL' };
  }
  return typeHint ? { name, value: { stringValue: value }, typeHint } : { name, value: { stringValue: value } };
}

function isResuming(err: unknown): boolean {
  const e = err as { name?: string; message?: string };
  return e?.name === 'DatabaseResumingException' || /resum/i.test(e?.message ?? '');
}

/**
 * Runs one SQL statement and returns rows as plain objects.
 * If Aurora is paused (scale-to-zero), it retries while the database wakes up.
 */
export async function query<T = Record<string, unknown>>(sql: string, params: SqlParameter[] = []): Promise<T[]> {
  const maxAttempts = 5;
  for (let attempt = 1; ; attempt++) {
    const start = Date.now();
    try {
      const out = await client.send(
        new ExecuteStatementCommand({
          resourceArn: process.env.DB_CLUSTER_ARN,
          secretArn: process.env.DB_SECRET_ARN,
          database: process.env.DB_NAME,
          sql,
          parameters: params,
          formatRecordsAs: 'JSON',
        }),
      );
      metric('DbQueryLatency', Date.now() - start);
      return out.formattedRecords ? (JSON.parse(out.formattedRecords) as T[]) : [];
    } catch (err) {
      if (isResuming(err)) {
        metric('DbResumeRetries', 1, 'Count');
        if (attempt < maxAttempts) {
          log('warn', 'database is resuming, retrying', { attempt });
          await sleep(3000);
          continue;
        }
        throw new HttpError(503, 'DB_WAKING', 'The database is waking up. Please try again in a few seconds.');
      }
      throw err;
    }
  }
}

export async function one<T = Record<string, unknown>>(sql: string, params: SqlParameter[] = []): Promise<T | undefined> {
  const rows = await query<T>(sql, params);
  return rows[0];
}

/**
 * The Data API returns timestamptz as "2026-11-29 05:22:55.763257" (UTC, no zone). Browsers would read
 * that as local time, so convert it to ISO 8601 UTC ("2026-11-29T05:22:55.763Z").
 */
export function isoUtc(ts: string | null | undefined): string | null {
  if (!ts) return null;
  if (/[zZ]|[+-]\d{2}(:?\d{2})?$/.test(ts)) return new Date(ts).toISOString();
  return new Date(`${ts.replace(' ', 'T')}Z`).toISOString();
}
