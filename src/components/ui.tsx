import type { Priority, Task } from '../types';
import { friendlyDate, todayYmd } from '../date';

export const PRIORITY_LABEL: Record<Priority, string> = { 5: 'High', 3: 'Medium', 1: 'Low', 0: 'None' };
export const priorityVar = (p: Priority) => `var(--p${p})`;

export function Check({ task, onToggle }: { task: Task; onToggle: () => void }) {
  const done = task.status !== 'open';
  return (
    <button
      className={`check ${done ? 'is-done' : ''} ${task.status === 'wontdo' ? 'is-wontdo' : ''}`}
      style={{ ['--c' as string]: priorityVar(task.priority) }}
      aria-label={done ? 'Mark as not done' : 'Complete task'}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    >
      {done && (
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
          {task.status === 'wontdo'
            ? <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            : <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
        </svg>
      )}
    </button>
  );
}

export function DueLabel({ task }: { task: Task }) {
  if (!task.due) return null;
  const today = todayYmd();
  const overdue = task.status === 'open' && task.due < today;
  return (
    <span className={`due ${overdue ? 'is-overdue' : ''} ${task.due === today ? 'is-today' : ''}`}>
      {friendlyDate(task.due, today)}
      {task.time && ` ${task.time}`}
    </span>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="empty">
      <svg viewBox="0 0 120 80" width="120" height="80" aria-hidden>
        <rect x="18" y="14" width="84" height="56" rx="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M32 32h40M32 44h56M32 56h28" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="92" cy="20" r="10" fill="var(--bg)" stroke="currentColor" strokeWidth="1.5" />
        <path d="M87.5 20.5l3 3 5-6" fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="empty-title">{title}</p>
      {hint && <p className="empty-hint">{hint}</p>}
    </div>
  );
}

/** Data carried by a dragged task. */
export const DRAG_TYPE = 'application/x-planner-task';
export const dragTask = (e: React.DragEvent, id: string) => {
  e.dataTransfer.setData(DRAG_TYPE, id);
  e.dataTransfer.effectAllowed = 'move';
};
export const droppedTask = (e: React.DragEvent): string | null => e.dataTransfer.getData(DRAG_TYPE) || null;
export const acceptsTask = (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE);
