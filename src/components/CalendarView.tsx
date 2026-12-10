import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { State, Task } from '../types';
import { actions, habitDone, habitScheduled, isLive } from '../store';
import { addDays, MONTHS_LONG, parseYmd, startOfWeek, todayYmd, WEEKDAYS, ymd } from '../date';
import { nextDue } from '../recur';
import { acceptsTask, dragTask, droppedTask, priorityVar } from './ui';

interface Props {
  state: State;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

type Mode = 'month' | 'week';
const HOUR_PX = 48;

/** Live tasks keyed by date, including projected future repeats (shown faded). */
function useOccurrences(state: State, from: string, to: string) {
  return useMemo(() => {
    const map = new Map<string, { task: Task; ghost: boolean }[]>();
    const push = (d: string, task: Task, ghost: boolean) => map.set(d, [...(map.get(d) ?? []), { task, ghost }]);
    for (const t of state.tasks) {
      if (!t.due || t.deleted || t.status === 'wontdo') continue;
      if (t.status === 'done') { if (t.due >= from && t.due <= to) push(t.due, t, false); continue; }
      if (t.due >= from && t.due <= to) push(t.due, t, false);
      if (t.repeat) {
        let d = t.due;
        for (let i = 0; i < 60; i++) {
          d = nextDue(d, t.repeat);
          if (d > to) break;
          if (d >= from) push(d, t, true);
        }
      }
    }
    for (const arr of map.values()) arr.sort((a, b) => (a.task.time ?? '99').localeCompare(b.task.time ?? '99') || b.task.priority - a.task.priority);
    return map;
  }, [state.tasks, from, to]);
}

export function CalendarView({ state, selectedId, onSelect }: Props) {
  const [mode, setMode] = useState<Mode>('month');
  const [anchor, setAnchor] = useState(() => new Date());
  const [adding, setAdding] = useState<{ date: string; time: string | null } | null>(null);
  const today = todayYmd();
  const ws = state.settings.weekStart;

  const days = useMemo(() => {
    if (mode === 'week') {
      const s = startOfWeek(anchor, ws);
      return Array.from({ length: 7 }, (_, i) => ymd(addDays(s, i)));
    }
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const s = startOfWeek(first, ws);
    return Array.from({ length: 42 }, (_, i) => ymd(addDays(s, i)));
  }, [mode, anchor, ws]);
  const occ = useOccurrences(state, days[0], days[days.length - 1]);

  const step = (n: number) => setAnchor((a) => mode === 'month' ? new Date(a.getFullYear(), a.getMonth() + n, 1) : addDays(a, 7 * n));
  const dropOn = (e: React.DragEvent, date: string, time?: string | null) => {
    e.preventDefault();
    const id = droppedTask(e);
    if (id) actions.updateTask(id, time === undefined ? { due: date } : { due: date, time });
  };
  const headerTitle = mode === 'month'
    ? `${MONTHS_LONG[anchor.getMonth()]} ${anchor.getFullYear()}`
    : (() => { const a = parseYmd(days[0]); const b = parseYmd(days[6]); return a.getMonth() === b.getMonth() ? `${MONTHS_LONG[a.getMonth()]} ${a.getFullYear()}` : `${MONTHS_LONG[a.getMonth()].slice(0, 3)} – ${MONTHS_LONG[b.getMonth()].slice(0, 3)} ${b.getFullYear()}`; })();
  const weekdayHeads = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + ws) % 7]);
  const unscheduled = state.tasks.filter((t) => isLive(t) && !t.due && !t.parentId).slice(0, 30);

  return (
    <section className="pane cal-pane" aria-label="Calendar">
      <header className="pane-head">
        <h1>{headerTitle}</h1>
        <div className="spacer" />
        <div className="seg" role="tablist">
          {(['month', 'week'] as Mode[]).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className={`seg-btn ${mode === m ? 'is-on' : ''}`} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>
          ))}
        </div>
        <button className="icon-btn" aria-label="Previous" onClick={() => step(-1)}><ChevronLeft size={16} /></button>
        <button className="btn ghost" onClick={() => setAnchor(new Date())}>Today</button>
        <button className="icon-btn" aria-label="Next" onClick={() => step(1)}><ChevronRight size={16} /></button>
      </header>

      <div className="cal-body">
        <div className="cal-main">
          {mode === 'month' ? (
            <div className="month">
              {weekdayHeads.map((w) => <div key={w} className="month-head">{w}</div>)}
              {days.map((d) => {
                const items = occ.get(d) ?? [];
                const inMonth = parseYmd(d).getMonth() === anchor.getMonth();
                return (
                  <div
                    key={d}
                    className={`month-cell ${inMonth ? '' : 'is-out'} ${d === today ? 'is-today' : ''}`}
                    onDragOver={(e) => acceptsTask(e) && e.preventDefault()}
                    onDrop={(e) => dropOn(e, d)}
                    onDoubleClick={() => setAdding({ date: d, time: null })}
                  >
                    <div className="month-date">{parseYmd(d).getDate()}</div>
                    {items.slice(0, 4).map(({ task, ghost }, i) => (
                      <Chip key={task.id + i} task={task} ghost={ghost} selected={selectedId === task.id} onSelect={onSelect} />
                    ))}
                    {items.length > 4 && <button className="more" onClick={() => { setAnchor(parseYmd(d)); setMode('week'); }}>+{items.length - 4} more</button>}
                    {adding?.date === d && <InlineAdd date={d} time={null} onDone={() => setAdding(null)} />}
                  </div>
                );
              })}
            </div>
          ) : (
            <WeekGrid
              state={state} days={days} occ={occ} today={today} selectedId={selectedId} onSelect={onSelect}
              onDrop={dropOn} adding={adding} setAdding={setAdding}
            />
          )}
        </div>

        <aside className="cal-side" aria-label="Unscheduled tasks">
          <h3>Unscheduled</h3>
          <p className="muted small">Drag onto a day to schedule.</p>
          {unscheduled.length === 0 && <p className="muted small">Everything has a date.</p>}
          {unscheduled.map((t) => <Chip key={t.id} task={t} ghost={false} selected={selectedId === t.id} onSelect={onSelect} />)}
        </aside>
      </div>
    </section>
  );
}

