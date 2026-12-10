import type { Priority, State } from '../types';
import { actions, isLive } from '../store';
import { compareTasks } from '../queries';
import { QuickAdd } from './QuickAdd';
import { Check, DueLabel, acceptsTask, dragTask, droppedTask } from './ui';

const QUADRANTS: { p: Priority; title: string; hint: string }[] = [
  { p: 5, title: 'Do first', hint: 'Urgent & important' },
  { p: 3, title: 'Schedule', hint: 'Important, not urgent' },
  { p: 1, title: 'Delegate', hint: 'Urgent, less important' },
  { p: 0, title: 'Later', hint: 'Neither — or not sorted yet' },
];

interface Props { state: State; selectedId: string | null; onSelect: (id: string) => void }

export function MatrixView({ state, selectedId, onSelect }: Props) {
  const live = state.tasks.filter((t) => isLive(t) && !t.parentId);
  return (
    <section className="pane matrix-pane" aria-label="Priority matrix">
      <header className="pane-head">
        <h1>Priority matrix</h1>
        <span className="muted small">Drag tasks between boxes to change their priority.</span>
      </header>
      <div className="matrix">
        {QUADRANTS.map((q) => {
          const tasks = live.filter((t) => t.priority === q.p).sort(compareTasks);
          return (
            <div
              key={q.p}
              className={`quad q${q.p}`}
              onDragOver={(e) => { if (acceptsTask(e)) { e.preventDefault(); e.currentTarget.classList.add('is-over'); } }}
              onDragLeave={(e) => e.currentTarget.classList.remove('is-over')}
              onDrop={(e) => { e.currentTarget.classList.remove('is-over'); const id = droppedTask(e); if (id) actions.setPriority(id, q.p); }}
            >
              <div className="quad-head">
                <h2>{q.title}</h2>
                <span className="muted small">{q.hint}</span>
                <span className="count">{tasks.length}</span>
              </div>
              <div className="quad-list">
                {tasks.map((t) => (
                  <div key={t.id} className={`row compact ${selectedId === t.id ? 'is-selected' : ''}`} draggable onDragStart={(e) => dragTask(e, t.id)} onClick={() => onSelect(t.id)}>
                    <Check task={t} onToggle={() => actions.toggleDone(t.id)} />
                    <span className="row-title">{t.title}</span>
                    <span className="row-meta"><DueLabel task={t} /></span>
                  </div>
                ))}
              </div>
              <QuickAdd compact lists={state.lists} defaults={{ priority: q.p }} placeholder="Add" />
            </div>
          );
        })}
      </div>
    </section>
  );
}
