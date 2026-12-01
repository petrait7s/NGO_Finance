import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError, type Trx } from '../context';
import { weekday } from '../dates';
import { amountInWords } from '../money';
import { zMethod } from '../validation';
import { applyLoanPayment, receiptNumber } from './loans';
import { postSavingsTxn } from './savings';
import { scoped } from './common';

export interface SheetRow {
  memberId: string;
  memberNo: string;
  name: string;
  nameBn: string | null;
  photo: string | null;
  loanId: string | null;
  loanNo: string | null;
  installment: number;
  dueToday: number;
  overdue: number;
  outstanding: number;
  daysOverdue: number;
  savingsAccountId: string | null;
  savingsDue: number;
  savingsBalance: number;
  collectedLoan: number;
  collectedSavings: number;
  receiptNos: string[];
}

async function ensureSession(ctx: Ctx, trx: Trx, branchId: string, date: string) {
  const s = ctx.requireSession();
  const officer = s.staffId ?? s.userId;
  const cur = await trx.selectFrom('collection_sessions').selectAll().where('officer_id', '=', officer).where('session_date', '=', date).where('branch_id', '=', branchId).executeTakeFirst();
  if (cur) {
    if (cur.status !== 'open') throw new ServiceError(`Day already closed for ${date}. Ask your supervisor to reopen it.`);
    return cur.id;
  }
  return (await ctx.insert(trx, 'collection_sessions', { branch_id: branchId, officer_id: officer, session_date: date, status: 'open' })).id;
}

