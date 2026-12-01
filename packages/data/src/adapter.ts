/**
 * DatabaseAdapter – the single seam between business logic and a concrete database engine.
 * SQLite adapters exist for Electron (better-sqlite3, main process), Android (@capacitor-community/sqlite)
 * and browser/tests (sql.js). A PostgreSQL / MySQL / SQL Server adapter only has to implement this
 * interface and expose the matching Kysely dialect; repositories and services stay untouched.
 */
export type SqlParam = string | number | bigint | null | Uint8Array;

export interface QueryResult<R = Record<string, unknown>> {
  rows: R[];
  changes?: number;
  insertId?: number;
}

export interface Statement {
  sql: string;
  params: readonly SqlParam[];
}

export type DbEngine = 'sqlite' | 'postgres' | 'mysql' | 'mssql';

export interface DbInfo {
  engine: DbEngine;
  driver: string;
  location: string;
  sizeBytes: number;
  pageCount?: number;
  version?: string;
}

export interface DatabaseAdapter {
  readonly engine: DbEngine;
  readonly driver: string;
  query<R = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<QueryResult<R>>;
  /** Execute many statements atomically in one round-trip (one transaction). */
  batch(statements: Statement[]): Promise<void>;
  info(): Promise<DbInfo>;
  integrityCheck(): Promise<string[]>;
  /** Return a full binary snapshot of the database (used for backups). */
  exportBytes(): Promise<Uint8Array>;
  /** Replace the database with a snapshot (used for restore). */
  importBytes(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

export function isSelect(sql: string): boolean {
  const s = sql.trimStart().slice(0, 10).toLowerCase();
  return s.startsWith('select') || s.startsWith('with') || s.startsWith('pragma') || /\breturning\b/i.test(sql);
}
