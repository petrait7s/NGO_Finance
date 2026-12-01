import { z } from 'zod';
import { Ctx, ServiceError, parseJson } from '../context';
import { MODULES, SCOPES, SENSITIVE_FIELDS, SUPER_ADMIN, allPermissions, SETUP_TEMPLATES, type TemplateKey } from '../permissions';
import { buildSession } from './auth';

export const PUBLIC_SETTING_KEYS = ['org.name', 'org.name_bn', 'org.short', 'org.logo', 'org.accent', 'org.address', 'org.phone', 'org.email', 'org.reg_no', 'org.mra_license',
  'receipt.header', 'receipt.footer', 'demo.enabled', 'app.setup_done', 'app.fy_start_month', 'sms.due_template', 'sms.receipt_template', 'update.channel', 'update.url',
  'app.week_start', 'loan.flat_rebate_bp', 'backup.schedule', 'backup.encrypt', 'sync.server_url'];

export function settingsService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async all() {
      const rows = await db.selectFrom('settings').select(['key', 'value']).where('deleted_at', 'is', null).execute();
      return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, string>;
    },
    async set(arg: unknown) {
      const { values } = z.object({ values: z.record(z.string(), z.string()) }).parse(arg);
      ctx.require('settings', 'edit');
      await db.transaction().execute(async (trx) => {
        for (const [key, value] of Object.entries(values)) {
          if (!PUBLIC_SETTING_KEYS.includes(key) && !key.startsWith('ui.')) throw new ServiceError(`Unknown setting ${key}`);
          const cur = await trx.selectFrom('settings').select(['id', 'value']).where('key', '=', key).executeTakeFirst();
          if (cur) {
            if (cur.value !== value) await ctx.update(trx, 'settings', cur.id, { value }, { audit: key === 'org.logo' ? false : `Setting ${key} changed` });
          } else await ctx.insert(trx, 'settings', { key, value }, { audit: `Setting ${key} created` });
        }
      });
      ctx.emit('settings-changed');
      return true;
    },
    async holidays() {
      return db.selectFrom('holidays').selectAll().where('deleted_at', 'is', null).orderBy('date').execute();
    },
    async saveHoliday(arg: unknown) {
      const h = z.object({ id: z.string().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(2), name_bn: z.string().optional().nullable() }).parse(arg);
      ctx.require('settings', 'edit');
      await db.transaction().execute(async (trx) => {
        if (h.id) await ctx.update(trx, 'holidays', h.id, { date: h.date, name: h.name, name_bn: h.name_bn ?? null }, { audit: 'Holiday updated' });
        else await ctx.insert(trx, 'holidays', { date: h.date, name: h.name, name_bn: h.name_bn ?? null }, { audit: 'Holiday added' });
      });
      return true;
    },
    async deleteHoliday(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('settings', 'edit');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'holidays', id, 'Holiday removed'));
      return true;
    },
    async numberSeries() {
      return db.selectFrom('number_series').selectAll().orderBy('key').execute();
    },
    async saveNumberSeries(arg: unknown) {
      const s = z.object({ id: z.string(), prefix: z.string().max(12), next_value: z.number().int().positive(), padding: z.number().int().min(1).max(10) }).parse(arg);
      ctx.require('settings', 'edit');
      await db.transaction().execute((trx) => ctx.update(trx, 'number_series', s.id, { prefix: s.prefix, next_value: s.next_value, padding: s.padding }, { audit: 'Number series changed' }));
      return true;
    },
  };
}

