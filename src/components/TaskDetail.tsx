import { useEffect, useState } from 'react';
import { X, Pin, PinOff, Trash2, Ban, Timer as TimerIcon, Plus, RotateCcw } from 'lucide-react';
import type { Freq, Priority, Repeat, State, Task } from '../types';
import { actions } from '../store';
import { describeRepeat } from '../recur';
import { diffDays, shiftYmd, todayYmd, WEEKDAYS } from '../date';
import { Check, PRIORITY_LABEL } from './ui';

interface Props {
  state: State;
  task: Task;
  onClose: () => void;
  onSelect: (id: string) => void;
  onFocus: (taskId: string) => void;
}

export function TaskDetail({ state, task, onClose, onSelect, onFocus }: Props) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [tagDraft, setTagDraft] = useState('');
  const [subDraft, setSubDraft] = useState('');
  const [showStart, setShowStart] = useState(false);
  useEffect(() => { setTitle(task.title); setNotes(task.notes); }, [task.id, task.title, task.notes]);

  const up = (patch: Partial<Task>) => actions.updateTask(task.id, patch);
  const subtasks = state.tasks.filter((t) => t.parentId === task.id && !t.deleted).sort((a, b) => a.order - b.order);
  const parent = task.parentId ? state.tasks.find((t) => t.id === task.parentId) : null;
  const today = todayYmd();
  const sections = state.sections.filter((x) => x.listId === task.listId).sort((a, b) => a.order - b.order);

  const setRepeat = (freq: Freq | '') => {
    if (!freq) return up({ repeat: null });
    const r: Repeat = { freq, interval: task.repeat?.interval ?? 1 };
    if (freq === 'weekly') r.byWeekday = task.repeat?.byWeekday ?? (task.due ? [new Date(task.due + 'T00:00').getDay()] : undefined);
    up({ repeat: { ...r, fromCompletion: task.repeat?.fromCompletion }, due: task.due ?? today });
  };
  const toggleWeekday = (d: number) => {
    if (!task.repeat) return;
    const cur = new Set(task.repeat.byWeekday ?? []);
    cur.has(d) ? cur.delete(d) : cur.add(d);
    up({ repeat: { ...task.repeat, byWeekday: [...cur].sort() } });
  };
  const addTag = () => {
    const tag = tagDraft.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
    if (tag && !task.tags.includes(tag)) up({ tags: [...task.tags, tag] });
    setTagDraft('');
  };

  return (
    <aside className="pane detail-pane" aria-label="Task details">
      <header className="detail-head">
        <Check task={task} onToggle={() => actions.toggleDone(task.id)} />
        <div className="detail-quickdates">
          {[['Today', today], ['Tomorrow', shiftYmd(today, 1)], ['+1 week', shiftYmd(today, 7)]].map(([label, d]) => (
            <button key={label} className={`btn chip-btn ${task.due === d ? 'is-on' : ''}`} onClick={() => up({ due: d })}>{label}</button>
          ))}
        </div>
        <div className="spacer" />
        <button className="icon-btn" title={task.pinned ? 'Unpin' : 'Pin to top'} aria-label={task.pinned ? 'Unpin' : 'Pin'} onClick={() => up({ pinned: !task.pinned })}>
          {task.pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
        <button className="icon-btn" title="Close (Esc)" aria-label="Close details" onClick={onClose}><X size={16} /></button>
      </header>

      <div className="detail-body">
        {parent && (
          <button className="link breadcrumb" onClick={() => onSelect(parent.id)}>↖ {parent.title}</button>
        )}
        <textarea
          className="detail-title"
          value={title}
          rows={1}
          placeholder="What needs doing?"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== task.title && up({ title: title.trim() || task.title })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }}
        />
        {task.status === 'wontdo' && <p className="notice">Marked as won’t do. <button className="link" onClick={() => up({ status: 'open', completedAt: null })}>Reopen</button></p>}

        <dl className="fields">
          <dt>{task.start ? 'Due' : 'Date'}</dt>
          <dd className="field-row">
            <input type="date" value={task.due ?? ''} onChange={(e) => up({ due: e.target.value || null, ...(e.target.value ? {} : { time: null, repeat: null }) })} />
            <input type="time" value={task.time ?? ''} disabled={!task.due} onChange={(e) => up({ time: e.target.value || null })} />
            {task.due && <button className="icon-btn tiny" aria-label="Clear date" onClick={() => up({ due: null, time: null, repeat: null })}><X size={13} /></button>}
          </dd>

          <dt>Start</dt>
          <dd className="field-row">
            {task.start || showStart ? (
              <>
                <input
                  type="date"
                  value={task.start ?? ''}
                  max={task.due ?? undefined}
                  aria-label="Start date"
                  onChange={(e) => {
                    const v = e.target.value || null;
                    if (v && (!task.due || v > task.due)) up({ start: null, due: v });
                    else up({ start: v });
                  }}
                />
                <button className="icon-btn tiny" aria-label="Clear start date" onClick={() => { up({ start: null }); setShowStart(false); }}><X size={13} /></button>
                {task.start && task.due && <span className="muted small">{diffDays(task.due, task.start) + 1} days</span>}
              </>
            ) : (
              <button className="link" onClick={() => setShowStart(true)}>Add start date (multi-day)</button>
            )}
          </dd>

          <dt>Repeat</dt>
          <dd>
            <div className="field-row">
              <select value={task.repeat?.freq ?? ''} onChange={(e) => setRepeat(e.target.value as Freq | '')}>
                <option value="">Never</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
              {task.repeat && (
                <label className="inline-num">every
                  <input type="number" min={1} max={99} value={task.repeat.interval} onChange={(e) => up({ repeat: { ...task.repeat!, interval: Math.max(1, Number(e.target.value) || 1) } })} />
                </label>
              )}
            </div>
            {task.repeat?.freq === 'weekly' && (
              <div className="weekday-picker" role="group" aria-label="Repeat on">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                  <button key={d} className={`day-btn ${task.repeat?.byWeekday?.includes(d) ? 'is-on' : ''}`} onClick={() => toggleWeekday(d)}>{WEEKDAYS[d][0]}</button>
                ))}
              </div>
            )}
            {task.repeat && (
              <>
                <label className="check-label">
                  <input type="checkbox" checked={!!task.repeat.fromCompletion} onChange={(e) => up({ repeat: { ...task.repeat!, fromCompletion: e.target.checked } })} />
                  Count from completion date
                </label>
                <p className="muted small">{describeRepeat(task.repeat)}</p>
              </>
            )}
          </dd>

          <dt>Priority</dt>
          <dd className="seg" role="radiogroup" aria-label="Priority">
            {([5, 3, 1, 0] as Priority[]).map((p) => (
              <button key={p} role="radio" aria-checked={task.priority === p} className={`seg-btn p${p} ${task.priority === p ? 'is-on' : ''}`} onClick={() => up({ priority: p })}>
                {PRIORITY_LABEL[p]}
              </button>
            ))}
          </dd>

          <dt>List</dt>
          <dd>
            <select value={task.listId} onChange={(e) => up({ listId: e.target.value })} disabled={!!task.parentId}>
              {state.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </dd>

          {sections.length > 0 && (
            <>
              <dt>Section</dt>
              <dd>
                <select value={task.sectionId ?? ''} onChange={(e) => up({ sectionId: e.target.value || null })} disabled={!!task.parentId}>
                  <option value="">No section</option>
                  {sections.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </dd>
            </>
          )}

          <dt>Tags</dt>
          <dd className="tags-field">
            {task.tags.map((g) => (
              <span key={g} className="tag removable">#{g}<button aria-label={`Remove ${g}`} onClick={() => up({ tags: task.tags.filter((x) => x !== g) })}><X size={11} /></button></span>
            ))}
            <input
              className="bare"
              placeholder="add tag"
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }}
              onBlur={addTag}
              list="all-tags"
            />
          </dd>

          <dt>Focus</dt>
          <dd className="field-row">
            <label className="inline-num">estimate
              <input type="number" min={0} max={20} value={task.estPomos} onChange={(e) => up({ estPomos: Math.max(0, Number(e.target.value) || 0) })} />
              sessions
            </label>
            <span className="muted small">{state.focus.filter((f) => f.taskId === task.id && f.mode === 'pomo').length} done</span>
            <button className="btn ghost" onClick={() => onFocus(task.id)}><TimerIcon size={14} /> Focus</button>
          </dd>
        </dl>

        <textarea
          className="notes"
          placeholder="Notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== task.notes && up({ notes })}
        />

        <section className="subtasks" aria-label="Subtasks">
          <h3>Subtasks {subtasks.length > 0 && <span className="count">{subtasks.filter((s) => s.status !== 'open').length}/{subtasks.length}</span>}</h3>
          {subtasks.map((s) => (
            <div key={s.id} className={`sub-row ${s.status !== 'open' ? 'is-closed' : ''}`}>
              <Check task={s} onToggle={() => actions.toggleDone(s.id)} />
              <button className="sub-title" onClick={() => onSelect(s.id)}>{s.title}</button>
              <button className="icon-btn tiny" aria-label="Delete subtask" onClick={() => actions.trash(s.id)}><X size={12} /></button>
            </div>
          ))}
          <div className="sub-add">
            <Plus size={14} className="muted" />
            <input
              className="bare"
              placeholder="Add subtask"
              value={subDraft}
              onChange={(e) => setSubDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && subDraft.trim()) { actions.addTask({ title: subDraft.trim(), parentId: task.id }); setSubDraft(''); }
              }}
            />
          </div>
        </section>
      </div>

      <footer className="detail-foot">
        <span className="muted small">Created {new Date(task.createdAt).toLocaleDateString()}</span>
        <div className="spacer" />
        {task.deleted ? (
          <button className="btn ghost" onClick={() => actions.restore(task.id)}><RotateCcw size={14} /> Restore</button>
        ) : (
          <>
            {task.status === 'open' && <button className="btn ghost" title="Won’t do" onClick={() => actions.wontDo(task.id)}><Ban size={14} /> Won’t do</button>}
            <button className="btn ghost danger" onClick={() => { actions.trash(task.id); onClose(); }}><Trash2 size={14} /> Delete</button>
          </>
        )}
      </footer>
    </aside>
  );
}
