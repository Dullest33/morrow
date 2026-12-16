import { useMemo, useState } from 'react';
import { Plus, Archive, Trash2, X, Flame } from 'lucide-react';
import type { Habit, HabitSection, State } from '../types';
import { actions, habitBestStreak, habitDone, habitScheduled, habitStreak, LIST_COLORS } from '../store';
import { addDays, parseYmd, shiftYmd, startOfWeek, todayYmd, WEEKDAYS, ymd } from '../date';
import { ask } from './Confirm';

const SECTIONS: { id: HabitSection; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'evening', label: 'Evening' },
  { id: 'anytime', label: 'Any time' },
];
const EMOJI = ['✅', '💧', '🏃', '🚶', '📖', '✍️', '🧘', '💪', '🛌', '🥗', '🎸', '🧹', '💊', '🌱', '☀️', '📵'];

export function HabitRing({ h, date, size = 30 }: { h: Habit; date: string; size?: number }) {
  const v = h.log[date] ?? 0;
  const p = Math.min(1, v / h.goal);
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <button
      className={`habit-ring ${p >= 1 ? 'is-done' : ''}`}
      style={{ ['--c' as string]: h.color, width: size, height: size }}
      onClick={(e) => { e.stopPropagation(); actions.checkIn(h.id, date); }}
      aria-label={`${h.name}: ${v}${h.goal > 1 ? `/${h.goal} ${h.unit}` : p >= 1 ? ' done' : ' not done'}. Tap to log.`}
      title={h.goal > 1 ? `${v}/${h.goal} ${h.unit}` : undefined}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
        <circle cx={size / 2} cy={size / 2} r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - p)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        {p >= 1 && <path d={`M${size * 0.32} ${size * 0.52}l${size * 0.12} ${size * 0.12} ${size * 0.24}-${size * 0.26}`} className="ring-check" />}
      </svg>
    </button>
  );
}

