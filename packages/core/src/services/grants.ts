import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError } from '../context';
import { post, SYS } from './ledger';

export function grantsService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async donors() {
      ctx.require('grants', 'view');
      return db.selectFrom('donors as d').selectAll('d').select((eb) => [
        eb.selectFrom('projects as p').select((e) => e.fn.countAll<number>().as('c')).whereRef('p.donor_id', '=', 'd.id').where('p.deleted_at', 'is', null).as('projects'),
        eb.selectFrom('projects as p').select((e) => e.fn.coalesce(e.fn.sum<number>('p.budget_total'), sql<number>`0`).as('c')).whereRef('p.donor_id', '=', 'd.id').where('p.deleted_at', 'is', null).as('committed'),
      ]).where('d.deleted_at', 'is', null).orderBy('d.name').execute();
    },
    async saveDonor(arg: unknown) {
      const d = z.object({ id: z.string().optional(), code: z.string().min(2), name: z.string().min(2), country: z.string().optional().nullable(), contact_person: z.string().optional().nullable(), email: z.string().email().optional().nullable().or(z.literal('')), phone: z.string().optional().nullable(), kind: z.string().optional().nullable() }).parse(arg);
      ctx.require('grants', d.id ? 'edit' : 'create');
      const { id, ...rest } = d;
      const row = { ...rest, country: rest.country ?? null, contact_person: rest.contact_person ?? null, email: rest.email || null, phone: rest.phone ?? null, kind: rest.kind ?? null };
      await db.transaction().execute(async (trx) => {
        if (id) await ctx.update(trx, 'donors', id, row, { audit: `Donor ${d.name} updated` });
        else {
          const ins = await ctx.insert(trx, 'donors', row, { audit: `Donor ${d.name} added` });
          await ctx.insert(trx, 'funds', { code: `F-${d.code}`, name: `${d.name} Fund`, donor_id: ins.id, is_default: 0 });
        }
      });
      return true;
    },
    async projects() {
      ctx.require('grants', 'view');
      return db.selectFrom('projects as p').innerJoin('donors as d', 'd.id', 'p.donor_id').selectAll('p').select(['d.name as donor'])
        .select((eb) => [
          eb.selectFrom('project_expenses as e').select((e) => e.fn.coalesce(e.fn.sum<number>('e.amount'), sql<number>`0`).as('s')).whereRef('e.project_id', '=', 'p.id').where('e.deleted_at', 'is', null).as('spent'),
          eb.selectFrom('beneficiaries as b').select((e) => e.fn.countAll<number>().as('s')).whereRef('b.project_id', '=', 'p.id').where('b.deleted_at', 'is', null).as('beneficiaries'),
        ]).where('p.deleted_at', 'is', null).orderBy('p.start_on', 'desc').execute();
    },
    async project(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('grants', 'view');
      const p = await db.selectFrom('projects as p').innerJoin('donors as d', 'd.id', 'p.donor_id').selectAll('p').select(['d.name as donor', 'd.country as donor_country']).where('p.id', '=', id).executeTakeFirstOrThrow();
      const [lines, expenses, beneficiaries, activities, indicators] = await Promise.all([
        db.selectFrom('budget_lines as l').selectAll('l').select((eb) => eb.selectFrom('project_expenses as e').select((e) => e.fn.coalesce(e.fn.sum<number>('e.amount'), sql<number>`0`).as('s')).whereRef('e.budget_line_id', '=', 'l.id').where('e.deleted_at', 'is', null).as('spent')).where('l.project_id', '=', id).where('l.deleted_at', 'is', null).orderBy('l.code').execute(),
        db.selectFrom('project_expenses as e').innerJoin('budget_lines as l', 'l.id', 'e.budget_line_id').selectAll('e').select(['l.name as line', 'l.code as line_code']).where('e.project_id', '=', id).where('e.deleted_at', 'is', null).orderBy('e.expense_date', 'desc').execute(),
        db.selectFrom('beneficiaries as b').innerJoin('members as m', 'm.id', 'b.member_id').innerJoin('samities as s', 's.id', 'm.samity_id').select(['b.id', 'b.enrolled_on', 'b.category', 'b.status', 'm.name', 'm.member_no', 'm.gender', 'm.village', 'm.district', 's.name as samity', 'm.id as member_id']).where('b.project_id', '=', id).where('b.deleted_at', 'is', null).orderBy('m.name').execute(),
        db.selectFrom('project_activities').selectAll().where('project_id', '=', id).where('deleted_at', 'is', null).orderBy('activity_date', 'desc').execute(),
        db.selectFrom('indicators').selectAll().where('project_id', '=', id).where('deleted_at', 'is', null).execute(),
      ]);
      return { project: p, lines, expenses, beneficiaries, activities, indicators };
    },
    async saveProject(arg: unknown) {
      const p = z.object({ id: z.string().optional(), code: z.string().min(2), name: z.string().min(3), name_bn: z.string().optional().nullable(), donor_id: z.string(), start_on: z.string(), end_on: z.string(), description: z.string().optional().nullable(), districts: z.string().optional().nullable(), agreement_no: z.string().optional().nullable(), sector: z.string().optional().nullable(),
        lines: z.array(z.object({ id: z.string().optional(), code: z.string(), name: z.string().min(2), amount: z.number().int().positive() })).min(1, 'Add at least one budget line') }).parse(arg);
      ctx.require('grants', p.id ? 'edit' : 'create');
      if (p.end_on <= p.start_on) throw new ServiceError('End date must be after start date');
      return db.transaction().execute(async (trx) => {
        const fund = await trx.selectFrom('funds').select('id').where('donor_id', '=', p.donor_id).executeTakeFirst();
        const total = p.lines.reduce((s, l) => s + l.amount, 0);
        const row = { code: p.code, name: p.name, name_bn: p.name_bn ?? null, donor_id: p.donor_id, fund_id: fund?.id ?? null, start_on: p.start_on, end_on: p.end_on, description: p.description ?? null, districts: p.districts ?? null, agreement_no: p.agreement_no ?? null, sector: p.sector ?? null, budget_total: total };
        let id = p.id;
        if (id) await ctx.update(trx, 'projects', id, row, { audit: `Project ${p.name} updated` });
        else id = (await ctx.insert(trx, 'projects', { ...row, status: 'active' }, { audit: `Project ${p.name} created` })).id;
        const cur = await trx.selectFrom('budget_lines').select('id').where('project_id', '=', id).where('deleted_at', 'is', null).execute();
        for (const c of cur) if (!p.lines.some((l) => l.id === c.id)) {
          const used = await trx.selectFrom('project_expenses').select('id').where('budget_line_id', '=', c.id).where('deleted_at', 'is', null).executeTakeFirst();
          if (used) throw new ServiceError('A budget line with expenses cannot be removed');
          await ctx.update(trx, 'budget_lines', c.id, { deleted_at: ctx.nowIso() });
        }
        for (const l of p.lines) {
          if (l.id) await ctx.update(trx, 'budget_lines', l.id, { code: l.code, name: l.name, amount: l.amount });
          else await ctx.insert(trx, 'budget_lines', { project_id: id, code: l.code, name: l.name, amount: l.amount });
        }
        return id;
      });
    },
    async setProjectStatus(arg: unknown) {
      const { id, status } = z.object({ id: z.string(), status: z.enum(['active', 'closed', 'suspended']) }).parse(arg);
      ctx.require('grants', 'approve');
      await db.transaction().execute((trx) => ctx.update(trx, 'projects', id, { status }, { audit: `Project status → ${status}` }));
      return true;
    },
    async receiveGrant(arg: unknown) {
      const g = z.object({ projectId: z.string(), amount: z.number().int().positive(), date: z.string(), branchId: z.string(), txnRef: z.string().optional().nullable() }).parse(arg);
      ctx.require('grants', 'create');
      return db.transaction().execute(async (trx) => {
        const p = await trx.selectFrom('projects').selectAll().where('id', '=', g.projectId).executeTakeFirstOrThrow();
        await post(ctx, trx, { type: 'RV', date: g.date, branchId: g.branchId, fundId: p.fund_id, narration: `Grant tranche received – ${p.name}`, source: 'grant_receipt', sourceId: p.id, method: 'bank', txnRef: g.txnRef, lines: [{ account: `sys:${SYS.bank}`, debit: g.amount }, { account: `sys:${SYS.grantIncome}`, credit: g.amount }] });
        await ctx.update(trx, 'projects', p.id, { grant_received: p.grant_received + g.amount }, { audit: `Grant ৳${g.amount / 100} received for ${p.name}` });
        return true;
      });
    },
    async addExpense(arg: unknown) {
      const e = z.object({ projectId: z.string(), budgetLineId: z.string(), date: z.string(), amount: z.number().int().positive(), description: z.string().min(3), branchId: z.string(), method: z.enum(['cash', 'bank']).default('bank') }).parse(arg);
      ctx.require('grants', 'create');
      return db.transaction().execute(async (trx) => {
        const p = await trx.selectFrom('projects').selectAll().where('id', '=', e.projectId).executeTakeFirstOrThrow();
        if (p.status !== 'active') throw new ServiceError('Project is not active');
        const line = await trx.selectFrom('budget_lines').selectAll().where('id', '=', e.budgetLineId).executeTakeFirstOrThrow();
        const spent = await trx.selectFrom('project_expenses').select((eb) => eb.fn.coalesce(eb.fn.sum<number>('amount'), sql<number>`0`).as('s')).where('budget_line_id', '=', line.id).where('deleted_at', 'is', null).executeTakeFirstOrThrow();
        if (Number(spent.s) + e.amount > line.amount) throw new ServiceError(`Exceeds budget line "${line.name}". Remaining ৳${((line.amount - Number(spent.s)) / 100).toLocaleString('en-IN')}`);
        const vId = await post(ctx, trx, { type: 'PV', date: e.date, branchId: e.branchId, fundId: p.fund_id, narration: `${p.code} · ${line.name}: ${e.description}`, source: 'project_expense', sourceId: p.id, method: e.method, lines: [{ account: line.account_id ?? `sys:${SYS.programExp}`, debit: e.amount }, { account: `sys:${e.method === 'bank' ? SYS.bank : SYS.cash}`, credit: e.amount }] });
        return (await ctx.insert(trx, 'project_expenses', { project_id: p.id, budget_line_id: line.id, expense_date: e.date, amount: e.amount, description: e.description, voucher_id: vId, branch_id: e.branchId }, { audit: `Project expense ৳${e.amount / 100}` })).id;
      });
    },
    async addBeneficiaries(arg: unknown) {
      const b = z.object({ projectId: z.string(), memberIds: z.array(z.string()).min(1), category: z.string().default('Primary') }).parse(arg);
      ctx.require('grants', 'edit');
      let added = 0;
      await db.transaction().execute(async (trx) => {
        for (const m of b.memberIds) {
          const ex = await trx.selectFrom('beneficiaries').select('id').where('project_id', '=', b.projectId).where('member_id', '=', m).where('deleted_at', 'is', null).executeTakeFirst();
          if (ex) continue;
          await ctx.insert(trx, 'beneficiaries', { project_id: b.projectId, member_id: m, enrolled_on: ctx.today(), category: b.category, status: 'active' });
          added++;
        }
        await ctx.audit(trx, 'enroll', 'beneficiaries', b.projectId, null, { added }, `${added} beneficiaries enrolled`);
      });
      return added;
    },
    async addActivity(arg: unknown) {
      const a = z.object({ projectId: z.string(), date: z.string(), title: z.string().min(3), description: z.string().optional().nullable(), location: z.string().optional().nullable(), male: z.number().int().min(0), female: z.number().int().min(0), photo: z.string().optional().nullable() }).parse(arg);
      ctx.require('grants', 'create');
      await db.transaction().execute((trx) => ctx.insert(trx, 'project_activities', { project_id: a.projectId, activity_date: a.date, title: a.title, description: a.description ?? null, location: a.location ?? null, participants_male: a.male, participants_female: a.female, photo: a.photo ?? null }, { audit: `Activity "${a.title}" logged` }));
      return true;
    },
    async saveIndicator(arg: unknown) {
      const i = z.object({ id: z.string().optional(), projectId: z.string(), name: z.string().min(3), unit: z.string().optional().nullable(), baseline: z.number().int().min(0), target: z.number().int().positive(), achieved: z.number().int().min(0) }).parse(arg);
      ctx.require('grants', 'edit');
      await db.transaction().execute(async (trx) => {
        const row = { project_id: i.projectId, name: i.name, unit: i.unit ?? null, baseline: i.baseline, target: i.target, achieved: i.achieved };
        if (i.id) await ctx.update(trx, 'indicators', i.id, row, { audit: `Indicator ${i.name} updated` });
        else await ctx.insert(trx, 'indicators', row, { audit: `Indicator ${i.name} added` });
      });
      return true;
    },
    /** Donor report dataset: financial (budget vs actual), beneficiaries, activities, indicators. */
    async donorReport(arg: unknown) {
      const { id, from, to } = z.object({ id: z.string(), from: z.string().optional(), to: z.string().optional() }).parse(arg);
      ctx.require('reports_donor', 'view');
      const d = await this.project({ id });
      const inRange = (dt: string) => (!from || dt >= from) && (!to || dt <= to);
      const exp = d.expenses.filter((e) => inRange(e.expense_date));
      const byLine = d.lines.map((l) => {
        const period = exp.filter((e) => e.budget_line_id === l.id).reduce((s, e) => s + e.amount, 0);
        return { code: l.code, name: l.name, budget: l.amount, period, cumulative: Number(l.spent), balance: l.amount - Number(l.spent), utilization: l.amount ? Number(l.spent) / l.amount : 0 };
      });
      const ben = d.beneficiaries;
      return {
        project: d.project, from: from ?? d.project.start_on, to: to ?? ctx.today(), byLine,
        totals: { budget: d.project.budget_total, period: exp.reduce((s, e) => s + e.amount, 0), cumulative: byLine.reduce((s, l) => s + l.cumulative, 0), received: d.project.grant_received },
        beneficiaries: { total: ben.length, female: ben.filter((b) => b.gender === 'F').length, male: ben.filter((b) => b.gender === 'M').length, byDistrict: Object.entries(ben.reduce<Record<string, number>>((acc, b) => ((acc[b.district ?? '—'] = (acc[b.district ?? '—'] ?? 0) + 1), acc), {})).map(([district, n]) => ({ district, n })) },
        activities: d.activities.filter((a) => inRange(a.activity_date)), indicators: d.indicators,
      };
    },
  };
}
