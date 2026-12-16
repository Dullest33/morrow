/**
 * "Are you sure?" dialogs. `ask()` opens one and resolves true only if the person confirms.
 * Mount <ConfirmHost /> once (App does). Escape, Cancel or a click outside all mean no.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle } from 'lucide-react';
import { actions, getState } from '../store';

export interface AskOptions {
  title: string;
  message?: string;
  /** label of the confirming button, e.g. "Delete" */
  confirm: string;
  /** red confirm button (default true) */
  danger?: boolean;
  /** the person must type this word before the button unlocks */
  typeToConfirm?: string;
}

interface Pending extends AskOptions { resolve: (ok: boolean) => void }

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function ask(opts: AskOptions): Promise<boolean> {
  pending?.resolve(false); // only one at a time
  return new Promise((resolve) => {
    pending = { danger: true, ...opts, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

export function ConfirmHost() {
  const p = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => pending);
  const [typed, setTyped] = useState('');
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!p) return;
    setTyped('');
    // Focus the safe choice: the text box if typing is required, otherwise Cancel.
    setTimeout(() => (p.typeToConfirm ? inputRef.current : document.querySelector<HTMLButtonElement>('.confirm-cancel'))?.focus(), 0);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); settle(false); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [p]);

  if (!p) return null;
  const locked = !!p.typeToConfirm && typed.trim().toLowerCase() !== p.typeToConfirm.toLowerCase();

  return (
    <div className="overlay confirm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) settle(false); }}>
      <div className="dialog confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className="confirm-body">
          {p.danger && <span className="confirm-icon"><AlertTriangle size={18} /></span>}
          <div>
            <h2 id="confirm-title">{p.title}</h2>
            {p.message && <p>{p.message}</p>}
            {p.typeToConfirm && (
              <label className="confirm-type">
                <span>Type <strong>{p.typeToConfirm}</strong> to confirm</span>
                <input
                  ref={inputRef} className="text-input" value={typed} autoComplete="off" spellCheck={false}
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !locked) settle(true); }}
                />
              </label>
            )}
          </div>
        </div>
        <footer className="dialog-foot">
          <div className="spacer" />
          <button className="btn ghost confirm-cancel" onClick={() => settle(false)}>Cancel</button>
          <button ref={confirmRef} className={`btn ${p.danger ? 'destructive' : 'primary'}`} disabled={locked} onClick={() => settle(true)}>{p.confirm}</button>
        </footer>
      </div>
    </div>
  );
}

// ---------- task helpers ----------

const quote = (s: string) => `“${s.length > 60 ? s.slice(0, 57) + '…' : s}”`;
/** Ask, then delete a task from Trash for good. */
export async function confirmPurge(id: string): Promise<boolean> {
  const t = getState().tasks.find((x) => x.id === id);
  if (!t) return false;
  const ok = await ask({
    title: 'Delete forever?',
    message: `${quote(t.title || 'Untitled')} will be permanently deleted. This can’t be undone.`,
    confirm: 'Delete forever',
  });
  if (ok) actions.purge(id);
  return ok;
}
