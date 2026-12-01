/**
 * Permission engine. Nothing about roles is hard-coded: a Role is data (permissions + scope + limits),
 * users hold one or more roles, and every menu / screen / button / report derives from the resolved set.
 */
export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'print', 'export'] as const;
export type Action = (typeof ACTIONS)[number];

export interface ModuleDef {
  key: string;
  group: string;
  label: string;
  label_bn: string;
  actions: readonly Action[];
}

const ALL = ACTIONS;
const CRUD: Action[] = ['view', 'create', 'edit', 'delete', 'print', 'export'];
const VIEWX: Action[] = ['view', 'print', 'export'];

export const MODULES: ModuleDef[] = [
  { key: 'dashboard', group: 'home', label: 'Dashboard', label_bn: 'ড্যাশবোর্ড', actions: ['view'] },
  { key: 'members', group: 'field', label: 'Members', label_bn: 'সদস্য', actions: CRUD },
  { key: 'samity', group: 'field', label: 'Samity / Groups', label_bn: 'সমিতি', actions: CRUD },
  { key: 'loans', group: 'field', label: 'Loans', label_bn: 'ঋণ', actions: ALL },
  { key: 'loan_products', group: 'field', label: 'Loan Products', label_bn: 'ঋণ পণ্য', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'savings', group: 'field', label: 'Savings', label_bn: 'সঞ্চয়', actions: ALL },
  { key: 'collection', group: 'field', label: 'Collection', label_bn: 'আদায়', actions: ['view', 'create', 'edit', 'print'] },
  { key: 'day_close', group: 'field', label: 'Day Close', label_bn: 'দিন সমাপনী', actions: ['view', 'create', 'approve'] },
  { key: 'accounts', group: 'finance', label: 'Accounts & Ledger', label_bn: 'হিসাব', actions: ALL },
  { key: 'assets', group: 'finance', label: 'Fixed Assets', label_bn: 'স্থায়ী সম্পদ', actions: CRUD },
  { key: 'period_close', group: 'finance', label: 'Period Close', label_bn: 'পিরিয়ড বন্ধ', actions: ['view', 'approve'] },
  { key: 'grants', group: 'ngo', label: 'Grants & Projects', label_bn: 'অনুদান ও প্রকল্প', actions: ALL },
  { key: 'hr', group: 'hr', label: 'Staff & HR', label_bn: 'কর্মী', actions: CRUD },
  { key: 'attendance', group: 'hr', label: 'Attendance & Leave', label_bn: 'হাজিরা ও ছুটি', actions: ['view', 'create', 'approve'] },
  { key: 'payroll', group: 'hr', label: 'Payroll', label_bn: 'বেতন', actions: ['view', 'create', 'approve', 'print', 'export'] },
  { key: 'reports', group: 'reports', label: 'Reports', label_bn: 'রিপোর্ট', actions: VIEWX },
  { key: 'reports_finance', group: 'reports', label: 'Financial Reports', label_bn: 'আর্থিক রিপোর্ট', actions: VIEWX },
  { key: 'reports_donor', group: 'reports', label: 'Donor Reports', label_bn: 'দাতা রিপোর্ট', actions: VIEWX },
  { key: 'users', group: 'admin', label: 'Users', label_bn: 'ব্যবহারকারী', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'roles', group: 'admin', label: 'Roles & Permissions', label_bn: 'ভূমিকা ও অনুমতি', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'org', group: 'admin', label: 'Organization Structure', label_bn: 'সাংগঠনিক কাঠামো', actions: ['view', 'create', 'edit', 'delete'] },
  { key: 'settings', group: 'admin', label: 'Settings', label_bn: 'সেটিংস', actions: ['view', 'edit'] },
  { key: 'audit', group: 'admin', label: 'Audit Log', label_bn: 'অডিট লগ', actions: ['view', 'export'] },
  { key: 'sync', group: 'admin', label: 'Sync Center', label_bn: 'সিঙ্ক সেন্টার', actions: ['view', 'edit'] },
  { key: 'backup', group: 'admin', label: 'Backup & Restore', label_bn: 'ব্যাকআপ', actions: ['view', 'create', 'approve'] },
  { key: 'import', group: 'admin', label: 'Data Import', label_bn: 'ডাটা ইমপোর্ট', actions: ['view', 'create'] },
  { key: 'documents', group: 'admin', label: 'Documents', label_bn: 'ডকুমেন্ট', actions: ['view', 'create', 'delete'] },
];

