import { useEffect, useRef, useState } from 'react';
import type { View } from './types';
import { actions, habitDone, habitScheduled, useAppState } from './store';
import { shiftYmd, todayYmd, fmtClock } from './date';
import { Sidebar, type SidebarHandle } from './components/Sidebar';
import { TaskListView, type TaskListHandle } from './components/TaskListView';
import { TaskDetail } from './components/TaskDetail';
import { CalendarView } from './components/CalendarView';
import { MatrixView } from './components/MatrixView';
import { FocusView, timerControls, useTimerTicker } from './components/FocusView';
import { HabitsView, HabitRing } from './components/HabitsView';
import { FilterEditor } from './components/FilterEditor';
import { SyncDialog } from './components/SyncDialog';
import { ConfirmHost } from './components/Confirm';

const TASK_VIEWS = new Set(['today', 'next7', 'all', 'list', 'tag', 'filter', 'completed', 'trash', 'search']);

const SHORTCUTS: [string, string][] = [
  ['N', 'New task'], ['/', 'Search'], ['1 – 4', 'Today · Next 7 · Inbox · Calendar'],
  ['Space / X', 'Complete selected'], ['!', 'Cycle priority'], ['T / M', 'Due today / tomorrow'],
  ['⌫', 'Delete selected'], ['↑ ↓', 'Move selection'], ['Esc', 'Close details'], ['?', 'This help'],
];

