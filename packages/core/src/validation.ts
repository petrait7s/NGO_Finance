import { z } from 'zod';
import { toLatinDigits } from './money';

/** Bangladesh NID: 10 (smart card), 13 (old) or 17 (old with birth year) digits. */
export function isValidNid(v: string): boolean {
  const s = toLatinDigits(v).replace(/\s/g, '');
  return /^(\d{10}|\d{13}|\d{17})$/.test(s);
}
/** Bangladesh mobile: +8801XNNNNNNNN or 01XNNNNNNNN where X ∈ 3-9. Returns normalized +8801… or null. */
export function normalizeMobile(v: string): string | null {
  const s = toLatinDigits(v).replace(/[\s-]/g, '');
  const m = /^(?:\+?88)?(01[3-9]\d{8})$/.exec(s);
  return m ? '+88' + m[1] : null;
}
export const mobileOperator = (m: string): string => {
  const p = (normalizeMobile(m) ?? '').slice(3, 6);
  return ({ '017': 'Grameenphone', '013': 'Grameenphone', '019': 'Banglalink', '014': 'Banglalink', '018': 'Robi', '016': 'Airtel', '015': 'Teletalk' } as Record<string, string>)[p] ?? '';
};

export const zNid = z.string().refine(isValidNid, 'NID must be 10, 13 or 17 digits');
export const zMobile = z
  .string()
  .refine((v) => normalizeMobile(v) !== null, 'Mobile must look like 01XXXXXXXXX')
  .transform((v) => normalizeMobile(v)!);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');
export const zPaisa = z.number().int('Amount must be in whole paisa').nonnegative();
export const zPositivePaisa = z.number().int().positive('Amount must be greater than zero');
export const zId = z.string().min(1);
export const zOptText = z.string().trim().optional().nullable().transform((v) => (v ? v : null));
export const PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'rocket', 'bank'] as const;
export const zMethod = z.enum(PAYMENT_METHODS);
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
