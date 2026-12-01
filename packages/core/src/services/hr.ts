import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError } from '../context';
import { diffDays, endOfMonth, weekday, addDays } from '../dates';
import { percentOf, roundDiv } from '../money';
import { post, SYS } from './ledger';
import { scoped } from './common';

export function hrService(ctx: Ctx) {
  const db = ctx.db;
  const salaryVisible = () => ctx.fieldVisible('staff.salary');
  return {
    async staff(arg: unknown) {
      ctx.require('hr', 'view');
      const f = z.object({ branchId: z.string().optional(), q: z.string().optional() }).parse(arg ?? {});
      let q = db.selectFrom('staff as s').innerJoin('org_units as u', 'u.id', 's.org_unit_id').leftJoin('users as us', 'us.id', 's.user_id').selectAll('s').select(['u.name as unit', 'us.username']).where('s.deleted_at', 'is', null);
      q = scoped(ctx, q, 's.org_unit_id');
      if (f.branchId) q = q.where('s.org_unit_id', '=', f.branchId);
      if (f.q) q = q.where((eb) => eb.or([eb('s.name', 'like', `%${f.q}%`), eb('s.staff_no', 'like', `%${f.q}%`)]));
      const rows = await q.orderBy('s.staff_no').execute();
      return rows.map((r) => (salaryVisible() ? r : { ...r, basic_salary: 0, house_rent: 0, medical: 0, conveyance: 0 }));
    },
    async staffDetail(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('hr', 'view');
      const s = await db.selectFrom('staff as s').innerJoin('org_units as u', 'u.id', 's.org_unit_id').selectAll('s').select('u.name as unit').where('s.id', '=', id).executeTakeFirstOrThrow();
      const [postings, leaves, advances, payslips, attendance] = await Promise.all([
        db.selectFrom('staff_postings as p').innerJoin('org_units as u', 'u.id', 'p.org_unit_id').selectAll('p').select('u.name as unit').where('p.staff_id', '=', id).orderBy('p.from_date', 'desc').execute(),
        db.selectFrom('leave_requests').selectAll().where('staff_id', '=', id).orderBy('from_date', 'desc').execute(),
        db.selectFrom('staff_advances').selectAll().where('staff_id', '=', id).orderBy('advance_date', 'desc').execute(),
        db.selectFrom('payslips as p').innerJoin('payroll_runs as r', 'r.id', 'p.run_id').selectAll('p').select(['r.month', 'r.status as run_status']).where('p.staff_id', '=', id).orderBy('r.month', 'desc').execute(),
        db.selectFrom('attendance').select(['status', db.fn.countAll<number>().as('n')]).where('staff_id', '=', id).where('att_date', '>=', addDays(ctx.today(), -30)).groupBy('status').execute(),
      ]);
      const hide = !salaryVisible();
      return { staff: hide ? { ...s, basic_salary: 0, house_rent: 0, medical: 0, conveyance: 0, nid: ctx.fieldVisible('staff.nid') ? s.nid : null } : s, postings, leaves, advances, payslips: hide ? [] : payslips, attendance, salaryHidden: hide };
    },
    async saveStaff(arg: unknown) {
      const s = z.object({ id: z.string().optional(), name: z.string().min(3), name_bn: z.string().optional().nullable(), designation: z.string().min(2), org_unit_id: z.string(), joined_on: z.string(), mobile: z.string().optional().nullable(), nid: z.string().optional().nullable(), gender: z.string().optional().nullable(), basic_salary: z.number().int().min(0), house_rent: z.number().int().min(0), medical: z.number().int().min(0), conveyance: z.number().int().min(0), pf_bp: z.number().int().min(0).max(2000), tax_bp: z.number().int().min(0).max(3000), bank_account: z.string().optional().nullable(), blood_group: z.string().optional().nullable(), address: z.string().optional().nullable(), photo: z.string().optional().nullable() }).parse(arg);
      ctx.require('hr', s.id ? 'edit' : 'create');
      const { id, ...rest } = s;
      const row: Record<string, string | number | null> = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v === undefined ? null : (v as string | number | null)]));
      return db.transaction().execute(async (trx) => {
        if (id) {
          const cur = await trx.selectFrom('staff').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          if (!salaryVisible()) for (const k of ['basic_salary', 'house_rent', 'medical', 'conveyance']) row[k] = (cur as unknown as Record<string, number>)[k];
          if (cur.org_unit_id !== s.org_unit_id) throw new ServiceError('Use “Transfer” to change posting');
          await ctx.update(trx, 'staff', id, row, { audit: `Staff ${s.name} updated` });
          return id;
        }
        const no = await ctx.nextNumber(trx, 'staff', 'EMP-', 4);
        const ins = await ctx.insert(trx, 'staff', { ...row, staff_no: no, status: 'active' }, { audit: `Staff ${s.name} (${no}) joined` });
        await ctx.insert(trx, 'staff_postings', { staff_id: ins.id, org_unit_id: s.org_unit_id, from_date: s.joined_on, note: 'Joining' });
        return ins.id;
      });
    },
    async transfer(arg: unknown) {
      const t = z.object({ staffId: z.string(), toUnitId: z.string(), date: z.string(), note: z.string().optional().nullable() }).parse(arg);
      ctx.require('hr', 'edit');
      await db.transaction().execute(async (trx) => {
        const s = await trx.selectFrom('staff').selectAll().where('id', '=', t.staffId).executeTakeFirstOrThrow();
        const open = await trx.selectFrom('staff_postings').select('id').where('staff_id', '=', s.id).where('to_date', 'is', null).execute();
        for (const o of open) await ctx.update(trx, 'staff_postings', o.id, { to_date: addDays(t.date, -1) });
        await ctx.insert(trx, 'staff_postings', { staff_id: s.id, org_unit_id: t.toUnitId, from_date: t.date, note: t.note ?? 'Transfer' });
        await ctx.update(trx, 'staff', s.id, { org_unit_id: t.toUnitId }, { audit: `Staff ${s.name} transferred` });
        if (s.user_id) await ctx.update(trx, 'users', s.user_id, { org_unit_id: t.toUnitId });
      });
      return true;
    },
    async attendance(arg: unknown) {
      ctx.require('attendance', 'view');
      const { date, branchId } = z.object({ date: z.string(), branchId: z.string().optional() }).parse(arg);
      let q = db.selectFrom('staff as s').innerJoin('org_units as u', 'u.id', 's.org_unit_id').leftJoin('attendance as a', (j) => j.onRef('a.staff_id', '=', 's.id').on('a.att_date', '=', date).on('a.deleted_at', 'is', null))
        .select(['s.id', 's.staff_no', 's.name', 's.designation', 'u.name as unit', 'a.id as att_id', 'a.status', 'a.in_time', 'a.out_time']).where('s.status', '=', 'active').where('s.deleted_at', 'is', null);
      q = scoped(ctx, q, 's.org_unit_id');
      if (branchId) q = q.where('s.org_unit_id', '=', branchId);
      return q.orderBy('s.staff_no').execute();
    },
    async markAttendance(arg: unknown) {
      const a = z.object({ date: z.string(), entries: z.array(z.object({ staffId: z.string(), status: z.enum(['present', 'absent', 'late', 'leave', 'field']), inTime: z.string().optional().nullable() })) }).parse(arg);
      ctx.require('attendance', 'create');
      if (weekday(a.date) === 5) throw new ServiceError('Friday is the weekly holiday');
      await db.transaction().execute(async (trx) => {
        for (const e of a.entries) {
          const cur = await trx.selectFrom('attendance').select('id').where('staff_id', '=', e.staffId).where('att_date', '=', a.date).where('deleted_at', 'is', null).executeTakeFirst();
          if (cur) await ctx.update(trx, 'attendance', cur.id, { status: e.status, in_time: e.inTime ?? null });
          else await ctx.insert(trx, 'attendance', { staff_id: e.staffId, att_date: a.date, status: e.status, in_time: e.inTime ?? null });
        }
        await ctx.audit(trx, 'attendance', 'attendance', a.date, null, { count: a.entries.length }, `Attendance saved for ${a.date}`);
      });
      return true;
    },
    async leaves(arg: unknown) {
      ctx.require('attendance', 'view');
      const { status } = z.object({ status: z.string().optional() }).parse(arg ?? {});
      let q = db.selectFrom('leave_requests as l').innerJoin('staff as s', 's.id', 'l.staff_id').innerJoin('org_units as u', 'u.id', 's.org_unit_id').selectAll('l').select(['s.name', 's.designation', 'u.name as unit']).where('l.deleted_at', 'is', null);
      q = scoped(ctx, q, 's.org_unit_id');
      if (status) q = q.where('l.status', '=', status);
      return q.orderBy('l.from_date', 'desc').execute();
    },
    async requestLeave(arg: unknown) {
      const l = z.object({ staffId: z.string(), type: z.enum(['casual', 'sick', 'earned', 'maternity', 'unpaid']), from: z.string(), to: z.string(), reason: z.string().min(3) }).parse(arg);
      ctx.require('attendance', 'create');
      if (l.to < l.from) throw new ServiceError('End date is before start date');
      const days = diffDays(l.to, l.from) + 1;
      await db.transaction().execute((trx) => ctx.insert(trx, 'leave_requests', { staff_id: l.staffId, leave_type: l.type, from_date: l.from, to_date: l.to, days, reason: l.reason, status: 'pending' }, { audit: `Leave requested (${days} days)` }));
      return true;
    },
    async decideLeave(arg: unknown) {
      const { id, approve } = z.object({ id: z.string(), approve: z.boolean() }).parse(arg);
      ctx.require('attendance', 'approve');
      await db.transaction().execute(async (trx) => {
        const l = await trx.selectFrom('leave_requests').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        await ctx.update(trx, 'leave_requests', id, { status: approve ? 'approved' : 'rejected', decided_by: ctx.userId, decided_at: ctx.nowIso() }, { audit: `Leave ${approve ? 'approved' : 'rejected'}` });
        if (approve) for (let d = l.from_date; d <= l.to_date; d = addDays(d, 1)) {
          if (weekday(d) === 5) continue;
          const cur = await trx.selectFrom('attendance').select('id').where('staff_id', '=', l.staff_id).where('att_date', '=', d).executeTakeFirst();
          if (cur) await ctx.update(trx, 'attendance', cur.id, { status: 'leave' });
          else await ctx.insert(trx, 'attendance', { staff_id: l.staff_id, att_date: d, status: 'leave' });
        }
      });
      return true;
    },
    async addAdvance(arg: unknown) {
      const a = z.object({ staffId: z.string(), amount: z.number().int().positive(), monthly: z.number().int().positive(), date: z.string(), note: z.string().optional().nullable() }).parse(arg);
      ctx.require('payroll', 'create');
      return db.transaction().execute(async (trx) => {
        const s = await trx.selectFrom('staff').select(['org_unit_id', 'name']).where('id', '=', a.staffId).executeTakeFirstOrThrow();
        await ctx.insert(trx, 'staff_advances', { staff_id: a.staffId, amount: a.amount, advance_date: a.date, monthly_deduction: a.monthly, balance: a.amount, note: a.note ?? null }, { audit: `Salary advance ৳${a.amount / 100} to ${s.name}` });
        await post(ctx, trx, { type: 'PV', date: a.date, branchId: s.org_unit_id, narration: `Salary advance – ${s.name}`, source: 'staff_advance', lines: [{ account: `sys:${SYS.staffAdvance}`, debit: a.amount }, { account: `sys:${SYS.cash}`, credit: a.amount }] });
        return true;
      });
    },
    async payrollRuns() {
      ctx.require('payroll', 'view');
      return db.selectFrom('payroll_runs').selectAll().where('deleted_at', 'is', null).orderBy('month', 'desc').execute();
    },
    async payrollRun(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('payroll', 'view');
      const run = await db.selectFrom('payroll_runs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
      const slips = await db.selectFrom('payslips as p').innerJoin('staff as s', 's.id', 'p.staff_id').innerJoin('org_units as u', 'u.id', 's.org_unit_id').selectAll('p').select(['s.name', 's.staff_no', 's.designation', 'u.name as unit', 's.bank_account']).where('p.run_id', '=', id).orderBy('s.staff_no').execute();
      return { run, slips };
    },
    /** Generate (or regenerate) a draft payroll with attendance, collection-linked incentive, advances, PF and tax. */
    async generatePayroll(arg: unknown) {
      const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(arg);
      ctx.require('payroll', 'create');
      const from = month + '-01';
      const to = endOfMonth(from);
      return db.transaction().execute(async (trx) => {
        const existing = await trx.selectFrom('payroll_runs').selectAll().where('month', '=', month).where('deleted_at', 'is', null).executeTakeFirst();
        if (existing?.status === 'posted') throw new ServiceError(`Payroll for ${month} is already posted`);
        let runId = existing?.id;
        if (runId) await trx.deleteFrom('payslips').where('run_id', '=', runId).execute();
        else runId = (await ctx.insert(trx, 'payroll_runs', { month, status: 'draft' }, { audit: `Payroll ${month} generated` })).id;
        const staff = await trx.selectFrom('staff').selectAll().where('status', '=', 'active').where('deleted_at', 'is', null).where('joined_on', '<=', to).execute();
        let workDays = 0;
        for (let d = from; d <= to; d = addDays(d, 1)) if (weekday(d) !== 5) workDays++;
        let tg = 0, td = 0, tn = 0;
        for (const s of staff) {
          const att = await trx.selectFrom('attendance').select(['status', trx.fn.countAll<number>().as('n')]).where('staff_id', '=', s.id).where('att_date', '>=', from).where('att_date', '<=', to).groupBy('status').execute();
          const absent = Number(att.find((a) => a.status === 'absent')?.n ?? 0);
          const present = workDays - absent;
          // incentive: 1% of loan collections by the officer's samities in the month, capped at 30% of basic
          const coll = s.user_id ? await trx.selectFrom('loan_payments').select((eb) => eb.fn.coalesce(eb.fn.sum<number>('amount'), sql<number>`0`).as('c')).where('collector_id', '=', s.user_id).where('paid_on', '>=', from).where('paid_on', '<=', to).where('reversed', '=', 0).executeTakeFirst() : undefined;
          const incentive = Math.min(percentOf(Number(coll?.c ?? 0), 100), percentOf(s.basic_salary, 3000));
          const absentDeduction = roundDiv(s.basic_salary * absent, 30);
          const gross = s.basic_salary + s.house_rent + s.medical + s.conveyance + incentive;
          const adv = await trx.selectFrom('staff_advances').selectAll().where('staff_id', '=', s.id).where('balance', '>', 0).execute();
          const advanceDeduction = adv.reduce((sum, a) => sum + Math.min(a.monthly_deduction, a.balance), 0);
          const pf = percentOf(s.basic_salary, s.pf_bp);
          const tax = percentOf(gross, s.tax_bp);
          const net = gross - advanceDeduction - pf - tax - absentDeduction;
          await ctx.insert(trx, 'payslips', { run_id: runId, staff_id: s.id, basic: s.basic_salary, house_rent: s.house_rent, medical: s.medical, conveyance: s.conveyance, incentive, gross, advance_deduction: advanceDeduction, pf, tax, other_deduction: absentDeduction, net, present_days: present, absent_days: absent, org_unit_id: s.org_unit_id });
          tg += gross; td += gross - net; tn += net;
        }
        await ctx.update(trx, 'payroll_runs', runId, { total_gross: tg, total_deduction: td, total_net: tn, staff_count: staff.length });
        return runId;
      });
    },
    async postPayroll(arg: unknown) {
      const { id, method } = z.object({ id: z.string(), method: z.enum(['bank', 'cash']).default('bank') }).parse(arg);
      ctx.require('payroll', 'approve');
      return db.transaction().execute(async (trx) => {
        const run = await trx.selectFrom('payroll_runs').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        if (run.status === 'posted') throw new ServiceError('Already posted');
        const slips = await trx.selectFrom('payslips').selectAll().where('run_id', '=', id).execute();
        const date = endOfMonth(run.month + '-01');
        const byUnit = new Map<string, typeof slips>();
        for (const s of slips) byUnit.set(s.org_unit_id ?? '', [...(byUnit.get(s.org_unit_id ?? '') ?? []), s]);
        let firstVoucher: string | null = null;
        for (const [unit, list] of byUnit) {
          const sum = (k: keyof (typeof list)[number]) => list.reduce((a, s) => a + Number(s[k]), 0);
          const salary = sum('basic') + sum('house_rent') + sum('medical') + sum('conveyance') - sum('other_deduction');
          const v = await post(ctx, trx, { type: 'PV', date, branchId: unit, narration: `Payroll ${run.month}`, source: 'payroll', sourceId: run.id, method, lines: [
            { account: `sys:${SYS.salaryExp}`, debit: salary }, { account: `sys:${SYS.incentiveExp}`, debit: sum('incentive') },
            { account: `sys:${SYS.staffAdvance}`, credit: sum('advance_deduction') }, { account: `sys:${SYS.pfPayable}`, credit: sum('pf') }, { account: `sys:${SYS.taxPayable}`, credit: sum('tax') },
            { account: `sys:${method === 'bank' ? SYS.bank : SYS.cash}`, credit: sum('net') },
          ] });
          firstVoucher ??= v;
        }
        for (const s of slips) {
          let left = s.advance_deduction;
          for (const a of await trx.selectFrom('staff_advances').selectAll().where('staff_id', '=', s.staff_id).where('balance', '>', 0).orderBy('advance_date').execute()) {
            if (left <= 0) break;
            const take = Math.min(left, a.balance, a.monthly_deduction);
            left -= take;
            await ctx.update(trx, 'staff_advances', a.id, { balance: a.balance - take });
          }
        }
        await ctx.update(trx, 'payroll_runs', id, { status: 'posted', posted_at: ctx.nowIso(), voucher_id: firstVoucher }, { audit: `Payroll ${run.month} posted ৳${run.total_net / 100}` });
        return true;
      });
    },
  };
}