function Chip({ task, ghost, selected, onSelect }: { task: Task; ghost: boolean; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button
      className={`cal-chip ${ghost ? 'is-ghost' : ''} ${task.status !== 'open' ? 'is-closed' : ''} ${selected ? 'is-selected' : ''}`}
      style={{ ['--c' as string]: priorityVar(task.priority) }}
      draggable={!ghost && task.status === 'open'}
      onDragStart={(e) => dragTask(e, task.id)}
      onClick={(e) => { e.stopPropagation(); onSelect(task.id); }}
      title={ghost ? `${task.title} (repeat)` : task.title}
    >
      {task.time && <span className="chip-time">{task.time}</span>}
      <span className="chip-title">{task.title}</span>
    </button>
  );
}

function InlineAdd({ date, time, onDone }: { date: string; time: string | null; onDone: () => void }) {
  const [v, setV] = useState('');
  return (
    <input
      autoFocus
      className="inline-add"
      placeholder="New task"
      value={v}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setV(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && v.trim()) { actions.addTask({ title: v.trim(), due: date, time }); onDone(); }
        if (e.key === 'Escape') onDone();
      }}
    />
  );
}

interface WeekProps {
  state: State;
  days: string[];
  occ: Map<string, { task: Task; ghost: boolean }[]>;
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDrop: (e: React.DragEvent, date: string, time?: string | null) => void;
  adding: { date: string; time: string | null } | null;
  setAdding: (a: { date: string; time: string | null } | null) => void;
}

function WeekGrid({ state, days, occ, today, selectedId, onSelect, onDrop, adding, setAdding }: WeekProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { scroller.current?.scrollTo({ top: HOUR_PX * 7.5 }); }, []);
  useEffect(() => { const h = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(h); }, []);
  const habits = state.habits.filter((h) => !h.archived);
  const hhmm = (h: number) => `${String(h).padStart(2, '0')}:00`;

  return (
    <div className="week">
      <div className="week-heads">
        <div className="gutter" />
        {days.map((d) => (
          <div key={d} className={`week-head ${d === today ? 'is-today' : ''}`}>
            <span>{WEEKDAYS[parseYmd(d).getDay()]}</span>
            <strong>{parseYmd(d).getDate()}</strong>
          </div>
        ))}
      </div>
      <div className="week-allday">
        <div className="gutter small muted">all‑day</div>
        {days.map((d) => (
          <div key={d} className="allday-cell" onDragOver={(e) => acceptsTask(e) && e.preventDefault()} onDrop={(e) => onDrop(e, d, null)} onDoubleClick={() => setAdding({ date: d, time: null })}>
            {(occ.get(d) ?? []).filter((o) => !o.task.time).map(({ task, ghost }, i) => (
              <Chip key={task.id + i} task={task} ghost={ghost} selected={selectedId === task.id} onSelect={onSelect} />
            ))}
            {habits.filter((h) => habitScheduled(h, d)).length > 0 && (
              <div className="habit-dots" title="Habits">
                {habits.filter((h) => habitScheduled(h, d)).map((h) => (
                  <span key={h.id} className={`habit-dot ${habitDone(h, d) ? 'is-done' : ''}`} style={{ ['--c' as string]: h.color }} title={h.name}>{h.emoji}</span>
                ))}
              </div>
            )}
            {adding?.date === d && adding.time === null && <InlineAdd date={d} time={null} onDone={() => setAdding(null)} />}
          </div>
        ))}
      </div>
      <div className="week-scroll" ref={scroller}>
        <div className="week-grid" style={{ height: HOUR_PX * 24 }}>
          <div className="gutter">
            {Array.from({ length: 24 }, (_, h) => <div key={h} className="hour-label" style={{ top: h * HOUR_PX }}>{h ? hhmm(h) : ''}</div>)}
          </div>
          {days.map((d) => (
            <div key={d} className="day-col">
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  className="hour-slot"
                  style={{ top: h * HOUR_PX, height: HOUR_PX }}
                  onDragOver={(e) => acceptsTask(e) && e.preventDefault()}
                  onDrop={(e) => onDrop(e, d, hhmm(h))}
                  onDoubleClick={() => setAdding({ date: d, time: hhmm(h) })}
                />
              ))}
              {(occ.get(d) ?? []).filter((o) => o.task.time).map(({ task, ghost }, i) => {
                const [h, m] = task.time!.split(':').map(Number);
                return (
                  <div key={task.id + i} className="timed" style={{ top: (h + m / 60) * HOUR_PX, height: HOUR_PX * 0.75 }}>
                    <Chip task={task} ghost={ghost} selected={selectedId === task.id} onSelect={onSelect} />
                  </div>
                );
              })}
              {adding?.date === d && adding.time && (
                <div className="timed" style={{ top: Number(adding.time.slice(0, 2)) * HOUR_PX }}>
                  <InlineAdd date={d} time={adding.time} onDone={() => setAdding(null)} />
                </div>
              )}
              {d === today && <div className="now-line" style={{ top: (now.getHours() + now.getMinutes() / 60) * HOUR_PX }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