export function collectionService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async samitiesFor(arg: unknown) {
      ctx.require('collection', 'view');
      const { date } = z.object({ date: z.string() }).parse(arg);
      const wd = weekday(date);
      let q = db.selectFrom('samities as s').innerJoin('org_units as b', 'b.id', 's.branch_id').leftJoin('staff as st', 'st.id', 's.field_officer_id')
        .select(['s.id', 's.code', 's.name', 's.village', 's.meeting_place', 's.meeting_time', 's.route_order', 's.meeting_day', 'b.name as branch', 'st.name as officer'])
        .select((eb) => [
          eb.selectFrom('members as m').select((e) => e.fn.countAll<number>().as('c')).whereRef('m.samity_id', '=', 's.id').where('m.status', '=', 'active').where('m.deleted_at', 'is', null).as('members'),
          eb.selectFrom('loan_payments as p').select((e) => e.fn.coalesce(e.fn.sum<number>('p.amount'), sql<number>`0`).as('c')).whereRef('p.samity_id', '=', 's.id').where('p.paid_on', '=', date).where('p.reversed', '=', 0).as('collected'),
          eb.selectFrom('loan_schedule as ls').innerJoin('loans as l', 'l.id', 'ls.loan_id').select((e) => e.fn.coalesce(e.fn.sum<number>(sql`ls.total_due - ls.principal_paid - ls.interest_paid`), sql<number>`0`).as('c')).whereRef('l.samity_id', '=', 's.id').where('l.status', '=', 'disbursed').where('ls.due_date', '<=', date).where('ls.deleted_at', 'is', null).as('due'),
        ])
        .where('s.deleted_at', 'is', null).where('s.status', '=', 'active');
      q = scoped(ctx, q, 's.branch_id', 's.id');
      const all = await q.orderBy('s.route_order').orderBy('s.name').execute();
      return { today: all.filter((s) => s.meeting_day === wd), others: all.filter((s) => s.meeting_day !== wd) };
    },
    async sheet(arg: unknown) {
      ctx.require('collection', 'view');
      const { date, samityId } = z.object({ date: z.string(), samityId: z.string() }).parse(arg);
      const samity = await db.selectFrom('samities as s').innerJoin('org_units as b', 'b.id', 's.branch_id').leftJoin('staff as st', 'st.id', 's.field_officer_id').selectAll('s').select(['b.name as branch', 'st.name as officer']).where('s.id', '=', samityId).executeTakeFirstOrThrow();
      ctx.assertSamity(samity.id, samity.branch_id);
      const members = await db.selectFrom('members').select(['id', 'member_no', 'name', 'name_bn', 'photo']).where('samity_id', '=', samityId).where('status', '=', 'active').where('deleted_at', 'is', null).orderBy('member_no').execute();
      const loans = await db.selectFrom('loans').select(['id', 'loan_no', 'member_id', 'installment_amount', 'outstanding_principal', 'outstanding_interest', 'days_overdue']).where('samity_id', '=', samityId).where('status', '=', 'disbursed').where('deleted_at', 'is', null).execute();
      const dues = loans.length
        ? await db.selectFrom('loan_schedule').select(['loan_id', sql<number>`SUM(CASE WHEN due_date < ${date} THEN total_due - principal_paid - interest_paid ELSE 0 END)`.as('overdue'), sql<number>`SUM(CASE WHEN due_date = ${date} THEN total_due - principal_paid - interest_paid ELSE 0 END)`.as('today')]).where('loan_id', 'in', loans.map((l) => l.id)).where('deleted_at', 'is', null).where('status', '!=', 'written_off').groupBy('loan_id').execute()
        : [];
      const savings = await db.selectFrom('savings_accounts as a').innerJoin('savings_products as p', 'p.id', 'a.product_id').select(['a.id', 'a.member_id', 'a.balance', 'a.weekly_amount', 'p.kind']).where('a.samity_id', '=', samityId).where('a.status', '=', 'active').where('a.deleted_at', 'is', null).execute();
      const pays = await db.selectFrom('loan_payments').select(['member_id', 'amount', 'receipt_no']).where('samity_id', '=', samityId).where('paid_on', '=', date).where('reversed', '=', 0).execute();
      const sdep = await db.selectFrom('savings_txns').select(['member_id', 'amount', 'receipt_no']).where('samity_id', '=', samityId).where('txn_date', '=', date).where('type', '=', 'deposit').where('status', '=', 'posted').execute();
      const rows: SheetRow[] = members.map((m) => {
        const loan = loans.find((l) => l.member_id === m.id);
        const d = loan ? dues.find((x) => x.loan_id === loan.id) : undefined;
        const sav = savings.find((s) => s.member_id === m.id && s.kind === 'compulsory') ?? savings.find((s) => s.member_id === m.id);
        const lp = pays.filter((p) => p.member_id === m.id);
        const sp = sdep.filter((p) => p.member_id === m.id);
        return {
          memberId: m.id, memberNo: m.member_no, name: m.name, nameBn: m.name_bn, photo: m.photo, loanId: loan?.id ?? null, loanNo: loan?.loan_no ?? null, installment: loan?.installment_amount ?? 0,
          dueToday: Number(d?.today ?? 0), overdue: Number(d?.overdue ?? 0), outstanding: loan ? loan.outstanding_principal + loan.outstanding_interest : 0, daysOverdue: loan?.days_overdue ?? 0,
          savingsAccountId: sav?.id ?? null, savingsDue: sav?.weekly_amount ?? 0, savingsBalance: savings.filter((s) => s.member_id === m.id).reduce((a, s) => a + s.balance, 0),
          collectedLoan: lp.reduce((a, p) => a + p.amount, 0), collectedSavings: sp.reduce((a, p) => a + p.amount, 0), receiptNos: [...new Set([...lp, ...sp].map((p) => p.receipt_no))],
        };
      });
      return { samity, date, rows };
    },
    async collect(arg: unknown) {
      const c = z.object({
        date: z.string(), samityId: z.string(), memberId: z.string(), loanId: z.string().nullable().optional(), loanAmount: z.number().int().min(0).default(0), savingsAccountId: z.string().nullable().optional(),
        savingsAmount: z.number().int().min(0).default(0), method: zMethod.default('cash'), txnRef: z.string().optional().nullable(), gps: z.object({ lat: z.number(), lng: z.number() }).nullable().optional(),
        photo: z.string().nullable().optional(), confirmDuplicate: z.boolean().optional(),
      }).parse(arg);
      ctx.require('collection', 'create');
      if (c.loanAmount + c.savingsAmount <= 0) throw new ServiceError('Enter an amount to collect');
      if (c.method !== 'cash' && !c.txnRef) throw new ServiceError(`Enter the ${c.method} transaction reference`);
      const samity = await db.selectFrom('samities').select(['id', 'branch_id', 'name']).where('id', '=', c.samityId).executeTakeFirstOrThrow();
      ctx.assertSamity(samity.id, samity.branch_id);
      if (!c.confirmDuplicate) {
        const since = new Date(ctx.now().getTime() - 3 * 60000).toISOString();
        const dup = await db.selectFrom('loan_payments').select('receipt_no').where('member_id', '=', c.memberId).where('paid_on', '=', c.date).where('created_at', '>', since).where('reversed', '=', 0).executeTakeFirst();
        if (dup) throw new ServiceError(`A collection for this member was just recorded (${dup.receipt_no}). Confirm to record another.`, 'duplicate');
      }
      const result = await db.transaction().execute(async (trx) => {
        const sessionId = await ensureSession(ctx, trx, samity.branch_id, c.date);
        const receiptNo = await receiptNumber(ctx, trx, c.date);
        let loan = null;
        let sav = null;
        if (c.loanAmount > 0) {
          if (!c.loanId) throw new ServiceError('Member has no active loan');
          loan = await applyLoanPayment(ctx, trx, { loanId: c.loanId, amount: c.loanAmount, date: c.date, method: c.method, txnRef: c.txnRef, gps: c.gps, photo: c.photo, sessionId, receiptNo });
        }
        if (c.savingsAmount > 0) {
          if (!c.savingsAccountId) throw new ServiceError('Member has no savings account');
          sav = await postSavingsTxn(ctx, trx, { accountId: c.savingsAccountId, type: 'deposit', amount: c.savingsAmount, date: c.date, method: c.method, txnRef: c.txnRef, sessionId, receiptNo });
        }
        await trx.updateTable('collection_sessions').set({ collected_cash: sql`collected_cash + ${c.method === 'cash' ? c.loanAmount + c.savingsAmount : 0}`, updated_at: ctx.nowIso() } as never).where('id', '=', sessionId).execute();
        return { receiptNo, loan, savings: sav, total: c.loanAmount + c.savingsAmount };
      });
      ctx.emit('data-changed', 'collection');
      return result;
    },
    async receipt(arg: unknown) {
      const { receiptNo } = z.object({ receiptNo: z.string() }).parse(arg);
      ctx.requireSession();
      const loanPays = await db.selectFrom('loan_payments as p').innerJoin('loans as l', 'l.id', 'p.loan_id').select(['p.amount', 'p.principal', 'p.interest', 'p.paid_on', 'p.method', 'p.txn_ref', 'p.gps_lat', 'p.gps_lng', 'p.created_at', 'p.member_id', 'p.collector_id', 'p.branch_id', 'p.samity_id', 'l.loan_no', 'l.outstanding_principal', 'l.outstanding_interest', 'l.id as loan_id']).where('p.receipt_no', '=', receiptNo).execute();
      const savTx = await db.selectFrom('savings_txns as t').innerJoin('savings_accounts as a', 'a.id', 't.account_id').select(['t.amount', 't.type', 't.txn_date', 't.method', 't.txn_ref', 't.created_at', 't.member_id', 't.collector_id', 't.branch_id', 't.balance_after', 'a.account_no', 't.samity_id']).where('t.receipt_no', '=', receiptNo).where('t.status', '=', 'posted').execute();
      const first = loanPays[0] ?? savTx[0];
      if (!first) throw new ServiceError('Receipt not found', 'not_found');
      const member = await db.selectFrom('members').select(['name', 'name_bn', 'member_no', 'guardian_name', 'village']).where('id', '=', first.member_id).executeTakeFirstOrThrow();
      const branch = await db.selectFrom('org_units').select(['name', 'address', 'phone']).where('id', '=', first.branch_id).executeTakeFirstOrThrow();
      const samity = first.samity_id ? await db.selectFrom('samities').select(['name', 'code']).where('id', '=', first.samity_id).executeTakeFirst() : null;
      const collector = first.collector_id ? await db.selectFrom('users').select(['full_name', 'post']).where('id', '=', first.collector_id).executeTakeFirst() : null;
      const total = loanPays.reduce((s, p) => s + p.amount, 0) + savTx.reduce((s, t) => s + t.amount, 0);
      const lp = loanPays[0] as (typeof loanPays)[number] | undefined;
      return {
        receiptNo, date: 'paid_on' in first ? first.paid_on : (first as { txn_date: string }).txn_date, time: first.created_at, method: first.method, txnRef: first.txn_ref, member, branch, samity, collector,
        gps: lp && lp.gps_lat ? { lat: lp.gps_lat, lng: lp.gps_lng } : null,
        items: [
          ...loanPays.map((p) => ({ label: `Loan installment ${p.loan_no}`, label_bn: `ঋণের কিস্তি ${p.loan_no}`, amount: p.amount, detail: `Principal ${p.principal / 100} · Service charge ${p.interest / 100}` })),
          ...savTx.map((t) => ({ label: `Savings deposit ${t.account_no}`, label_bn: `সঞ্চয় জমা ${t.account_no}`, amount: t.amount, detail: `Balance ${t.balance_after / 100}` })),
        ],
        loanOutstanding: lp ? lp.outstanding_principal + lp.outstanding_interest : null,
        total, wordsEn: amountInWords(total, 'en'), wordsBn: amountInWords(total, 'bn'),
      };
    },
    async session(arg: unknown) {
      const { date } = z.object({ date: z.string() }).parse(arg);
      const s = ctx.requireSession();
      const officer = s.staffId ?? s.userId;
      const sess = await db.selectFrom('collection_sessions').selectAll().where('officer_id', '=', officer).where('session_date', '=', date).execute();
      const byMethod = await db.selectFrom('loan_payments').select(['method', db.fn.sum<number>('amount').as('amt'), db.fn.countAll<number>().as('n')]).where('collector_id', '=', s.userId).where('paid_on', '=', date).where('reversed', '=', 0).groupBy('method').execute();
      const savByMethod = await db.selectFrom('savings_txns').select(['method', db.fn.sum<number>('amount').as('amt'), db.fn.countAll<number>().as('n')]).where('collector_id', '=', s.userId).where('txn_date', '=', date).where('type', '=', 'deposit').where('status', '=', 'posted').groupBy('method').execute();
      const withdrawals = await db.selectFrom('savings_txns').select([db.fn.coalesce(db.fn.sum<number>('amount'), sql<number>`0`).as('amt')]).where('collector_id', '=', s.userId).where('txn_date', '=', date).where('type', '=', 'withdrawal').where('status', '=', 'posted').where('method', '=', 'cash').executeTakeFirst();
      const cashLoan = Number(byMethod.find((m) => m.method === 'cash')?.amt ?? 0);
      const cashSav = Number(savByMethod.find((m) => m.method === 'cash')?.amt ?? 0);
      return { sessions: sess, loan: byMethod, savings: savByMethod, expectedCash: cashLoan + cashSav - Number(withdrawals?.amt ?? 0), withdrawals: Number(withdrawals?.amt ?? 0) };
    },
    async closeDay(arg: unknown) {
      const c = z.object({ date: z.string(), actualCash: z.number().int().min(0), reason: z.string().optional().nullable(), denomination: z.record(z.string(), z.number().int().min(0)).optional() }).parse(arg);
      ctx.require('day_close', 'create');
      const s = ctx.requireSession();
      const info = await this.session({ date: c.date });
      const diff = c.actualCash - info.expectedCash;
      if (diff !== 0 && !c.reason) throw new ServiceError('Cash does not match – enter a reason for the difference');
      const branchId = s.branchIds?.[0] ?? s.orgUnitId;
      if (!branchId) throw new ServiceError('No branch assigned to your user');
      await db.transaction().execute(async (trx) => {
        let id = info.sessions[0]?.id;
        if (!id) id = (await ctx.insert(trx, 'collection_sessions', { branch_id: branchId, officer_id: s.staffId ?? s.userId, session_date: c.date, status: 'open' })).id;
        else if (info.sessions[0].status !== 'open') throw new ServiceError('Day already closed');
        await ctx.update(trx, 'collection_sessions', id, { expected_cash: info.expectedCash, actual_cash: c.actualCash, difference: diff, reason: c.reason ?? null, status: 'closed', closed_at: ctx.nowIso(), denomination: c.denomination ? JSON.stringify(c.denomination) : null }, { audit: `Day closed ${c.date}: expected ৳${info.expectedCash / 100}, actual ৳${c.actualCash / 100}` });
        await ctx.notify(trx, { type: 'day_close', title: `Day close by ${s.fullName}`, body: diff ? `Difference ৳${diff / 100}: ${c.reason}` : 'Cash matched', link: '/day-close', branchId, permission: 'day_close.approve', severity: diff ? 'warning' : 'info' });
      });
      return { difference: diff };
    },
    async sessions(arg: unknown) {
      ctx.require('day_close', 'view');
      const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(arg);
      let q = db.selectFrom('collection_sessions as c').innerJoin('org_units as b', 'b.id', 'c.branch_id').leftJoin('staff as s', 's.id', 'c.officer_id').leftJoin('users as v', 'v.id', 'c.verified_by')
        .selectAll('c').select(['b.name as branch', 's.name as officer', 'v.full_name as verifier']).where('c.session_date', '>=', from).where('c.session_date', '<=', to);
      q = scoped(ctx, q, 'c.branch_id');
      if (!ctx.can('day_close', 'approve')) q = q.where('c.officer_id', '=', ctx.session?.staffId ?? ctx.userId ?? '');
      return q.orderBy('c.session_date', 'desc').execute();
    },
    async verifyDay(arg: unknown) {
      const { id, approve, comment } = z.object({ id: z.string(), approve: z.boolean(), comment: z.string().optional().nullable() }).parse(arg);
      ctx.require('day_close', 'approve');
      await db.transaction().execute(async (trx) => {
        const c = await trx.selectFrom('collection_sessions').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        ctx.assertBranch(c.branch_id);
        if (c.status !== 'closed') throw new ServiceError('Only closed days can be verified');
        await ctx.update(trx, 'collection_sessions', id, approve ? { status: 'verified', verified_by: ctx.userId, verified_at: ctx.nowIso(), reason: comment ? `${c.reason ?? ''} | Supervisor: ${comment}` : c.reason } : { status: 'open', reason: `Reopened: ${comment ?? ''}` }, { audit: approve ? `Day close ${c.session_date} verified` : `Day close ${c.session_date} reopened` });
      });
      return true;
    },
  };
}
