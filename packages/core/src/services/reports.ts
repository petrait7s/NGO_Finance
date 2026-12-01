/** Report Center: a registry of parameterised reports. Each returns a uniform table the UI previews and exports. */
import { z } from 'zod';
import { sql, type RawBuilder } from 'kysely';
import { Ctx, ServiceError } from '../context';
import { addDays, startOfMonth } from '../dates';
import { mraClass, MRA_PROVISION_BP } from '../loan-math';
import { roundDiv } from '../money';
import { accountsService } from './accounts';
import { grantsService } from './grants';

export type ColType = 'text' | 'money' | 'number' | 'date' | 'percent';
export interface Col { key: string; label: string; label_bn?: string; type?: ColType; total?: boolean }
export interface ReportResult { title: string; subtitle?: string; columns: Col[]; rows: Record<string, unknown>[]; notes?: string[] }
export type Param = 'date' | 'range' | 'branch' | 'samity' | 'product' | 'project' | 'month' | 'account';
export interface ReportDef {
  key: string;
  group: string;
  title: string;
  title_bn: string;
  description: string;
  params: Param[];
  module: string;
  mra?: boolean;
  run: (ctx: Ctx, p: ReportParams) => Promise<ReportResult>;
}
export interface ReportParams { date: string; from: string; to: string; branchId?: string | null; samityId?: string | null; productId?: string | null; projectId?: string | null; month: string; accountId?: string | null }

const c = (key: string, label: string, type: ColType = 'text', total = false, label_bn?: string): Col => ({ key, label, type, total, label_bn });

