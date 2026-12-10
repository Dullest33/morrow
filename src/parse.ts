import type { List, Priority, Repeat } from './types';
import { addDays, parseYmd, startOfWeek, todayYmd, ymd } from './date';
import { firstOccurrence } from './recur';

export interface Parsed {
  title: string;
  due: string | null;
  time: string | null;
  tags: string[];
  priority: Priority | null;
  listId: string | null;
  repeat: Repeat | null;
}

const DAY_NAMES: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5, sat: 6, saturday: 6,
};
const DAY_RE = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';
const MONTH_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const MONTH_IDX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
};

function nextWeekday(from: Date, day: number, includeToday = false): Date {
  const delta = (day - from.getDay() + 7) % 7;
  return addDays(from, delta === 0 && !includeToday ? 7 : delta);
}

function monthDay(month: number, day: number, ref: Date): string | null {
  if (day < 1 || day > 31) return null;
  let d = new Date(ref.getFullYear(), month, day);
  if (d.getMonth() !== month) return null;
  if (ymd(d) < ymd(ref)) d = new Date(ref.getFullYear() + 1, month, day);
  return ymd(d);
}

function to24(h: number, m: number, ampm?: string): string | null {
  if (ampm) {
    if (h < 1 || h > 12) return null;
    if (ampm === 'pm' && h !== 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
  }
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Pulls dates, times, repeats, #tags, !priority and @list out of a quick-add line.
 * Everything recognised is removed from the title.
 */
export function parseQuickAdd(input: string, lists: List[], today = todayYmd()): Parsed {
  const ref = parseYmd(today);
  let s = ` ${input} `;
  const out: Parsed = { title: '', due: null, time: null, tags: [], priority: null, listId: null, repeat: null };

  const take = (re: RegExp, fn: (m: RegExpExecArray) => boolean | void) => {
    const m = re.exec(s);
    if (!m) return;
    if (fn(m) === false) return;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
  };

  // --- repeat ---
  take(/\s(?:every\s+weekdays?|weekdays)(?=\s)/i, () => {
    out.repeat = { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] };
  });
  if (!out.repeat)
    take(new RegExp(`\\severy\\s+(${DAY_RE}(?:\\s*(?:,|and|&)\\s*${DAY_RE})*)(?=\\s)`, 'i'), (m) => {
      const days = m[1].split(/\s*(?:,|and|&)\s*/i).map((d) => DAY_NAMES[d.toLowerCase()]);
      if (days.some((d) => d === undefined)) return false;
      out.repeat = { freq: 'weekly', interval: 1, byWeekday: [...new Set(days)] };
    });
  if (!out.repeat)
    take(/\severy\s+(?:(\d+)\s+)?(day|week|month|year)s?(?=\s)/i, (m) => {
      const freq = ({ day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' } as const)[
        m[2].toLowerCase() as 'day' | 'week' | 'month' | 'year'
      ];
      out.repeat = { freq, interval: m[1] ? Number(m[1]) : 1 };
    });
  if (!out.repeat)
    take(/\s(daily|weekly|monthly|yearly|annually)(?=\s)/i, (m) => {
      const w = m[1].toLowerCase();
      out.repeat = { freq: w === 'annually' ? 'yearly' : (w as Repeat['freq']), interval: 1 };
    });

  // --- dates ---
  const setDue = (d: string) => { if (!out.due) out.due = d; };
  take(/\s(today|tod|tonight)(?=\s)/i, (m) => {
    setDue(today);
    if (m[1].toLowerCase() === 'tonight' && !out.time) out.time = '20:00';
  });
  take(/\s(tomorrow|tmrw?|tmr)(?=\s)/i, () => setDue(ymd(addDays(ref, 1))));
  take(/\s(?:the\s+)?day\s+after\s+tomorrow(?=\s)/i, () => setDue(ymd(addDays(ref, 2))));
  take(/\sin\s+(\d+)\s+(day|week|month)s?(?=\s)/i, (m) => {
    const n = Number(m[1]);
    const u = m[2].toLowerCase();
    if (u === 'day') setDue(ymd(addDays(ref, n)));
    else if (u === 'week') setDue(ymd(addDays(ref, 7 * n)));
    else setDue(ymd(new Date(ref.getFullYear(), ref.getMonth() + n, ref.getDate())));
  });
  take(/\snext\s+week(?=\s)/i, () => setDue(ymd(nextWeekday(ref, 1))));
  take(/\snext\s+month(?=\s)/i, () => setDue(ymd(new Date(ref.getFullYear(), ref.getMonth() + 1, 1))));
  take(/\s(\d{4})-(\d{2})-(\d{2})(?=\s)/, (m) => {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getMonth() !== Number(m[2]) - 1) return false;
    setDue(ymd(d));
  });
  take(new RegExp(`\\s(?:on\\s+)?${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?=\\s)`, 'i'), (m) => {
    const d = monthDay(MONTH_IDX[m[1].toLowerCase()], Number(m[2]), ref);
    if (!d) return false;
    setDue(d);
  });
  take(new RegExp(`\\s(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE}(?=\\s)`, 'i'), (m) => {
    const d = monthDay(MONTH_IDX[m[2].toLowerCase()], Number(m[1]), ref);
    if (!d) return false;
    setDue(d);
  });
  take(new RegExp(`\\s(?:on\\s+)?(next\\s+|this\\s+)?${DAY_RE}(?=\\s)`, 'i'), (m) => {
    const day = DAY_NAMES[m[2].toLowerCase()];
    const mod = m[1]?.trim().toLowerCase();
    // "next fri" = Friday of next (Monday-start) week; "fri" = the coming Friday; "this fri" may be today
    const d = mod === 'next'
      ? addDays(startOfWeek(ref, 1), 7 + ((day + 6) % 7))
      : nextWeekday(ref, day, mod === 'this');
    setDue(ymd(d));
  });

  // --- time ---
  take(/\s(?:at\s+)?(noon|midnight)(?=\s)/i, (m) => {
    out.time = m[1].toLowerCase() === 'noon' ? '12:00' : '00:00';
  });
  if (!out.time)
    take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s)/i, (m) => {
      const t = to24(Number(m[1]), Number(m[2] ?? 0), m[3].toLowerCase());
      if (!t) return false;
      out.time = t;
    });
  if (!out.time)
    take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, (m) => {
      out.time = to24(Number(m[1]), Number(m[2]));
    });
  if (!out.time)
    take(/\sat\s+(\d{1,2})(?=\s)/i, (m) => {
      let h = Number(m[1]);
      if (h > 23) return false;
      if (h >= 1 && h <= 7) h += 12; // "at 3" almost always means the afternoon
      out.time = to24(h, 0);
    });

  // --- tags, priority, list ---
  let tagMatch: RegExpExecArray | null;
  const tagRe = /\s#([\p{L}\p{N}_\-/]+)(?=\s)/u;
  while ((tagMatch = tagRe.exec(s))) {
    const tag = tagMatch[1].toLowerCase();
    if (!out.tags.includes(tag)) out.tags.push(tag);
    s = s.slice(0, tagMatch.index) + ' ' + s.slice(tagMatch.index + tagMatch[0].length);
  }
  take(/\s!(high|hi|h|1|medium|med|m|2|low|lo|l|3|none|0)(?=\s)/i, (m) => {
    const v = m[1].toLowerCase();
    out.priority = /^(high|hi|h|1)$/.test(v) ? 5 : /^(medium|med|m|2)$/.test(v) ? 3 : /^(low|lo|l|3)$/.test(v) ? 1 : 0;
  });
  take(/\s[@^]([\p{L}\p{N}_\-]+)(?=\s)/u, (m) => {
    const key = m[1].toLowerCase();
    const list = lists.find((l) => l.name.toLowerCase().replace(/\s+/g, '') === key)
      ?? lists.find((l) => l.name.toLowerCase().replace(/\s+/g, '').startsWith(key));
    if (!list) return false;
    out.listId = list.id;
  });

  if (out.repeat && !out.due) out.due = firstOccurrence(today, out.repeat);
  if (out.repeat && out.due) out.due = firstOccurrence(out.due, out.repeat);
  if (out.time && !out.due) out.due = today;

  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}
