import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, Square, SkipForward, Trash2, Settings2 } from 'lucide-react';
import type { Phase, State, Timer } from '../types';
import { actions, getState, isLive } from '../store';
import { fmtClock, fmtDuration, friendlyDate, todayYmd, ymd } from '../date';
import { ask } from './Confirm';

const PHASE_LABEL: Record<Phase, string> = { focus: 'Focus', short: 'Short break', long: 'Long break' };

export function phaseLength(t: Timer, s: State['settings']): number {
  return (t.phase === 'focus' ? s.pomo : t.phase === 'short' ? s.shortBreak : s.longBreak) * 60000;
}
export function timerElapsed(t: Timer, now = Date.now()): number {
  return t.elapsed + (t.running && t.segmentStart ? now - t.segmentStart : 0);
}

function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880, 990].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.55);
    });
  } catch { /* audio unavailable */ }
}
function notify(body: string) {
  if ('Notification' in window && Notification.permission === 'granted') new Notification('Morrow', { body });
}

export const timerControls = {
  start(taskId?: string | null) {
    const t = getState().timer;
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
    actions.setTimer({
      running: true,
      segmentStart: Date.now(),
      sessionStart: t.sessionStart ?? Date.now(),
      ...(taskId !== undefined ? { taskId } : {}),
    });
  },
  pause() {
    const t = getState().timer;
    actions.setTimer({ running: false, elapsed: timerElapsed(t), segmentStart: null });
  },
  /** Ends the current phase; saves a record for focus time of a minute or more. */
  finish(completed: boolean) {
    const { timer: t, settings } = getState();
    const elapsed = timerElapsed(t);
    if (t.phase === 'focus' && t.sessionStart && elapsed >= 60000) {
      actions.addFocus({ taskId: t.taskId, mode: t.mode, start: t.sessionStart, end: t.sessionStart + elapsed });
    }
    let phase: Phase = 'focus';
    let pomosDone = t.pomosDone;
    if (t.mode === 'pomo' && t.phase === 'focus' && completed) {
      pomosDone += 1;
      phase = pomosDone % settings.longEvery === 0 ? 'long' : 'short';
    }
    actions.setTimer({ phase, pomosDone, running: false, elapsed: 0, segmentStart: null, sessionStart: null });
    if (completed) {
      chime();
      notify(t.phase === 'focus' ? 'Focus session done — take a break.' : 'Break over — ready for the next one?');
    }
  },
};

/** Keeps the timer honest even when the Focus view is closed. Mount once at the app root. */
export function useTimerTicker(state: State) {
  const [, force] = useState(0);
  const t = state.timer;
  useEffect(() => {
    if (!t.running) return;
    const h = setInterval(() => {
      const cur = getState();
      if (cur.timer.mode === 'pomo' && timerElapsed(cur.timer) >= phaseLength(cur.timer, cur.settings)) {
        timerControls.finish(true);
      }
      force((n) => n + 1);
    }, 500);
    return () => clearInterval(h);
  }, [t.running]);
  const elapsed = timerElapsed(t);
  const remaining = t.mode === 'pomo' ? phaseLength(t, state.settings) - elapsed : elapsed;
  useEffect(() => {
    document.title = t.running || elapsed > 0 ? `${fmtClock(remaining)} · ${PHASE_LABEL[t.phase]}` : 'Morrow';
  }, [t.running, elapsed, remaining, t.phase]);
  return { elapsed, remaining };
}