export const SENSITIVE_FIELDS = [
  { key: 'member.nid', label: 'Member NID', label_bn: 'সদস্যের এনআইডি' },
  { key: 'member.mobile', label: 'Member mobile', label_bn: 'সদস্যের মোবাইল' },
  { key: 'member.income', label: 'Member income', label_bn: 'সদস্যের আয়' },
  { key: 'staff.salary', label: 'Staff salary', label_bn: 'কর্মীর বেতন' },
  { key: 'staff.nid', label: 'Staff NID', label_bn: 'কর্মীর এনআইডি' },
] as const;

export type Permission = `${string}.${Action}`;
export type Scope = 'samity' | 'branch' | 'area' | 'zone' | 'all';
export const SCOPES: Scope[] = ['samity', 'branch', 'area', 'zone', 'all'];
export const SCOPE_RANK: Record<Scope, number> = { samity: 0, branch: 1, area: 2, zone: 3, all: 4 };

export interface RoleLike {
  code: string;
  permissions: string[];
  hidden_fields: string[];
  scope: Scope;
  approval_limit: number;
}

export interface ResolvedPermissions {
  set: ReadonlySet<string>;
  scope: Scope;
  approvalLimit: number;
  hiddenFields: ReadonlySet<string>;
  isSuperAdmin: boolean;
  roleCodes: string[];
}

export const SUPER_ADMIN = 'super_admin';
export const allPermissions = (): string[] => MODULES.flatMap((m) => m.actions.map((a) => `${m.key}.${a}`));

/** Combine roles: union of permissions, widest scope, highest limit, a field hidden only if ALL roles hide it. */
export function resolvePermissions(roles: readonly RoleLike[]): ResolvedPermissions {
  const isSuperAdmin = roles.some((r) => r.code === SUPER_ADMIN);
  const set = new Set<string>(isSuperAdmin ? allPermissions() : roles.flatMap((r) => r.permissions));
  let scope: Scope = 'samity';
  for (const r of roles) if (SCOPE_RANK[r.scope] > SCOPE_RANK[scope]) scope = r.scope;
  if (isSuperAdmin) scope = 'all';
  const hidden = isSuperAdmin
    ? new Set<string>()
    : new Set(SENSITIVE_FIELDS.map((f) => f.key).filter((f) => roles.length > 0 && roles.every((r) => r.hidden_fields.includes(f))));
  return {
    set,
    scope,
    approvalLimit: isSuperAdmin ? Number.MAX_SAFE_INTEGER : Math.max(0, ...roles.map((r) => r.approval_limit)),
    hiddenFields: hidden,
    isSuperAdmin,
    roleCodes: roles.map((r) => r.code),
  };
}

export function can(p: ResolvedPermissions | null | undefined, module: string, action: Action = 'view'): boolean {
  return !!p && (p.isSuperAdmin || p.set.has(`${module}.${action}`));
}

export function fieldVisible(p: ResolvedPermissions | null | undefined, field: string): boolean {
  return !!p && !p.hiddenFields.has(field);
}

export class PermissionError extends Error {
  constructor(public readonly permission: string) {
    super(`You do not have permission: ${permission}`);
    this.name = 'PermissionError';
  }
}

// ------------- Navigation derived from permissions -------------
export interface NavItem {
  key: string;
  path: string;
  module: string;
  label: string;
  label_bn: string;
  icon: string;
  group: string;
  mobile?: number; // priority in mobile bottom nav (lower = higher priority)
}

