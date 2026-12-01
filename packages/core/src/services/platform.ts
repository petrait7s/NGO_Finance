import { z } from 'zod';
import { sha256 } from 'hash-wasm';
import { Ctx, ServiceError } from '../context';
import { fromTaka } from '../money';
import { generateSchedule, type Frequency, type InterestMethod } from '../loan-math';
import { membersService } from './members';
import { holidaySet, firstDueDate, refreshLoan } from './loans';
import { post, SYS } from './ledger';
import { scoped } from './common';

export function auditService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async list(arg: unknown) {
      ctx.require('audit', 'view');
      const f = z.object({ q: z.string().optional(), entity: z.string().optional(), userId: z.string().optional(), from: z.string().optional(), to: z.string().optional(), limit: z.number().int().max(50000).default(5000) }).parse(arg ?? {});
      let q = db.selectFrom('audit_log').select(['id', 'seq', 'at', 'user_name', 'action', 'entity', 'entity_id', 'summary', 'old_value', 'new_value', 'hash', 'prev_hash']);
      if (f.entity) q = q.where('entity', '=', f.entity);
      if (f.userId) q = q.where('user_id', '=', f.userId);
      if (f.from) q = q.where('at', '>=', f.from);
      if (f.to) q = q.where('at', '<=', f.to + 'T23:59:59');
      if (f.q) q = q.where((eb) => eb.or([eb('summary', 'like', `%${f.q}%`), eb('user_name', 'like', `%${f.q}%`), eb('entity_id', '=', f.q!)]));
      return q.orderBy('seq', 'desc').limit(f.limit).execute();
    },
    /** Recompute every hash and check the chain links. Any edited/deleted row breaks the chain. */
    async verifyChain() {
      ctx.require('audit', 'view');
      const rows = await db.selectFrom('audit_log').selectAll().orderBy('seq').execute();
      let prev = 'GENESIS';
      for (const r of rows) {
        const h = await sha256([r.seq, r.at, r.user_id ?? '', r.action, r.entity, r.entity_id ?? '', r.summary ?? '', r.old_value ?? '', r.new_value ?? '', r.prev_hash].join('|'));
        if (r.prev_hash !== prev || h !== r.hash) return { ok: false, checked: rows.length, brokenAt: r.seq, at: r.at };
        prev = r.hash;
      }
      return { ok: true, checked: rows.length, brokenAt: null, at: null };
    },
  };
}

export function notificationsService(ctx: Ctx) {
  const db = ctx.db;
  const mine = () => {
    const s = ctx.requireSession();
    let q = db.selectFrom('notifications').selectAll().where('deleted_at', 'is', null).where((eb) => eb.or([eb('user_id', '=', s.userId), eb('user_id', 'is', null)]));
    if (s.branchIds) q = q.where((eb) => eb.or([eb('branch_id', 'is', null), eb('branch_id', 'in', s.branchIds!.length ? s.branchIds! : ['__'])]));
    return q;
  };
  const allowed = <T extends { permission: string | null }>(rows: T[]) => rows.filter((n) => !n.permission || ctx.can(n.permission.split('.')[0], n.permission.split('.')[1] as never));
  return {
    async list() {
      return allowed(await mine().orderBy('at', 'desc').limit(300).execute());
    },
    async unread() {
      return allowed(await mine().where('read_at', 'is', null).select(['id']).execute()).length;
    },
    async markRead(arg: unknown) {
      const { ids } = z.object({ ids: z.array(z.string()).optional() }).parse(arg ?? {});
      ctx.requireSession();
      const target = ids ?? allowed(await mine().where('read_at', 'is', null).execute()).map((n) => n.id);
      if (target.length) await db.updateTable('notifications').set({ read_at: ctx.nowIso() }).where('id', 'in', target).execute();
      return target.length;
    },
    /** Generate due/overdue reminders for today (idempotent per day). */
    async generateReminders() {
      ctx.requireSession();
      const today = ctx.today();
      const exists = await db.selectFrom('notifications').select('id').where('type', '=', 'daily_digest').where('at', '>=', today).executeTakeFirst();
      if (exists) return 0;
      const overdue = await db.selectFrom('loans').select(['branch_id', db.fn.countAll<number>().as('n'), db.fn.sum<number>('overdue_amount').as('amt')]).where('status', '=', 'disbursed').where('days_overdue', '>', 0).groupBy('branch_id').execute();
      await db.transaction().execute(async (trx) => {
        for (const o of overdue) await ctx.notify(trx, { type: 'overdue_alert', title: `${o.n} overdue loans`, body: `Overdue ৳${(Number(o.amt) / 100).toLocaleString('en-IN')} needs follow-up`, link: '/reports?r=overdue_list', branchId: o.branch_id, permission: 'loans.view', severity: 'warning' });
        await ctx.notify(trx, { type: 'daily_digest', title: 'Today’s collection sheets are ready', body: 'Open Collection to start today’s samity meetings.', link: '/collection', permission: 'collection.view' });
      });
      return overdue.length + 1;
    },
  };
}

