import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from './parse';
import { nextDue, describeRepeat } from './recur';

const lists = [
  { id: 'inbox', name: 'Inbox', color: '' },
  { id: 'w', name: 'Work', color: '' },
  { id: 'p', name: 'Side Project', color: '' },
];
// Thursday 10 Dec 2026
const T = '2026-12-10';
const p = (s: string) => parseQuickAdd(s, lists, T);

describe('parseQuickAdd', () => {
  it('leaves plain titles alone', () => {
    expect(p('Buy milk')).toMatchObject({ title: 'Buy milk', due: null, time: null, tags: [], priority: null });
  });
  it('relative days', () => {
    expect(p('call mum tomorrow').due).toBe('2026-12-11');
    expect(p('today review PR').title).toBe('review PR');
    expect(p('pay rent in 3 days').due).toBe('2026-12-13');
    expect(p('dentist in 2 weeks').due).toBe('2026-12-24');
  });
  it('weekdays', () => {
    expect(p('gym mon').due).toBe('2026-12-14');
    expect(p('standup thursday').due).toBe('2026-12-17'); // the coming Thursday, not today
    expect(p('standup this thu').due).toBe('2026-12-10');
    expect(p('retro next fri').due).toBe('2026-12-18');
    expect(p('plan next week').due).toBe('2026-12-14');
  });
  it('month dates roll to next year when past', () => {
    expect(p('party dec 24').due).toBe('2026-12-24');
    expect(p('taxes 3 mar').due).toBe('2027-03-03');
    expect(p('old thing nov 1').due).toBe('2027-11-01');
    expect(p('bad feb 30').title).toBe('bad feb 30');
  });
  it('times', () => {
    expect(p('meeting tomorrow at 3pm')).toMatchObject({ title: 'meeting', due: '2026-12-11', time: '15:00' });
    expect(p('call 9:30am')).toMatchObject({ due: T, time: '09:30' });
    expect(p('lunch at noon').time).toBe('12:00');
    expect(p('sync 14:45').time).toBe('14:45');
    expect(p('tea at 4').time).toBe('16:00');
  });
  it('tags, priority, list', () => {
    const r = p('Write report #work #Q4 !high @work');
    expect(r).toMatchObject({ title: 'Write report', tags: ['work', 'q4'], priority: 5, listId: 'w' });
    expect(p('x !2').priority).toBe(3);
    expect(p('x @side').listId).toBe('p');
    expect(p('email @nobody').title).toBe('email @nobody');
  });
  it('repeats', () => {
    expect(p('water plants every day').repeat).toEqual({ freq: 'daily', interval: 1 });
    expect(p('review every 2 weeks').repeat).toEqual({ freq: 'weekly', interval: 2 });
    const r = p('run every mon and wed');
    expect(r.repeat).toEqual({ freq: 'weekly', interval: 1, byWeekday: [1, 3] });
    expect(r.due).toBe('2026-12-14');
    expect(p('standup weekdays').due).toBe(T);
    expect(p('rent monthly').title).toBe('rent');
  });
});

describe('nextDue', () => {
  it('daily / monthly clamp / yearly leap', () => {
    expect(nextDue('2026-12-31', { freq: 'daily', interval: 1 })).toBe('2027-01-01');
    expect(nextDue('2027-01-31', { freq: 'monthly', interval: 1 })).toBe('2027-02-28');
    expect(nextDue('2028-02-29', { freq: 'yearly', interval: 1 })).toBe('2029-02-28');
  });
  it('weekly with weekdays and interval', () => {
    const mw = { freq: 'weekly' as const, interval: 1, byWeekday: [1, 3] };
    expect(nextDue('2026-12-14', mw)).toBe('2026-12-16');
    expect(nextDue('2026-12-16', mw)).toBe('2026-12-21');
    expect(nextDue('2026-12-16', { ...mw, interval: 2 })).toBe('2026-12-28');
    expect(describeRepeat({ freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5] })).toBe('Every weekday');
  });
});
