import { useState } from 'react';
import { ArrowLeft, ArrowRight, ListTree, MoreHorizontal, Plus, Repeat as RepeatIcon, Trash2, Pencil } from 'lucide-react';
import type { State, Task, View } from '../types';
import { actions } from '../store';
import type { Group } from '../queries';
import { QuickAdd } from './QuickAdd';
import { Check, DueLabel, acceptsTask, dragTask, droppedTask, priorityVar } from './ui';
import { ask } from './Confirm';

interface Props {
  state: State;
  view: View;
  groups: Group[];
  defaults: Partial<Task>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function BoardView({ state, view, groups, defaults, selectedId, onSelect }: Props) {
  const [menu, setMenu] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const listId = view.kind === 'list' ? view.id : null;
  const sectioned = groups.some((g) => g.sectionId !== undefined || g.patch && 'sectionId' in g.patch);

  const drop = (g: Group, e: React.DragEvent, beforeId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).closest('.column')?.classList.remove('is-over');
    const id = droppedTask(e);
    if (!id) return;
    if (g.patch && Object.keys(g.patch).length) actions.updateTask(id, g.patch);
    if (beforeId && beforeId !== id) actions.reorder(id, beforeId);
    else if (!beforeId && sectioned) actions.reorder(id, null);
  };

  const subCount = (t: Task) => {
    const kids = state.tasks.filter((x) => x.parentId === t.id && !x.deleted);
    return kids.length ? `${kids.filter((x) => x.status !== 'open').length}/${kids.length}` : null;
  };

  return (
    <div className="board" role="list" aria-label="Board">
      {groups.map((g) => {
        const droppable = !!g.patch;
        const sec = g.sectionId ? state.sections.find((x) => x.id === g.sectionId) : null;
        return (
          <section
            key={g.key}
            className={`column ${g.tone === 'danger' ? 'is-danger' : ''}`}
            aria-label={g.title}
            onDragOver={(e) => { if (droppable && acceptsTask(e)) { e.preventDefault(); e.currentTarget.classList.add('is-over'); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) e.currentTarget.classList.remove('is-over'); }}
            onDrop={(e) => droppable && drop(g, e, null)}
          >
            <header className="column-head">
              {g.color && <span className="list-swatch" style={{ background: g.color }} />}
              {renaming === g.key && sec ? (
                <input
                  className="column-rename"
                  autoFocus
                  defaultValue={sec.name}
                  onBlur={(e) => { if (e.target.value.trim()) actions.updateSection(sec.id, { name: e.target.value.trim() }); setRenaming(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                />
              ) : (
                <h2 onDoubleClick={() => sec && setRenaming(g.key)}>{g.title}</h2>
              )}
              <span className="count">{g.tasks.length}</span>
              <div className="spacer" />
              {sec && (
                <div className="column-menu-wrap">
                  <button className="icon-btn tiny" aria-label={`${g.title} options`} onClick={() => setMenu(menu === g.key ? null : g.key)}><MoreHorizontal size={14} /></button>
                  {menu === g.key && (
                    <div className="menu" onMouseLeave={() => setMenu(null)}>
                      <button onClick={() => { setRenaming(g.key); setMenu(null); }}><Pencil size={13} /> Rename</button>
                      <button onClick={() => { actions.moveSection(sec.id, -1); setMenu(null); }}><ArrowLeft size={13} /> Move left</button>
                      <button onClick={() => { actions.moveSection(sec.id, 1); setMenu(null); }}><ArrowRight size={13} /> Move right</button>
                      <button className="danger" onClick={async () => {
                        setMenu(null);
                        if (await ask({ title: `Delete section “${sec.name}”?`, message: g.tasks.length ? `Its ${g.tasks.length} task${g.tasks.length === 1 ? '' : 's'} stay in the list, without a section.` : 'The section is empty.', confirm: 'Delete section' })) actions.deleteSection(sec.id);
                      }}><Trash2 size={13} /> Delete section</button>
                    </div>
                  )}
                </div>
              )}
            </header>

            <div className="column-body">
              {g.tasks.map((t) => {
                const sub = subCount(t);
                return (
                  <article
                    key={t.id}
                    className={`card ${selectedId === t.id ? 'is-selected' : ''}`}
                    style={{ ['--c' as string]: priorityVar(t.priority) }}
                    draggable
                    data-id={t.id}
                    onDragStart={(e) => dragTask(e, t.id)}
                    onDragOver={(e) => { if (droppable && acceptsTask(e)) e.preventDefault(); }}
                    onDrop={(e) => droppable && drop(g, e, t.id)}
                    onClick={() => onSelect(t.id)}
                  >
                    <div className="card-top">
                      <Check task={t} onToggle={() => actions.toggleDone(t.id)} />
                      <span className="card-title">{t.title}</span>
                    </div>
                    {(t.due || t.tags.length > 0 || sub || t.repeat) && (
                      <div className="card-meta">
                        <DueLabel task={t} />
                        {t.repeat && <RepeatIcon size={11} className="muted" aria-label="Repeats" />}
                        {sub && <span className="meta-pill"><ListTree size={11} />{sub}</span>}
                        {t.tags.map((x) => <span key={x} className="tag">#{x}</span>)}
                      </div>
                    )}
                  </article>
                );
              })}
              {droppable && g.tasks.length === 0 && <div className="column-empty">Drop tasks here</div>}
            </div>
            {droppable && (
              <QuickAdd compact lists={state.lists} defaults={{ ...defaults, ...g.patch }} placeholder="Add task" />
            )}
          </section>
        );
      })}

      {listId && (
        <section className="column add-column">
          {adding ? (
            <input
              className="column-rename"
              autoFocus
              placeholder="Section name"
              onBlur={(e) => { if (e.target.value.trim()) actions.addSection(listId, e.target.value.trim()); setAdding(false); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setAdding(false);
              }}
            />
          ) : (
            <button className="btn ghost" onClick={() => setAdding(true)}><Plus size={14} /> Add section</button>
          )}
          {!sectioned && <p className="muted small">Sections become board columns. Group by “Section” to use them.</p>}
        </section>
      )}
    </div>
  );
}
