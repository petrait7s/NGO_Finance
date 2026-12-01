/** Date utilities on ISO "YYYY-MM-DD" strings, timezone-safe (computed in UTC). */
export type ISODate = string;

export function toISODate(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}
export function parseISO(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
/** Local calendar "today" (device timezone) as ISO date. */
export function today(): ISODate {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(s: ISODate, n: number): ISODate {
  const d = parseISO(s);
  d.setUTCDate(d.getUTCDate() + n);
  return toISODate(d);
}
export function addMonths(s: ISODate, n: number): ISODate {
  const d = parseISO(s);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return toISODate(d);
}
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86400000);
}
/** 0 = Sunday … 5 = Friday, 6 = Saturday */
export function weekday(s: ISODate): number {
  return parseISO(s).getUTCDay();
}
export function monthKey(s: ISODate): string {
  return s.slice(0, 7);
}
export function startOfMonth(s: ISODate): ISODate {
  return s.slice(0, 7) + '-01';
}
export function endOfMonth(s: ISODate): ISODate {
  return addDays(addMonths(startOfMonth(s), 1), -1);
}
/** Next date on/after `s` falling on weekday `wd`. */
export function nextWeekday(s: ISODate, wd: number): ISODate {
  const cur = weekday(s);
  return addDays(s, (wd - cur + 7) % 7);
}
export function maxDate(a: ISODate, b: ISODate) {
  return a > b ? a : b;
}
export function minDate(a: ISODate, b: ISODate) {
  return a < b ? a : b;
}
/** Bangladesh fiscal year (July–June) label, e.g. "2025-26". */
export function fiscalYear(s: ISODate): string {
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  const start = m >= 7 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
export function fiscalYearStart(s: ISODate): ISODate {
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(5, 7));
  return `${m >= 7 ? y : y - 1}-07-01`;
}

export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAYS_BN = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const BN_DIG = '০১২৩৪৫৬৭৮৯';
const bnNum = (n: number | string) => String(n).replace(/\d/g, (d) => BN_DIG[Number(d)]);

export function formatDate(s: ISODate | null | undefined, lang: 'en' | 'bn' = 'en', banglaDigits = false): string {
  if (!s) return '';
  const d = parseISO(s.slice(0, 10));
  const day = d.getUTCDate();
  const mon = d.getUTCMonth();
  const y = d.getUTCFullYear();
  if (lang === 'bn') return `${bnNum(day)} ${MONTHS_BN[mon]} ${bnNum(y)}`;
  const out = `${String(day).padStart(2, '0')} ${MONTHS_EN[mon]} ${y}`;
  return banglaDigits ? bnNum(out) : out;
}

export function formatMonth(m: string, lang: 'en' | 'bn' = 'en'): string {
  const [y, mm] = m.split('-').map(Number);
  return lang === 'bn' ? `${MONTHS_BN[mm - 1]} ${bnNum(y)}` : `${MONTHS_EN[mm - 1]} ${y}`;
}

// ---------- Bangla calendar (Bangabda, revised 2019 Bangladesh calendar) ----------
const BANGLA_MONTHS = ['বৈশাখ', 'জ্যৈষ্ঠ', 'আষাঢ়', 'শ্রাবণ', 'ভাদ্র', 'আশ্বিন', 'কার্তিক', 'অগ্রহায়ণ', 'পৌষ', 'মাঘ', 'ফাল্গুন', 'চৈত্র'];

/** Bangabda date per the 2019 revision: Boishakh 1 = 14 April; first 6 months 31 days, Falgun 29/30, others 30. */
export function toBanglaCalendar(s: ISODate): { day: number; month: number; year: number; label: string } {
  const d = parseISO(s);
  const gy = d.getUTCFullYear();
  const newYear = Date.UTC(gy, 3, 14);
  const byStartGreg = d.getTime() >= newYear ? gy : gy - 1;
  let days = Math.round((d.getTime() - Date.UTC(byStartGreg, 3, 14)) / 86400000);
  const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const lens = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, leap(byStartGreg + 1) ? 30 : 29, 30];
  let m = 0;
  while (m < 11 && days >= lens[m]) days -= lens[m++];
  const year = byStartGreg - 593;
  const day = days + 1;
  return { day, month: m, year, label: `${bnNum(day)} ${BANGLA_MONTHS[m]} ${bnNum(year)} বঙ্গাব্দ` };
}