export function documentsService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async list(arg: unknown) {
      const { entityType, entityId } = z.object({ entityType: z.string(), entityId: z.string() }).parse(arg);
      ctx.require('documents', 'view');
      return db.selectFrom('documents').select(['id', 'name', 'doc_type', 'mime', 'size', 'created_at']).where('entity_type', '=', entityType).where('entity_id', '=', entityId).where('deleted_at', 'is', null).orderBy('created_at', 'desc').execute();
    },
    async get(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('documents', 'view');
      return db.selectFrom('documents').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    },
    async add(arg: unknown) {
      const d = z.object({ entityType: z.enum(['member', 'loan', 'voucher', 'staff', 'project']), entityId: z.string(), name: z.string().min(1), docType: z.string().optional().nullable(), mime: z.string(), data: z.string().max(14_000_000, 'File too large (max 10 MB)') }).parse(arg);
      ctx.require('documents', 'create');
      return db.transaction().execute(async (trx) => (await ctx.insert(trx, 'documents', { entity_type: d.entityType, entity_id: d.entityId, name: d.name, doc_type: d.docType ?? null, mime: d.mime, size: Math.round((d.data.length * 3) / 4), data: d.data }, { audit: `Document "${d.name}" attached to ${d.entityType}` })).id);
    },
    async remove(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('documents', 'delete');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'documents', id, 'Document removed'));
      return true;
    },
  };
}

