import { z } from 'zod';
import { sql } from 'kysely';
import { Ctx, ServiceError } from '../context';
import { isValidNid, normalizeMobile } from '../validation';
import { divisionOf } from '../geo';
import { maskMobile, maskNid, scoped } from './common';

const zMember = z.object({
  id: z.string().optional(),
  samity_id: z.string().min(1, 'Select a samity'),
  name: z.string().trim().min(3, 'Enter full name'),
  name_bn: z.string().trim().optional().nullable(),
  guardian_name: z.string().trim().min(3, "Enter father's / husband's name"),
  guardian_relation: z.enum(['father', 'husband']).default('husband'),
  mother_name: z.string().trim().optional().nullable(),
  gender: z.enum(['F', 'M', 'O']).default('F'),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth required'),
  nid: z.string().refine(isValidNid, 'NID must be 10, 13 or 17 digits'),
  mobile: z.string().refine((v) => !!normalizeMobile(v), 'Mobile must be 01XXXXXXXXX'),
  district: z.string().min(1, 'Select district'),
  upazila: z.string().min(1, 'Select upazila'),
  union_name: z.string().optional().nullable(),
  village: z.string().min(2, 'Enter village'),
  address: z.string().optional().nullable(),
  occupation: z.string().min(2, 'Enter occupation'),
  monthly_income: z.number().int().nonnegative().optional().nullable(),
  household_size: z.number().int().min(1).max(30).optional().nullable(),
  earning_members: z.number().int().min(0).max(20).optional().nullable(),
  house_type: z.string().optional().nullable(),
  land_decimal: z.number().int().min(0).optional().nullable(),
  education: z.string().optional().nullable(),
  marital_status: z.string().optional().nullable(),
  religion: z.string().optional().nullable(),
  nominee_name: z.string().trim().min(3, 'Enter nominee'),
  nominee_relation: z.string().min(2, 'Enter relation'),
  nominee_nid: z.string().optional().nullable(),
  nominee_mobile: z.string().optional().nullable(),
  photo: z.string().optional().nullable(),
  admitted_on: z.string().optional(),
  allowDuplicate: z.boolean().optional(),
});
export type MemberInput = z.input<typeof zMember>;

