import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { State, Task } from '../src/types';
import { applyRemote, collectChanges, stampLocalEdits, type Change, type SyncMeta } from '../src/sync/core';
import { emptyState } from '../src/store';
import { createSyncServer, SyncStore, type WireChange } from './server';

interface Device { state: State; meta: SyncMeta }
let clock = 1_000_000;
const tick = () => (clock += 1000);

const device = (id: string): Device => ({
  state: emptyState(),
  meta: { url: '', token: '', deviceId: id, cursor: 0, base: {}, lastSync: null, lastError: null },
});
const edit = (d: Device, fn: (s: State) => State) => { d.state = stampLocalEdits(d.state, fn(d.state), tick()); };
const task = (id: string, title: string): Task => ({
  id, listId: 'inbox', sectionId: null, parentId: null, title, notes: '', priority: 0, start: null, due: null, time: null,
  tags: [], repeat: null, status: 'open', deleted: false, pinned: false, order: 0, estPomos: 0, createdAt: 0, completedAt: null,
});
const addTask = (d: Device, id: string, title: string) => edit(d, (s) => ({ ...s, tasks: [...s.tasks, task(id, title)] }));
const rename = (d: Device, id: string, title: string) => edit(d, (s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, title } : t)) }));
const remove = (d: Device, id: string) => edit(d, (s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
const titles = (d: Device) => d.state.tasks.map((t) => t.title).sort();

function sync(d: Device, store: SyncStore, space: number, midFlight?: () => void) {
  const pushed = collectChanges(d.state, d.meta);
  const r = store.sync(space, d.meta.cursor, pushed as WireChange[]);
  midFlight?.();
  const out = applyRemote(d.state, d.meta.base, pushed, new Set(r.accepted), r.changes as Change[]);
  d.state = out.state;
  d.meta = { ...d.meta, base: out.base, cursor: r.cursor };
  return pushed.length;
}

describe('two devices', () => {
  const setup = () => {
    const store = new SyncStore(':memory:');
    store.createSpace();
    return { store, space: 1, a: device('A'), b: device('B') };
  };

  it('initial upload and download, then nothing left to push', () => {
    const { store, space, a, b } = setup();
    addTask(a, 't1', 'Buy milk');
    sync(a, store, space);
    sync(b, store, space);
    expect(titles(b)).toEqual(['Buy milk']);
    expect(collectChanges(a.state, a.meta)).toEqual([]);
    expect(collectChanges(b.state, b.meta)).toEqual([]);
  });

  it('concurrent edits: the later edit wins on both devices', () => {
    const { store, space, a, b } = setup();
    addTask(a, 't1', 'Draft');
    sync(a, store, space); sync(b, store, space);
    rename(a, 't1', 'from A');
    rename(b, 't1', 'from B'); // later
    sync(b, store, space);
    sync(a, store, space); // A's older edit is rejected, B's version comes back
    sync(b, store, space);
    expect(titles(a)).toEqual(['from B']);
    expect(titles(b)).toEqual(['from B']);
    expect(collectChanges(a.state, a.meta)).toEqual([]);
  });

  it('a newer local edit survives an older incoming one', () => {
    const { store, space, a, b } = setup();
    addTask(a, 't1', 'v1');
    sync(a, store, space); sync(b, store, space);
    rename(b, 't1', 'B older');
    sync(b, store, space);
    rename(a, 't1', 'A newer'); // not yet pushed, newer than B's
    // A pulls B's change without pushing (simulate by pushing nothing: base unchanged)
    const r = store.sync(space, a.meta.cursor, []);
    const out = applyRemote(a.state, a.meta.base, [], new Set(), r.changes as Change[]);
    expect(out.state.tasks[0].title).toBe('A newer');
    a.state = out.state; a.meta = { ...a.meta, base: out.base, cursor: r.cursor };
    sync(a, store, space); sync(b, store, space);
    expect(titles(b)).toEqual(['A newer']);
  });

  it('deletions propagate and tombstones clear', () => {
    const { store, space, a, b } = setup();
    addTask(a, 't1', 'x'); addTask(a, 't2', 'y');
    sync(a, store, space); sync(b, store, space);
    remove(b, 't1');
    expect(b.state.tombstones).toHaveProperty('tasks:t1');
    sync(b, store, space);
    expect(b.state.tombstones).toEqual({});
    sync(a, store, space);
    expect(titles(a)).toEqual(['y']);
    expect(store.status(space).count).toBe(3); // t2 + inbox list + settings
  });

  it('an edit made while a sync request is in flight stays pending', () => {
    const { store, space, a } = setup();
    addTask(a, 't1', 'first');
    sync(a, store, space, () => rename(a, 't1', 'second'));
    const pending = collectChanges(a.state, a.meta);
    expect(pending.map((c) => (c.data as Task).title)).toEqual(['second']);
    sync(a, store, space);
    expect(collectChanges(a.state, a.meta)).toEqual([]);
  });

  it('settings sync; timer stays local', () => {
    const { store, space, a, b } = setup();
    edit(a, (s) => ({ ...s, settings: { ...s.settings, pomo: 50 }, timer: { ...s.timer, running: true } }));
    sync(a, store, space); sync(b, store, space);
    expect(b.state.settings.pomo).toBe(50);
    expect(b.state.timer.running).toBe(false);
  });

  it('spaces are isolated', () => {
    const store = new SyncStore(':memory:');
    store.createSpace(); store.createSpace();
    const a = device('A'); const b = device('B');
    addTask(a, 't1', 'private');
    sync(a, store, 1); sync(b, store, 2);
    expect(titles(b)).toEqual([]);
  });

  it('resends from zero when the server was reset', () => {
    const { store, space, b } = setup();
    b.meta.cursor = 999;
    const a = device('A'); addTask(a, 't1', 'x'); sync(a, store, space);
    sync(b, store, space);
    expect(titles(b)).toEqual(['x']);
  });
});

describe('HTTP API', () => {
  const store = new SyncStore(':memory:');
  const token = store.createSpace();
  const server = createSyncServer(store);
  let base = '';
  beforeAll(() => new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; ok(); })));
  afterAll(() => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }));
  const call = (path: string, init: RequestInit = {}, tok: string | null = token) =>
    fetch(base + path, { ...init, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) } });

  it('health is public, everything else needs the token', async () => {
    expect((await call('/api/health', {}, null)).status).toBe(200);
    expect((await call('/api/status', {}, null)).status).toBe(401);
    expect((await call('/api/status', {}, 'pl_wrong')).status).toBe(401);
    expect(await (await call('/api/status')).json()).toEqual({ cursor: 0, count: 0 });
  });

  it('refuses requests addressed to another host name (DNS rebinding)', async () => {
    const { request } = await import('node:http');
    const status = await new Promise<number>((ok) => {
      const u = new URL(base);
      request({ host: u.hostname, port: u.port, path: '/api/health', headers: { Host: 'evil.example:80' } }, (r) => { r.resume(); ok(r.statusCode ?? 0); }).end();
    });
    expect(status).toBe(403);
  });

  it('only treats loopback callers as local', async () => {
    const { isLocalRequest } = await import('./server');
    const req = (addr: string, host: string) => ({ socket: { remoteAddress: addr }, headers: { host } }) as never;
    expect(isLocalRequest(req('127.0.0.1', 'localhost:8787'))).toBe(true);
    expect(isLocalRequest(req('::1', '[::1]:8787'))).toBe(true);
    expect(isLocalRequest(req('192.168.1.20', '127.0.0.1:8787'))).toBe(false);
    expect(isLocalRequest(req('127.0.0.1', '192.168.1.5:8787'))).toBe(false);
  });

  it('rejects malformed changes', async () => {
    const r = await call('/api/sync', { method: 'POST', body: JSON.stringify({ since: 0, changes: [{ col: 'tasks' }] }) });
    expect(r.status).toBe(400);
  });

  it('long-poll wakes up when another device pushes', async () => {
    const waiting = call('/api/wait?since=0').then((r) => r.json());
    await new Promise((r) => setTimeout(r, 50));
    const push = await call('/api/sync', { method: 'POST', body: JSON.stringify({ since: 0, changes: [{ col: 'tasks', id: 'x', data: { id: 'x', title: 'hi' }, updatedAt: 5, device: 'A' }] }) });
    expect((await push.json()).accepted).toEqual(['tasks:x']);
    expect(await waiting).toEqual({ cursor: 1 });
  });
});
