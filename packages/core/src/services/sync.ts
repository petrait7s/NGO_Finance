/**
 * Sync client. Changes are captured in the `outbox` table by every write (Ctx.insert/update). A SyncTransport
 * pushes them to a server and pulls remote changes. The demo uses `SimulatedSyncServer` – an in-app server that
 * behaves like the real API in docs/API-CONTRACT.md – so the offline → online flow can be shown with no backend.
 */
import { z } from 'zod';
import { Ctx, ServiceError, parseJson } from '../context';

export interface SyncChange {
  seq: number;
  id: string;
  entity: string;
  entity_id: string;
  op: string;
  payload: unknown;
  at: string;
  device_id: string | null;
}
export interface PushResult {
  accepted: string[];
  rejected: { id: string; reason: string }[];
  serverCursor: string;
}
export interface SyncTransport {
  readonly name: string;
  push(deviceId: string, changes: SyncChange[]): Promise<PushResult>;
  pull(deviceId: string, cursor: string | null): Promise<{ changes: SyncChange[]; cursor: string }>;
}

/** In-app server: persists its counters in settings so the demo survives restarts. */
export class SimulatedSyncServer implements SyncTransport {
  readonly name = 'Built-in simulated server';
  constructor(private readonly ctx: Ctx) {}
  private async get(key: string) {
    return (await this.ctx.db.selectFrom('settings').select('value').where('key', '=', key).executeTakeFirst())?.value ?? null;
  }
  private async set(key: string, value: string) {
    const cur = await this.ctx.db.selectFrom('settings').select('id').where('key', '=', key).executeTakeFirst();
    if (cur) await this.ctx.db.updateTable('settings').set({ value, updated_at: this.ctx.nowIso() }).where('id', '=', cur.id).execute();
    else await this.ctx.db.insertInto('settings').values({ ...this.ctx.meta(), key, value }).execute();
  }
  async push(_deviceId: string, changes: SyncChange[]): Promise<PushResult> {
    await new Promise((r) => setTimeout(r, 120 + Math.min(600, changes.length * 2))); // network latency
    const received = Number((await this.get('sync.server.received')) ?? 0) + changes.length;
    await this.set('sync.server.received', String(received));
    const cursor = String(received);
    await this.set('sync.server.cursor', cursor);
    return { accepted: changes.map((c) => c.id), rejected: [], serverCursor: cursor };
  }
  async pull(_deviceId: string, cursor: string | null) {
    await new Promise((r) => setTimeout(r, 80));
    return { changes: [], cursor: cursor ?? (await this.get('sync.server.cursor')) ?? '0' };
  }
}

