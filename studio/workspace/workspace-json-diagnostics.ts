import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
} from 'node:fs';
import { ProjectError } from '../contracts/project.ts';
import { validJsonBytes } from './json-byte-syntax.ts';

type Entry = { hash: string; diagnostic: 0 | 1 };
const SCRATCH_BYTES = 64 * 1024;

/** Derived syntax status only: every lookup hashes the current file bytes.
 * One synchronous workspace owner, bounded metadata and reusable read scratch.
 * This does not cache authoring validation, scene state or filesystem authority. */
export class WorkspaceJsonDiagnostics {
  readonly #entries = new Map<string, Entry>();
  readonly #maxEntries: number;
  readonly #maxKeyCodeUnits: number;
  #keyCodeUnits = 0;
  #scratch: Buffer | undefined;
  #closed = false;
  #fullReads = 0;
  #hashBytes = 0;
  #hits = 0;

  constructor(options: { maxEntries?: number; maxKeyCodeUnits?: number } = {}) {
    this.#maxEntries = options.maxEntries ?? 4096;
    this.#maxKeyCodeUnits = options.maxKeyCodeUnits ?? 524288;
    if (
      !Number.isInteger(this.#maxEntries) ||
      this.#maxEntries < 1 ||
      this.#maxEntries > 4096 ||
      !Number.isInteger(this.#maxKeyCodeUnits) ||
      this.#maxKeyCodeUnits < 1 ||
      this.#maxKeyCodeUnits > 524288
    )
      throw new ProjectError(
        'WORKSPACE_JSON_DIAGNOSTICS_CAPACITY',
        'Invalid syntax-cache metadata budget.',
      );
  }

  get work() {
    return {
      entries: this.#entries.size,
      keyCodeUnits: this.#keyCodeUnits,
      scratchBytes: this.#scratch?.byteLength ?? 0,
      fullReads: this.#fullReads,
      hashBytes: this.#hashBytes,
      hits: this.#hits,
      closed: this.#closed,
    };
  }

  #assertOpen() {
    if (this.#closed)
      throw new ProjectError(
        'WORKSPACE_CLOSED',
        'JSON diagnostic owner is closed.',
      );
  }

  #forget(path: string) {
    if (this.#entries.delete(path)) this.#keyCodeUnits -= path.length;
  }

  #hash(path: string) {
    const fd = openSync(path, 'r');
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 0)
        throw new ProjectError(
          'WORKSPACE_JSON_DIAGNOSTICS_FILE',
          'Expected a regular JSON file.',
        );
      const scratch = (this.#scratch ??= Buffer.allocUnsafe(SCRATCH_BYTES));
      const hash = createHash('sha256');
      let count = 0;
      // Read one sentinel byte beyond the observed size, never chase an
      // indefinitely growing file. An unstable read cannot hit the cache.
      while (count <= stat.size) {
        const n = readSync(
          fd,
          scratch,
          0,
          Math.min(scratch.length, stat.size + 1 - count),
          count,
        );
        if (!n) break;
        hash.update(scratch.subarray(0, n));
        count += n;
        this.#hashBytes += n;
      }
      if (count !== stat.size || fstatSync(fd).size !== stat.size)
        throw new ProjectError(
          'WORKSPACE_JSON_DIAGNOSTICS_CHANGED',
          'JSON file changed during its diagnostic read.',
        );
      return hash.digest('hex');
    } finally {
      closeSync(fd);
    }
  }

  #remember(path: string, entry: Entry) {
    this.#forget(path);
    if (path.length > this.#maxKeyCodeUnits) return;
    while (
      this.#entries.size >= this.#maxEntries ||
      this.#keyCodeUnits + path.length > this.#maxKeyCodeUnits
    )
      this.#forget(this.#entries.keys().next().value!);
    this.#entries.set(path, entry);
    this.#keyCodeUnits += path.length;
  }

  read(path: string): 0 | 1 {
    this.#assertOpen();
    try {
      const cached = this.#entries.get(path);
      if (cached && cached.hash === this.#hash(path)) {
        this.#hits++;
        this.#remember(path, cached);
        return cached.diagnostic;
      }
      this.#fullReads++;
      const bytes = readFileSync(path);
      // The path may have changed since hashing: bind the status to exactly
      // the bytes parsed below, not the earlier hash or filesystem metadata.
      const actualHash = createHash('sha256').update(bytes).digest('hex');
      this.#hashBytes += bytes.length;
      const diagnostic = validJsonBytes(bytes) ? 0 : 1;
      this.#remember(path, { hash: actualHash, diagnostic });
      return diagnostic;
    } catch (error) {
      this.#forget(path);
      throw error;
    }
  }

  retain(paths: ReadonlySet<string>) {
    this.#assertOpen();
    for (const path of this.#entries.keys())
      if (!paths.has(path)) this.#forget(path);
  }

  dispose() {
    this.#closed = true;
    this.#entries.clear();
    this.#keyCodeUnits = 0;
    this.#scratch?.fill(0);
    this.#scratch = undefined;
  }
}
