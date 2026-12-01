import { describe, expect, it } from 'vitest';
import { can, fieldVisible, mobileNavFor, navFor, resolvePermissions, SETUP_TEMPLATES } from '../src/permissions';
import { averageDailyBalance, savingsInterest } from '../src/savings-math';

const role = (code: string) => {
  const r = SETUP_TEMPLATES.large.roles.find((x) => x.code === code)!;
  return { code: r.code, permissions: r.permissions, hidden_fields: r.hidden_fields, scope: r.scope, approval_limit: r.approval_limit_taka * 100 };
};

describe('permission engine', () => {
  it('super admin has everything', () => {
    const p = resolvePermissions([role('super_admin')]);
    expect(can(p, 'roles', 'delete')).toBe(true);
    expect(p.scope).toBe('all');
  });
  it('field officer is limited and scoped to samity', () => {
    const p = resolvePermissions([role('field_officer')]);
    expect(can(p, 'collection', 'create')).toBe(true);
    expect(can(p, 'accounts', 'view')).toBe(false);
    expect(p.scope).toBe('samity');
    expect(navFor(p).some((n) => n.key === 'vouchers')).toBe(false);
    expect(mobileNavFor(p).length).toBeLessThanOrEqual(4);
  });
  it('multiple roles union permissions, widest scope, max limit', () => {
    const p = resolvePermissions([role('field_officer'), role('accountant')]);
    expect(can(p, 'accounts', 'create')).toBe(true);
    expect(p.scope).toBe('branch');
    expect(fieldVisible(p, 'staff.salary')).toBe(true); // accountant does not hide it
  });
  it('auditor hides sensitive fields', () => {
    const p = resolvePermissions([role('auditor')]);
    expect(fieldVisible(p, 'member.nid')).toBe(false);
    expect(can(p, 'loans', 'approve')).toBe(false);
  });
});

describe('savings interest', () => {
  it('average daily balance and interest', () => {
    const adb = averageDailyBalance(100000, [{ date: '2026-01-16', delta: 100000 }], '2026-01-01', '2026-01-31');
    expect(adb).toBe(150000);
    expect(savingsInterest(adb, 600, 30)).toBe(740);
  });
});
