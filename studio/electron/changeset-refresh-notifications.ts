import { CHANGESET_REFRESH_LIMIT, type ChangeSetRefresh } from '../contracts/changeset-refresh.ts';
import { CoalescedUpdate } from './coalesced-update.ts';

/** Derived presentation invalidations. Overflow never drops history. */
export class ChangeSetRefreshNotifications {
  readonly #projectRoot: string;
  readonly #updates: CoalescedUpdate;
  readonly #ids = new Set<string>();
  #all = false;
  #disposed = false;

  constructor(projectRoot: string, publish: (value: ChangeSetRefresh) => void, delayMs = 80) {
    this.#projectRoot = projectRoot;
    this.#updates = new CoalescedUpdate(() => {
      const value: ChangeSetRefresh = this.#all
        ? { format: 'changeset-refresh/1', projectRoot: this.#projectRoot, scope: 'all' }
        : { format: 'changeset-refresh/1', projectRoot: this.#projectRoot, scope: 'records', ids: [...this.#ids].sort() };
      this.#all = false;
      this.#ids.clear();
      publish(value);
    }, delayMs);
  }

  request(filename: string | null, event?: 'rename' | 'change'): boolean {
    if (this.#disposed) return false;
    const path = String(filename ?? '').replaceAll('\\', '/');
    // Windows reports parent-directory metadata changes for atomic file writes.
    // File events identify those records; directory replacement is a rename.
    if (path === '.aigame/local/changes' && event === 'change') return true;
    const ancestorReplaced = event === 'rename' && (path === '.aigame' || path === '.aigame/local');
    // Atomic replacement stages a UUID-suffixed temporary next to its target.
    // Both events address the durable target; never read the temporary file.
    const match = /^\.aigame\/local\/changes\/changeset_([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.json(?:\.[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.tmp)?$/u.exec(path);
    if (!match && !ancestorReplaced && path && path !== '.aigame/local/changes' && !path.startsWith('.aigame/local/changes/')) return false;
    if (!match) this.#all = true;
    else if (!this.#all) {
      this.#ids.add('changeset:' + match[1]);
      if (this.#ids.size > CHANGESET_REFRESH_LIMIT) this.#all = true;
    }
    if (this.#all) this.#ids.clear();
    this.#updates.request();
    return true;
  }

  dispose() {
    this.#disposed = true;
    this.#updates.dispose();
    this.#ids.clear();
    this.#all = false;
  }
}
