import { describe, expect, it } from 'vitest';
import { actions, getState } from './store';

describe('fresh start', () => {
  it('starts empty: only the Inbox, no sample content', () => {
    const s = getState();
    expect(s.lists.map((l) => l.id)).toEqual(['inbox']);
    expect([s.tasks, s.habits, s.filters, s.sections, s.focus].map((x) => x.length)).toEqual([0, 0, 0, 0, 0]);
  });

  it('erase all data returns to empty and records the deletions for sync', () => {
    actions.addTask({ title: 'temp' });
    expect(getState().tasks).toHaveLength(1);
    actions.resetAll();
    expect(getState().tasks).toHaveLength(0);
    expect(Object.keys(getState().tombstones ?? {}).some((k) => k.startsWith('tasks:'))).toBe(true);
  });
});
