import { describe, expect, it, beforeAll } from 'vitest';
import { makeServices } from './helpers';
import { seedDemo } from '../src/seed';
import { addDays, weekday } from '../src/dates';

type S = Awaited<ReturnType<typeof makeServices>>;
let S: S;

describe('demo seed + full microfinance cycle', () => {
  beforeAll(async () => {
    S = await makeServices();
    const r = await seedDemo(S.ctx, { passwordHash: 'plain$Demo@1234' });
    expect(r.members).toBeGreaterThan(1500);
    expect(r.loans).toBeGreaterThan(900);
  }, 120000);

  it('ledger balances and loans reconcile to GL', async () => {
    await S.api.auth.login({ username: 'superadmin', password: 'Demo@1234' });
    const tb = await S.api.accounts.trialBalance({ to: '9999-12-31' });
    expect(tb.totalDebit).toBe(tb.totalCredit);
    const bs = await S.api.accounts.balanceSheet({ to: '9999-12-31' });
    expect(bs.balanced).toBe(true);
    const k = await S.api.dashboard.summary();
    const loansGl = tb.rows.find((r) => r.code === '1300')!;
    expect(loansGl.debit).toBe(k.outstanding);
    expect(k.par30).toBeGreaterThan(0.01);
    expect(k.par30).toBeLessThan(0.15);
  });

  it('member → apply → verify → approve → disburse → collect → receipt', async () => {
    await S.api.auth.login({ username: 'fo.mirzapur', password: 'Demo@1234' });
    const sams = await S.api.samity.options();
    const samity = sams[0];
    const memberId = await S.api.members.save({ samity_id: samity.id, name: 'Test Member Begum', guardian_name: 'Test Husband', dob: '1990-01-01', nid: '1234567890', mobile: '01711000000', district: 'Tangail', upazila: 'Mirzapur', village: 'Testgram', occupation: 'Tailoring', nominee_name: 'Test Husband', nominee_relation: 'Husband' });
    const products = await S.api.loans.products();
    const rmc = products.find((p) => p.code === 'RMC')!;
    const loanId = await S.api.loans.apply({ memberId, productId: rmc.id, amount: 2000000, purpose: 'Sewing machine' });
    await S.api.auth.login({ username: 'bm.mirzapur', password: 'Demo@1234' });
    await S.api.loans.verify({ id: loanId });
    expect(await S.api.loans.approve({ id: loanId })).toBe('approved');
    const d = await S.api.loans.disburse({ id: loanId });
    expect(d.net).toBe(2000000 - 20000 - 20000);
    const detail = await S.api.loans.get({ id: loanId });
    expect(detail.schedule.length).toBe(46);
    await S.api.auth.login({ username: 'fo.mirzapur', password: 'Demo@1234' });
    const res = await S.api.collection.collect({ date: S.ctx.today(), samityId: samity.id, memberId, loanId, loanAmount: detail.loan.installment_amount, savingsAccountId: null, savingsAmount: 0, method: 'cash' });
    const rc = await S.api.collection.receipt({ receiptNo: res.receiptNo });
    expect(rc.total).toBe(detail.loan.installment_amount);
    expect(rc.wordsEn).toMatch(/Only$/);
    await expect(S.api.collection.collect({ date: S.ctx.today(), samityId: samity.id, memberId, loanId, loanAmount: 100, method: 'cash' })).rejects.toThrow(/just recorded/);
  });

  it('large loan escalates through approval chain', async () => {
    await S.api.auth.login({ username: 'bm.mirzapur', password: 'Demo@1234' });
    const inbox = await S.api.loans.inbox();
    expect(inbox.length).toBeGreaterThan(0);
    const members = await S.api.members.list({ limit: 2000 });
    const busy = new Set((await S.api.loans.list({})).filter((l) => ['applied', 'pending_approval', 'approved', 'disbursed'].includes(l.status)).map((l) => l.member_id));
    const free = members.find((m) => !busy.has(m.id) && m.status === 'active')!;
    const me = (await S.api.loans.products()).find((p) => p.code === 'ME')!;
    await S.api.auth.login({ username: 'fo.mirzapur', password: 'Demo@1234' });
    const id = await S.api.loans.apply({ memberId: free.id, productId: me.id, amount: 15000000, purpose: 'Wholesale expansion' });
    await S.api.auth.login({ username: 'bm.mirzapur', password: 'Demo@1234' });
    expect(await S.api.loans.approve({ id })).toBe('escalated');
    await expect(S.api.loans.approve({ id })).rejects.toThrow(/Area Manager/);
    await S.api.auth.login({ username: 'area.tangail', password: 'Demo@1234' });
    expect(await S.api.loans.approve({ id })).toBe('approved');
  });

  it('scope: field officer sees only own samities; auditor read-only', async () => {
    await S.api.auth.login({ username: 'fo.mirzapur', password: 'Demo@1234' });
    const mine = await S.api.members.list({});
    expect(mine.every((m) => m.branch.startsWith('Mirzapur'))).toBe(true);
    await expect(S.api.accounts.vouchers({ from: '2000-01-01', to: '2100-01-01' })).rejects.toThrow(/permission/);
    await S.api.auth.login({ username: 'auditor', password: 'Demo@1234' });
    const all = await S.api.members.list({});
    expect(all.length).toBeGreaterThan(mine.length);
    expect(all[0].nid).toContain('•');
  });

  it('sync outbox: offline queues, online pushes', async () => {
    await S.api.auth.login({ username: 'fo.mirzapur', password: 'Demo@1234' });
    await S.api.sync.setOnline({ online: false });
    const before = await S.api.sync.pendingCount();
    expect(before).toBeGreaterThan(0);
    await expect(S.api.sync.syncNow()).rejects.toThrow(/offline/);
    await S.api.sync.setOnline({ online: true });
    const r = await S.api.sync.syncNow();
    expect(r.pushed).toBe(before);
    expect(await S.api.sync.pendingCount()).toBe(0);
  });

  it('audit chain verifies and detects tampering', async () => {
    await S.api.auth.login({ username: 'superadmin', password: 'Demo@1234' });
    expect((await S.api.audit.verifyChain()).ok).toBe(true);
    await S.ctx.env.adapter.query("UPDATE audit_log SET summary = 'tampered' WHERE seq = 2");
    expect((await S.api.audit.verifyChain()).ok).toBe(false);
  });

  it('every report runs', async () => {
    await S.api.auth.login({ username: 'superadmin', password: 'Demo@1234' });
    const cat = await S.api.reports.catalog();
    expect(cat.length).toBeGreaterThanOrEqual(60);
    const proj = (await S.api.grants.projects())[0];
    const acct = (await S.api.accounts.postingAccounts())[0];
    for (const r of cat) {
      const out = await S.api.reports.run({ key: r.key, params: { projectId: proj.id, accountId: acct.id, from: addDays(S.ctx.today(), -90) } });
      expect(out.columns.length, r.key).toBeGreaterThan(0);
    }
    const dr = await S.api.grants.donorReport({ id: proj.id });
    expect(dr.byLine.length).toBeGreaterThan(0);
  });

  it('dashboards, payroll, savings interest, depreciation run', async () => {
    await S.api.auth.login({ username: 'superadmin', password: 'Demo@1234' });
    expect((await S.api.dashboard.trends({})).length).toBe(6);
    expect((await S.api.dashboard.branchRanking()).length).toBe(12);
    const runId = await S.api.hr.generatePayroll({ month: S.ctx.today().slice(0, 7) });
    await S.api.hr.postPayroll({ id: runId });
    const si = await S.api.savings.postInterest({ upTo: addDays(S.ctx.today(), -1) });
    expect(si.count).toBeGreaterThan(0);
    await S.api.accounts.runDepreciation({ month: S.ctx.today().slice(0, 7) });
    const tb = await S.api.accounts.trialBalance({ to: '9999-12-31' });
    expect(tb.totalDebit).toBe(tb.totalCredit);
    void weekday;
  });
});
