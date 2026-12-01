/**
 * Deterministic demo dataset. Same seed + same "today" ⇒ identical data on every device.
 * Builds rows in memory and bulk-inserts them with multi-row INSERTs (fast on SQLite, Android bridge friendly).
 */
import type { DatabaseAdapter, SqlParam, Statement } from '@microflow/data';
import { baseColumns, tables } from '@microflow/data';
import { Ctx } from './context';
import { Rng, prng, uuid7 } from './ids';
import { addDays, addMonths, diffDays, endOfMonth, nextWeekday, startOfMonth, weekday } from './dates';
import { generateSchedule, type Frequency, type InterestMethod } from './loan-math';
import { percentOf } from './money';
import { SETUP_TEMPLATES, type RoleTemplate } from './permissions';
import { COA_TEMPLATE } from './coa';
import { SYS } from './services/ledger';
import { firstDueDate, refreshAllLoans } from './services/loans';
import { FEMALE_NAMES, FEMALE_SURNAMES, MALE_NAMES, OCCUPATIONS, PURPOSES, RELATIONS, STAFF_NAMES, VILLAGE_BASE, VILLAGE_PREFIX, VILLAGE_ROOT } from './seed-data';
import { unionsOf } from './geo';

type Row = Record<string, SqlParam | undefined>;
export type Progress = (p: { phase: string; pct: number }) => void;

const TABLES_IN_ORDER = Object.keys(tables) as (keyof typeof tables)[];

export async function wipeAll(adapter: DatabaseAdapter) {
  await adapter.batch(TABLES_IN_ORDER.map((t) => ({ sql: `DELETE FROM "${t}"`, params: [] })));
}

function defaultOf(spec: string): SqlParam {
  const m = /=(.*)$/.exec(spec);
  if (!m) return null;
  const v = m[1];
  if (v.startsWith("'")) return v.slice(1, -1);
  return Number(v);
}

class Bulk {
  private data = new Map<string, Row[]>();
  add(table: keyof typeof tables, row: Row) {
    let arr = this.data.get(table);
    if (!arr) this.data.set(table, (arr = []));
    arr.push(row);
    return row;
  }
  count() {
    let n = 0;
    for (const v of this.data.values()) n += v.length;
    return n;
  }
  statements(): Statement[] {
    const out: Statement[] = [];
    for (const [table, rows] of this.data) {
      const specs = { ...baseColumns, ...tables[table as keyof typeof tables] } as Record<string, string>;
      const cols = Object.keys(specs);
      const per = Math.max(1, Math.floor(900 / cols.length));
      for (let i = 0; i < rows.length; i += per) {
        const chunk = rows.slice(i, i + per);
        const params: SqlParam[] = [];
        for (const r of chunk) for (const c of cols) params.push(r[c] === undefined ? defaultOf(specs[c]) : (r[c] as SqlParam));
        out.push({ sql: `INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES ${chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',')}`, params });
      }
    }
    return out;
  }
}

export interface SeedOptions { seed?: number; passwordHash: string }

