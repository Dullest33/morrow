import { describe, expect, it } from 'vitest';
import type { State, Task } from './types';
import { EMPTY_RULE, getState, normalize } from './store';
import { groupTasks, matchesRule, viewDefaults } from './queries';
import { applyDrag, spanOf } from './components/TimelineView';

const T = '2026-12-10'; // Thursday
const task = (p: Partial<Task>): Task => ({
  id: Math.random().toString(36), listId: 'inbox', sectionId: null, parentId: null, title: 't', notes: '',
  priority: 0, start: null, due: null, time: null, tags: [], repeat: null, status: 'open', deleted: false,
  pinned: false, order: 0, estPomos: 0, createdAt: 0, completedAt: null, ...p,
});

describe('matchesRule', () => {
  const r = EMPTY_RULE;
  it('empty rule matches everything', () => expect(matchesRule(task({}), r, T)).toBe(true));
  it('lists, priorities, keyword', () => {
    expect(matchesRule(task({ listId: 'w' }), { ...r, lists: ['w'] }, T)).toBe(true);
    expect(matchesRule(task({ listId: 'x' }), { ...r, lists: ['w'] }, T)).toBe(false);
    expect(matchesRule(task({ priority: 3 }), { ...r, priorities: [5, 3] }, T)).toBe(true);
    expect(matchesRule(task({ priority: 1 }), { ...r, priorities: [5, 3] }, T)).toBe(false);
    expect(matchesRule(task({ title: 'Write Report' }), { ...r, keyword: 'report' }, T)).toBe(true);
    expect(matchesRule(task({ notes: 'see report' }), { ...r, keyword: 'report' }, T)).toBe(true);
  });
  it('tags any / all', () => {
    const t = task({ tags: ['a', 'b'] });
    expect(matchesRule(t, { ...r, tags: ['a', 'z'] }, T)).toBe(true);
    expect(matchesRule(t, { ...r, tags: ['a', 'z'], tagMode: 'all' }, T)).toBe(false);
    expect(matchesRule(t, { ...r, tags: ['a', 'b'], tagMode: 'all' }, T)).toBe(true);
  });
  it('date rules', () => {
    const at = (due: string | null) => task({ due });
    expect(matchesRule(at('2026-12-09'), { ...r, date: 'overdue' }, T)).toBe(true);
    expect(matchesRule(at(T), { ...r, date: 'overdue' }, T)).toBe(false);
    expect(matchesRule(at('2026-12-09'), { ...r, date: 'today' }, T)).toBe(true);
    expect(matchesRule(at('2026-12-11'), { ...r, date: 'tomorrow' }, T)).toBe(true);
    expect(matchesRule(at('2026-12-16'), { ...r, date: 'next7' }, T)).toBe(true);
    expect(matchesRule(at('2026-12-17'), { ...r, date: 'next7' }, T)).toBe(false);
    expect(matchesRule(at('2026-12-13'), { ...r, date: 'thisweek' }, T, 1)).toBe(true); // Sunday ends a Mon-start week
    expect(matchesRule(at('2026-12-14'), { ...r, date: 'thisweek' }, T, 1)).toBe(false);
    expect(matchesRule(at(null), { ...r, date: 'nodate' }, T)).toBe(true);
    expect(matchesRule(at(null), { ...r, date: 'dated' }, T)).toBe(false);
  });
});

describe('timeline drag', () => {
  it('span falls back to due', () => {
    expect(spanOf({ start: null, due: T })).toEqual([T, T]);
    expect(spanOf({ start: '2026-12-08', due: T })).toEqual(['2026-12-08', T]);
    expect(spanOf({ start: null, due: null })).toBeNull();
  });
  it('move shifts both ends', () => {
    expect(applyDrag('2026-12-08', T, 'move', 3)).toEqual({ start: '2026-12-11', due: '2026-12-13' });
    expect(applyDrag(T, T, 'move', -1)).toEqual({ start: null, due: '2026-12-09' });
  });
  it('resize clamps and collapses single days', () => {
    expect(applyDrag(T, T, 'end', 2)).toEqual({ start: T, due: '2026-12-12' });
    expect(applyDrag('2026-12-08', T, 'start', 5)).toEqual({ start: null, due: T });
    expect(applyDrag('2026-12-08', T, 'end', -9)).toEqual({ start: null, due: '2026-12-08' });
  });
});

describe('grouping for boards', () => {
  const base = normalize({ ...getState(), lists: [{ id: 'w', name: 'Work', color: '' }], sections: [
    { id: 's2', listId: 'w', name: 'Doing', order: 1 }, { id: 's1', listId: 'w', name: 'Todo', order: 0 },
  ], tasks: [] } as State);
  const tasks = [task({ listId: 'w', sectionId: 's2', title: 'a' }), task({ listId: 'w', sectionId: 'gone', title: 'b' })];
  it('sections in order, unknown section falls back to "No section"', () => {
    const g = groupTasks(tasks, 'section', base, { kind: 'list', id: 'w' }, T, true);
    expect(g.map((x) => x.title)).toEqual(['No section', 'Todo', 'Doing']);
    expect(g.map((x) => x.tasks.map((t) => t.title))).toEqual([['b'], [], ['a']]);
    expect(g[2].patch).toEqual({ sectionId: 's2' });
  });
  it('priority board keeps empty columns with drop patches', () => {
    const g = groupTasks([task({ priority: 5 })], 'priority', base, { kind: 'all' }, T, true);
    expect(g.map((x) => x.patch?.priority)).toEqual([5, 3, 1, 0]);
  });
  it('filter quick-add defaults only use unambiguous parts', () => {
    const s = { ...base, filters: [{ id: 'f', name: 'x', rule: { ...EMPTY_RULE, lists: ['w'], priorities: [5, 3] as const, date: 'next7' as const } }] } as unknown as State;
    expect(viewDefaults(s, { kind: 'filter', id: 'f' }, T)).toEqual({ listId: 'w', due: T });
  });
});

describe('normalize', () => {
  it('upgrades older saved state', () => {
    const old = { version: 1, lists: [], tasks: [{ id: 'x', title: 'old' }], habits: [], focus: [], timer: {}, settings: { pomo: 30 } } as unknown as State;
    const s = normalize(old);
    expect(s.sections).toEqual([]);
    expect(s.filters).toEqual([]);
    expect(s.tasks[0]).toMatchObject({ sectionId: null, start: null });
    expect(s.settings).toMatchObject({ pomo: 30, shortBreak: 5, viewModes: {}, groupModes: {} });
  });
});
