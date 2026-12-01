/**
 * Portable schema definition. One declaration drives:
 *  - SQL DDL for migrations (see migrations.ts)
 *  - strongly-typed Kysely table interfaces (type-level parsing below)
 * Column spec grammar:  <type>[!][=default]   type ∈ text|int|real ;  "!" = NOT NULL ; "=x" = DEFAULT x
 * Money columns are integer paisa ("int"). Dates are ISO "YYYY-MM-DD" text, timestamps ISO-8601 text.
 */
import type { Generated } from 'kysely';

type BaseType<T extends string> = T extends 'text' ? string : T extends 'int' ? number : T extends 'real' ? number : never;
type Col<S extends string> = S extends `${infer B}!=${string}`
  ? Generated<BaseType<B>>
  : S extends `${infer B}=${string}`
    ? Generated<BaseType<B> | null>
    : S extends `${infer B}!`
      ? BaseType<B>
      : BaseType<S> | null;

/** Columns on every table – sync-ready metadata. */
export const baseColumns = {
  id: 'text!',
  created_at: 'text!',
  updated_at: 'text!',
  created_by: 'text',
  updated_by: 'text',
  deleted_at: 'text',
  version: 'int!=1',
  device_id: 'text',
} as const;

export const tables = {
  settings: { key: 'text!', value: 'text!' },
  org_levels: { name: 'text!', name_bn: 'text', depth: 'int!' },
  org_units: {
    level_id: 'text!', parent_id: 'text', code: 'text!', name: 'text!', name_bn: 'text', district: 'text',
    upazila: 'text', address: 'text', phone: 'text', opened_on: 'text', is_active: 'int!=1',
  },
  samities: {
    branch_id: 'text!', code: 'text!', name: 'text!', name_bn: 'text', village: 'text', union_name: 'text', upazila: 'text',
    district: 'text', meeting_day: 'int!', meeting_place: 'text', meeting_time: 'text', field_officer_id: 'text',
    leader_member_id: 'text', status: "text!='active'", formed_on: 'text', route_order: 'int!=0', kind: "text!='female'",
  },
  members: {
    member_no: 'text!', samity_id: 'text!', branch_id: 'text!', name: 'text!', name_bn: 'text', guardian_name: 'text',
    guardian_relation: 'text', mother_name: 'text', gender: "text!='F'", dob: 'text', nid: 'text', mobile: 'text',
    division: 'text', district: 'text', upazila: 'text', union_name: 'text', village: 'text', address: 'text', occupation: 'text',
    monthly_income: 'int', household_size: 'int', earning_members: 'int', house_type: 'text', land_decimal: 'int',
    nominee_name: 'text', nominee_relation: 'text', nominee_nid: 'text', nominee_mobile: 'text', photo: 'text',
    status: "text!='active'", admitted_on: 'text!', dropout_on: 'text', dropout_reason: 'text', education: 'text',
    marital_status: 'text', religion: 'text',
  },
  member_status_history: { member_id: 'text!', from_status: 'text', to_status: 'text!', note: 'text', at: 'text!' },
  member_transfers: { member_id: 'text!', from_samity_id: 'text!', to_samity_id: 'text!', transfer_date: 'text!', reason: 'text' },
  documents: {
    entity_type: 'text!', entity_id: 'text!', name: 'text!', doc_type: 'text', mime: 'text!', size: 'int!', data: 'text!',
  },
  roles: {
    code: 'text!', name: 'text!', name_bn: 'text', description: 'text', scope: "text!='branch'", approval_limit: 'int!=0',
    is_system: 'int!=0', permissions: "text!='[]'", hidden_fields: "text!='[]'", color: 'text', sort: 'int!=0',
  },
  users: {
    username: 'text!', password_hash: 'text!', full_name: 'text!', full_name_bn: 'text', post: 'text', photo: 'text',
    org_unit_id: 'text', staff_id: 'text', pin_hash: 'text', failed_attempts: 'int!=0', locked_until: 'text',
    is_active: 'int!=1', last_login_at: 'text', must_change_password: 'int!=0', email: 'text', mobile: 'text',
  },
  user_roles: { user_id: 'text!', role_id: 'text!' },
  approval_rules: { entity: 'text!', step: 'int!', role_id: 'text!', max_amount: 'int!', label: 'text' },
  holidays: { date: 'text!', name: 'text!', name_bn: 'text' },
  number_series: { key: 'text!', prefix: 'text!', next_value: 'int!=1', padding: 'int!=6' },

  loan_products: {
    code: 'text!', name: 'text!', name_bn: 'text', frequency: 'text!', interest_method: 'text!', rate_bp: 'int!',
    insurance_bp: 'int!=0', fee_bp: 'int!=0', grace_periods: 'int!=0', max_cycle: 'int!=10', min_amount: 'int!',
    max_amount: 'int!', installments: 'int!', compulsory_savings_bp: 'int!=0', is_active: 'int!=1', description: 'text',
    cycle_step_amount: 'int!=0',
  },
  loans: {
    loan_no: 'text!', member_id: 'text!', samity_id: 'text!', branch_id: 'text!', product_id: 'text!', cycle: 'int!=1',
    purpose: 'text', applied_amount: 'int!', approved_amount: 'int', principal: 'int!=0', interest_total: 'int!=0',
    installment_count: 'int!', installment_amount: 'int!=0', frequency: 'text!', interest_method: 'text!', rate_bp: 'int!',
    status: "text!='applied'", applied_on: 'text!', verified_on: 'text', approved_on: 'text', disbursed_on: 'text',
    first_due_on: 'text', maturity_on: 'text', closed_on: 'text', fund_id: 'text', officer_id: 'text',
    current_step: 'int!=0', required_steps: 'int!=1', insurance_amount: 'int!=0', fee_amount: 'int!=0',
    outstanding_principal: 'int!=0', outstanding_interest: 'int!=0', paid_principal: 'int!=0', paid_interest: 'int!=0',
    overdue_amount: 'int!=0', overdue_principal: 'int!=0', days_overdue: 'int!=0', advance_balance: 'int!=0',
    reject_reason: 'text', disburse_method: 'text', guarantor_name: 'text', business_type: 'text', write_off_on: 'text',
    write_off_amount: 'int!=0', rescheduled: 'int!=0', grace_periods: 'int!=0', next_due_on: 'text',
  },
  loan_schedule: {
    loan_id: 'text!', installment_no: 'int!', due_date: 'text!', principal_due: 'int!', interest_due: 'int!',
    total_due: 'int!', principal_paid: 'int!=0', interest_paid: 'int!=0', status: "text!='due'", paid_on: 'text',
  },
  workflow_events: {
    entity_type: 'text!', entity_id: 'text!', step: 'int!=0', action: 'text!', actor_id: 'text', actor_name: 'text',
    role_name: 'text', comment: 'text', at: 'text!',
  },
  loan_payments: {
    receipt_no: 'text!', loan_id: 'text!', member_id: 'text!', samity_id: 'text!', branch_id: 'text!', amount: 'int!',
    principal: 'int!=0', interest: 'int!=0', advance: 'int!=0', paid_on: 'text!', method: "text!='cash'", txn_ref: 'text',
    collector_id: 'text', gps_lat: 'real', gps_lng: 'real', photo: 'text', voucher_id: 'text', session_id: 'text',
    kind: "text!='installment'", reversed: 'int!=0', reversal_of: 'text',
  },
  savings_products: {
    code: 'text!', name: 'text!', name_bn: 'text', kind: 'text!', rate_bp: 'int!', min_balance: 'int!=0',
    withdraw_limit: 'int!=0', approval_above: 'int!=0', is_active: 'int!=1', min_deposit: 'int!=0',
  },
  savings_accounts: {
    account_no: 'text!', member_id: 'text!', product_id: 'text!', samity_id: 'text!', branch_id: 'text!',
    balance: 'int!=0', opened_on: 'text!', status: "text!='active'", last_interest_on: 'text', closed_on: 'text',
    weekly_amount: 'int!=0',
  },
  savings_txns: {
    receipt_no: 'text!', account_id: 'text!', member_id: 'text!', branch_id: 'text!', samity_id: 'text', type: 'text!',
    amount: 'int!', balance_after: 'int!=0', txn_date: 'text!', method: "text!='cash'", txn_ref: 'text', collector_id: 'text',
    voucher_id: 'text', status: "text!='posted'", note: 'text', session_id: 'text', approved_by: 'text',
  },
  collection_sessions: {
    branch_id: 'text!', officer_id: 'text!', session_date: 'text!', expected_cash: 'int!=0', collected_cash: 'int!=0',
    actual_cash: 'int', difference: 'int!=0', reason: 'text', status: "text!='open'", verified_by: 'text', verified_at: 'text',
    closed_at: 'text', denomination: 'text',
  },
  accounts: {
    code: 'text!', name: 'text!', name_bn: 'text', type: 'text!', parent_id: 'text', is_group: 'int!=0', is_cash: 'int!=0',
    is_bank: 'int!=0', system_key: 'text', is_active: 'int!=1',
  },
  funds: { code: 'text!', name: 'text!', name_bn: 'text', donor_id: 'text', is_default: 'int!=0' },
  vouchers: {
    voucher_no: 'text!', type: 'text!', voucher_date: 'text!', branch_id: 'text!', fund_id: 'text', narration: 'text',
    source: "text!='manual'", source_id: 'text', status: "text!='posted'", reversal_of: 'text', reversed_by: 'text',
    total: 'int!=0', method: 'text', txn_ref: 'text',
  },
  voucher_lines: {
    voucher_id: 'text!', account_id: 'text!', debit: 'int!=0', credit: 'int!=0', narration: 'text', branch_id: 'text!',
    fund_id: 'text', voucher_date: 'text!', reconciled_on: 'text', line_no: 'int!=0',
  },
  fixed_assets: {
    code: 'text!', name: 'text!', category: 'text!', account_id: 'text!', branch_id: 'text!', acquired_on: 'text!',
    cost: 'int!', salvage: 'int!=0', life_months: 'int!', accumulated_dep: 'int!=0', last_dep_on: 'text',
    status: "text!='active'", disposed_on: 'text', location: 'text',
  },
  periods: { period: 'text!', status: "text!='open'", closed_by: 'text', closed_at: 'text' },
  donors: { code: 'text!', name: 'text!', country: 'text', contact_person: 'text', email: 'text', phone: 'text', kind: 'text' },
  projects: {
    code: 'text!', name: 'text!', name_bn: 'text', donor_id: 'text!', fund_id: 'text', start_on: 'text!', end_on: 'text!',
    budget_total: 'int!=0', status: "text!='active'", description: 'text', districts: 'text', grant_received: 'int!=0',
    agreement_no: 'text', sector: 'text',
  },
  budget_lines: { project_id: 'text!', code: 'text!', name: 'text!', amount: 'int!', account_id: 'text' },
  project_expenses: {
    project_id: 'text!', budget_line_id: 'text!', expense_date: 'text!', amount: 'int!', description: 'text',
    voucher_id: 'text', branch_id: 'text',
  },
  beneficiaries: { project_id: 'text!', member_id: 'text!', enrolled_on: 'text!', category: 'text', status: "text!='active'" },
  project_activities: {
    project_id: 'text!', activity_date: 'text!', title: 'text!', description: 'text', location: 'text',
    participants_male: 'int!=0', participants_female: 'int!=0', photo: 'text',
  },
  indicators: { project_id: 'text!', name: 'text!', unit: 'text', baseline: 'int!=0', target: 'int!', achieved: 'int!=0' },
  staff: {
    staff_no: 'text!', name: 'text!', name_bn: 'text', designation: 'text!', org_unit_id: 'text!', user_id: 'text',
    joined_on: 'text!', mobile: 'text', nid: 'text', gender: 'text', basic_salary: 'int!=0', house_rent: 'int!=0',
    medical: 'int!=0', conveyance: 'int!=0', pf_bp: 'int!=1000', tax_bp: 'int!=0', status: "text!='active'", photo: 'text',
    bank_account: 'text', blood_group: 'text', address: 'text',
  },
  staff_postings: { staff_id: 'text!', org_unit_id: 'text!', from_date: 'text!', to_date: 'text', note: 'text' },
  attendance: { staff_id: 'text!', att_date: 'text!', status: 'text!', in_time: 'text', out_time: 'text' },
  leave_requests: {
    staff_id: 'text!', leave_type: 'text!', from_date: 'text!', to_date: 'text!', days: 'int!', reason: 'text',
    status: "text!='pending'", decided_by: 'text', decided_at: 'text',
  },
  staff_advances: { staff_id: 'text!', amount: 'int!', advance_date: 'text!', monthly_deduction: 'int!', balance: 'int!', note: 'text' },
  payroll_runs: {
    month: 'text!', status: "text!='draft'", total_gross: 'int!=0', total_deduction: 'int!=0', total_net: 'int!=0',
    voucher_id: 'text', posted_at: 'text', staff_count: 'int!=0',
  },
  payslips: {
    run_id: 'text!', staff_id: 'text!', basic: 'int!', house_rent: 'int!', medical: 'int!', conveyance: 'int!',
    incentive: 'int!=0', gross: 'int!', advance_deduction: 'int!=0', pf: 'int!=0', tax: 'int!=0', other_deduction: 'int!=0',
    net: 'int!', present_days: 'int!=0', absent_days: 'int!=0', org_unit_id: 'text',
  },
  audit_log: {
    seq: 'int!', at: 'text!', user_id: 'text', user_name: 'text', action: 'text!', entity: 'text!', entity_id: 'text',
    summary: 'text', old_value: 'text', new_value: 'text', prev_hash: 'text!', hash: 'text!',
  },
  notifications: {
    user_id: 'text', branch_id: 'text', permission: 'text', type: 'text!', title: 'text!', body: 'text', link: 'text',
    read_at: 'text', at: 'text!', severity: "text!='info'",
  },
  outbox: {
    seq: 'int!', entity: 'text!', entity_id: 'text!', op: 'text!', payload: 'text', at: 'text!',
    status: "text!='pending'", synced_at: 'text', attempts: 'int!=0', error: 'text',
  },
  saved_views: { user_id: 'text!', grid_key: 'text!', name: 'text!', state: 'text!' },
  report_presets: { user_id: 'text!', report_key: 'text!', name: 'text!', params: 'text!' },
} as const;