export const NAV: NavItem[] = [
  { key: 'dashboard', path: '/', module: 'dashboard', label: 'Dashboard', label_bn: 'ড্যাশবোর্ড', icon: 'Home', group: 'home', mobile: 1 },
  { key: 'approvals', path: '/approvals', module: 'loans', label: 'Approval Inbox', label_bn: 'অনুমোদন ইনবক্স', icon: 'TaskListSquareLtr', group: 'home', mobile: 3 },
  { key: 'collection', path: '/collection', module: 'collection', label: 'Collection Sheet', label_bn: 'আদায় শিট', icon: 'Wallet', group: 'field', mobile: 2 },
  { key: 'members', path: '/members', module: 'members', label: 'Members', label_bn: 'সদস্য', icon: 'People', group: 'field', mobile: 4 },
  { key: 'samity', path: '/samity', module: 'samity', label: 'Samity', label_bn: 'সমিতি', icon: 'PeopleCommunity', group: 'field' },
  { key: 'loans', path: '/loans', module: 'loans', label: 'Loans', label_bn: 'ঋণ', icon: 'Money', group: 'field', mobile: 5 },
  { key: 'savings', path: '/savings', module: 'savings', label: 'Savings', label_bn: 'সঞ্চয়', icon: 'Savings', group: 'field' },
  { key: 'day-close', path: '/day-close', module: 'day_close', label: 'Day Close', label_bn: 'দিন সমাপনী', icon: 'CalendarCheckmark', group: 'field' },
  { key: 'products', path: '/products', module: 'loan_products', label: 'Products', label_bn: 'পণ্যসমূহ', icon: 'Box', group: 'field' },
  { key: 'vouchers', path: '/accounts/vouchers', module: 'accounts', label: 'Vouchers', label_bn: 'ভাউচার', icon: 'ReceiptMoney', group: 'finance' },
  { key: 'ledger', path: '/accounts/ledger', module: 'accounts', label: 'Ledger & Books', label_bn: 'লেজার ও বই', icon: 'BookOpen', group: 'finance' },
  { key: 'coa', path: '/accounts/chart', module: 'accounts', label: 'Chart of Accounts', label_bn: 'হিসাব তালিকা', icon: 'TextBulletListTree', group: 'finance' },
  { key: 'bank-recon', path: '/accounts/reconciliation', module: 'accounts', label: 'Bank Reconciliation', label_bn: 'ব্যাংক সমন্বয়', icon: 'BuildingBank', group: 'finance' },
  { key: 'assets', path: '/accounts/assets', module: 'assets', label: 'Fixed Assets', label_bn: 'স্থায়ী সম্পদ', icon: 'VehicleCar', group: 'finance' },
  { key: 'periods', path: '/accounts/periods', module: 'period_close', label: 'Period Close', label_bn: 'পিরিয়ড বন্ধ', icon: 'LockClosed', group: 'finance' },
  { key: 'projects', path: '/grants', module: 'grants', label: 'Projects & Grants', label_bn: 'প্রকল্প ও অনুদান', icon: 'Handshake', group: 'ngo' },
  { key: 'donors', path: '/grants/donors', module: 'grants', label: 'Donors', label_bn: 'দাতা সংস্থা', icon: 'Globe', group: 'ngo' },
  { key: 'staff', path: '/hr/staff', module: 'hr', label: 'Staff', label_bn: 'কর্মী', icon: 'PersonBoard', group: 'hr' },
  { key: 'attendance', path: '/hr/attendance', module: 'attendance', label: 'Attendance & Leave', label_bn: 'হাজিরা ও ছুটি', icon: 'CalendarPerson', group: 'hr' },
  { key: 'payroll', path: '/hr/payroll', module: 'payroll', label: 'Payroll', label_bn: 'বেতন', icon: 'Payment', group: 'hr' },
  { key: 'reports', path: '/reports', module: 'reports', label: 'Report Center', label_bn: 'রিপোর্ট সেন্টার', icon: 'DocumentData', group: 'reports', mobile: 6 },
  { key: 'notifications', path: '/notifications', module: 'dashboard', label: 'Notifications', label_bn: 'নোটিফিকেশন', icon: 'Alert', group: 'reports' },
  { key: 'users', path: '/admin/users', module: 'users', label: 'Users', label_bn: 'ব্যবহারকারী', icon: 'PersonKey', group: 'admin' },
  { key: 'roles', path: '/admin/roles', module: 'roles', label: 'Role Builder', label_bn: 'রোল বিল্ডার', icon: 'ShieldKeyhole', group: 'admin' },
  { key: 'org', path: '/admin/org', module: 'org', label: 'Organization', label_bn: 'সংগঠন', icon: 'Organization', group: 'admin' },
  { key: 'audit', path: '/admin/audit', module: 'audit', label: 'Audit Log', label_bn: 'অডিট লগ', icon: 'History', group: 'admin' },
  { key: 'sync', path: '/admin/sync', module: 'sync', label: 'Sync Center', label_bn: 'সিঙ্ক সেন্টার', icon: 'ArrowSync', group: 'admin' },
  { key: 'import', path: '/admin/import', module: 'import', label: 'Import Data', label_bn: 'ডাটা ইমপোর্ট', icon: 'ArrowImport', group: 'admin' },
  { key: 'settings', path: '/settings', module: 'settings', label: 'Settings', label_bn: 'সেটিংস', icon: 'Settings', group: 'admin' },
];

export const NAV_GROUPS: Record<string, { label: string; label_bn: string }> = {
  home: { label: 'Home', label_bn: 'হোম' },
  field: { label: 'Field Operations', label_bn: 'মাঠ কার্যক্রম' },
  finance: { label: 'Accounts', label_bn: 'হিসাব' },
  ngo: { label: 'Grants & Projects', label_bn: 'অনুদান ও প্রকল্প' },
  hr: { label: 'HR & Payroll', label_bn: 'মানবসম্পদ ও বেতন' },
  reports: { label: 'Insights', label_bn: 'রিপোর্ট' },
  admin: { label: 'Administration', label_bn: 'প্রশাসন' },
};

