// Minimal browser globals so the store module can load under Node.
const mem = new Map<string, string>();
const g = globalThis as Record<string, unknown>;
g.localStorage ??= {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
g.window ??= { addEventListener() {}, setTimeout, clearTimeout };
g.document ??= { addEventListener() {}, visibilityState: 'visible' };
