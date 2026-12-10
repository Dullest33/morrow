import type { Repeat } from './types';
import { addDays, daysInMonth, parseYmd, startOfWeek, ymd, WEEKDAYS } from './date';

/** The next due date after `from` (YYYY-MM-DD) for the rule. */
export function nextDue(from: string, r: Repeat): string {
  const d = parseYmd(from);
  const n = Math.max(1, r.interval || 1);
  switch (r.freq) {
    case 'daily':
      return ymd(addDays(d, n));
    case 'weekly': {
      const days = r.byWeekday?.length ? [...r.byWeekday].sort() : null;
      if (!days) return ymd(addDays(d, 7 * n));
      const week = startOfWeek(d, 1).getTime();
      for (let i = 1; i < 7; i++) {
        const x = addDays(d, i);
        if (startOfWeek(x, 1).getTime() !== week) break;
        if (days.includes(x.getDay())) return ymd(x);
      }
      const nextWeek = addDays(startOfWeek(d, 1), 7 * n);
      for (let i = 0; i < 7; i++) {
        const x = addDays(nextWeek, i);
        if (days.includes(x.getDay())) return ymd(x);
      }
      return ymd(addDays(d, 7 * n));
    }
    case 'monthly': {
      const y = d.getFullYear();
      const m = d.getMonth() + n;
      const target = new Date(y, m, 1);
      target.setDate(Math.min(d.getDate(), daysInMonth(target.getFullYear(), target.getMonth())));
      return ymd(target);
    }
    case 'yearly': {
      const y = d.getFullYear() + n;
      const day = Math.min(d.getDate(), daysInMonth(y, d.getMonth()));
      return ymd(new Date(y, d.getMonth(), day));
    }
  }
}

/** First date on or after `from` that the rule allows (only matters for weekday rules). */
export function firstOccurrence(from: string, r: Repeat): string {
  if (r.freq !== 'weekly' || !r.byWeekday?.length) return from;
  const d = parseYmd(from);
  for (let i = 0; i < 7; i++) {
    const x = addDays(d, i);
    if (r.byWeekday.includes(x.getDay())) return ymd(x);
  }
  return from;
}

export function describeRepeat(r: Repeat): string {
  const n = r.interval || 1;
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq];
  let s: string;
  if (r.freq === 'weekly' && r.byWeekday?.length) {
    const sorted = [...r.byWeekday].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const isWeekdays = sorted.join() === '1,2,3,4,5';
    const names = isWeekdays ? 'weekday' : sorted.map((d) => WEEKDAYS[d]).join(', ');
    s = n === 1 ? `Every ${names}` : `Every ${n} weeks on ${names}`;
  } else {
    s = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  }
  return r.fromCompletion ? `${s} (after completion)` : s;
}