function scopeSql(ctx: Ctx, p: ReportParams, branchCol: string, samityCol?: string): RawBuilder<unknown> {
  const s = ctx.requireSession();
  const parts: RawBuilder<unknown>[] = [sql`1=1`];
  if (s.branchIds) parts.push(sql`${sql.ref(branchCol)} IN (${sql.join(s.branchIds.length ? s.branchIds : ['__'])})`);
  if (s.samityIds && samityCol) parts.push(sql`${sql.ref(samityCol)} IN (${sql.join(s.samityIds.length ? s.samityIds : ['__'])})`);
  if (p.branchId) parts.push(sql`${sql.ref(branchCol)} = ${p.branchId}`);
  if (p.samityId && samityCol) parts.push(sql`${sql.ref(samityCol)} = ${p.samityId}`);
  return sql.join(parts, sql` AND `);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function q<T = Record<string, any>>(ctx: Ctx, s: RawBuilder<unknown>): Promise<T[]> {
  return (await s.execute(ctx.db)).rows as T[];
}
const ratio = (a: unknown, b: unknown) => (Number(b) ? Number(a) / Number(b) : 0);

// ---------- builders ----------
function portfolioBy(dim: 'branch' | 'product' | 'samity' | 'officer' | 'district' | 'cycle' | 'purpose', title: string, title_bn: string, mra = false): ReportDef {
  const map = {
    branch: [sql`b.name`, 'Branch'], product: [sql`p.name`, 'Product'], samity: [sql`sm.name || ' (' || sm.code || ')'`, 'Samity'], officer: [sql`COALESCE(st.name,'Unassigned')`, 'Field officer'],
    district: [sql`COALESCE(m.district,'—')`, 'District'], cycle: [sql`'Cycle ' || l.cycle`, 'Loan cycle'], purpose: [sql`COALESCE(l.business_type, l.purpose, '—')`, 'Purpose'],
  } as const;
  const [expr, label] = map[dim];
  return {
    key: `portfolio_by_${dim}`, group: 'Portfolio', title, title_bn, description: `Outstanding, overdue and PAR grouped by ${label.toLowerCase()}`, params: ['branch'], module: 'reports', mra,
    run: async (ctx, p) => {
      const rows = await q(ctx, sql`SELECT ${expr} AS dim, COUNT(*) AS borrowers, SUM(CASE WHEN m.gender='F' THEN 1 ELSE 0 END) AS female, SUM(l.principal) AS disbursed, SUM(l.paid_principal) AS realized,
        SUM(l.outstanding_principal) AS outstanding, SUM(l.overdue_principal) AS overdue, SUM(CASE WHEN l.days_overdue>=30 THEN l.outstanding_principal ELSE 0 END) AS par30, SUM(CASE WHEN l.days_overdue>=90 THEN l.outstanding_principal ELSE 0 END) AS par90
        FROM loans l JOIN members m ON m.id=l.member_id JOIN org_units b ON b.id=l.branch_id JOIN loan_products p ON p.id=l.product_id JOIN samities sm ON sm.id=l.samity_id LEFT JOIN staff st ON st.id=sm.field_officer_id
        WHERE l.status='disbursed' AND l.deleted_at IS NULL AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY dim ORDER BY outstanding DESC`);
      return { title, columns: [c('dim', label), c('borrowers', 'Borrowers', 'number', true), c('female', 'Female', 'number', true), c('disbursed', 'Disbursed', 'money', true), c('realized', 'Realized', 'money', true), c('outstanding', 'Outstanding', 'money', true), c('overdue', 'Overdue principal', 'money', true), c('par30_r', 'PAR ≥30', 'percent'), c('par90_r', 'PAR ≥90', 'percent')],
        rows: rows.map((r) => ({ ...r, par30_r: ratio(r.par30, r.outstanding), par90_r: ratio(r.par90, r.outstanding) })) };
    },
  };
}

function parBy(dim: 'branch' | 'product' | 'officer', title: string, title_bn: string): ReportDef {
  const expr = dim === 'branch' ? sql`b.name` : dim === 'product' ? sql`p.name` : sql`COALESCE(st.name,'Unassigned')`;
  return {
    key: dim === 'branch' ? 'par_report' : `par_by_${dim}`, group: 'Portfolio Quality', title, title_bn, description: 'Portfolio at risk by ageing bucket', params: ['branch'], module: 'reports', mra: dim === 'branch',
    run: async (ctx, p) => {
      const rows = await q(ctx, sql`SELECT ${expr} AS dim, SUM(l.outstanding_principal) AS outstanding,
        SUM(CASE WHEN l.days_overdue=0 THEN l.outstanding_principal ELSE 0 END) AS cur, SUM(CASE WHEN l.days_overdue BETWEEN 1 AND 30 THEN l.outstanding_principal ELSE 0 END) AS b1,
        SUM(CASE WHEN l.days_overdue BETWEEN 31 AND 60 THEN l.outstanding_principal ELSE 0 END) AS b31, SUM(CASE WHEN l.days_overdue BETWEEN 61 AND 90 THEN l.outstanding_principal ELSE 0 END) AS b61,
        SUM(CASE WHEN l.days_overdue > 90 THEN l.outstanding_principal ELSE 0 END) AS b90, SUM(CASE WHEN l.days_overdue >= 1 THEN 1 ELSE 0 END) AS late_n
        FROM loans l JOIN org_units b ON b.id=l.branch_id JOIN loan_products p ON p.id=l.product_id JOIN samities sm ON sm.id=l.samity_id LEFT JOIN staff st ON st.id=sm.field_officer_id
        WHERE l.status='disbursed' AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY dim ORDER BY dim`);
      return { title, columns: [c('dim', dim === 'branch' ? 'Branch' : dim === 'product' ? 'Product' : 'Officer'), c('outstanding', 'Outstanding', 'money', true), c('cur', 'Current', 'money', true), c('b1', '1–30 days', 'money', true), c('b31', '31–60 days', 'money', true), c('b61', '61–90 days', 'money', true), c('b90', '> 90 days', 'money', true), c('late_n', 'Late loans', 'number', true), c('par1', 'PAR1', 'percent'), c('par30', 'PAR30', 'percent'), c('par90', 'PAR90', 'percent')],
        rows: rows.map((r) => ({ ...r, par1: ratio(Number(r.outstanding) - Number(r.cur), r.outstanding), par30: ratio(Number(r.b31) + Number(r.b61) + Number(r.b90), r.outstanding), par90: ratio(r.b90, r.outstanding) })) };
    },
  };
}

function efficiencyBy(dim: 'branch' | 'officer' | 'samity', title: string, title_bn: string): ReportDef {
  const expr = dim === 'branch' ? sql`b.name` : dim === 'officer' ? sql`COALESCE(st.name,'Unassigned')` : sql`sm.name`;
  return {
    key: dim === 'branch' ? 'collection_efficiency' : `collection_efficiency_${dim}`, group: 'Collection', title, title_bn, description: 'Due vs realised for installments falling in the period (on-time recovery rate)', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => {
      const rows = await q(ctx, sql`SELECT ${expr} AS dim, COUNT(*) AS installments, SUM(s.total_due) AS due, SUM(s.principal_paid + s.interest_paid) AS realized,
        SUM(CASE WHEN s.paid_on IS NOT NULL AND s.paid_on <= s.due_date THEN s.total_due ELSE 0 END) AS ontime
        FROM loan_schedule s JOIN loans l ON l.id=s.loan_id JOIN org_units b ON b.id=l.branch_id JOIN samities sm ON sm.id=l.samity_id LEFT JOIN staff st ON st.id=sm.field_officer_id
        WHERE s.due_date BETWEEN ${p.from} AND ${p.to} AND s.deleted_at IS NULL AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY dim ORDER BY dim`);
      return { title, subtitle: `${p.from} to ${p.to}`, columns: [c('dim', dim === 'branch' ? 'Branch' : dim === 'officer' ? 'Officer' : 'Samity'), c('installments', 'Installments', 'number', true), c('due', 'Due', 'money', true), c('realized', 'Realized', 'money', true), c('gap', 'Shortfall', 'money', true), c('rate', 'Recovery rate', 'percent'), c('ontime_r', 'On-time rate', 'percent')],
        rows: rows.map((r) => ({ ...r, gap: Number(r.due) - Number(r.realized), rate: ratio(r.realized, r.due), ontime_r: ratio(r.ontime, r.due) })) };
    },
  };
}

function finance(key: string, title: string, title_bn: string, params: Param[], run: ReportDef['run']): ReportDef {
  return { key, group: 'Financial Statements', title, title_bn, description: title, params, module: 'reports_finance', run };
}

const LOAN_COLS = [c('loan_no', 'Loan no'), c('member_no', 'Member no'), c('member', 'Member'), c('samity', 'Samity'), c('branch', 'Branch'), c('product', 'Product')];
const loanBase = sql`FROM loans l JOIN members m ON m.id=l.member_id JOIN samities sm ON sm.id=l.samity_id JOIN org_units b ON b.id=l.branch_id JOIN loan_products p ON p.id=l.product_id`;
const loanSel = sql`l.id, l.loan_no, m.member_no, m.name AS member, sm.name AS samity, b.name AS branch, p.name AS product`;

export const REPORTS: ReportDef[] = [
  // ----- Portfolio -----
  portfolioBy('branch', 'Portfolio Summary by Branch', 'শাখাভিত্তিক পোর্টফোলিও সারসংক্ষেপ', true),
  portfolioBy('product', 'Portfolio by Product', 'পণ্যভিত্তিক পোর্টফোলিও'),
  portfolioBy('samity', 'Portfolio by Samity', 'সমিতিভিত্তিক পোর্টফোলিও'),
  portfolioBy('officer', 'Portfolio by Field Officer', 'মাঠকর্মীভিত্তিক পোর্টফোলিও'),
  portfolioBy('district', 'Portfolio by District', 'জেলাভিত্তিক পোর্টফোলিও'),
  portfolioBy('cycle', 'Portfolio by Loan Cycle', 'ঋণ চক্রভিত্তিক পোর্টফোলিও'),
  portfolioBy('purpose', 'Portfolio by Loan Purpose', 'ঋণের উদ্দেশ্যভিত্তিক পোর্টফোলিও'),
  {
    key: 'borrower_list', group: 'Portfolio', title: 'Active Borrower List', title_bn: 'সক্রিয় ঋণগ্রহীতার তালিকা', description: 'All active loans with balances', params: ['branch', 'samity', 'product'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Active Borrower List', columns: [...LOAN_COLS, c('cycle', 'Cycle', 'number'), c('disbursed_on', 'Disbursed', 'date'), c('principal', 'Principal', 'money', true), c('installment_amount', 'Installment', 'money'), c('outstanding_principal', 'Outstanding', 'money', true), c('overdue_amount', 'Overdue', 'money', true), c('days_overdue', 'Days late', 'number')],
      rows: await q(ctx, sql`SELECT ${loanSel}, l.cycle, l.disbursed_on, l.principal, l.installment_amount, l.outstanding_principal, l.overdue_amount, l.days_overdue ${loanBase} WHERE l.status='disbursed' AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ${p.productId ? sql`AND l.product_id=${p.productId}` : sql``} ORDER BY b.name, sm.name, m.member_no`) }),
  },
  {
    key: 'loan_balance_summary', group: 'Portfolio', title: 'Loan Ledger Balance Summary', title_bn: 'ঋণ খতিয়ান স্থিতি', description: 'Principal and service charge receivable per loan', params: ['branch', 'samity'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Loan Ledger Balance Summary', columns: [...LOAN_COLS, c('principal', 'Principal', 'money', true), c('interest_total', 'Service charge', 'money', true), c('paid_principal', 'Paid principal', 'money', true), c('paid_interest', 'Paid SC', 'money', true), c('outstanding_principal', 'Bal. principal', 'money', true), c('outstanding_interest', 'Bal. SC', 'money', true)],
      rows: await q(ctx, sql`SELECT ${loanSel}, l.principal, l.interest_total, l.paid_principal, l.paid_interest, l.outstanding_principal, l.outstanding_interest ${loanBase} WHERE l.status='disbursed' AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.loan_no`) }),
  },
  // ----- Portfolio quality -----
  parBy('branch', 'PAR Report by Branch', 'শাখাভিত্তিক পার রিপোর্ট'),
  parBy('product', 'PAR by Product', 'পণ্যভিত্তিক পার'),
  parBy('officer', 'PAR by Field Officer', 'মাঠকর্মীভিত্তিক পার'),
  {
    key: 'overdue_list', group: 'Portfolio Quality', title: 'Overdue Borrower List', title_bn: 'বকেয়া ঋণগ্রহীতার তালিকা', description: 'Members with overdue installments for follow-up', params: ['branch', 'samity'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Overdue Borrower List', columns: [...LOAN_COLS, c('mobile', 'Mobile'), c('next_due_on', 'Oldest due', 'date'), c('overdue_amount', 'Overdue', 'money', true), c('days_overdue', 'Days', 'number'), c('outstanding_principal', 'Outstanding', 'money', true)],
      rows: (await q<Record<string, unknown>>(ctx, sql`SELECT ${loanSel}, m.mobile, l.next_due_on, l.overdue_amount, l.days_overdue, l.outstanding_principal ${loanBase} WHERE l.status='disbursed' AND l.days_overdue>0 AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.days_overdue DESC`)).map((r) => ({ ...r, mobile: ctx.fieldVisible('member.mobile') ? r.mobile : '•••' })) }),
  },
  {
    key: 'loan_classification', group: 'Portfolio Quality', title: 'Loan Classification & Provision (MRA)', title_bn: 'ঋণ শ্রেণীকরণ ও সঞ্চিতি (এমআরএ)', description: 'MRA classification: Standard, Watchful, Sub-standard, Doubtful, Bad with required provision', params: ['branch'], module: 'reports', mra: true,
    run: async (ctx, p) => {
      const loans = await q<{ o: number; d: number }>(ctx, sql`SELECT outstanding_principal AS o, days_overdue AS d FROM loans l WHERE l.status='disbursed' AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')}`);
      const classes = ['standard', 'watchful', 'substandard', 'doubtful', 'bad'] as const;
      const labels = { standard: 'Standard (current)', watchful: 'Watchful (1–30)', substandard: 'Sub-standard (31–180)', doubtful: 'Doubtful (181–365)', bad: 'Bad / Loss (> 365)' };
      const rows = classes.map((k) => {
        const ls = loans.filter((l) => mraClass(Number(l.d)) === k);
        const o = ls.reduce((s, l) => s + Number(l.o), 0);
        return { cls: labels[k], n: ls.length, outstanding: o, rate: MRA_PROVISION_BP[k] / 10000, provision: roundDiv(o * MRA_PROVISION_BP[k], 10000) };
      });
      return { title: 'Loan Classification & Provision (MRA)', columns: [c('cls', 'Classification'), c('n', 'Loans', 'number', true), c('outstanding', 'Outstanding', 'money', true), c('rate', 'Provision rate', 'percent'), c('provision', 'Required provision', 'money', true)], rows };
    },
  },
  {
    key: 'written_off', group: 'Portfolio Quality', title: 'Written-off Loans', title_bn: 'অবলোপনকৃত ঋণ', description: 'Loans written off', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Written-off Loans', columns: [...LOAN_COLS, c('write_off_on', 'Written off', 'date'), c('write_off_amount', 'Amount', 'money', true)], rows: await q(ctx, sql`SELECT ${loanSel}, l.write_off_on, l.write_off_amount ${loanBase} WHERE l.status='written_off' AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')}`) }),
  },
  {
    key: 'rescheduled', group: 'Portfolio Quality', title: 'Rescheduled Loans', title_bn: 'পুনঃতফসিলকৃত ঋণ', description: 'Loans with rescheduled repayment', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Rescheduled Loans', columns: [...LOAN_COLS, c('maturity_on', 'New maturity', 'date'), c('outstanding_principal', 'Outstanding', 'money', true)], rows: await q(ctx, sql`SELECT ${loanSel}, l.maturity_on, l.outstanding_principal ${loanBase} WHERE l.rescheduled=1 AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')}`) }),
  },
  // ----- Disbursement & loans lifecycle -----
  {
    key: 'disbursement_register', group: 'Disbursement', title: 'Disbursement Register', title_bn: 'ঋণ বিতরণ রেজিস্টার', description: 'Loans disbursed in the period', params: ['range', 'branch', 'product'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Disbursement Register', subtitle: `${p.from} to ${p.to}`, columns: [...LOAN_COLS, c('disbursed_on', 'Date', 'date'), c('cycle', 'Cycle', 'number'), c('principal', 'Principal', 'money', true), c('fee_amount', 'Fee', 'money', true), c('insurance_amount', 'Insurance', 'money', true), c('disburse_method', 'Method')],
      rows: await q(ctx, sql`SELECT ${loanSel}, l.disbursed_on, l.cycle, l.principal, l.fee_amount, l.insurance_amount, l.disburse_method ${loanBase} WHERE l.disbursed_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ${p.productId ? sql`AND l.product_id=${p.productId}` : sql``} ORDER BY l.disbursed_on`) }),
  },
  {
    key: 'disbursement_by_product', group: 'Disbursement', title: 'Disbursement by Product', title_bn: 'পণ্যভিত্তিক বিতরণ', description: 'Count and amount by product', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Disbursement by Product', subtitle: `${p.from} to ${p.to}`, columns: [c('product', 'Product'), c('n', 'Loans', 'number', true), c('amount', 'Amount', 'money', true), c('avg', 'Average size', 'money')],
      rows: (await q<Record<string, number>>(ctx, sql`SELECT p.name AS product, COUNT(*) AS n, SUM(l.principal) AS amount FROM loans l JOIN loan_products p ON p.id=l.product_id WHERE l.disbursed_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY p.name`)).map((r) => ({ ...r, avg: Math.round(Number(r.amount) / Number(r.n)) })) }),
  },
  {
    key: 'disbursement_by_month', group: 'Disbursement', title: 'Monthly Disbursement Trend', title_bn: 'মাসিক বিতরণ প্রবণতা', description: 'Disbursement per month', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Monthly Disbursement Trend', columns: [c('month', 'Month'), c('n', 'Loans', 'number', true), c('amount', 'Amount', 'money', true), c('female', 'Female borrowers', 'number', true)],
      rows: await q(ctx, sql`SELECT substr(l.disbursed_on,1,7) AS month, COUNT(*) AS n, SUM(l.principal) AS amount, SUM(CASE WHEN m.gender='F' THEN 1 ELSE 0 END) AS female FROM loans l JOIN members m ON m.id=l.member_id WHERE l.disbursed_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY month ORDER BY month`) }),
  },
  {
    key: 'pending_applications', group: 'Disbursement', title: 'Pending Loan Applications', title_bn: 'অপেক্ষমাণ ঋণ আবেদন', description: 'Applications awaiting verification, approval or disbursement', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Pending Loan Applications', columns: [...LOAN_COLS, c('status', 'Stage'), c('applied_on', 'Applied', 'date'), c('applied_amount', 'Amount', 'money', true), c('step', 'Approval step')],
      rows: await q(ctx, sql`SELECT ${loanSel}, l.status, l.applied_on, l.applied_amount, l.current_step || '/' || l.required_steps AS step ${loanBase} WHERE l.status IN ('applied','pending_approval','approved') AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.applied_on`) }),
  },
  {
    key: 'loan_maturity', group: 'Disbursement', title: 'Loans Maturing in Period', title_bn: 'মেয়াদপূর্ণ ঋণ', description: 'Loans whose final installment falls in the period', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Loans Maturing in Period', columns: [...LOAN_COLS, c('maturity_on', 'Maturity', 'date'), c('outstanding_principal', 'Outstanding', 'money', true)], rows: await q(ctx, sql`SELECT ${loanSel}, l.maturity_on, l.outstanding_principal ${loanBase} WHERE l.status='disbursed' AND l.maturity_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.maturity_on`) }),
  },
  {
    key: 'loans_closed', group: 'Disbursement', title: 'Fully Repaid Loans', title_bn: 'পরিশোধিত ঋণ', description: 'Loans closed in the period (eligible for next cycle)', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Fully Repaid Loans', columns: [...LOAN_COLS, c('cycle', 'Cycle', 'number'), c('closed_on', 'Closed', 'date'), c('principal', 'Principal', 'money', true)], rows: await q(ctx, sql`SELECT ${loanSel}, l.cycle, l.closed_on, l.principal ${loanBase} WHERE l.status='closed' AND l.closed_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.closed_on`) }),
  },
  // ----- Collection -----
  efficiencyBy('branch', 'Collection Efficiency by Branch', 'শাখাভিত্তিক আদায় দক্ষতা'),
  efficiencyBy('officer', 'Collection Efficiency by Officer', 'মাঠকর্মীভিত্তিক আদায় দক্ষতা'),
  efficiencyBy('samity', 'Collection Efficiency by Samity', 'সমিতিভিত্তিক আদায় দক্ষতা'),
  {
    key: 'collection_register', group: 'Collection', title: 'Collection Register', title_bn: 'আদায় রেজিস্টার', description: 'Every installment receipt in the period', params: ['range', 'branch', 'samity'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Collection Register', subtitle: `${p.from} to ${p.to}`, columns: [c('paid_on', 'Date', 'date'), c('receipt_no', 'Receipt'), c('loan_no', 'Loan'), c('member', 'Member'), c('samity', 'Samity'), c('method', 'Method'), c('principal', 'Principal', 'money', true), c('interest', 'Service charge', 'money', true), c('amount', 'Total', 'money', true), c('collector', 'Collected by')],
      rows: await q(ctx, sql`SELECT pm.paid_on, pm.receipt_no, l.loan_no, m.name AS member, sm.name AS samity, pm.method, pm.principal, pm.interest, pm.amount, u.full_name AS collector FROM loan_payments pm JOIN loans l ON l.id=pm.loan_id JOIN members m ON m.id=pm.member_id JOIN samities sm ON sm.id=pm.samity_id LEFT JOIN users u ON u.id=pm.collector_id
        WHERE pm.paid_on BETWEEN ${p.from} AND ${p.to} AND pm.reversed=0 AND ${scopeSql(ctx, p, 'pm.branch_id', 'pm.samity_id')} ORDER BY pm.paid_on, pm.receipt_no`) }),
  },
  {
    key: 'collection_daily', group: 'Collection', title: 'Daily Collection Summary', title_bn: 'দৈনিক আদায় সারসংক্ষেপ', description: 'Loan and savings collection per day', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Daily Collection Summary', columns: [c('d', 'Date', 'date'), c('receipts', 'Receipts', 'number', true), c('principal', 'Principal', 'money', true), c('interest', 'Service charge', 'money', true), c('loan', 'Loan total', 'money', true), c('savings', 'Savings', 'money', true), c('total', 'Grand total', 'money', true)],
      rows: (await q<Record<string, number>>(ctx, sql`SELECT d, SUM(receipts) AS receipts, SUM(principal) AS principal, SUM(interest) AS interest, SUM(loan) AS loan, SUM(savings) AS savings FROM (
          SELECT paid_on AS d, COUNT(*) AS receipts, SUM(principal) AS principal, SUM(interest) AS interest, SUM(amount) AS loan, 0 AS savings FROM loan_payments pm WHERE paid_on BETWEEN ${p.from} AND ${p.to} AND reversed=0 AND ${scopeSql(ctx, p, 'pm.branch_id', 'pm.samity_id')} GROUP BY paid_on
          UNION ALL SELECT txn_date, 0, 0, 0, 0, SUM(amount) FROM savings_txns st WHERE txn_date BETWEEN ${p.from} AND ${p.to} AND type='deposit' AND status='posted' AND ${scopeSql(ctx, p, 'st.branch_id', 'st.samity_id')} GROUP BY txn_date) GROUP BY d ORDER BY d`)).map((r) => ({ ...r, total: Number(r.loan) + Number(r.savings) })) }),
  },
  {
    key: 'collection_by_method', group: 'Collection', title: 'Collection by Payment Channel', title_bn: 'পেমেন্ট মাধ্যমভিত্তিক আদায়', description: 'Cash vs bKash / Nagad / Rocket / bank', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => {
      const rows = await q<Record<string, number | string>>(ctx, sql`SELECT method, COUNT(*) AS n, SUM(amount) AS amount FROM (SELECT method, amount FROM loan_payments pm WHERE paid_on BETWEEN ${p.from} AND ${p.to} AND reversed=0 AND ${scopeSql(ctx, p, 'pm.branch_id', 'pm.samity_id')} UNION ALL SELECT method, amount FROM savings_txns st WHERE txn_date BETWEEN ${p.from} AND ${p.to} AND type='deposit' AND status='posted' AND ${scopeSql(ctx, p, 'st.branch_id', 'st.samity_id')}) GROUP BY method ORDER BY amount DESC`);
      const tot = rows.reduce((s, r) => s + Number(r.amount), 0);
      return { title: 'Collection by Payment Channel', columns: [c('method', 'Channel'), c('n', 'Transactions', 'number', true), c('amount', 'Amount', 'money', true), c('share', 'Share', 'percent')], rows: rows.map((r) => ({ ...r, share: ratio(r.amount, tot) })) };
    },
  },
  {
    key: 'advance_collection', group: 'Collection', title: 'Advance Collection Report', title_bn: 'অগ্রিম আদায় রিপোর্ট', description: 'Loans with installments paid in advance', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Advance Collection Report', columns: [...LOAN_COLS, c('advance_balance', 'Advance balance', 'money', true), c('next_due_on', 'Next due', 'date')], rows: await q(ctx, sql`SELECT ${loanSel}, l.advance_balance, l.next_due_on ${loanBase} WHERE l.status='disbursed' AND l.advance_balance>0 AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} ORDER BY l.advance_balance DESC`) }),
  },
  {
    key: 'day_close_report', group: 'Collection', title: 'Day Close & Cash Variance', title_bn: 'দিন সমাপনী ও নগদ পার্থক্য', description: 'Expected vs actual cash by officer and day', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Day Close & Cash Variance', columns: [c('session_date', 'Date', 'date'), c('officer', 'Officer'), c('branch', 'Branch'), c('expected_cash', 'Expected', 'money', true), c('actual_cash', 'Actual', 'money', true), c('difference', 'Difference', 'money', true), c('status', 'Status'), c('reason', 'Reason')],
      rows: await q(ctx, sql`SELECT cs.session_date, st.name AS officer, b.name AS branch, cs.expected_cash, cs.actual_cash, cs.difference, cs.status, cs.reason FROM collection_sessions cs JOIN org_units b ON b.id=cs.branch_id LEFT JOIN staff st ON st.id=cs.officer_id WHERE cs.session_date BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'cs.branch_id')} ORDER BY cs.session_date DESC`) }),
  },
  // ----- Members & samity -----
  {
    key: 'member_register', group: 'Members', title: 'Member Register', title_bn: 'সদস্য রেজিস্টার', description: 'All members with key KYC data', params: ['branch', 'samity'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Member Register', columns: [c('member_no', 'Member no'), c('name', 'Name'), c('guardian_name', 'Father/Husband'), c('samity', 'Samity'), c('village', 'Village'), c('occupation', 'Occupation'), c('admitted_on', 'Admitted', 'date'), c('status', 'Status')],
      rows: await q(ctx, sql`SELECT m.member_no, m.name, m.guardian_name, sm.name AS samity, m.village, m.occupation, m.admitted_on, m.status FROM members m JOIN samities sm ON sm.id=m.samity_id WHERE m.deleted_at IS NULL AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')} ORDER BY m.member_no`) }),
  },
  {
    key: 'new_members', group: 'Members', title: 'New Admissions', title_bn: 'নতুন ভর্তি', description: 'Members admitted in the period', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'New Admissions', columns: [c('admitted_on', 'Date', 'date'), c('member_no', 'Member no'), c('name', 'Name'), c('samity', 'Samity'), c('branch', 'Branch'), c('occupation', 'Occupation')], rows: await q(ctx, sql`SELECT m.admitted_on, m.member_no, m.name, sm.name AS samity, b.name AS branch, m.occupation FROM members m JOIN samities sm ON sm.id=m.samity_id JOIN org_units b ON b.id=m.branch_id WHERE m.admitted_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')} ORDER BY m.admitted_on`) }),
  },
  {
    key: 'dropout_report', group: 'Members', title: 'Dropout Report', title_bn: 'ঝরে পড়া সদস্য', description: 'Members who dropped out with reasons', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Dropout Report', columns: [c('dropout_on', 'Date', 'date'), c('member_no', 'Member no'), c('name', 'Name'), c('samity', 'Samity'), c('dropout_reason', 'Reason')], rows: await q(ctx, sql`SELECT m.dropout_on, m.member_no, m.name, sm.name AS samity, m.dropout_reason FROM members m JOIN samities sm ON sm.id=m.samity_id WHERE m.status='dropout' AND m.dropout_on BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')}`) }),
  },
  {
    key: 'members_by_occupation', group: 'Members', title: 'Members by Occupation', title_bn: 'পেশাভিত্তিক সদস্য', description: 'Distribution of members by occupation', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Members by Occupation', columns: [c('occupation', 'Occupation'), c('n', 'Members', 'number', true), c('female', 'Female', 'number', true), c('borrowers', 'Borrowers', 'number', true)], rows: await q(ctx, sql`SELECT COALESCE(m.occupation,'—') AS occupation, COUNT(*) AS n, SUM(CASE WHEN m.gender='F' THEN 1 ELSE 0 END) AS female, SUM(CASE WHEN EXISTS (SELECT 1 FROM loans l WHERE l.member_id=m.id AND l.status='disbursed') THEN 1 ELSE 0 END) AS borrowers FROM members m WHERE m.status='active' AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')} GROUP BY occupation ORDER BY n DESC`) }),
  },
  {
    key: 'members_by_district', group: 'Members', title: 'Members by District / Upazila', title_bn: 'জেলা/উপজেলাভিত্তিক সদস্য', description: 'Geographic coverage', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Members by District / Upazila', columns: [c('district', 'District'), c('upazila', 'Upazila'), c('n', 'Members', 'number', true), c('samities', 'Samities', 'number', true)], rows: await q(ctx, sql`SELECT m.district, m.upazila, COUNT(*) AS n, COUNT(DISTINCT m.samity_id) AS samities FROM members m WHERE m.status='active' AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')} GROUP BY m.district, m.upazila ORDER BY m.district, m.upazila`) }),
  },
  {
    key: 'samity_list', group: 'Members', title: 'Samity List', title_bn: 'সমিতির তালিকা', description: 'Samities with members and portfolio', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Samity List', columns: [c('code', 'Code'), c('name', 'Samity'), c('branch', 'Branch'), c('village', 'Village'), c('day', 'Meeting day'), c('officer', 'Officer'), c('members', 'Members', 'number', true), c('outstanding', 'Outstanding', 'money', true)],
      rows: (await q<Record<string, unknown>>(ctx, sql`SELECT sm.code, sm.name, b.name AS branch, sm.village, sm.meeting_day, st.name AS officer, (SELECT COUNT(*) FROM members m WHERE m.samity_id=sm.id AND m.status='active') AS members, (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l WHERE l.samity_id=sm.id AND l.status='disbursed') AS outstanding FROM samities sm JOIN org_units b ON b.id=sm.branch_id LEFT JOIN staff st ON st.id=sm.field_officer_id WHERE sm.deleted_at IS NULL AND ${scopeSql(ctx, p, 'sm.branch_id', 'sm.id')} ORDER BY b.name, sm.code`)).map((r) => ({ ...r, day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][Number(r.meeting_day)] })) }),
  },
  {
    key: 'member_transfers', group: 'Members', title: 'Member Transfer Report', title_bn: 'সদস্য স্থানান্তর রিপোর্ট', description: 'Transfers between samities', params: ['range'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Member Transfer Report', columns: [c('transfer_date', 'Date', 'date'), c('member', 'Member'), c('from_s', 'From'), c('to_s', 'To'), c('reason', 'Reason')], rows: await q(ctx, sql`SELECT t.transfer_date, m.name AS member, f.name AS from_s, ts.name AS to_s, t.reason FROM member_transfers t JOIN members m ON m.id=t.member_id JOIN samities f ON f.id=t.from_samity_id JOIN samities ts ON ts.id=t.to_samity_id WHERE t.transfer_date BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 'm.branch_id', 'm.samity_id')}`) }),
  },
  // ----- Savings -----
  {
    key: 'savings_by_branch', group: 'Savings', title: 'Savings Balance by Branch', title_bn: 'শাখাভিত্তিক সঞ্চয় স্থিতি', description: 'Compulsory and voluntary savings per branch', params: ['branch'], module: 'reports', mra: true,
    run: async (ctx, p) => ({ title: 'Savings Balance by Branch', columns: [c('branch', 'Branch'), c('savers', 'Savers', 'number', true), c('compulsory', 'Compulsory', 'money', true), c('voluntary', 'Voluntary', 'money', true), c('total', 'Total', 'money', true)],
      rows: await q(ctx, sql`SELECT b.name AS branch, COUNT(DISTINCT a.member_id) AS savers, SUM(CASE WHEN p.kind='compulsory' THEN a.balance ELSE 0 END) AS compulsory, SUM(CASE WHEN p.kind<>'compulsory' THEN a.balance ELSE 0 END) AS voluntary, SUM(a.balance) AS total FROM savings_accounts a JOIN savings_products p ON p.id=a.product_id JOIN org_units b ON b.id=a.branch_id WHERE a.status='active' AND ${scopeSql(ctx, p, 'a.branch_id', 'a.samity_id')} GROUP BY b.name ORDER BY b.name`) }),
  },
  {
    key: 'savings_by_product', group: 'Savings', title: 'Savings by Product', title_bn: 'পণ্যভিত্তিক সঞ্চয়', description: 'Accounts and balances per savings product', params: ['branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Savings by Product', columns: [c('product', 'Product'), c('n', 'Accounts', 'number', true), c('balance', 'Balance', 'money', true), c('avg', 'Average', 'money')], rows: (await q<Record<string, number>>(ctx, sql`SELECT p.name AS product, COUNT(*) AS n, SUM(a.balance) AS balance FROM savings_accounts a JOIN savings_products p ON p.id=a.product_id WHERE a.status='active' AND ${scopeSql(ctx, p, 'a.branch_id', 'a.samity_id')} GROUP BY p.name`)).map((r) => ({ ...r, avg: Math.round(Number(r.balance) / Math.max(1, Number(r.n))) })) }),
  },
  {
    key: 'savings_register', group: 'Savings', title: 'Savings Account Register', title_bn: 'সঞ্চয় হিসাব রেজিস্টার', description: 'All savings accounts', params: ['branch', 'samity'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Savings Account Register', columns: [c('account_no', 'Account'), c('member', 'Member'), c('samity', 'Samity'), c('product', 'Product'), c('opened_on', 'Opened', 'date'), c('balance', 'Balance', 'money', true)], rows: await q(ctx, sql`SELECT a.account_no, m.name AS member, sm.name AS samity, p.name AS product, a.opened_on, a.balance FROM savings_accounts a JOIN members m ON m.id=a.member_id JOIN samities sm ON sm.id=a.samity_id JOIN savings_products p ON p.id=a.product_id WHERE a.status='active' AND ${scopeSql(ctx, p, 'a.branch_id', 'a.samity_id')} ORDER BY a.account_no`) }),
  },
  {
    key: 'savings_transactions', group: 'Savings', title: 'Savings Transaction Register', title_bn: 'সঞ্চয় লেনদেন রেজিস্টার', description: 'Deposits, withdrawals and interest in the period', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Savings Transaction Register', columns: [c('txn_date', 'Date', 'date'), c('receipt_no', 'Receipt'), c('account_no', 'Account'), c('member', 'Member'), c('type', 'Type'), c('method', 'Method'), c('deposit', 'Credit', 'money', true), c('withdrawal', 'Debit', 'money', true)],
      rows: await q(ctx, sql`SELECT t.txn_date, t.receipt_no, a.account_no, m.name AS member, t.type, t.method, CASE WHEN t.type IN ('deposit','interest') THEN t.amount ELSE 0 END AS deposit, CASE WHEN t.type IN ('withdrawal','closure') THEN t.amount ELSE 0 END AS withdrawal FROM savings_txns t JOIN savings_accounts a ON a.id=t.account_id JOIN members m ON m.id=t.member_id WHERE t.txn_date BETWEEN ${p.from} AND ${p.to} AND t.status='posted' AND ${scopeSql(ctx, p, 't.branch_id', 't.samity_id')} ORDER BY t.txn_date`) }),
  },
  {
    key: 'savings_withdrawals', group: 'Savings', title: 'Savings Withdrawals', title_bn: 'সঞ্চয় উত্তোলন', description: 'Withdrawals incl. pending approvals', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Savings Withdrawals', columns: [c('txn_date', 'Date', 'date'), c('account_no', 'Account'), c('member', 'Member'), c('amount', 'Amount', 'money', true), c('status', 'Status')], rows: await q(ctx, sql`SELECT t.txn_date, a.account_no, m.name AS member, t.amount, t.status FROM savings_txns t JOIN savings_accounts a ON a.id=t.account_id JOIN members m ON m.id=t.member_id WHERE t.type='withdrawal' AND t.status<>'superseded' AND t.txn_date BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 't.branch_id', 't.samity_id')} ORDER BY t.txn_date DESC`) }),
  },
  {
    key: 'savings_interest', group: 'Savings', title: 'Savings Interest Posted', title_bn: 'সঞ্চয়ের মুনাফা প্রদান', description: 'Interest credited to members', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Savings Interest Posted', columns: [c('txn_date', 'Date', 'date'), c('account_no', 'Account'), c('member', 'Member'), c('amount', 'Interest', 'money', true), c('note', 'Period')], rows: await q(ctx, sql`SELECT t.txn_date, a.account_no, m.name AS member, t.amount, t.note FROM savings_txns t JOIN savings_accounts a ON a.id=t.account_id JOIN members m ON m.id=t.member_id WHERE t.type='interest' AND t.txn_date BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 't.branch_id', 't.samity_id')}`) }),
  },
  {
    key: 'dormant_savings', group: 'Savings', title: 'Dormant Savings Accounts', title_bn: 'নিষ্ক্রিয় সঞ্চয় হিসাব', description: 'No deposit in the last 90 days', params: ['branch'], module: 'reports',
    run: async (ctx, p) => {
      const cut = addDays(p.date, -90);
      return { title: 'Dormant Savings Accounts', subtitle: `No deposit since ${cut}`, columns: [c('account_no', 'Account'), c('member', 'Member'), c('samity', 'Samity'), c('last', 'Last deposit', 'date'), c('balance', 'Balance', 'money', true)],
        rows: await q(ctx, sql`SELECT a.account_no, m.name AS member, sm.name AS samity, (SELECT MAX(txn_date) FROM savings_txns t WHERE t.account_id=a.id AND t.type='deposit') AS last, a.balance FROM savings_accounts a JOIN members m ON m.id=a.member_id JOIN samities sm ON sm.id=a.samity_id WHERE a.status='active' AND ${scopeSql(ctx, p, 'a.branch_id', 'a.samity_id')} AND COALESCE((SELECT MAX(txn_date) FROM savings_txns t WHERE t.account_id=a.id AND t.type='deposit'), a.opened_on) < ${cut} ORDER BY last`) };
    },
  },
  // ----- MRA -----
  {
    key: 'mra_member_borrower', group: 'MRA Returns', title: 'MRA: Member & Borrower Statement', title_bn: 'এমআরএ: সদস্য ও ঋণগ্রহীতা বিবরণী', description: 'Members, borrowers, savers and female share by branch (MRA format)', params: ['branch'], module: 'reports', mra: true,
    run: async (ctx, p) => ({ title: 'MRA: Member & Borrower Statement', subtitle: `As on ${p.date}`, columns: [c('branch', 'Branch'), c('samities', 'Samities', 'number', true), c('members', 'Members', 'number', true), c('female', 'Female members', 'number', true), c('borrowers', 'Borrowers', 'number', true), c('savers', 'Savers', 'number', true), c('female_r', 'Female %', 'percent'), c('coverage', 'Borrower coverage', 'percent')],
      rows: (await q<Record<string, number>>(ctx, sql`SELECT b.name AS branch, (SELECT COUNT(*) FROM samities s WHERE s.branch_id=b.id AND s.deleted_at IS NULL) AS samities, (SELECT COUNT(*) FROM members m WHERE m.branch_id=b.id AND m.status='active') AS members, (SELECT COUNT(*) FROM members m WHERE m.branch_id=b.id AND m.status='active' AND m.gender='F') AS female, (SELECT COUNT(DISTINCT member_id) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed') AS borrowers, (SELECT COUNT(DISTINCT member_id) FROM savings_accounts a WHERE a.branch_id=b.id AND a.status='active' AND a.balance>0) AS savers FROM org_units b WHERE EXISTS (SELECT 1 FROM samities s WHERE s.branch_id=b.id) AND ${scopeSql(ctx, p, 'b.id')} ORDER BY b.name`)).map((r) => ({ ...r, female_r: ratio(r.female, r.members), coverage: ratio(r.borrowers, r.members) })) }),
  },
  {
    key: 'mra_portfolio', group: 'MRA Returns', title: 'MRA: Loan Portfolio Statement', title_bn: 'এমআরএ: ঋণ পোর্টফোলিও বিবরণী', description: 'Cumulative disbursement, realization, outstanding, overdue and recovery rate by product', params: ['branch'], module: 'reports', mra: true,
    run: async (ctx, p) => ({ title: 'MRA: Loan Portfolio Statement', subtitle: `As on ${p.date}`, columns: [c('product', 'Component'), c('cum_n', 'Cum. loans', 'number', true), c('cum_amt', 'Cum. disbursed', 'money', true), c('realized', 'Cum. realized', 'money', true), c('outstanding', 'Outstanding', 'money', true), c('overdue', 'Overdue', 'money', true), c('crr', 'Cum. recovery rate', 'percent')],
      rows: (await q<Record<string, number>>(ctx, sql`SELECT p.name AS product, COUNT(l.id) AS cum_n, SUM(l.principal) AS cum_amt, SUM(l.paid_principal) AS realized, SUM(CASE WHEN l.status='disbursed' THEN l.outstanding_principal ELSE 0 END) AS outstanding, SUM(CASE WHEN l.status='disbursed' THEN l.overdue_principal ELSE 0 END) AS overdue FROM loans l JOIN loan_products p ON p.id=l.product_id WHERE l.status IN ('disbursed','closed','written_off') AND ${scopeSql(ctx, p, 'l.branch_id', 'l.samity_id')} GROUP BY p.name`)).map((r) => ({ ...r, crr: ratio(Number(r.realized), Number(r.realized) + Number(r.overdue)) })) }),
  },
  {
    key: 'mra_savings', group: 'MRA Returns', title: 'MRA: Savings Statement', title_bn: 'এমআরএ: সঞ্চয় বিবরণী', description: 'Savings collected, withdrawn and balance by type for the period', params: ['range', 'branch'], module: 'reports', mra: true,
    run: async (ctx, p) => ({ title: 'MRA: Savings Statement', subtitle: `${p.from} to ${p.to}`, columns: [c('kind', 'Savings type'), c('deposits', 'Collected', 'money', true), c('interest', 'Interest credited', 'money', true), c('withdrawals', 'Withdrawn', 'money', true), c('balance', 'Closing balance', 'money', true)],
      rows: await q(ctx, sql`SELECT p.kind AS kind, SUM(CASE WHEN t.type='deposit' AND t.txn_date BETWEEN ${p.from} AND ${p.to} THEN t.amount ELSE 0 END) AS deposits, SUM(CASE WHEN t.type='interest' AND t.txn_date BETWEEN ${p.from} AND ${p.to} THEN t.amount ELSE 0 END) AS interest, SUM(CASE WHEN t.type IN ('withdrawal','closure') AND t.txn_date BETWEEN ${p.from} AND ${p.to} THEN t.amount ELSE 0 END) AS withdrawals, SUM(CASE WHEN t.txn_date <= ${p.to} THEN (CASE WHEN t.type IN ('deposit','interest') THEN t.amount ELSE -t.amount END) ELSE 0 END) AS balance FROM savings_txns t JOIN savings_accounts a ON a.id=t.account_id JOIN savings_products p ON p.id=a.product_id WHERE t.status='posted' AND ${scopeSql(ctx, p, 't.branch_id', 't.samity_id')} GROUP BY p.kind`) }),
  },
  // ----- Performance -----
  {
    key: 'branch_performance', group: 'Performance', title: 'Branch Performance Ranking', title_bn: 'শাখা কর্মদক্ষতা র‍্যাংকিং', description: 'Ranking by portfolio, growth, quality and recovery', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => {
      const rows = await q<Record<string, number | string>>(ctx, sql`SELECT b.name AS branch, (SELECT COUNT(*) FROM members m WHERE m.branch_id=b.id AND m.status='active') AS members, (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed') AS outstanding, (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed' AND l.days_overdue>=30) AS par30, (SELECT COALESCE(SUM(principal),0) FROM loans l WHERE l.branch_id=b.id AND l.disbursed_on BETWEEN ${p.from} AND ${p.to}) AS disbursed, (SELECT COALESCE(SUM(s.total_due),0) FROM loan_schedule s JOIN loans l ON l.id=s.loan_id WHERE l.branch_id=b.id AND s.due_date BETWEEN ${p.from} AND ${p.to}) AS due, (SELECT COALESCE(SUM(s.principal_paid+s.interest_paid),0) FROM loan_schedule s JOIN loans l ON l.id=s.loan_id WHERE l.branch_id=b.id AND s.due_date BETWEEN ${p.from} AND ${p.to}) AS paid FROM org_units b WHERE EXISTS (SELECT 1 FROM samities s WHERE s.branch_id=b.id) AND ${scopeSql(ctx, p, 'b.id')}`);
      const scored = rows.map((r) => ({ ...r, par30_r: ratio(r.par30, r.outstanding), rec: ratio(r.paid, r.due) })).map((r) => ({ ...r, score: Math.round((r.rec * 60 + (1 - r.par30_r) * 40) * 10) / 10 })).sort((a, b) => b.score - a.score).map((r, i) => ({ rank: i + 1, ...r }));
      return { title: 'Branch Performance Ranking', subtitle: `${p.from} to ${p.to}`, columns: [c('rank', 'Rank', 'number'), c('branch', 'Branch'), c('members', 'Members', 'number', true), c('outstanding', 'Outstanding', 'money', true), c('disbursed', 'Disbursed (period)', 'money', true), c('rec', 'Recovery', 'percent'), c('par30_r', 'PAR30', 'percent'), c('score', 'Score', 'number')], rows: scored, notes: ['Score = 60% recovery rate + 40% portfolio quality (1 − PAR30).'] };
    },
  },
  {
    key: 'officer_performance', group: 'Performance', title: 'Field Officer Performance', title_bn: 'মাঠকর্মী কর্মদক্ষতা', description: 'Samities, borrowers, portfolio, collections and PAR per officer', params: ['range', 'branch'], module: 'reports',
    run: async (ctx, p) => ({ title: 'Field Officer Performance', subtitle: `${p.from} to ${p.to}`, columns: [c('officer', 'Officer'), c('branch', 'Branch'), c('samities', 'Samities', 'number', true), c('borrowers', 'Borrowers', 'number', true), c('outstanding', 'Outstanding', 'money', true), c('collected', 'Collected', 'money', true), c('par30_r', 'PAR30', 'percent')],
      rows: (await q<Record<string, number>>(ctx, sql`SELECT st.name AS officer, b.name AS branch, COUNT(DISTINCT sm.id) AS samities, (SELECT COUNT(*) FROM loans l JOIN samities s2 ON s2.id=l.samity_id WHERE s2.field_officer_id=st.id AND l.status='disbursed') AS borrowers, (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l JOIN samities s2 ON s2.id=l.samity_id WHERE s2.field_officer_id=st.id AND l.status='disbursed') AS outstanding, (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l JOIN samities s2 ON s2.id=l.samity_id WHERE s2.field_officer_id=st.id AND l.status='disbursed' AND l.days_overdue>=30) AS par30, (SELECT COALESCE(SUM(pm.amount),0) FROM loan_payments pm JOIN samities s2 ON s2.id=pm.samity_id WHERE s2.field_officer_id=st.id AND pm.paid_on BETWEEN ${p.from} AND ${p.to} AND pm.reversed=0) AS collected FROM staff st JOIN samities sm ON sm.field_officer_id=st.id JOIN org_units b ON b.id=st.org_unit_id WHERE ${scopeSql(ctx, p, 'sm.branch_id', 'sm.id')} GROUP BY st.id, st.name, b.name ORDER BY outstanding DESC`)).map((r) => ({ ...r, par30_r: ratio(r.par30, r.outstanding) })) }),
  },
  // ----- Financial statements -----
  finance('trial_balance', 'Trial Balance', 'রেওয়ামিল', ['date', 'branch'], async (ctx, p) => {
    const tb = await accountsService(ctx).trialBalance({ to: p.date, branchId: p.branchId });
    return { title: 'Trial Balance', subtitle: `As on ${p.date}`, columns: [c('code', 'Code'), c('name', 'Account'), c('type', 'Type'), c('debit', 'Debit', 'money', true), c('credit', 'Credit', 'money', true)], rows: tb.rows };
  }),
  finance('income_expenditure', 'Income & Expenditure Statement', 'আয়-ব্যয় বিবরণী', ['range', 'branch'], async (ctx, p) => {
    const r = await accountsService(ctx).incomeStatement({ from: p.from, to: p.to, branchId: p.branchId });
    return { title: 'Income & Expenditure Statement', subtitle: `${p.from} to ${p.to}`, columns: [c('section', 'Section'), c('code', 'Code'), c('name', 'Head'), c('amount', 'Amount', 'money')],
      rows: [...r.income.map((x) => ({ section: 'Income', ...x })), { section: 'Income', code: '', name: 'Total income', amount: r.totalIncome, _bold: true }, ...r.expense.map((x) => ({ section: 'Expenditure', ...x })), { section: 'Expenditure', code: '', name: 'Total expenditure', amount: r.totalExpense, _bold: true }, { section: '', code: '', name: r.surplus >= 0 ? 'Surplus' : 'Deficit', amount: r.surplus, _bold: true }] };
  }),
  finance('balance_sheet', 'Balance Sheet (Statement of Financial Position)', 'স্থিতিপত্র', ['date', 'branch'], async (ctx, p) => {
    const r = await accountsService(ctx).balanceSheet({ to: p.date, branchId: p.branchId });
    return { title: 'Balance Sheet', subtitle: `As on ${p.date}`, columns: [c('section', 'Section'), c('code', 'Code'), c('name', 'Head'), c('amount', 'Amount', 'money')],
      rows: [...r.assets.map((x) => ({ section: 'Assets', ...x })), { section: 'Assets', code: '', name: 'Total assets', amount: r.totalAssets, _bold: true }, ...r.liabilities.map((x) => ({ section: 'Liabilities', ...x })), { section: 'Liabilities', code: '', name: 'Total liabilities', amount: r.totalLiabilities, _bold: true }, ...r.equity.map((x) => ({ section: 'Fund & Equity', ...x })), { section: 'Fund & Equity', code: '', name: 'Total fund & equity', amount: r.totalEquity, _bold: true }, { section: '', code: '', name: 'Liabilities + Equity', amount: r.totalLiabilities + r.totalEquity, _bold: true }] };
  }),
  finance('receipts_payments', 'Receipts & Payments Account', 'প্রাপ্তি ও প্রদান হিসাব', ['range', 'branch'], async (ctx, p) => {
    const r = await accountsService(ctx).receiptsPayments({ from: p.from, to: p.to, branchId: p.branchId });
    return { title: 'Receipts & Payments Account', subtitle: `${p.from} to ${p.to}`, columns: [c('section', 'Section'), c('code', 'Code'), c('name', 'Head'), c('amount', 'Amount', 'money')],
      rows: [{ section: 'Receipts', code: '', name: 'Opening cash & bank', amount: r.opening, _bold: true }, ...r.receipts.map((x) => ({ section: 'Receipts', ...x })), { section: 'Receipts', code: '', name: 'Total receipts', amount: r.totalReceipts + r.opening, _bold: true }, ...r.payments.map((x) => ({ section: 'Payments', ...x })), { section: 'Payments', code: '', name: 'Closing cash & bank', amount: r.closing, _bold: true }, { section: 'Payments', code: '', name: 'Total payments', amount: r.totalPayments + r.closing, _bold: true }] };
  }),
  finance('cash_book', 'Cash Book', 'নগদান বই', ['range', 'branch'], async (ctx, p) => ledgerReport(ctx, p, 'Cash Book', 'cash')),
  finance('bank_book', 'Bank Book', 'ব্যাংক বই', ['range', 'branch'], async (ctx, p) => ledgerReport(ctx, p, 'Bank Book', 'bank')),
  finance('wallet_book', 'Mobile Wallet Book (bKash/Nagad/Rocket)', 'মোবাইল ওয়ালেট বই', ['range', 'branch'], async (ctx, p) => ledgerReport(ctx, p, 'Mobile Wallet Book', 'wallet')),
  finance('general_ledger', 'General Ledger (Account)', 'সাধারণ খতিয়ান', ['range', 'branch', 'account'], async (ctx, p) => {
    if (!p.accountId) throw new ServiceError('Select an account');
    const l = await accountsService(ctx).ledger({ accountId: p.accountId, from: p.from, to: p.to, branchId: p.branchId });
    return { title: `Ledger – ${l.account.code} ${l.account.name}`, subtitle: `${p.from} to ${p.to}`, columns: [c('voucher_date', 'Date', 'date'), c('voucher_no', 'Voucher'), c('narration', 'Narration'), c('debit', 'Debit', 'money', true), c('credit', 'Credit', 'money', true), c('balance', 'Balance', 'money')], rows: [{ voucher_date: p.from, voucher_no: '', narration: 'Opening balance', debit: 0, credit: 0, balance: l.opening, _bold: true }, ...l.rows] };
  }),
  finance('day_book', 'Day Book', 'দৈনিক জাবেদা', ['date', 'branch'], async (ctx, p) => {
    const d = await accountsService(ctx).dayBook({ date: p.date, branchId: p.branchId });
    return { title: 'Day Book', subtitle: p.date, columns: [c('voucher_no', 'Voucher'), c('type', 'Type'), c('narration', 'Narration'), c('code', 'A/C'), c('name', 'Account'), c('debit', 'Debit', 'money', true), c('credit', 'Credit', 'money', true)], rows: d.rows };
  }),
  finance('fund_statement', 'Fund Statement (Donor-wise)', 'তহবিল বিবরণী', ['range'], async (ctx, p) => ({ title: 'Fund Statement', subtitle: `${p.from} to ${p.to}`, columns: [c('fund', 'Fund'), c('opening', 'Opening', 'money', true), c('income', 'Income', 'money', true), c('expense', 'Expenditure', 'money', true), c('closing', 'Closing', 'money', true)], rows: await accountsService(ctx).fundStatement({ from: p.from, to: p.to }) })),
  finance('voucher_register', 'Voucher Register', 'ভাউচার রেজিস্টার', ['range', 'branch'], async (ctx, p) => ({ title: 'Voucher Register', subtitle: `${p.from} to ${p.to}`, columns: [c('voucher_date', 'Date', 'date'), c('voucher_no', 'Voucher'), c('type', 'Type'), c('source', 'Source'), c('narration', 'Narration'), c('total', 'Amount', 'money', true), c('status', 'Status')], rows: await accountsService(ctx).vouchers({ from: p.from, to: p.to, branchId: p.branchId ?? undefined }) })),
  finance('expense_analysis', 'Expense Analysis by Head', 'খাতভিত্তিক ব্যয় বিশ্লেষণ', ['range', 'branch'], async (ctx, p) => {
    const r = await accountsService(ctx).incomeStatement({ from: p.from, to: p.to, branchId: p.branchId });
    return { title: 'Expense Analysis by Head', subtitle: `${p.from} to ${p.to}`, columns: [c('code', 'Code'), c('name', 'Expense head'), c('amount', 'Amount', 'money', true), c('share', 'Share', 'percent')], rows: r.expense.map((e) => ({ ...e, share: ratio(e.amount, r.totalExpense) })) };
  }),
  finance('fixed_asset_register', 'Fixed Asset Register', 'স্থায়ী সম্পদ রেজিস্টার', ['branch'], async (ctx, p) => ({ title: 'Fixed Asset Register', columns: [c('code', 'Code'), c('name', 'Asset'), c('category', 'Category'), c('branch', 'Branch'), c('acquired_on', 'Acquired', 'date'), c('cost', 'Cost', 'money', true), c('accumulated_dep', 'Acc. depreciation', 'money', true), c('wdv', 'Written-down value', 'money', true)], rows: (await q<Record<string, number>>(ctx, sql`SELECT f.code, f.name, f.category, b.name AS branch, f.acquired_on, f.cost, f.accumulated_dep FROM fixed_assets f JOIN org_units b ON b.id=f.branch_id WHERE f.status='active' AND ${scopeSql(ctx, p, 'f.branch_id')}`)).map((r) => ({ ...r, wdv: Number(r.cost) - Number(r.accumulated_dep) })) })),
  // ----- HR -----
  { key: 'staff_list', group: 'HR & Payroll', title: 'Staff List', title_bn: 'কর্মী তালিকা', description: 'Active staff by posting', params: ['branch'], module: 'hr',
    run: async (ctx, p) => ({ title: 'Staff List', columns: [c('staff_no', 'ID'), c('name', 'Name'), c('designation', 'Designation'), c('unit', 'Posting'), c('joined_on', 'Joined', 'date'), c('mobile', 'Mobile')], rows: await q(ctx, sql`SELECT s.staff_no, s.name, s.designation, u.name AS unit, s.joined_on, s.mobile FROM staff s JOIN org_units u ON u.id=s.org_unit_id WHERE s.status='active' AND s.deleted_at IS NULL AND ${scopeSql(ctx, p, 's.org_unit_id')} ORDER BY s.staff_no`) }) },
  { key: 'payroll_register', group: 'HR & Payroll', title: 'Payroll Register', title_bn: 'বেতন রেজিস্টার', description: 'Monthly salary sheet', params: ['month'], module: 'payroll',
    run: async (ctx, p) => ({ title: 'Payroll Register', subtitle: p.month, columns: [c('staff_no', 'ID'), c('name', 'Name'), c('designation', 'Designation'), c('gross', 'Gross', 'money', true), c('incentive', 'Incentive', 'money', true), c('advance_deduction', 'Advance', 'money', true), c('pf', 'PF', 'money', true), c('tax', 'Tax', 'money', true), c('net', 'Net pay', 'money', true)],
      rows: ctx.fieldVisible('staff.salary') ? await q(ctx, sql`SELECT s.staff_no, s.name, s.designation, ps.gross, ps.incentive, ps.advance_deduction, ps.pf, ps.tax, ps.net FROM payslips ps JOIN payroll_runs r ON r.id=ps.run_id JOIN staff s ON s.id=ps.staff_id WHERE r.month=${p.month} ORDER BY s.staff_no`) : [] }) },
  { key: 'attendance_summary', group: 'HR & Payroll', title: 'Attendance Summary', title_bn: 'হাজিরা সারসংক্ষেপ', description: 'Present, absent, late and leave days', params: ['range', 'branch'], module: 'attendance',
    run: async (ctx, p) => ({ title: 'Attendance Summary', subtitle: `${p.from} to ${p.to}`, columns: [c('name', 'Staff'), c('unit', 'Posting'), c('present', 'Present', 'number', true), c('late', 'Late', 'number', true), c('field', 'Field', 'number', true), c('leave', 'Leave', 'number', true), c('absent', 'Absent', 'number', true)], rows: await q(ctx, sql`SELECT s.name, u.name AS unit, SUM(CASE WHEN a.status='present' THEN 1 ELSE 0 END) AS present, SUM(CASE WHEN a.status='late' THEN 1 ELSE 0 END) AS late, SUM(CASE WHEN a.status='field' THEN 1 ELSE 0 END) AS field, SUM(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) AS leave, SUM(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) AS absent FROM staff s JOIN org_units u ON u.id=s.org_unit_id LEFT JOIN attendance a ON a.staff_id=s.id AND a.att_date BETWEEN ${p.from} AND ${p.to} WHERE s.status='active' AND ${scopeSql(ctx, p, 's.org_unit_id')} GROUP BY s.id, s.name, u.name ORDER BY s.name`) }) },
  { key: 'leave_register', group: 'HR & Payroll', title: 'Leave Register', title_bn: 'ছুটি রেজিস্টার', description: 'Leave requests and decisions', params: ['range'], module: 'attendance',
    run: async (ctx, p) => ({ title: 'Leave Register', columns: [c('name', 'Staff'), c('leave_type', 'Type'), c('from_date', 'From', 'date'), c('to_date', 'To', 'date'), c('days', 'Days', 'number', true), c('status', 'Status'), c('reason', 'Reason')], rows: await q(ctx, sql`SELECT s.name, l.leave_type, l.from_date, l.to_date, l.days, l.status, l.reason FROM leave_requests l JOIN staff s ON s.id=l.staff_id WHERE l.from_date BETWEEN ${p.from} AND ${p.to} AND ${scopeSql(ctx, p, 's.org_unit_id')} ORDER BY l.from_date`) }) },
  // ----- Donor -----
  { key: 'fund_utilization', group: 'Donor & Projects', title: 'Grant Fund Utilization', title_bn: 'অনুদান তহবিল ব্যবহার', description: 'Budget, received, spent and burn rate by project', params: [], module: 'reports_donor',
    run: async (ctx) => ({ title: 'Grant Fund Utilization', columns: [c('code', 'Code'), c('name', 'Project'), c('donor', 'Donor'), c('budget', 'Budget', 'money', true), c('received', 'Received', 'money', true), c('spent', 'Spent', 'money', true), c('util', 'Utilization', 'percent'), c('status', 'Status')],
      rows: (await grantsService(ctx).projects()).map((p) => ({ code: p.code, name: p.name, donor: p.donor, budget: p.budget_total, received: p.grant_received, spent: Number(p.spent), util: ratio(p.spent, p.budget_total), status: p.status })) }) },
  { key: 'budget_vs_actual', group: 'Donor & Projects', title: 'Budget vs Actual (Project)', title_bn: 'বাজেট বনাম প্রকৃত ব্যয়', description: 'Line-item budget utilization for a project', params: ['project', 'range'], module: 'reports_donor',
    run: async (ctx, p) => {
      if (!p.projectId) throw new ServiceError('Select a project');
      const r = await grantsService(ctx).donorReport({ id: p.projectId, from: p.from, to: p.to });
      return { title: `Budget vs Actual – ${r.project.name}`, subtitle: `${p.from} to ${p.to}`, columns: [c('code', 'Line'), c('name', 'Budget head'), c('budget', 'Budget', 'money', true), c('period', 'This period', 'money', true), c('cumulative', 'Cumulative', 'money', true), c('balance', 'Balance', 'money', true), c('utilization', 'Utilization', 'percent')], rows: r.byLine };
    } },
  { key: 'beneficiary_register', group: 'Donor & Projects', title: 'Beneficiary Register', title_bn: 'উপকারভোগী রেজিস্টার', description: 'Beneficiaries linked to members', params: ['project'], module: 'reports_donor',
    run: async (ctx, p) => ({ title: 'Beneficiary Register', columns: [c('project', 'Project'), c('member_no', 'Member no'), c('name', 'Name'), c('gender', 'Sex'), c('village', 'Village'), c('district', 'District'), c('category', 'Category'), c('enrolled_on', 'Enrolled', 'date')], rows: await q(ctx, sql`SELECT pr.code AS project, m.member_no, m.name, m.gender, m.village, m.district, b.category, b.enrolled_on FROM beneficiaries b JOIN members m ON m.id=b.member_id JOIN projects pr ON pr.id=b.project_id WHERE b.deleted_at IS NULL ${p.projectId ? sql`AND b.project_id=${p.projectId}` : sql``} ORDER BY pr.code, m.name`) }) },
  { key: 'activity_report', group: 'Donor & Projects', title: 'Project Activity Report', title_bn: 'প্রকল্প কার্যক্রম রিপোর্ট', description: 'Activities with participants', params: ['project', 'range'], module: 'reports_donor',
    run: async (ctx, p) => ({ title: 'Project Activity Report', columns: [c('activity_date', 'Date', 'date'), c('project', 'Project'), c('title', 'Activity'), c('location', 'Location'), c('participants_female', 'Female', 'number', true), c('participants_male', 'Male', 'number', true)], rows: await q(ctx, sql`SELECT a.activity_date, pr.code AS project, a.title, a.location, a.participants_female, a.participants_male FROM project_activities a JOIN projects pr ON pr.id=a.project_id WHERE a.activity_date BETWEEN ${p.from} AND ${p.to} ${p.projectId ? sql`AND a.project_id=${p.projectId}` : sql``} ORDER BY a.activity_date DESC`) }) },
  { key: 'indicator_achievement', group: 'Donor & Projects', title: 'Indicators: Target vs Achievement', title_bn: 'সূচক: লক্ষ্য বনাম অর্জন', description: 'Logframe indicator progress', params: ['project'], module: 'reports_donor',
    run: async (ctx, p) => ({ title: 'Indicators: Target vs Achievement', columns: [c('project', 'Project'), c('name', 'Indicator'), c('unit', 'Unit'), c('baseline', 'Baseline', 'number'), c('target', 'Target', 'number'), c('achieved', 'Achieved', 'number'), c('pct', 'Achievement', 'percent')], rows: (await q<Record<string, number>>(ctx, sql`SELECT pr.code AS project, i.name, i.unit, i.baseline, i.target, i.achieved FROM indicators i JOIN projects pr ON pr.id=i.project_id WHERE i.deleted_at IS NULL ${p.projectId ? sql`AND i.project_id=${p.projectId}` : sql``}`)).map((r) => ({ ...r, pct: ratio(r.achieved, r.target) })) }) },
  // ----- Audit -----
  { key: 'audit_trail', group: 'Audit', title: 'Audit Trail', title_bn: 'অডিট ট্রেইল', description: 'All recorded actions in the period', params: ['range'], module: 'audit',
    run: async (ctx, p) => ({ title: 'Audit Trail', subtitle: `${p.from} to ${p.to}`, columns: [c('seq', '#', 'number'), c('at', 'Time'), c('user_name', 'User'), c('action', 'Action'), c('entity', 'Entity'), c('summary', 'Summary')], rows: await q(ctx, sql`SELECT seq, substr(at,1,19) AS at, user_name, action, entity, summary FROM audit_log WHERE at >= ${p.from} AND at <= ${p.to + 'T23:59:59'} ORDER BY seq DESC LIMIT 20000`) }) },
];

