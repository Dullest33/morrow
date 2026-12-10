# TickTick for macOS — Feature & Architecture Teardown

Source: TickTick 8.2.60 (Mac App Store, `com.TickTick.task.mac`), examined 2026-12-10 by
driving the UI, reading the menu bar, the bundle's framework list and its English UI string
tables. No code was decompiled; no account data or private API was read.

---

## 1. Architecture (from the bundle)

| Layer | What they use | Notes |
|---|---|---|
| UI | AppKit + Swift, SnapKit (Auto Layout DSL) | Native, not Electron. Some web views via `dsBridge` (JS↔native bridge) — likely Summary / AI / settings pages. |
| Shared logic | `KotlinMultiplatform*.framework` | Business rules shared with Android/iOS/web (sync, parsing, recurrence likely). |
| Local storage | `GRDB` (SQLite) + `TTCoreDataPod` (Core Data) | Two stores — an older Core Data model mid-migration to GRDB/SQLite. Local-first: everything renders offline. |
| Domain modules | `TTModelsPod`, `TTRecurrenceKit`, `TTiCalKit`, `TTFilterKit`, `TTCalendarKit`, `nlp_macOS` | Recurrence = RFC 5545 RRULE; iCal import/subscribe; filter expression engine; on-device NLP date parsing. |
| Networking | Alamofire (REST), Starscream (WebSocket), PromiseKit | REST for CRUD + batch sync; WebSocket push to trigger incremental sync. |
| Auth | AppAuth / GTMAppAuth | OAuth (Google, Apple, etc.). |
| Payments | SwiftyStoreKit | Premium gating (reminder count, habit/filter limits, attachments). |
| Misc | MASShortcut (global hotkeys), Highlightr (code blocks in notes), SDWebImage, SSZipArchive, Bugsnag, SwiftyBeaver/CocoaLumberjack | |
| Extensions | Widget, Widget config, Intents (Siri/Shortcuts), Safari extension | |
| DI | Swinject | |

**Implied design:** local-first SQLite store → change log → background sync (REST batch + WebSocket
nudge). All views are queries over the same task table.

## 2. Navigation model

Three-pane window:

1. **Icon rail** (far left): Tasks · Calendar · Matrix · Pomodoro · Habits · AI · Search · Countdown;
   bottom: Sync · Notifications · Help. Avatar on top.
2. **Sidebar**: Smart lists (Today, Next 7 Days, Inbox, Summary, plus optional All / Tomorrow /
   Assigned to me), then collapsible **Lists** (with folders), **Filters**, **Tags** (nested tags),
   then Completed, Won't Do, Trash.
