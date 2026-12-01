import { z } from 'zod';
import { Ctx, ServiceError, type Trx } from '../context';
import { averageDailyBalance, savingsInterest } from '../savings-math';
import { diffDays, addDays } from '../dates';
import { zMethod, type PaymentMethod } from '../validation';
import { methodAccount, post, SYS } from './ledger';
import { receiptNumber } from './loans';
import { scoped } from './common';

export interface SavingsTxnInput {
  accountId: string;
  type: 'deposit' | 'withdrawal';
  amount: number;
  date: string;
  method: PaymentMethod;
  txnRef?: string | null;
  sessionId?: string | null;
  note?: string | null;
  receiptNo?: string;
  skipVoucher?: boolean;
}

const liabilityKey = (kind: string) => (kind === 'compulsory' ? SYS.compulsorySavings : SYS.voluntarySavings);

export async function postSavingsTxn(ctx: Ctx, trx: Trx, t: SavingsTxnInput, opts: { force?: boolean } = {}) {
  const acc = await trx.selectFrom('savings_accounts as a').innerJoin('savings_products as p', 'p.id', 'a.product_id').selectAll('a').select(['p.kind', 'p.min_balance', 'p.withdraw_limit', 'p.approval_above', 'p.name as product']).where('a.id', '=', t.accountId).executeTakeFirstOrThrow();
  if (acc.status !== 'active') throw new ServiceError('Savings account is not active');
  if (t.amount <= 0) throw new ServiceError('Amount must be positive');
  let status = 'posted';
  if (t.type === 'withdrawal') {
    if (t.amount > acc.balance - acc.min_balance) throw new ServiceError(`Insufficient balance. Available for withdrawal: ৳${((acc.balance - acc.min_balance) / 100).toFixed(2)}`);
    if (acc.withdraw_limit > 0 && t.amount > acc.withdraw_limit && !opts.force) throw new ServiceError(`Exceeds per-withdrawal limit of ৳${acc.withdraw_limit / 100}`);
    if (acc.approval_above > 0 && t.amount > acc.approval_above && !opts.force) status = 'pending_approval';
  }
  const receiptNo = t.receiptNo ?? (await receiptNumber(ctx, trx, t.date));
  let voucherId: string | null = null;
  let balance = acc.balance;
  if (status === 'posted') {
    balance = acc.balance + (t.type === 'deposit' ? t.amount : -t.amount);
    if (!t.skipVoucher) {
      const cash = methodAccount(t.method);
      const liab = `sys:${liabilityKey(acc.kind)}`;
      voucherId = await post(ctx, trx, {
        type: t.type === 'deposit' ? 'RV' : 'PV', date: t.date, branchId: acc.branch_id, narration: `Savings ${t.type} ${acc.account_no} (${receiptNo})`, source: `savings_${t.type}`, sourceId: acc.id, method: t.method, txnRef: t.txnRef ?? null,
        lines: t.type === 'deposit' ? [{ account: cash, debit: t.amount }, { account: liab, credit: t.amount }] : [{ account: liab, debit: t.amount }, { account: cash, credit: t.amount }],
      });
    }
    await ctx.update(trx, 'savings_accounts', acc.id, { balance });
  }
  const txn = await ctx.insert(trx, 'savings_txns', {
    receipt_no: receiptNo, account_id: acc.id, member_id: acc.member_id, branch_id: acc.branch_id, samity_id: acc.samity_id, type: t.type, amount: t.amount, balance_after: balance, txn_date: t.date,
    method: t.method, txn_ref: t.txnRef ?? null, collector_id: ctx.userId, voucher_id: voucherId, status, note: t.note ?? null, session_id: t.sessionId ?? null,
  });
  if (status === 'pending_approval')
    await ctx.notify(trx, { type: 'approval_pending', title: 'Savings withdrawal needs approval', body: `${acc.account_no}: ৳${(t.amount / 100).toLocaleString('en-IN')}`, link: `/savings/${acc.id}`, branchId: acc.branch_id, permission: 'savings.approve', severity: 'warning' });
  return { txnId: txn.id, receiptNo, status, balance };
}

