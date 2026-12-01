import {
  CompiledQuery,
  DatabaseConnection,
  Driver,
  Kysely,
  QueryResult as KQueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  type Dialect,
} from 'kysely';
import type { DatabaseAdapter, SqlParam } from './adapter';
import type { DB } from './schema';

/** Promise mutex – SQLite has a single connection, so queries and transactions are serialised. */
class Mutex {
  private tail: Promise<void> = Promise.resolve();
  lock(): Promise<() => void> {
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const prev = this.tail;
    this.tail = prev.then(() => next);
    return prev.then(() => release);
  }
}

class AdapterConnection implements DatabaseConnection {
  constructor(private readonly adapter: DatabaseAdapter) {}
  async executeQuery<R>(cq: CompiledQuery): Promise<KQueryResult<R>> {
    const res = await this.adapter.query<R>(cq.sql, cq.parameters as SqlParam[]);
    return {
      rows: res.rows,
      numAffectedRows: res.changes !== undefined ? BigInt(res.changes) : undefined,
      insertId: res.insertId !== undefined ? BigInt(res.insertId) : undefined,
    };
  }
  // eslint-disable-next-line require-yield
  async *streamQuery<R>(): AsyncIterableIterator<KQueryResult<R>> {
    throw new Error('Streaming is not supported');
  }
}

class AdapterDriver implements Driver {
  private readonly mutex = new Mutex();
  private release: (() => void) | null = null;
  private readonly conn: AdapterConnection;
  constructor(private readonly adapter: DatabaseAdapter) {
    this.conn = new AdapterConnection(adapter);
  }
  async init() {}
  async acquireConnection(): Promise<DatabaseConnection> {
    this.release = await this.mutex.lock();
    return this.conn;
  }
  async beginTransaction(c: DatabaseConnection) {
    await c.executeQuery(CompiledQuery.raw('BEGIN'));
  }
  async commitTransaction(c: DatabaseConnection) {
    await c.executeQuery(CompiledQuery.raw('COMMIT'));
  }
  async rollbackTransaction(c: DatabaseConnection) {
    await c.executeQuery(CompiledQuery.raw('ROLLBACK'));
  }
  async releaseConnection() {
    const r = this.release;
    this.release = null;
    r?.();
  }
  async destroy() {
    await this.adapter.close();
  }
}

/** Kysely dialect over any SQLite-flavoured DatabaseAdapter. */
export class AdapterSqliteDialect implements Dialect {
  constructor(private readonly adapter: DatabaseAdapter) {}
  createAdapter() {
    return new SqliteAdapter();
  }
  createDriver() {
    return new AdapterDriver(this.adapter);
  }
  createQueryCompiler() {
    return new SqliteQueryCompiler();
  }
  createIntrospector(db: Kysely<unknown>) {
    return new SqliteIntrospector(db);
  }
}

export type Db = Kysely<DB>;

export function createDb(adapter: DatabaseAdapter): Db {
  if (adapter.engine !== 'sqlite') {
    throw new Error(`No Kysely dialect registered for engine "${adapter.engine}" yet`);
  }
  return new Kysely<DB>({ dialect: new AdapterSqliteDialect(adapter) });
}
