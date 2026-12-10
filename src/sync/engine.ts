/**
 * Browser side of sync: keeps SyncMeta in localStorage, pushes local edits shortly after
 * they happen, pulls on focus / reconnect / every minute, and long-polls the server so
 * edits from other devices arrive within a second or two.
 */
import { useSyncExternalStore } from 'react';
import { applySyncedState, emptyState, getState, onLocalEdit, uid } from '../store';
import { applyRemote, collectChanges, type Change, type SyncMeta } from './core';

const META_KEY = 'planner.sync';

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'error';
export interface SyncStatus {
  phase: SyncPhase;
  url: string | null;
  lastSync: number | null;
  error: string | null;
  deviceId: string;
}

function loadMeta(): SyncMeta | null {
  try { return JSON.parse(localStorage.getItem(META_KEY) ?? 'null'); } catch { return null; }
}
const saveMeta = (m: SyncMeta | null) => (m ? localStorage.setItem(META_KEY, JSON.stringify(m)) : localStorage.removeItem(META_KEY));

let meta = loadMeta();
const deviceId = meta?.deviceId ?? localStorage.getItem('planner.device') ?? uid().slice(0, 8);
localStorage.setItem('planner.device', deviceId);

let status: SyncStatus = { phase: meta ? 'idle' : 'off', url: meta?.url ?? null, lastSync: meta?.lastSync ?? null, error: meta?.lastError ?? null, deviceId };
const listeners = new Set<() => void>();
const setStatus = (p: Partial<SyncStatus>) => { status = { ...status, ...p }; listeners.forEach((l) => l()); };
export const useSyncStatus = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => status);

export function normalizeUrl(u: string): string {
  let s = u.trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s)) s = 'http://' + s;
  return s;
}

async function call<T>(url: string, token: string, path: string, init: RequestInit = {}, timeoutMs = 20000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url + path, {
      ...init,
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error ?? `Server answered ${r.status}`);
    return body as T;
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('The sync server did not answer in time');
    if (e instanceof TypeError) throw new Error('Cannot reach the sync server');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

/** Check a server + token before connecting. */
export async function probe(rawUrl: string, token: string): Promise<{ count: number }> {
  const url = normalizeUrl(rawUrl);
  const health = await fetch(url + '/api/health').then((r) => r.json()).catch(() => null);
  if (health?.app !== 'planner-sync') throw new Error('No Morrow sync server at that address');
  return call<{ cursor: number; count: number }>(url, token.trim(), '/api/status');
}

let running: Promise<void> | null = null;
let again = false;

/** Push pending local changes and pull remote ones. Safe to call any time. */
export function syncNow(): Promise<void> {
  if (!meta) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again && meta);
  })().finally(() => { running = null; });
  return running;
}

async function syncOnce() {
  if (!meta) return;
  if (!navigator.onLine) { setStatus({ phase: 'offline' }); return; }
  setStatus({ phase: 'syncing' });
  try {
    let more = true;
    while (more && meta) {
      const m: SyncMeta = meta;
      const pushed = collectChanges(getState(), m);
      const r = await call<{ cursor: number; more: boolean; accepted: string[]; changes: Change[] }>(
        m.url, m.token, '/api/sync', { method: 'POST', body: JSON.stringify({ since: m.cursor, changes: pushed }) },
      );
      if (meta !== m) return; // disconnected meanwhile
      let nextBase: Record<string, number> = m.base;
      applySyncedState((s) => {
        const out = applyRemote(s, m.base, pushed, new Set(r.accepted), r.changes);
        nextBase = out.base;
        return out.state;
      });
      meta = { ...m, base: nextBase, cursor: r.cursor, lastSync: Date.now(), lastError: null };
      saveMeta(meta);
      more = r.more;
    }
    setStatus({ phase: 'idle', lastSync: meta?.lastSync ?? null, error: null });
  } catch (e) {
    const msg = (e as Error).message;
    if (meta) { meta = { ...meta, lastError: msg }; saveMeta(meta); }
    setStatus({ phase: navigator.onLine ? 'error' : 'offline', error: msg });
  }
}

/**
 * Connect this device. `replace` throws away local data and takes the server's;
 * `merge` uploads everything here and downloads everything there.
 */
export async function connect(rawUrl: string, token: string, mode: 'merge' | 'replace') {
  const url = normalizeUrl(rawUrl);
  await probe(url, token);
  if (mode === 'replace') applySyncedState(() => emptyState());
  meta = { url, token: token.trim(), deviceId, cursor: 0, base: {}, lastSync: null, lastError: null };
  saveMeta(meta);
  setStatus({ phase: 'idle', url, error: null });
  await syncNow();
  startLoops();
}

/** Stop syncing on this device. Local data stays. */
export function disconnect() {
  meta = null;
  saveMeta(null);
  stopLoops();
  setStatus({ phase: 'off', url: null, error: null, lastSync: null });
}

// ---------- background scheduling ----------
let stops: (() => void)[] = [];
let pollGen = 0;

async function longPoll(gen: number) {
  while (gen === pollGen && meta) {
    const m = meta;
    try {
      if (!navigator.onLine || document.visibilityState === 'hidden') { await sleep(5000); continue; }
      const r = await call<{ cursor: number }>(m.url, m.token, `/api/wait?since=${m.cursor}`, {}, 30000);
      if (gen !== pollGen) return;
      if (r.cursor > (meta?.cursor ?? 0)) await syncNow();
    } catch {
      await sleep(10000); // server down or asleep: back off, the interval sync will report the error
    }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function startLoops() {
  stopLoops();
  let debounce: number | undefined;
  const soon = () => { clearTimeout(debounce); debounce = window.setTimeout(syncNow, 1200); };
  const now = () => void syncNow();
  const onVisible = () => { if (document.visibilityState === 'visible') now(); };
  stops.push(onLocalEdit(soon));
  window.addEventListener('focus', now);
  window.addEventListener('online', now);
  document.addEventListener('visibilitychange', onVisible);
  const iv = window.setInterval(now, 60000);
  stops.push(() => {
    clearTimeout(debounce);
    clearInterval(iv);
    window.removeEventListener('focus', now);
    window.removeEventListener('online', now);
    document.removeEventListener('visibilitychange', onVisible);
  });
  const gen = ++pollGen;
  void longPoll(gen);
}
function stopLoops() {
  pollGen++;
  stops.forEach((s) => s());
  stops = [];
}

/** Call once at startup. */
export function startSync() {
  if (!meta) return;
  startLoops();
  void syncNow();
}
