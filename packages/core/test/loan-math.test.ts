import { describe, expect, it } from 'vitest';
import { allocatePayment, daysOverdue, generateSchedule, parBucket, provisionRequired, scheduleTotals, settlementQuote, type ScheduleState } from '../src/loan-math';
import { weekday } from '../src/dates';

const toState = (rows: ReturnType<typeof generateSchedule>): ScheduleState[] => rows.map((r) => ({ no: r.no, dueDate: r.dueDate, principalDue: r.principal, interestDue: r.interest, principalPaid: 0, interestPaid: 0 }));

describe('schedule', () => {
  it('flat: totals exact, whole-taka installments', () => {
    const s = generateSchedule({ principal: 2000000, rateBp: 1250, installments: 46, frequency: 'weekly', method: 'flat', firstDueDate: '2026-01-06' });
    const t = scheduleTotals(s);
    expect(t.principal).toBe(2000000);
    expect(t.interest).toBe(Math.round((2000000 * 0.125 * 46) / 52 / 100) * 100);
    expect(s.slice(0, -1).every((r) => r.principal % 100 === 0 && r.interest % 100 === 0)).toBe(true);
  });
  it('declining: amortises to zero, interest falls', () => {
    const s = generateSchedule({ principal: 5000000, rateBp: 2400, installments: 46, frequency: 'weekly', method: 'declining', firstDueDate: '2026-01-06' });
    expect(scheduleTotals(s).principal).toBe(5000000);
    expect(s[0].interest).toBeGreaterThan(s[40].interest);
    expect(s.every((r) => r.principal >= 0)).toBe(true);
  });
  it('skips Fridays and holidays', () => {
    const s = generateSchedule({ principal: 100000, rateBp: 1000, installments: 4, frequency: 'weekly', method: 'flat', firstDueDate: '2026-01-02', holidays: new Set(['2026-01-10']) });
    expect(s.every((r) => weekday(r.dueDate) !== 5)).toBe(true);
    expect(s.map((r) => r.dueDate)).not.toContain('2026-01-10');
  });
});

describe('allocation & PAR', () => {
  const rows = toState(generateSchedule({ principal: 460000, rateBp: 1000, installments: 4, frequency: 'weekly', method: 'flat', firstDueDate: '2026-01-06' }));
  it('allocates interest first, oldest first, flags advance', () => {
    const a = allocatePayment(rows, rows[0].principalDue + rows[0].interestDue + 1000, '2026-01-06');
    expect(a.lines[0]).toEqual({ no: 1, principal: rows[0].principalDue, interest: rows[0].interestDue });
    expect(a.lines[1].interest).toBe(Math.min(1000, rows[1].interestDue));
    expect(a.advance).toBe(1000);
    expect(a.unapplied).toBe(0);
  });
  it('rejects overpayment', () => {
    expect(allocatePayment(rows, 10_000_000, '2026-01-06').unapplied).toBeGreaterThan(0);
  });
  it('days overdue & buckets', () => {
    expect(daysOverdue(rows, '2026-01-20')).toBe(14);
    expect(parBucket(0)).toBe('current');
    expect(parBucket(45)).toBe('par31_60');
    expect(parBucket(120)).toBe('par90');
    expect(provisionRequired(1000000, 0)).toBe(10000);
    expect(provisionRequired(1000000, 400)).toBe(1000000);
  });
  it('settlement waives future interest (declining)', () => {
    const q = settlementQuote(rows, '2026-01-06', 'declining');
    expect(q.principal).toBe(460000);
    expect(q.total).toBeLessThan(scheduleTotals(generateSchedule({ principal: 460000, rateBp: 1000, installments: 4, frequency: 'weekly', method: 'flat', firstDueDate: '2026-01-06' })).total);
  });
});