export function HabitsView({ state }: { state: State }) {
  const today = todayYmd();
  const [date, setDate] = useState(today);
  const [openId, setOpenId] = useState<string | 'new' | null>(null);
  const habits = state.habits.filter((h) => !h.archived);
  const archived = state.habits.filter((h) => h.archived);
  const strip = Array.from({ length: 7 }, (_, i) => shiftYmd(today, i - 6));
  const open = openId && openId !== 'new' ? state.habits.find((h) => h.id === openId) ?? null : null;

  return (
    <section className="pane habits-pane" aria-label="Habits">
      <div className="habits-main">
        <header className="pane-head">
          <h1>Habits</h1>
          <div className="spacer" />
          <button className="btn primary" onClick={() => setOpenId('new')}><Plus size={14} /> New habit</button>
        </header>

        <div className="week-strip" role="tablist" aria-label="Pick a day">
          {strip.map((d) => {
            const sched = habits.filter((h) => habitScheduled(h, d));
            const done = sched.filter((h) => habitDone(h, d)).length;
            return (
              <button key={d} role="tab" aria-selected={d === date} className={`strip-day ${d === date ? 'is-on' : ''} ${d === today ? 'is-today' : ''}`} onClick={() => setDate(d)}>
                <span>{WEEKDAYS[parseYmd(d).getDay()]}</span>
                <strong>{parseYmd(d).getDate()}</strong>
                <span className="strip-bar"><span style={{ width: sched.length ? `${(done / sched.length) * 100}%` : 0 }} /></span>
              </button>
            );
          })}
        </div>

        {habits.length === 0 && <p className="muted pad">No habits yet. Start small: one thing you’d like to do most days.</p>}
        {SECTIONS.map((sec) => {
          const hs = habits.filter((h) => h.section === sec.id && habitScheduled(h, date));
          if (!hs.length) return null;
          return (
            <div key={sec.id} className="habit-section">
              <h3>{sec.label} <span className="count">{hs.filter((h) => habitDone(h, date)).length}/{hs.length}</span></h3>
              {hs.map((h) => (
                <div key={h.id} className={`habit-card ${openId === h.id ? 'is-selected' : ''}`} onClick={() => setOpenId(h.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(h.id)}>
                  <span className="habit-emoji" style={{ ['--c' as string]: h.color }}>{h.emoji}</span>
                  <div className="habit-text">
                    <strong>{h.name}</strong>
                    <span className="muted small">
                      <Flame size={11} /> {habitStreak(h, today)} day streak
                      {h.goal > 1 && ` · ${h.log[date] ?? 0}/${h.goal} ${h.unit}`}
                    </span>
                  </div>
                  <HabitRing h={h} date={date} size={34} />
                </div>
              ))}
            </div>
          );
        })}
        {habits.length > 0 && !habits.some((h) => habitScheduled(h, date)) && <p className="muted pad">Nothing scheduled for this day.</p>}
        {archived.length > 0 && (
          <details className="archived">
            <summary>Archived ({archived.length})</summary>
            {archived.map((h) => (
              <div key={h.id} className="habit-card is-archived" onClick={() => setOpenId(h.id)}>
                <span className="habit-emoji" style={{ ['--c' as string]: h.color }}>{h.emoji}</span>
                <div className="habit-text"><strong>{h.name}</strong></div>
              </div>
            ))}
          </details>
        )}
      </div>

      {openId === 'new' && <HabitEditor onClose={() => setOpenId(null)} onCreated={(id) => setOpenId(id)} />}
      {open && <HabitDetail h={open} today={today} weekStart={state.settings.weekStart} onClose={() => setOpenId(null)} />}
    </section>
  );
}

function HabitDetail({ h, today, weekStart, onClose }: { h: Habit; today: string; weekStart: 0 | 1; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const weeks = 18;
  const grid = useMemo(() => {
    const end = startOfWeek(parseYmd(today), weekStart);
    const start = addDays(end, -7 * (weeks - 1));
    return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => ymd(addDays(start, w * 7 + d))));
  }, [today, weekStart]);
  const monthStart = today.slice(0, 8) + '01';
  let sched = 0;
  let done = 0;
  for (let d = monthStart; d <= today; d = shiftYmd(d, 1)) if (habitScheduled(h, d)) { sched++; if (habitDone(h, d)) done++; }
  const total = Object.keys(h.log).filter((d) => habitDone(h, d)).length;

  if (editing) return <HabitEditor habit={h} onClose={() => setEditing(false)} />;
  return (
    <aside className="pane detail-pane habit-detail" aria-label={`${h.name} details`}>
      <header className="detail-head">
        <span className="habit-emoji big" style={{ ['--c' as string]: h.color }}>{h.emoji}</span>
        <h2>{h.name}</h2>
        <div className="spacer" />
        <button className="btn ghost" onClick={() => setEditing(true)}>Edit</button>
        <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="detail-body">
        <div className="stat-grid">
          <div className="stat"><span className="stat-label">Current streak</span><strong>{habitStreak(h, today)}</strong></div>
          <div className="stat"><span className="stat-label">Best streak</span><strong>{habitBestStreak(h, today)}</strong></div>
          <div className="stat"><span className="stat-label">This month</span><strong>{sched ? Math.round((done / sched) * 100) : 0}%</strong></div>
          <div className="stat"><span className="stat-label">Total days</span><strong>{total}</strong></div>
        </div>
        <h3>Last {weeks} weeks</h3>
        <div className="heatmap" style={{ ['--c' as string]: h.color }} role="grid" aria-label="Check-in history">
          {grid.map((week, i) => (
            <div key={i} className="heat-col" role="row">
              {week.map((d) => {
                const v = h.log[d] ?? 0;
                const level = d > today ? -1 : Math.min(1, v / h.goal);
                return (
                  <button
                    key={d}
                    role="gridcell"
                    className={`heat ${!habitScheduled(h, d) ? 'is-off' : ''} ${d === today ? 'is-today' : ''}`}
                    style={{ ['--l' as string]: level < 0 ? 0 : level }}
                    disabled={d > today}
                    title={`${d}: ${v}${h.goal > 1 ? `/${h.goal} ${h.unit}` : ''}`}
                    onClick={() => actions.setHabitValue(h.id, d, habitDone(h, d) ? 0 : h.goal)}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <p className="muted small">Click a square to fill in or clear a past day.</p>
        {h.goal > 1 && (
          <label className="inline-num">Today
            <input type="number" min={0} value={h.log[today] ?? 0} onChange={(e) => actions.setHabitValue(h.id, today, Number(e.target.value) || 0)} />
            / {h.goal} {h.unit}
          </label>
        )}
      </div>
      <footer className="detail-foot">
        <button className="btn ghost" onClick={() => actions.updateHabit(h.id, { archived: !h.archived })}><Archive size={14} /> {h.archived ? 'Restore' : 'Archive'}</button>
        <div className="spacer" />
        <button className="btn ghost danger" onClick={async () => { if (await ask({ title: `Delete “${h.name}”?`, message: 'The habit and its whole check-in history will be permanently deleted. This can’t be undone.', confirm: 'Delete habit' })) { actions.deleteHabit(h.id); onClose(); } }}><Trash2 size={14} /> Delete</button>
      </footer>
    </aside>
  );
}

function HabitEditor({ habit, onClose, onCreated }: { habit?: Habit; onClose: () => void; onCreated?: (id: string) => void }) {
  const [draft, setDraft] = useState(() => ({
    name: habit?.name ?? '',
    emoji: habit?.emoji ?? '✅',
    color: habit?.color ?? LIST_COLORS[0],
    goal: habit?.goal ?? 1,
    unit: habit?.unit ?? '',
    days: habit?.days ?? [0, 1, 2, 3, 4, 5, 6],
    section: habit?.section ?? ('anytime' as HabitSection),
  }));
  const save = () => {
    if (!draft.name.trim() || !draft.days.length) return;
    const clean = { ...draft, name: draft.name.trim(), goal: Math.max(1, draft.goal) };
    if (habit) { actions.updateHabit(habit.id, clean); onClose(); }
    else onCreated?.(actions.addHabit(clean));
  };
  const toggleDay = (d: number) => setDraft((x) => ({ ...x, days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d].sort() }));
  return (
    <aside className="pane detail-pane" aria-label={habit ? 'Edit habit' : 'New habit'}>
      <header className="detail-head">
        <h2>{habit ? 'Edit habit' : 'New habit'}</h2>
        <div className="spacer" />
        <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="detail-body">
        <input className="detail-title" autoFocus placeholder="e.g. Drink water" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <dl className="fields">
          <dt>Icon</dt>
          <dd className="emoji-grid">
            {EMOJI.map((em) => <button key={em} className={`emoji-btn ${draft.emoji === em ? 'is-on' : ''}`} onClick={() => setDraft({ ...draft, emoji: em })}>{em}</button>)}
          </dd>
          <dt>Colour</dt>
          <dd className="swatches">
            {LIST_COLORS.map((c) => <button key={c} aria-label={c} className={`swatch ${draft.color === c ? 'is-on' : ''}`} style={{ background: c }} onClick={() => setDraft({ ...draft, color: c })} />)}
          </dd>
          <dt>Days</dt>
          <dd className="weekday-picker">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} className={`day-btn ${draft.days.includes(d) ? 'is-on' : ''}`} onClick={() => toggleDay(d)}>{WEEKDAYS[d][0]}</button>)}
          </dd>
          <dt>Goal</dt>
          <dd className="field-row">
            <input type="number" min={1} value={draft.goal} onChange={(e) => setDraft({ ...draft, goal: Number(e.target.value) || 1 })} style={{ width: 70 }} />
            <input placeholder="unit (optional)" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} style={{ width: 130 }} />
            <span className="muted small">per day</span>
          </dd>
          <dt>Time of day</dt>
          <dd>
            <select value={draft.section} onChange={(e) => setDraft({ ...draft, section: e.target.value as HabitSection })}>
              {SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </dd>
        </dl>
      </div>
      <footer className="detail-foot">
        <div className="spacer" />
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!draft.name.trim() || !draft.days.length} onClick={save}>{habit ? 'Save' : 'Create'}</button>
      </footer>
    </aside>
  );
}
