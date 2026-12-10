import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import type { State, Task } from '../types';
import { actions } from '../store';
import type { Group } from '../queries';
import { addDays, diffDays, MONTHS, parseYmd, shiftYmd, startOfWeek, todayYmd, WEEKDAYS, ymd } from '../date';
import { Check, acceptsTask, droppedTask, priorityVar } from './ui';

interface Props {
  state: State;
  groups: Group[];
  kids: Map<string, Task[]>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

type Zoom = 'day' | 'week';
const ZOOM = { day: { w: 40, days: 56, step: 14 }, week: { w: 14, days: 182, step: 56 } } as const;

interface Drag {
  id: string;
  mode: 'move' | 'start' | 'end';
  x0: number;
  start: string;
  due: string;
  delta: number;
}

/** Span of a task on the timeline: [start ?? due, due]. */
export function spanOf(t: Pick<Task, 'start' | 'due'>): [string, string] | null {
  if (!t.due) return null;
  return [t.start && t.start < t.due ? t.start : t.due, t.due];
}

/** New start/due after dragging `delta` days in `mode`. Exported for tests. */
export function applyDrag(start: string, due: string, mode: Drag['mode'], delta: number): { start: string | null; due: string } {
  let s = start;
  let d = due;
  if (mode === 'move') { s = shiftYmd(start, delta); d = shiftYmd(due, delta); }
  if (mode === 'start') { s = shiftYmd(start, delta); if (s > d) s = d; }
  if (mode === 'end') { d = shiftYmd(due, delta); if (d < s) d = s; }
  return { start: s === d ? null : s, due: d };
}

export function TimelineView({ state, groups, kids, selectedId, onSelect }: Props) {
  const today = todayYmd();
  const [zoom, setZoom] = useState<Zoom>('day');
  const [from, setFrom] = useState(() => ymd(addDays(startOfWeek(new Date(), state.settings.weekStart), -7)));
  const [drag, setDrag] = useState<Drag | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);
  const { w: W, days: N, step } = ZOOM[zoom];

  const dayList = useMemo(() => Array.from({ length: N }, (_, i) => shiftYmd(from, i)), [from, N]);
  const months = useMemo(() => {
    const out: { label: string; start: number; len: number }[] = [];
    dayList.forEach((d, i) => {
      const dt = parseYmd(d);
      const label = `${MONTHS[dt.getMonth()]} ${dt.getFullYear()}`;
      if (out.at(-1)?.label === label) out.at(-1)!.len++;
      else out.push({ label, start: i, len: 1 });
    });
    return out;
  }, [dayList]);