export default function App() {
  const state = useAppState();
  const [view, setView] = useState<View>(() => {
    try { return JSON.parse(sessionStorage.getItem('planner.view') ?? '') as View; } catch { return { kind: 'today' }; }
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [filterEdit, setFilterEdit] = useState<{ id?: string } | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const listRef = useRef<TaskListHandle>(null);
  const sideRef = useRef<SidebarHandle>(null);
  const clock = useTimerTicker(state);

  useEffect(() => { sessionStorage.setItem('planner.view', JSON.stringify(view)); }, [view]);
  useEffect(() => {
    const gone = (view.kind === 'filter' && !state.filters.some((f) => f.id === view.id))
      || (view.kind === 'list' && !state.lists.some((l) => l.id === view.id));
    if (gone) setView({ kind: 'today' });
  }, [view, state.filters, state.lists]);
  const selected = state.tasks.find((t) => t.id === selectedId) ?? null;
  const t = state.timer;
  const timerLabel = t.running || clock.elapsed > 0 ? fmtClock(t.mode === 'pomo' ? clock.remaining : clock.elapsed) : null;

  const go = (v: View) => { setView(v); if (!TASK_VIEWS.has(v.kind) && v.kind !== 'calendar' && v.kind !== 'matrix') setSelectedId(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key;
      if (k === '?') { setHelp((h) => !h); return; }
      if (k === 'Escape') { setHelp(false); setSelectedId(null); return; }
      if (k === '/') { e.preventDefault(); sideRef.current?.focusSearch(); return; }
      if (k === 'n' || k === 'N') {
        e.preventDefault();
        if (!TASK_VIEWS.has(view.kind) || ['completed', 'trash', 'search'].includes(view.kind)) setView({ kind: 'list', id: 'inbox' });
        setTimeout(() => listRef.current?.focusAdd(), 0);
        return;
      }
      if (k === '1') return go({ kind: 'today' });
      if (k === '2') return go({ kind: 'next7' });
      if (k === '3') return go({ kind: 'list', id: 'inbox' });
      if (k === '4') return go({ kind: 'calendar' });
      if (k === 'ArrowDown' || k === 'ArrowUp') {
        const rows = [...document.querySelectorAll<HTMLElement>('.list-pane .row')];
        if (!rows.length) return;
        e.preventDefault();
        const ids = rows.map((r) => r.dataset.id!);
        const i = selectedId ? ids.indexOf(selectedId) : -1;
        const next = ids[Math.max(0, Math.min(ids.length - 1, i + (k === 'ArrowDown' ? 1 : -1)))];
        setSelectedId(next);
        rows[ids.indexOf(next)]?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (!selected) return;
      if (k === ' ' || k === 'x') { e.preventDefault(); actions.toggleDone(selected.id); }
      else if (k === '!') actions.setPriority(selected.id, ({ 0: 1, 1: 3, 3: 5, 5: 0 } as const)[selected.priority]);
      else if (k === 't') actions.updateTask(selected.id, { due: todayYmd() });
      else if (k === 'm') actions.updateTask(selected.id, { due: shiftYmd(todayYmd(), 1) });
      else if (k === 'Backspace' || k === 'Delete') { actions.trash(selected.id); setSelectedId(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const today = todayYmd();
  const todaysHabits = state.habits.filter((h) => !h.archived && habitScheduled(h, today));
  const startFocus = (taskId: string) => {
    if (!t.running && clock.elapsed === 0) { actions.setTimer({ mode: 'pomo', phase: 'focus', taskId }); timerControls.start(taskId); }
    else actions.setTimer({ taskId });
    go({ kind: 'focus' });
  };

  let main: React.ReactNode;
  if (TASK_VIEWS.has(view.kind)) {
    main = (
      <TaskListView ref={listRef} state={state} view={view} selectedId={selectedId} onSelect={setSelectedId} onEditFilter={(id) => setFilterEdit({ id })}>
        {view.kind === 'today' && todaysHabits.length > 0 && (
          <div className="today-habits">
            <button className="group-toggle" onClick={() => go({ kind: 'habits' })}>
              Habits <span className="count">{todaysHabits.filter((h) => habitDone(h, today)).length}/{todaysHabits.length}</span>
            </button>
            <div className="today-habit-row">
              {todaysHabits.map((h) => (
                <span key={h.id} className="today-habit">
                  <HabitRing h={h} date={today} size={26} />
                  <span>{h.emoji} {h.name}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </TaskListView>
    );
  } else if (view.kind === 'calendar') main = <CalendarView state={state} selectedId={selectedId} onSelect={setSelectedId} />;
  else if (view.kind === 'matrix') main = <MatrixView state={state} selectedId={selectedId} onSelect={setSelectedId} />;
  else if (view.kind === 'focus') main = <FocusView state={state} clock={clock} />;
  else main = <HabitsView state={state} />;

  const showDetail = selected && (TASK_VIEWS.has(view.kind) || view.kind === 'calendar' || view.kind === 'matrix');
  return (
    <div className={`app ${showDetail ? 'has-detail' : ''}`}>
      <Sidebar ref={sideRef} state={state} view={view} onView={go} timerLabel={timerLabel} onNewFilter={() => setFilterEdit({})} onOpenSync={() => setSyncOpen(true)} />
      <main className="main">{main}</main>
      {showDetail && (
        <TaskDetail key={selected.id} state={state} task={selected} onClose={() => setSelectedId(null)} onSelect={setSelectedId} onFocus={startFocus} />
      )}
      <datalist id="all-tags">{[...new Set(state.tasks.flatMap((x) => x.tags))].map((g) => <option key={g} value={g} />)}</datalist>
      {syncOpen && <SyncDialog onClose={() => setSyncOpen(false)} />}
      <ConfirmHost />
      {filterEdit && (
        <FilterEditor
          key={filterEdit.id ?? 'new'}
          state={state}
          filterId={filterEdit.id}
          onClose={() => setFilterEdit(null)}
          onSaved={(id) => { setFilterEdit(null); go({ kind: 'filter', id }); }}
          onDeleted={() => { setFilterEdit(null); go({ kind: 'today' }); }}
        />
      )}
      {help && (
        <div className="overlay" onClick={() => setHelp(false)}>
          <div className="help" role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
            <h2>Keyboard shortcuts</h2>
            <dl>{SHORTCUTS.map(([k, d]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{d}</dd></div>)}</dl>
            <h3>Quick add understands</h3>
            <p className="muted small">today · tomorrow · fri · next mon · dec 24 · in 3 days · at 3pm · 14:30 · every day · every mon and wed · weekdays · #tag · !high / !med / !low · @list</p>
          </div>
        </div>
      )}
    </div>
  );
}