export function membersService(ctx: Ctx) {
  const db = ctx.db;
  const mask = <T extends { nid?: string | null; mobile?: string | null; monthly_income?: number | null }>(m: T): T => ({
    ...m,
    nid: ctx.fieldVisible('member.nid') ? m.nid : maskNid(m.nid ?? null),
    mobile: ctx.fieldVisible('member.mobile') ? m.mobile : maskMobile(m.mobile ?? null),
    monthly_income: ctx.fieldVisible('member.income') ? m.monthly_income : null,
  });

  async function duplicates(nid: string | null, mobile: string | null, name: string | null, excludeId?: string) {
    const conds = [];
    if (nid) conds.push(sql`m.nid = ${nid}`);
    if (mobile) conds.push(sql`m.mobile = ${mobile}`);
    if (name) conds.push(sql`lower(m.name) = ${name.toLowerCase()}`);
    if (!conds.length) return [];
    const rows = await sql<{ id: string; member_no: string; name: string; samity: string; nid: string; mobile: string }>`
      SELECT m.id, m.member_no, m.name, s.name AS samity, m.nid, m.mobile FROM members m JOIN samities s ON s.id = m.samity_id
      WHERE m.deleted_at IS NULL AND (${sql.join(conds, sql` OR `)}) ${excludeId ? sql`AND m.id <> ${excludeId}` : sql``} LIMIT 10`.execute(db);
    return rows.rows.map((r) => ({ ...r, reason: r.nid === nid ? 'Same NID' : r.mobile === mobile ? 'Same mobile' : 'Same name' }));
  }

  return {
    async list(arg: unknown) {
      ctx.require('members', 'view');
      const f = z.object({ q: z.string().optional(), samityId: z.string().optional(), branchId: z.string().optional(), status: z.string().optional(), limit: z.number().int().max(200000).default(100000) }).parse(arg ?? {});
      let q = db
        .selectFrom('members as m')
        .innerJoin('samities as s', 's.id', 'm.samity_id')
        .innerJoin('org_units as b', 'b.id', 'm.branch_id')
        .select(['m.id', 'm.member_no', 'm.name', 'm.name_bn', 'm.guardian_name', 'm.mobile', 'm.nid', 'm.village', 'm.upazila', 'm.district', 'm.occupation', 'm.status', 'm.admitted_on', 'm.gender', 'm.monthly_income', 's.name as samity', 's.id as samity_id', 'b.name as branch', 'm.branch_id'])
        .select((eb) => [
          eb.selectFrom('loans as l').select((e) => e.fn.coalesce(e.fn.sum<number>('l.outstanding_principal'), sql<number>`0`).as('o')).whereRef('l.member_id', '=', 'm.id').where('l.status', '=', 'disbursed').as('loan_outstanding'),
          eb.selectFrom('savings_accounts as sa').select((e) => e.fn.coalesce(e.fn.sum<number>('sa.balance'), sql<number>`0`).as('b')).whereRef('sa.member_id', '=', 'm.id').where('sa.status', '=', 'active').as('savings_balance'),
        ])
        .where('m.deleted_at', 'is', null);
      q = scoped(ctx, q, 'm.branch_id', 'm.samity_id');
      if (f.samityId) q = q.where('m.samity_id', '=', f.samityId);
      if (f.branchId) q = q.where('m.branch_id', '=', f.branchId);
      if (f.status) q = q.where('m.status', '=', f.status);
      if (f.q) {
        const like = `%${f.q.trim()}%`;
        q = q.where((eb) => eb.or([eb('m.name', 'like', like), eb('m.member_no', 'like', like), eb('m.mobile', 'like', like), eb('m.nid', 'like', like), eb('m.name_bn', 'like', like)]));
      }
      const rows = await q.orderBy('m.member_no').limit(f.limit).execute();
      return rows.map(mask);
    },
    async get(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('members', 'view');
      const m = await db.selectFrom('members as m').innerJoin('samities as s', 's.id', 'm.samity_id').innerJoin('org_units as b', 'b.id', 'm.branch_id').selectAll('m').select(['s.name as samity', 'b.name as branch', 's.meeting_day']).where('m.id', '=', id).executeTakeFirst();
      if (!m) throw new ServiceError('Member not found', 'not_found');
      ctx.assertSamity(m.samity_id, m.branch_id);
      const [loans, savings, history, docs, transfers] = await Promise.all([
        db.selectFrom('loans as l').innerJoin('loan_products as p', 'p.id', 'l.product_id').selectAll('l').select('p.name as product').where('l.member_id', '=', id).where('l.deleted_at', 'is', null).orderBy('l.cycle', 'desc').execute(),
        db.selectFrom('savings_accounts as a').innerJoin('savings_products as p', 'p.id', 'a.product_id').selectAll('a').select(['p.name as product', 'p.kind']).where('a.member_id', '=', id).where('a.deleted_at', 'is', null).execute(),
        db.selectFrom('member_status_history').selectAll().where('member_id', '=', id).orderBy('at', 'desc').execute(),
        db.selectFrom('documents').select(['id', 'name', 'doc_type', 'mime', 'size', 'created_at']).where('entity_type', '=', 'member').where('entity_id', '=', id).where('deleted_at', 'is', null).execute(),
        db.selectFrom('member_transfers as t').innerJoin('samities as f', 'f.id', 't.from_samity_id').innerJoin('samities as to', 'to.id', 't.to_samity_id').select(['t.id', 't.transfer_date', 't.reason', 'f.name as from_samity', 'to.name as to_samity']).where('t.member_id', '=', id).execute(),
      ]);
      return { member: mask(m), loans, savings, history, documents: docs, transfers };
    },
    async checkDuplicates(arg: unknown) {
      const { nid, mobile, name, excludeId } = z.object({ nid: z.string().optional().nullable(), mobile: z.string().optional().nullable(), name: z.string().optional().nullable(), excludeId: z.string().optional() }).parse(arg);
      return duplicates(nid || null, mobile ? normalizeMobile(mobile) : null, name || null, excludeId);
    },
    async save(arg: unknown) {
      const m = zMember.parse(arg);
      ctx.require('members', m.id ? 'edit' : 'create');
      const samity = await db.selectFrom('samities').selectAll().where('id', '=', m.samity_id).executeTakeFirstOrThrow();
      ctx.assertSamity(samity.id, samity.branch_id);
      const mobile = normalizeMobile(m.mobile)!;
      const nid = m.nid.replace(/\s/g, '');
      if (!m.allowDuplicate) {
        const d = (await duplicates(nid, mobile, null, m.id)).filter((x) => x.reason !== 'Same name');
        if (d.length) throw new ServiceError(`Possible duplicate: ${d[0].reason} as ${d[0].name} (${d[0].member_no}, ${d[0].samity})`, 'duplicate');
      }
      const { id, allowDuplicate: _a, ...rest } = m;
      void _a;
      const row = {
        ...rest, nid, mobile, branch_id: samity.branch_id, division: divisionOf(m.district), name_bn: rest.name_bn ?? null, mother_name: rest.mother_name ?? null,
        union_name: rest.union_name ?? null, address: rest.address ?? null, monthly_income: rest.monthly_income ?? null, household_size: rest.household_size ?? null,
        earning_members: rest.earning_members ?? null, house_type: rest.house_type ?? null, land_decimal: rest.land_decimal ?? null, education: rest.education ?? null,
        marital_status: rest.marital_status ?? null, religion: rest.religion ?? null, nominee_nid: rest.nominee_nid ?? null, nominee_mobile: rest.nominee_mobile ?? null, photo: rest.photo ?? null,
      };
      return db.transaction().execute(async (trx) => {
        if (id) {
          const { admitted_on: _ad, ...upd } = row;
          void _ad;
          await ctx.update(trx, 'members', id, upd, { audit: `Member ${m.name} updated` });
          return id;
        }
        const branch = await trx.selectFrom('org_units').select('code').where('id', '=', samity.branch_id).executeTakeFirstOrThrow();
        const memberNo = await ctx.nextNumber(trx, `member.${branch.code}`, `${branch.code}-`, 5);
        const ins = await ctx.insert(trx, 'members', { ...row, member_no: memberNo, admitted_on: m.admitted_on ?? ctx.today(), status: 'active' }, { audit: `Member ${m.name} admitted (${memberNo})` });
        await ctx.insert(trx, 'member_status_history', { member_id: ins.id, from_status: null, to_status: 'active', note: 'Admitted', at: ctx.nowIso() });
        // compulsory savings account opens automatically
        const sp = await trx.selectFrom('savings_products').selectAll().where('kind', '=', 'compulsory').where('is_active', '=', 1).where('deleted_at', 'is', null).executeTakeFirst();
        if (sp) {
          const accNo = await ctx.nextNumber(trx, `savings.${branch.code}`, `${branch.code}-S`, 6);
          await ctx.insert(trx, 'savings_accounts', { account_no: accNo, member_id: ins.id, product_id: sp.id, samity_id: samity.id, branch_id: samity.branch_id, balance: 0, opened_on: ctx.today(), status: 'active', weekly_amount: sp.min_deposit });
        }
        return ins.id;
      });
    },
    async transfer(arg: unknown) {
      const t = z.object({ memberId: z.string(), toSamityId: z.string(), reason: z.string().min(3, 'Enter reason'), date: z.string().optional() }).parse(arg);
      ctx.require('members', 'edit');
      const m = await db.selectFrom('members').selectAll().where('id', '=', t.memberId).executeTakeFirstOrThrow();
      const to = await db.selectFrom('samities').selectAll().where('id', '=', t.toSamityId).executeTakeFirstOrThrow();
      if (m.samity_id === to.id) throw new ServiceError('Member is already in this samity');
      ctx.assertBranch(m.branch_id);
      ctx.assertBranch(to.branch_id);
      await db.transaction().execute(async (trx) => {
        await ctx.insert(trx, 'member_transfers', { member_id: m.id, from_samity_id: m.samity_id, to_samity_id: to.id, transfer_date: t.date ?? ctx.today(), reason: t.reason });
        await ctx.update(trx, 'members', m.id, { samity_id: to.id, branch_id: to.branch_id }, { audit: `Member ${m.name} transferred to ${to.name}` });
        for (const l of await trx.selectFrom('loans').select('id').where('member_id', '=', m.id).where('status', 'in', ['applied', 'verified', 'pending_approval', 'approved', 'disbursed']).execute())
          await ctx.update(trx, 'loans', l.id, { samity_id: to.id, branch_id: to.branch_id });
        for (const a of await trx.selectFrom('savings_accounts').select('id').where('member_id', '=', m.id).where('status', '=', 'active').execute())
          await ctx.update(trx, 'savings_accounts', a.id, { samity_id: to.id, branch_id: to.branch_id });
      });
      return true;
    },
    async setStatus(arg: unknown) {
      const s = z.object({ memberId: z.string(), status: z.enum(['active', 'dropout', 'inactive']), reason: z.string().min(3, 'Enter reason') }).parse(arg);
      ctx.require('members', 'edit');
      const m = await db.selectFrom('members').selectAll().where('id', '=', s.memberId).executeTakeFirstOrThrow();
      ctx.assertBranch(m.branch_id);
      if (s.status === 'dropout') {
        const open = await db.selectFrom('loans').select('id').where('member_id', '=', m.id).where('status', '=', 'disbursed').executeTakeFirst();
        if (open) throw new ServiceError('Member has an active loan. Settle or write off before dropout.');
        const bal = await db.selectFrom('savings_accounts').select('balance').where('member_id', '=', m.id).where('status', '=', 'active').where('balance', '>', 0).executeTakeFirst();
        if (bal) throw new ServiceError('Member still has a savings balance. Pay out (withdraw/close) savings first.');
      }
      await db.transaction().execute(async (trx) => {
        await ctx.update(trx, 'members', m.id, { status: s.status, dropout_on: s.status === 'dropout' ? ctx.today() : null, dropout_reason: s.status === 'dropout' ? s.reason : null }, { audit: `Member ${m.name} status → ${s.status}` });
        await ctx.insert(trx, 'member_status_history', { member_id: m.id, from_status: m.status, to_status: s.status, note: s.reason, at: ctx.nowIso() });
      });
      return true;
    },
  };
}

