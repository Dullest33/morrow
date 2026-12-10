/**
 * Morrow sync server — no dependencies beyond Node 22+ (node:sqlite, node:http).
 *
 *   node server/server.ts                     start on 127.0.0.1:8787, data in ./sync-data
 *
 * Local only: it listens on 127.0.0.1 and refuses any request that does not come from this
 * computer (or whose Host header names another machine, which blocks DNS-rebinding tricks).
 *   node server/server.ts --new-token laptop  print another token for a new sync space
 *
 * Each token owns one "space": an isolated set of records. Devices that share a token see the
 * same data. Records are stored as opaque JSON; the newest `updatedAt` wins per record.
 * If ../dist exists (npm run build), the web app is served at / as well.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface WireChange {
  col: string;
  id: string;
  data: Record<string, unknown> | null;
  updatedAt: number;
  device?: string;
}

interface Row {
  col: string;
  id: string;
  data: string | null;
  updated_at: number;
  device: string;
  seq: number;
}

const PAGE = 5000;
const MAX_BODY = 25 * 1024 * 1024;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class SyncStore {
  db: DatabaseSync;
  waiters = new Map<number, Set<(cursor: number) => void>>();

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS spaces (
        id INTEGER PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        created INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS records (
        space INTEGER NOT NULL, col TEXT NOT NULL, id TEXT NOT NULL, data TEXT,
        updated_at INTEGER NOT NULL, device TEXT NOT NULL DEFAULT '', seq INTEGER NOT NULL,
        PRIMARY KEY (space, col, id)
      );
      CREATE INDEX IF NOT EXISTS records_seq ON records (space, seq);
    `);
  }

  createSpace(name = 'default'): string {
    const token = 'pl_' + randomBytes(24).toString('base64url');
    this.db.prepare('INSERT INTO spaces (token_hash, name, created) VALUES (?, ?, ?)').run(hash(token), name, Date.now());
    return token;
  }

  spaceCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM spaces').get() as { n: number }).n;
  }

  spaceFor(token: string | null): number | null {
    if (!token) return null;
    const row = this.db.prepare('SELECT id FROM spaces WHERE token_hash = ?').get(hash(token)) as { id: number } | undefined;
    return row?.id ?? null;
  }

  cursor(space: number): number {
    return (this.db.prepare('SELECT seq FROM spaces WHERE id = ?').get(space) as { seq: number }).seq;
  }

  status(space: number) {
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE space = ? AND data IS NOT NULL').get(space) as { n: number }).n;
    return { cursor: this.cursor(space), count };
  }

  /** Apply pushed changes (newest wins), then return everything after `since`. */
  sync(space: number, since: number, changes: WireChange[]) {
    if (since > this.cursor(space)) since = 0; // server data was reset: send everything again
    const accepted: string[] = [];
    const conflicts: Row[] = [];
    const get = this.db.prepare('SELECT col, id, data, updated_at, device, seq FROM records WHERE space = ? AND col = ? AND id = ?');
    const put = this.db.prepare(`
      INSERT INTO records (space, col, id, data, updated_at, device, seq) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (space, col, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at,
        device = excluded.device, seq = excluded.seq`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let seq = this.cursor(space);
      for (const c of changes) {
        const existing = get.get(space, c.col, c.id) as Row | undefined;
        const device = c.device ?? '';
        const newer = !existing || c.updatedAt > existing.updated_at || (c.updatedAt === existing.updated_at && device > existing.device);
        if (!newer) {
          if (existing && !(existing.updated_at === c.updatedAt && existing.device === device)) conflicts.push(existing);
          else accepted.push(`${c.col}:${c.id}`); // identical re-send
          continue;
        }
        put.run(space, c.col, c.id, c.data === null ? null : JSON.stringify(c.data), c.updatedAt, device, ++seq);
        accepted.push(`${c.col}:${c.id}`);
      }
      this.db.prepare('UPDATE spaces SET seq = ? WHERE id = ?').run(seq, space);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }

    const rows = this.db.prepare('SELECT col, id, data, updated_at, device, seq FROM records WHERE space = ? AND seq > ? ORDER BY seq LIMIT ?')
      .all(space, since, PAGE) as unknown as Row[];
    const cursor = rows.length ? rows[rows.length - 1].seq : Math.max(since, 0);
    const more = rows.length === PAGE;
    const seen = new Set(rows.map((r) => `${r.col}:${r.id}`));
    const out = [...rows, ...conflicts.filter((r) => !seen.has(`${r.col}:${r.id}`))].map(toWire);
    if (changes.length && accepted.length) this.notify(space);
    return { cursor: more ? cursor : Math.max(cursor, this.cursor(space)), more, accepted, changes: out };
  }

  /** Resolve when the space's cursor moves past `since`, or after `ms`. */
  wait(space: number, since: number, ms: number): Promise<number> {
    const now = this.cursor(space);
    if (now > since) return Promise.resolve(now);
    return new Promise((done) => {
      const set = this.waiters.get(space) ?? new Set();
      this.waiters.set(space, set);
      const fn = (c: number) => { clearTimeout(t); set.delete(fn); done(c); };
      const t = setTimeout(() => fn(this.cursor(space)), ms);
      set.add(fn);
    });
  }

  notify(space: number) {
    const c = this.cursor(space);
    for (const fn of [...(this.waiters.get(space) ?? [])]) fn(c);
  }
}

