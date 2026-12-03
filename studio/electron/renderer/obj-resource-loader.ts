export type ObjTarget = { path: string; hash: string };
export const objResourceKey = (target: ObjTarget) =>
  `${target.path}@${target.hash}`;
type Entry = {
  target: ObjTarget;
  status: 'queued' | 'loading' | 'ready' | 'error';
  source?: string;
  error?: string;
};
/** Per-view immutable content versions; serial bounded reads, stale replies discarded. */
export class ObjResourceLoader {
  private entries = new Map<string, Entry>();
  private active = false;
  private disposed = false;
  private load: (path: string) => Promise<string>;
  private changed: () => void;
  constructor(load: (path: string) => Promise<string>, changed: () => void) {
    this.load = load;
    this.changed = changed;
  }
  setTargets(targets: readonly ObjTarget[]) {
    if (this.disposed) return;
    if (targets.length > 1024) throw Error('OBJ reference limit exceeded');
    const next = new Map<string, Entry>();
    for (const target of targets) {
      if (!/^[a-f0-9]{64}$/u.test(target.hash))
        throw Error('Invalid OBJ content hash');
      const key = objResourceKey(target);
      next.set(
        key,
        this.entries.get(key) ?? { target: { ...target }, status: 'queued' },
      );
    }
    this.entries = next;
    this.changed();
    void this.pump();
  }
  get sources(): Readonly<Record<string, string>> {
    return Object.fromEntries(
      [...this.entries].flatMap(([key, entry]) =>
        entry.source ? [[key, entry.source]] : [],
      ),
    );
  }
  get error(): string | undefined {
    return [...this.entries.values()].find((entry) => entry.status === 'error')
      ?.error;
  }
  retry() {
    for (const entry of this.entries.values())
      if (entry.status === 'error') entry.status = 'queued';
    void this.pump();
  }
  dispose() {
    this.disposed = true;
    this.entries.clear();
  }
  private async pump() {
    if (this.active || this.disposed) return;
    this.active = true;
    try {
      while (!this.disposed) {
        const entry = [...this.entries.values()].find(
          (item) => item.status === 'queued',
        );
        if (!entry) break;
        const key = objResourceKey(entry.target);
        entry.status = 'loading';
        const current = () => !this.disposed && this.entries.get(key) === entry;
        try {
          const source = await this.load(entry.target.path);
          if (!current()) continue;
          const prefix = 'data:model/obj;base64,';
          if (!source.startsWith(prefix) || source.length > 12 * 1024 * 1024)
            throw Error('Invalid or oversized OBJ preview');
          const decoded = atob(source.slice(prefix.length));
          if (decoded.length > 8 * 1024 * 1024)
            throw Error('OBJ preview exceeds 8MiB');
          const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
          const hash = Array.from(
            new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
            (b) => b.toString(16).padStart(2, '0'),
          ).join('');
          if (!current()) continue;
          if (hash !== entry.target.hash)
            throw Error(
              'OBJ content hash changed; refresh the project revision',
            );
          const retained = [...this.entries.values()].reduce(
            (n, e) => n + (e.source?.length ?? 0) * 2,
            source.length * 2,
          );
          if (retained > 32 * 1024 * 1024)
            throw Error('OBJ preview residency exceeds 32MiB');
          entry.source = source;
          entry.status = 'ready';
        } catch (error) {
          if (current()) {
            entry.status = 'error';
            entry.error =
              error instanceof Error ? error.message : String(error);
          }
        }
        if (current()) this.changed();
      }
    } finally {
      this.active = false;
    }
  }
}
