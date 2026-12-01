/** @capacitor-community/sqlite adapter (Android). Transactions are driven explicitly via begin/commit/rollback. */
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { isSelect, type DatabaseAdapter, type DbInfo, type QueryResult, type SqlParam, type Statement } from '@microflow/data';

const NAME = 'microflow';

class CapacitorAdapter implements DatabaseAdapter {
  readonly engine = 'sqlite' as const;
  readonly driver = '@capacitor-community/sqlite (native)';
  constructor(private readonly sqlite: SQLiteConnection, private db: SQLiteDBConnection) {}
  private vals(p: readonly SqlParam[]) {
    return p.map((v) => (typeof v === 'bigint' ? Number(v) : v instanceof Uint8Array ? Array.from(v) : v));
  }
  async query<R>(sql: string, params: readonly SqlParam[] = []): Promise<QueryResult<R>> {
    const s = sql.trim().toUpperCase();
    if (s === 'BEGIN') return (await this.db.beginTransaction(), { rows: [] });
    if (s === 'COMMIT') return (await this.db.commitTransaction(), { rows: [] });
    if (s === 'ROLLBACK') return (await this.db.rollbackTransaction(), { rows: [] });
    if (isSelect(sql)) {
      const r = await this.db.query(sql, this.vals(params));
      return { rows: (r.values ?? []) as R[] };
    }
    const r = await this.db.run(sql, this.vals(params), false);
    return { rows: [], changes: r.changes?.changes ?? 0, insertId: r.changes?.lastId };
  }
  async batch(statements: Statement[]): Promise<void> {
    if (!statements.length) return;
    await this.db.executeSet(statements.map((s) => ({ statement: s.sql, values: this.vals(s.params) })), true);
  }
  async info(): Promise<DbInfo> {
    const pc = (await this.db.query('PRAGMA page_count')).values?.[0]?.page_count ?? 0;
    const ps = (await this.db.query('PRAGMA page_size')).values?.[0]?.page_size ?? 4096;
    const v = (await this.db.query('select sqlite_version() as v')).values?.[0]?.v;
    return { engine: 'sqlite', driver: this.driver, location: `App sandbox: databases/${NAME}SQLite.db`, sizeBytes: pc * ps, pageCount: pc, version: v };
  }
  async integrityCheck(): Promise<string[]> {
    const r = await this.db.query('PRAGMA integrity_check');
    return (r.values ?? []).map((x) => String(Object.values(x)[0]));
  }
  async exportBytes(): Promise<Uint8Array> {
    const json = await this.db.exportToJson('full');
    return new TextEncoder().encode(JSON.stringify(json.export));
  }
  async importBytes(bytes: Uint8Array): Promise<void> {
    const text = new TextDecoder().decode(bytes);
    if (!text.startsWith('{')) throw new Error('On Android, restore backups created on Android (JSON format)');
    await this.db.close();
    await this.sqlite.closeConnection(NAME, false);
    await CapacitorSQLite.deleteDatabase({ database: NAME });
    const parsed = JSON.parse(text);
    await this.sqlite.importFromJson(JSON.stringify({ ...parsed, database: NAME, overwrite: true, mode: 'full' }));
    this.db = await this.sqlite.createConnection(NAME, false, 'no-encryption', 1, false);
    await this.db.open();
  }
  async close() {
    await this.db.close();
  }
}

export async function openCapacitorAdapter(): Promise<DatabaseAdapter> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  await sqlite.checkConnectionsConsistency().catch(() => undefined);
  const exists = (await sqlite.isConnection(NAME, false)).result;
  const db = exists ? await sqlite.retrieveConnection(NAME, false) : await sqlite.createConnection(NAME, false, 'no-encryption', 1, false);
  await db.open();
  await db.execute('PRAGMA journal_mode=WAL;', false).catch(() => undefined);
  return new CapacitorAdapter(sqlite, db);
}