const toWire = (r: Row): WireChange => ({
  col: r.col, id: r.id, data: r.data === null ? null : JSON.parse(r.data), updatedAt: r.updated_at, device: r.device,
});

function validChanges(x: unknown): x is WireChange[] {
  return Array.isArray(x) && x.every((c) =>
    c && typeof c === 'object' &&
    typeof c.col === 'string' && c.col.length > 0 && c.col.length <= 32 &&
    typeof c.id === 'string' && c.id.length > 0 && c.id.length <= 200 &&
    typeof c.updatedAt === 'number' && Number.isFinite(c.updatedAt) &&
    (c.data === null || (typeof c.data === 'object' && !Array.isArray(c.data))) &&
    (c.device === undefined || (typeof c.device === 'string' && c.device.length <= 100)));
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** True only for requests from this machine, addressed to this machine. */
export function isLocalRequest(req: IncomingMessage): boolean {
  if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false;
  const host = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  return LOCAL_HOSTNAMES.has(host);
}

export function createSyncServer(store: SyncStore, staticDir?: string): Server {
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const readJson = (req: IncomingMessage) => new Promise<unknown>((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { fail(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { fail(e); } });
    req.on('error', fail);
  });

  return createServer(async (req, res) => {
    // Any origin may call the API: requests carry a bearer token, never cookies.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    if (!isLocalRequest(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'This sync server only accepts connections from this computer' }));
      return;
    }
    const url = new URL(req.url ?? '/', 'http://x');
    try {
      if (url.pathname === '/api/health') return send(res, 200, { ok: true, app: 'planner-sync', version: 1 });

      if (url.pathname.startsWith('/api/')) {
        const auth = req.headers.authorization ?? '';
        const space = store.spaceFor(auth.startsWith('Bearer ') ? auth.slice(7).trim() : null);
        if (space === null) return send(res, 401, { error: 'Unknown or missing sync token' });

        if (url.pathname === '/api/status' && req.method === 'GET') return send(res, 200, store.status(space));

        if (url.pathname === '/api/sync' && req.method === 'POST') {
          const body = await readJson(req) as { since?: unknown; changes?: unknown };
          const since = typeof body.since === 'number' && body.since >= 0 ? body.since : 0;
          const changes = body.changes ?? [];
          if (!validChanges(changes)) return send(res, 400, { error: 'Malformed changes' });
          return send(res, 200, store.sync(space, since, changes));
        }

        if (url.pathname === '/api/wait' && req.method === 'GET') {
          const since = Number(url.searchParams.get('since') ?? 0) || 0;
          let closed = false;
          req.on('close', () => { closed = true; });
          const cursor = await store.wait(space, since, 25000);
          if (!closed) send(res, 200, { cursor });
          return;
        }
        return send(res, 404, { error: 'Not found' });
      }

      if (staticDir && (req.method === 'GET' || req.method === 'HEAD')) {
        const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
        let file = resolve(staticDir, rel || 'index.html');
        if (!file.startsWith(resolve(staticDir) + sep) && file !== resolve(staticDir)) return send(res, 403, { error: 'Forbidden' });
        if (!existsSync(file) || statSync(file).isDirectory()) file = join(staticDir, 'index.html');
        res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
        res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
        return;
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      send(res, (e as Error).message === 'too large' ? 413 : 400, { error: (e as Error).message });
    }
  });
}

// ---------- CLI ----------
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const here = dirname(fileURLToPath(import.meta.url));
  const dataDir = resolve(arg('data') ?? process.env.DATA_DIR ?? join(here, '..', 'sync-data'));
  const store = new SyncStore(join(dataDir, 'planner-sync.db'));

  const newToken = process.argv.includes('--new-token');
  if (newToken || store.spaceCount() === 0) {
    const name = (newToken && arg('new-token')) || 'default';
    const token = store.createSpace(name);
    console.log(`\nNew sync space "${name}". Token (shown once, keep it safe):\n\n  ${token}\n`);
    if (newToken) process.exit(0);
  }

  const port = Number(arg('port') ?? process.env.PORT ?? 8787);
  const host = '127.0.0.1'; // never listen on the network
  const dist = resolve(here, '..', 'dist');
  const server = createSyncServer(store, existsSync(join(dist, 'index.html')) ? dist : undefined);
  server.listen(port, host, () => {
    console.log(`Morrow sync server on http://${host}:${port}  (data: ${dataDir})`);
    if (existsSync(join(dist, 'index.html'))) console.log('Serving the web app from dist/ at the same address.');
  });
}
