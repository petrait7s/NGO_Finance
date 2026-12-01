import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError, type Trx } from '../context';
import { addDays, addMonths, nextWeekday } from '../dates';
import { allocatePayment, generateSchedule, scheduleTotals, settlementQuote, adjustToWorkingDay, type Frequency, type InterestMethod, type ScheduleState } from '../loan-math';
import { percentOf, type Paisa } from '../money';
import { zMethod, type PaymentMethod } from '../validation';
import { methodAccount, post, reverse, SYS } from './ledger';
import { scoped } from './common';

const ACTIVE_PIPELINE = ['applied', 'pending_approval', 'approved'];

export async function holidaySet(trx: Trx): Promise<Set<string>> {
  const rows = await trx.selectFrom('holidays').select('date').where('deleted_at', 'is', null).execute();
  return new Set(rows.map((r) => r.date));
}

async function scheduleState(trx: Trx, loanId: string): Promise<(ScheduleState & { id: string })[]> {
  const rows = await trx.selectFrom('loan_schedule').selectAll().where('loan_id', '=', loanId).where('deleted_at', 'is', null).orderBy('installment_no').execute();
  return rows.map((r) => ({ id: r.id, no: r.installment_no, dueDate: r.due_date, principalDue: r.principal_due, interestDue: r.interest_due, principalPaid: r.principal_paid, interestPaid: r.interest_paid }));
}

/** Recompute the denormalised loan balances from its schedule. */
export async function refreshLoan(ctx: Ctx, trx: Trx, loanId: string, asOf = ctx.today()) {
  await trx
    .updateTable('loans')
    .set({
      outstanding_principal: sql`(SELECT COALESCE(SUM(principal_due - principal_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.status <> 'written_off')`,
      outstanding_interest: sql`(SELECT COALESCE(SUM(interest_due - interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.status <> 'written_off')`,
      paid_principal: sql`(SELECT COALESCE(SUM(principal_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL)`,
      paid_interest: sql`(SELECT COALESCE(SUM(interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL)`,
      overdue_amount: sql`(SELECT COALESCE(SUM(total_due - principal_paid - interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.status <> 'written_off')`,
      overdue_principal: sql`(SELECT COALESCE(SUM(principal_due - principal_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.status <> 'written_off')`,
      advance_balance: sql`(SELECT COALESCE(SUM(principal_paid + interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date > ${asOf})`,
      days_overdue: sql`COALESCE((SELECT CAST(julianday(${asOf}) - julianday(MIN(due_date)) AS INTEGER) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.total_due > s.principal_paid + s.interest_paid AND s.status <> 'written_off'), 0)`,
      next_due_on: sql`(SELECT MIN(due_date) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.total_due > s.principal_paid + s.interest_paid AND s.status <> 'written_off')`,
    } as never)
    .where('id', '=', loanId)
    .execute();
}

/** Bulk refresh of every disbursed loan – run at start-up so PAR/overdue reflect "today". */
export async function refreshAllLoans(ctx: Ctx, asOf = ctx.today()) {
  await sql`UPDATE loans SET
    overdue_amount = (SELECT COALESCE(SUM(total_due - principal_paid - interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.status <> 'written_off'),
    overdue_principal = (SELECT COALESCE(SUM(principal_due - principal_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.status <> 'written_off'),
    advance_balance = (SELECT COALESCE(SUM(principal_paid + interest_paid),0) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date > ${asOf}),
    days_overdue = COALESCE((SELECT CAST(julianday(${asOf}) - julianday(MIN(due_date)) AS INTEGER) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.due_date < ${asOf} AND s.total_due > s.principal_paid + s.interest_paid AND s.status <> 'written_off'), 0),
    next_due_on = (SELECT MIN(due_date) FROM loan_schedule s WHERE s.loan_id = loans.id AND s.deleted_at IS NULL AND s.total_due > s.principal_paid + s.interest_paid AND s.status <> 'written_off')
    WHERE status = 'disbursed'`.execute(ctx.db);
}

export interface PaymentInput {
  loanId: string;
  amount: Paisa;
  date: string;
  method: PaymentMethod;
  txnRef?: string | null;
  gps?: { lat: number; lng: number } | null;
  photo?: string | null;
  sessionId?: string | null;
  kind?: 'installment' | 'settlement';
  receiptNo?: string;
  skipVoucher?: boolean;
}

export async function receiptNumber(ctx: Ctx, trx: Trx, date: string) {
  const s = ctx.session;
  const u = s?.username ?? 'sys';
  const tag = u.replace(/^(fo|bm|area)\./, '').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() || 'USR';
  return ctx.nextNumber(trx, `receipt.${u}.${date}`, `R${date.replace(/-/g, '').slice(2)}-${tag}-`, 4);
}

