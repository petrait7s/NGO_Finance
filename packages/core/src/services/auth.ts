import { z } from 'zod';
import { Ctx, ServiceError, parseJson, type Session, type SessionView } from '../context';
import { resolvePermissions, type Scope } from '../permissions';

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export async function buildSession(ctx: Ctx, userId: string): Promise<Session> {
  const db = ctx.db;
  const u = await db.selectFrom('users').selectAll().where('id', '=', userId).where('deleted_at', 'is', null).executeTakeFirstOrThrow();
  const roles = await db
    .selectFrom('user_roles')
    .innerJoin('roles', 'roles.id', 'user_roles.role_id')
    .select(['roles.id', 'roles.code', 'roles.name', 'roles.name_bn', 'roles.permissions', 'roles.hidden_fields', 'roles.scope', 'roles.approval_limit', 'roles.color'])
    .where('user_roles.user_id', '=', userId)
    .where('user_roles.deleted_at', 'is', null)
    .where('roles.deleted_at', 'is', null)
    .execute();
  const roleLikes = roles.map((r) => ({ ...r, scope: r.scope as Scope, permissions: parseJson<string[]>(r.permissions, []), hidden_fields: parseJson<string[]>(r.hidden_fields, []) }));
  const perms = resolvePermissions(roleLikes);
  const unit = u.org_unit_id ? await db.selectFrom('org_units').select(['id', 'name']).where('id', '=', u.org_unit_id).executeTakeFirst() : null;
  let branchIds: string[] | null = null;
  let samityIds: string[] | null = null;
  if (perms.scope !== 'all') {
    const units = await db.selectFrom('org_units').select(['id', 'parent_id']).where('deleted_at', 'is', null).execute();
    const children = new Map<string, string[]>();
    for (const x of units) if (x.parent_id) children.set(x.parent_id, [...(children.get(x.parent_id) ?? []), x.id]);
    const subtree = (root: string): string[] => [root, ...(children.get(root) ?? []).flatMap(subtree)];
    const ids = u.org_unit_id ? subtree(u.org_unit_id) : [];
    // branches = units that own samities or are leaves
    const leafIds = ids.filter((id) => !(children.get(id)?.length));
    branchIds = perms.scope === 'branch' || perms.scope === 'samity' ? (u.org_unit_id ? [u.org_unit_id] : []) : leafIds;
    if (perms.scope === 'samity') {
      const sams = await db.selectFrom('samities').select('id').where('field_officer_id', '=', u.staff_id ?? '__none__').where('deleted_at', 'is', null).execute();
      samityIds = sams.map((s) => s.id);
    }
  }
  return {
    userId: u.id, username: u.username, fullName: u.full_name, fullNameBn: u.full_name_bn, post: u.post, photo: u.photo,
    orgUnitId: u.org_unit_id, orgUnitName: unit?.name ?? null, staffId: u.staff_id, roles: roleLikes, branchIds, samityIds, startedAt: ctx.nowIso(),
  };
}

export function sessionView(ctx: Ctx): SessionView | null {
  if (!ctx.session || !ctx.perms) return null;
  return { ...ctx.session, permissions: [...ctx.perms.set], hiddenFields: [...ctx.perms.hiddenFields], scope: ctx.perms.scope, approvalLimit: ctx.perms.approvalLimit, isSuperAdmin: ctx.perms.isSuperAdmin };
}

