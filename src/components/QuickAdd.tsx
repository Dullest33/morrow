import { forwardRef, useMemo, useState } from 'react';
import { CalendarDays, Flag, Hash, Plus, Repeat as RepeatIcon, Folder } from 'lucide-react';
import type { List, Task } from '../types';
import { parseQuickAdd } from '../parse';
import { friendlyDate } from '../date';
import { describeRepeat } from '../recur';
import { actions } from '../store';
import { PRIORITY_LABEL } from './ui';

interface Props {
  lists: List[];
  defaults: Partial<Task>;
  placeholder: string;
  onAdded?: (id: string) => void;
  compact?: boolean;
}

export const QuickAdd = forwardRef<HTMLInputElement, Props>(function QuickAdd({ lists, defaults, placeholder, onAdded, compact }, ref) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, lists) : null), [text, lists]);

  const submit = () => {
    if (!parsed) return;
    const title = parsed.title || text.trim();
    const id = actions.addTask({
      ...defaults,
      title,
      due: parsed.due ?? defaults.due ?? null,
      time: parsed.time ?? (parsed.due ? null : defaults.time ?? null),
      tags: [...new Set([...(defaults.tags ?? []), ...parsed.tags])],
      priority: parsed.priority ?? defaults.priority ?? 0,
      listId: parsed.listId ?? defaults.listId ?? 'inbox',
      repeat: parsed.repeat,
    });
    setText('');
    onAdded?.(id);
  };

  const list = parsed?.listId ? lists.find((l) => l.id === parsed.listId) : null;
  return (
    <div className={`quickadd ${compact ? 'is-compact' : ''}`}>
      <div className="quickadd-row">
        <Plus size={16} className="quickadd-plus" />
        <input
          ref={ref}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') { setText(''); (e.target as HTMLInputElement).blur(); }
          }}
          aria-label="Add a task"
        />
      </div>
      {parsed && (parsed.due || parsed.tags.length || parsed.priority !== null || parsed.repeat || list) && (
        <div className="quickadd-chips" aria-live="polite">
          {parsed.due && <span className="chip"><CalendarDays size={12} />{friendlyDate(parsed.due)}{parsed.time && ` ${parsed.time}`}</span>}
          {parsed.repeat && <span className="chip"><RepeatIcon size={12} />{describeRepeat(parsed.repeat)}</span>}
          {parsed.priority !== null && <span className={`chip p${parsed.priority}`}><Flag size={12} />{PRIORITY_LABEL[parsed.priority]}</span>}
          {list && <span className="chip"><Folder size={12} />{list.name}</span>}
          {parsed.tags.map((t) => <span key={t} className="chip"><Hash size={12} />{t}</span>)}
          <span className="chip-hint">↵ to add “{parsed.title || text.trim()}”</span>
        </div>
      )}
    </div>
  );
});
