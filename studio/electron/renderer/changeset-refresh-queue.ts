import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { CHANGESET_REFRESH_LIMIT, parseChangeSetRefresh, type ChangeSetRefresh, type SelectedChangeSet } from '../../contracts/changeset-refresh.ts';

type Options = {
  projectRoot: string;
  readAll: () => Promise<StudioChangeSet[]>;
  readSelected: (ids: string[]) => Promise<SelectedChangeSet[]>;
  publish: (update: (current: StudioChangeSet[]) => StudioChangeSet[]) => void;
  onError: (error: unknown) => void;
};

/** A project owns one serial refresh queue; records remain durable authority. */
export class ChangeSetRefreshQueue {
  readonly #options: Options;
  readonly #ids = new Set<string>();
  #all = false;
  #disposed = false;
  #running: Promise<void> | null = null;

  constructor(options: Options) { this.#options = options; }

  requestFull() {
    return this.request({ format: 'changeset-refresh/1', projectRoot: this.#options.projectRoot, scope: 'all' });
  }

  request(input: ChangeSetRefresh): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    let value: ChangeSetRefresh;
    try { value = parseChangeSetRefresh(input); }
    catch (error) { this.#options.onError(error); return Promise.resolve(); }
    if (value.projectRoot !== this.#options.projectRoot) return Promise.resolve();
    if (value.scope === 'all') this.#all = true;
    else if (!this.#all) {
      for (const id of value.ids) this.#ids.add(id);
      if (this.#ids.size > CHANGESET_REFRESH_LIMIT) this.#all = true;
    }
    if (this.#all) this.#ids.clear();
    this.#running ??= Promise.resolve().then(() => this.#drain());
    return this.#running;
  }

  async #drain() {
    try {
      while (!this.#disposed && (this.#all || this.#ids.size)) {
        const all = this.#all, ids = [...this.#ids];
        this.#all = false;
        this.#ids.clear();
        try {
          if (all) {
            const changes = await this.#options.readAll();
            if (!this.#disposed) this.#options.publish(() => changes);
          } else {
            const records = await this.#options.readSelected(ids);
            if (this.#disposed) continue;
            if (records.length !== ids.length || new Set(records.map(r => r.id)).size !== ids.length ||
                records.some(r => !ids.includes(r.id) || (r.change !== null && r.change.id !== r.id)))
              throw new Error('提案刷新响应与请求 ID 不一致。');
            const replacements = new Map(records.map(r => [r.id, r.change]));
            this.#options.publish(current => {
              const next: StudioChangeSet[] = [];
              const existing = new Set<string>();
              for (const change of current) {
                existing.add(change.id);
                const replacement = replacements.has(change.id) ? replacements.get(change.id) : change;
                if (replacement) next.push(replacement);
              }
              for (const { id, change } of records) if (change && !existing.has(id)) next.push(change);
              return next.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            });
          }
        } catch (error) {
          if (!this.#disposed) this.#options.onError(error);
        }
      }
    } finally { this.#running = null; }
  }

  dispose() {
    this.#disposed = true;
    this.#all = false;
    this.#ids.clear();
  }
}
