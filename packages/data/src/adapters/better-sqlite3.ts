import type { DatabaseAdapter, DbInfo, QueryResult, SqlParam, Statement } from '../adapter';

/** Minimal structural type of better-sqlite3 so this file compiles without the native module. */
export interface BetterSqliteDb {
  prepare(sql: string): {
    reader: boolean;
    all(...p: unknown[]): unknown[];
    run(...p: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  };
  exec(sql: string): void;
  pragma(sql: string, opts?: { simple?: boolean }): unknown;
  transaction<F extends (...a: never[]) => unknown>(fn: F): F;
  serialize(): Buffer;
  close(): void;
  readonly name: string;
}

/** better-sqlite3 adapter – runs only in the Electron main process. */
export class BetterSqliteAdapter implements DatabaseAdapter {
  readonly engine = 'sqlite' as const;
  readonly driver = 'better-sqlite3 (native)';
  constructor(
    private db: BetterSqliteDb,
    private readonly reopen: (bytes?: Uint8Array) => BetterSqliteDb,
    private readonly fileSize: () => number,
  ) {}
  private norm(p: readonly SqlParam[]) {
    return p.map((v) => (typeof v === 'boolean' ? Number(v) : v));
  }
  async query<R>(sql: string, params: readonly SqlParam[] = []): Promise<QueryResult<R>> {
    const st = this.db.prepare(sql);
    if (st.reader) return { rows: st.all(...this.norm(params)) as R[] };
    const r = st.run(...this.norm(params));
    return { rows: [], changes: r.changes, insertId: Number(r.lastInsertRowid) };
  }
  async batch(statements: Statement[]): Promise<void> {
    const run = this.db.transaction(() => {
      for (const s of statements) this.db.prepare(s.sql).run(...this.norm(s.params));
    });
    run();
  }
  async info(): Promise<DbInfo> {
    return {
      engine: 'sqlite',
      driver: this.driver,
      location: this.db.name,
      sizeBytes: this.fileSize(),
      pageCount: this.db.pragma('page_count', { simple: true }) as number,
      version: (this.db.prepare('select sqlite_version() as v').all()[0] as { v: string }).v,
    };
  }
  async integrityCheck(): Promise<string[]> {
    return (this.db.pragma('integrity_check') as { integrity_check: string }[]).map((r) => r.integrity_check);
  }
  async exportBytes() {
    return new Uint8Array(this.db.serialize());
  }
  async importBytes(bytes: Uint8Array) {
    this.db.close();
    this.db = this.reopen(bytes);
  }
  async close() {
    this.db.close();
  }
}
