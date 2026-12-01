import { formatDate, formatMoney, formatNumber, formatPercent, toBanglaDigits, WEEKDAYS_BN, WEEKDAYS_EN, formatMonth } from '@microflow/core';
import { useApp } from './store';

export function useFmt() {
  const lang = useApp((s) => s.lang);
  const bd = useApp((s) => s.banglaDigits) || lang === 'bn';
  return {
    lang,
    money: (p: number | null | undefined, o: { decimals?: boolean; compact?: boolean; symbol?: boolean } = {}) => formatMoney(p ?? 0, { bangla: bd, decimals: o.decimals ?? false, compact: o.compact, symbol: o.symbol ?? true }),
    money2: (p: number | null | undefined) => formatMoney(p ?? 0, { bangla: bd, decimals: true }),
    num: (n: number | null | undefined) => formatNumber(n ?? 0, bd),
    pct: (r: number, d = 1) => formatPercent(r, d, bd),
    date: (d: string | null | undefined) => (d ? (lang === 'bn' ? formatDate(d, 'bn') : formatDate(d, 'en', bd)) : '—'),
    month: (m: string) => formatMonth(m, lang),
    day: (n: number) => (lang === 'bn' ? WEEKDAYS_BN[n] : WEEKDAYS_EN[n]),
    digits: (s: string | number) => (bd ? toBanglaDigits(String(s)) : String(s)),
    time: (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—'),
  };
}