/** Apply a repayment: allocate to schedule, record payment, post ledger, refresh balances. */
export async function applyLoanPayment(ctx: Ctx, trx: Trx, p: PaymentInput) {
  const loan = await trx.selectFrom('loans').selectAll().where('id', '=', p.loanId).executeTakeFirstOrThrow();
  if (loan.status !== 'disbursed') throw new ServiceError(`Loan ${loan.loan_no} is not active (status: ${loan.status})`);
  const rows = await scheduleState(trx, loan.id);
  const alloc = allocatePayment(rows, p.amount, p.date);
  if (alloc.unapplied > 0) throw new ServiceError(`Amount exceeds the loan outstanding by ৳${(alloc.unapplied / 100).toFixed(2)}. Use early settlement or reduce the amount.`);
  for (const l of alloc.lines) {
    const r = rows.find((x) => x.no === l.no)!;
    const pp = r.principalPaid + l.principal;
    const ip = r.interestPaid + l.interest;
    const full = pp >= r.principalDue && ip >= r.interestDue;
    await trx.updateTable('loan_schedule').set({ principal_paid: pp, interest_paid: ip, status: full ? 'paid' : 'partial', paid_on: full ? p.date : null, updated_at: ctx.nowIso(), version: sql`version + 1` } as never).where('id', '=', r.id).execute();
  }
  const receiptNo = p.receiptNo ?? (await receiptNumber(ctx, trx, p.date));
  let voucherId: string | null = null;
  if (!p.skipVoucher) {
    voucherId = await post(ctx, trx, {
      type: 'RV', date: p.date, branchId: loan.branch_id, fundId: loan.fund_id, narration: `Loan collection ${loan.loan_no} (${receiptNo})`, source: 'loan_collection', sourceId: loan.id, method: p.method, txnRef: p.txnRef ?? null,
      lines: [{ account: methodAccount(p.method), debit: p.amount }, { account: `sys:${SYS.loans}`, credit: alloc.principal }, { account: `sys:${SYS.interestIncome}`, credit: alloc.interest }],
    });
  }
  const pay = await ctx.insert(trx, 'loan_payments', {
    receipt_no: receiptNo, loan_id: loan.id, member_id: loan.member_id, samity_id: loan.samity_id, branch_id: loan.branch_id, amount: p.amount, principal: alloc.principal, interest: alloc.interest,
    advance: alloc.advance, paid_on: p.date, method: p.method, txn_ref: p.txnRef ?? null, collector_id: ctx.userId, gps_lat: p.gps?.lat ?? null, gps_lng: p.gps?.lng ?? null, photo: p.photo ?? null,
    voucher_id: voucherId, session_id: p.sessionId ?? null, kind: p.kind ?? 'installment',
  });
  await refreshLoan(ctx, trx, loan.id, p.date);
  const after = await trx.selectFrom('loans').select(['outstanding_principal', 'outstanding_interest']).where('id', '=', loan.id).executeTakeFirstOrThrow();
  if (after.outstanding_principal + after.outstanding_interest <= 0) {
    await ctx.update(trx, 'loans', loan.id, { status: 'closed', closed_on: p.date }, { audit: `Loan ${loan.loan_no} fully repaid and closed` });
  }
  return { paymentId: pay.id, receiptNo, ...alloc };
}

const zProduct = z.object({
  id: z.string().optional(), code: z.string().min(2).max(10), name: z.string().min(3), name_bn: z.string().optional().nullable(), frequency: z.enum(['weekly', 'biweekly', 'monthly']),
  interest_method: z.enum(['flat', 'declining']), rate_bp: z.number().int().min(0).max(5000), insurance_bp: z.number().int().min(0).max(1000), fee_bp: z.number().int().min(0).max(1000),
  grace_periods: z.number().int().min(0).max(12), max_cycle: z.number().int().min(1).max(30), min_amount: z.number().int().positive(), max_amount: z.number().int().positive(),
  installments: z.number().int().min(1).max(260), compulsory_savings_bp: z.number().int().min(0).max(5000), is_active: z.boolean().default(true), description: z.string().optional().nullable(),
  cycle_step_amount: z.number().int().min(0).default(0),
}).refine((p) => p.max_amount >= p.min_amount, { message: 'Max amount must be ≥ min amount', path: ['max_amount'] });

const zApply = z.object({
  memberId: z.string(), productId: z.string(), amount: z.number().int().positive(), purpose: z.string().min(3, 'Enter purpose'), businessType: z.string().optional().nullable(),
  installments: z.number().int().positive().optional(), guarantorName: z.string().optional().nullable(), fundId: z.string().optional().nullable(), appliedOn: z.string().optional(),
});

