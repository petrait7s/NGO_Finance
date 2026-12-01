import { sha256 } from 'hash-wasm';
import { sql, type Kysely, type Transaction } from 'kysely';
import type { DatabaseAdapter, DB, Db, TableName } from '@microflow/data';
import { uuid7 } from './ids';
import { can, PermissionError, resolvePermissions, type Action, type ResolvedPermissions, type RoleLike } from './permissions';

export type Trx = Transaction<DB> | Db;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDb = Kysely<any>;
const loose = (t: Trx) => t as unknown as AnyDb;
export type Platform = 'desktop' | 'mobile' | 'web';

export interface Session {
  userId: string;
  username: string;
  fullName: string;
  fullNameBn: string | null;
  post: string | null;
  photo: string | null;
  orgUnitId: string | null;
  orgUnitName: string | null;
  staffId: string | null;
  roles: (RoleLike & { id: string; name: string; name_bn: string | null; color: string | null })[];
  /** null = unrestricted */
  branchIds: string[] | null;
  samityIds: string[] | null;
  startedAt: string;
}

export interface SessionView extends Session {
  permissions: string[];
  hiddenFields: string[];
  scope: ResolvedPermissions['scope'];
  approvalLimit: number;
  isSuperAdmin: boolean;
}

export interface Env {
  adapter: DatabaseAdapter;
  db: Db;
  deviceId: string;
  platform: Platform;
  appVersion: string;
  now?: () => Date;
  /** Push an event to the UI (progress, data-changed, notifications). */
  emit?: (event: string, payload: unknown) => void;
  /** Persist a backup snapshot; returns a human readable location. */
  saveBackup?: (bytes: Uint8Array, fileName: string) => Promise<string>;
  listBackups?: () => Promise<{ name: string; location: string; size: number; at: string }[]>;
  readBackup?: (location: string) => Promise<Uint8Array>;
  hashPassword: (pw: string) => Promise<string>;
  verifyPassword: (pw: string, hash: string) => Promise<boolean>;
}

export class ServiceError extends Error {
  constructor(message: string, public readonly code = 'error') {
    super(message);
    this.name = 'ServiceError';
  }
}

const SYNC_EXCLUDED: ReadonlySet<string> = new Set(['outbox', 'audit_log', 'saved_views', 'report_presets', 'notifications']);

export class Ctx {
  session: Session | null = null;
  perms: ResolvedPermissions | null = null;
  constructor(public readonly env: Env) {}

