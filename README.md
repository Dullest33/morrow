# Planner

A local-first task planner: lists, smart lists, natural-language quick add, recurring tasks,
subtasks, a calendar, a priority matrix, a focus timer and habit tracking. Everything is stored
in your browser (`localStorage`); use **Settings → Export backup** to save a copy.

The feature set was informed by a teardown of a popular to-do app (see `docs/TEARDOWN.md`);
the code, name and design here are original.

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # unit tests
npm run build
```

## Layouts and filters

Every task view (lists, smart lists, tags, filters) has a **List / Board / Timeline** switch and a
**Group** setting; both are remembered per view.

- **Board** — columns are the current groups. In a list grouped by *Section*, columns are the
  list's sections (add, rename, reorder, delete from the column menu). Dragging a card into a column
  sets that column's value: section, priority, list or date.
- **Timeline** — tasks as bars from *Start* to *Due*. Drag a bar to move it, drag its ends to resize,
  click an empty row to schedule an undated task. Days / Weeks zoom.
- **Filters** — saved queries over lists, tags (any / all), priority, date range and keywords, with a
  live preview of matching tasks. Quick add inside a filter fills in whatever the filter pins down.

## Quick add

Type naturally; recognised parts show as chips before you press Enter:

| You type | Becomes |
|---|---|
| `today`, `tomorrow`, `fri`, `next mon`, `dec 24`, `3 mar`, `in 3 days`, `next week` | due date |
| `at 3pm`, `9:30am`, `14:45`, `noon`, `at 4` (→ 16:00) | time |
| `every day`, `every 2 weeks`, `every mon and wed`, `weekdays`, `monthly` | repeat |
| `#tag` | tag |
| `!high` / `!med` / `!low` (or `!1`/`!2`/`!3`) | priority |
| `@listname` (prefix ok) | list |

## Keyboard

`N` new task · `/` search · `1`–`4` Today / Next 7 / Inbox / Calendar · `↑↓` move selection ·
`Space` complete · `!` cycle priority · `T`/`M` due today/tomorrow · `⌫` delete · `Esc` close · `?` help

## Layout

```
src/
  types.ts        data model
  store.ts        state, persistence, actions (repeat-on-complete, habits, timer)
  parse.ts        quick-add parser          (tested in parse.test.ts)
  recur.ts        repeat rules → next date  (tested in parse.test.ts)
  queries.ts      smart lists, saved-filter matching, grouping (+ drop patches), subtask nesting
  components/     Sidebar, TaskListView, BoardView, TimelineView, FilterEditor, TaskDetail,
                  CalendarView, MatrixView, FocusView, HabitsView
  *.test.ts       parser, recurrence, filters, timeline drag maths, grouping, migration
```