export const indexes: [table: keyof typeof tables, columns: string[], unique?: boolean][] = [
  ['settings', ['key'], true],
  ['org_units', ['parent_id']],
  ['samities', ['branch_id']],
  ['samities', ['field_officer_id']],
  ['members', ['samity_id']],
  ['members', ['branch_id']],
  ['members', ['member_no'], true],
  ['members', ['mobile']],
  ['members', ['nid']],
  ['users', ['username'], true],
  ['user_roles', ['user_id']],
  ['loans', ['member_id']],
  ['loans', ['branch_id', 'status']],
  ['loans', ['samity_id', 'status']],
  ['loans', ['loan_no'], true],
  ['loan_schedule', ['loan_id', 'installment_no']],
  ['loan_schedule', ['due_date']],
  ['loan_payments', ['loan_id']],
  ['loan_payments', ['paid_on', 'branch_id']],
  ['loan_payments', ['receipt_no']],
  ['savings_accounts', ['member_id']],
  ['savings_accounts', ['samity_id']],
  ['savings_txns', ['account_id']],
  ['savings_txns', ['txn_date', 'branch_id']],
  ['vouchers', ['voucher_date', 'branch_id']],
  ['vouchers', ['source', 'source_id']],
  ['voucher_lines', ['voucher_id']],
  ['voucher_lines', ['account_id', 'voucher_date']],
  ['workflow_events', ['entity_type', 'entity_id']],
  ['audit_log', ['seq'], true],
  ['audit_log', ['entity', 'entity_id']],
  ['outbox', ['status', 'seq']],
  ['notifications', ['user_id', 'read_at']],
  ['attendance', ['staff_id', 'att_date']],
  ['documents', ['entity_type', 'entity_id']],
  ['project_expenses', ['project_id']],
  ['beneficiaries', ['project_id']],
  ['collection_sessions', ['officer_id', 'session_date']],
  ['number_series', ['key'], true],
];

type Tables = typeof tables;
type Base = { [K in keyof typeof baseColumns]: Col<(typeof baseColumns)[K]> };
export type DB = { [T in keyof Tables]: Base & { [C in keyof Tables[T]]: Col<Tables[T][C] & string> } };
export type TableName = keyof DB;
export type Row<T extends TableName> = { [K in keyof DB[T]]: DB[T][K] extends Generated<infer U> ? U : DB[T][K] };