export function FocusView({ state, clock }: { state: State; clock: { elapsed: number; remaining: number } }) {
  const t = state.timer;
  const s = state.settings;
  const [showSettings, setShowSettings] = useState(false);
  const total = t.mode === 'pomo' ? phaseLength(t, s) : 3600000;
  const progress = t.mode === 'pomo' ? Math.min(1, clock.elapsed / total) : (clock.elapsed % total) / total;
  const idle = !t.running && clock.elapsed === 0;
  const tasks = state.tasks.filter((x) => isLive(x)).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
  const today = todayYmd();

  const stats = useMemo(() => {
    const todays = state.focus.filter((f) => ymd(new Date(f.start)) === today);
    const sum = (arr: typeof state.focus) => arr.reduce((n, f) => n + (f.end - f.start), 0);
    return {
      todayCount: todays.filter((f) => f.mode === 'pomo').length,
      todayTime: sum(todays),
      totalCount: state.focus.filter((f) => f.mode === 'pomo').length,
      totalTime: sum(state.focus),
    };
  }, [state.focus, today]);
  const byDay = useMemo(() => {
    const m = new Map<string, typeof state.focus>();
    for (const f of state.focus.slice(0, 200)) {
      const k = ymd(new Date(f.start));
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    return [...m.entries()];
  }, [state.focus]);

  const R = 120;
  const C = 2 * Math.PI * R;
  const hm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <section className="pane focus-pane" aria-label="Focus timer">
      <div className="focus-main">
        <header className="pane-head">
          <h1>Focus</h1>
          <div className="spacer" />
          <div className="seg" role="tablist">
            {(['pomo', 'stopwatch'] as const).map((m) => (
              <button key={m} role="tab" aria-selected={t.mode === m} disabled={!idle} className={`seg-btn ${t.mode === m ? 'is-on' : ''}`} onClick={() => actions.setTimer({ mode: m, phase: 'focus' })}>
                {m === 'pomo' ? 'Pomodoro' : 'Stopwatch'}
              </button>
            ))}
          </div>
          <button className="icon-btn" aria-label="Timer settings" onClick={() => setShowSettings((v) => !v)}><Settings2 size={16} /></button>
        </header>

        {showSettings && (
          <div className="timer-settings">
            {([['pomo', 'Focus'], ['shortBreak', 'Short break'], ['longBreak', 'Long break'], ['longEvery', 'Long break every']] as const).map(([k, label]) => (
              <label key={k} className="inline-num">{label}
                <input type="number" min={1} max={k === 'longEvery' ? 12 : 180} value={s[k]} onChange={(e) => actions.updateSettings({ [k]: Math.max(1, Number(e.target.value) || 1) })} />
                {k === 'longEvery' ? 'sessions' : 'min'}
              </label>
            ))}
          </div>
        )}

        <div className="dial-wrap">
          <p className={`phase phase-${t.phase}`}>{t.mode === 'pomo' ? PHASE_LABEL[t.phase] : 'Stopwatch'}{t.mode === 'pomo' && <span className="muted"> · #{t.pomosDone + (t.phase === 'focus' ? 1 : 0)}</span>}</p>
          <svg className="dial" viewBox="0 0 280 280" width="280" height="280" role="img" aria-label={`${fmtClock(clock.remaining)} ${t.mode === 'pomo' ? 'remaining' : 'elapsed'}`}>
            <circle cx="140" cy="140" r={R} className="dial-track" />
            <circle cx="140" cy="140" r={R} className={`dial-fill phase-${t.phase}`} strokeDasharray={C} strokeDashoffset={C * (1 - progress)} transform="rotate(-90 140 140)" />
            <text x="140" y="152" textAnchor="middle" className="dial-time">{fmtClock(t.mode === 'pomo' ? clock.remaining : clock.elapsed)}</text>
          </svg>

          <select className="focus-task" value={t.taskId ?? ''} onChange={(e) => actions.setTimer({ taskId: e.target.value || null })} aria-label="Task to focus on">
            <option value="">No task selected</option>
            {tasks.map((x) => <option key={x.id} value={x.id}>{x.title}{x.due ? ` — ${friendlyDate(x.due)}` : ''}</option>)}
          </select>

          <div className="focus-controls">
            {t.running ? (
              <button className="btn primary big" onClick={timerControls.pause}><Pause size={16} /> Pause</button>
            ) : (
              <button className="btn primary big" onClick={() => timerControls.start()}><Play size={16} /> {idle ? 'Start' : 'Resume'}</button>
            )}
            {!idle && <button className="btn ghost big" onClick={() => timerControls.finish(t.mode === 'stopwatch')}><Square size={14} /> {t.mode === 'stopwatch' ? 'Stop & save' : 'Stop'}</button>}
            {t.mode === 'pomo' && t.phase !== 'focus' && idle && (
              <button className="btn ghost big" onClick={() => actions.setTimer({ phase: 'focus' })}><SkipForward size={14} /> Skip break</button>
            )}
          </div>
        </div>
      </div>

      <aside className="focus-side">
        <h3>Overview</h3>
        <div className="stat-grid">
          <div className="stat"><span className="stat-label">Today’s sessions</span><strong>{stats.todayCount}</strong></div>
          <div className="stat"><span className="stat-label">Today’s focus</span><strong>{fmtDuration(stats.todayTime)}</strong></div>
          <div className="stat"><span className="stat-label">All sessions</span><strong>{stats.totalCount}</strong></div>
          <div className="stat"><span className="stat-label">All focus</span><strong>{fmtDuration(stats.totalTime)}</strong></div>
        </div>
        <h3>History</h3>
        {byDay.length === 0 && <p className="muted small">Finished sessions show up here.</p>}
        {byDay.map(([day, recs]) => (
          <div key={day} className="history-day">
            <div className="history-date">{friendlyDate(day)}</div>
            {recs.map((r) => {
              const task = state.tasks.find((x) => x.id === r.taskId);
              return (
                <div key={r.id} className="history-row">
                  <span className={`dot ${r.mode}`} />
                  <span>{hm(r.start)}–{hm(r.end)}</span>
                  <span className="history-task">{task?.title ?? ''}</span>
                  <span className="muted">{fmtDuration(r.end - r.start)}</span>
                  <button className="icon-btn tiny" aria-label="Delete record" onClick={async () => { if (await ask({ title: 'Delete this focus record?', message: 'It will be removed from your history and stats. This can’t be undone.', confirm: 'Delete' })) actions.deleteFocus(r.id); }}><Trash2 size={12} /></button>
                </div>
              );
            })}
          </div>
        ))}
      </aside>
    </section>
  );
}
