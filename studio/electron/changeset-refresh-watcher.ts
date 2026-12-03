import { statSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import type { ChangeSetRefresh } from '../contracts/changeset-refresh.ts';
import { ChangeSetRefreshNotifications } from './changeset-refresh-notifications.ts';

const directory = '.aigame/local/changes';

/** Contents have a dedicated watch; the project watch owns directory lifecycle. */
export class ChangeSetRefreshWatcher {
  readonly #path: string;
  readonly #updates: ChangeSetRefreshNotifications;
  #watcher: FSWatcher | null = null;
  #identity: string | null = null;
  #disposed = false;

  constructor(projectRoot: string, publish: (value: ChangeSetRefresh) => void, delayMs = 80) {
    this.#path = join(projectRoot, directory);
    this.#updates = new ChangeSetRefreshNotifications(projectRoot, publish, delayMs);
    this.#reconcile(false);
  }

  #reconcile(invalidate: boolean) {
    let identity: string | null = null;
    try {
      const stat = statSync(this.#path, { bigint: true });
      if (stat.isDirectory()) identity = `${stat.dev}:${stat.ino}`;
    } catch { /* Missing/unreadable directory requires a full read, not success. */ }
    if (identity !== this.#identity || !this.#watcher) {
      this.#watcher?.close();
      this.#watcher = null;
      this.#identity = identity;
      invalidate = true;
      if (identity !== null) {
        try {
          const watcher = watch(this.#path, { recursive: true }, (event, filename) => {
            if (this.#disposed || this.#watcher !== watcher) return;
            this.#updates.request(filename ? `${directory}/${filename}` : null, event);
          });
          this.#watcher = watcher;
          watcher.on('error', () => {
            if (this.#disposed || this.#watcher !== watcher) return;
            watcher.close();
            this.#watcher = null;
            this.#updates.request(null);
          });
        } catch { /* A later project event retries; the full refresh reports errors. */ }
      }
    }
    if (invalidate) this.#updates.request(null);
  }

  request(filename: string | null, event?: 'rename' | 'change'): boolean {
    if (this.#disposed) return false;
    const path = String(filename ?? '').replaceAll('\\', '/');
    const ancestor = path === '.aigame' || path === '.aigame/local' || path === directory;
    if (!path || ancestor || !this.#watcher) this.#reconcile(ancestor && event === 'rename');
    return !path || ancestor || path.startsWith(`${directory}/`);
  }

  dispose() {
    this.#disposed = true;
    this.#watcher?.close();
    this.#watcher = null;
    this.#updates.dispose();
  }
}
