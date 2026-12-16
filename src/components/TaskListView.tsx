import { useEffect, useMemo, useRef, useState, forwardRef, useImperativeHandle } from 'react';
import { ChevronDown, ChevronRight, Pin, Repeat as RepeatIcon, ListTree, RotateCcw, Trash2, AlignLeft, List as ListIcon, Columns3, GanttChart, SlidersHorizontal, Plus } from 'lucide-react';
import type { GroupMode, State, Task, View, ViewMode } from '../types';
import { actions, isLive, viewKey } from '../store';
import { childrenMap, defaultGroupMode, describeRule, groupOptions, groupTasks, tasksForView, topLevel, viewDefaults, viewTitle } from '../queries';
import { BoardView } from './BoardView';
import { TimelineView } from './TimelineView';
import { shiftYmd, todayYmd } from '../date';
import { QuickAdd } from './QuickAdd';
import { Check, DueLabel, Empty, dragTask, droppedTask, acceptsTask } from './ui';
import { ask, confirmPurge } from './Confirm';

interface Props {
  state: State;
  view: View;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  children?: React.ReactNode;
  onEditFilter?: (id: string) => void;
}

export interface TaskListHandle { focusAdd: () => void }

const GROUP_LABEL: Record<GroupMode, string> = { section: 'Section', date: 'Date', priority: 'Priority', list: 'List', none: 'None' };
const MODES: { value: ViewMode; label: string; icon: React.ReactNode }[] = [
  { value: 'list', label: 'List', icon: <ListIcon size={14} /> },
  { value: 'board', label: 'Board', icon: <Columns3 size={14} /> },
  { value: 'timeline', label: 'Timeline', icon: <GanttChart size={14} /> },
];