export function samityService(ctx: Ctx) {
  const db = ctx.db;
  const zS = z.object({
    id: z.string().optional(), branch_id: z.string(), name: z.string().min(2), name_bn: z.string().optional().nullable(), village: z.string().min(2), union_name: z.string().optional().nullable(),
    upazila: z.string().optional().nullable(), district: z.string().optional().nullable(), meeting_day: z.number().int().min(0).max(6).refine((d) => d !== 5, 'Friday is the weekly holiday'),
    meeting_place: z.string().optional().nullable(), meeting_time: z.string().optional().nullable(), field_officer_id: z.string().optional().nullable(), leader_member_id: z.string().optional().nullable(),
    kind: z.enum(['female', 'male', 'mixed']).default('female'), route_order: z.number().int().default(0),
  });
  return {
    async list(arg: unknown) {
      ctx.require('samity', 'view');
      const f = z.object({ branchId: z.string().optional(), day: z.number().optional() }).parse(arg ?? {});
      let q = db
        .selectFrom('samities as s')
        .innerJoin('org_units as b', 'b.id', 's.branch_id')
        .leftJoin('staff as st', 'st.id', 's.field_officer_id')
        .leftJoin('members as ld', 'ld.id', 's.leader_member_id')
        .selectAll('s')
        .select(['b.name as branch', 'st.name as officer', 'ld.name as leader'])
        .select((eb) => [
          eb.selectFrom('members as m').select((e) => e.fn.countAll<number>().as('c')).whereRef('m.samity_id', '=', 's.id').where('m.status', '=', 'active').where('m.deleted_at', 'is', null).as('member_count'),
          eb.selectFrom('loans as l').select((e) => e.fn.coalesce(e.fn.sum<number>('l.outstanding_principal'), sql<number>`0`).as('o')).whereRef('l.samity_id', '=', 's.id').where('l.status', '=', 'disbursed').as('outstanding'),
          eb.selectFrom('loans as l').select((e) => e.fn.coalesce(e.fn.sum<number>('l.overdue_amount'), sql<number>`0`).as('o')).whereRef('l.samity_id', '=', 's.id').where('l.status', '=', 'disbursed').as('overdue'),
        ])
        .where('s.deleted_at', 'is', null);
      q = scoped(ctx, q, 's.branch_id', 's.id');
      if (f.branchId) q = q.where('s.branch_id', '=', f.branchId);
      if (f.day !== undefined) q = q.where('s.meeting_day', '=', f.day);
      return q.orderBy('b.name').orderBy('s.route_order').orderBy('s.code').execute();
    },
    async options() {
      const s = ctx.requireSession();
      let q = db.selectFrom('samities as s').innerJoin('org_units as b', 'b.id', 's.branch_id').select(['s.id', 's.code', 's.name', 's.branch_id', 'b.name as branch', 's.meeting_day', 's.district', 's.upazila', 's.village', 's.union_name']).where('s.deleted_at', 'is', null).where('s.status', '=', 'active');
      if (s.branchIds) q = q.where('s.branch_id', 'in', s.branchIds.length ? s.branchIds : ['__']);
      if (s.samityIds) q = q.where('s.id', 'in', s.samityIds.length ? s.samityIds : ['__']);
      return q.orderBy('s.name').execute();
    },
    async save(arg: unknown) {
      const s = zS.parse(arg);
      ctx.require('samity', s.id ? 'edit' : 'create');
      ctx.assertBranch(s.branch_id);
      const { id, ...rest } = s;
      const row = { ...rest, name_bn: rest.name_bn ?? null, union_name: rest.union_name ?? null, upazila: rest.upazila ?? null, district: rest.district ?? null, meeting_place: rest.meeting_place ?? null, meeting_time: rest.meeting_time ?? null, field_officer_id: rest.field_officer_id ?? null, leader_member_id: rest.leader_member_id ?? null };
      return db.transaction().execute(async (trx) => {
        if (id) {
          await ctx.update(trx, 'samities', id, row, { audit: `Samity ${s.name} updated` });
          return id;
        }
        const b = await trx.selectFrom('org_units').select('code').where('id', '=', s.branch_id).executeTakeFirstOrThrow();
        const code = await ctx.nextNumber(trx, `samity.${b.code}`, `${b.code}-SM`, 3);
        return (await ctx.insert(trx, 'samities', { ...row, code, formed_on: ctx.today(), status: 'active' }, { audit: `Samity ${s.name} formed` })).id;
      });
    },
    async remove(arg: unknown) {
      const { id } = z.object({ id: z.string() }).parse(arg);
      ctx.require('samity', 'delete');
      const m = await db.selectFrom('members').select('id').where('samity_id', '=', id).where('status', '=', 'active').where('deleted_at', 'is', null).executeTakeFirst();
      if (m) throw new ServiceError('Samity still has active members. Transfer them first.');
      await db.transaction().execute((trx) => ctx.softDelete(trx, 'samities', id, 'Samity closed'));
      return true;
    },
    async officers(arg: unknown) {
      const { branchId } = z.object({ branchId: z.string().optional() }).parse(arg ?? {});
      let q = db.selectFrom('staff').select(['id', 'name', 'designation', 'org_unit_id']).where('deleted_at', 'is', null).where('status', '=', 'active');
      if (branchId) q = q.where('org_unit_id', '=', branchId);
      return q.orderBy('name').execute();
    },
  };
}