export function orgService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async levels() {
      return db.selectFrom('org_levels').selectAll().where('deleted_at', 'is', null).orderBy('depth').execute();
    },
    async units() {
      const units = await db.selectFrom('org_units').selectAll().where('deleted_at', 'is', null).orderBy('code').execute();
      const counts = await db.selectFrom('samities').select(['branch_id', db.fn.countAll<number>().as('n')]).where('deleted_at', 'is', null).groupBy('branch_id').execute();
      const users = await db.selectFrom('users').select(['org_unit_id', db.fn.countAll<number>().as('n')]).where('deleted_at', 'is', null).groupBy('org_unit_id').execute();
      return units.map((u) => ({ ...u, samity_count: Number(counts.find((c) => c.branch_id === u.id)?.n ?? 0), user_count: Number(users.find((c) => c.org_unit_id === u.id)?.n ?? 0) }));
    },
    async branches() {
      const s = ctx.requireSession();
      const units = await db.selectFrom('org_units').selectAll().where('deleted_at', 'is', null).orderBy('name').execute();
      const parents = new Set(units.map((u) => u.parent_id).filter(Boolean));
      return units.filter((u) => !parents.has(u.id) && u.parent_id && (!s.branchIds || s.branchIds.includes(u.id)));
    },
    async saveLevel(arg: unknown) {
      const l = z.object({ id: z.string().optional(), name: z.string().min(2), name_bn: z.string().optional().nullable(), depth: z.number().int().min(0) }).parse(arg);
      ctx.require('org', l.id ? 'edit' : 'create');
      await db.transaction().execute(async (trx) => {
        if (l.id) await ctx.update(trx, 'org_levels', l.id, { name: l.name, name_bn: l.name_bn ?? null, depth: l.depth }, { audit: `Org level renamed to ${l.name}` });
        else await ctx.insert(trx, 'org_levels', { name: l.name, name_bn: l.name_bn ?? null, depth: l.depth }, { audit: `Org level ${l.name} added` });
      });
      return true;
    },
    async deleteLevel(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('org', 'delete');
      const used = await db.selectFrom('org_units').select('id').where('level_id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
      if (used) throw new ServiceError('This level still has units. Move or delete them first.');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'org_levels', id, 'Org level deleted'));
      return true;
    },
    async saveUnit(arg: unknown) {
      const u = z
        .object({ id: z.string().optional(), level_id: z.string(), parent_id: z.string().nullable(), code: z.string().min(1).max(12), name: z.string().min(2), name_bn: z.string().optional().nullable(), district: z.string().optional().nullable(), upazila: z.string().optional().nullable(), address: z.string().optional().nullable(), phone: z.string().optional().nullable() })
        .parse(arg);
      ctx.require('org', u.id ? 'edit' : 'create');
      const { id, ...rest } = u;
      const row = { ...rest, name_bn: rest.name_bn ?? null, district: rest.district ?? null, upazila: rest.upazila ?? null, address: rest.address ?? null, phone: rest.phone ?? null };
      await db.transaction().execute(async (trx) => {
        if (id) await ctx.update(trx, 'org_units', id, row, { audit: `Org unit ${u.name} updated` });
        else await ctx.insert(trx, 'org_units', { ...row, opened_on: ctx.today() }, { audit: `Org unit ${u.name} created` });
      });
      return true;
    },
    async deleteUnit(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('org', 'delete');
      const child = await db.selectFrom('org_units').select('id').where('parent_id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
      const sam = await db.selectFrom('samities').select('id').where('branch_id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
      if (child || sam) throw new ServiceError('Unit has child units or samities and cannot be deleted');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'org_units', id, 'Org unit deleted'));
      return true;
    },
  };
}

const zRole = z.object({
  id: z.string().optional(),
  code: z.string().regex(/^[a-z0-9_]{2,40}$/, 'Lowercase letters, digits and _ only'),
  name: z.string().min(2),
  name_bn: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  scope: z.enum(SCOPES as [string, ...string[]]),
  approval_limit: z.number().int().nonnegative(),
  permissions: z.array(z.string()),
  hidden_fields: z.array(z.string()),
  color: z.string().optional().nullable(),
});

