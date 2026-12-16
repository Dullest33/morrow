import { useRef, useState, forwardRef, useImperativeHandle } from 'react';
import {
  Sun, CalendarRange, Layers, Inbox, CalendarDays, Grid2x2, Timer, Sprout, CheckCircle2, Trash2, Hash,
  Plus, Search, MoreHorizontal, Settings, Download, Upload, RotateCcw, SlidersHorizontal,
} from 'lucide-react';
import type { State, View } from '../types';
import { actions, allTags, INBOX, LIST_COLORS } from '../store';
import { countFor } from '../queries';
import { shiftYmd, todayYmd } from '../date';
import { acceptsTask, droppedTask } from './ui';
import { SyncChip } from './SyncDialog';
import { ask } from './Confirm';

interface Props {
  state: State;
  view: View;
  onView: (v: View) => void;
  timerLabel: string | null;
  onNewFilter: () => void;
  onOpenSync: () => void;
}
export interface SidebarHandle { focusSearch: () => void }

const same = (a: View, b: View) => JSON.stringify(a) === JSON.stringify(b);

export const Sidebar = forwardRef<SidebarHandle, Props>(function Sidebar({ state, view, onView, timerLabel, onNewFilter, onOpenSync }, ref) {
  const [q, setQ] = useState('');
  const [newList, setNewList] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focusSearch: () => searchRef.current?.focus() }), []);
  const today = todayYmd();

  const Item = ({ v, icon, label, count, onDropTask, color }: {
    v: View; icon: React.ReactNode; label: string; count?: number; onDropTask?: (id: string) => void; color?: string;
  }) => (
    <button
      className={`nav-item ${same(v, view) ? 'is-on' : ''}`}
      onClick={() => onView(v)}
      onDragOver={(e) => { if (onDropTask && acceptsTask(e)) { e.preventDefault(); e.currentTarget.classList.add('is-over'); } }}
      onDragLeave={(e) => e.currentTarget.classList.remove('is-over')}
      onDrop={(e) => { e.currentTarget.classList.remove('is-over'); const id = droppedTask(e); if (id && onDropTask) onDropTask(id); }}
      style={color ? { ['--c' as string]: color } : undefined}
    >
      {icon}
      <span className="nav-label">{label}</span>
      {!!count && <span className="nav-count">{count}</span>}
    </button>
  );

  const userLists = state.lists.filter((l) => l.id !== INBOX);
  const tags = allTags(state);

  return (
    <nav className="sidebar" aria-label="Navigation">
      <div className="brand">
        <span className="brand-mark" aria-hidden>
          <svg viewBox="0 0 24 24" width="22" height="22"><rect x="3" y="4" width="18" height="17" rx="3.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M3 9h18M8 2.5v3M16 2.5v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><path d="M8.5 14.5l2.3 2.3 4.7-5" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <span className="brand-name">Morrow</span>
        <div className="spacer" />
        <button className="icon-btn" aria-label="Settings" onClick={() => setSettingsOpen((v) => !v)}><Settings size={15} /></button>
      </div>

      {settingsOpen && (
        <div className="settings-pop">
          <label className="inline-num">Week starts
            <select value={state.settings.weekStart} onChange={(e) => actions.updateSettings({ weekStart: Number(e.target.value) as 0 | 1 })}>
              <option value={1}>Monday</option>
              <option value={0}>Sunday</option>
            </select>
          </label>
          <button className="btn ghost" onClick={() => {
            const blob = new Blob([actions.exportJson()], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `morrow-backup-${today}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
          }}><Download size={14} /> Export backup</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import backup</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try { actions.importJson(await f.text()); setSettingsOpen(false); } catch (err) { alert((err as Error).message); }
            e.target.value = '';
          }} />
          <button className="btn ghost danger" onClick={async () => { if (await ask({ title: 'Erase all data?', message: 'Every task, list, habit, filter and focus record will be permanently deleted. If sync is on, they are erased on your other devices too. This can’t be undone — export a backup first if you might want them back.', confirm: 'Erase everything', typeToConfirm: 'erase' })) { actions.resetAll(); setSettingsOpen(false); } }}><RotateCcw size={14} /> Erase all data</button>
        </div>
      )}

      <label className="search">
        <Search size={14} />
        <input
          ref={searchRef}
          placeholder="Search"
          value={q}
          onChange={(e) => { setQ(e.target.value); if (e.target.value.trim()) onView({ kind: 'search', q: e.target.value.trim() }); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); onView({ kind: 'today' }); (e.target as HTMLInputElement).blur(); } }}
          aria-label="Search tasks"
        />
        <kbd>/</kbd>
      </label>

      <div className="nav-scroll">
        <div className="nav-group">
          <Item v={{ kind: 'today' }} icon={<Sun size={16} />} label="Today" count={countFor(state, { kind: 'today' })} onDropTask={(id) => actions.updateTask(id, { due: today })} />
          <Item v={{ kind: 'next7' }} icon={<CalendarRange size={16} />} label="Next 7 days" count={countFor(state, { kind: 'next7' })} onDropTask={(id) => actions.updateTask(id, { due: shiftYmd(today, 1) })} />
          <Item v={{ kind: 'list', id: INBOX }} icon={<Inbox size={16} />} label="Inbox" count={countFor(state, { kind: 'list', id: INBOX })} onDropTask={(id) => actions.updateTask(id, { listId: INBOX })} />
          <Item v={{ kind: 'all' }} icon={<Layers size={16} />} label="All tasks" />
        </div>

        <div className="nav-group">
          <Item v={{ kind: 'calendar' }} icon={<CalendarDays size={16} />} label="Calendar" />
          <Item v={{ kind: 'matrix' }} icon={<Grid2x2 size={16} />} label="Matrix" />
          <Item v={{ kind: 'focus' }} icon={<Timer size={16} />} label={timerLabel ? `Focus · ${timerLabel}` : 'Focus'} />
          <Item v={{ kind: 'habits' }} icon={<Sprout size={16} />} label="Habits" />
        </div>

        <div className="nav-group">
          <div className="nav-heading">
            Lists
            <button className="icon-btn tiny" aria-label="New list" onClick={() => setNewList('')}><Plus size={14} /></button>
          </div>
          {userLists.map((l) => editing === l.id ? (
            <input
              key={l.id}
              className="nav-input"
              autoFocus
              defaultValue={l.name}
              onBlur={(e) => { if (e.target.value.trim()) actions.updateList(l.id, { name: e.target.value.trim() }); setEditing(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null); }}
            />
          ) : (
            <div key={l.id} className="nav-row">
              <Item
                v={{ kind: 'list', id: l.id }}
                icon={<span className="list-swatch" style={{ background: l.color }} />}
                label={l.name}
                count={countFor(state, { kind: 'list', id: l.id })}
                onDropTask={(id) => actions.updateTask(id, { listId: l.id })}
              />
              <button className="icon-btn tiny row-menu" aria-label={`${l.name} options`} onClick={() => setMenu(menu === l.id ? null : l.id)}><MoreHorizontal size={14} /></button>
              {menu === l.id && (
                <div className="menu" onMouseLeave={() => setMenu(null)}>
                  <button onClick={() => { setEditing(l.id); setMenu(null); }}>Rename</button>
                  <div className="menu-swatches">
                    {LIST_COLORS.map((c) => <button key={c} aria-label={`Colour ${c}`} className="swatch" style={{ background: c }} onClick={() => { actions.updateList(l.id, { color: c }); setMenu(null); }} />)}
                  </div>
                  <button className="danger" onClick={async () => {
                    setMenu(null);
                    if (await ask({ title: `Delete “${l.name}”?`, message: 'The list is deleted and its tasks move to Trash, where you can restore them.', confirm: 'Delete list' })) {
                      actions.deleteList(l.id);
                      if (same(view, { kind: 'list', id: l.id })) onView({ kind: 'today' });
                    }
                  }}>Delete list</button>
                </div>
              )}
            </div>
          ))}
          {newList !== null && (
            <input
              className="nav-input"
              autoFocus
              placeholder="List name"
              value={newList}
              onChange={(e) => setNewList(e.target.value)}
              onBlur={() => setNewList(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newList.trim()) { const id = actions.addList(newList.trim()); setNewList(null); onView({ kind: 'list', id }); }
                if (e.key === 'Escape') setNewList(null);
              }}
            />
          )}
        </div>

        <div className="nav-group">
          <div className="nav-heading">
            Filters
            <button className="icon-btn tiny" aria-label="New filter" onClick={onNewFilter}><Plus size={14} /></button>
          </div>
          {state.filters.map((f) => (
            <Item key={f.id} v={{ kind: 'filter', id: f.id }} icon={<SlidersHorizontal size={15} />} label={f.name} count={countFor(state, { kind: 'filter', id: f.id })} />
          ))}
          {state.filters.length === 0 && <button className="nav-hint" onClick={onNewFilter}>Save a combination of lists, tags, priority and dates</button>}
        </div>

        {tags.length > 0 && (
          <div className="nav-group">
            <div className="nav-heading">Tags</div>
            {tags.map((t) => (
              <Item key={t} v={{ kind: 'tag', tag: t }} icon={<Hash size={15} />} label={t} count={countFor(state, { kind: 'tag', tag: t })}
                onDropTask={(id) => { const task = state.tasks.find((x) => x.id === id); if (task && !task.tags.includes(t)) actions.updateTask(id, { tags: [...task.tags, t] }); }} />
            ))}
          </div>
        )}

        <div className="nav-group">
          <Item v={{ kind: 'completed' }} icon={<CheckCircle2 size={16} />} label="Completed" />
          <Item v={{ kind: 'trash' }} icon={<Trash2 size={16} />} label="Trash" onDropTask={(id) => actions.trash(id)} />
        </div>
      </div>
      {timerLabel && <button className="timer-pill" onClick={() => onView({ kind: 'focus' })}><Timer size={13} /> {timerLabel}</button>}
      <div className="sidebar-foot"><SyncChip onOpen={onOpenSync} /></div>
    </nav>
  );
});

