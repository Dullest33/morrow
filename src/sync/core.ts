/**
 * Pure sync logic: change detection, push payloads and merging remote changes.
 *
 * Model: every syncable record carries `updatedAt` (stamped by the store on each local edit).
 * Deletions leave a tombstone until the server confirms them. The server keeps the newest
 * version of each record (last writer wins, ties broken by device id) and hands out an
 * increasing sequence number, so a device only asks for what changed since its cursor.
 */
import type { State } from '../types';

export const COLLECTIONS = ['lists', 'sections', 'filters', 'tasks', 'habits', 'focus'] as const;
export type Collection = (typeof COLLECTIONS)[number] | 'settings';

export interface Change {
  col: Collection;
  id: string;
  /** null = deleted */
  data: Record<string, unknown> | null;
  updatedAt: number;
  device?: string;
}

export interface SyncMeta {
  url: string;
  token: string;
  deviceId: string;
  /** last server sequence number this device has seen */
  cursor: number;
  /** "col:id" → updatedAt of the version both sides agree on */
  base: Record<string, number>;
  lastSync: number | null;
  lastError: string | null;
}

export const key = (col: Collection, id: string) => `${col}:${id}`;
const SETTINGS_ID = 'settings';

type Rec = { id: string; updatedAt?: number };

/** Every syncable record in the state, with its effective timestamp. */
export function records(s: State): { col: Collection; id: string; data: Record<string, unknown>; updatedAt: number }[] {
  const out: { col: Collection; id: string; data: Record<string, unknown>; updatedAt: number }[] = [];
  for (const col of COLLECTIONS) {
    for (const r of s[col] as Rec[]) out.push({ col, id: r.id, data: r as unknown as Record<string, unknown>, updatedAt: r.updatedAt ?? 1 });
  }
  out.push({ col: 'settings', id: SETTINGS_ID, data: s.settings as unknown as Record<string, unknown>, updatedAt: s.settingsUpdatedAt ?? 1 });
  return out;
}

/** What this device must send: records the server hasn't confirmed, plus pending deletions. */
export function collectChanges(s: State, meta: Pick<SyncMeta, 'base' | 'deviceId'>): Change[] {
  const out: Change[] = [];
  for (const r of records(s)) {
    if (meta.base[key(r.col, r.id)] !== r.updatedAt) out.push({ col: r.col, id: r.id, data: r.data, updatedAt: r.updatedAt, device: meta.deviceId });
  }
  for (const [k, ts] of Object.entries(s.tombstones ?? {})) {
    const i = k.indexOf(':');
    out.push({ col: k.slice(0, i) as Collection, id: k.slice(i + 1), data: null, updatedAt: ts, device: meta.deviceId });
  }
  return out;
}

/**
 * After the server answered: note what it accepted, then fold in remote changes.
 * A local edit that is newer than the incoming version and not yet confirmed wins and stays pending.
 * Returns the new state and the updated base map.
 */
export function applyRemote(
  s: State,
  base: Record<string, number>,
  pushed: Change[],
  accepted: Set<string>,
  incoming: Change[],
): { state: State; base: Record<string, number> } {
  const nextBase = { ...base };
  const tomb = { ...(s.tombstones ?? {}) };
  const local = new Map(records(s).map((r) => [key(r.col, r.id), r.updatedAt]));

  // 1. confirmations — only if the record wasn't edited again while the request was in flight
  for (const c of pushed) {
    const k = key(c.col, c.id);
    if (!accepted.has(k)) continue;
    if (c.data === null) {
      if (tomb[k] === c.updatedAt) delete tomb[k];
      delete nextBase[k];
    } else if (local.get(k) === c.updatedAt) {
      nextBase[k] = c.updatedAt;
    }
  }

  // 2. remote changes, newest per record
  const latest = new Map<string, Change>();
  for (const c of incoming) {
    const k = key(c.col, c.id);
    const prev = latest.get(k);
    if (!prev || c.updatedAt >= prev.updatedAt) latest.set(k, c);
  }

  const cols: Record<string, Map<string, Rec>> = {};
  for (const col of COLLECTIONS) cols[col] = new Map((s[col] as Rec[]).map((r) => [r.id, r]));
  let settings = s.settings;
  let settingsUpdatedAt = s.settingsUpdatedAt;
  let changed = false;

  for (const [k, c] of latest) {
    const localTs = local.get(k) ?? tomb[k];
    const pendingLocal = localTs !== undefined && nextBase[k] !== localTs;
    if (pendingLocal && localTs! > c.updatedAt) continue; // our unconfirmed edit is newer
    if (localTs === c.updatedAt && c.data !== null) { nextBase[k] = c.updatedAt; continue; } // already have it
    changed = true;
    if (c.col === 'settings') {
      if (c.data) { settings = { ...settings, ...(c.data as object) }; settingsUpdatedAt = c.updatedAt; nextBase[k] = c.updatedAt; }
      continue;
    }
    const map = cols[c.col];
    if (!map) continue; // unknown collection from a newer client
    if (c.data === null) {
      map.delete(c.id);
      delete tomb[k];
      delete nextBase[k];
    } else {
      map.set(c.id, { ...(c.data as unknown as Rec), id: c.id, updatedAt: c.updatedAt });
      delete tomb[k];
      nextBase[k] = c.updatedAt;
    }
  }

  const state: State = changed
    ? {
      ...s,
      ...Object.fromEntries(COLLECTIONS.map((col) => [col, [...cols[col].values()]])),
      settings, settingsUpdatedAt, tombstones: tomb,
    } as State
    : { ...s, tombstones: tomb };
  return { state, base: nextBase };
}

/**
 * Stamp edits made by a local action: records whose object identity changed get `updatedAt = now`,
 * records that disappeared get a tombstone. Actions only replace the objects they modify, so this
 * is exact without each action having to remember to stamp.
 */
export function stampLocalEdits(prev: State, next: State, now = Date.now()): State {
  let out = next;
  const tomb = { ...(next.tombstones ?? {}) };
  let tombChanged = false;
  for (const col of COLLECTIONS) {
    const before = prev[col] as Rec[];
    const after = next[col] as Rec[];
    if (before === after) continue;
    const old = new Map(before.map((r) => [r.id, r]));
    let touched = false;
    const stamped = after.map((r) => {
      if (old.get(r.id) === r) return r;
      touched = true;
      return { ...r, updatedAt: now };
    });
    const ids = new Set(after.map((r) => r.id));
    for (const r of before) if (!ids.has(r.id)) { tomb[key(col, r.id)] = now; tombChanged = true; }
    if (touched) out = { ...out, [col]: stamped };
  }
  if (prev.settings !== next.settings) out = { ...out, settingsUpdatedAt: now };
  if (tombChanged) out = { ...out, tombstones: tomb };
  return out;
}
