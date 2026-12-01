/** Double-entry posting engine shared by every module. All financial postings go through `post()`. */
import { Ctx, ServiceError, type Trx } from '../context';
import { sum, type Paisa } from '../money';
import type { PaymentMethod } from '../validation';

export const SYS = {
  cash: 'cash', bank: 'bank', wallet: 'wallet', loans: 'loans_receivable', llp: 'loan_loss_provision', interestIncome: 'interest_income',
  feeIncome: 'fee_income', compulsorySavings: 'savings_compulsory', voluntarySavings: 'savings_voluntary', insuranceFund: 'insurance_fund',
  savingsInterestExp: 'savings_interest_expense', provisionExp: 'provision_expense', salaryExp: 'salary_expense', incentiveExp: 'incentive_expense',
  pfPayable: 'pf_payable', taxPayable: 'tax_payable', staffAdvance: 'staff_advance', depExp: 'depreciation_expense', accDep: 'accumulated_depreciation',
  grantIncome: 'grant_income', programExp: 'program_expense', capitalFund: 'capital_fund', retained: 'retained_surplus', admissionIncome: 'admission_income',
  borrowings: 'borrowings', officeRent: 'office_rent', utilities: 'utilities', travel: 'travel', stationery: 'stationery', training: 'training', misc: 'misc_expense',
} as const;

export interface PostLine {
  account: string; // account id or system key prefixed with "sys:"
  debit?: Paisa;
  credit?: Paisa;
  narration?: string;
}
export interface PostInput {
  type: 'RV' | 'PV' | 'JV' | 'CV';
  date: string;
  branchId: string;
  fundId?: string | null;
  narration: string;
  source?: string;
  sourceId?: string | null;
  method?: string | null;
  txnRef?: string | null;
  lines: PostLine[];
}

export const methodAccount = (m: PaymentMethod | string | null | undefined) =>
  m === 'bank' ? `sys:${SYS.bank}` : m === 'bkash' || m === 'nagad' || m === 'rocket' ? `sys:${SYS.wallet}` : `sys:${SYS.cash}`;

const sysCache = new WeakMap<object, Map<string, string>>();

export async function accountIdFor(ctx: Ctx, trx: Trx, ref: string): Promise<string> {
  if (!ref.startsWith('sys:')) return ref;
  const key = ref.slice(4);
  let cache = sysCache.get(ctx);
  if (!cache) sysCache.set(ctx, (cache = new Map()));
  const hit = cache.get(key);
  if (hit) return hit;
  const row = await trx.selectFrom('accounts').select('id').where('system_key', '=', key).where('deleted_at', 'is', null).executeTakeFirst();
  if (!row) throw new ServiceError(`Chart of accounts is missing system account "${key}"`);
  cache.set(key, row.id);
  return row.id;
}
export function clearAccountCache(ctx: Ctx) {
  sysCache.delete(ctx);
}

export async function assertPeriodOpen(trx: Trx, date: string) {
  const p = await trx.selectFrom('periods').select('status').where('period', '=', date.slice(0, 7)).where('deleted_at', 'is', null).executeTakeFirst();
  if (p?.status === 'closed') throw new ServiceError(`Accounting period ${date.slice(0, 7)} is closed. Reopen it or post in an open period.`, 'period_closed');
}

export async function post(ctx: Ctx, trx: Trx, input: PostInput): Promise<string> {
  const lines = input.lines.filter((l) => (l.debit ?? 0) !== 0 || (l.credit ?? 0) !== 0);
  for (const l of lines) {
    if (!Number.isSafeInteger(l.debit ?? 0) || !Number.isSafeInteger(l.credit ?? 0)) throw new ServiceError('Voucher amounts must be integer paisa');
    if ((l.debit ?? 0) < 0 || (l.credit ?? 0) < 0) throw new ServiceError('Voucher amounts cannot be negative');
  }
  const dr = sum(lines.map((l) => l.debit ?? 0));
  const cr = sum(lines.map((l) => l.credit ?? 0));
  if (dr !== cr) throw new ServiceError(`Voucher is not balanced: debit ${dr / 100} ≠ credit ${cr / 100}`);
  if (dr === 0) throw new ServiceError('Voucher has no amount');
  await assertPeriodOpen(trx, input.date);
  const fy = input.date.slice(2, 4) + input.date.slice(5, 7);
  const voucherNo = await ctx.nextNumber(trx, `voucher.${input.type}.${fy}`, `${input.type}-${fy}-`, 5);
  const v = await ctx.insert(trx, 'vouchers', {
    voucher_no: voucherNo, type: input.type, voucher_date: input.date, branch_id: input.branchId, fund_id: input.fundId ?? null, narration: input.narration,
    source: input.source ?? 'manual', source_id: input.sourceId ?? null, status: 'posted', total: dr, method: input.method ?? null, txn_ref: input.txnRef ?? null,
  });
  let n = 1;
  for (const l of lines) {
    await ctx.insert(trx, 'voucher_lines', {
      voucher_id: v.id, account_id: await accountIdFor(ctx, trx, l.account), debit: l.debit ?? 0, credit: l.credit ?? 0, narration: l.narration ?? null,
      branch_id: input.branchId, fund_id: input.fundId ?? null, voucher_date: input.date, line_no: n++,
    });
  }
  return v.id;
}

/** Reverse a posted voucher with a mirror entry (financial history is never edited or deleted). */
export async function reverse(ctx: Ctx, trx: Trx, voucherId: string, reason: string, date?: string): Promise<string> {
  const v = await trx.selectFrom('vouchers').selectAll().where('id', '=', voucherId).executeTakeFirstOrThrow();
  if (v.status === 'reversed') throw new ServiceError('Voucher is already reversed');
  const lines = await trx.selectFrom('voucher_lines').selectAll().where('voucher_id', '=', voucherId).where('deleted_at', 'is', null).execute();
  const rid = await post(ctx, trx, {
    type: v.type as PostInput['type'], date: date ?? ctx.today(), branchId: v.branch_id, fundId: v.fund_id, narration: `Reversal of ${v.voucher_no}: ${reason}`,
    source: 'reversal', sourceId: v.id, lines: lines.map((l) => ({ account: l.account_id, debit: l.credit, credit: l.debit, narration: l.narration ?? undefined })),
  });
  await ctx.update(trx, 'vouchers', v.id, { status: 'reversed', reversed_by: rid });
  await ctx.update(trx, 'vouchers', rid, { reversal_of: v.id });
  await ctx.audit(trx, 'reverse', 'vouchers', v.id, null, { reversal: rid, reason }, `Voucher ${v.voucher_no} reversed`);
  return rid;
}

export async function defaultFundId(trx: Trx): Promise<string | null> {
  return (await trx.selectFrom('funds').select('id').where('is_default', '=', 1).executeTakeFirst())?.id ?? null;
}