export function authService(ctx: Ctx) {
  const db = ctx.db;
  async function start(userId: string) {
    ctx.setSession(await buildSession(ctx, userId));
    await db.updateTable('users').set({ last_login_at: ctx.nowIso(), failed_attempts: 0, locked_until: null }).where('id', '=', userId).execute();
    await ctx.audit(db, 'login', 'users', userId, null, null, `${ctx.session!.fullName} signed in`);
    return sessionView(ctx)!;
  }
  return {
    async demoUsers() {
      const demo = await db.selectFrom('settings').select('value').where('key', '=', 'demo.enabled').executeTakeFirst();
      if (demo?.value !== 'true') return [];
      const users = await db.selectFrom('users').select(['id', 'username', 'full_name', 'full_name_bn', 'post', 'photo', 'org_unit_id']).where('deleted_at', 'is', null).where('is_active', '=', 1).execute();
      const tiles = parseJson<string[]>((await db.selectFrom('settings').select('value').where('key', '=', 'demo.tiles').executeTakeFirst())?.value, []);
      const out = [];
      for (const username of tiles) {
        const u = users.find((x) => x.username === username);
        if (!u) continue;
        const role = await db.selectFrom('user_roles').innerJoin('roles', 'roles.id', 'user_roles.role_id').select(['roles.name', 'roles.name_bn', 'roles.color']).where('user_roles.user_id', '=', u.id).executeTakeFirst();
        const unit = u.org_unit_id ? await db.selectFrom('org_units').select('name').where('id', '=', u.org_unit_id).executeTakeFirst() : null;
        out.push({ ...u, role: role?.name ?? '', role_bn: role?.name_bn ?? '', color: role?.color ?? '#0F6CBD', unit: unit?.name ?? '' });
      }
      return out;
    },
    async login(arg: unknown) {
      const { username, password } = z.object({ username: z.string().trim().min(1, 'Enter username'), password: z.string().min(1, 'Enter password') }).parse(arg);
      const u = await db.selectFrom('users').selectAll().where('username', '=', username.toLowerCase()).where('deleted_at', 'is', null).executeTakeFirst();
      if (!u || !u.is_active) throw new ServiceError('Incorrect username or password', 'auth');
      if (u.locked_until && u.locked_until > ctx.nowIso()) throw new ServiceError(`Account locked after ${MAX_ATTEMPTS} failed attempts. Try again after ${new Date(u.locked_until).toLocaleTimeString()}.`, 'locked');
      if (!(await ctx.env.verifyPassword(password, u.password_hash))) {
        const attempts = u.failed_attempts + 1;
        const locked = attempts >= MAX_ATTEMPTS ? new Date(ctx.now().getTime() + LOCK_MINUTES * 60000).toISOString() : null;
        await db.updateTable('users').set({ failed_attempts: locked ? 0 : attempts, locked_until: locked }).where('id', '=', u.id).execute();
        await ctx.audit(db, 'login_failed', 'users', u.id, null, null, `Failed sign-in for ${u.username}`);
        throw new ServiceError(locked ? `Too many attempts – account locked for ${LOCK_MINUTES} minutes` : `Incorrect username or password (${MAX_ATTEMPTS - attempts} attempts left)`, 'auth');
      }
      return start(u.id);
    },
    async loginDemo(arg: unknown) {
      const { userId } = z.object({ userId: z.string() }).parse(arg);
      const demo = await db.selectFrom('settings').select('value').where('key', '=', 'demo.enabled').executeTakeFirst();
      if (demo?.value !== 'true') throw new ServiceError('Demo sign-in is disabled', 'auth');
      return start(userId);
    },
    async unlockWithPin(arg: unknown) {
      const { pin } = z.object({ pin: z.string().regex(/^\d{4,6}$/) }).parse(arg);
      const s = ctx.requireSession();
      const u = await db.selectFrom('users').select('pin_hash').where('id', '=', s.userId).executeTakeFirstOrThrow();
      if (!u.pin_hash) throw new ServiceError('No PIN set', 'auth');
      if (!(await ctx.env.verifyPassword(pin, u.pin_hash))) throw new ServiceError('Wrong PIN', 'auth');
      return true;
    },
    async hasPin() {
      const s = ctx.session;
      if (!s) return false;
      const u = await db.selectFrom('users').select('pin_hash').where('id', '=', s.userId).executeTakeFirst();
      return !!u?.pin_hash;
    },
    async setPin(arg: unknown) {
      const { pin } = z.object({ pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4–6 digits').nullable() }).parse(arg);
      const s = ctx.requireSession();
      await db.updateTable('users').set({ pin_hash: pin ? await ctx.env.hashPassword(pin) : null, updated_at: ctx.nowIso() }).where('id', '=', s.userId).execute();
      await ctx.audit(db, pin ? 'pin_set' : 'pin_removed', 'users', s.userId, null, null, pin ? 'Quick-unlock PIN set' : 'Quick-unlock PIN removed');
      return true;
    },
    async changePassword(arg: unknown) {
      const { current, next } = z
        .object({ current: z.string().min(1), next: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a digit') })
        .parse(arg);
      const s = ctx.requireSession();
      const u = await db.selectFrom('users').select('password_hash').where('id', '=', s.userId).executeTakeFirstOrThrow();
      if (!(await ctx.env.verifyPassword(current, u.password_hash))) throw new ServiceError('Current password is incorrect', 'auth');
      await db.updateTable('users').set({ password_hash: await ctx.env.hashPassword(next), must_change_password: 0, updated_at: ctx.nowIso() }).where('id', '=', s.userId).execute();
      await ctx.audit(db, 'password_changed', 'users', s.userId, null, null, 'Password changed');
      return true;
    },
    async session() {
      return sessionView(ctx);
    },
    async refresh() {
      if (ctx.session) ctx.setSession(await buildSession(ctx, ctx.session.userId));
      return sessionView(ctx);
    },
    async logout() {
      if (ctx.session) await ctx.audit(db, 'logout', 'users', ctx.session.userId, null, null, `${ctx.session.fullName} signed out`);
      ctx.setSession(null);
      return true;
    },
  };
}
