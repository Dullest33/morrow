import { useSyncExternalStore } from 'react';
import type { FilterRule, FocusRecord, GroupMode, Habit, List, Priority, Section, State, Task, Timer, View, ViewMode } from './types';
import { diffDays, shiftYmd, todayYmd } from './date';
import { nextDue } from './recur';
import { stampLocalEdits } from './sync/core';

const KEY = 'planner.v1';
/** randomUUID needs a secure context; the Mac app's morrow:// origin may not count as one. */
export function uid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const INBOX = 'inbox';
export const LIST_COLORS = ['#3e6b4f', '#c2483a', '#d9932b', '#4f7bb5', '#8a5fb0', '#3f8f8a', '#a0705a', '#6b6b6b'];

export const EMPTY_RULE: FilterRule = { lists: [], tags: [], tagMode: 'any', priorities: [], date: 'any', keyword: '' };
const DEFAULT_SETTINGS: State['settings'] = { pomo: 25, shortBreak: 5, longBreak: 15, longEvery: 4, weekStart: 1, viewModes: {}, groupModes: {} };
/** Stable key for per-view settings (layout, grouping). */
export const viewKey = (v: View) => (v.kind === 'list' ? `list:${v.id}` : v.kind === 'tag' ? `tag:${v.tag}` : v.kind === 'filter' ? `filter:${v.id}` : v.kind);

const idleTimer: Timer = {
  mode: 'pomo', phase: 'focus', running: false, segmentStart: null, elapsed: 0,
  sessionStart: null, taskId: null, pomosDone: 0,
};

function makeTask(p: Partial<Task> & { title: string }): Task {
  return {
    id: uid(), listId: INBOX, sectionId: null, parentId: null, notes: '', priority: 0, start: null, due: null, time: null,
    tags: [], repeat: null, status: 'open', deleted: false, pinned: false, order: Date.now(),
    estPomos: 0, createdAt: Date.now(), completedAt: null, ...p,
  };
}

/** Fill in fields added after a backup or saved state was written. */
export function normalize(s: State): State {
  const lists = s.lists ?? [];
  return {
    ...s,
    lists: lists.some((l) => l.id === INBOX) ? lists : [{ id: INBOX, name: 'Inbox', color: '#6b6b6b' }, ...lists],
    habits: s.habits ?? [],
    focus: s.focus ?? [],
    timer: s.timer?.mode ? s.timer : idleTimer,
    tombstones: s.tombstones ?? {},
    sections: s.sections ?? [],
    filters: s.filters ?? [],
    tasks: (s.tasks ?? []).map((t) => (t.sectionId !== undefined && t.start !== undefined ? t : { ...t, sectionId: t.sectionId ?? null, start: t.start ?? null })),
    settings: { ...DEFAULT_SETTINGS, ...s.settings, viewModes: s.settings?.viewModes ?? {}, groupModes: s.settings?.groupModes ?? {} },
  };
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      if (s.version === 1) return normalize(s);
    }
  } catch { /* start empty */ }
  return emptyState();
}

let state: State = load();
const listeners = new Set<() => void>();
let saveHandle: number | undefined;
let dirty = false;

function flush() {
  clearTimeout(saveHandle);
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.error('Morrow: could not save', e); }
}
// Never lose the last edit when the tab is closed, reloaded or backgrounded.
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
if (!localStorage.getItem(KEY)) { dirty = true; flush(); }

const editListeners = new Set<() => void>();

/** Local edits are stamped for sync; `remote` updates (from the sync engine) are stored as received. */
function set(fn: (s: State) => State, remote = false) {
  const prev = state;
  const next = fn(state);
  if (next === prev) return;
  state = remote ? next : stampLocalEdits(prev, next);
  dirty = true;
  listeners.forEach((l) => l());
  if (!remote) editListeners.forEach((l) => l());
  clearTimeout(saveHandle);
  saveHandle = window.setTimeout(flush, 150);
}

