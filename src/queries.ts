import type { FilterRule, GroupMode, State, Task, View } from './types';
import { diffDays, friendlyDate, longDate, parseYmd, shiftYmd, startOfWeek, todayYmd, ymd } from './date';
import { isLive, viewKey } from './store';

export type { GroupMode };

export interface Group {
  key: string;
  title: string;
  tasks: Task[];
  tone?: 'danger';
  /** applied to a task dropped into this group, and used as quick-add defaults */
  patch?: Partial<Task>;
  /** section groups can be renamed / reordered / deleted */
  sectionId?: string;
  color?: string;
}

export function viewTitle(view: View, s: State): string {
  switch (view.kind) {
    case 'today': return 'Today';
    case 'next7': return 'Next 7 days';
    case 'all': return 'All tasks';
    case 'list': return s.lists.find((l) => l.id === view.id)?.name ?? 'List';
    case 'tag': return `#${view.tag}`;
    case 'filter': return s.filters.find((f) => f.id === view.id)?.name ?? 'Filter';
    case 'completed': return 'Completed';
    case 'trash': return 'Trash';
    case 'search': return `Search “${view.q}”`;
    case 'calendar': return 'Calendar';
    case 'matrix': return 'Priority matrix';
    case 'focus': return 'Focus';
    case 'habits': return 'Habits';
  }
}

/** Does an open task satisfy a saved filter? */
export function matchesRule(t: Task, r: FilterRule, today = todayYmd(), weekStart: 0 | 1 = 1): boolean {
  if (r.lists.length && !r.lists.includes(t.listId)) return false;
  if (r.priorities.length && !r.priorities.includes(t.priority)) return false;
  if (r.tags.length) {
    const has = (g: string) => t.tags.includes(g);
    if (r.tagMode === 'all' ? !r.tags.every(has) : !r.tags.some(has)) return false;
  }
  if (r.keyword.trim()) {
    const q = r.keyword.trim().toLowerCase();
    if (!t.title.toLowerCase().includes(q) && !t.notes.toLowerCase().includes(q)) return false;
  }
  const d = t.due;
  switch (r.date) {
    case 'any': return true;
    case 'nodate': return !d;
    case 'dated': return !!d;
    case 'overdue': return !!d && d < today;
    case 'today': return !!d && d <= today;
    case 'tomorrow': return d === shiftYmd(today, 1);
    case 'next7': return !!d && d <= shiftYmd(today, 6);
    case 'thisweek': {
      const end = ymd(startOfWeek(parseYmd(today), weekStart));
      return !!d && d <= shiftYmd(end, 6);
    }
  }
}

export function describeRule(r: FilterRule, s: State): string {
  const parts: string[] = [];
  if (r.lists.length) parts.push(r.lists.map((id) => s.lists.find((l) => l.id === id)?.name ?? '?').join(' or '));
  if (r.tags.length) parts.push(r.tags.map((g) => `#${g}`).join(r.tagMode === 'all' ? ' and ' : ' or '));
  if (r.priorities.length) parts.push(r.priorities.map((p) => ({ 5: 'high', 3: 'medium', 1: 'low', 0: 'no' })[p]).join('/') + ' priority');
  const dates: Record<string, string> = { overdue: 'overdue', today: 'due today or earlier', tomorrow: 'due tomorrow', next7: 'due within 7 days', thisweek: 'due this week', dated: 'with a date', nodate: 'without a date' };
  if (r.date !== 'any') parts.push(dates[r.date]);
  if (r.keyword.trim()) parts.push(`containing “${r.keyword.trim()}”`);
  return parts.length ? parts.join(' · ') : 'All open tasks';
}