export function rolesService(ctx: Ctx) {
  const db = ctx.db;
  const valid = new Set(allPermissions());
  return {
    catalog() {
      return { modules: MODULES, sensitiveFields: SENSITIVE_FIELDS, scopes: SCOPES, templates: Object.entries(SETUP_TEMPLATES).map(([k, v]) => ({ key: k, name: v.name, name_bn: v.name_bn, description: v.description, levels: v.levels, roles: v.roles.map((r) => r.name) })) };
    },
    async list() {
      ctx.requireAny([['roles', 'view'], ['users', 'view']]);
      const roles = await db.selectFrom('roles').selectAll().where('deleted_at', 'is', null).orderBy('sort').orderBy('name').execute();
      const counts = await db.selectFrom('user_roles').select(['role_id', db.fn.countAll<number>().as('n')]).where('deleted_at', 'is', null).groupBy('role_id').execute();
      return roles.map((r) => ({ ...r, permissions: parseJson<string[]>(r.permissions, []), hidden_fields: parseJson<string[]>(r.hidden_fields, []), user_count: Number(counts.find((c) => c.role_id === r.id)?.n ?? 0) }));
    },
    async save(arg: unknown) {
      const r = zRole.parse(arg);
      ctx.require('roles', r.id ? 'edit' : 'create');
      const perms = r.permissions.filter((p) => valid.has(p));
      await db.transaction().execute(async (trx) => {
        const dupe = await trx.selectFrom('roles').select('id').where('code', '=', r.code).where('deleted_at', 'is', null).executeTakeFirst();
        if (dupe && dupe.id !== r.id) throw new ServiceError(`Role code "${r.code}" already exists`);
        if (r.id) {
          const cur = await trx.selectFrom('roles').selectAll().where('id', '=', r.id).executeTakeFirstOrThrow();
          if (cur.code === SUPER_ADMIN) {
            // Super Admin cannot be stripped – only cosmetic fields are editable.
            await ctx.update(trx, 'roles', r.id, { name: r.name, name_bn: r.name_bn ?? null, description: r.description ?? null, color: r.color ?? null }, { audit: 'Super Admin role details edited' });
            return;
          }
          await ctx.update(trx, 'roles', r.id, { code: r.code, name: r.name, name_bn: r.name_bn ?? null, description: r.description ?? null, scope: r.scope, approval_limit: r.approval_limit, permissions: JSON.stringify(perms), hidden_fields: JSON.stringify(r.hidden_fields), color: r.color ?? null }, { audit: `Role ${r.name} permissions changed` });
        } else {
          await ctx.insert(trx, 'roles', { code: r.code, name: r.name, name_bn: r.name_bn ?? null, description: r.description ?? null, scope: r.scope, approval_limit: r.approval_limit, permissions: JSON.stringify(perms), hidden_fields: JSON.stringify(r.hidden_fields), color: r.color ?? '#0F6CBD', is_system: 0, sort: 50 }, { audit: `Role ${r.name} created` });
        }
      });
      if (ctx.session) ctx.setSession(await buildSession(ctx, ctx.session.userId));
      return true;
    },
    async duplicate(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('roles', 'create');
      const r = await db.selectFrom('roles').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      let code = `${r.code}_copy`;
      for (let i = 2; await db.selectFrom('roles').select('id').where('code', '=', code).where('deleted_at', 'is', null).executeTakeFirst(); i++) code = `${r.code}_copy${i}`;
      const row = await db.transaction().execute((trx) =>
        ctx.insert(trx, 'roles', { code, name: `${r.name} (copy)`, name_bn: r.name_bn, description: r.description, scope: r.scope, approval_limit: r.approval_limit, permissions: r.code === SUPER_ADMIN ? JSON.stringify(allPermissions()) : r.permissions, hidden_fields: r.hidden_fields, color: r.color, is_system: 0, sort: r.sort + 1 }, { audit: `Role ${r.name} duplicated` }),
      );
      return row.id;
    },
    async remove(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('roles', 'delete');
      const r = await db.selectFrom('roles').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      if (r.code === SUPER_ADMIN) throw new ServiceError('The Super Admin role cannot be deleted');
      const used = await db.selectFrom('user_roles').select('id').where('role_id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
      if (used) throw new ServiceError('Role is assigned to users. Reassign them first.');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'roles', id, `Role ${r.name} deleted`));
      return true;
    },
    async approvalChain(arg: unknown) {
      const { entity } = z.object({ entity: z.string().default('loan') }).parse(arg ?? {});
      return db.selectFrom('approval_rules').innerJoin('roles', 'roles.id', 'approval_rules.role_id').select(['approval_rules.id', 'approval_rules.step', 'approval_rules.max_amount', 'approval_rules.role_id', 'roles.name as role_name', 'roles.name_bn as role_name_bn']).where('approval_rules.entity', '=', entity).where('approval_rules.deleted_at', 'is', null).orderBy('step').execute();
    },
    async saveApprovalChain(arg: unknown) {
      const { entity, steps } = z.object({ entity: z.string(), steps: z.array(z.object({ role_id: z.string(), max_amount: z.number().int().positive() })).min(1) }).parse(arg);
      ctx.require('roles', 'edit');
      for (let i = 1; i < steps.length; i++) if (steps[i].max_amount <= steps[i - 1].max_amount) throw new ServiceError('Each step must allow a higher amount than the previous step');
      await db.transaction().execute(async (trx) => {
        const cur = await trx.selectFrom('approval_rules').select('id').where('entity', '=', entity).where('deleted_at', 'is', null).execute();
        for (const c of cur) await ctx.update(trx, 'approval_rules', c.id, { deleted_at: ctx.nowIso() });
        let step = 1;
        for (const s of steps) await ctx.insert(trx, 'approval_rules', { entity, step: step++, role_id: s.role_id, max_amount: s.max_amount });
        await ctx.audit(trx, 'update', 'approval_rules', entity, null, steps, `Approval chain for ${entity} changed`);
      });
      return true;
    },
    templates() {
      return Object.entries(SETUP_TEMPLATES).map(([key, t]) => ({ key: key as TemplateKey, ...t }));
    },
  };
}