export function navFor(p: ResolvedPermissions | null): NavItem[] {
  return NAV.filter((n) => {
    if (n.key === 'approvals') return can(p, 'loans', 'approve') || can(p, 'savings', 'approve');
    if (n.key === 'notifications') return !!p;
    return can(p, n.module, 'view');
  });
}

export function mobileNavFor(p: ResolvedPermissions | null, max = 5): NavItem[] {
  const items = navFor(p).filter((n) => n.mobile !== undefined).sort((a, b) => a.mobile! - b.mobile!);
  return items.slice(0, max - 1); // last slot reserved for "More"
}

// ------------- Setup templates -------------
const p = (module: string, actions: readonly Action[]) => actions.map((a) => `${module}.${a}`);
export interface RoleTemplate {
  code: string;
  name: string;
  name_bn: string;
  description: string;
  scope: Scope;
  approval_limit_taka: number;
  permissions: string[];
  hidden_fields: string[];
  color: string;
}

const FIELD_OFFICER: RoleTemplate = {
  code: 'field_officer', name: 'Field Officer', name_bn: 'মাঠ কর্মকর্তা', scope: 'samity', approval_limit_taka: 0, color: '#2F8F83',
  description: 'Runs samity meetings, admits members, collects installments and savings.',
  permissions: [...p('dashboard', ['view']), ...p('members', ['view', 'create', 'edit', 'print']), ...p('samity', ['view', 'print']),
    ...p('loans', ['view', 'create', 'print']), ...p('savings', ['view', 'create', 'print']), ...p('collection', ['view', 'create', 'edit', 'print']),
    ...p('day_close', ['view', 'create']), ...p('reports', ['view', 'print']), ...p('documents', ['view', 'create']), ...p('sync', ['view', 'edit'])],
  hidden_fields: ['staff.salary', 'staff.nid'],
};
const BRANCH_MANAGER: RoleTemplate = {
  code: 'branch_manager', name: 'Branch Manager', name_bn: 'শাখা ব্যবস্থাপক', scope: 'branch', approval_limit_taka: 50000, color: '#0B7A83',
  description: 'Supervises the branch, verifies and approves loans within the limit, verifies day close.',
  permissions: [...FIELD_OFFICER.permissions, ...p('members', ['delete', 'export']), ...p('samity', ['create', 'edit', 'export']),
    ...p('loans', ['edit', 'approve', 'export']), ...p('savings', ['edit', 'approve', 'export']), ...p('day_close', ['approve']),
    ...p('loan_products', ['view']), ...p('accounts', ['view', 'print']), ...p('reports', ['export']), ...p('reports_finance', ['view', 'print']),
    ...p('hr', ['view']), ...p('attendance', ['view', 'create', 'approve']), ...p('audit', ['view'])],
  hidden_fields: ['staff.nid'],
};
const AREA_MANAGER: RoleTemplate = {
  code: 'area_manager', name: 'Area Manager', name_bn: 'এরিয়া ম্যানেজার', scope: 'area', approval_limit_taka: 200000, color: '#C6A15B',
  description: 'Oversees several branches, approves larger loans and write-offs, monitors PAR.',
  permissions: [...BRANCH_MANAGER.permissions, ...p('reports_finance', ['export']), ...p('payroll', ['view']), ...p('hr', ['print', 'export'])],
  hidden_fields: [],
};
const ACCOUNTANT: RoleTemplate = {
  code: 'accountant', name: 'Accountant', name_bn: 'হিসাবরক্ষক', scope: 'branch', approval_limit_taka: 0, color: '#8C6A2E',
  description: 'Maintains vouchers, cash & bank books, reconciliation and financial statements.',
  permissions: [...p('dashboard', ['view']), ...p('accounts', ACTIONS), ...p('assets', CRUD), ...p('reports', VIEWX), ...p('reports_finance', VIEWX),
    ...p('loans', ['view', 'print']), ...p('savings', ['view', 'print']), ...p('members', ['view']), ...p('payroll', ['view', 'create', 'print', 'export']),
    ...p('grants', ['view', 'create', 'edit', 'print', 'export']), ...p('documents', ['view', 'create'])],
  hidden_fields: ['member.nid', 'member.income'],
};
const HO_ADMIN: RoleTemplate = {
  code: 'ho_admin', name: 'Head Office Admin', name_bn: 'প্রধান কার্যালয় অ্যাডমিন', scope: 'all', approval_limit_taka: 1000000, color: '#075B62',
  description: 'Head office operations – products, users, structure, all-branch reporting, grants and payroll.',
  permissions: Array.from(new Set([...AREA_MANAGER.permissions, ...ACCOUNTANT.permissions, ...p('loan_products', ['view', 'create', 'edit', 'delete']),
    ...p('grants', ACTIONS), ...p('hr', CRUD), ...p('payroll', ['view', 'create', 'approve', 'print', 'export']), ...p('reports_donor', VIEWX),
    ...p('users', ['view', 'create', 'edit']), ...p('org', ['view', 'create', 'edit']), ...p('settings', ['view', 'edit']), ...p('audit', ['view', 'export']),
    ...p('backup', ['view', 'create']), ...p('import', ['view', 'create']), ...p('period_close', ['view', 'approve']), ...p('roles', ['view'])])),
  hidden_fields: [],
};
const AUDITOR: RoleTemplate = {
  code: 'auditor', name: 'Auditor / Donor Viewer', name_bn: 'নিরীক্ষক / দাতা দর্শক', scope: 'all', approval_limit_taka: 0, color: '#6B7280',
  description: 'Read-only access to portfolio, accounts, donor reports and the audit trail.',
  permissions: [...p('dashboard', ['view']), ...p('members', ['view']), ...p('samity', ['view']), ...p('loans', ['view', 'print', 'export']),
    ...p('savings', ['view', 'print']), ...p('accounts', ['view', 'print', 'export']), ...p('assets', ['view']), ...p('grants', ['view', 'print', 'export']),
    ...p('reports', VIEWX), ...p('reports_finance', VIEWX), ...p('reports_donor', VIEWX), ...p('audit', ['view', 'export'])],
  hidden_fields: ['member.nid', 'member.mobile', 'member.income', 'staff.salary', 'staff.nid'],
};
const ADMIN_SMALL: RoleTemplate = { ...HO_ADMIN, code: 'admin', name: 'Administrator', name_bn: 'অ্যাডমিনিস্ট্রেটর', description: 'Full operational control of a small organization.' };
const MANAGER_SMALL: RoleTemplate = { ...BRANCH_MANAGER, code: 'manager', name: 'Manager', name_bn: 'ব্যবস্থাপক', scope: 'all', permissions: [...BRANCH_MANAGER.permissions, ...ACCOUNTANT.permissions], approval_limit_taka: 100000 };