  get db() {
    return this.env.db;
  }
  now(): Date {
    return this.env.now ? this.env.now() : new Date();
  }
  nowIso() {
    return this.now().toISOString();
  }
  today(): string {
    const d = this.now();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  id() {
    return uuid7(this.now().getTime());
  }
  emit(event: string, payload: unknown = null) {
    this.env.emit?.(event, payload);
  }

  setSession(s: Session | null) {
    this.session = s;
    this.perms = s ? resolvePermissions(s.roles) : null;
  }
  get userId() {
    return this.session?.userId ?? null;
  }
  requireSession(): Session {
    if (!this.session) throw new ServiceError('Please sign in first', 'unauthenticated');
    return this.session;
  }
  can(module: string, action: Action = 'view') {
    return can(this.perms, module, action);
  }
  require(module: string, action: Action = 'view') {
    this.requireSession();
    if (!this.can(module, action)) throw new PermissionError(`${module}.${action}`);
  }
  requireAny(pairs: [string, Action][]) {
    this.requireSession();
    if (!pairs.some(([m, a]) => this.can(m, a))) throw new PermissionError(pairs.map(([m, a]) => `${m}.${a}`).join(' | '));
  }
  fieldVisible(field: string) {
    return !!this.perms && !this.perms.hiddenFields.has(field);
  }
  /** Throws if the branch is outside the user's scope. */
  assertBranch(branchId: string) {
    const s = this.requireSession();
    if (s.branchIds && !s.branchIds.includes(branchId)) throw new ServiceError('This record belongs to a branch outside your scope', 'scope');
  }
  assertSamity(samityId: string, branchId: string) {
    this.assertBranch(branchId);
    const s = this.requireSession();
    if (s.samityIds && !s.samityIds.includes(samityId)) throw new ServiceError('This samity is not assigned to you', 'scope');
  }

  /** Standard metadata for a new row. */
  meta() {
    const now = this.nowIso();
    return { id: this.id(), created_at: now, updated_at: now, created_by: this.userId, updated_by: this.userId, deleted_at: null, version: 1, device_id: this.env.deviceId };
  }

  async insert<T extends TableName>(trx: Trx, table: T, row: Record<string, unknown>, opts: { audit?: string | false } = {}) {
    const full = { ...this.meta(), ...row } as Record<string, unknown>;
    await loose(trx).insertInto(table as string).values(full).execute();
    await this.outbox(trx, table, full.id as string, 'insert', full);
    if (opts.audit) await this.audit(trx, 'create', table, full.id as string, null, full, opts.audit);
    return full as { id: string } & Record<string, unknown>;
  }

  async update<T extends TableName>(trx: Trx, table: T, id: string, patch: Record<string, unknown>, opts: { audit?: string | false } = {}) {
    const before = opts.audit ? await loose(trx).selectFrom(table as string).selectAll().where('id', '=', id).executeTakeFirst() : null;
    const p = { ...patch, updated_at: this.nowIso(), updated_by: this.userId, device_id: this.env.deviceId };
    await loose(trx).updateTable(table as string).set({ ...p, version: sql`version + 1` }).where('id', '=', id).execute();
    await this.outbox(trx, table, id, 'update', patch);
    if (opts.audit) await this.audit(trx, 'update', table, id, diffOld(before, patch), patch, opts.audit);
  }

  async softDelete<T extends TableName>(trx: Trx, table: T, id: string, summary?: string) {
    await this.update(trx, table, id, { deleted_at: this.nowIso() });
    await this.audit(trx, 'delete', table, id, null, null, summary ?? `Deleted ${table}`);
  }

  async outbox(trx: Trx, entity: string, entityId: string, op: string, payload: unknown) {
    if (SYNC_EXCLUDED.has(entity)) return;
    const last = await trx.selectFrom('outbox').select((eb) => eb.fn.max('seq').as('m')).executeTakeFirst();
    const now = this.nowIso();
    await trx
      .insertInto('outbox')
      .values({ id: this.id(), created_at: now, updated_at: now, created_by: this.userId, device_id: this.env.deviceId, seq: Number(last?.m ?? 0) + 1, entity, entity_id: entityId, op, payload: JSON.stringify(payload), at: now })
      .execute();
  }

  /** Tamper-evident audit: each entry hashes its content plus the previous entry's hash. */
  async audit(trx: Trx, action: string, entity: string, entityId: string | null, oldValue: unknown, newValue: unknown, summary?: string) {
    const last = await trx.selectFrom('audit_log').select(['seq', 'hash']).orderBy('seq', 'desc').limit(1).executeTakeFirst();
    const seq = (last?.seq ?? 0) + 1;
    const prev = last?.hash ?? 'GENESIS';
    const at = this.nowIso();
    const oldS = oldValue == null ? null : JSON.stringify(redact(oldValue));
    const newS = newValue == null ? null : JSON.stringify(redact(newValue));
    const userName = this.session?.fullName ?? 'system';
    const hash = await sha256([seq, at, this.userId ?? '', action, entity, entityId ?? '', summary ?? '', oldS ?? '', newS ?? '', prev].join('|'));
    await trx
      .insertInto('audit_log')
      .values({ id: this.id(), created_at: at, updated_at: at, created_by: this.userId, device_id: this.env.deviceId, seq, at, user_id: this.userId, user_name: userName, action, entity, entity_id: entityId, summary: summary ?? null, old_value: oldS, new_value: newS, prev_hash: prev, hash })
      .execute();
  }

  async nextNumber(trx: Trx, key: string, defaultPrefix: string, padding = 6): Promise<string> {
    const row = await trx.selectFrom('number_series').selectAll().where('key', '=', key).executeTakeFirst();
    if (!row) {
      const now = this.nowIso();
      await trx.insertInto('number_series').values({ id: this.id(), created_at: now, updated_at: now, key, prefix: defaultPrefix, next_value: 2, padding }).execute();
      return defaultPrefix + String(1).padStart(padding, '0');
    }
    await trx.updateTable('number_series').set({ next_value: row.next_value + 1, updated_at: this.nowIso() }).where('id', '=', row.id).execute();
    return row.prefix + String(row.next_value).padStart(row.padding, '0');
  }

  async notify(trx: Trx, n: { type: string; title: string; body?: string; link?: string; userId?: string | null; branchId?: string | null; permission?: string | null; severity?: 'info' | 'warning' | 'error' | 'success' }) {
    const now = this.nowIso();
    await trx
      .insertInto('notifications')
      .values({ id: this.id(), created_at: now, updated_at: now, device_id: this.env.deviceId, type: n.type, title: n.title, body: n.body ?? null, link: n.link ?? null, user_id: n.userId ?? null, branch_id: n.branchId ?? null, permission: n.permission ?? null, severity: n.severity ?? 'info', at: now })
      .execute();
  }
}

const SECRET_KEYS = /password|pin_hash|secret|token/i;
function redact(v: unknown): unknown {
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (SECRET_KEYS.test(k)) out[k] = '••••';
    else if (k === 'photo' || k === 'data') out[k] = val ? '[binary]' : val;
    else out[k] = val;
  }
  return out;
}
function diffOld(before: unknown, patch: Record<string, unknown>) {
  if (!before) return null;
  const b = before as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) out[k] = b[k];
  return out;
}

export const parseJson = <T>(s: string | null | undefined, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