async function ledgerReport(ctx: Ctx, p: ReportParams, title: string, kind: 'cash' | 'bank' | 'wallet'): Promise<ReportResult> {
  const l = await accountsService(ctx).cashBook({ from: p.from, to: p.to, branchId: p.branchId, kind });
  return { title, subtitle: `${p.from} to ${p.to}`, columns: [c('voucher_date', 'Date', 'date'), c('voucher_no', 'Voucher'), c('narration', 'Particulars'), c('branch', 'Branch'), c('debit', 'Receipt (Dr)', 'money', true), c('credit', 'Payment (Cr)', 'money', true), c('balance', 'Balance', 'money')],
    rows: [{ voucher_date: p.from, voucher_no: '', narration: 'Opening balance', branch: '', debit: 0, credit: 0, balance: l.opening, _bold: true }, ...l.rows] };
}

export function reportsService(ctx: Ctx) {
  return {
    catalog() {
      ctx.requireSession();
      return REPORTS.filter((r) => ctx.can(r.module, 'view')).map(({ run: _r, ...d }) => (void _r, d));
    },
    async run(arg: unknown) {
      const { key, params } = z.object({ key: z.string(), params: z.record(z.string(), z.unknown()).default({}) }).parse(arg);
      const def = REPORTS.find((r) => r.key === key);
      if (!def) throw new ServiceError(`Unknown report ${key}`);
      ctx.require(def.module, 'view');
      const t = ctx.today();
      const str = (k: string) => (typeof params[k] === 'string' && params[k] ? (params[k] as string) : null);
      const p: ReportParams = { date: str('date') ?? t, from: str('from') ?? startOfMonth(t), to: str('to') ?? t, branchId: str('branchId'), samityId: str('samityId'), productId: str('productId'), projectId: str('projectId'), month: str('month') ?? t.slice(0, 7), accountId: str('accountId') };
      const res = await def.run(ctx, p);
      await ctx.audit(ctx.db, 'report', 'reports', key, null, null, `Report generated: ${def.title}`);
      return { ...res, key, generatedAt: ctx.nowIso(), generatedBy: ctx.session?.fullName ?? '', params: p };
    },
    async presets(arg: unknown) {
      const { key } = z.object({ key: z.string() }).parse(arg);
      const s = ctx.requireSession();
      return ctx.db.selectFrom('report_presets').selectAll().where('user_id', '=', s.userId).where('report_key', '=', key).where('deleted_at', 'is', null).execute();
    },
    async savePreset(arg: unknown) {
      const { key, name, params } = z.object({ key: z.string(), name: z.string().min(1), params: z.record(z.string(), z.unknown()) }).parse(arg);
      const s = ctx.requireSession();
      await ctx.db.insertInto('report_presets').values({ ...ctx.meta(), user_id: s.userId, report_key: key, name, params: JSON.stringify(params) }).execute();
      return true;
    },
    async deletePreset(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      await ctx.db.updateTable('report_presets').set({ deleted_at: ctx.nowIso() }).where('id', '=', id).execute();
      return true;
    },
  };
}
