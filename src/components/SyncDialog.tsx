import { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw, X } from 'lucide-react';
import { connect, disconnect, normalizeUrl, probe, syncNow, useSyncStatus, type SyncStatus } from '../sync/engine';
import { ask } from './Confirm';

export function timeAgo(ms: number | null): string {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(ms).toLocaleDateString();
}

export function syncLabel(st: SyncStatus): string {
  switch (st.phase) {
    case 'off': return 'Sync off';
    case 'syncing': return 'Syncing…';
    case 'offline': return 'Offline';
    case 'error': return 'Sync problem';
    case 'idle': return `Synced ${timeAgo(st.lastSync)}`;
  }
}

export function SyncChip({ onOpen }: { onOpen: () => void }) {
  const st = useSyncStatus();
  const [, tick] = useState(0);
  useEffect(() => { const h = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(h); }, []);
  const Icon = st.phase === 'off' || st.phase === 'offline' ? CloudOff : st.phase === 'syncing' ? RefreshCw : Cloud;
  return (
    <button className={`sync-chip is-${st.phase}`} onClick={onOpen} title={st.error ?? st.url ?? 'Set up sync'}>
      <Icon size={13} className={st.phase === 'syncing' ? 'spin' : ''} /> {syncLabel(st)}
    </button>
  );
}

export function SyncDialog({ onClose }: { onClose: () => void }) {
  const st = useSyncStatus();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverCount, setServerCount] = useState<number | null>(null);

  // When the page itself is served by a sync server, suggest that address.
  useEffect(() => {
    if (st.phase !== 'off' || !location.protocol.startsWith('http')) return;
    fetch(location.origin + '/api/health').then((r) => r.json()).then((h) => { if (h?.app === 'planner-sync') setUrl((u) => u || location.origin); }).catch(() => undefined);
  }, [st.phase]);

  const check = async () => {
    setBusy(true); setError(null);
    try {
      const { count } = await probe(url, token);
      if (count > 0) setServerCount(count);
      else await connect(url, token, 'merge');
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  const go = async (mode: 'merge' | 'replace') => {
    setBusy(true); setError(null);
    try { await connect(url, token, mode); setServerCount(null); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog sync-dialog" role="dialog" aria-label="Sync" onClick={(e) => e.stopPropagation()}>
        <header className="dialog-head">
          <h2>Sync</h2>
          <div className="spacer" />
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </header>

        {st.phase !== 'off' ? (
          <>
            <div className={`sync-state is-${st.phase}`}>
              <strong>{syncLabel(st)}</strong>
              <span className="muted small">{st.url}</span>
              {st.error && <span className="sync-error">{st.error}</span>}
            </div>
            <p className="muted small">
              Changes upload a moment after you make them, and changes from other devices arrive within a few seconds while
              the server is reachable. Offline edits are kept and sent later. If two devices change the same item, the later edit wins.
            </p>
            <p className="muted small">This device: <code>{st.deviceId}</code></p>
            <footer className="dialog-foot">
              <button className="btn ghost danger" onClick={async () => { if (await ask({ title: 'Stop syncing on this device?', message: 'Your data stays here. Changes will no longer reach your other devices.', confirm: 'Disconnect', danger: false })) disconnect(); }}>Disconnect</button>
              <div className="spacer" />
              <button className="btn primary" disabled={st.phase === 'syncing'} onClick={() => void syncNow()}><RefreshCw size={14} /> Sync now</button>
            </footer>
          </>
        ) : serverCount !== null ? (
          <>
            <p>The server already has <strong>{serverCount}</strong> item{serverCount === 1 ? '' : 's'}. What should happen to the data on this device?</p>
            <div className="choice-list">
              <button className="choice" disabled={busy} onClick={() => go('replace')}>
                <strong>Use the server’s data</strong>
                <span className="muted small">Replaces everything on this device. Best for a new device.</span>
              </button>
              <button className="choice" disabled={busy} onClick={() => go('merge')}>
                <strong>Merge</strong>
                <span className="muted small">Keeps both. Anything you created on each side ends up on both.</span>
              </button>
            </div>
            {error && <p className="sync-error">{error}</p>}
            <footer className="dialog-foot"><div className="spacer" /><button className="btn ghost" onClick={() => setServerCount(null)}>Back</button></footer>
          </>
        ) : (
          <>
            <p className="muted small">
              Run the sync server (<code>npm run sync-server</code>) on this Mac. It prints a token the first time it starts.
              It only accepts connections from this Mac.
            </p>
            <dl className="fields">
              <dt>Server</dt>
              <dd><input className="text-input" placeholder="http://localhost:8787" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => url && setUrl(normalizeUrl(url))} /></dd>
              <dt>Token</dt>
              <dd><input className="text-input" type="password" autoComplete="off" placeholder="pl_…" value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && check()} /></dd>
            </dl>
            {error && <p className="sync-error">{error}</p>}
            <footer className="dialog-foot">
              <div className="spacer" />
              <button className="btn ghost" onClick={onClose}>Cancel</button>
              <button className="btn primary" disabled={busy || !url.trim() || !token.trim()} onClick={check}>{busy ? 'Connecting…' : 'Connect'}</button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