3. **Task list** with header (title, sort/group button, ⋯ menu), an inline quick-add field
   ("Add task to Inbox"), grouped sections (e.g. *Overdue* with a "Postpone" action, *Today's Habit*).
4. **Detail pane** (right) for the selected task; empty-state illustration when nothing selected.

Menu bar: `File` (Add Task, Search, Sync) · `List` (open each view) · `Task` (Complete, Set Date,
Clear Date, Today / Tomorrow / Next Week, set priority None/Low/Medium/High, Print).

## 3. Feature inventory

### Tasks
- Title, rich note (markdown, code highlighting), or **checklist mode** (task ↔ checklist items).
- **Subtasks** (nested tasks) — distinct from checklist items. Expand/collapse all.
- **Dates**: due date, optional time or **all-day**, start–end range (duration), fixed or floating **time zone**.
- **Reminders**: multiple per task; defaults for all-day vs timed tasks; snooze ("Remind me later").
- **Repeat**: daily/weekly/monthly/yearly, every N, custom RRULE, "repeat from completion",
  repeat-count limit, lunar/Hebrew/Hijri/Persian/Indian calendars.
- **Priority**: None / Low / Medium / High (color-coded checkboxes).
- **Tags**: `#tag` inline, nested tags, merge tags, colors.
- **Status**: open / completed / **Won't Do**; soft delete to Trash.
- Pin, attachments, location, comments, assignee (shared lists), estimated Pomos/duration.
- **Templates** for tasks and notes.
- **Smart Recognition** in quick-add: parses dates/times ("tomorrow 3pm"), `#tag`, `!priority`,
  `^list`, optionally strips them from the title.

### Lists & organization
- Lists (task or note type), folders, colors, archive, share with members.
- **Sections** inside a list; **views**: List, **Kanban** (columns = sections), **Timeline** (Gantt).
- Group by: List, Due date, Priority, Tag, Assignee. Sort by: Due date, Title, Priority, Created time.
- **Filters** (saved queries): lists × tags × dates × priority × assignee × keyword.

### Calendar
- Views: Day, Week, Month, Year, Agenda, Multi-Day (N days), Multi-Week; keyboard D/W/M/Y/A or 1–5.
- All-day strip on top, hour grid, now-line. Drag to reschedule/resize. Habits appear as all-day items.
- Subscribe external calendars (iCal, Google, Outlook).

### Eisenhower Matrix
- 2×2: Urgent & Important · Not Urgent & Important · Urgent & Unimportant · Not Urgent & Unimportant.
- Each quadrant is an editable filter (default: priority + due date). Drag between quadrants changes priority.

### Focus (Pomodoro)
- Pomo mode (25/5/15 defaults, pomos per long break, auto-cycle) and **Stopwatch** mode.
- Link a focus session to a task; white noise; menu-bar timer.
- Stats: Today's Pomos, Today's Focus, Total Pomos, Total Focus Duration; Focus Record history; goals.

### Habits
- Habit = name, icon/color, frequency (daily / N days per week / specific weekdays / every N days),
  goal type (check-in **or** numeric goal with unit, e.g. "0/30 Minute", "0/5 Page"),
  section (Morning / Afternoon / Night / Others), reminders, start date, target days.
- Week strip header; per-habit streak and total days; habit log / notes on check-in; archive.
- Today's habits are injected into smart lists and calendar.

### Other
- Countdown (days until/since), Summary (generated report of completed work over a range),
  AI assistant (break task into subtasks, suggestions), global search (tasks, tags, lists, filters),
  notifications/activity feed, widgets, Siri intents.

## 4. Inferred data model

```
User ─┬─ Project(list)    id, name, color, kind[task|note], folderId, sortOrder, viewMode[list|kanban|timeline], archived, shared
      ├─ Folder           id, name, sortOrder
      ├─ Section(column)  id, projectId, name, sortOrder
      ├─ Task             id, projectId, sectionId?, parentId?, title, content, kind[text|checklist|note],
      │                   status[0 open|1 wontDo|2 completed], deleted, priority[0|1|3|5],
      │                   startDate?, dueDate?, isAllDay, timeZone, isFloating,
      │                   reminders[] (trigger offsets, e.g. "TRIGGER:-PT15M"), repeatFlag (RRULE), repeatFrom,
      │                   tags[], pinned, sortOrder, completedTime, createdTime, modifiedTime,
      │                   estimatedPomo, estimatedDuration, assignee, attachments[]
      ├─ ChecklistItem    id, taskId, title, status, sortOrder, startDate?, isAllDay
      ├─ Tag              name, label, parent?, color, sortOrder
      ├─ Filter           id, name, rule (JSON expression over list/tag/date/priority/assignee)
      ├─ Habit            id, name, iconRes, color, type[boolean|real], goal, step, unit,
      │                   repeatRule (RRULE), reminders[], sectionId, targetDays, startDate, archived
      ├─ HabitCheckin     habitId, date(yyyymmdd), value, goal, status, note
      ├─ PomodoroRecord   id, taskId?, kind[pomo|stopwatch], start, end, pauseDuration, note
      └─ Countdown        id, name, date, kind, style, archived
```
Priority values 0/1/3/5 and RRULE strings match the public TickTick Open API.

## 5. What "Morrow" will take from this (and what it won't)

**Take (concepts):** local-first store; smart lists as queries; quick-add with natural-language
parsing; priority/tags/subtasks/recurrence; Eisenhower matrix; calendar month/week; focus timer with
records; habits with streaks; three-pane layout and keyboard-first operation.

**Not taking:** name, icons, illustrations, colour scheme or exact layout; no sync server, sharing, or AI
in v1. Morrow gets its own visual identity (its own colours and the Inter typeface) and its own code.