/** Tasks matching a task-list view (before subtask nesting). */
export function tasksForView(s: State, view: View, today = todayYmd()): Task[] {
  const live = s.tasks.filter(isLive);
  switch (view.kind) {
    case 'today': return live.filter((t) => t.due && t.due <= today);
    case 'next7': return live.filter((t) => t.due && t.due <= shiftYmd(today, 6));
    case 'all': return live;
    case 'list': return live.filter((t) => t.listId === view.id);
    case 'tag': return live.filter((t) => t.tags.includes(view.tag));
    case 'filter': {
      const f = s.filters.find((x) => x.id === view.id);
      return f ? live.filter((t) => matchesRule(t, f.rule, today, s.settings.weekStart)) : [];
    }
    case 'completed':
      return s.tasks.filter((t) => !t.deleted && t.status !== 'open').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    case 'trash': return s.tasks.filter((t) => t.deleted);
    case 'search': {
      const q = view.q.toLowerCase();
      return s.tasks.filter((t) => !t.deleted && (t.title.toLowerCase().includes(q) || t.notes.toLowerCase().includes(q) || t.tags.some((g) => g.includes(q))));
    }
    default: return [];
  }
}

export function countFor(s: State, view: View): number {
  return topLevel(tasksForView(s, view)).length;
}