export const TaskListView = forwardRef<TaskListHandle, Props>(function TaskListView({ state, view, selectedId, onSelect, children, onEditFilter }, ref) {
  const addRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focusAdd: () => addRef.current?.focus() }), []);
  const groupMode = defaultGroupMode(view, state);
  const special = ['completed', 'trash', 'search'].includes(view.kind);
  const mode: ViewMode = special ? 'list' : state.settings.viewModes[viewKey(view)] ?? 'list';
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [showDone, setShowDone] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  // While a task is being dragged, show empty groups (e.g. Tomorrow) so there's somewhere to drop it.
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const on = (e: DragEvent) => { if (e.dataTransfer?.types.includes('application/x-planner-task')) setTimeout(() => setDragging(true), 0); };
    const off = () => setDragging(false);
    document.addEventListener('dragstart', on);
    document.addEventListener('dragend', off);
    document.addEventListener('drop', off);
    return () => { document.removeEventListener('dragstart', on); document.removeEventListener('dragend', off); document.removeEventListener('drop', off); };
  }, []);
  const today = todayYmd();

  // The Today board has a Tomorrow column, so show tomorrow's tasks in it (otherwise a task dropped there vanishes).
  const tomorrowColumn = view.kind === 'today' && mode === 'board' && groupMode === 'date';
  const matches = useMemo(() => {
    const own = tasksForView(state, view, today);
    if (!tomorrowColumn) return own;
    const tomorrow = shiftYmd(today, 1);
    return [...own, ...tasksForView(state, { kind: 'next7' }, today).filter((t) => t.due === tomorrow)];
  }, [state, view, today, tomorrowColumn]);
  const kids = useMemo(() => childrenMap(state, view.kind === 'completed' || view.kind === 'trash'), [state, view.kind]);
  const groups = useMemo(() => groupTasks(topLevel(matches), groupMode, state, view, today, mode === 'board' || dragging), [matches, groupMode, state, view, today, mode, dragging]);
  const doneInList = useMemo(
    () => (view.kind === 'list' ? state.tasks.filter((t) => t.listId === view.id && !t.deleted && t.status !== 'open' && !t.parentId) : []),
    [state.tasks, view],
  );

  const canAdd = !special;
  const defaults: Partial<Task> = viewDefaults(state, view, today);
  const addTarget = view.kind === 'list' ? viewTitle(view, state) : state.lists.find((l) => l.id === defaults.listId)?.name ?? 'Inbox';
  const filter = view.kind === 'filter' ? state.filters.find((f) => f.id === view.id) : undefined;
  const hasOverdue = groups.some((g) => g.tone === 'danger');
  const toggle = (key: string) => setCollapsed((c) => { const n = new Set(c); n.has(key) ? n.delete(key) : n.add(key); return n; });

  const renderRow = (t: Task, depth: number, patch?: Partial<Task>): React.ReactNode => {
    const children = kids.get(t.id) ?? [];
    const allKids = state.tasks.filter((x) => x.parentId === t.id && !x.deleted);
    const doneKids = allKids.filter((x) => x.status !== 'open').length;
    const isCollapsed = collapsed.has(t.id);
    const list = state.lists.find((l) => l.id === t.listId);
    return (
      <div key={t.id} role="listitem">
        <div
          className={`row ${selectedId === t.id ? 'is-selected' : ''} ${t.status !== 'open' ? 'is-closed' : ''}`}
          data-id={t.id}
          style={{ paddingLeft: 12 + depth * 22 }}
          draggable={isLive(t)}
          onDragStart={(e) => dragTask(e, t.id)}
          onDragOver={(e) => { if (acceptsTask(e) && view.kind === 'list') e.preventDefault(); }}
          onDrop={(e) => {
            if (view.kind !== 'list') return; // let the group take it
            e.stopPropagation();
            e.currentTarget.closest('.group')?.classList.remove('is-over');
            const id = droppedTask(e);
            if (!id || id === t.id) return;
            if (depth === 0 && patch) actions.updateTask(id, patch);
            actions.reorder(id, t.id);
          }}
          onClick={() => onSelect(t.id)}
        >
          <span className="row-caret">
            {children.length > 0 && (
              <button className="icon-btn tiny" aria-label={isCollapsed ? 'Expand subtasks' : 'Collapse subtasks'} onClick={(e) => { e.stopPropagation(); toggle(t.id); }}>
                {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
            )}
          </span>
          <Check task={t} onToggle={() => actions.toggleDone(t.id)} />
          <span className="row-title">{t.title || <em className="muted">Untitled</em>}</span>
          <span className="row-meta">
            {t.pinned && <Pin size={12} className="muted" aria-label="Pinned" />}
            {t.notes && <AlignLeft size={12} className="muted" aria-label="Has notes" />}
            {allKids.length > 0 && <span className="meta-pill"><ListTree size={12} />{doneKids}/{allKids.length}</span>}
            {t.tags.map((g) => <span key={g} className="tag">#{g}</span>)}
            {view.kind !== 'list' && list && list.id !== 'inbox' && <span className="list-dot" style={{ ['--c' as string]: list.color }}>{list.name}</span>}
            {t.repeat && <RepeatIcon size={12} className="muted" aria-label="Repeats" />}
            <DueLabel task={t} />
            {view.kind === 'trash' && (
              <>
                <button className="icon-btn tiny" title="Restore" aria-label="Restore" onClick={(e) => { e.stopPropagation(); actions.restore(t.id); }}><RotateCcw size={13} /></button>
                <button className="icon-btn tiny danger" title="Delete forever" aria-label="Delete forever" onClick={async (e) => { e.stopPropagation(); if (await confirmPurge(t.id) && selectedId === t.id) onSelect(null); }}><Trash2 size={13} /></button>
              </>
            )}
          </span>
        </div>
        {!isCollapsed && children.map((c) => renderRow(c, depth + 1))}
      </div>
    );
  };

  // header count: the view's own tasks (not the extra Tomorrow column)
  const total = groups.reduce((n, g) => n + (tomorrowColumn && g.key === '2' ? 0 : g.tasks.length), 0);
  return (
    <section className="pane list-pane" aria-label={viewTitle(view, state)}>
      <header className="pane-head">
        <h1>{viewTitle(view, state)}</h1>
        <span className="count">{total || ''}</span>
        <div className="spacer" />
        {filter && (
          <button className="btn ghost" onClick={() => onEditFilter?.(filter.id)} title={describeRule(filter.rule, state)}><SlidersHorizontal size={14} /> Edit filter</button>
        )}
        {view.kind === 'list' && groupMode === 'section' && mode === 'list' && (
          <button className="btn ghost" onClick={() => setAddingSection(true)}><Plus size={14} /> Section</button>
        )}
        {!special && (
          <>
            <label className="select-inline">
              Group
              <select value={groupMode} onChange={(e) => actions.setGroupMode(view, e.target.value as GroupMode)}>
                {groupOptions(view).map((o) => <option key={o} value={o}>{GROUP_LABEL[o]}</option>)}
              </select>
            </label>
            <div className="seg" role="tablist" aria-label="Layout">
              {MODES.map((m) => (
                <button key={m.value} role="tab" aria-selected={mode === m.value} title={m.label} aria-label={m.label} className={`seg-btn icon ${mode === m.value ? 'is-on' : ''}`} onClick={() => actions.setViewMode(view, m.value)}>
                  {m.icon}
                </button>
              ))}
            </div>
          </>
        )}
        {view.kind === 'trash' && total > 0 && (
          <button className="btn ghost danger" onClick={async () => { if (await ask({ title: 'Empty Trash?', message: 'Every task in Trash will be permanently deleted. This can’t be undone.', confirm: 'Empty Trash' })) actions.emptyTrash(); }}>Empty trash</button>
        )}
      </header>

      {filter && <p className="filter-desc muted small">{describeRule(filter.rule, state)}</p>}
      {canAdd && mode !== 'board' && (
        <QuickAdd ref={addRef} lists={state.lists} defaults={defaults} placeholder={`Add a task to ${addTarget} — try “pay rent fri 9am #home !high”`} onAdded={() => undefined} />
      )}

      {mode === 'board' && <BoardView state={state} view={view} groups={groups} defaults={defaults} selectedId={selectedId} onSelect={onSelect} />}
      {mode === 'timeline' && <TimelineView state={state} groups={groups} kids={kids} selectedId={selectedId} onSelect={onSelect} />}
      {mode === 'list' && <div className="list-scroll" role="list">
        {children}
        {total === 0 && (
          <Empty
            title={view.kind === 'trash' ? 'Trash is empty' : view.kind === 'completed' ? 'Nothing completed yet' : view.kind === 'today' ? 'All clear for today' : 'No tasks here'}
            hint={canAdd ? 'Type above and press Enter to add one.' : undefined}
          />
        )}
        {groups.map((g) => (
          <div
            key={g.key}
            className="group"
            onDragOver={(e) => { if (g.patch && acceptsTask(e)) { e.preventDefault(); e.currentTarget.classList.add('is-over'); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.classList.remove('is-over'); }}
            onDrop={(e) => {
              e.currentTarget.classList.remove('is-over');
              const id = droppedTask(e);
              if (id && g.patch) { e.preventDefault(); actions.updateTask(id, g.patch); }
            }}
          >
            {g.title && (
              <div className={`group-head ${g.tone === 'danger' ? 'is-danger' : ''}`}>
                <button className="group-toggle" onClick={() => toggle('g:' + g.key)}>
                  {collapsed.has('g:' + g.key) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  {g.title}
                  <span className="count">{g.tasks.length}</span>
                </button>
                {g.tone === 'danger' && hasOverdue && (
                  <button className="link" onClick={() => actions.postponeOverdue()}>Move to today</button>
                )}
              </div>
            )}
            {!collapsed.has('g:' + g.key) && g.tasks.map((t) => renderRow(t, 0, g.patch))}
            {g.tasks.length === 0 && dragging && g.patch && <div className="group-drop">Drop here</div>}
          </div>
        ))}

        {addingSection && view.kind === 'list' && (
          <input
            className="nav-input section-input"
            autoFocus
            placeholder="New section name, then Enter"
            onBlur={(e) => { if (e.target.value.trim()) actions.addSection(view.id, e.target.value.trim()); setAddingSection(false); }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setAddingSection(false); }}
          />
        )}
        {doneInList.length > 0 && (
          <div className="group">
            <div className="group-head">
              <button className="group-toggle" onClick={() => setShowDone((v) => !v)}>
                {showDone ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                Completed <span className="count">{doneInList.length}</span>
              </button>
            </div>
            {showDone && doneInList.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)).map((t) => renderRow(t, 0))}
          </div>
        )}
      </div>}
    </section>
  );
});