export function searchService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async global(arg: unknown) {
      const { q } = z.object({ q: z.string().min(1) }).parse(arg);
      ctx.requireSession();
      const like = `%${q.trim()}%`;
      const out: { kind: string; id: string; title: string; subtitle: string; path: string }[] = [];
      if (ctx.can('members', 'view')) {
        const rows = await scoped(ctx, db.selectFrom('members as m').innerJoin('samities as s', 's.id', 'm.samity_id').select(['m.id', 'm.name', 'm.member_no', 'm.mobile', 's.name as samity']).where('m.deleted_at', 'is', null).where((eb) => eb.or([eb('m.name', 'like', like), eb('m.member_no', 'like', like), eb('m.mobile', 'like', like), eb('m.nid', 'like', like), eb('m.name_bn', 'like', like)])), 'm.branch_id', 'm.samity_id').limit(8).execute();
        for (const r of rows) out.push({ kind: 'member', id: r.id, title: r.name, subtitle: `${r.member_no} · ${r.samity}`, path: `/members/${r.id}` });
      }
      if (ctx.can('loans', 'view')) {
        const rows = await scoped(ctx, db.selectFrom('loans as l').innerJoin('members as m', 'm.id', 'l.member_id').select(['l.id', 'l.loan_no', 'l.status', 'm.name']).where('l.deleted_at', 'is', null).where((eb) => eb.or([eb('l.loan_no', 'like', like), eb('m.name', 'like', like)])), 'l.branch_id', 'l.samity_id').limit(6).execute();
        for (const r of rows) out.push({ kind: 'loan', id: r.id, title: r.loan_no, subtitle: `${r.name} · ${r.status}`, path: `/loans/${r.id}` });
      }
      if (ctx.can('accounts', 'view')) {
        const rows = await scoped(ctx, db.selectFrom('vouchers').select(['id', 'voucher_no', 'narration', 'voucher_date']).where('deleted_at', 'is', null).where((eb) => eb.or([eb('voucher_no', 'like', like), eb('narration', 'like', like)])), 'branch_id').limit(6).execute();
        for (const r of rows) out.push({ kind: 'voucher', id: r.id, title: r.voucher_no, subtitle: `${r.voucher_date} · ${r.narration ?? ''}`, path: `/accounts/vouchers/${r.id}` });
      }
      if (ctx.can('samity', 'view')) {
        const rows = await scoped(ctx, db.selectFrom('samities').select(['id', 'name', 'code', 'village']).where('deleted_at', 'is', null).where((eb) => eb.or([eb('name', 'like', like), eb('code', 'like', like), eb('village', 'like', like)])), 'branch_id', 'id').limit(5).execute();
        for (const r of rows) out.push({ kind: 'samity', id: r.id, title: r.name, subtitle: `${r.code} · ${r.village ?? ''}`, path: `/samity/${r.id}` });
      }
      if (ctx.can('hr', 'view')) {
        const rows = await db.selectFrom('staff').select(['id', 'name', 'staff_no', 'designation']).where('deleted_at', 'is', null).where((eb) => eb.or([eb('name', 'like', like), eb('staff_no', 'like', like)])).limit(5).execute();
        for (const r of rows) out.push({ kind: 'staff', id: r.id, title: r.name, subtitle: `${r.staff_no} · ${r.designation}`, path: `/hr/staff/${r.id}` });
      }
      return out;
    },
  };
}

const MEMBER_FIELDS = ['samity_code', 'name', 'name_bn', 'guardian_name', 'gender', 'dob', 'nid', 'mobile', 'district', 'upazila', 'union_name', 'village', 'occupation', 'monthly_income', 'nominee_name', 'nominee_relation'] as const;
const LOAN_FIELDS = ['member_no', 'product_code', 'principal', 'disbursed_on', 'outstanding_principal'] as const;
const OB_FIELDS = ['account_code', 'branch_code', 'debit', 'credit'] as const;