export function usersService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async list() {
      ctx.require('users', 'view');
      const users = await db.selectFrom('users').leftJoin('org_units', 'org_units.id', 'users.org_unit_id').select(['users.id', 'users.username', 'users.full_name', 'users.full_name_bn', 'users.post', 'users.photo', 'users.org_unit_id', 'users.staff_id', 'users.is_active', 'users.last_login_at', 'users.email', 'users.mobile', 'users.locked_until', 'org_units.name as unit_name']).where('users.deleted_at', 'is', null).orderBy('users.full_name').execute();
      const ur = await db.selectFrom('user_roles').innerJoin('roles', 'roles.id', 'user_roles.role_id').select(['user_roles.user_id', 'roles.id', 'roles.name', 'roles.color']).where('user_roles.deleted_at', 'is', null).execute();
      return users.map((u) => ({ ...u, roles: ur.filter((r) => r.user_id === u.id).map((r) => ({ id: r.id, name: r.name, color: r.color })) }));
    },
    async save(arg: unknown) {
      const u = z
        .object({ id: z.string().optional(), username: z.string().regex(/^[a-z0-9._]{3,30}$/, '3–30 lowercase letters, digits, dot or underscore'), full_name: z.string().min(2), full_name_bn: z.string().optional().nullable(), post: z.string().optional().nullable(), org_unit_id: z.string().nullable(), staff_id: z.string().optional().nullable(), email: z.string().email().optional().nullable().or(z.literal('')), mobile: z.string().optional().nullable(), role_ids: z.array(z.string()).min(1, 'Assign at least one role'), password: z.string().min(8).optional(), is_active: z.boolean().default(true) })
        .parse(arg);
      ctx.require('users', u.id ? 'edit' : 'create');
      const superRole = await db.selectFrom('roles').select('id').where('code', '=', SUPER_ADMIN).executeTakeFirst();
      if (superRole && u.role_ids.includes(superRole.id) && !ctx.perms?.isSuperAdmin) throw new ServiceError('Only a Super Admin can grant the Super Admin role');
      return db.transaction().execute(async (trx) => {
        const dupe = await trx.selectFrom('users').select('id').where('username', '=', u.username).where('deleted_at', 'is', null).executeTakeFirst();
        if (dupe && dupe.id !== u.id) throw new ServiceError(`Username ${u.username} is taken`);
        const row = { username: u.username, full_name: u.full_name, full_name_bn: u.full_name_bn ?? null, post: u.post ?? null, org_unit_id: u.org_unit_id, staff_id: u.staff_id ?? null, email: u.email || null, mobile: u.mobile ?? null, is_active: u.is_active ? 1 : 0 };
        let id = u.id;
        if (id) {
          await ctx.update(trx, 'users', id, row, { audit: `User ${u.username} updated` });
          if (u.password) await ctx.update(trx, 'users', id, { password_hash: await ctx.env.hashPassword(u.password), must_change_password: 1 }, { audit: `Password reset for ${u.username}` });
        } else {
          if (!u.password) throw new ServiceError('Set an initial password (min 8 characters)');
          id = (await ctx.insert(trx, 'users', { ...row, password_hash: await ctx.env.hashPassword(u.password), must_change_password: 1 }, { audit: `User ${u.username} created` })).id;
        }
        const cur = await trx.selectFrom('user_roles').select(['id', 'role_id']).where('user_id', '=', id).where('deleted_at', 'is', null).execute();
        for (const c of cur) if (!u.role_ids.includes(c.role_id)) await ctx.update(trx, 'user_roles', c.id, { deleted_at: ctx.nowIso() });
        for (const rid of u.role_ids) if (!cur.some((c) => c.role_id === rid)) await ctx.insert(trx, 'user_roles', { user_id: id, role_id: rid });
        await ctx.audit(trx, 'update', 'user_roles', id, cur.map((c) => c.role_id), u.role_ids, `Roles of ${u.username} set`);
        return id;
      });
    },
    async unlock(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('users', 'edit');
      await db.transaction().execute((trx) => ctx.update(trx, 'users', id, { locked_until: null, failed_attempts: 0 }, { audit: 'User unlocked' }));
      return true;
    },
    async remove(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('users', 'delete');
      if (id === ctx.userId) throw new ServiceError('You cannot delete your own account');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'users', id, 'User deleted'));
      return true;
    },
  };
}