export const SUPER_ADMIN_TEMPLATE: RoleTemplate = {
  code: SUPER_ADMIN, name: 'Super Admin', name_bn: 'সুপার অ্যাডমিন', scope: 'all', approval_limit_taka: 0, color: '#252525',
  description: 'Owner / system administrator. Always has every permission; cannot be restricted.', permissions: allPermissions(), hidden_fields: [],
};

export type TemplateKey = 'small' | 'medium' | 'large';
export const SETUP_TEMPLATES: Record<TemplateKey, { name: string; name_bn: string; description: string; levels: string[]; roles: RoleTemplate[]; chain: [string, number][] }> = {
  small: {
    name: 'Small NGO', name_bn: 'ছোট এনজিও', description: 'Single office with branches. Admin, Manager, Field Officer.',
    levels: ['Head Office', 'Branch', 'Samity'], roles: [SUPER_ADMIN_TEMPLATE, ADMIN_SMALL, MANAGER_SMALL, FIELD_OFFICER],
    chain: [['manager', 100000], ['admin', 100000000]],
  },
  medium: {
    name: 'Medium MFI', name_bn: 'মাঝারি এমএফআই', description: 'Adds Accountant and Area Manager with area-level supervision.',
    levels: ['Head Office', 'Area', 'Branch', 'Samity'], roles: [SUPER_ADMIN_TEMPLATE, HO_ADMIN, AREA_MANAGER, BRANCH_MANAGER, ACCOUNTANT, FIELD_OFFICER],
    chain: [['branch_manager', 50000], ['area_manager', 200000], ['ho_admin', 100000000]],
  },
  large: {
    name: 'Large MFI / NGO', name_bn: 'বড় এমএফআই / এনজিও', description: 'Full structure with zones, auditors, donor viewers and head-office roles.',
    levels: ['Head Office', 'Zone', 'Area', 'Branch', 'Samity'],
    roles: [SUPER_ADMIN_TEMPLATE, HO_ADMIN, AREA_MANAGER, BRANCH_MANAGER, ACCOUNTANT, FIELD_OFFICER, AUDITOR],
    chain: [['branch_manager', 50000], ['area_manager', 200000], ['ho_admin', 100000000]],
  },
};