/** HTTP transport for a real server implementing docs/API-CONTRACT.md. */
export class HttpSyncTransport implements SyncTransport {
  readonly name: string;
  constructor(private readonly baseUrl: string, private readonly token: () => string | null) {
    this.name = `Server ${baseUrl}`;
  }
  private async req<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(this.baseUrl.replace(/\/$/, '') + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token() ?? ''}` }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`Sync server responded ${res.status}`);
    return (await res.json()) as T;
  }
  push(deviceId: string, changes: SyncChange[]) {
    return this.req<PushResult>('/v1/sync/push', { deviceId, changes });
  }
  pull(deviceId: string, cursor: string | null) {
    return this.req<{ changes: SyncChange[]; cursor: string }>('/v1/sync/pull', { deviceId, cursor });
  }
}

export function syncService(ctx: Ctx) {
  const db = ctx.db;
  let running = false;
  const setting = async (key: string) => (await db.selectFrom('settings').select('value').where('key', '=', key).executeTakeFirst())?.value ?? null;
  const put = async (key: string, value: string) => {
    const cur = await db.selectFrom('settings').select('id').where('key', '=', key).executeTakeFirst();
    if (cur) await db.updateTable('settings').set({ value, updated_at: ctx.nowIso() }).where('id', '=', cur.id).execute();
    else await db.insertInto('settings').values({ ...ctx.meta(), key, value }).execute();
  };
  const transport = async (): Promise<SyncTransport> => {
    const url = await setting('sync.server_url');
    return url ? new HttpSyncTransport(url, () => null) : new SimulatedSyncServer(ctx);
  };
  return {
    async status() {
      ctx.requireSession();
      const pending = await db.selectFrom('outbox').select(db.fn.countAll<number>().as('n')).where('status', '=', 'pending').executeTakeFirstOrThrow();
      const synced = await db.selectFrom('outbox').select(db.fn.countAll<number>().as('n')).where('status', '=', 'synced').executeTakeFirstOrThrow();
      const byEntity = await db.selectFrom('outbox').select(['entity', db.fn.countAll<number>().as('n')]).where('status', '=', 'pending').groupBy('entity').orderBy('n', 'desc').execute();
      return {
        online: (await setting('sync.online')) !== 'false', pending: Number(pending.n), synced: Number(synced.n), lastSyncAt: await setting('sync.last_at'), lastResult: parseJson(await setting('sync.last_result'), null as null | { pushed: number; ms: number }),
        server: (await transport()).name, serverReceived: Number((await setting('sync.server.received')) ?? 0), byEntity: byEntity.map((b) => ({ entity: b.entity, n: Number(b.n) })), running, deviceId: ctx.env.deviceId,
      };
    },
    async pendingCount() {
      const r = await db.selectFrom('outbox').select(db.fn.countAll<number>().as('n')).where('status', '=', 'pending').executeTakeFirstOrThrow();
      return Number(r.n);
    },
    async setOnline(arg: unknown) {
      const { online } = z.object({ online: z.boolean() }).parse(arg);
      ctx.requireSession();
      await put('sync.online', String(online));
      await ctx.audit(db, 'network', 'sync', null, null, { online }, online ? 'Device went online' : 'Device went offline (simulated)');
      ctx.emit('sync-status');
      return online;
    },
    async outbox(arg: unknown) {
      ctx.require('sync', 'view');
      const { status } = z.object({ status: z.enum(['pending', 'synced']).default('pending') }).parse(arg ?? {});
      return db.selectFrom('outbox').select(['id', 'seq', 'entity', 'entity_id', 'op', 'at', 'status', 'synced_at', 'attempts', 'error']).where('status', '=', status).orderBy('seq', status === 'pending' ? 'asc' : 'desc').limit(2000).execute();
    },
    async syncNow() {
      ctx.requireSession();
      if ((await setting('sync.online')) === 'false') throw new ServiceError('Device is offline. Changes are safely queued and will sync when you go online.', 'offline');
      if (running) return { pushed: 0, ms: 0 };
      running = true;
      const t0 = Date.now();
      let pushed = 0;
      try {
        const tr = await transport();
        const total = Number((await db.selectFrom('outbox').select(db.fn.countAll<number>().as('n')).where('status', '=', 'pending').executeTakeFirstOrThrow()).n);
        for (;;) {
          const batch = await db.selectFrom('outbox').selectAll().where('status', '=', 'pending').orderBy('seq').limit(500).execute();
          if (!batch.length) break;
          const res = await tr.push(ctx.env.deviceId, batch.map((b) => ({ seq: b.seq, id: b.id, entity: b.entity, entity_id: b.entity_id, op: b.op, payload: parseJson(b.payload, null), at: b.at, device_id: b.device_id })));
          const now = ctx.nowIso();
          await db.transaction().execute(async (trx) => {
            if (res.accepted.length) await trx.updateTable('outbox').set({ status: 'synced', synced_at: now, attempts: 1 }).where('id', 'in', res.accepted).execute();
            for (const r of res.rejected) await trx.updateTable('outbox').set({ error: r.reason, attempts: 1 }).where('id', '=', r.id).execute();
          });
          pushed += res.accepted.length;
          ctx.emit('sync-progress', { done: pushed, total });
          if (res.accepted.length === 0) break;
        }
        await tr.pull(ctx.env.deviceId, await setting('sync.cursor'));
        const result = { pushed, ms: Date.now() - t0 };
        await put('sync.last_at', ctx.nowIso());
        await put('sync.last_result', JSON.stringify(result));
        if (pushed) await ctx.audit(db, 'sync', 'sync', null, null, result, `Synced ${pushed} changes to ${tr.name}`);
        return result;
      } finally {
        running = false;
        ctx.emit('sync-status');
      }
    },
  };
}