  // keep today in view when the range or zoom changes
  useEffect(() => {
    const i = diffDays(today, from);
    if (scroller.current && i >= 0 && i < N) scroller.current.scrollLeft = Math.max(0, (i - 3) * W);
  }, [from, zoom, today, N, W]);

  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const dragging = drag?.id ?? null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (d) setDrag({ ...d, delta: Math.round((e.clientX - d.x0) / W) });
    };
    const up = () => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      if (d.delta === 0) { if (d.mode === 'move') onSelect(d.id); }
      else actions.updateTask(d.id, applyDrag(d.start, d.due, d.mode, d.delta));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [dragging, W, onSelect]);

  const startDrag = (e: React.PointerEvent, t: Task, mode: Drag['mode']) => {
    const span = spanOf(t);
    if (!span || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setDrag({ id: t.id, mode, x0: e.clientX, start: span[0], due: span[1], delta: 0 });
  };
  const dayAt = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return dayList[Math.max(0, Math.min(N - 1, Math.floor((e.clientX - rect.left) / W)))];
  };

  const rows: React.ReactNode[] = [];
  const pushTask = (t: Task, depth: number) => {
    let span = spanOf(t);
    if (span && drag?.id === t.id) {
      const r = applyDrag(drag.start, drag.due, drag.mode, drag.delta);
      span = [r.start ?? r.due, r.due];
    }
    const s = span ? diffDays(span[0], from) : 0;
    const e = span ? diffDays(span[1], from) : 0;
    const visible = span && e >= 0 && s < N;
    const left = Math.max(0, s) * W;
    const width = (Math.min(N - 1, e) - Math.max(0, s) + 1) * W;
    rows.push(
      <div key={t.id} className={`tl-row ${selectedId === t.id ? 'is-selected' : ''}`} data-id={t.id}>
        <div className="tl-name" style={{ paddingLeft: 12 + depth * 18 }} onClick={() => onSelect(t.id)}>
          <Check task={t} onToggle={() => actions.toggleDone(t.id)} />
          <span className="row-title">{t.title}</span>
        </div>
        <div
          className={`tl-track ${span ? '' : 'is-undated'}`}
          style={{ width: N * W }}
          onClick={(ev) => { if (!span) actions.updateTask(t.id, { due: dayAt(ev) }); }}
          title={span ? undefined : 'Click a day to schedule'}
        >
          {visible && (
            <div
              className={`tl-bar ${drag?.id === t.id ? 'is-dragging' : ''} ${s < 0 ? 'cut-left' : ''} ${e >= N ? 'cut-right' : ''}`}
              style={{ left, width, ['--c' as string]: priorityVar(t.priority) }}
              onPointerDown={(ev) => startDrag(ev, t, 'move')}
              role="button"
              aria-label={`${t.title}: ${span![0]} to ${span![1]}. Drag to move.`}
            >
              <span className="tl-handle left" onPointerDown={(ev) => startDrag(ev, t, 'start')} aria-hidden />
              <span className="tl-bar-label">{t.title}</span>
              <span className="tl-handle right" onPointerDown={(ev) => startDrag(ev, t, 'end')} aria-hidden />
            </div>
          )}
          {span && !visible && (
            <button className={`tl-offscreen ${e < 0 ? 'left' : 'right'}`} onClick={(ev) => { ev.stopPropagation(); setFrom(ymd(addDays(startOfWeek(parseYmd(span![0]), state.settings.weekStart), -7))); }}>
              {e < 0 ? '‹ ' : ''}{span[1]}{e >= 0 ? ' ›' : ''}
            </button>
          )}
        </div>
      </div>,
    );
    for (const c of kids.get(t.id) ?? []) pushTask(c, depth + 1);
  };
  for (const g of groups) {
    if (g.title) {
      rows.push(
        <div
          key={'g' + g.key}
          className={`tl-row tl-group ${g.tone === 'danger' ? 'is-danger' : ''}`}
          onDragOver={(e) => { if (g.patch && acceptsTask(e)) e.preventDefault(); }}
          onDrop={(e) => { const id = droppedTask(e); if (id && g.patch) actions.updateTask(id, g.patch); }}
        >
          <div className="tl-name">
            <button className="group-toggle" onClick={() => setCollapsed((c) => { const n = new Set(c); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n; })}>
              {collapsed.has(g.key) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}{g.title}<span className="count">{g.tasks.length}</span>
            </button>
          </div>
          <div className="tl-track" style={{ width: N * W }} />
        </div>,
      );
    }
    if (!collapsed.has(g.key)) g.tasks.forEach((t) => pushTask(t, 0));
  }

  const todayIdx = diffDays(today, from);
  return (
    <div className={`timeline ${drag ? 'is-dragging' : ''}`}>
      <div className="tl-toolbar">
        <div className="seg" role="tablist" aria-label="Zoom">
          {(['day', 'week'] as Zoom[]).map((z) => (
            <button key={z} role="tab" aria-selected={zoom === z} className={`seg-btn ${zoom === z ? 'is-on' : ''}`} onClick={() => setZoom(z)}>{z === 'day' ? 'Days' : 'Weeks'}</button>
          ))}
        </div>
        <button className="icon-btn" aria-label="Earlier" onClick={() => setFrom((f) => shiftYmd(f, -step))}><ChevronLeft size={16} /></button>
        <button className="btn ghost" onClick={() => setFrom(ymd(addDays(startOfWeek(new Date(), state.settings.weekStart), -7)))}>Today</button>
        <button className="icon-btn" aria-label="Later" onClick={() => setFrom((f) => shiftYmd(f, step))}><ChevronRight size={16} /></button>
        <span className="muted small">Drag bars to move · drag their ends to resize · click an empty row to schedule</span>
      </div>

      <div className="tl-scroll" ref={scroller}>
        <div className="tl-inner" style={{ width: 260 + N * W }}>
          <div className="tl-head">
            <div className="tl-name tl-corner" />
            <div className="tl-scale" style={{ width: N * W }}>
              <div className="tl-months">
                {months.map((m) => <div key={m.label} style={{ left: m.start * W, width: m.len * W }}>{m.len * W > 50 ? m.label : ''}</div>)}
              </div>
              <div className="tl-days">
                {dayList.map((d, i) => {
                  const dt = parseYmd(d);
                  const show = zoom === 'day' || dt.getDay() === state.settings.weekStart;
                  return (
                    <div key={d} className={`tl-day ${d === today ? 'is-today' : ''} ${dt.getDay() % 6 === 0 ? 'is-weekend' : ''}`} style={{ left: i * W, width: W }}>
                      {show && (zoom === 'day' ? <><span>{WEEKDAYS[dt.getDay()][0]}</span><strong>{dt.getDate()}</strong></> : <strong>{dt.getDate()}</strong>)}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="tl-body">
            <div className="tl-bg" style={{ left: 260, width: N * W }} aria-hidden>
              {dayList.map((d, i) => parseYmd(d).getDay() % 6 === 0 && <div key={d} className="tl-weekend" style={{ left: i * W, width: W }} />)}
              {todayIdx >= 0 && todayIdx < N && <div className="tl-today" style={{ left: todayIdx * W + W / 2 }} />}
            </div>
            {rows}
            {rows.length === 0 && <p className="muted pad">No tasks to show.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
