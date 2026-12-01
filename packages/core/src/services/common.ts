import type { SelectQueryBuilder } from 'kysely';
import type { Ctx } from '../context';

/** Restrict a query to the signed-in user's scope. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function scoped<QB extends SelectQueryBuilder<any, any, any>>(ctx: Ctx, qb: QB, branchCol: string, samityCol?: string): QB {
  const s = ctx.requireSession();
  let q = qb;
  if (s.branchIds) q = (s.branchIds.length ? q.where(branchCol as never, 'in', s.branchIds as never) : q.where(branchCol as never, '=', '__none__' as never)) as QB;
  if (s.samityIds && samityCol) q = (s.samityIds.length ? q.where(samityCol as never, 'in', s.samityIds as never) : q.where(samityCol as never, '=', '__none__' as never)) as QB;
  return q;
}

export function maskNid(v: string | null) {
  return v ? v.slice(0, 2) + '•'.repeat(Math.max(0, v.length - 5)) + v.slice(-3) : v;
}
export function maskMobile(v: string | null) {
  return v ? v.slice(0, 6) + '•••' + v.slice(-3) : v;
}
