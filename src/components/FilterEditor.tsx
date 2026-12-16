import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { DateRule, FilterRule, Priority, State } from '../types';
import { actions, allTags, EMPTY_RULE, isLive } from '../store';
import { describeRule, matchesRule } from '../queries';
import { PRIORITY_LABEL } from './ui';
import { ask } from './Confirm';

const DATE_OPTIONS: { value: DateRule; label: string }[] = [
  { value: 'any', label: 'Any date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Today (incl. overdue)' },
  { value: 'tomorrow', label: 'Tomorrow' },
  { value: 'thisweek', label: 'This week' },
  { value: 'next7', label: 'Next 7 days' },
  { value: 'dated', label: 'Has a date' },
  { value: 'nodate', label: 'No date' },
];

interface Props {
  state: State;
  /** undefined = create a new filter */
  filterId?: string;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
}

export function FilterEditor({ state, filterId, onClose, onSaved, onDeleted }: Props) {
  const existing = filterId ? state.filters.find((f) => f.id === filterId) : undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [rule, setRule] = useState<FilterRule>(existing?.rule ?? EMPTY_RULE);
  const tags = allTags(state);

  const matches = useMemo(
    () => state.tasks.filter((t) => isLive(t) && matchesRule(t, rule, undefined, state.settings.weekStart)),
    [state.tasks, rule, state.settings.weekStart],
  );
  const toggle = <K extends 'lists' | 'tags' | 'priorities'>(key: K, v: FilterRule[K][number]) =>
    setRule((r) => {
      const cur = r[key] as FilterRule[K][number][];
      return { ...r, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
    });

  const save = () => {
    const n = name.trim() || describeRule(rule, state).slice(0, 40);
    if (existing) { actions.updateFilter(existing.id, n, rule); onSaved(existing.id); }
    else onSaved(actions.addFilter(n, rule));
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog filter-editor" role="dialog" aria-label={existing ? 'Edit filter' : 'New filter'} onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>{existing ? 'Edit filter' : 'New filter'}</h2>
          <div className="spacer" />
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </header>

        <input className="detail-title" autoFocus placeholder="Filter name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />

        <dl className="fields">
          <dt>Lists</dt>
          <dd className="toggle-chips">
            <button className={`chip-btn ${rule.lists.length === 0 ? 'is-on' : ''}`} onClick={() => setRule({ ...rule, lists: [] })}>All</button>
            {state.lists.map((l) => (
              <button key={l.id} className={`chip-btn ${rule.lists.includes(l.id) ? 'is-on' : ''}`} onClick={() => toggle('lists', l.id)}>
                <span className="list-swatch" style={{ background: l.color }} />{l.name}
              </button>
            ))}
          </dd>

          <dt>Tags</dt>
          <dd className="toggle-chips">
            {tags.length === 0 && <span className="muted small">No tags yet</span>}
            {tags.map((g) => (
              <button key={g} className={`chip-btn ${rule.tags.includes(g) ? 'is-on' : ''}`} onClick={() => toggle('tags', g)}>#{g}</button>
            ))}
            {rule.tags.length > 1 && (
              <select value={rule.tagMode} onChange={(e) => setRule({ ...rule, tagMode: e.target.value as 'any' | 'all' })} aria-label="Tag matching">
                <option value="any">any of these</option>
                <option value="all">all of these</option>
              </select>
            )}
          </dd>

          <dt>Priority</dt>
          <dd className="toggle-chips">
            {([5, 3, 1, 0] as Priority[]).map((p) => (
              <button key={p} className={`chip-btn prio p${p} ${rule.priorities.includes(p) ? 'is-on' : ''}`} onClick={() => toggle('priorities', p)}>{PRIORITY_LABEL[p]}</button>
            ))}
          </dd>

          <dt>Date</dt>
          <dd>
            <select value={rule.date} onChange={(e) => setRule({ ...rule, date: e.target.value as DateRule })}>
              {DATE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </dd>

          <dt>Contains</dt>
          <dd><input className="text-input" placeholder="words in title or notes" value={rule.keyword} onChange={(e) => setRule({ ...rule, keyword: e.target.value })} /></dd>
        </dl>

        <div className="filter-preview">
          <strong>{matches.length}</strong> open task{matches.length === 1 ? '' : 's'} match — <span className="muted">{describeRule(rule, state)}</span>
          <ul>
            {matches.slice(0, 5).map((t) => <li key={t.id}>{t.title}</li>)}
            {matches.length > 5 && <li className="muted">…and {matches.length - 5} more</li>}
          </ul>
        </div>

        <footer className="dialog-foot">
          {existing && (
            <button className="btn ghost danger" onClick={async () => { if (await ask({ title: `Delete filter “${existing.name}”?`, message: 'Only the saved filter is deleted. Your tasks are not affected.', confirm: 'Delete filter' })) { actions.deleteFilter(existing.id); onDeleted(); } }}>Delete</button>
          )}
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save}>{existing ? 'Save' : 'Create filter'}</button>
        </footer>
      </div>
    </div>
  );
}