/** For the sync engine: replace state without stamping it as a local edit. */
export function applySyncedState(fn: (s: State) => State) {
  set((s) => normalize(fn(s)), true);
}
/** Called after every local edit (used to schedule a sync). */
export function onLocalEdit(l: () => void): () => void {
  editListeners.add(l);
  return () => editListeners.delete(l);
}
/** A blank state for a device that takes all its data from the sync server. */
export function emptyState(): State {
  return normalize({ version: 1, lists: [], sections: [], filters: [], tasks: [], habits: [], focus: [], timer: idleTimer, settings: DEFAULT_SETTINGS, settingsUpdatedAt: 0, tombstones: {} });
}

export const getState = () => state;
export function useAppState(): State {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
}

const mapTasks = (fn: (t: Task) => Task) => set((s) => ({ ...s, tasks: s.tasks.map(fn) }));
const descendants = (s: State, id: string): Set<string> => {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of s.tasks) if (t.parentId && out.has(t.parentId) && !out.has(t.id)) { out.add(t.id); grew = true; }
  }
  return out;
};

export const actions = {
  addTask(p: Partial<Task> & { title: string }): string {
    const t = makeTask(p);
    if (t.parentId) {
      const parent = state.tasks.find((x) => x.id === t.parentId);
      if (parent) t.listId = parent.listId;
    }
    set((s) => ({ ...s, tasks: [...s.tasks, t] }));
    return t.id;
  },
  updateTask(id: string, patch: Partial<Task>) {
    mapTasks((t) => (t.id === id ? { ...t, ...patch } : t));
    if (patch.listId) {
      const ids = descendants(state, id);
      const keepSection = 'sectionId' in patch;
      mapTasks((t) => (ids.has(t.id) ? { ...t, listId: patch.listId!, sectionId: keepSection && t.id === id ? patch.sectionId ?? null : t.id === id ? null : t.sectionId } : t));
    }
    if (patch.start !== undefined || patch.due !== undefined) {
      // keep spans valid: start must not be after due, and needs a due date
      mapTasks((t) => (t.id === id && t.start && (!t.due || t.start >= t.due) ? { ...t, start: null } : t));
    }
  },
  /** Completing a repeating task logs a completed copy and moves the original to its next date. */
  toggleDone(id: string) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    if (t.status !== 'open') return actions.updateTask(id, { status: 'open', completedAt: null });
    if (t.repeat && t.due) {
      const base = t.repeat.fromCompletion ? todayYmd() : t.due;
      const next = nextDue(base, t.repeat);
      const record = { ...t, id: uid(), status: 'done' as const, completedAt: Date.now(), repeat: null };
      const kids = descendants(state, id);
      set((s) => ({
        ...s,
        tasks: [
          ...s.tasks.map((x) =>
            x.id === id ? { ...x, due: next } : kids.has(x.id) ? { ...x, status: 'open' as const, completedAt: null } : x),
          record,
        ],
      }));
      return;
    }
    actions.updateTask(id, { status: 'done', completedAt: Date.now() });
  },
  wontDo(id: string) {
    actions.updateTask(id, { status: 'wontdo', completedAt: Date.now() });
  },
  trash(id: string) {
    const ids = descendants(state, id);
    mapTasks((t) => (ids.has(t.id) ? { ...t, deleted: true } : t));
  },
  restore(id: string) {
    const ids = descendants(state, id);
    mapTasks((t) => (ids.has(t.id) ? { ...t, deleted: false } : t));
  },
  purge(id: string) {
    const ids = descendants(state, id);
    set((s) => ({ ...s, tasks: s.tasks.filter((t) => !ids.has(t.id)) }));
  },
  emptyTrash() {
    set((s) => ({ ...s, tasks: s.tasks.filter((t) => !t.deleted) }));
  },
  setPriority(id: string, priority: Priority) {
    actions.updateTask(id, { priority });
  },
  postponeOverdue() {
    const t = todayYmd();
    mapTasks((x) => (x.status === 'open' && !x.deleted && x.due && x.due < t ? { ...x, due: t } : x));
  },
  reorder(id: string, beforeId: string | null) {
    set((s) => {
      const sorted = [...s.tasks].sort((a, b) => a.order - b.order);
      const target = beforeId ? sorted.findIndex((t) => t.id === beforeId) : -1;
      const prev = target > 0 ? sorted[target - 1].order : (sorted[0]?.order ?? 0) - 1000;
      const order = beforeId ? (prev + sorted[target].order) / 2 : (sorted.at(-1)?.order ?? 0) + 1000;
      return { ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, order } : t)) };
    });
  },

  addList(name: string): string {
    const id = uid();
    set((s) => ({ ...s, lists: [...s.lists, { id, name, color: LIST_COLORS[s.lists.length % LIST_COLORS.length] }] }));
    return id;
  },
  updateList(id: string, patch: Partial<List>) {
    set((s) => ({ ...s, lists: s.lists.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  },
  deleteList(id: string) {
    if (id === INBOX) return;
    set((s) => ({
      ...s,
      lists: s.lists.filter((l) => l.id !== id),
      sections: s.sections.filter((x) => x.listId !== id),
      tasks: s.tasks.map((t) => (t.listId === id ? { ...t, listId: INBOX, deleted: true } : t)),
    }));
  },
  addSection(listId: string, name: string, beforeOrder?: number): string {
    const id = uid();
    set((s) => {
      const mine = s.sections.filter((x) => x.listId === listId).sort((a, b) => a.order - b.order);
      const order = beforeOrder ?? (mine.at(-1)?.order ?? -1) + 1;
      return { ...s, sections: [...s.sections, { id, listId, name, order }] };
    });
    return id;
  },
  updateSection(id: string, patch: Partial<Section>) {
    set((s) => ({ ...s, sections: s.sections.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },
  /** Swap a section with its neighbour (dir -1 = left, 1 = right). */
  moveSection(id: string, dir: -1 | 1) {
    set((s) => {
      const sec = s.sections.find((x) => x.id === id);
      if (!sec) return s;
      const mine = s.sections.filter((x) => x.listId === sec.listId).sort((a, b) => a.order - b.order);
      const i = mine.findIndex((x) => x.id === id);
      const other = mine[i + dir];
      if (!other) return s;
      return { ...s, sections: s.sections.map((x) => (x.id === id ? { ...x, order: other.order } : x.id === other.id ? { ...x, order: sec.order } : x)) };
    });
  },
  /** Remove a section; its tasks stay in the list without a section. */
  deleteSection(id: string) {
    set((s) => ({
      ...s,
      sections: s.sections.filter((x) => x.id !== id),
      tasks: s.tasks.map((t) => (t.sectionId === id ? { ...t, sectionId: null } : t)),
    }));
  },

  addFilter(name: string, rule: FilterRule): string {
    const id = uid();
    set((s) => ({ ...s, filters: [...s.filters, { id, name, rule }] }));
    return id;
  },
  updateFilter(id: string, name: string, rule: FilterRule) {
    set((s) => ({ ...s, filters: s.filters.map((f) => (f.id === id ? { ...f, name, rule } : f)) }));
  },
  deleteFilter(id: string) {
    set((s) => ({ ...s, filters: s.filters.filter((f) => f.id !== id) }));
  },
  setViewMode(view: View, mode: ViewMode) {
    set((s) => ({ ...s, settings: { ...s.settings, viewModes: { ...s.settings.viewModes, [viewKey(view)]: mode } } }));
  },
  setGroupMode(view: View, mode: GroupMode) {
    set((s) => ({ ...s, settings: { ...s.settings, groupModes: { ...s.settings.groupModes, [viewKey(view)]: mode } } }));
  },

  renameTag(from: string, to: string) {
    const clean = to.trim().toLowerCase().replace(/\s+/g, '-');
    if (!clean) return;
    mapTasks((t) => (t.tags.includes(from) ? { ...t, tags: [...new Set(t.tags.map((x) => (x === from ? clean : x)))] } : t));
  },

  addHabit(h: Omit<Habit, 'id' | 'log' | 'archived' | 'createdAt'>): string {
    const id = uid();
    set((s) => ({ ...s, habits: [...s.habits, { ...h, id, log: {}, archived: false, createdAt: todayYmd() }] }));
    return id;
  },
  updateHabit(id: string, patch: Partial<Habit>) {
    set((s) => ({ ...s, habits: s.habits.map((h) => (h.id === id ? { ...h, ...patch } : h)) }));
  },
  deleteHabit(id: string) {
    set((s) => ({ ...s, habits: s.habits.filter((h) => h.id !== id) }));
  },
  /** Tap once: +1 step toward the goal; tapping a finished habit clears the day. */
  checkIn(id: string, date: string) {
    set((s) => ({
      ...s,
      habits: s.habits.map((h) => {
        if (h.id !== id) return h;
        const cur = h.log[date] ?? 0;
        const log = { ...h.log };
        if (cur >= h.goal) delete log[date];
        else log[date] = h.goal <= 1 ? 1 : Math.min(h.goal, cur + Math.max(1, Math.round(h.goal / 5)));
        return { ...h, log };
      }),
    }));
  },
  setHabitValue(id: string, date: string, value: number) {
    set((s) => ({
      ...s,
      habits: s.habits.map((h) => {
        if (h.id !== id) return h;
        const log = { ...h.log };
        if (value <= 0) delete log[date];
        else log[date] = value;
        return { ...h, log };
      }),
    }));
  },

  setTimer(patch: Partial<Timer>) {
    set((s) => ({ ...s, timer: { ...s.timer, ...patch } }));
  },
  addFocus(r: Omit<FocusRecord, 'id'>) {
    set((s) => ({ ...s, focus: [{ ...r, id: uid() }, ...s.focus] }));
  },
  deleteFocus(id: string) {
    set((s) => ({ ...s, focus: s.focus.filter((f) => f.id !== id) }));
  },
  updateSettings(patch: Partial<State['settings']>) {
    set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  },
  /** Erase everything (with sync on, the deletions reach other devices too). */
  resetAll() {
    set(() => emptyState());
  },
  exportJson(): string {
    return JSON.stringify(state, null, 2);
  },
  importJson(json: string) {
    const s = JSON.parse(json) as State;
    if (s.version !== 1 || !Array.isArray(s.tasks)) throw new Error('Not a Morrow backup');
    set(() => normalize(s));
  },
};

// ---------- derived helpers ----------

export const isLive = (t: Task) => !t.deleted && t.status === 'open';
export const isOverdue = (t: Task, today = todayYmd()) => isLive(t) && !!t.due && t.due < today;

export function habitScheduled(h: Habit, date: string): boolean {
  const day = new Date(date + 'T00:00').getDay();
  return h.days.includes(day) && date >= h.createdAt;
}
export const habitDone = (h: Habit, date: string) => (h.log[date] ?? 0) >= h.goal;

export function habitStreak(h: Habit, today = todayYmd()): number {
  let d = habitDone(h, today) ? today : shiftYmd(today, -1);
  let n = 0;
  for (let i = 0; i < 3660 && d >= h.createdAt; i++, d = shiftYmd(d, -1)) {
    if (!habitScheduled(h, d)) continue;
    if (!habitDone(h, d)) break;
    n++;
  }
  return n;
}

export function habitBestStreak(h: Habit, today = todayYmd()): number {
  let best = 0;
  let cur = 0;
  const span = Math.min(3660, diffDays(today, h.createdAt));
  for (let i = span; i >= 0; i--) {
    const d = shiftYmd(today, -i);
    if (!habitScheduled(h, d)) continue;
    if (habitDone(h, d)) best = Math.max(best, ++cur);
    else if (d !== today) cur = 0;
  }
  return best;
}

export const allTags = (s: State) =>
  [...new Set(s.tasks.filter((t) => !t.deleted).flatMap((t) => t.tags))].sort();
