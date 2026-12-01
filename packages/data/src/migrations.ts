import { baseColumns, indexes, tables } from './schema';
import type { DatabaseAdapter, Statement } from './adapter';

function colDdl(name: string, spec: string): string {
  const m = /^(text|int|real)(!)?(?:=(.*))?$/.exec(spec);
  if (!m) throw new Error(`Bad column spec ${name}: ${spec}`);
  const type = m[1] === 'text' ? 'TEXT' : m[1] === 'int' ? 'INTEGER' : 'REAL';
  let ddl = `"${name}" ${type}`;
  if (name === 'id') ddl += ' PRIMARY KEY';
  else if (m[2]) ddl += ' NOT NULL';
  if (m[3] !== undefined) ddl += ` DEFAULT ${m[3]}`;
  return ddl;
}

export function initialSchemaSql(): string[] {
  const out: string[] = [];
  for (const [table, cols] of Object.entries(tables)) {
    const all = { ...baseColumns, ...cols } as Record<string, string>;
    out.push(`CREATE TABLE IF NOT EXISTS "${table}" (${Object.entries(all).map(([c, s]) => colDdl(c, s)).join(', ')})`);
    out.push(`CREATE INDEX IF NOT EXISTS "ix_${table}_deleted" ON "${table}" ("deleted_at")`);
  }
  for (const [t, cols, unique] of indexes) {
    out.push(
      `CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "ix_${t}_${cols.join('_')}" ON "${t}" (${cols.map((c) => `"${c}"`).join(', ')})`,
    );
  }
  return out;
}

export interface Migration {
  version: number;
  name: string;
  up: () => string[];
}

/** Ordered list. Never edit a shipped migration – append a new one. */
export const migrations: Migration[] = [
  { version: 1, name: 'initial_schema', up: initialSchemaSql },
  {
    version: 2,
    name: 'reporting_views',
    up: () => [
      `CREATE VIEW IF NOT EXISTS v_active_loans AS SELECT * FROM loans WHERE deleted_at IS NULL AND status = 'disbursed'`,
      `CREATE VIEW IF NOT EXISTS v_ledger AS SELECT vl.*, a.code AS account_code, a.name AS account_name, a.type AS account_type
         FROM voucher_lines vl JOIN vouchers v ON v.id = vl.voucher_id JOIN accounts a ON a.id = vl.account_id
         WHERE v.deleted_at IS NULL AND vl.deleted_at IS NULL`,
    ],
  },
];

export const LATEST_SCHEMA_VERSION = migrations[migrations.length - 1].version;

export interface MigrateOptions {
  /** Called with a full snapshot before pending migrations are applied (auto-backup). */
  beforeMigrate?: (snapshot: Uint8Array, fromVersion: number) => Promise<void>;
}

export async function currentSchemaVersion(adapter: DatabaseAdapter): Promise<number> {
  await adapter.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)',
  );
  const r = await adapter.query<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations');
  return r.rows[0]?.v ?? 0;
}

export async function migrate(adapter: DatabaseAdapter, opts: MigrateOptions = {}): Promise<{ from: number; to: number }> {
  const from = await currentSchemaVersion(adapter);
  const pending = migrations.filter((m) => m.version > from);
  if (pending.length === 0) return { from, to: from };
  if (from > 0 && opts.beforeMigrate) await opts.beforeMigrate(await adapter.exportBytes(), from);
  for (const m of pending) {
    const stmts: Statement[] = m.up().map((sql) => ({ sql, params: [] }));
    stmts.push({
      sql: 'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
      params: [m.version, m.name, new Date().toISOString()],
    });
    await adapter.batch(stmts);
  }
  return { from, to: LATEST_SCHEMA_VERSION };
}
