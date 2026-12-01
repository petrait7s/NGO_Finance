import { diffDays, type ISODate } from './dates';
import { roundDiv, type Paisa } from './money';

export interface BalanceEvent {
  date: ISODate;
  /** Signed change: + deposit / interest, − withdrawal */
  delta: Paisa;
}

/** Average daily balance over [from, to) given opening balance at `from` and dated movements. */
export function averageDailyBalance(opening: Paisa, events: readonly BalanceEvent[], from: ISODate, to: ISODate): Paisa {
  const days = diffDays(to, from);
  if (days <= 0) return opening;
  const evs = events.filter((e) => e.date >= from && e.date < to).sort((a, b) => (a.date < b.date ? -1 : 1));
  let bal = opening;
  let cursor = from;
  let acc = 0;
  for (const e of evs) {
    acc += bal * diffDays(e.date, cursor);
    bal += e.delta;
    cursor = e.date;
  }
  acc += bal * diffDays(to, cursor);
  return roundDiv(acc, days);
}

/** Simple interest on average daily balance, actual/365. */
export function savingsInterest(adb: Paisa, rateBp: number, days: number): Paisa {
  if (adb <= 0 || days <= 0) return 0;
  return roundDiv(adb * rateBp * days, 10000 * 365);
}
