import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';

/** Small public JSON only. The caller must hash newly read durable bytes before
 * every lookup and must reconcile fresh receipts after every hit. */
export class ChangeSetPublicProjectionCache {
  readonly #entries = new Map<
    string,
    { revision: string; json: string; bytes: number }
  >();
  #bytes = 0;
  readonly #maxEntries: number;
  readonly #maxBytes: number;

  constructor(maxEntries = 64, maxBytes = 8 * 1024 * 1024) {
    this.#maxEntries = maxEntries;
    this.#maxBytes = maxBytes;
  }

  get(path: string, revision: string): StudioChangeSet | undefined {
    const entry = this.#entries.get(path);
    if (!entry) return undefined;
    if (entry.revision !== revision) {
      this.delete(path);
      return undefined;
    }
    this.#entries.delete(path);
    this.#entries.set(path, entry);
    // Parsing the bounded public record gives each caller an owned graph. No
    // cached object can be mutated by receipt recovery or a public API caller.
    return JSON.parse(entry.json) as StudioChangeSet;
  }

  set(path: string, revision: string, value: StudioChangeSet): void {
    this.delete(path);
    // Never retain private base64 bodies, even if an internal caller accidentally
    // supplies a stored record rather than the declared public type.
    if ('approvedFiles' in value || 'originalFiles' in value) return;
    const json = JSON.stringify(value);
    const bytes = 2 * (path.length + revision.length + json.length);
    if (this.#maxEntries < 1 || bytes > this.#maxBytes) return;
    while (
      this.#entries.size >= this.#maxEntries ||
      this.#bytes + bytes > this.#maxBytes
    ) {
      this.delete(this.#entries.keys().next().value!);
    }
    this.#entries.set(path, { revision, json, bytes });
    this.#bytes += bytes;
  }

  delete(path: string): void {
    const entry = this.#entries.get(path);
    if (!entry) return;
    this.#bytes -= entry.bytes;
    this.#entries.delete(path);
  }
}
