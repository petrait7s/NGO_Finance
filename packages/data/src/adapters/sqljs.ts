import type { Database, SqlJsStatic } from 'sql.js';
import type { DatabaseAdapter, DbInfo, QueryResult, SqlParam, Statement } from '../adapter';

/** sql.js (WASM SQLite) adapter – used by the browser preview build and by unit tests. */
export class SqlJsAdapter implements DatabaseAdapter {
  readonly engine = 'sqlite' as const;
  readonly driver = 'sql.js (WASM)';
  private db: Database;
  constructor(
    private readonly SQL: SqlJsStatic,
    bytes?: Uint8Array,
    private readonly location = 'memory',
    private readonly onChange?: () => void,
  ) {
    this.db = bytes ? new SQL.Database(bytes) : new SQL.Database();
    this.db.exec('PRAGMA foreign_keys = OFF; PRAGMA journal_mode = MEMORY;');
  }
  async query<R>(sql: string, params: readonly SqlParam[] = []): Promise<QueryResult<R>> {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params.map((p) => (typeof p === 'bigint' ? Number(p) : p)) as never);
      const rows: R[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as R);
      const changes = this.db.getRowsModified();
      if (!/^\s*select/i.test(sql)) this.onChange?.();
      return { rows, changes };
    } finally {
      stmt.free();
    }
  }
  async batch(statements: Statement[]): Promise<void> {
    this.db.exec('BEGIN');
    try {
      for (const s of statements) {
        const st = this.db.prepare(s.sql);
        st.run(s.params.map((p) => (typeof p === 'bigint' ? Number(p) : p)) as never);
        st.free();
      }
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    this.onChange?.();
  }
  async info(): Promise<DbInfo> {
    const pc = this.db.exec('PRAGMA page_count')[0]?.values[0][0] as number;
    const ps = this.db.exec('PRAGMA page_size')[0]?.values[0][0] as number;
    const v = this.db.exec('select sqlite_version()')[0]?.values[0][0] as string;
    return { engine: 'sqlite', driver: this.driver, location: this.location, sizeBytes: pc * ps, pageCount: pc, version: v };
  }
  async integrityCheck(): Promise<string[]> {
    return (this.db.exec('PRAGMA integrity_check')[0]?.values ?? []).map((r) => String(r[0]));
  }
  async exportBytes() {
    return this.db.export();
  }
  async importBytes(bytes: Uint8Array) {
    this.db.close();
    this.db = new this.SQL.Database(bytes);
    this.onChange?.();
  }
  async close() {
    this.db.close();
  }
}