export const compareTasks = (a: Task, b: Task) =>
  Number(b.pinned) - Number(a.pinned) ||
  (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
  (a.time ?? '99').localeCompare(b.time ?? '99') ||
  b.priority - a.priority ||
  a.order - b.order;

/** Split matches into top-level rows; a match whose parent is also visible renders nested instead. */
export function topLevel(tasks: Task[]): Task[] {
  const ids = new Set(tasks.map((t) => t.id));
  return tasks.filter((t) => !t.parentId || !ids.has(t.parentId));
}

export function childrenMap(s: State, includeClosed: boolean): Map<string, Task[]> {
  const m = new Map<string, Task[]>();
  for (const t of s.tasks) {
    if (!t.parentId || t.deleted) continue;
    if (!includeClosed && t.status !== 'open') continue;
    const arr = m.get(t.parentId) ?? [];
    arr.push(t);
    m.set(t.parentId, arr);
  }
  for (const arr of m.values()) arr.sort((a, b) => a.order - b.order);
  return m;
}

/** Group modes that make sense for a view. Section grouping exists only inside a list. */
export function groupOptions(view: View): GroupMode[] {
  return view.kind === 'list' ? ['section', 'date', 'priority', 'none'] : ['date', 'priority', 'list', 'none'];
}

export function defaultGroupMode(view: View, s: State): GroupMode {
  const saved = s.settings.groupModes[viewKey(view)];
  if (saved && groupOptions(view).includes(saved)) return saved;
  if (view.kind === 'list' && s.sections.some((x) => x.listId === view.id)) return 'section';
  return 'date';
}

const PRIORITY_GROUPS = [
  { p: 5, title: 'High priority' }, { p: 3, title: 'Medium priority' },
  { p: 1, title: 'Low priority' }, { p: 0, title: 'No priority' },
] as const;

/**
 * Buckets tasks for list rows, board columns and timeline lanes.
 * `includeEmpty` keeps empty buckets that a task could be dropped into (board columns).
 */
export function groupTasks(
  tasks: Task[], mode: GroupMode, s: State, view: View,
  today = todayYmd(), includeEmpty = false,
): Group[] {
  if (view.kind === 'completed') {
    const by = new Map<string, Task[]>();
    for (const t of tasks) {
      const key = ymd(t.completedAt ? new Date(t.completedAt) : new Date());
      by.set(key, [...(by.get(key) ?? []), t]);
    }
    return [...by.entries()].map(([key, ts]) => ({ key, title: friendlyDate(key, today), tasks: ts }));
  }
  const sorted = [...tasks].sort(compareTasks);
  if (mode === 'none' || view.kind === 'trash' || view.kind === 'search') return [{ key: 'all', title: '', tasks: sorted, patch: {} }];

  const buckets = new Map<string, Group>();
  const bucket = (key: string, g: Omit<Group, 'key' | 'tasks'>) => {
    if (!buckets.has(key)) buckets.set(key, { key, tasks: [], ...g });
    return buckets.get(key)!;
  };

  if (mode === 'section' && view.kind === 'list') {
    const secs = s.sections.filter((x) => x.listId === view.id).sort((a, b) => a.order - b.order);
    const none = bucket('0', { title: secs.length ? 'No section' : 'Tasks', patch: { sectionId: null } });
    secs.forEach((x, i) => bucket(`1${String(i).padStart(4, '0')}`, { title: x.name, sectionId: x.id, patch: { sectionId: x.id } }));
    const byId = new Map([...buckets.values()].filter((g) => g.sectionId).map((g) => [g.sectionId!, g]));
    const manual = [...tasks].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);
    for (const t of manual) (t.sectionId && byId.get(t.sectionId) ? byId.get(t.sectionId)! : none).tasks.push(t);
    const out = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
    // hide an empty "No section" unless it's the only bucket
    return out.filter((g) => g.key !== '0' || g.tasks.length || out.length === 1 || includeEmpty);
  }

  if (mode === 'priority') {
    if (includeEmpty) for (const { p, title } of PRIORITY_GROUPS) bucket(`p${5 - p}`, { title, patch: { priority: p } });
    for (const t of sorted) {
      const g = PRIORITY_GROUPS.find((x) => x.p === t.priority)!;
      bucket(`p${5 - g.p}`, { title: g.title, patch: { priority: g.p } }).tasks.push(t);
    }
  } else if (mode === 'list') {
    if (includeEmpty) s.lists.forEach((l, i) => bucket(`l${String(i).padStart(4, '0')}`, { title: l.name, color: l.color, patch: { listId: l.id } }));
    for (const t of sorted) {
      const i = s.lists.findIndex((x) => x.id === t.listId);
      const l = s.lists[i];
      bucket(`l${String(i).padStart(4, '0')}`, { title: l?.name ?? 'Inbox', color: l?.color, patch: { listId: t.listId } }).tasks.push(t);
    }
  } else {
    const tomorrow = shiftYmd(today, 1);
    if (includeEmpty) {
      bucket('1', { title: 'Today', patch: { due: today } });
      bucket('2', { title: 'Tomorrow', patch: { due: tomorrow } });
      if (view.kind !== 'today' && view.kind !== 'next7') bucket('9', { title: 'No date', patch: { due: null, time: null, start: null } });
    }
    for (const t of sorted) {
      if (!t.due) { bucket('9', { title: 'No date', patch: { due: null, time: null, start: null } }).tasks.push(t); continue; }
      const d = diffDays(t.due, today);
      if (d < 0) bucket('0', { title: 'Overdue', tone: 'danger' }).tasks.push(t);
      else if (d === 0) bucket('1', { title: 'Today', patch: { due: today } }).tasks.push(t);
      else if (d === 1) bucket('2', { title: 'Tomorrow', patch: { due: tomorrow } }).tasks.push(t);
      else if (d < 7) bucket(`3${t.due}`, { title: longDate(t.due), patch: { due: t.due } }).tasks.push(t);
      else bucket('8', { title: 'Later' }).tasks.push(t);
    }
  }
  return [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** Quick-add defaults for a view; filters contribute whatever is unambiguous. */
export function viewDefaults(s: State, view: View, today = todayYmd()): Partial<Task> {
  switch (view.kind) {
    case 'list': return { listId: view.id };
    case 'tag': return { tags: [view.tag] };
    case 'today': case 'next7': return { due: today };
    case 'filter': {
      const r = s.filters.find((f) => f.id === view.id)?.rule;
      if (!r) return {};
      const d: Partial<Task> = {};
      if (r.lists.length === 1) d.listId = r.lists[0];
      if (r.tags.length && (r.tagMode === 'all' || r.tags.length === 1)) d.tags = [...r.tags];
      if (r.priorities.length === 1) d.priority = r.priorities[0];
      if (['today', 'next7', 'thisweek', 'dated'].includes(r.date)) d.due = today;
      if (r.date === 'tomorrow') d.due = shiftYmd(today, 1);
      return d;
    }
    default: return {};
  }
}
