export type Priority = 0 | 1 | 3 | 5; // none, low, medium, high

export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Repeat {
  freq: Freq;
  interval: number;
  /** 0 = Sunday … 6 = Saturday; weekly only */
  byWeekday?: number[];
  /** next date is counted from the completion day instead of the due date */
  fromCompletion?: boolean;
}

export type TaskStatus = 'open' | 'done' | 'wontdo';

export interface Task {
  id: string;
  listId: string;
  /** kanban column inside the list */
  sectionId: string | null;
  parentId: string | null;
  title: string;
  notes: string;
  priority: Priority;
  /** optional span start for multi-day work (timeline); null = same as due */
  start: string | null;
  /** local date, YYYY-MM-DD */
  due: string | null;
  /** HH:mm, only meaningful with a due date */
  time: string | null;
  tags: string[];
  repeat: Repeat | null;
  status: TaskStatus;
  deleted: boolean;
  pinned: boolean;
  order: number;
  estPomos: number;
  createdAt: number;
  completedAt: number | null;
  /** ms timestamp of the last local or synced edit */
  updatedAt?: number;
}

export interface List {
  id: string;
  name: string;
  color: string;
  updatedAt?: number;
}

export interface Section {
  id: string;
  listId: string;
  name: string;
  order: number;
  updatedAt?: number;
}

export type DateRule = 'any' | 'overdue' | 'today' | 'tomorrow' | 'next7' | 'thisweek' | 'dated' | 'nodate';

export interface FilterRule {
  /** empty = all lists */
  lists: string[];
  tags: string[];
  tagMode: 'any' | 'all';
  /** empty = any priority */
  priorities: Priority[];
  date: DateRule;
  keyword: string;
}

export interface SavedFilter {
  id: string;
  name: string;
  rule: FilterRule;
  updatedAt?: number;
}

export type ViewMode = 'list' | 'board' | 'timeline';
export type GroupMode = 'section' | 'date' | 'priority' | 'list' | 'none';

export type HabitSection = 'morning' | 'afternoon' | 'evening' | 'anytime';

export interface Habit {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** target per day; 1 = simple check-in */
  goal: number;
  unit: string;
  /** weekdays the habit is scheduled on, 0 = Sunday */
  days: number[];
  section: HabitSection;
  /** YYYY-MM-DD → amount logged */
  log: Record<string, number>;
  archived: boolean;
  createdAt: string;
  updatedAt?: number;
}

export interface FocusRecord {
  id: string;
  taskId: string | null;
  mode: 'pomo' | 'stopwatch';
  start: number;
  end: number;
  updatedAt?: number;
}

export type Phase = 'focus' | 'short' | 'long';

export interface Timer {
  mode: 'pomo' | 'stopwatch';
  phase: Phase;
  running: boolean;
  /** ms timestamp when the current run segment began */
  segmentStart: number | null;
  /** ms accumulated before the current segment */
  elapsed: number;
  /** wall-clock start of the whole session, for the record */
  sessionStart: number | null;
  taskId: string | null;
  pomosDone: number;
}

export interface Settings {
  pomo: number;
  shortBreak: number;
  longBreak: number;
  longEvery: number;
  weekStart: 0 | 1;
  /** keyed by viewKey(view) */
  viewModes: Record<string, ViewMode>;
  groupModes: Record<string, GroupMode>;
}

export interface State {
  version: 1;
  lists: List[];
  sections: Section[];
  filters: SavedFilter[];
  tasks: Task[];
  habits: Habit[];
  focus: FocusRecord[];
  /** device-local; never synced */
  timer: Timer;
  settings: Settings;
  settingsUpdatedAt?: number;
  /** deletions not yet confirmed by the sync server, keyed "collection:id" */
  tombstones?: Record<string, number>;
}

export type View =
  | { kind: 'today' }
  | { kind: 'next7' }
  | { kind: 'all' }
  | { kind: 'list'; id: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'filter'; id: string }
  | { kind: 'completed' }
  | { kind: 'trash' }
  | { kind: 'search'; q: string }
  | { kind: 'calendar' }
  | { kind: 'matrix' }
  | { kind: 'focus' }
  | { kind: 'habits' };
