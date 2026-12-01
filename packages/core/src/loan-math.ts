/** Pure loan mathematics – schedule generation, payment allocation, PAR & provisioning. All money in paisa. */
import { addDays, addMonths, diffDays, weekday, type ISODate } from './dates';
import { roundDiv, splitEven, sum, type Paisa } from './money';

export type Frequency = 'weekly' | 'biweekly' | 'monthly';
export type InterestMethod = 'flat' | 'declining';
export const PERIODS_PER_YEAR: Record<Frequency, number> = { weekly: 52, biweekly: 26, monthly: 12 };

export interface ScheduleInput {
  principal: Paisa;
  /** Annual rate in basis points (2400 = 24 %). */
  rateBp: number;
  installments: number;
  frequency: Frequency;
  method: InterestMethod;
  firstDueDate: ISODate;
  holidays?: ReadonlySet<string>;
  /** Weekday numbers that are not working days. Bangladesh: Friday (5). */
  weekend?: readonly number[];
  /** Rounding unit for installments – default whole taka (100 paisa). */
  unit?: Paisa;
}

export interface Installment {
  no: number;
  dueDate: ISODate;
  principal: Paisa;
  interest: Paisa;
  total: Paisa;
}

export function adjustToWorkingDay(d: ISODate, holidays: ReadonlySet<string> = new Set(), weekend: readonly number[] = [5]): ISODate {
  let cur = d;
  for (let i = 0; i < 30 && (holidays.has(cur) || weekend.includes(weekday(cur))); i++) cur = addDays(cur, 1);
  return cur;
}

export function dueDates(first: ISODate, n: number, f: Frequency, holidays?: ReadonlySet<string>, weekend?: readonly number[]): ISODate[] {
  const out: ISODate[] = [];
  for (let i = 0; i < n; i++) {
    const base = f === 'monthly' ? addMonths(first, i) : addDays(first, i * (f === 'weekly' ? 7 : 14));
    out.push(adjustToWorkingDay(base, holidays, weekend));
  }
  return out;
}

export function flatInterest(principal: Paisa, rateBp: number, installments: number, f: Frequency, unit: Paisa = 100): Paisa {
  const raw = roundDiv(principal * rateBp * installments, 10000 * PERIODS_PER_YEAR[f]);
  return roundDiv(raw, unit) * unit;
}

/** Level installment for declining balance, rounded UP to the unit so the loan never under-amortises. */
export function decliningInstallment(principal: Paisa, rateBp: number, n: number, f: Frequency, unit: Paisa = 100): Paisa {
  const r = rateBp / 10000 / PERIODS_PER_YEAR[f];
  const emi = r === 0 ? principal / n : (principal * r) / (1 - Math.pow(1 + r, -n));
  return Math.ceil(emi / unit) * unit;
}

export function generateSchedule(input: ScheduleInput): Installment[] {
  const { principal, rateBp, installments: n, frequency: f, method, unit = 100 } = input;
  if (!Number.isSafeInteger(principal) || principal <= 0) throw new Error('Principal must be positive paisa');
  if (n <= 0) throw new Error('Installments must be positive');
  const dates = dueDates(input.firstDueDate, n, f, input.holidays, input.weekend ?? [5]);
  if (method === 'flat') {
    const interest = flatInterest(principal, rateBp, n, f, unit);
    const p = splitEven(principal, n, unit);
    const i = splitEven(interest, n, unit);
    return dates.map((d, k) => ({ no: k + 1, dueDate: d, principal: p[k], interest: i[k], total: p[k] + i[k] }));
  }
  const emi = decliningInstallment(principal, rateBp, n, f, unit);
  const ppy = PERIODS_PER_YEAR[f];
  let out = principal;
  const rows: Installment[] = [];
  for (let k = 0; k < n; k++) {
    const interest = roundDiv(out * rateBp, 10000 * ppy);
    let pr = Math.min(emi - interest, out);
    if (k === n - 1 || pr < 0) pr = k === n - 1 ? out : Math.max(pr, 0);
    out -= pr;
    rows.push({ no: k + 1, dueDate: dates[k], principal: pr, interest, total: pr + interest });
    if (out === 0 && k < n - 1) {
      for (let j = k + 1; j < n; j++) rows.push({ no: j + 1, dueDate: dates[j], principal: 0, interest: 0, total: 0 });
      break;
    }
  }
  return rows;
}

export const scheduleTotals = (rows: readonly Installment[]) => ({
  principal: sum(rows.map((r) => r.principal)),
  interest: sum(rows.map((r) => r.interest)),
  total: sum(rows.map((r) => r.total)),
});

// ---------------- Allocation ----------------
export interface ScheduleState {
  no: number;
  dueDate: ISODate;
  principalDue: Paisa;
  interestDue: Paisa;
  principalPaid: Paisa;
  interestPaid: Paisa;
}
export interface AllocationLine {
  no: number;
  principal: Paisa;
  interest: Paisa;
}
export interface AllocationResult {
  lines: AllocationLine[];
  principal: Paisa;
  interest: Paisa;
  /** Portion applied to installments not yet due (advance / prepayment). */
  advance: Paisa;
  /** Amount that could not be applied (exceeds total outstanding). */
  unapplied: Paisa;
}

/**
 * Allocate a payment oldest-installment-first. Within an installment interest (service charge) is
 * settled before principal – standard MFI practice and MRA guidance.
 */
