import { z } from 'zod';
import { Ctx, ServiceError } from '../context';
import { migrate } from '@microflow/data';
import { seedDemo, wipeAll } from '../seed';
import { COA_TEMPLATE } from '../coa';
import { SETUP_TEMPLATES, type TemplateKey } from '../permissions';
import { encryptBytes, decryptBytes, isEncrypted } from '../crypto';
import { clearAccountCache } from './ledger';
import { refreshAllLoans } from './loans';
import { buildSession, sessionView } from './auth';

export function systemService(ctx: Ctx) {
  const db = ctx.db;
  const get = async (k: string) => (await db.selectFrom('settings').select('value').where('key', '=', k).executeTakeFirst())?.value ?? null;
  return {
    async status() {
      const setup = await get('app.setup_done');
      const users = await db.selectFrom('users').select(db.fn.countAll<number>().as('n')).executeTakeFirst();
      return {
        initialized: Number(users?.n ?? 0) > 0, setupDone: setup === 'true', demo: (await get('demo.enabled')) === 'true',
        orgName: (await get('org.name')) ?? 'MicroFlow', platform: ctx.env.platform, version: ctx.env.appVersion, deviceId: ctx.env.deviceId, today: ctx.today(),
      };
    },
    /** Daily start-up housekeeping: recompute overdue/PAR for today. */
    async startup() {
      await refreshAllLoans(ctx);
      return true;
    },
    async resetDemo() {
      if (ctx.session && !ctx.perms?.isSuperAdmin && !ctx.can('settings', 'edit')) throw new ServiceError('Only an administrator can reset demo data');
      ctx.setSession(null);
      clearAccountCache(ctx);
      const hash = await ctx.env.hashPassword('Demo@1234');
      const res = await seedDemo(ctx, { passwordHash: hash }, (p) => ctx.emit('seed-progress', p));
      ctx.emit('data-changed', 'all');
      return res;
    },
    async emptyMode() {
      if (ctx.session && !ctx.perms?.isSuperAdmin) throw new ServiceError('Only Super Admin can wipe the system');
      ctx.setSession(null);
      clearAccountCache(ctx);
      await wipeAll(ctx.env.adapter);
      await db.insertInto('settings').values([{ ...ctx.meta(), key: 'app.setup_done', value: 'false' }, { ...ctx.meta(), key: 'demo.enabled', value: 'false' }]).execute();
      ctx.emit('data-changed', 'all');
      return true;
    },
    templates() {
      return Object.entries(SETUP_TEMPLATES).map(([key, t]) => ({ key, name: t.name, name_bn: t.name_bn, description: t.description, levels: t.levels, roles: t.roles.map((r) => r.name) }));
    },
    /** First-run wizard: creates org, structure, roles, approval chain, COA, products and the admin user. */
    async runSetup(arg: unknown) {
      const s = z.object({
        template: z.enum(['small', 'medium', 'large']), orgName: z.string().min(3), orgNameBn: z.string().optional().nullable(), shortName: z.string().min(2).max(10),
        address: z.string().optional().nullable(), phone: z.string().optional().nullable(), branchName: z.string().min(2), branchCode: z.string().regex(/^[A-Z]{2,5}$/, '2–5 capital letters'), district: z.string().min(2), upazila: z.string().min(2),
        adminName: z.string().min(3), adminUsername: z.string().regex(/^[a-z0-9._]{3,30}$/), adminPassword: z.string().min(8), accent: z.string().default('#075B62'),
      }).parse(arg);
      const done = await get('app.setup_done');
      if (done === 'true') throw new ServiceError('Setup already completed. Use Reset or Empty Mode first.');
      const t = SETUP_TEMPLATES[s.template as TemplateKey];
      const hash = await ctx.env.hashPassword(s.adminPassword);
      let adminId = '';
      await db.transaction().execute(async (trx) => {
        await trx.deleteFrom('settings').execute();
        const settings: Record<string, string> = { 'org.name': s.orgName, 'org.name_bn': s.orgNameBn ?? s.orgName, 'org.short': s.shortName, 'org.address': s.address ?? '', 'org.phone': s.phone ?? '', 'org.accent': s.accent, 'org.logo': '', 'app.setup_done': 'true', 'demo.enabled': 'false', 'sync.online': 'true', 'receipt.header': 'Microfinance Programme', 'receipt.footer': 'Thank you.', 'loan.flat_rebate_bp': '10000' };
        for (const [key, value] of Object.entries(settings)) await trx.insertInto('settings').values({ ...ctx.meta(), key, value }).execute();
        const levelIds: string[] = [];
        for (const [i, name] of t.levels.filter((l) => l !== 'Samity').entries()) levelIds.push((await ctx.insert(trx, 'org_levels', { name, depth: i })).id);
        const ho = await ctx.insert(trx, 'org_units', { level_id: levelIds[0], parent_id: null, code: 'HO', name: 'Head Office', district: s.district, opened_on: ctx.today() });
        let parent = ho.id;
        for (let i = 1; i < levelIds.length - 1; i++) parent = (await ctx.insert(trx, 'org_units', { level_id: levelIds[i], parent_id: parent, code: `L${i}`, name: `${t.levels[i]} 1`, district: s.district, opened_on: ctx.today() })).id;
        await ctx.insert(trx, 'org_units', { level_id: levelIds[levelIds.length - 1], parent_id: parent, code: s.branchCode, name: s.branchName, district: s.district, upazila: s.upazila, opened_on: ctx.today() });
        const roleIds = new Map<string, string>();
        for (const [i, r] of t.roles.entries()) roleIds.set(r.code, (await ctx.insert(trx, 'roles', { code: r.code, name: r.name, name_bn: r.name_bn, description: r.description, scope: r.scope, approval_limit: r.approval_limit_taka * 100, is_system: 1, permissions: JSON.stringify(r.permissions), hidden_fields: JSON.stringify(r.hidden_fields), color: r.color, sort: i })).id);
        for (const [i, [code, max]] of t.chain.entries()) await ctx.insert(trx, 'approval_rules', { entity: 'loan', step: i + 1, role_id: roleIds.get(code)!, max_amount: max * 100 });
        const byCode = new Map<string, string>();
        for (const a of COA_TEMPLATE) byCode.set(a.code, (await ctx.insert(trx, 'accounts', { code: a.code, name: a.name, name_bn: a.name_bn, type: a.type, parent_id: a.parent ? byCode.get(a.parent)! : null, is_group: a.group ? 1 : 0, is_cash: a.cash ? 1 : 0, is_bank: a.bank ? 1 : 0, system_key: a.key ?? null })).id);
        await ctx.insert(trx, 'funds', { code: 'GEN', name: 'General Fund', is_default: 1 });
        await ctx.insert(trx, 'loan_products', { code: 'RMC', name: 'Rural Microcredit', frequency: 'weekly', interest_method: 'declining', rate_bp: 2400, insurance_bp: 100, fee_bp: 100, min_amount: 500000, max_amount: 6000000, installments: 46, compulsory_savings_bp: 500 });
        await ctx.insert(trx, 'savings_products', { code: 'GS', name: 'General Savings (Compulsory)', kind: 'compulsory', rate_bp: 600, min_deposit: 5000 });
        await ctx.insert(trx, 'savings_products', { code: 'VS', name: 'Voluntary Savings', kind: 'voluntary', rate_bp: 500, min_balance: 10000, approval_above: 500000 });
        const u = await ctx.insert(trx, 'users', { username: s.adminUsername, password_hash: hash, full_name: s.adminName, post: 'Executive Director', org_unit_id: ho.id, is_active: 1 });
        adminId = u.id;
        await ctx.insert(trx, 'user_roles', { user_id: u.id, role_id: roleIds.get('super_admin')! });
        await ctx.audit(trx, 'setup', 'system', null, null, { template: s.template }, `Setup wizard completed (${t.name})`);
      });
      clearAccountCache(ctx);
      ctx.setSession(await buildSession(ctx, adminId));
      return sessionView(ctx);
    },
    async dbInfo() {
      ctx.require('settings', 'view');
      const info = await ctx.env.adapter.info();
      const counts: Record<string, number> = {};
      for (const t of ['members', 'loans', 'loan_schedule', 'loan_payments', 'savings_txns', 'vouchers', 'voucher_lines', 'audit_log', 'outbox'] as const) counts[t] = Number((await db.selectFrom(t).select(db.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()).n);
      const v = await ctx.env.adapter.query<{ v: number }>('SELECT MAX(version) AS v FROM schema_migrations');
      return { ...info, schemaVersion: v.rows[0]?.v ?? 0, counts };
    },
    async integrityCheck() {
      ctx.require('settings', 'view');
      const r = await ctx.env.adapter.integrityCheck();
      const [tb] = (await ctx.env.adapter.query<{ d: number; c: number }>('SELECT COALESCE(SUM(debit),0) d, COALESCE(SUM(credit),0) c FROM voucher_lines WHERE deleted_at IS NULL')).rows;
      return { sqlite: r, ok: r.length === 1 && r[0] === 'ok' && tb.d === tb.c, ledgerBalanced: tb.d === tb.c };
    },
    async backup(arg: unknown) {
      const { password } = z.object({ password: z.string().min(6).optional().nullable() }).parse(arg ?? {});
      ctx.require('backup', 'create');
      if (!ctx.env.saveBackup) throw new ServiceError('Backups are not available on this platform');
      let bytes = await ctx.env.adapter.exportBytes();
      if (password) bytes = await encryptBytes(bytes, password);
      const name = `microflow-${ctx.nowIso().replace(/[:.]/g, '-').slice(0, 19)}${password ? '.mfenc' : '.mfdb'}`;
      const loc = await ctx.env.saveBackup(bytes, name);
      await ctx.audit(db, 'backup', 'system', null, null, { name, encrypted: !!password }, `Backup created: ${name}`);
      return { name, location: loc, size: bytes.length };
    },
    async listBackups() {
      ctx.require('backup', 'view');
      return ctx.env.listBackups ? ctx.env.listBackups() : [];
    },
    /** Verified restore: decrypt, open & integrity-check a copy first, then replace and migrate. */
    async restore(arg: unknown) {
      const { location, base64, password } = z.object({ location: z.string().optional(), base64: z.string().optional(), password: z.string().optional().nullable() }).parse(arg);
      ctx.require('backup', 'approve');
      let bytes: Uint8Array;
      if (base64) bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      else if (location && ctx.env.readBackup) bytes = await ctx.env.readBackup(location);
      else throw new ServiceError('No backup selected');
      if (isEncrypted(bytes)) {
        if (!password) throw new ServiceError('This backup is encrypted – enter its password', 'password');
        bytes = await decryptBytes(bytes, password);
      }
      const head = new TextDecoder().decode(bytes.slice(0, 15));
      if (head !== 'SQLite format 3' && !head.startsWith('{')) throw new ServiceError('Not a MicroFlow backup file');
      const safety = await ctx.env.adapter.exportBytes();
      try {
        await ctx.env.adapter.importBytes(bytes);
        const chk = await ctx.env.adapter.integrityCheck();
        if (chk[0] !== 'ok') throw new ServiceError('Backup failed integrity check');
        await migrate(ctx.env.adapter);
      } catch (e) {
        await ctx.env.adapter.importBytes(safety);
        throw e;
      }
      clearAccountCache(ctx);
      ctx.setSession(null);
      ctx.emit('data-changed', 'all');
      return true;
    },
  };
}
