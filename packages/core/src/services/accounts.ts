import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError } from '../context';
import { addDays, addMonths, diffDays, endOfMonth, fiscalYearStart } from '../dates';
import { roundDiv } from '../money';
import { post, reverse, SYS, clearAccountCache } from './ledger';
import { scoped } from './common';

type AcctType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
const NORMAL_DEBIT: Record<AcctType, boolean> = { asset: true, expense: true, liability: false, equity: false, income: false };

export function accountsService(ctx: Ctx) {
  const db = ctx.db;
  const branchFilter = (branchId?: string | null) => {
    const s = ctx.requireSession();
    if (branchId) {
      ctx.assertBranch(branchId);
      return [branchId];
    }
    return s.branchIds;
  };

  async function balances(opts: { from?: string; to: string; branchId?: string | null; fundId?: string | null }) {
    const branches = branchFilter(opts.branchId);
    let q = db.selectFrom('voucher_lines as vl').innerJoin('vouchers as v', 'v.id', 'vl.voucher_id')
      .select(['vl.account_id', sql<number>`SUM(vl.debit)`.as('dr'), sql<number>`SUM(vl.credit)`.as('cr')])
      .where('vl.voucher_date', '<=', opts.to).where('vl.deleted_at', 'is', null).where('v.deleted_at', 'is', null);
    if (opts.from) q = q.where('vl.voucher_date', '>=', opts.from);
    if (branches) q = q.where('vl.branch_id', 'in', branches.length ? branches : ['__']);
    if (opts.fundId) q = q.where('vl.fund_id', '=', opts.fundId);
    const rows = await q.groupBy('vl.account_id').execute();
    return new Map(rows.map((r) => [r.account_id, { dr: Number(r.dr), cr: Number(r.cr) }]));
  }
  async function chart() {
    return db.selectFrom('accounts').selectAll().where('deleted_at', 'is', null).orderBy('code').execute();
  }

  return {
    async chart() {
      ctx.require('accounts', 'view');
      const accts = await chart();
      const bal = await balances({ to: '9999-12-31' });
      return accts.map((a) => {
        const b = bal.get(a.id) ?? { dr: 0, cr: 0 };
        const nd = NORMAL_DEBIT[a.type as AcctType];
        return { ...a, balance: nd ? b.dr - b.cr : b.cr - b.dr };
      });
    },
    async saveAccount(arg: unknown) {
      const a = z.object({ id: z.string().optional(), code: z.string().regex(/^\d{3,8}$/, 'Numeric code 3–8 digits'), name: z.string().min(2), name_bn: z.string().optional().nullable(), type: z.enum(['asset', 'liability', 'equity', 'income', 'expense']), parent_id: z.string().nullable(), is_group: z.boolean().default(false), is_bank: z.boolean().default(false), is_cash: z.boolean().default(false) }).parse(arg);
      ctx.require('accounts', a.id ? 'edit' : 'create');
      const dupe = await db.selectFrom('accounts').select('id').where('code', '=', a.code).where('deleted_at', 'is', null).executeTakeFirst();
      if (dupe && dupe.id !== a.id) throw new ServiceError(`Account code ${a.code} already exists`);
      const { id, ...rest } = a;
      const row = { ...rest, is_group: rest.is_group ? 1 : 0, is_bank: rest.is_bank ? 1 : 0, is_cash: rest.is_cash ? 1 : 0, name_bn: rest.name_bn ?? null };
      await db.transaction().execute(async (trx) => {
        if (id) await ctx.update(trx, 'accounts', id, row, { audit: `Account ${a.code} updated` });
        else await ctx.insert(trx, 'accounts', row, { audit: `Account ${a.code} ${a.name} created` });
      });
      clearAccountCache(ctx);
      return true;
    },
    async postingAccounts() {
      ctx.requireSession();
      return db.selectFrom('accounts').select(['id', 'code', 'name', 'name_bn', 'type', 'is_bank', 'is_cash', 'system_key']).where('is_group', '=', 0).where('deleted_at', 'is', null).where('is_active', '=', 1).orderBy('code').execute();
    },
    async vouchers(arg: unknown) {
      ctx.require('accounts', 'view');
      const f = z.object({ from: z.string(), to: z.string(), type: z.string().optional(), branchId: z.string().optional(), source: z.string().optional(), q: z.string().optional() }).parse(arg);
      let q = db.selectFrom('vouchers as v').innerJoin('org_units as b', 'b.id', 'v.branch_id').leftJoin('funds as f', 'f.id', 'v.fund_id').leftJoin('users as u', 'u.id', 'v.created_by')
        .select(['v.id', 'v.voucher_no', 'v.type', 'v.voucher_date', 'v.narration', 'v.source', 'v.status', 'v.total', 'v.method', 'v.txn_ref', 'b.name as branch', 'f.name as fund', 'u.full_name as posted_by'])
        .where('v.voucher_date', '>=', f.from).where('v.voucher_date', '<=', f.to).where('v.deleted_at', 'is', null);
      q = scoped(ctx, q, 'v.branch_id');
      if (f.type) q = q.where('v.type', '=', f.type);
      if (f.branchId) q = q.where('v.branch_id', '=', f.branchId);
      if (f.source) q = q.where('v.source', '=', f.source);
      if (f.q) q = q.where((eb) => eb.or([eb('v.voucher_no', 'like', `%${f.q}%`), eb('v.narration', 'like', `%${f.q}%`)]));
      return q.orderBy('v.voucher_date', 'desc').orderBy('v.voucher_no', 'desc').limit(20000).execute();
    },
    async voucher(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('accounts', 'view');
      const v = await db.selectFrom('vouchers as v').innerJoin('org_units as b', 'b.id', 'v.branch_id').leftJoin('funds as f', 'f.id', 'v.fund_id').leftJoin('users as u', 'u.id', 'v.created_by').selectAll('v').select(['b.name as branch', 'b.address as branch_address', 'f.name as fund', 'u.full_name as posted_by']).where('v.id', '=', id).executeTakeFirstOrThrow();
      ctx.assertBranch(v.branch_id);
      const lines = await db.selectFrom('voucher_lines as l').innerJoin('accounts as a', 'a.id', 'l.account_id').select(['l.id', 'l.debit', 'l.credit', 'l.narration', 'a.code', 'a.name', 'a.name_bn']).where('l.voucher_id', '=', id).orderBy('l.line_no').execute();
      return { voucher: v, lines };
    },
    async createVoucher(arg: unknown) {
      const v = z.object({
        type: z.enum(['RV', 'PV', 'JV', 'CV']), date: z.string(), branchId: z.string(), fundId: z.string().nullable().optional(), narration: z.string().min(3, 'Enter narration'), method: z.string().optional().nullable(), txnRef: z.string().optional().nullable(),
        lines: z.array(z.object({ accountId: z.string().min(1, 'Select account'), debit: z.number().int().min(0), credit: z.number().int().min(0), narration: z.string().optional().nullable() })).min(2, 'At least two lines'),
      }).parse(arg);
      ctx.require('accounts', 'create');
      ctx.assertBranch(v.branchId);
      const id = await db.transaction().execute(async (trx) => {
        const vid = await post(ctx, trx, { type: v.type, date: v.date, branchId: v.branchId, fundId: v.fundId ?? null, narration: v.narration, method: v.method, txnRef: v.txnRef, lines: v.lines.map((l) => ({ account: l.accountId, debit: l.debit, credit: l.credit, narration: l.narration ?? undefined })) });
        await ctx.audit(trx, 'create', 'vouchers', vid, null, v, `Manual ${v.type} voucher posted`);
        return vid;
      });
      ctx.emit('data-changed', 'accounts');
      return id;
    },
    async reverseVoucher(arg: unknown) {
      const { id, reason } = z.object({ id: z.string(), reason: z.string().min(3) }).parse(arg);
      ctx.require('accounts', 'approve');
      return db.transaction().execute((trx) => reverse(ctx, trx, id, reason));
    },
    async ledger(arg: unknown) {
      ctx.require('accounts', 'view');
      const f = z.object({ accountId: z.string(), from: z.string(), to: z.string(), branchId: z.string().optional().nullable(), fundId: z.string().optional().nullable() }).parse(arg);
      const acct = await db.selectFrom('accounts').selectAll().where('id', '=', f.accountId).executeTakeFirstOrThrow();
      const branches = branchFilter(f.branchId);
      const nd = NORMAL_DEBIT[acct.type as AcctType];
      let ob = db.selectFrom('voucher_lines').select([sql<number>`COALESCE(SUM(debit),0)`.as('dr'), sql<number>`COALESCE(SUM(credit),0)`.as('cr')]).where('account_id', '=', f.accountId).where('voucher_date', '<', f.from).where('deleted_at', 'is', null);
      if (branches) ob = ob.where('branch_id', 'in', branches.length ? branches : ['__']);
      if (f.fundId) ob = ob.where('fund_id', '=', f.fundId);
      const o = await ob.executeTakeFirstOrThrow();
      const opening = nd ? Number(o.dr) - Number(o.cr) : Number(o.cr) - Number(o.dr);
      let q = db.selectFrom('voucher_lines as l').innerJoin('vouchers as v', 'v.id', 'l.voucher_id').innerJoin('org_units as b', 'b.id', 'l.branch_id').select(['l.id', 'l.voucher_date', 'l.debit', 'l.credit', 'l.narration as line_narration', 'v.voucher_no', 'v.type', 'v.narration', 'v.id as voucher_id', 'b.name as branch'])
        .where('l.account_id', '=', f.accountId).where('l.voucher_date', '>=', f.from).where('l.voucher_date', '<=', f.to).where('l.deleted_at', 'is', null);
      if (branches) q = q.where('l.branch_id', 'in', branches.length ? branches : ['__']);
      if (f.fundId) q = q.where('l.fund_id', '=', f.fundId);
      const rows = await q.orderBy('l.voucher_date').orderBy('v.voucher_no').execute();
      let bal = opening;
      const out = rows.map((r) => {
        bal += nd ? r.debit - r.credit : r.credit - r.debit;
        return { ...r, balance: bal };
      });
      return { account: acct, opening, rows: out, closing: bal, totalDebit: rows.reduce((s, r) => s + r.debit, 0), totalCredit: rows.reduce((s, r) => s + r.credit, 0) };
    },
    async trialBalance(arg: unknown) {
      ctx.require('reports_finance', 'view');
      const f = z.object({ to: z.string(), branchId: z.string().optional().nullable(), fundId: z.string().optional().nullable() }).parse(arg);
      const accts = (await chart()).filter((a) => !a.is_group);
      const bal = await balances({ to: f.to, branchId: f.branchId, fundId: f.fundId });
      const rows = accts.map((a) => {
        const b = bal.get(a.id) ?? { dr: 0, cr: 0 };
        const net = b.dr - b.cr;
        return { id: a.id, code: a.code, name: a.name, name_bn: a.name_bn, type: a.type, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
      }).filter((r) => r.debit || r.credit);
      return { rows, totalDebit: rows.reduce((s, r) => s + r.debit, 0), totalCredit: rows.reduce((s, r) => s + r.credit, 0) };
    },
    async incomeStatement(arg: unknown) {
      ctx.require('reports_finance', 'view');
      const f = z.object({ from: z.string(), to: z.string(), branchId: z.string().optional().nullable(), fundId: z.string().optional().nullable() }).parse(arg);
      const accts = (await chart()).filter((a) => !a.is_group && (a.type === 'income' || a.type === 'expense'));
      const bal = await balances(f);
      const line = (a: (typeof accts)[number]) => {
        const b = bal.get(a.id) ?? { dr: 0, cr: 0 };
        return { code: a.code, name: a.name, name_bn: a.name_bn, amount: a.type === 'income' ? b.cr - b.dr : b.dr - b.cr };
      };
      const income = accts.filter((a) => a.type === 'income').map(line).filter((l) => l.amount);
      const expense = accts.filter((a) => a.type === 'expense').map(line).filter((l) => l.amount);
      const ti = income.reduce((s, l) => s + l.amount, 0);
      const te = expense.reduce((s, l) => s + l.amount, 0);
      return { income, expense, totalIncome: ti, totalExpense: te, surplus: ti - te };
    },
    async balanceSheet(arg: unknown) {
      ctx.require('reports_finance', 'view');
      const f = z.object({ to: z.string(), branchId: z.string().optional().nullable(), fundId: z.string().optional().nullable() }).parse(arg);
      const accts = (await chart()).filter((a) => !a.is_group);
      const bal = await balances({ to: f.to, branchId: f.branchId, fundId: f.fundId });
      const sect = (type: AcctType) => accts.filter((a) => a.type === type).map((a) => {
        const b = bal.get(a.id) ?? { dr: 0, cr: 0 };
        return { code: a.code, name: a.name, name_bn: a.name_bn, amount: NORMAL_DEBIT[type] ? b.dr - b.cr : b.cr - b.dr };
      }).filter((l) => l.amount);
      const inc = accts.filter((a) => a.type === 'income').reduce((s, a) => s + ((bal.get(a.id)?.cr ?? 0) - (bal.get(a.id)?.dr ?? 0)), 0);
      const exp = accts.filter((a) => a.type === 'expense').reduce((s, a) => s + ((bal.get(a.id)?.dr ?? 0) - (bal.get(a.id)?.cr ?? 0)), 0);
      const assets = sect('asset');
      const liabilities = sect('liability');
      const equity = sect('equity');
      equity.push({ code: '—', name: 'Surplus / (Deficit) to date', name_bn: 'চলতি উদ্বৃত্ত / (ঘাটতি)', amount: inc - exp });
      const ta = assets.reduce((s, l) => s + l.amount, 0);
      const tl = liabilities.reduce((s, l) => s + l.amount, 0);
      const te = equity.reduce((s, l) => s + l.amount, 0);
      return { assets, liabilities, equity, totalAssets: ta, totalLiabilities: tl, totalEquity: te, balanced: ta === tl + te };
    },
    async cashBook(arg: unknown) {
      ctx.require('accounts', 'view');
      const f = z.object({ from: z.string(), to: z.string(), branchId: z.string().optional().nullable(), kind: z.enum(['cash', 'bank', 'wallet']).default('cash') }).parse(arg);
      const acct = await db.selectFrom('accounts').select('id').where('system_key', '=', f.kind === 'cash' ? SYS.cash : f.kind === 'bank' ? SYS.bank : SYS.wallet).executeTakeFirstOrThrow();
      return this.ledger({ accountId: acct.id, from: f.from, to: f.to, branchId: f.branchId });
    },
    async dayBook(arg: unknown) {
      ctx.require('accounts', 'view');
      const f = z.object({ date: z.string(), branchId: z.string().optional().nullable() }).parse(arg);
      const branches = branchFilter(f.branchId);
      let q = db.selectFrom('voucher_lines as l').innerJoin('vouchers as v', 'v.id', 'l.voucher_id').innerJoin('accounts as a', 'a.id', 'l.account_id').select(['v.voucher_no', 'v.type', 'v.narration', 'a.code', 'a.name', 'l.debit', 'l.credit', 'v.id as voucher_id']).where('l.voucher_date', '=', f.date).where('l.deleted_at', 'is', null);
      if (branches) q = q.where('l.branch_id', 'in', branches.length ? branches : ['__']);
      const rows = await q.orderBy('v.voucher_no').orderBy('l.line_no').execute();
      return { rows, totalDebit: rows.reduce((s, r) => s + r.debit, 0), totalCredit: rows.reduce((s, r) => s + r.credit, 0) };
    },
    async receiptsPayments(arg: unknown) {
      ctx.require('reports_finance', 'view');
      const f = z.object({ from: z.string(), to: z.string(), branchId: z.string().optional().nullable() }).parse(arg);
      const branches = branchFilter(f.branchId);
      const cashIds = (await db.selectFrom('accounts').select('id').where((eb) => eb.or([eb('is_cash', '=', 1), eb('is_bank', '=', 1), eb('system_key', '=', SYS.wallet)])).execute()).map((a) => a.id);
      const openClose = async (date: string, inclusive: boolean) => {
        let q = db.selectFrom('voucher_lines').select([sql<number>`COALESCE(SUM(debit - credit),0)`.as('b')]).where('account_id', 'in', cashIds).where('voucher_date', inclusive ? '<=' : '<', date).where('deleted_at', 'is', null);
        if (branches) q = q.where('branch_id', 'in', branches.length ? branches : ['__']);
        return Number((await q.executeTakeFirstOrThrow()).b);
      };
      // counter-account analysis of cash/bank vouchers
      let q = db.selectFrom('voucher_lines as l').innerJoin('accounts as a', 'a.id', 'l.account_id')
        .select(['a.code', 'a.name', 'a.name_bn', sql<number>`SUM(l.credit)`.as('receipts'), sql<number>`SUM(l.debit)`.as('payments')])
        .where('l.voucher_date', '>=', f.from).where('l.voucher_date', '<=', f.to).where('l.deleted_at', 'is', null).where('l.account_id', 'not in', cashIds)
        .where('l.voucher_id', 'in', db.selectFrom('voucher_lines').select('voucher_id').where('account_id', 'in', cashIds));
      if (branches) q = q.where('l.branch_id', 'in', branches.length ? branches : ['__']);
      const rows = await q.groupBy(['a.code', 'a.name', 'a.name_bn']).orderBy('a.code').execute();
      const receipts = rows.filter((r) => Number(r.receipts) > 0).map((r) => ({ code: r.code, name: r.name, name_bn: r.name_bn, amount: Number(r.receipts) }));
      const payments = rows.filter((r) => Number(r.payments) > 0).map((r) => ({ code: r.code, name: r.name, name_bn: r.name_bn, amount: Number(r.payments) }));
      return { opening: await openClose(f.from, false), closing: await openClose(f.to, true), receipts, payments, totalReceipts: receipts.reduce((s, r) => s + r.amount, 0), totalPayments: payments.reduce((s, r) => s + r.amount, 0) };
    },
    async fundStatement(arg: unknown) {
      ctx.require('reports_finance', 'view');
      const f = z.object({ from: z.string(), to: z.string() }).parse(arg);
      const funds = await db.selectFrom('funds').selectAll().where('deleted_at', 'is', null).execute();
      const out = [];
      for (const fund of funds) {
        const is = await this.incomeStatement({ from: f.from, to: f.to, fundId: fund.id });
        const opening = await this.incomeStatement({ from: '1900-01-01', to: addDays(f.from, -1), fundId: fund.id });
        out.push({ fund: fund.name, fundId: fund.id, opening: opening.surplus, income: is.totalIncome, expense: is.totalExpense, closing: opening.surplus + is.surplus });
      }
      return out;
    },
    async reconciliation(arg: unknown) {
      ctx.require('accounts', 'view');
      const f = z.object({ accountId: z.string().optional(), from: z.string(), to: z.string(), branchId: z.string().optional().nullable() }).parse(arg);
      const banks = await db.selectFrom('accounts').select(['id', 'code', 'name']).where('is_bank', '=', 1).where('is_group', '=', 0).where('deleted_at', 'is', null).execute();
      const accountId = f.accountId ?? banks[0]?.id;
      if (!accountId) return { banks, rows: [], bookBalance: 0, reconciledBalance: 0, accountId: null };
      const led = await this.ledger({ accountId, from: f.from, to: f.to, branchId: f.branchId });
      const rec = await db.selectFrom('voucher_lines').select(['id', 'reconciled_on']).where('account_id', '=', accountId).where('voucher_date', '>=', f.from).where('voucher_date', '<=', f.to).execute();
      const recMap = new Map(rec.map((r) => [r.id, r.reconciled_on]));
      const rows = led.rows.map((r) => ({ ...r, reconciled_on: recMap.get(r.id) ?? null }));
      const unrec = rows.filter((r) => !r.reconciled_on).reduce((s, r) => s + r.debit - r.credit, 0);
      return { banks, accountId, rows, bookBalance: led.closing, reconciledBalance: led.closing - unrec, unreconciled: unrec };
    },
    async markReconciled(arg: unknown) {
      const { lineIds, date } = z.object({ lineIds: z.array(z.string()), date: z.string().nullable() }).parse(arg);
      ctx.require('accounts', 'edit');
      await db.transaction().execute(async (trx) => {
        for (const id of lineIds) await ctx.update(trx, 'voucher_lines', id, { reconciled_on: date });
        await ctx.audit(trx, 'reconcile', 'voucher_lines', null, null, { count: lineIds.length, date }, `${lineIds.length} bank lines ${date ? 'reconciled' : 'unreconciled'}`);
      });
      return true;
    },
    async funds() {
      ctx.requireSession();
      return db.selectFrom('funds').selectAll().where('deleted_at', 'is', null).execute();
    },
    // ---------- fixed assets ----------
    async assets() {
      ctx.require('assets', 'view');
      return scoped(ctx, db.selectFrom('fixed_assets as f').innerJoin('org_units as b', 'b.id', 'f.branch_id').innerJoin('accounts as a', 'a.id', 'f.account_id').selectAll('f').select(['b.name as branch', 'a.name as account']).where('f.deleted_at', 'is', null), 'f.branch_id').orderBy('f.code').execute();
    },
    async saveAsset(arg: unknown) {
      const a = z.object({ id: z.string().optional(), name: z.string().min(2), category: z.string().min(2), account_id: z.string(), branch_id: z.string(), acquired_on: z.string(), cost: z.number().int().positive(), salvage: z.number().int().min(0), life_months: z.number().int().min(1).max(600), location: z.string().optional().nullable(), method: z.enum(['cash', 'bank']).default('cash') }).parse(arg);
      ctx.require('assets', a.id ? 'edit' : 'create');
      ctx.assertBranch(a.branch_id);
      return db.transaction().execute(async (trx) => {
        const { id, method, ...rest } = a;
        if (id) {
          await ctx.update(trx, 'fixed_assets', id, { name: rest.name, category: rest.category, location: rest.location ?? null, life_months: rest.life_months, salvage: rest.salvage }, { audit: `Asset ${a.name} updated` });
          return id;
        }
        const code = await ctx.nextNumber(trx, 'asset', 'FA-', 5);
        const row = await ctx.insert(trx, 'fixed_assets', { ...rest, code, location: rest.location ?? null, status: 'active' }, { audit: `Asset ${a.name} registered` });
        await post(ctx, trx, { type: 'PV', date: a.acquired_on, branchId: a.branch_id, narration: `Purchase of ${a.name} (${code})`, source: 'asset_purchase', sourceId: row.id, lines: [{ account: a.account_id, debit: a.cost }, { account: `sys:${method === 'bank' ? SYS.bank : SYS.cash}`, credit: a.cost }] });
        return row.id;
      });
    },
    /** Straight-line monthly depreciation up to the end of the given month. */
    async runDepreciation(arg: unknown) {
      const { month } = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }).parse(arg);
      ctx.require('assets', 'edit');
      const upTo = endOfMonth(month + '-01');
      const assets = await scoped(ctx, db.selectFrom('fixed_assets').selectAll().where('status', '=', 'active').where('deleted_at', 'is', null).where('acquired_on', '<=', upTo), 'branch_id').execute();
      let total = 0;
      await db.transaction().execute(async (trx) => {
        const byBranch = new Map<string, number>();
        for (const a of assets) {
          const start = a.last_dep_on ? addDays(a.last_dep_on, 1) : a.acquired_on;
          if (start > upTo) continue;
          const months = Math.max(0, Math.round(diffDays(addDays(upTo, 1), start) / 30.4375));
          if (!months) continue;
          const monthly = roundDiv(a.cost - a.salvage, a.life_months);
          const dep = Math.min(monthly * months, a.cost - a.salvage - a.accumulated_dep);
          if (dep <= 0) continue;
          await ctx.update(trx, 'fixed_assets', a.id, { accumulated_dep: a.accumulated_dep + dep, last_dep_on: upTo });
          byBranch.set(a.branch_id, (byBranch.get(a.branch_id) ?? 0) + dep);
          total += dep;
        }
        for (const [branchId, amt] of byBranch) await post(ctx, trx, { type: 'JV', date: upTo, branchId, narration: `Depreciation up to ${upTo}`, source: 'depreciation', lines: [{ account: `sys:${SYS.depExp}`, debit: amt }, { account: `sys:${SYS.accDep}`, credit: amt }] });
        await ctx.audit(trx, 'depreciation', 'fixed_assets', null, null, { month, total }, `Depreciation run ${month}: ৳${total / 100}`);
      });
      return { total, count: assets.length };
    },
    async disposeAsset(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('assets', 'delete');
      await db.transaction().execute((trx) => ctx.update(trx, 'fixed_assets', id, { status: 'disposed', disposed_on: ctx.today() }, { audit: 'Asset disposed' }));
      return true;
    },
    // ---------- periods ----------
    async periods() {
      ctx.require('period_close', 'view');
      const rows = await db.selectFrom('periods as p').leftJoin('users as u', 'u.id', 'p.closed_by').selectAll('p').select('u.full_name as closed_by_name').where('p.deleted_at', 'is', null).orderBy('period', 'desc').execute();
      const months: string[] = [];
      const start = fiscalYearStart(ctx.today());
      for (let m = addMonths(start, -12); m <= ctx.today(); m = addMonths(m, 1)) months.push(m.slice(0, 7));
      return months.reverse().map((m) => rows.find((r) => r.period === m) ?? { period: m, status: 'open', closed_by_name: null, closed_at: null, id: null });
    },
    async setPeriod(arg: unknown) {
      const { period, status } = z.object({ period: z.string().regex(/^\d{4}-\d{2}$/), status: z.enum(['open', 'closed']) }).parse(arg);
      ctx.require('period_close', 'approve');
      if (status === 'closed') {
        const tb = await this.trialBalance({ to: endOfMonth(period + '-01') });
        if (tb.totalDebit !== tb.totalCredit) throw new ServiceError('Trial balance does not balance – cannot close period');
      }
      await db.transaction().execute(async (trx) => {
        const cur = await trx.selectFrom('periods').select('id').where('period', '=', period).executeTakeFirst();
        if (cur) await ctx.update(trx, 'periods', cur.id, { status, closed_by: status === 'closed' ? ctx.userId : null, closed_at: status === 'closed' ? ctx.nowIso() : null }, { audit: `Period ${period} ${status}` });
        else await ctx.insert(trx, 'periods', { period, status, closed_by: ctx.userId, closed_at: ctx.nowIso() }, { audit: `Period ${period} ${status}` });
      });
      return true;
    },
    async expense(arg: unknown) {
      const e = z.object({ date: z.string(), branchId: z.string(), accountId: z.string(), amount: z.number().int().positive(), method: z.enum(['cash', 'bank', 'bkash', 'nagad', 'rocket']).default('cash'), narration: z.string().min(3), fundId: z.string().optional().nullable() }).parse(arg);
      ctx.require('accounts', 'create');
      return db.transaction().execute((trx) => post(ctx, trx, { type: 'PV', date: e.date, branchId: e.branchId, fundId: e.fundId, narration: e.narration, source: 'expense', method: e.method, lines: [{ account: e.accountId, debit: e.amount }, { account: `sys:${e.method === 'bank' ? SYS.bank : e.method === 'cash' ? SYS.cash : SYS.wallet}`, credit: e.amount }] }));
    },
  };
}