export function savingsService(ctx: Ctx) {
  const db = ctx.db;
  return {
    async products() {
      ctx.requireSession();
      return db.selectFrom('savings_products').selectAll().where('deleted_at', 'is', null).orderBy('code').execute();
    },
    async saveProduct(arg: unknown) {
      const p = z.object({ id: z.string().optional(), code: z.string().min(2), name: z.string().min(3), name_bn: z.string().optional().nullable(), kind: z.enum(['compulsory', 'voluntary', 'term']), rate_bp: z.number().int().min(0).max(2000), min_balance: z.number().int().min(0), withdraw_limit: z.number().int().min(0), approval_above: z.number().int().min(0), min_deposit: z.number().int().min(0), is_active: z.boolean().default(true) }).parse(arg);
      ctx.require('loan_products', p.id ? 'edit' : 'create');
      const { id, ...rest } = p;
      const row = { ...rest, is_active: rest.is_active ? 1 : 0, name_bn: rest.name_bn ?? null };
      await db.transaction().execute(async (trx) => {
        if (id) await ctx.update(trx, 'savings_products', id, row, { audit: `Savings product ${p.name} updated` });
        else await ctx.insert(trx, 'savings_products', row, { audit: `Savings product ${p.name} created` });
      });
      return true;
    },
    async list(arg: unknown) {
      ctx.require('savings', 'view');
      const f = z.object({ memberId: z.string().optional(), samityId: z.string().optional(), productId: z.string().optional(), q: z.string().optional() }).parse(arg ?? {});
      let q = db.selectFrom('savings_accounts as a').innerJoin('members as m', 'm.id', 'a.member_id').innerJoin('savings_products as p', 'p.id', 'a.product_id').innerJoin('samities as s', 's.id', 'a.samity_id').innerJoin('org_units as b', 'b.id', 'a.branch_id')
        .select(['a.id', 'a.account_no', 'a.balance', 'a.status', 'a.opened_on', 'a.weekly_amount', 'a.last_interest_on', 'm.name as member', 'm.member_no', 'm.id as member_id', 'p.name as product', 'p.kind', 'p.rate_bp', 's.name as samity', 'b.name as branch'])
        .where('a.deleted_at', 'is', null);
      q = scoped(ctx, q, 'a.branch_id', 'a.samity_id');
      if (f.memberId) q = q.where('a.member_id', '=', f.memberId);
      if (f.samityId) q = q.where('a.samity_id', '=', f.samityId);
      if (f.productId) q = q.where('a.product_id', '=', f.productId);
      if (f.q) q = q.where((eb) => eb.or([eb('a.account_no', 'like', `%${f.q}%`), eb('m.name', 'like', `%${f.q}%`)]));
      return q.orderBy('a.account_no').execute();
    },
    async get(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('savings', 'view');
      const a = await db.selectFrom('savings_accounts as a').innerJoin('members as m', 'm.id', 'a.member_id').innerJoin('savings_products as p', 'p.id', 'a.product_id').innerJoin('samities as s', 's.id', 'a.samity_id').innerJoin('org_units as b', 'b.id', 'a.branch_id')
        .selectAll('a').select(['m.name as member', 'm.member_no', 'm.name_bn as member_bn', 'm.guardian_name', 'm.village', 'm.photo', 'p.name as product', 'p.kind', 'p.rate_bp', 'p.min_balance', 'p.withdraw_limit', 'p.approval_above', 's.name as samity', 'b.name as branch', 'b.code as branch_code'])
        .where('a.id', '=', id).executeTakeFirstOrThrow();
      ctx.assertSamity(a.samity_id, a.branch_id);
      const txns = await db.selectFrom('savings_txns').selectAll().where('account_id', '=', id).where('deleted_at', 'is', null).orderBy('txn_date', 'desc').orderBy('created_at', 'desc').execute();
      return { account: a, txns };
    },
    async open(arg: unknown) {
      const o = z.object({ memberId: z.string(), productId: z.string(), weeklyAmount: z.number().int().min(0).default(0), initialDeposit: z.number().int().min(0).default(0), method: zMethod.default('cash') }).parse(arg);
      ctx.require('savings', 'create');
      const m = await db.selectFrom('members').selectAll().where('id', '=', o.memberId).executeTakeFirstOrThrow();
      ctx.assertSamity(m.samity_id, m.branch_id);
      const dup = await db.selectFrom('savings_accounts').select('account_no').where('member_id', '=', m.id).where('product_id', '=', o.productId).where('status', '=', 'active').executeTakeFirst();
      if (dup) throw new ServiceError(`Member already has an active account ${dup.account_no} for this product`);
      return db.transaction().execute(async (trx) => {
        const b = await trx.selectFrom('org_units').select('code').where('id', '=', m.branch_id).executeTakeFirstOrThrow();
        const accNo = await ctx.nextNumber(trx, `savings.${b.code}`, `${b.code}-S`, 6);
        const a = await ctx.insert(trx, 'savings_accounts', { account_no: accNo, member_id: m.id, product_id: o.productId, samity_id: m.samity_id, branch_id: m.branch_id, balance: 0, opened_on: ctx.today(), status: 'active', weekly_amount: o.weeklyAmount }, { audit: `Savings account ${accNo} opened` });
        if (o.initialDeposit > 0) await postSavingsTxn(ctx, trx, { accountId: a.id, type: 'deposit', amount: o.initialDeposit, date: ctx.today(), method: o.method });
        return a.id;
      });
    },
    async transact(arg: unknown) {
      const t = z.object({ accountId: z.string(), type: z.enum(['deposit', 'withdrawal']), amount: z.number().int().positive(), date: z.string().optional(), method: zMethod.default('cash'), txnRef: z.string().optional().nullable(), note: z.string().optional().nullable() }).parse(arg);
      ctx.require('savings', 'create');
      const acc = await db.selectFrom('savings_accounts').select(['samity_id', 'branch_id']).where('id', '=', t.accountId).executeTakeFirstOrThrow();
      ctx.assertSamity(acc.samity_id, acc.branch_id);
      const r = await db.transaction().execute((trx) => postSavingsTxn(ctx, trx, { ...t, date: t.date ?? ctx.today() }));
      ctx.emit('data-changed', 'savings');
      return r;
    },
    async decideWithdrawal(arg: unknown) {
      const { txnId, approve, comment } = z.object({ txnId: z.string(), approve: z.boolean(), comment: z.string().optional().nullable() }).parse(arg);
      ctx.require('savings', 'approve');
      return db.transaction().execute(async (trx) => {
        const t = await trx.selectFrom('savings_txns').selectAll().where('id', '=', txnId).executeTakeFirstOrThrow();
        if (t.status !== 'pending_approval') throw new ServiceError('This withdrawal is not pending');
        ctx.assertBranch(t.branch_id);
        if (!approve) {
          await ctx.update(trx, 'savings_txns', t.id, { status: 'rejected', note: comment ?? t.note, approved_by: ctx.userId }, { audit: `Withdrawal ${t.receipt_no} rejected` });
          return 'rejected';
        }
        await ctx.update(trx, 'savings_txns', t.id, { status: 'superseded', approved_by: ctx.userId });
        const r = await postSavingsTxn(ctx, trx, { accountId: t.account_id, type: 'withdrawal', amount: t.amount, date: ctx.today(), method: t.method as PaymentMethod, txnRef: t.txn_ref, note: `Approved: ${comment ?? ''}`, receiptNo: t.receipt_no }, { force: true });
        await ctx.audit(trx, 'approve', 'savings_txns', t.id, null, null, `Withdrawal ${t.receipt_no} approved`);
        return r.status;
      });
    },
    /** Post interest on average daily balance for all active accounts since their last posting. */
    async postInterest(arg: unknown) {
      const { upTo } = z.object({ upTo: z.string() }).parse(arg);
      ctx.require('savings', 'approve');
      const accounts = await scoped(ctx, db.selectFrom('savings_accounts as a').innerJoin('savings_products as p', 'p.id', 'a.product_id').select(['a.id', 'a.account_no', 'a.balance', 'a.opened_on', 'a.last_interest_on', 'a.branch_id', 'p.rate_bp', 'p.kind']).where('a.status', '=', 'active').where('a.deleted_at', 'is', null).where('p.rate_bp', '>', 0), 'a.branch_id').execute();
      let total = 0;
      let count = 0;
      const byBranch = new Map<string, Map<string, number>>();
      await db.transaction().execute(async (trx) => {
        for (const a of accounts) {
          const from = a.last_interest_on ? addDays(a.last_interest_on, 1) : a.opened_on;
          if (from > upTo) continue;
          const to = addDays(upTo, 1);
          const txns = await trx.selectFrom('savings_txns').select(['txn_date', 'type', 'amount']).where('account_id', '=', a.id).where('status', '=', 'posted').where('txn_date', '>=', from).execute();
          const later = txns.filter((t) => t.txn_date >= to).reduce((s, t) => s + (t.type === 'withdrawal' ? -t.amount : t.amount), 0);
          const inWin = txns.filter((t) => t.txn_date < to);
          const closingAtTo = a.balance - later;
          const opening = closingAtTo - inWin.reduce((s, t) => s + (t.type === 'withdrawal' ? -t.amount : t.amount), 0);
          const adb = averageDailyBalance(opening, inWin.map((t) => ({ date: t.txn_date, delta: t.type === 'withdrawal' ? -t.amount : t.amount })), from, to);
          const interest = savingsInterest(adb, a.rate_bp, diffDays(to, from));
          if (interest <= 0) {
            await ctx.update(trx, 'savings_accounts', a.id, { last_interest_on: upTo });
            continue;
          }
          const bal = a.balance + interest;
          const rcpt = await ctx.nextNumber(trx, 'savings.interest', 'INT-', 7);
          await ctx.insert(trx, 'savings_txns', { receipt_no: rcpt, account_id: a.id, member_id: (await trx.selectFrom('savings_accounts').select('member_id').where('id', '=', a.id).executeTakeFirstOrThrow()).member_id, branch_id: a.branch_id, type: 'interest', amount: interest, balance_after: bal, txn_date: upTo, method: 'transfer', status: 'posted', note: `Interest ${from} → ${upTo}` });
          await ctx.update(trx, 'savings_accounts', a.id, { balance: bal, last_interest_on: upTo });
          const m = byBranch.get(a.branch_id) ?? new Map();
          m.set(a.kind, (m.get(a.kind) ?? 0) + interest);
          byBranch.set(a.branch_id, m);
          total += interest;
          count++;
        }
        for (const [branchId, kinds] of byBranch) {
          const lines = [...kinds].map(([kind, amt]) => ({ account: `sys:${liabilityKey(kind)}`, credit: amt }));
          const sumAmt = [...kinds.values()].reduce((s, x) => s + x, 0);
          await post(ctx, trx, { type: 'JV', date: upTo, branchId, narration: `Savings interest posting up to ${upTo}`, source: 'savings_interest', lines: [{ account: `sys:${SYS.savingsInterestExp}`, debit: sumAmt }, ...lines] });
        }
        await ctx.audit(trx, 'post_interest', 'savings_accounts', null, null, { upTo, total, count }, `Savings interest posted: ${count} accounts, ৳${total / 100}`);
      });
      return { total, count };
    },
    async close(arg: unknown) {
      const { id, method } = z.object({ id: z.string(), method: zMethod.default('cash') }).parse(arg);
      ctx.require('savings', 'approve');
      return db.transaction().execute(async (trx) => {
        const a = await trx.selectFrom('savings_accounts').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
        ctx.assertBranch(a.branch_id);
        const open = await trx.selectFrom('loans').select('id').where('member_id', '=', a.member_id).where('status', '=', 'disbursed').executeTakeFirst();
        const p = await trx.selectFrom('savings_products').select('kind').where('id', '=', a.product_id).executeTakeFirstOrThrow();
        if (open && p.kind === 'compulsory') throw new ServiceError('Compulsory savings cannot be closed while the member has an active loan');
        if (a.balance > 0) {
          const cash = methodAccount(method);
          const rcpt = await receiptNumber(ctx, trx, ctx.today());
          const vId = await post(ctx, trx, { type: 'PV', date: ctx.today(), branchId: a.branch_id, narration: `Savings closure ${a.account_no}`, source: 'savings_closure', sourceId: a.id, lines: [{ account: `sys:${liabilityKey(p.kind)}`, debit: a.balance }, { account: cash, credit: a.balance }] });
          await ctx.insert(trx, 'savings_txns', { receipt_no: rcpt, account_id: a.id, member_id: a.member_id, branch_id: a.branch_id, samity_id: a.samity_id, type: 'closure', amount: a.balance, balance_after: 0, txn_date: ctx.today(), method, voucher_id: vId, status: 'posted', collector_id: ctx.userId });
        }
        await ctx.update(trx, 'savings_accounts', a.id, { balance: 0, status: 'closed', closed_on: ctx.today() }, { audit: `Savings account ${a.account_no} closed` });
        return true;
      });
    },
  };
}