export function loansService(ctx: Ctx) {
  const db = ctx.db;

  async function chain(trx: Trx) {
    return trx.selectFrom('approval_rules').innerJoin('roles', 'roles.id', 'approval_rules.role_id').select(['approval_rules.step', 'approval_rules.max_amount', 'roles.id as role_id', 'roles.code', 'roles.name']).where('approval_rules.entity', '=', 'loan').where('approval_rules.deleted_at', 'is', null).orderBy('step').execute();
  }
  async function requiredSteps(trx: Trx, amount: number) {
    const c = await chain(trx);
    if (!c.length) return 1;
    const idx = c.findIndex((s) => s.max_amount >= amount);
    return idx === -1 ? c.length : idx + 1;
  }
  async function event(trx: Trx, entityId: string, action: string, step: number, comment?: string | null) {
    const s = ctx.session;
    await ctx.insert(trx, 'workflow_events', { entity_type: 'loan', entity_id: entityId, step, action, actor_id: s?.userId ?? null, actor_name: s?.fullName ?? 'system', role_name: s?.roles.map((r) => r.name).join(', ') ?? null, comment: comment ?? null, at: ctx.nowIso() });
  }
  async function loadLoan(id: string) {
    const l = await db.selectFrom('loans').selectAll().where('id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
    if (!l) throw new ServiceError('Loan not found', 'not_found');
    ctx.assertSamity(l.samity_id, l.branch_id);
    return l;
  }
  async function canActOnStep(trx: Trx, step: number, amount: number) {
    if (ctx.perms?.isSuperAdmin) return true;
    const c = await chain(trx);
    if (!c.length) return (ctx.perms?.approvalLimit ?? 0) >= amount;
    const rule = c[step - 1];
    return !!rule && !!ctx.session?.roles.some((r) => r.code === rule.code);
  }

  return {
    async products() {
      ctx.requireSession();
      return db.selectFrom('loan_products').selectAll().where('deleted_at', 'is', null).orderBy('code').execute();
    },
    async saveProduct(arg: unknown) {
      const p = zProduct.parse(arg);
      ctx.require('loan_products', p.id ? 'edit' : 'create');
      const { id, ...rest } = p;
      const row = { ...rest, is_active: rest.is_active ? 1 : 0, name_bn: rest.name_bn ?? null, description: rest.description ?? null };
      await db.transaction().execute(async (trx) => {
        if (id) await ctx.update(trx, 'loan_products', id, row, { audit: `Loan product ${p.name} updated` });
        else await ctx.insert(trx, 'loan_products', row, { audit: `Loan product ${p.name} created` });
      });
      return true;
    },
    async previewSchedule(arg: unknown) {
      const a = z.object({ productId: z.string(), amount: z.number().int().positive(), installments: z.number().int().positive().optional(), disburseOn: z.string().optional(), meetingDay: z.number().optional() }).parse(arg);
      const p = await db.selectFrom('loan_products').selectAll().where('id', '=', a.productId).executeTakeFirstOrThrow();
      const n = a.installments ?? p.installments;
      const start = a.disburseOn ?? ctx.today();
      const first = firstDueDate(start, p.frequency as Frequency, p.grace_periods, a.meetingDay);
      const rows = generateSchedule({ principal: a.amount, rateBp: p.rate_bp, installments: n, frequency: p.frequency as Frequency, method: p.interest_method as InterestMethod, firstDueDate: first, holidays: await holidaySet(db) });
      return { rows, totals: scheduleTotals(rows), fee: percentOf(a.amount, p.fee_bp), insurance: percentOf(a.amount, p.insurance_bp), compulsorySavings: percentOf(a.amount, p.compulsory_savings_bp) };
    },
    async list(arg: unknown) {
      ctx.require('loans', 'view');
      const f = z.object({ status: z.string().optional(), branchId: z.string().optional(), samityId: z.string().optional(), memberId: z.string().optional(), overdueOnly: z.boolean().optional(), q: z.string().optional(), par: z.string().optional() }).parse(arg ?? {});
      let q = db
        .selectFrom('loans as l')
        .innerJoin('members as m', 'm.id', 'l.member_id')
        .innerJoin('samities as s', 's.id', 'l.samity_id')
        .innerJoin('org_units as b', 'b.id', 'l.branch_id')
        .innerJoin('loan_products as p', 'p.id', 'l.product_id')
        .select(['l.id', 'l.loan_no', 'l.cycle', 'l.status', 'l.applied_amount', 'l.principal', 'l.interest_total', 'l.outstanding_principal', 'l.outstanding_interest', 'l.overdue_amount', 'l.days_overdue', 'l.installment_amount', 'l.installment_count', 'l.applied_on', 'l.disbursed_on', 'l.maturity_on', 'l.next_due_on', 'l.purpose', 'l.current_step', 'l.required_steps', 'l.frequency', 'l.interest_method', 'l.rate_bp', 'm.name as member', 'm.member_no', 'm.id as member_id', 's.name as samity', 'b.name as branch', 'p.name as product', 'p.code as product_code'])
        .where('l.deleted_at', 'is', null);
      q = scoped(ctx, q, 'l.branch_id', 'l.samity_id');
      if (f.status === 'pipeline') q = q.where('l.status', 'in', ACTIVE_PIPELINE);
      else if (f.status) q = q.where('l.status', '=', f.status);
      if (f.branchId) q = q.where('l.branch_id', '=', f.branchId);
      if (f.samityId) q = q.where('l.samity_id', '=', f.samityId);
      if (f.memberId) q = q.where('l.member_id', '=', f.memberId);
      if (f.overdueOnly) q = q.where('l.days_overdue', '>', 0);
      if (f.par) {
        const [lo, hi] = ({ current: [0, 0], par1_30: [1, 30], par31_60: [31, 60], par61_90: [61, 90], par90: [91, 100000] } as Record<string, number[]>)[f.par] ?? [0, 100000];
        q = q.where('l.days_overdue', '>=', lo).where('l.days_overdue', '<=', hi).where('l.status', '=', 'disbursed');
      }
      if (f.q) q = q.where((eb) => eb.or([eb('l.loan_no', 'like', `%${f.q}%`), eb('m.name', 'like', `%${f.q}%`), eb('m.member_no', 'like', `%${f.q}%`)]));
      return q.orderBy('l.applied_on', 'desc').execute();
    },
    async get(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('loans', 'view');
      const l = await loadLoan(id);
      const [member, product, schedule, payments, events, samity, branch, fund, steps] = await Promise.all([
        db.selectFrom('members').select(['id', 'member_no', 'name', 'name_bn', 'guardian_name', 'mobile', 'village', 'photo', 'nid']).where('id', '=', l.member_id).executeTakeFirstOrThrow(),
        db.selectFrom('loan_products').selectAll().where('id', '=', l.product_id).executeTakeFirstOrThrow(),
        db.selectFrom('loan_schedule').selectAll().where('loan_id', '=', id).where('deleted_at', 'is', null).orderBy('installment_no').execute(),
        db.selectFrom('loan_payments').selectAll().where('loan_id', '=', id).where('deleted_at', 'is', null).orderBy('paid_on', 'desc').orderBy('created_at', 'desc').execute(),
        db.selectFrom('workflow_events').selectAll().where('entity_type', '=', 'loan').where('entity_id', '=', id).orderBy('at').execute(),
        db.selectFrom('samities').select(['id', 'name', 'meeting_day']).where('id', '=', l.samity_id).executeTakeFirstOrThrow(),
        db.selectFrom('org_units').select(['id', 'name', 'code']).where('id', '=', l.branch_id).executeTakeFirstOrThrow(),
        l.fund_id ? db.selectFrom('funds').select(['id', 'name']).where('id', '=', l.fund_id).executeTakeFirst() : Promise.resolve(undefined),
        chain(db),
      ]);
      const canAct = l.status === 'pending_approval' ? await canActOnStep(db, l.current_step, l.applied_amount) : false;
      return { loan: l, member, product, schedule, payments, events, samity, branch, fund: fund ?? null, chain: steps, canAct };
    },
    async apply(arg: unknown) {
      const a = zApply.parse(arg);
      ctx.require('loans', 'create');
      const m = await db.selectFrom('members').selectAll().where('id', '=', a.memberId).executeTakeFirstOrThrow();
      ctx.assertSamity(m.samity_id, m.branch_id);
      if (m.status !== 'active') throw new ServiceError('Only active members can apply for a loan');
      const p = await db.selectFrom('loan_products').selectAll().where('id', '=', a.productId).executeTakeFirstOrThrow();
      if (!p.is_active) throw new ServiceError('This loan product is inactive');
      if (a.amount < p.min_amount || a.amount > p.max_amount) throw new ServiceError(`Amount must be between ৳${p.min_amount / 100} and ৳${p.max_amount / 100} for ${p.name}`);
      const existing = await db.selectFrom('loans').select(['loan_no', 'status']).where('member_id', '=', m.id).where('product_id', '=', p.id).where('status', 'in', [...ACTIVE_PIPELINE, 'disbursed']).where('deleted_at', 'is', null).executeTakeFirst();
      if (existing) throw new ServiceError(`Member already has loan ${existing.loan_no} (${existing.status}) under this product`);
      const prev = await db.selectFrom('loans').select((eb) => eb.fn.max('cycle').as('c')).where('member_id', '=', m.id).where('status', 'in', ['closed', 'disbursed']).executeTakeFirst();
      const cycle = Number(prev?.c ?? 0) + 1;
      if (cycle > p.max_cycle) throw new ServiceError(`Member has reached the maximum of ${p.max_cycle} cycles for ${p.name}`);
      if (p.cycle_step_amount > 0) {
        const cap = p.min_amount + p.cycle_step_amount * (cycle - 1) * 2;
        if (a.amount > Math.max(cap, p.min_amount)) throw new ServiceError(`Cycle ${cycle} limit for this product is ৳${Math.min(cap, p.max_amount) / 100}`);
      }
      return db.transaction().execute(async (trx) => {
        const b = await trx.selectFrom('org_units').select('code').where('id', '=', m.branch_id).executeTakeFirstOrThrow();
        const loanNo = await ctx.nextNumber(trx, `loan.${b.code}`, `${b.code}-L`, 6);
        const l = await ctx.insert(trx, 'loans', {
          loan_no: loanNo, member_id: m.id, samity_id: m.samity_id, branch_id: m.branch_id, product_id: p.id, cycle, purpose: a.purpose, business_type: a.businessType ?? null, guarantor_name: a.guarantorName ?? null,
          applied_amount: a.amount, installment_count: a.installments ?? p.installments, frequency: p.frequency, interest_method: p.interest_method, rate_bp: p.rate_bp, grace_periods: p.grace_periods,
          status: 'applied', applied_on: a.appliedOn ?? ctx.today(), fund_id: a.fundId ?? null, officer_id: ctx.session?.staffId ?? null, required_steps: await requiredSteps(trx, a.amount),
        }, { audit: `Loan application ${loanNo} for ${m.name}: ৳${a.amount / 100}` });
        await event(trx, l.id, 'submitted', 0, a.purpose);
        await ctx.notify(trx, { type: 'loan_application', title: `New loan application ${loanNo}`, body: `${m.name} applied for ৳${(a.amount / 100).toLocaleString('en-IN')} – awaiting verification`, link: `/loans/${l.id}`, branchId: m.branch_id, permission: 'loans.edit' });
        return l.id;
      });
    },
    async verify(arg: unknown) {
      const { id, comment } = z.object({ id: z.string(), comment: z.string().optional().nullable() }).parse(arg);
      ctx.require('loans', 'edit');
      const l = await loadLoan(id);
      if (l.status !== 'applied') throw new ServiceError('Only new applications can be verified');
      await db.transaction().execute(async (trx) => {
        const steps = await requiredSteps(trx, l.applied_amount);
        await ctx.update(trx, 'loans', id, { status: 'pending_approval', verified_on: ctx.today(), current_step: 1, required_steps: steps }, { audit: `Loan ${l.loan_no} verified` });
        await event(trx, id, 'verified', 0, comment);
        await ctx.notify(trx, { type: 'approval_pending', title: `Loan ${l.loan_no} needs approval`, body: `৳${(l.applied_amount / 100).toLocaleString('en-IN')} – step 1 of ${steps}`, link: `/loans/${id}`, branchId: l.branch_id, permission: 'loans.approve', severity: 'warning' });
      });
      return true;
    },
    async approve(arg: unknown) {
      const { id, comment, amount } = z.object({ id: z.string(), comment: z.string().optional().nullable(), amount: z.number().int().positive().optional() }).parse(arg);
      ctx.require('loans', 'approve');
      const l = await loadLoan(id);
      if (l.status === 'applied') await this.verify({ id, comment: 'Auto-verified at approval' });
      const cur = await loadLoan(id);
      if (cur.status !== 'pending_approval') throw new ServiceError(`Loan is ${cur.status}; nothing to approve`);
      const finalAmount = amount ?? cur.applied_amount;
      if (finalAmount > cur.applied_amount) throw new ServiceError('Approved amount cannot exceed the applied amount');
      if (!(await canActOnStep(db, cur.current_step, finalAmount))) {
        const c = await chain(db);
        throw new ServiceError(`This step must be approved by: ${c[cur.current_step - 1]?.name ?? 'a higher authority'}`, 'forbidden');
      }
      return db.transaction().execute(async (trx) => {
        const steps = await requiredSteps(trx, finalAmount);
        const isFinal = ctx.perms?.isSuperAdmin || cur.current_step >= steps;
        if (isFinal) {
          await ctx.update(trx, 'loans', id, { status: 'approved', approved_on: ctx.today(), approved_amount: finalAmount, required_steps: steps }, { audit: `Loan ${cur.loan_no} approved for ৳${finalAmount / 100}` });
          await event(trx, id, 'approved', cur.current_step, comment);
          await ctx.notify(trx, { type: 'loan_approved', title: `Loan ${cur.loan_no} approved`, body: `Ready for disbursement: ৳${(finalAmount / 100).toLocaleString('en-IN')}`, link: `/loans/${id}`, branchId: cur.branch_id, permission: 'loans.create', severity: 'success' });
          return 'approved';
        }
        await ctx.update(trx, 'loans', id, { current_step: cur.current_step + 1, required_steps: steps, approved_amount: finalAmount }, { audit: `Loan ${cur.loan_no} recommended (step ${cur.current_step}/${steps})` });
        await event(trx, id, 'recommended', cur.current_step, comment);
        await ctx.notify(trx, { type: 'approval_pending', title: `Loan ${cur.loan_no} escalated`, body: `Step ${cur.current_step + 1} of ${steps} – ৳${(finalAmount / 100).toLocaleString('en-IN')}`, link: `/loans/${id}`, permission: 'loans.approve', severity: 'warning' });
        return 'escalated';
      });
    },
    async reject(arg: unknown) {
      const { id, reason } = z.object({ id: z.string(), reason: z.string().min(3, 'Enter a rejection reason') }).parse(arg);
      ctx.requireAny([['loans', 'approve'], ['loans', 'edit']]);
      const l = await loadLoan(id);
      if (!ACTIVE_PIPELINE.includes(l.status)) throw new ServiceError('Only pending applications can be rejected');
      await db.transaction().execute(async (trx) => {
        await ctx.update(trx, 'loans', id, { status: 'rejected', reject_reason: reason }, { audit: `Loan ${l.loan_no} rejected` });
        await event(trx, id, 'rejected', l.current_step, reason);
      });
      return true;
    },
    async disburse(arg: unknown) {
      const d = z.object({ id: z.string(), date: z.string().optional(), method: zMethod.default('cash'), txnRef: z.string().optional().nullable(), firstDueOn: z.string().optional() }).parse(arg);
      ctx.require('loans', 'create');
      const l = await loadLoan(d.id);
      if (l.status !== 'approved') throw new ServiceError('Loan must be approved before disbursement');
      const date = d.date ?? ctx.today();
      return db.transaction().execute(async (trx) => {
        const p = await trx.selectFrom('loan_products').selectAll().where('id', '=', l.product_id).executeTakeFirstOrThrow();
        const samity = await trx.selectFrom('samities').select('meeting_day').where('id', '=', l.samity_id).executeTakeFirstOrThrow();
        const principal = l.approved_amount ?? l.applied_amount;
        const first = d.firstDueOn ?? firstDueDate(date, l.frequency as Frequency, l.grace_periods, samity.meeting_day);
        const rows = generateSchedule({ principal, rateBp: l.rate_bp, installments: l.installment_count, frequency: l.frequency as Frequency, method: l.interest_method as InterestMethod, firstDueDate: first, holidays: await holidaySet(trx) });
        for (const r of rows) await ctx.insert(trx, 'loan_schedule', { loan_id: l.id, installment_no: r.no, due_date: r.dueDate, principal_due: r.principal, interest_due: r.interest, total_due: r.total, status: 'due' });
        const t = scheduleTotals(rows);
        const fee = percentOf(principal, p.fee_bp);
        const ins = percentOf(principal, p.insurance_bp);
        const vId = await post(ctx, trx, {
          type: 'PV', date, branchId: l.branch_id, fundId: l.fund_id, narration: `Loan disbursement ${l.loan_no}`, source: 'loan_disbursement', sourceId: l.id, method: d.method, txnRef: d.txnRef ?? null,
          lines: [
            { account: `sys:${SYS.loans}`, debit: principal },
            { account: methodAccount(d.method), credit: principal - fee - ins },
            { account: `sys:${SYS.feeIncome}`, credit: fee },
            { account: `sys:${SYS.insuranceFund}`, credit: ins },
          ],
        });
        await ctx.update(trx, 'loans', l.id, {
          status: 'disbursed', disbursed_on: date, principal, interest_total: t.interest, installment_amount: rows[0].total, first_due_on: rows[0].dueDate, maturity_on: rows[rows.length - 1].dueDate,
          insurance_amount: ins, fee_amount: fee, disburse_method: d.method, outstanding_principal: principal, outstanding_interest: t.interest,
        }, { audit: `Loan ${l.loan_no} disbursed ৳${principal / 100} (voucher ${vId})` });
        await event(trx, l.id, 'disbursed', l.current_step, `${d.method}${d.txnRef ? ' ' + d.txnRef : ''}`);
        await refreshLoan(ctx, trx, l.id, date);
        return { voucherId: vId, net: principal - fee - ins };
      });
    },
    async repay(arg: unknown) {
      const p = z.object({ loanId: z.string(), amount: z.number().int().positive(), date: z.string().optional(), method: zMethod.default('cash'), txnRef: z.string().optional().nullable(), gps: z.object({ lat: z.number(), lng: z.number() }).nullable().optional() }).parse(arg);
      ctx.require('collection', 'create');
      const l = await loadLoan(p.loanId);
      void l;
      const res = await db.transaction().execute((trx) => applyLoanPayment(ctx, trx, { ...p, date: p.date ?? ctx.today() }));
      ctx.emit('data-changed', 'loans');
      return res;
    },
    async reversePayment(arg: unknown) {
      const { paymentId, reason } = z.object({ paymentId: z.string(), reason: z.string().min(3) }).parse(arg);
      ctx.require('loans', 'approve');
      return db.transaction().execute(async (trx) => {
        const pay = await trx.selectFrom('loan_payments').selectAll().where('id', '=', paymentId).executeTakeFirstOrThrow();
        if (pay.reversed) throw new ServiceError('Payment already reversed');
        const later = await trx.selectFrom('loan_payments').select('id').where('loan_id', '=', pay.loan_id).where('reversed', '=', 0).where('created_at', '>', pay.created_at).executeTakeFirst();
        if (later) throw new ServiceError('Only the latest payment of a loan can be reversed');
        // undo allocation newest-installment-first
        let p = pay.principal;
        let i = pay.interest;
        const rows = await trx.selectFrom('loan_schedule').selectAll().where('loan_id', '=', pay.loan_id).where('deleted_at', 'is', null).orderBy('installment_no', 'desc').execute();
        for (const r of rows) {
          if (p <= 0 && i <= 0) break;
          const dp = Math.min(p, r.principal_paid);
          const di = Math.min(i, r.interest_paid);
          if (dp + di === 0) continue;
          p -= dp;
          i -= di;
          await trx.updateTable('loan_schedule').set({ principal_paid: r.principal_paid - dp, interest_paid: r.interest_paid - di, status: r.principal_paid - dp + r.interest_paid - di === 0 ? 'due' : 'partial', paid_on: null }).where('id', '=', r.id).execute();
        }
        if (pay.voucher_id) await reverse(ctx, trx, pay.voucher_id, reason);
        await ctx.update(trx, 'loan_payments', pay.id, { reversed: 1 }, { audit: `Payment ${pay.receipt_no} reversed: ${reason}` });
        const loan = await trx.selectFrom('loans').select(['status']).where('id', '=', pay.loan_id).executeTakeFirstOrThrow();
        if (loan.status === 'closed') await ctx.update(trx, 'loans', pay.loan_id, { status: 'disbursed', closed_on: null });
        await refreshLoan(ctx, trx, pay.loan_id);
        return true;
      });
    },
    async settlementQuote(arg: unknown) {
      const { id, date } = z.object({ id: z.string(), date: z.string().optional() }).parse(arg);
      const l = await loadLoan(id);
      const rebate = Number((await db.selectFrom('settings').select('value').where('key', '=', 'loan.flat_rebate_bp').executeTakeFirst())?.value ?? 10000);
      return settlementQuote(await scheduleState(db, id), date ?? ctx.today(), l.interest_method as InterestMethod, rebate);
    },
    async settle(arg: unknown) {
      const s = z.object({ id: z.string(), date: z.string().optional(), method: zMethod.default('cash'), txnRef: z.string().optional().nullable() }).parse(arg);
      ctx.require('collection', 'create');
      const l = await loadLoan(s.id);
      const date = s.date ?? ctx.today();
      const q = await this.settlementQuote({ id: s.id, date });
      return db.transaction().execute(async (trx) => {
        // Reduce future interest to the quoted (accrued) amount, then collect the exact settlement total.
        const rows = await scheduleState(trx, l.id);
        let keep = q.interestAccrued;
        for (const r of rows.filter((x) => x.dueDate > date)) {
          const unpaidI = r.interestDue - r.interestPaid;
          const take = Math.min(unpaidI, keep);
          keep -= take;
          const newDue = r.interestPaid + take;
          await trx.updateTable('loan_schedule').set({ interest_due: newDue, total_due: r.principalDue + newDue }).where('id', '=', r.id).execute();
        }
        const res = await applyLoanPayment(ctx, trx, { loanId: l.id, amount: q.total, date, method: s.method, txnRef: s.txnRef, kind: 'settlement' });
        await ctx.audit(trx, 'settle', 'loans', l.id, null, q, `Loan ${l.loan_no} settled early (rebate ৳${q.rebate / 100})`);
        return { ...res, quote: q };
      });
    },
    async reschedule(arg: unknown) {
      const r = z.object({ id: z.string(), installments: z.number().int().min(1).max(260), firstDueOn: z.string(), reason: z.string().min(3) }).parse(arg);
      ctx.require('loans', 'approve');
      const l = await loadLoan(r.id);
      if (l.status !== 'disbursed') throw new ServiceError('Only active loans can be rescheduled');
      return db.transaction().execute(async (trx) => {
        const rows = await trx.selectFrom('loan_schedule').selectAll().where('loan_id', '=', l.id).where('deleted_at', 'is', null).orderBy('installment_no').execute();
        const outstandingP = rows.reduce((s, x) => s + x.principal_due - x.principal_paid, 0);
        const lastPaidNo = Math.max(0, ...rows.filter((x) => x.principal_paid + x.interest_paid > 0).map((x) => x.installment_no));
        for (const x of rows) {
          if (x.principal_paid + x.interest_paid === 0) await ctx.update(trx, 'loan_schedule', x.id, { deleted_at: ctx.nowIso() });
          else if (x.principal_paid + x.interest_paid < x.total_due) await trx.updateTable('loan_schedule').set({ principal_due: x.principal_paid, interest_due: x.interest_paid, total_due: x.principal_paid + x.interest_paid, status: 'paid' }).where('id', '=', x.id).execute();
        }
        const fresh = generateSchedule({ principal: outstandingP, rateBp: l.rate_bp, installments: r.installments, frequency: l.frequency as Frequency, method: l.interest_method as InterestMethod, firstDueDate: r.firstDueOn, holidays: await holidaySet(trx) });
        for (const f of fresh) await ctx.insert(trx, 'loan_schedule', { loan_id: l.id, installment_no: lastPaidNo + f.no, due_date: f.dueDate, principal_due: f.principal, interest_due: f.interest, total_due: f.total, status: 'due' });
        const all = await trx.selectFrom('loan_schedule').select((eb) => [eb.fn.sum<number>('interest_due').as('i'), eb.fn.countAll<number>().as('n')]).where('loan_id', '=', l.id).where('deleted_at', 'is', null).executeTakeFirstOrThrow();
        await ctx.update(trx, 'loans', l.id, { rescheduled: 1, installment_count: Number(all.n), interest_total: Number(all.i), installment_amount: fresh[0].total, maturity_on: fresh[fresh.length - 1].dueDate }, { audit: `Loan ${l.loan_no} rescheduled: ${r.reason}` });
        await event(trx, l.id, 'rescheduled', l.current_step, r.reason);
        await refreshLoan(ctx, trx, l.id);
        return true;
      });
    },
    async writeOff(arg: unknown) {
      const w = z.object({ id: z.string(), reason: z.string().min(5, 'Enter justification') }).parse(arg);
      ctx.require('loans', 'approve');
      const l = await loadLoan(w.id);
      if (l.status !== 'disbursed') throw new ServiceError('Only active loans can be written off');
      if (l.days_overdue < 90) throw new ServiceError(`Write-off policy requires at least 90 days overdue (this loan: ${l.days_overdue} days)`);
      return db.transaction().execute(async (trx) => {
        const amount = l.outstanding_principal;
        const vId = await post(ctx, trx, { type: 'JV', date: ctx.today(), branchId: l.branch_id, fundId: l.fund_id, narration: `Write-off ${l.loan_no}: ${w.reason}`, source: 'loan_writeoff', sourceId: l.id, lines: [{ account: `sys:${SYS.llp}`, debit: amount }, { account: `sys:${SYS.loans}`, credit: amount }] });
        await trx.updateTable('loan_schedule').set({ status: 'written_off' }).where('loan_id', '=', l.id).where('status', '!=', 'paid').execute();
        await ctx.update(trx, 'loans', l.id, { status: 'written_off', write_off_on: ctx.today(), write_off_amount: amount, outstanding_principal: 0, outstanding_interest: 0, overdue_amount: 0 }, { audit: `Loan ${l.loan_no} written off ৳${amount / 100}` });
        await event(trx, l.id, 'written_off', l.current_step, w.reason);
        return vId;
      });
    },
    async inbox() {
      ctx.requireAny([['loans', 'approve'], ['loans', 'edit'], ['savings', 'approve']]);
      const items: { kind: string; id: string; title: string; subtitle: string; amount: number; at: string; canAct: boolean; step?: number; steps?: number; branch?: string }[] = [];
      if (ctx.can('loans', 'edit') || ctx.can('loans', 'approve')) {
        let q = db.selectFrom('loans as l').innerJoin('members as m', 'm.id', 'l.member_id').innerJoin('org_units as b', 'b.id', 'l.branch_id').innerJoin('loan_products as p', 'p.id', 'l.product_id')
          .select(['l.id', 'l.loan_no', 'l.status', 'l.applied_amount', 'l.applied_on', 'l.current_step', 'l.required_steps', 'l.cycle', 'm.name as member', 'b.name as branch', 'p.name as product'])
          .where('l.status', 'in', ['applied', 'pending_approval', 'approved']).where('l.deleted_at', 'is', null);
        q = scoped(ctx, q, 'l.branch_id', 'l.samity_id');
        for (const l of await q.orderBy('l.applied_on').execute()) {
          const canAct = l.status === 'applied' ? ctx.can('loans', 'edit') : l.status === 'approved' ? ctx.can('loans', 'create') : ctx.can('loans', 'approve') && (await canActOnStep(db, l.current_step, l.applied_amount));
          items.push({ kind: l.status === 'applied' ? 'loan_verify' : l.status === 'approved' ? 'loan_disburse' : 'loan_approve', id: l.id, title: `${l.member} · ${l.product}`, subtitle: `${l.loan_no} · cycle ${l.cycle}`, amount: l.applied_amount, at: l.applied_on, canAct, step: l.current_step, steps: l.required_steps, branch: l.branch });
        }
      }
      if (ctx.can('savings', 'approve')) {
        let q = db.selectFrom('savings_txns as t').innerJoin('members as m', 'm.id', 't.member_id').innerJoin('org_units as b', 'b.id', 't.branch_id').select(['t.id', 't.amount', 't.txn_date', 't.receipt_no', 'm.name as member', 'b.name as branch']).where('t.status', '=', 'pending_approval').where('t.deleted_at', 'is', null);
        q = scoped(ctx, q, 't.branch_id');
        for (const t of await q.execute()) items.push({ kind: 'savings_withdrawal', id: t.id, title: `${t.member} · Savings withdrawal`, subtitle: t.receipt_no, amount: t.amount, at: t.txn_date, canAct: true, branch: t.branch });
      }
      if (ctx.can('day_close', 'approve')) {
        let q = db.selectFrom('collection_sessions as c').innerJoin('staff as s', 's.id', 'c.officer_id').innerJoin('org_units as b', 'b.id', 'c.branch_id').select(['c.id', 'c.session_date', 'c.actual_cash', 'c.difference', 's.name as officer', 'b.name as branch']).where('c.status', '=', 'closed');
        q = scoped(ctx, q, 'c.branch_id');
        for (const c of await q.execute()) items.push({ kind: 'day_close', id: c.id, title: `${c.officer} · Day close`, subtitle: c.difference ? `Difference ৳${c.difference / 100}` : 'Cash matched', amount: c.actual_cash ?? 0, at: c.session_date, canAct: true, branch: c.branch });
      }
      return items;
    },
    async funds() {
      return db.selectFrom('funds').selectAll().where('deleted_at', 'is', null).orderBy('is_default', 'desc').execute();
    },
  };
}

/** First due date: after grace periods, aligned to the samity meeting day for weekly/bi-weekly loans. */
export function firstDueDate(disburseOn: string, f: Frequency, grace: number, meetingDay?: number): string {
  if (f === 'monthly') return adjustToWorkingDay(addMonths(disburseOn, 1 + grace));
  const gap = f === 'weekly' ? 7 : 14;
  const base = addDays(disburseOn, gap * (1 + grace));
  return meetingDay !== undefined ? nextWeekday(addDays(base, -6), meetingDay) : base;
}
