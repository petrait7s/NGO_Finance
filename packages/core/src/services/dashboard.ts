import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx } from '../context';
import { addDays, addMonths, endOfMonth, startOfMonth, weekday } from '../dates';
import { SYS } from './ledger';

export function dashboardService(ctx: Ctx) {
  const db = ctx.db;
  const br = () => ctx.requireSession().branchIds;
  const inBranches = (col: string) => {
    const b = br();
    return b ? sql`${sql.ref(col)} IN (${sql.join(b.length ? b : ['__'])})` : sql`1=1`;
  };
  const inSamities = (col: string) => {
    const s = ctx.requireSession().samityIds;
    return s ? sql`${sql.ref(col)} IN (${sql.join(s.length ? s : ['__'])})` : sql`1=1`;
  };

  async function kpis() {
    const t = ctx.today();
    // rolling 30-day window (avoids empty figures at the start of a month)
    const ms = addDays(t, -30);
    const yday = addDays(t, -1);
    const [m] = (await sql<{ members: number; female: number }>`SELECT COUNT(*) AS members, SUM(CASE WHEN gender='F' THEN 1 ELSE 0 END) AS female FROM members WHERE deleted_at IS NULL AND status='active' AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const [l] = (await sql<{ borrowers: number; outstanding: number; overdue: number; par30: number; par1: number; interest: number }>`SELECT COUNT(DISTINCT member_id) AS borrowers, COALESCE(SUM(outstanding_principal),0) AS outstanding, COALESCE(SUM(overdue_amount),0) AS overdue,
      COALESCE(SUM(CASE WHEN days_overdue >= 30 THEN outstanding_principal ELSE 0 END),0) AS par30, COALESCE(SUM(CASE WHEN days_overdue >= 1 THEN outstanding_principal ELSE 0 END),0) AS par1, COALESCE(SUM(outstanding_interest),0) AS interest
      FROM loans WHERE status='disbursed' AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const [s] = (await sql<{ savings: number }>`SELECT COALESCE(SUM(balance),0) AS savings FROM savings_accounts WHERE status='active' AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const [d] = (await sql<{ disbursed: number; count: number }>`SELECT COALESCE(SUM(principal),0) AS disbursed, COUNT(*) AS count FROM loans WHERE disbursed_on >= ${ms} AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const [c] = (await sql<{ collected: number }>`SELECT COALESCE(SUM(amount),0) AS collected FROM loan_payments WHERE paid_on >= ${ms} AND paid_on <= ${t} AND reversed=0 AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const [due] = (await sql<{ due: number; paid: number }>`SELECT COALESCE(SUM(s.total_due),0) AS due, COALESCE(SUM(s.principal_paid + s.interest_paid),0) AS paid FROM loan_schedule s JOIN loans l ON l.id = s.loan_id
      WHERE s.due_date >= ${ms} AND s.due_date <= ${yday} AND s.deleted_at IS NULL AND l.status IN ('disbursed','closed') AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')}`.execute(db)).rows;
    const [pending] = (await sql<{ n: number }>`SELECT COUNT(*) AS n FROM loans WHERE status IN ('applied','pending_approval','approved') AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
    const outstanding = Number(l.outstanding);
    return {
      members: Number(m.members), femaleRatio: Number(m.members) ? Number(m.female) / Number(m.members) : 0, borrowers: Number(l.borrowers), outstanding, overdue: Number(l.overdue), interestReceivable: Number(l.interest),
      par30: outstanding ? Number(l.par30) / outstanding : 0, par1: outstanding ? Number(l.par1) / outstanding : 0, savings: Number(s.savings), disbursedMonth: Number(d.disbursed), disbursedCount: Number(d.count),
      collectedMonth: Number(c.collected), collectionRate: Number(due.due) ? Math.min(1, Number(due.paid) / Number(due.due)) : 1, pendingApprovals: Number(pending.n),
    };
  }

  async function trend(months = 6) {
    const t = ctx.today();
    const out = [];
    for (let i = months - 1; i >= 0; i--) {
      const ms = startOfMonth(addMonths(t, -i));
      const me = i === 0 ? t : endOfMonth(ms);
      const cut30 = addDays(me, -30);
      const [r] = (await sql<{ outstanding: number; par30: number }>`
        WITH active AS (SELECT l.id, l.principal FROM loans l WHERE l.disbursed_on <= ${me} AND (l.closed_on IS NULL OR l.closed_on > ${me}) AND (l.write_off_on IS NULL OR l.write_off_on > ${me}) AND l.deleted_at IS NULL AND l.status IN ('disbursed','closed','written_off') AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')}),
        paid AS (SELECT p.loan_id, SUM(p.principal) AS pp FROM loan_payments p WHERE p.paid_on <= ${me} AND p.reversed = 0 GROUP BY p.loan_id),
        bal AS (SELECT a.id, a.principal - COALESCE(paid.pp,0) AS o FROM active a LEFT JOIN paid ON paid.loan_id = a.id),
        late AS (SELECT DISTINCT s.loan_id FROM loan_schedule s JOIN active a ON a.id = s.loan_id WHERE s.due_date < ${cut30} AND s.deleted_at IS NULL AND (s.paid_on IS NULL OR s.paid_on > ${me}) AND s.total_due > 0)
        SELECT COALESCE(SUM(bal.o),0) AS outstanding, COALESCE(SUM(CASE WHEN late.loan_id IS NOT NULL THEN bal.o ELSE 0 END),0) AS par30 FROM bal LEFT JOIN late ON late.loan_id = bal.id`.execute(db)).rows;
      const [c] = (await sql<{ collected: number }>`SELECT COALESCE(SUM(amount),0) AS collected FROM loan_payments WHERE paid_on >= ${ms} AND paid_on <= ${me} AND reversed=0 AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
      const [d] = (await sql<{ due: number }>`SELECT COALESCE(SUM(s.total_due),0) AS due FROM loan_schedule s JOIN loans l ON l.id=s.loan_id WHERE s.due_date >= ${ms} AND s.due_date <= ${me} AND s.deleted_at IS NULL AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')}`.execute(db)).rows;
      const [dis] = (await sql<{ amt: number; n: number }>`SELECT COALESCE(SUM(principal),0) AS amt, COUNT(*) AS n FROM loans WHERE disbursed_on >= ${ms} AND disbursed_on <= ${me} AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')}`.execute(db)).rows;
      const [sv] = (await sql<{ bal: number }>`SELECT COALESCE(SUM(CASE WHEN type IN ('deposit','interest') THEN amount ELSE -amount END),0) AS bal FROM savings_txns WHERE txn_date <= ${me} AND status='posted' AND ${inBranches('branch_id')}`.execute(db)).rows;
      const o = Number(r.outstanding);
      out.push({ month: ms.slice(0, 7), outstanding: o, par30: o ? Number(r.par30) / o : 0, collected: Number(c.collected), due: Number(d.due), disbursed: Number(dis.amt), disbursedCount: Number(dis.n), savings: Number(sv.bal) });
    }
    return out;
  }

  return {
    async summary() {
      ctx.require('dashboard', 'view');
      return kpis();
    },
    async trends(arg: unknown) {
      ctx.require('dashboard', 'view');
      const { months } = z.object({ months: z.number().int().min(3).max(24).default(6) }).parse(arg ?? {});
      return trend(months);
    },
    async parBuckets() {
      ctx.require('dashboard', 'view');
      const rows = (await sql<{ bucket: string; n: number; amt: number }>`SELECT CASE WHEN days_overdue <= 0 THEN 'current' WHEN days_overdue <= 30 THEN 'par1_30' WHEN days_overdue <= 60 THEN 'par31_60' WHEN days_overdue <= 90 THEN 'par61_90' ELSE 'par90' END AS bucket,
        COUNT(*) AS n, SUM(outstanding_principal) AS amt FROM loans WHERE status='disbursed' AND deleted_at IS NULL AND ${inBranches('branch_id')} AND ${inSamities('samity_id')} GROUP BY bucket`.execute(db)).rows;
      return ['current', 'par1_30', 'par31_60', 'par61_90', 'par90'].map((b) => ({ bucket: b, n: Number(rows.find((r) => r.bucket === b)?.n ?? 0), amount: Number(rows.find((r) => r.bucket === b)?.amt ?? 0) }));
    },
    async branchRanking() {
      ctx.require('dashboard', 'view');
      const ms = startOfMonth(ctx.today());
      const t = ctx.today();
      const rows = (await sql<{ id: string; name: string; outstanding: number; par30: number; borrowers: number; due: number; paid: number; members: number }>`
        SELECT b.id, b.name,
          (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed') AS outstanding,
          (SELECT COALESCE(SUM(outstanding_principal),0) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed' AND l.days_overdue>=30) AS par30,
          (SELECT COUNT(*) FROM loans l WHERE l.branch_id=b.id AND l.status='disbursed') AS borrowers,
          (SELECT COUNT(*) FROM members m WHERE m.branch_id=b.id AND m.status='active' AND m.deleted_at IS NULL) AS members,
          (SELECT COALESCE(SUM(s.total_due),0) FROM loan_schedule s JOIN loans l ON l.id=s.loan_id WHERE l.branch_id=b.id AND s.due_date>=${ms} AND s.due_date<=${t} AND s.deleted_at IS NULL) AS due,
          (SELECT COALESCE(SUM(s.principal_paid+s.interest_paid),0) FROM loan_schedule s JOIN loans l ON l.id=s.loan_id WHERE l.branch_id=b.id AND s.due_date>=${ms} AND s.due_date<=${t} AND s.deleted_at IS NULL) AS paid
        FROM org_units b WHERE b.deleted_at IS NULL AND EXISTS (SELECT 1 FROM samities s WHERE s.branch_id=b.id) AND ${inBranches('b.id')}`.execute(db)).rows;
      return rows.map((r) => ({ id: r.id, name: r.name, outstanding: Number(r.outstanding), borrowers: Number(r.borrowers), members: Number(r.members), par30: Number(r.outstanding) ? Number(r.par30) / Number(r.outstanding) : 0, collectionRate: Number(r.due) ? Math.min(1, Number(r.paid) / Number(r.due)) : 1 })).sort((a, b) => b.outstanding - a.outstanding);
    },
    async byProduct() {
      ctx.require('dashboard', 'view');
      return (await sql<{ name: string; outstanding: number; n: number }>`SELECT p.name, COALESCE(SUM(l.outstanding_principal),0) AS outstanding, COUNT(l.id) AS n FROM loan_products p LEFT JOIN loans l ON l.product_id=p.id AND l.status='disbursed' AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')} WHERE p.deleted_at IS NULL GROUP BY p.name ORDER BY outstanding DESC`.execute(db)).rows.map((r) => ({ name: r.name, outstanding: Number(r.outstanding), n: Number(r.n) }));
    },
    async fundPosition() {
      ctx.require('dashboard', 'view');
      const rows = (await sql<{ key: string; name: string; bal: number }>`SELECT a.system_key AS key, a.name, COALESCE(SUM(vl.debit - vl.credit),0) AS bal FROM accounts a LEFT JOIN voucher_lines vl ON vl.account_id=a.id AND vl.deleted_at IS NULL AND ${inBranches('vl.branch_id')} WHERE a.system_key IN (${SYS.cash}, ${SYS.bank}, ${SYS.wallet}) GROUP BY a.system_key, a.name`.execute(db)).rows;
      const funds = (await sql<{ name: string; inc: number; exp: number }>`SELECT f.name, COALESCE(SUM(CASE WHEN a.type='income' THEN vl.credit - vl.debit ELSE 0 END),0) AS inc, COALESCE(SUM(CASE WHEN a.type='expense' THEN vl.debit - vl.credit ELSE 0 END),0) AS exp FROM funds f LEFT JOIN voucher_lines vl ON vl.fund_id=f.id AND ${inBranches('vl.branch_id')} LEFT JOIN accounts a ON a.id=vl.account_id GROUP BY f.name`.execute(db)).rows;
      return { liquidity: rows.map((r) => ({ key: r.key, name: r.name, balance: Number(r.bal) })), funds: funds.map((f) => ({ name: f.name, income: Number(f.inc), expense: Number(f.exp) })) };
    },
    async fieldOfficer() {
      ctx.require('collection', 'view');
      const t = ctx.today();
      const s = ctx.requireSession();
      const wd = weekday(t);
      const [target] = (await sql<{ due: number }>`SELECT COALESCE(SUM(s.total_due - s.principal_paid - s.interest_paid),0) + COALESCE((SELECT SUM(x.principal_paid + x.interest_paid) FROM loan_schedule x JOIN loans y ON y.id = x.loan_id JOIN samities sm2 ON sm2.id = y.samity_id WHERE x.due_date = ${t} AND sm2.meeting_day = ${wd} AND ${inBranches('y.branch_id')} AND ${inSamities('y.samity_id')}),0) AS due
        FROM loan_schedule s JOIN loans l ON l.id = s.loan_id JOIN samities sm ON sm.id = l.samity_id WHERE l.status='disbursed' AND s.due_date <= ${t} AND sm.meeting_day = ${wd} AND s.deleted_at IS NULL AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')}`.execute(db)).rows;
      const [coll] = (await sql<{ amt: number; n: number }>`SELECT COALESCE(SUM(amount),0) AS amt, COUNT(*) AS n FROM loan_payments WHERE paid_on = ${t} AND reversed=0 AND collector_id = ${s.userId}`.execute(db)).rows;
      const [sav] = (await sql<{ amt: number }>`SELECT COALESCE(SUM(amount),0) AS amt FROM savings_txns WHERE txn_date = ${t} AND type='deposit' AND status='posted' AND collector_id = ${s.userId}`.execute(db)).rows;
      const overdueList = (await sql<{ id: string; loan_no: string; member: string; samity: string; overdue: number; days: number; mobile: string }>`SELECT l.id, l.loan_no, m.name AS member, sm.name AS samity, l.overdue_amount AS overdue, l.days_overdue AS days, m.mobile FROM loans l JOIN members m ON m.id=l.member_id JOIN samities sm ON sm.id=l.samity_id
        WHERE l.status='disbursed' AND l.days_overdue > 0 AND ${inBranches('l.branch_id')} AND ${inSamities('l.samity_id')} ORDER BY l.days_overdue DESC LIMIT 25`.execute(db)).rows;
      const route = (await sql<{ id: string; name: string; village: string; meeting_time: string; members: number }>`SELECT sm.id, sm.name, sm.village, sm.meeting_time, (SELECT COUNT(*) FROM members m WHERE m.samity_id=sm.id AND m.status='active') AS members FROM samities sm WHERE sm.meeting_day=${wd} AND sm.deleted_at IS NULL AND ${inBranches('sm.branch_id')} AND ${inSamities('sm.id')} ORDER BY sm.route_order, sm.meeting_time`.execute(db)).rows;
      return { target: Number(target.due), collected: Number(coll.amt), receipts: Number(coll.n), savingsCollected: Number(sav.amt), overdueList, route };
    },
    async accountant() {
      ctx.require('accounts', 'view');
      const t = ctx.today();
      const ms = startOfMonth(t);
      const [today] = (await sql<{ n: number; amt: number }>`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS amt FROM vouchers WHERE voucher_date = ${t} AND deleted_at IS NULL AND ${inBranches('branch_id')}`.execute(db)).rows;
      const ie = (await sql<{ type: string; amt: number }>`SELECT a.type, SUM(CASE WHEN a.type='income' THEN vl.credit - vl.debit ELSE vl.debit - vl.credit END) AS amt FROM voucher_lines vl JOIN accounts a ON a.id=vl.account_id WHERE vl.voucher_date >= ${ms} AND a.type IN ('income','expense') AND ${inBranches('vl.branch_id')} GROUP BY a.type`.execute(db)).rows;
      const recent = (await sql<{ id: string; voucher_no: string; type: string; narration: string; total: number; voucher_date: string }>`SELECT id, voucher_no, type, narration, total, voucher_date FROM vouchers WHERE deleted_at IS NULL AND ${inBranches('branch_id')} ORDER BY created_at DESC LIMIT 12`.execute(db)).rows;
      const unrec = (await sql<{ n: number }>`SELECT COUNT(*) AS n FROM voucher_lines vl JOIN accounts a ON a.id = vl.account_id WHERE a.is_bank=1 AND vl.reconciled_on IS NULL AND ${inBranches('vl.branch_id')}`.execute(db)).rows[0];
      return { vouchersToday: Number(today.n), amountToday: Number(today.amt), incomeMonth: Number(ie.find((x) => x.type === 'income')?.amt ?? 0), expenseMonth: Number(ie.find((x) => x.type === 'expense')?.amt ?? 0), recent, unreconciled: Number(unrec.n) };
    },
  };
}