export async function seedDemo(ctx: Ctx, opts: SeedOptions, progress: Progress = () => {}) {
  const T = ctx.today();
  const rng = new Rng(prng(opts.seed ?? 20261130));
  const W = addDays(T, -305); // ledger window start (~10 months)
  const SIX = addDays(T, -182);
  let idc = 0;
  const baseMs = Date.parse(W + 'T00:00:00Z');
  const id = () => uuid7(baseMs + idc++ * 3, rng.next);
  const ts = (d: string, h = 9) => `${d}T${String(h).padStart(2, '0')}:${String(rng.int(0, 59)).padStart(2, '0')}:00.000Z`;
  const B = new Bulk();
  const meta = (d: string, by: string | null = null) => ({ id: id(), created_at: ts(d), updated_at: ts(d), created_by: by, updated_by: by, deleted_at: null, version: 1, device_id: 'seed' });
  const series = new Map<string, number>();
  const nextNo = (key: string) => {
    const v = (series.get(key) ?? 0) + 1;
    series.set(key, v);
    return v;
  };

  progress({ phase: 'Preparing database', pct: 2 });
  await wipeAll(ctx.env.adapter);

  // ---------- settings ----------
  const settings: Record<string, string> = {
    'org.name': 'Nobodoy Unnayan Foundation', 'org.name_bn': 'নবোদয় উন্নয়ন ফাউন্ডেশন', 'org.short': 'NUF', 'org.accent': '#0F6CBD', 'org.logo': '',
    'org.address': 'House 12, Road 7, Mohammadpur, Dhaka 1207', 'org.phone': '+880 2-9101234', 'org.email': 'info@nobodoy.org.bd', 'org.reg_no': 'NGOAB-2841', 'org.mra_license': 'MRA 00-12345-00678',
    'receipt.header': 'Microfinance Programme', 'receipt.footer': 'Thank you. Please keep this receipt. Helpline: 16XXX', 'demo.enabled': 'true', 'app.setup_done': 'true',
    'demo.tiles': JSON.stringify(['superadmin', 'hoadmin', 'area.tangail', 'bm.mirzapur', 'accountant', 'fo.mirzapur', 'auditor']), 'sync.online': 'true', 'loan.flat_rebate_bp': '10000',
    'sms.due_template': 'প্রিয় {name}, আপনার কিস্তি {amount} টাকা {date} তারিখে প্রদেয়। - {org}', 'sms.receipt_template': '{name}: {amount} টাকা জমা হয়েছে। রসিদ {receipt}। - {org}',
    'update.channel': 'stable', 'update.url': 'https://updates.example.org/microflow/', 'app.week_start': '6', 'backup.schedule': 'daily', 'backup.encrypt': 'false', 'sync.server.received': '18234',
  };
  for (const [key, value] of Object.entries(settings)) B.add('settings', { ...meta(W), key, value });

  // ---------- org structure ----------
  progress({ phase: 'Organization structure', pct: 5 });
  const levels = ['Head Office', 'Zone', 'Area', 'Branch'].map((name, depth) => B.add('org_levels', { ...meta(W), name, name_bn: ['প্রধান কার্যালয়', 'জোন', 'এরিয়া', 'শাখা'][depth], depth }));
  const unit = (level: number, parent: string | null, code: string, name: string, name_bn: string, district: string, upazila: string | null) =>
    B.add('org_units', { ...meta(W), level_id: levels[level].id as string, parent_id: parent, code, name, name_bn, district, upazila, address: upazila ? `${upazila}, ${district}` : district, phone: `+8809${rng.digits(9)}`, opened_on: addDays(W, -rng.int(800, 3000)), is_active: 1 });
  const ho = unit(0, null, 'HO', 'Head Office', 'প্রধান কার্যালয়', 'Dhaka', 'Mohammadpur');
  const zN = unit(1, ho.id as string, 'ZN', 'North Zone', 'উত্তর জোন', 'Bogura', null);
  const zC = unit(1, ho.id as string, 'ZC', 'Central Zone', 'মধ্য জোন', 'Tangail', null);
  const areas = {
    bogura: unit(2, zN.id as string, 'ABG', 'Bogura Area', 'বগুড়া এরিয়া', 'Bogura', null),
    rangpur: unit(2, zN.id as string, 'ARP', 'Rangpur Area', 'রংপুর এরিয়া', 'Rangpur', null),
    tangail: unit(2, zC.id as string, 'ATG', 'Tangail Area', 'টাঙ্গাইল এরিয়া', 'Tangail', null),
    mymensingh: unit(2, zC.id as string, 'AMY', 'Mymensingh Area', 'ময়মনসিংহ এরিয়া', 'Mymensingh', null),
  };
  const BR: [keyof typeof areas, string, string, string, string, string][] = [
    ['bogura', 'BGS', 'Bogura Sadar', 'বগুড়া সদর', 'Bogura', 'Bogura Sadar'], ['bogura', 'SRP', 'Sherpur', 'শেরপুর', 'Bogura', 'Sherpur'], ['bogura', 'SRJ', 'Sirajganj Sadar', 'সিরাজগঞ্জ সদর', 'Sirajganj', 'Sirajganj Sadar'],
    ['rangpur', 'RGS', 'Rangpur Sadar', 'রংপুর সদর', 'Rangpur', 'Rangpur Sadar'], ['rangpur', 'MTP', 'Mithapukur', 'মিঠাপুকুর', 'Rangpur', 'Mithapukur'], ['rangpur', 'PRG', 'Pirganj', 'পীরগঞ্জ', 'Rangpur', 'Pirganj'],
    ['tangail', 'TGS', 'Tangail Sadar', 'টাঙ্গাইল সদর', 'Tangail', 'Tangail Sadar'], ['tangail', 'MRZ', 'Mirzapur', 'মির্জাপুর', 'Tangail', 'Mirzapur'], ['tangail', 'KLK', 'Kaliakair', 'কালিয়াকৈর', 'Gazipur', 'Kaliakair'],
    ['mymensingh', 'TRS', 'Trishal', 'ত্রিশাল', 'Mymensingh', 'Trishal'], ['mymensingh', 'BLK', 'Bhaluka', 'ভালুকা', 'Mymensingh', 'Bhaluka'], ['mymensingh', 'JMS', 'Jamalpur Sadar', 'জামালপুর সদর', 'Jamalpur', 'Jamalpur Sadar'],
  ];
  const branches = BR.map(([a, code, name, bn, district, upazila]) => ({ row: unit(3, areas[a].id as string, code, `${name} Branch`, `${bn} শাখা`, district, upazila), code, area: a, district, upazila, short: name }));

  // ---------- roles & approval chain ----------
  const tpl = SETUP_TEMPLATES.large;
  const roles = new Map<string, Row>();
  tpl.roles.forEach((r: RoleTemplate, i) => roles.set(r.code, B.add('roles', { ...meta(W), code: r.code, name: r.name, name_bn: r.name_bn, description: r.description, scope: r.scope, approval_limit: r.approval_limit_taka * 100, is_system: 1, permissions: JSON.stringify(r.permissions), hidden_fields: JSON.stringify(r.hidden_fields), color: r.color, sort: i })));
  tpl.chain.forEach(([code, max], i) => B.add('approval_rules', { ...meta(W), entity: 'loan', step: i + 1, role_id: roles.get(code)!.id as string, max_amount: max * 100, label: roles.get(code)!.name as string }));

  // ---------- chart of accounts & funds ----------
  const acct = new Map<string, string>();
  const acctByCode = new Map<string, string>();
  for (const a of COA_TEMPLATE) {
    const r = B.add('accounts', { ...meta(W), code: a.code, name: a.name, name_bn: a.name_bn, type: a.type, parent_id: a.parent ? acctByCode.get(a.parent)! : null, is_group: a.group ? 1 : 0, is_cash: a.cash ? 1 : 0, is_bank: a.bank ? 1 : 0, system_key: a.key ?? null, is_active: 1 });
    acctByCode.set(a.code, r.id as string);
    if (a.key) acct.set(a.key, r.id as string);
  }
  const generalFund = B.add('funds', { ...meta(W), code: 'GEN', name: 'General Microfinance Fund', name_bn: 'সাধারণ ক্ষুদ্রঋণ তহবিল', donor_id: null, is_default: 1 });

  // ---------- products ----------
  const prodDefs: [string, string, string, Frequency, InterestMethod, number, number, number, number, number, number][] = [
    // code, name, bn, freq, method, rate_bp, installments, min tk, max tk, insurance bp, fee bp
    ['RMC', 'Rural Microcredit (Jagoron)', 'গ্রামীণ ক্ষুদ্রঋণ (জাগরণ)', 'weekly', 'declining', 2400, 46, 5000, 60000, 100, 100],
    ['ME', 'Micro-Enterprise Loan (Agrosor)', 'ক্ষুদ্র উদ্যোগ ঋণ (অগ্রসর)', 'weekly', 'declining', 2400, 46, 50000, 500000, 100, 100],
    ['AGR', 'Agriculture Loan (Krishi)', 'কৃষি ঋণ', 'monthly', 'flat', 1200, 12, 10000, 80000, 100, 50],
    ['UPP', 'Ultra-Poor Programme (Buniad)', 'অতিদরিদ্র কর্মসূচি (বুনিয়াদ)', 'weekly', 'declining', 2000, 46, 3000, 20000, 0, 0],
    ['EMG', 'Emergency / Disaster Loan', 'জরুরি / দুর্যোগ ঋণ', 'weekly', 'flat', 1000, 12, 1000, 10000, 0, 0],
    ['HSG', 'Housing & Sanitation Loan', 'গৃহায়ন ও স্যানিটেশন ঋণ', 'monthly', 'declining', 1800, 24, 20000, 150000, 100, 100],
  ];
  const products = new Map<string, Row>();
  for (const [code, name, bn, freq, method, rate, n, min, max, ins, fee] of prodDefs)
    products.set(code, B.add('loan_products', { ...meta(W), code, name, name_bn: bn, frequency: freq, interest_method: method, rate_bp: rate, insurance_bp: ins, fee_bp: fee, grace_periods: code === 'AGR' ? 1 : 0, max_cycle: 12, min_amount: min * 100, max_amount: max * 100, installments: n, compulsory_savings_bp: code === 'UPP' || code === 'EMG' ? 0 : 500, is_active: 1, description: `${name} – ${freq}, ${method === 'flat' ? 'flat' : 'declining balance'} ${rate / 100}% p.a.`, cycle_step_amount: 0 }));
  const sCompulsory = B.add('savings_products', { ...meta(W), code: 'GS', name: 'General Savings (Compulsory)', name_bn: 'সাধারণ সঞ্চয় (বাধ্যতামূলক)', kind: 'compulsory', rate_bp: 600, min_balance: 0, withdraw_limit: 0, approval_above: 1000000, min_deposit: 5000, is_active: 1 });
  const sVoluntary = B.add('savings_products', { ...meta(W), code: 'VS', name: 'Voluntary Savings (Shonchoy Plus)', name_bn: 'স্বেচ্ছা সঞ্চয় (সঞ্চয় প্লাস)', kind: 'voluntary', rate_bp: 500, min_balance: 10000, withdraw_limit: 5000000, approval_above: 500000, min_deposit: 2000, is_active: 1 });
  B.add('savings_products', { ...meta(W), code: 'DPS', name: 'Monthly Deposit Scheme (DPS)', name_bn: 'মাসিক সঞ্চয় স্কিম (ডিপিএস)', kind: 'term', rate_bp: 800, min_balance: 0, withdraw_limit: 0, approval_above: 0, min_deposit: 50000, is_active: 1 });

  // ---------- staff & users ----------
  progress({ phase: 'Staff and users', pct: 10 });
  let staffIdx = 0;
  const staffList: { row: Row; user: Row; unitId: string; branchCode?: string }[] = [];
  const mkStaff = (designation: string, unitId: string, roleCode: string, username: string, salaryTk: number, branchCode?: string) => {
    const [name, bn, gender] = STAFF_NAMES[staffIdx++ % STAFF_NAMES.length];
    const joined = addDays(W, -rng.int(200, 3200));
    const s = B.add('staff', { ...meta(W), staff_no: `EMP-${String(staffIdx).padStart(4, '0')}`, name, name_bn: bn, designation, org_unit_id: unitId, joined_on: joined, mobile: `+88017${rng.digits(8)}`, nid: rng.digits(10), gender, basic_salary: salaryTk * 100, house_rent: Math.round(salaryTk * 0.4) * 100, medical: 150000, conveyance: designation.includes('Field') ? 250000 : 100000, pf_bp: 1000, tax_bp: salaryTk > 40000 ? 500 : 0, status: 'active', bank_account: `0${rng.digits(12)}`, blood_group: rng.pick(['A+', 'B+', 'O+', 'AB+', 'O-']), address: null, photo: null });
    const u = B.add('users', { ...meta(W), username, password_hash: opts.passwordHash, full_name: name, full_name_bn: bn, post: designation, org_unit_id: unitId, staff_id: s.id as string, is_active: 1, must_change_password: 0, email: `${username.replace(/\./g, '_')}@nobodoy.org.bd`, mobile: s.mobile as string });
    s.user_id = u.id as string;
    B.add('user_roles', { ...meta(W), user_id: u.id as string, role_id: roles.get(roleCode)!.id as string });
    B.add('staff_postings', { ...meta(W), staff_id: s.id as string, org_unit_id: unitId, from_date: joined, to_date: null, note: 'Joining' });
    staffList.push({ row: s, user: u, unitId, branchCode });
    return { s, u };
  };
  const ed = mkStaff('Executive Director', ho.id as string, 'super_admin', 'superadmin', 120000);
  mkStaff('Head of Operations', ho.id as string, 'ho_admin', 'hoadmin', 85000);
  mkStaff('Senior Accounts Officer', ho.id as string, 'accountant', 'accountant.ho', 55000);
  mkStaff('Internal Auditor', ho.id as string, 'auditor', 'auditor', 60000);
  for (const [k, a] of Object.entries(areas)) mkStaff('Area Manager', a.id as string, 'area_manager', `area.${k}`, 52000);
  const bms = new Map<string, Row>();
  for (const b of branches) bms.set(b.code, mkStaff('Branch Manager', b.row.id as string, 'branch_manager', `bm.${b.short.toLowerCase().replace(/\s+sadar/, '').replace(/\s+/g, '')}`, 38000, b.code).u);
  const fos = new Map<string, Row[]>();
  for (const b of branches) {
    const n = b.code === 'MRZ' ? 1 : 2;
    const list: Row[] = [];
    for (let i = 0; i < n; i++) list.push(mkStaff('Field Officer (Credit)', b.row.id as string, 'field_officer', `fo.${b.short.toLowerCase().replace(/\s+sadar/, '').replace(/\s+/g, '')}${i ? i + 1 : ''}`, 22000, b.code).s);
    fos.set(b.code, list);
  }
  const mrz = branches.find((b) => b.code === 'MRZ')!;
  mkStaff('Branch Accountant', mrz.row.id as string, 'accountant', 'accountant', 28000, 'MRZ');
  const userOfStaff = (sid: string) => staffList.find((x) => x.row.id === sid)!.user;

  // ---------- samities ----------
  progress({ phase: 'Samities', pct: 14 });
  const samities: { row: Row; branch: (typeof branches)[number]; officer: Row; day: number; villages: string[] }[] = [];
  const villageName = () => `${rng.chance(0.4) ? rng.pick(VILLAGE_PREFIX) + ' ' : ''}${rng.pick(VILLAGE_BASE)}${rng.pick(VILLAGE_ROOT)}`;
  const SAMITY_NAMES = ['Shapla', 'Golap', 'Shefali', 'Rajanigandha', 'Bakul', 'Kamini', 'Jui', 'Hasnahena', 'Togor', 'Champa', 'Doyel', 'Moyna', 'Shalik', 'Kokil', 'Bulbul', 'Padma', 'Meghna', 'Jamuna', 'Surma', 'Karotoa', 'Ekota', 'Shonali', 'Agami', 'Prottasha', 'Alo', 'Notun Din', 'Shanti', 'Mukti', 'Udoy', 'Prova'];
  const SAMITY_BN: Record<string, string> = { Shapla: 'শাপলা', Golap: 'গোলাপ', Shefali: 'শেফালী', Rajanigandha: 'রজনীগন্ধা', Bakul: 'বকুল', Kamini: 'কামিনী', Jui: 'জুঁই', Hasnahena: 'হাস্নাহেনা', Togor: 'টগর', Champa: 'চাঁপা', Doyel: 'দোয়েল', Moyna: 'ময়না', Shalik: 'শালিক', Kokil: 'কোকিল', Bulbul: 'বুলবুল', Padma: 'পদ্মা', Meghna: 'মেঘনা', Jamuna: 'যমুনা', Surma: 'সুরমা', Karotoa: 'করতোয়া', Ekota: 'একতা', Shonali: 'সোনালী', Agami: 'আগামী', Prottasha: 'প্রত্যাশা', Alo: 'আলো', 'Notun Din': 'নতুন দিন', Shanti: 'শান্তি', Mukti: 'মুক্তি', Udoy: 'উদয়', Prova: 'প্রভা' };
  const DAYS = [6, 0, 1, 2, 3, 4];
  for (const b of branches) {
    const n = b.code === 'MRZ' ? 6 : 5;
    const officers = fos.get(b.code)!;
    for (let i = 0; i < n; i++) {
      const nm = SAMITY_NAMES[(samities.length * 7 + i) % SAMITY_NAMES.length];
      const v = villageName();
      const unions = unionsOf(b.district, b.upazila);
      const day = b.code === 'MRZ' ? DAYS[i] : DAYS[(i + branches.indexOf(b)) % 6];
      const s = B.add('samities', { ...meta(addDays(W, -rng.int(400, 2000))), branch_id: b.row.id as string, code: `${b.code}-SM${String(i + 1).padStart(3, '0')}`, name: `${nm} Mohila Samity`, name_bn: `${SAMITY_BN[nm] ?? nm} মহিলা সমিতি`, village: v, union_name: unions.length ? rng.pick(unions) : null, upazila: b.upazila, district: b.district, meeting_day: day, meeting_place: `${rng.pick(['Courtyard of', 'Primary school,', 'Community center,', 'Mosque compound,'])} ${v}`, meeting_time: `${rng.pick(['08', '09', '10', '11', '14', '15'])}:${rng.pick(['00', '30'])}`, field_officer_id: officers[i % officers.length].id as string, leader_member_id: null, status: 'active', formed_on: addDays(W, -rng.int(400, 2000)), route_order: i + 1, kind: 'female' });
      samities.push({ row: s, branch: b, officer: officers[i % officers.length], day, villages: [v, villageName(), villageName()] });
    }
  }

  // ---------- holidays ----------
  const year = Number(T.slice(0, 4));
  const holidays = new Set<string>();
  for (const y of [year - 1, year, year + 1]) {
    for (const [md, name, bn] of [['02-21', 'Shaheed Day & International Mother Language Day', 'শহীদ দিবস'], ['03-26', 'Independence Day', 'স্বাধীনতা দিবস'], ['04-14', 'Pohela Boishakh (Bangla New Year)', 'পহেলা বৈশাখ'], ['05-01', 'May Day', 'মে দিবস'], ['08-15', 'National Mourning Day', 'জাতীয় শোক দিবস'], ['12-16', 'Victory Day', 'বিজয় দিবস'], ['12-25', 'Christmas Day', 'বড়দিন']] as const) {
      const d = `${y}-${md}`;
      holidays.add(d);
      B.add('holidays', { ...meta(W), date: d, name, name_bn: bn });
    }
  }
  for (const [d, name] of [['2026-03-20', 'Eid-ul-Fitr'], ['2026-03-21', 'Eid-ul-Fitr'], ['2026-05-27', 'Eid-ul-Azha'], ['2026-05-28', 'Eid-ul-Azha'], ['2027-03-10', 'Eid-ul-Fitr'], ['2027-05-17', 'Eid-ul-Azha']] as const) {
    holidays.add(d);
    B.add('holidays', { ...meta(W), date: d, name: `${name} (tentative)`, name_bn: name === 'Eid-ul-Fitr' ? 'ঈদুল ফিতর' : 'ঈদুল আজহা' });
  }
  const isWorking = (d: string) => weekday(d) !== 5 && !holidays.has(d);
  const meetings = (day: number, from: string, to: string) => {
    const out: string[] = [];
    for (let d = nextWeekday(from, day); d < to; d = addDays(d, 7)) if (isWorking(d)) out.push(d);
    return out;
  };

  // ---------- ledger event collector ----------
  interface Ev { date: string; branch: string; type: 'RV' | 'PV' | 'JV' | 'CV'; narration: string; source: string; sourceId?: string | null; fund?: string | null; method?: string; lines: [string, number, number][] }
  const events: Ev[] = [];
  const ev = (e: Ev) => {
    events.push(e);
    return e;
  };
  const A = (k: string) => acct.get(k)!;
  const collAgg = new Map<string, { date: string; branch: string; samity: string; samityName: string; principal: number; interest: number; comp: number; vol: number; payIds: Row[]; savIds: Row[] }>();
  const agg = (date: string, s: (typeof samities)[number]) => {
    const k = `${s.row.id}|${date}`;
    let a = collAgg.get(k);
    if (!a) collAgg.set(k, (a = { date, branch: s.branch.row.id as string, samity: s.row.id as string, samityName: s.row.name as string, principal: 0, interest: 0, comp: 0, vol: 0, payIds: [], savIds: [] }));
    return a;
  };
  const receipt = (date: string, user: string) => `R${date.replace(/-/g, '').slice(2)}-${user.replace(/^fo\./, '').slice(0, 4).toUpperCase()}-${String(nextNo(`r.${user}.${date}`)).padStart(4, '0')}`;

  // ---------- members, savings, loans ----------
  progress({ phase: 'Members and loans', pct: 18 });
  const memberRows: { row: Row; s: (typeof samities)[number] }[] = [];
  const loanRows: Row[] = [];
  const memberNoSeq = new Map<string, number>();
  const accSeq = new Map<string, number>();
  const loanSeq = new Map<string, number>();
  const nid = () => (rng.chance(0.6) ? rng.digits(10) : rng.chance(0.5) ? `19${rng.int(60, 99)}${rng.digits(13)}` : rng.digits(13));
  const productPick = (cycle: number): string => rng.weighted([['RMC', 56], ['ME', cycle >= 3 ? 14 : 2], ['AGR', 11], ['UPP', cycle <= 2 ? 10 : 2], ['EMG', 5], ['HSG', 6]]);
  const amountFor = (code: string, cycle: number) => {
    const r = (lo: number, hi: number, step: number) => Math.round(rng.int(lo, hi) / step) * step;
    switch (code) {
      case 'RMC': return r(10000 + cycle * 3000, Math.min(60000, 18000 + cycle * 8000), 1000);
      case 'ME': return r(60000, cycle >= 4 ? 300000 : 150000, 5000);
      case 'AGR': return r(15000, 60000, 1000);
      case 'UPP': return r(4000, 15000, 500);
      case 'EMG': return r(2000, 10000, 500);
      default: return r(30000, 100000, 5000);
    }
  };
  let memberCount = 0;
  const pipelineCandidates: { m: Row; s: (typeof samities)[number]; cycle: number }[] = [];
  for (const s of samities) {
    const n = rng.int(23, 27);
    const bcode = s.branch.code;
    for (let i = 0; i < n; i++) {
      memberCount++;
      const [fn, fnBn] = rng.pick(FEMALE_NAMES);
      const [sn, snBn] = rng.pick(FEMALE_SURNAMES);
      const [gn] = rng.pick(MALE_NAMES);
      const tenureDays = rng.int(120, 1800);
      const admitted = addDays(T, -tenureDays);
      const dob = addDays(T, -rng.int(20 * 365, 55 * 365));
      const mno = (memberNoSeq.get(bcode) ?? 0) + 1;
      memberNoSeq.set(bcode, mno);
      const married = rng.chance(0.88);
      const m = B.add('members', { ...meta(admitted, userOfStaff(s.officer.id as string).id as string), member_no: `${bcode}-${String(mno).padStart(5, '0')}`, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, name: `${fn} ${sn}`, name_bn: `${fnBn} ${snBn}`,
        guardian_name: gn, guardian_relation: married ? 'husband' : 'father', mother_name: `${rng.pick(FEMALE_NAMES)[0]} Begum`, gender: 'F', dob, nid: nid(), mobile: `+8801${rng.pick(['3', '7', '8', '9', '6', '5', '4'])}${rng.digits(8)}`,
        division: null, district: s.branch.district, upazila: s.branch.upazila, union_name: s.row.union_name ?? null, village: rng.chance(0.75) ? s.villages[0] : rng.pick(s.villages), address: null, occupation: rng.weighted(OCCUPATIONS),
        monthly_income: rng.int(6, 30) * 100000, household_size: rng.int(3, 8), earning_members: rng.int(1, 3), house_type: rng.weighted([['Tin-shed', 60], ['Semi-pucca', 25], ['Mud', 12], ['Pucca', 3]]), land_decimal: rng.int(0, 80),
        nominee_name: married ? gn : rng.pick(MALE_NAMES)[0], nominee_relation: married ? 'Husband' : rng.pick(RELATIONS), nominee_nid: rng.digits(10), nominee_mobile: null, photo: null, status: 'active', admitted_on: admitted,
        education: rng.weighted([['Can sign only', 35], ['Primary', 35], ['SSC', 18], ['None', 8], ['HSC', 4]]), marital_status: married ? 'Married' : rng.pick(['Widow', 'Divorced', 'Unmarried']), religion: rng.weighted([['Islam', 88], ['Hinduism', 11], ['Christianity', 1]]) });
      B.add('member_status_history', { ...meta(admitted), member_id: m.id as string, from_status: null, to_status: 'active', note: 'Admitted', at: ts(admitted) });
      memberRows.push({ row: m, s });
      if (i === 0) s.row.leader_member_id = m.id as string;

      // compulsory savings account
      const accNo = (accSeq.get(bcode) ?? 0) + 1;
      accSeq.set(bcode, accNo);
      const weekly = rng.pick([5000, 5000, 10000, 10000, 20000]);
      const sa = B.add('savings_accounts', { ...meta(admitted), account_no: `${bcode}-S${String(accNo).padStart(6, '0')}`, member_id: m.id as string, product_id: sCompulsory.id as string, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, balance: 0, opened_on: admitted, status: 'active', weekly_amount: weekly, last_interest_on: null, closed_on: null });
      let compBal = 0;
      const coll = userOfStaff(s.officer.id as string);
      const addSav = (acc: Row, date: string, type: string, amount: number, kind: 'comp' | 'vol', note: string | null = null, viaMeeting = true) => {
        const bal = (kind === 'comp' ? (compBal += type === 'withdrawal' ? -amount : amount) : (volBal += type === 'withdrawal' ? -amount : amount));
        const r = B.add('savings_txns', { ...meta(date, coll.id as string), receipt_no: type === 'bf' ? `BF-${acc.account_no}` : receipt(date, coll.username as string), account_id: acc.id as string, member_id: m.id as string, branch_id: s.branch.row.id as string, samity_id: s.row.id as string, type: type === 'bf' ? 'deposit' : type, amount, balance_after: bal, txn_date: date, method: 'cash', txn_ref: null, collector_id: coll.id as string, voucher_id: null, status: 'posted', note, session_id: null, approved_by: null });
        if (viaMeeting && type === 'deposit') {
          const a = agg(date, s);
          if (kind === 'comp') a.comp += amount;
          else a.vol += amount;
          a.savIds.push(r);
        }
        return r;
      };
      let volBal = 0;
      // balance brought forward at window start, then weekly deposits
      const startSav = admitted > SIX ? admitted : SIX;
      if (admitted < SIX) {
        const weeksBefore = Math.floor(diffDays(SIX, admitted) / 7);
        const bf = Math.round((weekly * weeksBefore * rng.int(70, 95)) / 100 / 100) * 100;
        if (bf > 0) {
          const r = addSav(sa, SIX, 'bf', bf, 'comp', 'Balance brought forward', false);
          r.receipt_no = `BF-${sa.account_no}`;
          ev({ date: SIX, branch: s.branch.row.id as string, type: 'JV', narration: `Savings balance b/f ${sa.account_no}`, source: 'opening_balance', lines: [] }).lines.push([A(SYS.bank), bf, 0], [A(SYS.compulsorySavings), 0, bf]);
        }
      }
      for (const d of meetings(s.day, addDays(startSav, 1), T)) if (rng.chance(0.93)) addSav(sa, d, 'deposit', weekly, 'comp');
      sa.balance = compBal;
      // voluntary savings for ~28%
      if (rng.chance(0.28)) {
        const vno = (accSeq.get(bcode) ?? 0) + 1;
        accSeq.set(bcode, vno);
        const vopen = addDays(T, -rng.int(30, 170));
        const va = B.add('savings_accounts', { ...meta(vopen), account_no: `${bcode}-S${String(vno).padStart(6, '0')}`, member_id: m.id as string, product_id: sVoluntary.id as string, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, balance: 0, opened_on: vopen, status: 'active', weekly_amount: 0, last_interest_on: null, closed_on: null });
        for (const d of meetings(s.day, vopen, T)) if (rng.chance(0.35)) addSav(va, d, 'deposit', rng.pick([10000, 20000, 50000, 100000]), 'vol');
        if (volBal > 30000 && rng.chance(0.3)) {
          const wd = addDays(T, -rng.int(3, 25));
          if (isWorking(wd)) {
            const amt = Math.floor(volBal / 2 / 100) * 100;
            addSav(va, wd, 'withdrawal', amt, 'vol', 'Withdrawal at branch', false);
            ev({ date: wd, branch: s.branch.row.id as string, type: 'PV', narration: `Voluntary savings withdrawal ${va.account_no}`, source: 'savings_withdrawal', sourceId: va.id as string, lines: [[A(SYS.voluntarySavings), amt, 0], [A(SYS.cash), 0, amt]] });
          }
        }
        va.balance = volBal;
      }

      // previous closed cycles
      const prevCycles = Math.max(0, Math.min(6, Math.floor(tenureDays / 330) - (rng.chance(0.5) ? 1 : 0)));
      for (let c = 1; c <= prevCycles; c++) {
        const code = c === 1 ? 'RMC' : productPick(c);
        const amt = amountFor(code, c) * 100;
        const disb = addDays(admitted, (c - 1) * 330 + rng.int(14, 40));
        if (disb > addDays(W, -60)) break;
        const lno = (loanSeq.get(bcode) ?? 0) + 1;
        loanSeq.set(bcode, lno);
        const p = products.get(code)!;
        const interest = Math.round(amt * 0.12 / 100) * 100;
        loanRows.push(B.add('loans', { ...meta(disb), loan_no: `${bcode}-L${String(lno).padStart(6, '0')}`, member_id: m.id as string, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, product_id: p.id as string, cycle: c, purpose: rng.pick(PURPOSES[code]), applied_amount: amt, approved_amount: amt, principal: amt, interest_total: interest, installment_count: p.installments as number, installment_amount: Math.ceil((amt + interest) / (p.installments as number) / 100) * 100, frequency: p.frequency as string, interest_method: p.interest_method as string, rate_bp: p.rate_bp as number, status: 'closed', applied_on: addDays(disb, -10), verified_on: addDays(disb, -8), approved_on: addDays(disb, -5), disbursed_on: disb, first_due_on: addDays(disb, 7), maturity_on: addDays(disb, 320), closed_on: addDays(disb, 315 + rng.int(-20, 10)), fund_id: generalFund.id as string, officer_id: s.officer.id as string, current_step: 1, required_steps: 1, paid_principal: amt, paid_interest: interest, business_type: code, disburse_method: 'cash' }));
      }
      const cycle = prevCycles + 1;
      const hasLoan = rng.chance(admitted > addDays(T, -21) ? 0.2 : 0.7);
      if (!hasLoan) {
        if (admitted < addDays(T, -14)) pipelineCandidates.push({ m, s, cycle });
        continue;
      }
      // ---- active loan ----
      const code = productPick(cycle);
      const p = products.get(code)!;
      const amt = amountFor(code, cycle) * 100;
      const latest = addDays(T, -5);
      const earliest = maxD(addDays(admitted, 14), addDays(T, code === 'EMG' ? -120 : code === 'AGR' || code === 'HSG' ? -300 : -300));
      if (earliest >= latest) continue;
      let disb = nextWeekday(addDays(earliest, rng.int(0, Math.max(0, diffDays(latest, earliest)))), s.day);
      if (disb >= T) disb = addDays(disb, -7);
      while (!isWorking(disb)) disb = addDays(disb, -7);
      const freq = p.frequency as Frequency;
      const first = firstDueDate(disb, freq, p.grace_periods as number, s.day);
      const sched = generateSchedule({ principal: amt, rateBp: p.rate_bp as number, installments: p.installments as number, frequency: freq, method: p.interest_method as InterestMethod, firstDueDate: first, holidays });
      const lno = (loanSeq.get(bcode) ?? 0) + 1;
      loanSeq.set(bcode, lno);
      const fee = percentOf(amt, p.fee_bp as number);
      const ins = percentOf(amt, p.insurance_bp as number);
      const profile = rng.weighted([['good', 85], ['late', 8], ['chronic', 5], ['severe', 2]] as [string, number][]);
      const bm = bms.get(bcode)!;
      const loan = B.add('loans', { ...meta(addDays(disb, -9), coll.id as string), loan_no: `${bcode}-L${String(lno).padStart(6, '0')}`, member_id: m.id as string, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, product_id: p.id as string, cycle, purpose: rng.pick(PURPOSES[code]), business_type: (m.occupation as string) ?? null,
        applied_amount: amt, approved_amount: amt, principal: amt, interest_total: sched.reduce((x, r) => x + r.interest, 0), installment_count: sched.length, installment_amount: sched[0].total, frequency: freq, interest_method: p.interest_method as string, rate_bp: p.rate_bp as number,
        status: 'disbursed', applied_on: addDays(disb, -9), verified_on: addDays(disb, -7), approved_on: addDays(disb, -4), disbursed_on: disb, first_due_on: sched[0].dueDate, maturity_on: sched[sched.length - 1].dueDate, fund_id: generalFund.id as string, officer_id: s.officer.id as string,
        current_step: 1, required_steps: amt > 5000000 ? 2 : 1, insurance_amount: ins, fee_amount: fee, disburse_method: amt >= 10000000 ? 'bank' : 'cash', guarantor_name: gn, grace_periods: p.grace_periods as number });
      loanRows.push(loan);
      for (const [action, d, actor, step] of [['submitted', addDays(disb, -9), coll, 0], ['verified', addDays(disb, -7), bm, 0], ['approved', addDays(disb, -4), bm, 1], ['disbursed', disb, bm, 1]] as const)
        B.add('workflow_events', { ...meta(d), entity_type: 'loan', entity_id: loan.id as string, step, action, actor_id: actor.id as string, actor_name: actor.full_name as string, role_name: actor.post as string, comment: action === 'submitted' ? (loan.purpose as string) : null, at: ts(d, 11) });
      ev({ date: disb, branch: s.branch.row.id as string, type: 'PV', narration: `Loan disbursement ${loan.loan_no}`, source: 'loan_disbursement', sourceId: loan.id as string, fund: generalFund.id as string, method: loan.disburse_method as string, lines: [[A(SYS.loans), amt, 0], [A(loan.disburse_method === 'bank' ? SYS.bank : SYS.cash), 0, amt - fee - ins], [A(SYS.feeIncome), 0, fee], [A(SYS.insuranceFund), 0, ins]] });

      // repayment behaviour
      const dueBefore = sched.filter((r) => r.dueDate < T);
      let stopAt = Infinity;
      if (profile === 'chronic') stopAt = dueBefore.findIndex((r) => r.dueDate >= addDays(T, -rng.int(35, 85)));
      if (profile === 'severe') stopAt = dueBefore.findIndex((r) => r.dueDate >= addDays(T, -rng.int(100, 200)));
      if (stopAt === -1) stopAt = Infinity;
      let paidP = 0;
      let paidI = 0;
      let closed: string | null = null;
      sched.forEach((r, idx) => {
        let pp = 0, ip = 0, paidOn: string | null = null;
        if (r.dueDate < T) {
          let payDate = r.dueDate;
          let amount = r.total;
          if (profile === 'late' && rng.chance(0.3)) payDate = addDays(r.dueDate, 7);
          if (idx >= stopAt) {
            if (profile === 'severe') amount = 0;
            else amount = idx % 2 === 0 ? Math.round(r.total / 2 / 100) * 100 : 0;
          }
          if (payDate >= T) amount = 0;
          if (amount > 0) {
            ip = Math.min(r.interest, amount);
            pp = Math.min(r.principal, amount - ip);
            const full = pp === r.principal && ip === r.interest;
            paidOn = full ? payDate : null;
            const pay = B.add('loan_payments', { ...meta(payDate, coll.id as string), receipt_no: receipt(payDate, coll.username as string), loan_id: loan.id as string, member_id: m.id as string, samity_id: s.row.id as string, branch_id: s.branch.row.id as string, amount: pp + ip, principal: pp, interest: ip, advance: 0, paid_on: payDate, method: rng.chance(0.06) ? 'bkash' : 'cash', txn_ref: null, collector_id: coll.id as string, gps_lat: null, gps_lng: null, photo: null, voucher_id: null, session_id: null, kind: 'installment', reversed: 0, reversal_of: null });
            if (pay.method === 'bkash') pay.txn_ref = `8N${rng.digits(8)}`;
            const a = agg(payDate, s);
            a.principal += pp;
            a.interest += ip;
            a.payIds.push(pay);
            paidP += pp;
            paidI += ip;
          }
        }
        const status = pp + ip === 0 ? 'due' : pp === r.principal && ip === r.interest ? 'paid' : 'partial';
        B.add('loan_schedule', { ...meta(disb), loan_id: loan.id as string, installment_no: r.no, due_date: r.dueDate, principal_due: r.principal, interest_due: r.interest, total_due: r.total, principal_paid: pp, interest_paid: ip, status, paid_on: paidOn });
        if (idx === sched.length - 1 && status === 'paid') closed = paidOn;
      });
      const totalI = sched.reduce((x, r) => x + r.interest, 0);
      Object.assign(loan, { paid_principal: paidP, paid_interest: paidI, outstanding_principal: amt - paidP, outstanding_interest: totalI - paidI });
      if (closed) Object.assign(loan, { status: 'closed', closed_on: closed });
      // severe & old → a few written off
      if (profile === 'severe' && rng.chance(0.25) && amt - paidP > 0 && stopAt !== Infinity) {
        const wo = addDays(T, -rng.int(5, 20));
        if (isWorking(wo)) {
          Object.assign(loan, { status: 'written_off', write_off_on: wo, write_off_amount: amt - paidP });
          ev({ date: wo, branch: s.branch.row.id as string, type: 'JV', narration: `Write-off ${loan.loan_no}`, source: 'loan_writeoff', sourceId: loan.id as string, fund: generalFund.id as string, lines: [[A(SYS.llp), amt - paidP, 0], [A(SYS.loans), 0, amt - paidP]] });
          B.add('workflow_events', { ...meta(wo), entity_type: 'loan', entity_id: loan.id as string, step: 1, action: 'written_off', actor_id: null, actor_name: 'Area Manager', role_name: 'Area Manager', comment: 'Member migrated; recovery not possible', at: ts(wo) });
        }
      }
    }
  }
  progress({ phase: 'Loan pipeline & approvals', pct: 45 });
  // ---------- pipeline (applications waiting in inboxes) ----------
  const hero = pipelineCandidates.filter((c) => c.s.branch.code === 'MRZ');
  const others = pipelineCandidates.filter((c) => c.s.branch.code !== 'MRZ');
  const pipe: { c: (typeof pipelineCandidates)[number]; status: string; big?: boolean }[] = [
    ...hero.slice(0, 4).map((c) => ({ c, status: 'applied' })), ...hero.slice(4, 8).map((c, i) => ({ c, status: 'pending_approval', big: i === 0 })), ...hero.slice(8, 10).map((c) => ({ c, status: 'approved' })),
  ];
  for (let i = 0; i < Math.min(others.length, 48); i++) pipe.push({ c: others[i], status: (['applied', 'pending_approval', 'pending_approval', 'approved'] as const)[i % 4], big: i % 9 === 0 });
  for (const { c, status, big } of pipe) {
    const code = big ? 'ME' : c.cycle >= 3 && rng.chance(0.2) ? 'ME' : 'RMC';
    const p = products.get(code)!;
    const amt = (big ? rng.int(8, 20) * 1000000 : amountFor(code, c.cycle) * 100);
    const applied = addDays(T, -rng.int(1, 9));
    const bcode = c.s.branch.code;
    const lno = (loanSeq.get(bcode) ?? 0) + 1;
    loanSeq.set(bcode, lno);
    const steps = amt > 5000000 ? (amt > 20000000 ? 3 : 2) : 1;
    const coll = userOfStaff(c.s.officer.id as string);
    const l = B.add('loans', { ...meta(applied, coll.id as string), loan_no: `${bcode}-L${String(lno).padStart(6, '0')}`, member_id: c.m.id as string, samity_id: c.s.row.id as string, branch_id: c.s.branch.row.id as string, product_id: p.id as string, cycle: c.cycle, purpose: rng.pick(PURPOSES[code]), business_type: c.m.occupation as string,
      applied_amount: amt, approved_amount: status === 'approved' ? amt : null, installment_count: p.installments as number, frequency: p.frequency as string, interest_method: p.interest_method as string, rate_bp: p.rate_bp as number, status, applied_on: applied, verified_on: status !== 'applied' ? addDays(applied, 1) : null, approved_on: status === 'approved' ? addDays(applied, 2) : null,
      fund_id: generalFund.id as string, officer_id: c.s.officer.id as string, current_step: status === 'pending_approval' ? (steps > 1 && rng.chance(0.5) ? 2 : 1) : status === 'approved' ? steps : 0, required_steps: steps, guarantor_name: rng.pick(MALE_NAMES)[0], grace_periods: p.grace_periods as number });
    loanRows.push(l);
    B.add('workflow_events', { ...meta(applied), entity_type: 'loan', entity_id: l.id as string, step: 0, action: 'submitted', actor_id: coll.id as string, actor_name: coll.full_name as string, role_name: 'Field Officer', comment: l.purpose as string, at: ts(applied, 12) });
    if (status !== 'applied') B.add('workflow_events', { ...meta(addDays(applied, 1)), entity_type: 'loan', entity_id: l.id as string, step: 0, action: 'verified', actor_id: bms.get(bcode)!.id as string, actor_name: bms.get(bcode)!.full_name as string, role_name: 'Branch Manager', comment: 'House visit done, business verified', at: ts(addDays(applied, 1), 15) });
    if (status === 'pending_approval' && (l.current_step as number) === 2) B.add('workflow_events', { ...meta(addDays(applied, 1)), entity_type: 'loan', entity_id: l.id as string, step: 1, action: 'recommended', actor_id: bms.get(bcode)!.id as string, actor_name: bms.get(bcode)!.full_name as string, role_name: 'Branch Manager', comment: 'Recommended – good repayment history', at: ts(addDays(applied, 1), 16) });
    if (status === 'approved') B.add('workflow_events', { ...meta(addDays(applied, 2)), entity_type: 'loan', entity_id: l.id as string, step: steps, action: 'approved', actor_id: bms.get(bcode)!.id as string, actor_name: bms.get(bcode)!.full_name as string, role_name: 'Branch Manager', comment: null, at: ts(addDays(applied, 2), 11) });
  }

  // ---------- collection vouchers ----------
  for (const a of collAgg.values()) {
    const total = a.principal + a.interest + a.comp + a.vol;
    if (!total) continue;
    const e = ev({ date: a.date, branch: a.branch, type: 'RV', narration: `Samity collection – ${a.samityName}`, source: 'loan_collection', sourceId: a.samity, fund: generalFund.id as string, lines: [[A(SYS.cash), total, 0], [A(SYS.loans), 0, a.principal], [A(SYS.interestIncome), 0, a.interest], [A(SYS.compulsorySavings), 0, a.comp], [A(SYS.voluntarySavings), 0, a.vol]] });
    (e as Ev & { refs?: Row[] }).refs = [...a.payIds, ...a.savIds];
  }

  // ---------- opening balances & monthly operating costs ----------
  progress({ phase: 'Accounts & ledger', pct: 55 });
  const allUnits = [ho, ...branches.map((b) => b.row)];
  for (const u of allUnits) {
    const isHo = u.id === ho.id;
    ev({ date: W, branch: u.id as string, type: 'JV', narration: 'Opening balances (migrated from previous system)', source: 'opening_balance', fund: generalFund.id as string, lines: [[A(SYS.bank), isHo ? 2_00_00_000_00 : 60_00_000_00, 0], [A(SYS.cash), isHo ? 50_000_00 : 1_50_000_00, 0], [A(SYS.capitalFund), 0, isHo ? 1_40_00_000_00 : 36_50_000_00], [A(SYS.borrowings), 0, isHo ? 60_50_000_00 : 25_00_000_00]] });
  }
  for (let m = startOfMonth(W); m <= T; m = addMonths(m, 1)) {
    const me = endOfMonth(m) < T ? endOfMonth(m) : null;
    if (!me) break;
    let pd = me;
    while (!isWorking(pd)) pd = addDays(pd, -1);
    for (const u of allUnits) {
      const isHo = u.id === ho.id;
      const rent = isHo ? 18000000 : rng.int(10, 16) * 100000;
      const util = rng.int(25, 60) * 10000;
      const travel = rng.int(40, 110) * 10000;
      const stat = rng.int(15, 45) * 10000;
      ev({ date: pd, branch: u.id as string, type: 'PV', narration: `Office rent, utilities & running costs – ${m.slice(0, 7)}`, source: 'expense', fund: generalFund.id as string, lines: [[A(SYS.officeRent), rent, 0], [A(SYS.utilities), util, 0], [A(SYS.travel), travel, 0], [A(SYS.stationery), stat, 0], [A(isHo ? SYS.bank : SYS.cash), 0, rent + util + travel + stat]] });
      if (!isHo) ev({ date: pd, branch: u.id as string, type: 'PV', narration: `Interest on apex borrowing – ${m.slice(0, 7)}`, source: 'expense', fund: generalFund.id as string, lines: [[acctByCode.get('5650')!, 2_000_000 + rng.int(0, 500000), 0], [A(SYS.bank), 0, 0]] });
    }
  }
  // fix interest lines (balanced)
  for (const e of events) if (e.narration.startsWith('Interest on apex')) e.lines[1][2] = e.lines[0][1];

  // ---------- fixed assets ----------
  const assetDefs: [string, string, string, number, number][] = [['Office furniture set', 'Furniture', '1510', 180000, 120], ['Desktop computer & UPS', 'Computer', '1530', 85000, 48], ['Motorcycle (field)', 'Vehicle', '1520', 165000, 60], ['Iron safe (cash)', 'Furniture', '1510', 45000, 120]];
  for (const u of allUnits) {
    for (const [name, cat, code, cost, life] of assetDefs) {
      if (u.id === ho.id && name.startsWith('Motorcycle')) continue;
      const acq = addDays(W, -rng.int(100, 900));
      const months = Math.max(0, Math.floor(diffDays(endOfMonth(addMonths(T, -1)), acq) / 30.4375));
      const monthly = Math.round((cost * 100) / life);
      const acc = Math.min(cost * 100, monthly * months);
      B.add('fixed_assets', { ...meta(acq), code: `FA-${String(nextNo('fa')).padStart(5, '0')}`, name, category: cat, account_id: acctByCode.get(code)!, branch_id: u.id as string, acquired_on: acq, cost: cost * 100, salvage: 0, life_months: life, accumulated_dep: acc, last_dep_on: endOfMonth(addMonths(T, -1)), status: 'active', location: u.name as string });
      const pre = Math.min(acc, monthly * Math.max(0, Math.floor(diffDays(W, acq) / 30.4375)));
      ev({ date: W, branch: u.id as string, type: 'JV', narration: `Opening fixed asset: ${name}`, source: 'opening_balance', fund: generalFund.id as string, lines: [[acctByCode.get(code)!, cost * 100, 0], [A(SYS.accDep), 0, pre], [A(SYS.capitalFund), 0, cost * 100 - pre]] });
      if (acc - pre > 0) ev({ date: endOfMonth(addMonths(T, -1)), branch: u.id as string, type: 'JV', narration: `Depreciation – ${name}`, source: 'depreciation', fund: generalFund.id as string, lines: [[A(SYS.depExp), acc - pre, 0], [A(SYS.accDep), 0, acc - pre]] });
    }
  }

  // ---------- donors, projects ----------
  progress({ phase: 'Grants & projects', pct: 62 });
  const donorDefs: [string, string, string, string][] = [['GFRW', 'Global Fund for Rural Women', 'Switzerland', 'Multilateral foundation'], ['NDP', 'Nordic Development Partnership', 'Norway', 'Bilateral development agency'], ['ART', 'Asia Resilience Trust', 'Singapore', 'Private trust']];
  const donors = donorDefs.map(([code, name, country, kind]) => {
    const d = B.add('donors', { ...meta(W), code, name, country, contact_person: rng.pick(['Ms. Anna Keller', 'Mr. Lars Nilsen', 'Dr. Mei Tan']), email: `programs@${code.toLowerCase()}.example.org`, phone: null, kind });
    const f = B.add('funds', { ...meta(W), code: `F-${code}`, name: `${name} Fund`, name_bn: null, donor_id: d.id as string, is_default: 0 });
    return { d, f };
  });
  const projDefs: [number, string, string, string, string, [string, string, number][], string][] = [
    [0, 'WEP-24', "Women's Economic Empowerment Project", 'নারীর অর্থনৈতিক ক্ষমতায়ন প্রকল্প', 'Livelihood', [['A1', 'Enterprise training', 3500000], ['A2', 'Asset transfer (goats & poultry)', 6000000], ['A3', 'Market linkage events', 1500000], ['P1', 'Project staff salary', 4800000], ['O1', 'Monitoring & evaluation', 1200000]], 'Tangail, Gazipur'],
    [1, 'CRF-25', 'Climate Resilient Farming Initiative', 'জলবায়ু সহনশীল কৃষি উদ্যোগ', 'Agriculture & climate', [['B1', 'Farmer field schools', 4200000], ['B2', 'Saline/flood tolerant seed', 2800000], ['B3', 'Raised homestead plinths', 5500000], ['P1', 'Project staff salary', 3600000]], 'Sirajganj, Bogura'],
    [1, 'WASH-25', 'Safe Water & Sanitation for Char Areas', 'চর এলাকায় নিরাপদ পানি ও স্যানিটেশন', 'WASH', [['C1', 'Tube-wells (arsenic-safe)', 3800000], ['C2', 'Sanitary latrines', 4400000], ['C3', 'Hygiene sessions', 900000], ['P1', 'Project staff salary', 2400000]], 'Jamalpur, Rangpur'],
    [2, 'DRR-26', 'Disaster Risk Reduction & Emergency Response', 'দুর্যোগ ঝুঁকি হ্রাস ও জরুরি সাড়া', 'Disaster response', [['D1', 'Emergency cash support', 5000000], ['D2', 'Community early warning', 1600000], ['D3', 'Shelter repair', 3000000]], 'Mymensingh, Jamalpur'],
  ];
  const projects: Row[] = [];
  for (const [di, code, name, bn, sector, lines, dist] of projDefs) {
    const { d, f } = donors[di];
    const start = addDays(T, -rng.int(250, 300));
    const total = lines.reduce((s, l) => s + l[2] * 100, 0);
    const p = B.add('projects', { ...meta(start), code, name, name_bn: bn, donor_id: d.id as string, fund_id: f.id as string, start_on: start, end_on: addMonths(start, 24), budget_total: total, status: 'active', description: `${name} implemented in ${dist} with ${d.name}.`, districts: dist, grant_received: 0, agreement_no: `GA/${code}/${start.slice(0, 4)}`, sector });
    projects.push(p);
    const lineRows = lines.map(([lc, ln, amt]) => B.add('budget_lines', { ...meta(start), project_id: p.id as string, code: lc, name: ln, amount: amt * 100, account_id: ln.includes('salary') ? A(SYS.salaryExp) : ln.includes('training') || ln.includes('schools') || ln.includes('sessions') ? A(SYS.training) : A(SYS.programExp) }));
    // tranches
    let received = 0;
    for (const [k, frac] of [[0, 0.4], [150, 0.3]] as const) {
      const d0 = addDays(start, k + 5);
      if (d0 >= T) continue;
      let dd = d0;
      while (!isWorking(dd)) dd = addDays(dd, 1);
      const amt = Math.round((total * frac) / 100) * 100;
      received += amt;
      ev({ date: dd, branch: ho.id as string, type: 'RV', narration: `Grant tranche received – ${name}`, source: 'grant_receipt', sourceId: p.id as string, fund: f.id as string, method: 'bank', lines: [[A(SYS.bank), amt, 0], [A(SYS.grantIncome), 0, amt]] });
    }
    p.grant_received = received;
    // monthly expenses
    for (let m = startOfMonth(addDays(start, 20)); m < startOfMonth(T); m = addMonths(m, 1)) {
      for (const l of lineRows) {
        if (!rng.chance(0.75)) continue;
        const amt = Math.round(((l.amount as number) * rng.int(3, 7)) / 100 / 10000) * 10000;
        let dd = addDays(m, rng.int(5, 25));
        while (!isWorking(dd)) dd = addDays(dd, 1);
        if (dd >= T) continue;
        const e = B.add('project_expenses', { ...meta(dd), project_id: p.id as string, budget_line_id: l.id as string, expense_date: dd, amount: amt, description: `${l.name} – ${m.slice(0, 7)}`, voucher_id: null, branch_id: ho.id as string });
        const v = ev({ date: dd, branch: ho.id as string, type: 'PV', narration: `${code} · ${l.name}`, source: 'project_expense', sourceId: p.id as string, fund: f.id as string, method: 'bank', lines: [[l.account_id as string, amt, 0], [A(SYS.bank), 0, amt]] });
        (v as Ev & { refs?: Row[] }).refs = [e];
      }
    }
    // beneficiaries from matching districts
    const pool = memberRows.filter((x) => dist.includes(x.s.branch.district));
    const nBen = Math.min(pool.length, rng.int(110, 180));
    for (let i = 0; i < nBen; i++) {
      const mm = pool[(i * 7 + projects.length * 13) % pool.length];
      B.add('beneficiaries', { ...meta(start), project_id: p.id as string, member_id: mm.row.id as string, enrolled_on: addDays(start, rng.int(10, 90)), category: rng.weighted([['Primary', 70], ['Secondary', 20], ['Extreme poor', 10]]), status: 'active' });
    }
    const acts = ['Inception workshop with Union Parishad', 'Courtyard session on business planning', 'Livestock vaccination camp', 'Market linkage fair', 'Quarterly review meeting', 'Hygiene awareness session', 'Disaster preparedness drill', 'Farmer field day'];
    for (let i = 0; i < 6; i++) {
      const dd = addDays(start, 20 + i * 40);
      if (dd >= T) break;
      B.add('project_activities', { ...meta(dd), project_id: p.id as string, activity_date: dd, title: acts[(i + projects.length) % acts.length], description: 'Facilitated by project officer with local stakeholders.', location: dist.split(',')[0], participants_male: rng.int(5, 30), participants_female: rng.int(20, 80), photo: null });
    }
    for (const [iname, unit, target] of [['Women trained in enterprise skills', 'persons', 600], ['Households with increased income (≥20%)', 'households', 400], ['Assets transferred', 'units', 350]] as const)
      B.add('indicators', { ...meta(start), project_id: p.id as string, name: iname, unit, baseline: 0, target, achieved: Math.round(target * rng.int(30, 75) / 100) });
  }

  // ---------- HR: attendance, leave, advances, payroll ----------
  progress({ phase: 'HR & payroll', pct: 70 });
  for (const st of staffList) {
    for (let d = addDays(T, -30); d < T; d = addDays(d, 1)) {
      if (!isWorking(d)) continue;
      const status = rng.weighted([['present', 82], ['field', st.row.designation === 'Field Officer (Credit)' ? 10 : 1], ['late', 5], ['absent', 2], ['leave', 2]]);
      B.add('attendance', { ...meta(d), staff_id: st.row.id as string, att_date: d, status, in_time: status === 'absent' || status === 'leave' ? null : `0${rng.int(8, 9)}:${String(rng.int(0, 59)).padStart(2, '0')}`, out_time: null });
    }
  }
  for (let i = 0; i < 6; i++) {
    const st = staffList[8 + i * 4];
    const from = addDays(T, rng.int(-20, 12));
    B.add('leave_requests', { ...meta(addDays(from, -3)), staff_id: st.row.id as string, leave_type: rng.pick(['casual', 'sick', 'earned']), from_date: from, to_date: addDays(from, rng.int(0, 3)), days: 1 + rng.int(0, 3), reason: rng.pick(['Family program', 'Fever', 'Child’s school admission', 'Personal work']), status: from > T ? 'pending' : 'approved', decided_by: from > T ? null : (ed.u.id as string), decided_at: null });
  }
  const advances: Row[] = [];
  for (let i = 0; i < 4; i++) {
    const st = staffList[20 + i * 3];
    const amt = rng.int(10, 30) * 100000;
    const d = addDays(T, -rng.int(60, 120));
    let dd = d;
    while (!isWorking(dd)) dd = addDays(dd, 1);
    advances.push(B.add('staff_advances', { ...meta(dd), staff_id: st.row.id as string, amount: amt, advance_date: dd, monthly_deduction: Math.round(amt / 5 / 100) * 100, balance: amt, note: 'Salary advance' }));
    ev({ date: dd, branch: st.unitId, type: 'PV', narration: `Salary advance – ${st.row.name}`, source: 'staff_advance', fund: generalFund.id as string, lines: [[A(SYS.staffAdvance), amt, 0], [A(SYS.cash), 0, amt]] });
  }
  for (let k = 5; k >= 1; k--) {
    const month = addMonths(startOfMonth(T), -k).slice(0, 7);
    const me = endOfMonth(month + '-01');
    let pd = me;
    while (!isWorking(pd)) pd = addDays(pd, -1);
    const run = B.add('payroll_runs', { ...meta(pd), month, status: 'posted', total_gross: 0, total_deduction: 0, total_net: 0, voucher_id: null, posted_at: ts(pd, 16), staff_count: staffList.length });
    const byUnit = new Map<string, { sal: number; inc: number; adv: number; pf: number; tax: number; net: number }>();
    let tg = 0, td = 0, tn = 0;
    for (const st of staffList) {
      const s = st.row;
      const incentive = s.designation === 'Field Officer (Credit)' ? rng.int(10, 35) * 10000 : 0;
      const gross = (s.basic_salary as number) + (s.house_rent as number) + (s.medical as number) + (s.conveyance as number) + incentive;
      const adv = advances.find((a) => a.staff_id === s.id && (a.advance_date as string) < me);
      const advDed = adv && (adv.balance as number) > 0 ? Math.min(adv.monthly_deduction as number, adv.balance as number) : 0;
      if (adv && advDed) adv.balance = (adv.balance as number) - advDed;
      const pf = percentOf(s.basic_salary as number, s.pf_bp as number);
      const tax = percentOf(gross, s.tax_bp as number);
      const net = gross - advDed - pf - tax;
      B.add('payslips', { ...meta(pd), run_id: run.id as string, staff_id: s.id as string, basic: s.basic_salary as number, house_rent: s.house_rent as number, medical: s.medical as number, conveyance: s.conveyance as number, incentive, gross, advance_deduction: advDed, pf, tax, other_deduction: 0, net, present_days: 25, absent_days: 0, org_unit_id: st.unitId });
      const u = byUnit.get(st.unitId) ?? { sal: 0, inc: 0, adv: 0, pf: 0, tax: 0, net: 0 };
      u.sal += gross - incentive; u.inc += incentive; u.adv += advDed; u.pf += pf; u.tax += tax; u.net += net;
      byUnit.set(st.unitId, u);
      tg += gross; td += gross - net; tn += net;
    }
    Object.assign(run, { total_gross: tg, total_deduction: td, total_net: tn });
    for (const [unitId, u] of byUnit) {
      const e = ev({ date: pd, branch: unitId, type: 'PV', narration: `Payroll ${month}`, source: 'payroll', sourceId: run.id as string, fund: generalFund.id as string, method: 'bank', lines: [[A(SYS.salaryExp), u.sal, 0], [A(SYS.incentiveExp), u.inc, 0], [A(SYS.staffAdvance), 0, u.adv], [A(SYS.pfPayable), 0, u.pf], [A(SYS.taxPayable), 0, u.tax], [A(SYS.bank), 0, u.net]] });
      (e as Ev & { refs?: Row[] }).refs = [run];
    }
  }

  // ---------- post all events chronologically with cash management ----------
  progress({ phase: 'Posting ledger', pct: 78 });
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.source === 'opening_balance' ? -1 : 0));
  const cash = new Map<string, number>();
  const vSeq = new Map<string, number>();
  const writeVoucher = (e: Ev) => {
    const lines = e.lines.filter(([, d, c]) => d || c);
    const dr = lines.reduce((s, l) => s + l[1], 0);
    const cr = lines.reduce((s, l) => s + l[2], 0);
    if (dr !== cr) throw new Error(`Seed voucher unbalanced: ${e.narration} ${dr} ${cr}`);
    if (!dr) return null;
    const ym = e.date.slice(2, 4) + e.date.slice(5, 7);
    const key = `voucher.${e.type}.${ym}`;
    const no = (vSeq.get(key) ?? 0) + 1;
    vSeq.set(key, no);
    const v = B.add('vouchers', { ...meta(e.date, ed.u.id as string), voucher_no: `${e.type}-${ym}-${String(no).padStart(5, '0')}`, type: e.type, voucher_date: e.date, branch_id: e.branch, fund_id: e.fund ?? (generalFund.id as string), narration: e.narration, source: e.source, source_id: e.sourceId ?? null, status: 'posted', reversal_of: null, reversed_by: null, total: dr, method: e.method ?? null, txn_ref: null });
    lines.forEach(([accountId, d, c], i) => B.add('voucher_lines', { ...meta(e.date), voucher_id: v.id as string, account_id: accountId, debit: d, credit: c, narration: null, branch_id: e.branch, fund_id: e.fund ?? (generalFund.id as string), voucher_date: e.date, reconciled_on: accountId === A(SYS.bank) && e.date < addDays(T, -20) ? addDays(e.date, rng.int(1, 6)) : null, line_no: i + 1 }));
    const cashDelta = lines.filter((l) => l[0] === A(SYS.cash)).reduce((s, l) => s + l[1] - l[2], 0);
    cash.set(e.branch, (cash.get(e.branch) ?? 0) + cashDelta);
    return v;
  };
  let lastDate = '';
  const balanceCash = (date: string) => {
    for (const [branch, bal] of cash) {
      if (bal < 20_000_00) {
        const need = 80_000_00 - bal;
        writeVoucher({ date, branch, type: 'CV', narration: 'Cash withdrawn from bank for field operations', source: 'contra', lines: [[A(SYS.cash), need, 0], [A(SYS.bank), 0, need]] });
      } else if (bal > 3_00_000_00) {
        const dep = bal - 1_00_000_00;
        writeVoucher({ date, branch, type: 'CV', narration: 'Excess cash deposited to bank', source: 'contra', lines: [[A(SYS.bank), dep, 0], [A(SYS.cash), 0, dep]] });
      }
    }
  };
  for (const e of events) {
    if (lastDate && e.date !== lastDate && isWorking(lastDate)) balanceCash(lastDate);
    lastDate = e.date;
    const v = writeVoucher(e);
    const refs = (e as Ev & { refs?: Row[] }).refs;
    if (v && refs) for (const r of refs) r.voucher_id = v.id as string;
  }
  if (lastDate && isWorking(lastDate) && lastDate < T) balanceCash(lastDate);
  if (lastDate === T) balanceCash(T);

  // ---------- number series ----------
  const ns = (key: string, prefix: string, next: number, padding: number) => B.add('number_series', { ...meta(W), key, prefix, next_value: next, padding });
  for (const b of branches) {
    ns(`member.${b.code}`, `${b.code}-`, (memberNoSeq.get(b.code) ?? 0) + 1, 5);
    ns(`loan.${b.code}`, `${b.code}-L`, (loanSeq.get(b.code) ?? 0) + 1, 6);
    ns(`savings.${b.code}`, `${b.code}-S`, (accSeq.get(b.code) ?? 0) + 1, 6);
    ns(`samity.${b.code}`, `${b.code}-SM`, samities.filter((s) => s.branch.code === b.code).length + 1, 3);
  }
  for (const [k, v] of vSeq) ns(k, `${k.split('.')[1]}-${k.split('.')[2]}-`, v + 1, 5);
  ns('staff', 'EMP-', staffIdx + 1, 4);
  ns('asset', 'FA-', (series.get('fa') ?? 0) + 1, 5);

  // ---------- periods (closed months) ----------
  for (let m = startOfMonth(W); m < addMonths(startOfMonth(T), -1); m = addMonths(m, 1)) B.add('periods', { ...meta(endOfMonth(m)), period: m.slice(0, 7), status: 'closed', closed_by: ed.u.id as string, closed_at: ts(addDays(endOfMonth(m), 5)) });

  // ---------- notifications ----------
  B.add('notifications', { ...meta(T), user_id: null, branch_id: null, permission: null, type: 'welcome', title: 'Welcome to MicroFlow', body: 'This is a fully working demo with realistic data. Use the Demo Tour from the profile menu to see the highlights.', link: null, read_at: null, at: ts(T, 7), severity: 'info' });
  B.add('notifications', { ...meta(T), user_id: null, branch_id: mrz.row.id as string, permission: 'loans.approve', type: 'approval_pending', title: 'Loan applications waiting for approval', body: 'Mirzapur Branch has loans pending your decision.', link: '/approvals', read_at: null, at: ts(T, 8), severity: 'warning' });

  progress({ phase: `Writing ${B.count().toLocaleString()} records`, pct: 82 });
  const stmts = B.statements();
  const CH = 150;
  for (let i = 0; i < stmts.length; i += CH) {
    await ctx.env.adapter.batch(stmts.slice(i, i + CH));
    progress({ phase: `Writing records`, pct: 82 + Math.round((i / stmts.length) * 14) });
  }
  progress({ phase: 'Calculating portfolio status', pct: 97 });
  await refreshAllLoans(ctx, T);
  await ctx.audit(ctx.db, 'system', 'system', null, null, { members: memberCount, loans: loanRows.length }, 'Demo data loaded');
  progress({ phase: 'Ready', pct: 100 });
  return { members: memberCount, loans: loanRows.length, records: B.count() };
}

function maxD(a: string, b: string) {
  return a > b ? a : b;
}