export function allocatePayment(rows: readonly ScheduleState[], amount: Paisa, asOf: ISODate): AllocationResult {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Payment amount must be positive paisa');
  let left = amount;
  let advance = 0;
  const lines: AllocationLine[] = [];
  const sorted = [...rows].sort((a, b) => a.no - b.no);
  for (const r of sorted) {
    if (left <= 0) break;
    const iDue = r.interestDue - r.interestPaid;
    const pDue = r.principalDue - r.principalPaid;
    if (iDue + pDue <= 0) continue;
    const i = Math.min(iDue, left);
    left -= i;
    const p = Math.min(pDue, left);
    left -= p;
    if (i + p > 0) {
      lines.push({ no: r.no, principal: p, interest: i });
      if (r.dueDate > asOf) advance += i + p;
    }
  }
  return {
    lines,
    principal: sum(lines.map((l) => l.principal)),
    interest: sum(lines.map((l) => l.interest)),
    advance,
    unapplied: left,
  };
}

export function outstanding(rows: readonly ScheduleState[]) {
  const principal = sum(rows.map((r) => r.principalDue - r.principalPaid));
  const interest = sum(rows.map((r) => r.interestDue - r.interestPaid));
  return { principal, interest, total: principal + interest };
}

export function overdue(rows: readonly ScheduleState[], asOf: ISODate) {
  const due = rows.filter((r) => r.dueDate < asOf);
  const principal = sum(due.map((r) => r.principalDue - r.principalPaid));
  const interest = sum(due.map((r) => r.interestDue - r.interestPaid));
  return { principal, interest, total: principal + interest };
}

/** Amount due on/before a date (including that date) – what the collection sheet expects. */
export function dueUpTo(rows: readonly ScheduleState[], date: ISODate): Paisa {
  return sum(rows.filter((r) => r.dueDate <= date).map((r) => r.principalDue - r.principalPaid + r.interestDue - r.interestPaid));
}

export function daysOverdue(rows: readonly ScheduleState[], asOf: ISODate): number {
  const oldest = [...rows]
    .sort((a, b) => a.no - b.no)
    .find((r) => r.dueDate < asOf && r.principalDue + r.interestDue - r.principalPaid - r.interestPaid > 0);
  return oldest ? diffDays(asOf, oldest.dueDate) : 0;
}

// ---------------- PAR & provisioning ----------------
export type ParBucket = 'current' | 'par1_30' | 'par31_60' | 'par61_90' | 'par90';
export const PAR_BUCKETS: ParBucket[] = ['current', 'par1_30', 'par31_60', 'par61_90', 'par90'];
export function parBucket(days: number): ParBucket {
  if (days <= 0) return 'current';
  if (days <= 30) return 'par1_30';
  if (days <= 60) return 'par31_60';
  if (days <= 90) return 'par61_90';
  return 'par90';
}

export type MraClass = 'standard' | 'watchful' | 'substandard' | 'doubtful' | 'bad';
export const MRA_PROVISION_BP: Record<MraClass, number> = { standard: 100, watchful: 500, substandard: 2500, doubtful: 7500, bad: 10000 };
export function mraClass(days: number): MraClass {
  if (days <= 0) return 'standard';
  if (days <= 30) return 'watchful';
  if (days <= 180) return 'substandard';
  if (days <= 365) return 'doubtful';
  return 'bad';
}
export function provisionRequired(outstandingPrincipal: Paisa, days: number): Paisa {
  return roundDiv(outstandingPrincipal * MRA_PROVISION_BP[mraClass(days)], 10000);
}

/** PAR(x) ratio = outstanding principal of loans ≥ x days overdue / total outstanding principal. */
export function parRatio(loans: readonly { outstanding: Paisa; days: number }[], threshold: number): number {
  const total = sum(loans.map((l) => l.outstanding));
  if (total === 0) return 0;
  return sum(loans.filter((l) => l.days >= threshold).map((l) => l.outstanding)) / total;
}

// ---------------- Early settlement ----------------
export interface SettlementQuote {
  principal: Paisa;
  interestDue: Paisa;
  interestAccrued: Paisa;
  rebate: Paisa;
  total: Paisa;
}
/**
 * Early settlement: all outstanding principal + interest of installments already due + interest accrued in the
 * running period. Future (unearned) interest is waived – for flat loans optionally only a rebate share.
 */
export function settlementQuote(
  rows: readonly ScheduleState[],
  asOf: ISODate,
  method: InterestMethod,
  flatRebateBp = 10000,
): SettlementQuote {
  const sorted = [...rows].sort((a, b) => a.no - b.no);
  const principal = sum(sorted.map((r) => r.principalDue - r.principalPaid));
  const interestDue = sum(sorted.filter((r) => r.dueDate <= asOf).map((r) => r.interestDue - r.interestPaid));
  const future = sorted.filter((r) => r.dueDate > asOf);
  const futureInterest = sum(future.map((r) => r.interestDue - r.interestPaid));
  let accrued = 0;
  const next = future[0];
  if (next) {
    const prev = sorted.filter((r) => r.dueDate <= asOf).pop();
    const periodStart = prev?.dueDate ?? addDays(next.dueDate, -7);
    const span = Math.max(1, diffDays(next.dueDate, periodStart));
    const elapsed = Math.max(0, Math.min(span, diffDays(asOf, periodStart)));
    accrued = roundDiv((next.interestDue - next.interestPaid) * elapsed, span);
  }
  let rebate: Paisa;
  if (method === 'declining') rebate = futureInterest - accrued;
  else rebate = roundDiv((futureInterest - accrued) * flatRebateBp, 10000);
  const charged = futureInterest - rebate;
  return { principal, interestDue, interestAccrued: charged, rebate, total: principal + interestDue + charged };
}