export function importService(ctx: Ctx) {
  const db = ctx.db;
  type Kind = 'members' | 'loans' | 'opening_balances';
  const fieldsOf = (k: Kind) => (k === 'members' ? MEMBER_FIELDS : k === 'loans' ? LOAN_FIELDS : OB_FIELDS) as readonly string[];
  const required: Record<Kind, string[]> = { members: ['samity_code', 'name', 'guardian_name', 'dob', 'nid', 'mobile', 'district', 'upazila', 'village', 'occupation', 'nominee_name', 'nominee_relation'], loans: [...LOAN_FIELDS], opening_balances: ['account_code', 'branch_code'] };
  const zArg = z.object({ kind: z.enum(['members', 'loans', 'opening_balances']), rows: z.array(z.record(z.string(), z.unknown())).max(20000), mapping: z.record(z.string(), z.string()) });

  function mapRow(kind: Kind, raw: Record<string, unknown>, mapping: Record<string, string>) {
    const out: Record<string, string> = {};
    for (const f of fieldsOf(kind)) {
      const col = mapping[f];
      const v = col ? raw[col] : undefined;
      out[f] = v === undefined || v === null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
    }
    return out;
  }
  async function validate(kind: Kind, rows: Record<string, string>[]) {
    const samities = new Map((await db.selectFrom('samities').select(['id', 'code']).where('deleted_at', 'is', null).execute()).map((s) => [s.code, s.id]));
    const members = kind === 'loans' ? new Map((await db.selectFrom('members').select(['id', 'member_no']).execute()).map((m) => [m.member_no, m.id])) : new Map<string, string>();
    const products = new Map((await db.selectFrom('loan_products').select(['id', 'code']).execute()).map((p) => [p.code, p.id]));
    const accounts = new Map((await db.selectFrom('accounts').select(['id', 'code']).where('is_group', '=', 0).execute()).map((a) => [a.code, a.id]));
    const branches = new Map((await db.selectFrom('org_units').select(['id', 'code']).execute()).map((b) => [b.code, b.id]));
    return rows.map((r, i) => {
      const errors: string[] = [];
      for (const f of required[kind]) if (!r[f]) errors.push(`${f} is required`);
      if (kind === 'members') {
        if (r.samity_code && !samities.has(r.samity_code)) errors.push(`Unknown samity ${r.samity_code}`);
        if (r.nid && !/^(\d{10}|\d{13}|\d{17})$/.test(r.nid)) errors.push('NID must be 10/13/17 digits');
        if (r.mobile && !/^(\+?88)?01[3-9]\d{8}$/.test(r.mobile.replace(/[\s-]/g, ''))) errors.push('Invalid mobile');
        if (r.dob && !/^\d{4}-\d{2}-\d{2}$/.test(r.dob)) errors.push('DOB must be YYYY-MM-DD');
      }
      if (kind === 'loans') {
        if (r.member_no && !members.has(r.member_no)) errors.push(`Unknown member ${r.member_no}`);
        if (r.product_code && !products.has(r.product_code)) errors.push(`Unknown product ${r.product_code}`);
        try { if (fromTaka(r.outstanding_principal) > fromTaka(r.principal)) errors.push('Outstanding exceeds principal'); } catch { errors.push('Invalid amount'); }
      }
      if (kind === 'opening_balances') {
        if (r.account_code && !accounts.has(r.account_code)) errors.push(`Unknown account ${r.account_code}`);
        if (r.branch_code && !branches.has(r.branch_code)) errors.push(`Unknown branch ${r.branch_code}`);
      }
      return { row: i + 1, data: r, errors, refs: { samityId: samities.get(r.samity_code), memberId: members.get(r.member_no), productId: products.get(r.product_code), accountId: accounts.get(r.account_code), branchId: branches.get(r.branch_code) } };
    });
  }
  return {
    fields(arg: unknown) {
      const { kind } = z.object({ kind: z.enum(['members', 'loans', 'opening_balances']) }).parse(arg);
      return { fields: fieldsOf(kind), required: required[kind] };
    },
    async preview(arg: unknown) {
      const a = zArg.parse(arg);
      ctx.require('import', 'view');
      const res = await validate(a.kind, a.rows.map((r) => mapRow(a.kind, r, a.mapping)));
      return { total: res.length, valid: res.filter((r) => !r.errors.length).length, rows: res.map(({ refs: _r, ...x }) => (void _r, x)) };
    },
    async commit(arg: unknown) {
      const a = zArg.parse(arg);
      ctx.require('import', 'create');
      const res = await validate(a.kind, a.rows.map((r) => mapRow(a.kind, r, a.mapping)));
      const ok = res.filter((r) => !r.errors.length);
      const failed: { row: number; error: string }[] = res.filter((r) => r.errors.length).map((r) => ({ row: r.row, error: r.errors.join('; ') }));
      let imported = 0;
      if (a.kind === 'members') {
        const ms = membersService(ctx);
        for (const r of ok) {
          try {
            await ms.save({ samity_id: r.refs.samityId, name: r.data.name, name_bn: r.data.name_bn || null, guardian_name: r.data.guardian_name, gender: (r.data.gender || 'F').toUpperCase().slice(0, 1), dob: r.data.dob, nid: r.data.nid, mobile: r.data.mobile, district: r.data.district, upazila: r.data.upazila, union_name: r.data.union_name || null, village: r.data.village, occupation: r.data.occupation, monthly_income: r.data.monthly_income ? fromTaka(r.data.monthly_income) : null, nominee_name: r.data.nominee_name, nominee_relation: r.data.nominee_relation });
            imported++;
          } catch (e) {
            failed.push({ row: r.row, error: (e as Error).message });
          }
        }
      } else if (a.kind === 'loans') {
        const holidays = await holidaySet(db);
        for (const r of ok) {
          try {
            await db.transaction().execute(async (trx) => {
              const m = await trx.selectFrom('members').selectAll().where('id', '=', r.refs.memberId!).executeTakeFirstOrThrow();
              const p = await trx.selectFrom('loan_products').selectAll().where('id', '=', r.refs.productId!).executeTakeFirstOrThrow();
              const sam = await trx.selectFrom('samities').select('meeting_day').where('id', '=', m.samity_id).executeTakeFirstOrThrow();
              const b = await trx.selectFrom('org_units').select('code').where('id', '=', m.branch_id).executeTakeFirstOrThrow();
              const principal = fromTaka(r.data.principal);
              let paidP = principal - fromTaka(r.data.outstanding_principal);
              const sched = generateSchedule({ principal, rateBp: p.rate_bp, installments: p.installments, frequency: p.frequency as Frequency, method: p.interest_method as InterestMethod, firstDueDate: firstDueDate(r.data.disbursed_on, p.frequency as Frequency, p.grace_periods, sam.meeting_day), holidays });
              const loanNo = await ctx.nextNumber(trx, `loan.${b.code}`, `${b.code}-L`, 6);
              const l = await ctx.insert(trx, 'loans', { loan_no: loanNo, member_id: m.id, samity_id: m.samity_id, branch_id: m.branch_id, product_id: p.id, cycle: 1, purpose: 'Opening balance import', applied_amount: principal, approved_amount: principal, principal, interest_total: sched.reduce((s, x) => s + x.interest, 0), installment_count: sched.length, installment_amount: sched[0].total, frequency: p.frequency, interest_method: p.interest_method, rate_bp: p.rate_bp, status: 'disbursed', applied_on: r.data.disbursed_on, approved_on: r.data.disbursed_on, disbursed_on: r.data.disbursed_on, first_due_on: sched[0].dueDate, maturity_on: sched[sched.length - 1].dueDate });
              for (const s of sched) {
                const pp = Math.min(paidP, s.principal);
                paidP -= pp;
                const full = pp === s.principal;
                await ctx.insert(trx, 'loan_schedule', { loan_id: l.id, installment_no: s.no, due_date: s.dueDate, principal_due: s.principal, interest_due: s.interest, total_due: s.total, principal_paid: pp, interest_paid: full ? s.interest : 0, status: full ? 'paid' : pp ? 'partial' : 'due' });
              }
              await refreshLoan(ctx, trx, l.id);
            });
            imported++;
          } catch (e) {
            failed.push({ row: r.row, error: (e as Error).message });
          }
        }
      } else {
        const byBranch = new Map<string, { account: string; debit: number; credit: number }[]>();
        for (const r of ok) byBranch.set(r.refs.branchId!, [...(byBranch.get(r.refs.branchId!) ?? []), { account: r.refs.accountId!, debit: fromTaka(r.data.debit || '0'), credit: fromTaka(r.data.credit || '0') }]);
        for (const [branchId, lines] of byBranch) {
          const diff = lines.reduce((s, l) => s + l.debit - l.credit, 0);
          if (diff !== 0) lines.push({ account: `sys:${SYS.capitalFund}`, debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0 });
          await db.transaction().execute((trx) => post(ctx, trx, { type: 'JV', date: ctx.today(), branchId, narration: 'Opening balances (import wizard)', source: 'opening_balance', lines }));
          imported += lines.length;
        }
      }
      await ctx.audit(db, 'import', a.kind, null, null, { imported, failed: failed.length }, `Imported ${imported} ${a.kind} (${failed.length} failed)`);
      if (!imported && failed.length) throw new ServiceError(`Nothing imported – ${failed.length} rows failed validation`);
      return { imported, failed };
    },
  };
}
