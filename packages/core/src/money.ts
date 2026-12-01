/**
 * The ONE audited money utility. All amounts are integer paisa (1 taka = 100 paisa).
 * Never store or compute money in floating point; only `fromTaka` accepts decimals (user input) and
 * converts once with explicit rounding.
 */
export type Paisa = number;

export function assertPaisa(v: number, label = 'amount'): Paisa {
  if (!Number.isSafeInteger(v)) throw new Error(`${label} must be an integer number of paisa (got ${v})`);
  return v;
}

/** Parse user input (e.g. "1,25,000.50" or "১২৫০") into paisa. */
export function fromTaka(input: string | number): Paisa {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('Invalid amount');
    return Math.round(input * 100);
  }
  const s = toLatinDigits(input).replace(/[,\s৳]/g, '').trim();
  if (s === '') return 0;
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) throw new Error(`Invalid amount: ${input}`);
  const neg = s.startsWith('-');
  const [whole, frac = ''] = s.replace('-', '').split('.');
  const v = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return neg ? -v : v;
}

export const toTaka = (p: Paisa): number => p / 100;
export const taka = (t: number): Paisa => Math.round(t * 100);

/** Basis points: 2400 bp = 24.00 %. Result rounded half-up to the paisa. */
export function percentOf(amount: Paisa, bp: number): Paisa {
  return roundDiv(amount * bp, 10000);
}

/** Integer division with half-up rounding (works for negatives symmetrically). */
export function roundDiv(n: number, d: number): number {
  if (d === 0) throw new Error('Division by zero');
  const sign = Math.sign(n) * Math.sign(d);
  const q = Math.floor((Math.abs(n) + Math.abs(d) / 2) / Math.abs(d));
  return sign * q || 0;
}

/** Round paisa to whole taka (half up). */
export const roundToTaka = (p: Paisa): Paisa => roundDiv(p, 100) * 100;

/** Split an amount into n parts that sum exactly to the amount, each a multiple of `unit`. Last part absorbs remainder. */
export function splitEven(amount: Paisa, n: number, unit: Paisa = 100): Paisa[] {
  if (n <= 0) return [];
  const base = Math.floor(amount / n / unit) * unit;
  const parts = Array<number>(n).fill(base);
  parts[n - 1] = amount - base * (n - 1);
  return parts;
}

export const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
export function toBanglaDigits(s: string | number): string {
  return String(s).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}
export function toLatinDigits(s: string): string {
  return s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

/** South-Asian grouping: 1,23,45,678 */
export function groupLakh(intStr: string): string {
  const neg = intStr.startsWith('-');
  const s = neg ? intStr.slice(1) : intStr;
  if (s.length <= 3) return (neg ? '-' : '') + s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return (neg ? '-' : '') + rest + ',' + last3;
}

export interface FormatOptions {
  symbol?: boolean;
  decimals?: boolean;
  bangla?: boolean;
  compact?: boolean;
}

export function formatMoney(p: Paisa | null | undefined, opts: FormatOptions = {}): string {
  const v = p ?? 0;
  const { symbol = true, decimals = true, bangla = false, compact = false } = opts;
  let body: string;
  if (compact && Math.abs(v) >= 100_000_00) {
    const t = Math.abs(v) / 100;
    const [unit, div] = t >= 1_00_00_000 ? [bangla ? ' কোটি' : ' Cr', 1_00_00_000] : [bangla ? ' লাখ' : ' L', 1_00_000];
    body = (t / div).toFixed(2) + unit;
    if (v < 0) body = '-' + body;
  } else {
    const neg = v < 0;
    const abs = Math.abs(v);
    const whole = groupLakh(String(Math.floor(abs / 100)));
    const frac = String(abs % 100).padStart(2, '0');
    body = (neg ? '-' : '') + whole + (decimals ? '.' + frac : '');
  }
  if (bangla) body = toBanglaDigits(body);
  return (symbol ? '৳' : '') + body;
}

export function formatNumber(n: number, bangla = false): string {
  const s = groupLakh(String(Math.round(n)));
  return bangla ? toBanglaDigits(s) : s;
}

export function formatPercent(ratio: number, digits = 2, bangla = false): string {
  const s = (ratio * 100).toFixed(digits) + '%';
  return bangla ? toBanglaDigits(s) : s;
}

// ---------- Amount in words ----------
const EN_ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function en99(n: number): string {
  if (n < 20) return EN_ONES[n];
  return EN_TENS[Math.floor(n / 10)] + (n % 10 ? '-' + EN_ONES[n % 10] : '');
}
function en999(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? EN_ONES[h] + ' Hundred' : '', r ? en99(r) : ''].filter(Boolean).join(' ');
}
/** Indian-system words: crore, lakh, thousand. */
export function numberToWordsEn(n: number): string {
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000);
  n %= 1_00_00_000;
  const lakh = Math.floor(n / 1_00_000);
  n %= 1_00_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(numberToWordsEn(crore) + ' Crore');
  if (lakh) parts.push(en99(lakh) + ' Lakh');
  if (thousand) parts.push(en99(thousand) + ' Thousand');
  if (n) parts.push(en999(n));
  return parts.join(' ');
}

const BN_0_99 = ['শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়', 'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ',
  'পনেরো', 'ষোলো', 'সতেরো', 'আঠারো', 'উনিশ', 'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ',
  'উনত্রিশ', 'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'উনচল্লিশ', 'চল্লিশ',
  'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'উনপঞ্চাশ', 'পঞ্চাশ',
  'একান্ন', 'বায়ান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'উনষাট', 'ষাট', 'একষট্টি', 'বাষট্টি',
  'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'উনসত্তর', 'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর',
  'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'উনআশি', 'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি',
  'ছিয়াশি', 'সাতাশি', 'আটাশি', 'উননব্বই', 'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই',
  'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই'];

export function numberToWordsBn(n: number): string {
  if (n === 0) return BN_0_99[0];
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000);
  n %= 1_00_00_000;
  const lakh = Math.floor(n / 1_00_000);
  n %= 1_00_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const hundred = Math.floor(n / 100);
  n %= 100;
  if (crore) parts.push(numberToWordsBn(crore) + ' কোটি');
  if (lakh) parts.push(BN_0_99[lakh] + ' লক্ষ');
  if (thousand) parts.push(BN_0_99[thousand] + ' হাজার');
  if (hundred) parts.push(BN_0_99[hundred] + 'শত');
  if (n) parts.push(BN_0_99[n]);
  return parts.join(' ');
}

export function amountInWords(p: Paisa, lang: 'en' | 'bn' = 'en'): string {
  const neg = p < 0;
  const abs = Math.abs(p);
  const tk = Math.floor(abs / 100);
  const ps = abs % 100;
  if (lang === 'bn') {
    let s = numberToWordsBn(tk) + ' টাকা';
    if (ps) s += ' ' + numberToWordsBn(ps) + ' পয়সা';
    return (neg ? 'ঋণাত্মক ' : '') + s + ' মাত্র';
  }
  let s = 'Taka ' + numberToWordsEn(tk);
  if (ps) s += ' and ' + numberToWordsEn(ps) + ' Paisa';
  return (neg ? 'Minus ' : '') + s + ' Only';
}
