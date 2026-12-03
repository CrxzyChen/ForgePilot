import { existsSync, readFileSync, openSync, readSync, closeSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { WorkspaceHistorySummary } from '../../contracts/commands/history.ts';
import type { HistoryEntry } from '../transactions/types.ts';
import { writeAtomicJsonParts } from '../transactions/atomic-json-parts.ts';
import { serializeHistoryJson } from './serialize-history.ts';
import {
  hasHistoryArchives, incrementalHistoryThreshold, readArchive, saveArchive, validateHistoryEntries,
  type HistoryHead, type HistoryFile,
} from './incremental-history.ts';
type Persistence = 'disk' | 'incremental' | 'memory';
/** Owns the persisted history and cursor. Call mutations under the transaction owner's lock. */
export class WorkspaceHistory {
  readonly #historyPath: string;
  readonly #root: string;
  readonly #persistence: Persistence;
  #state: HistoryFile = { schemaVersion: '1.0.0', cursor: 0, entries: [] };
  #loadedDigest: string | undefined;
  #savedSnapshot: { digest: string; state: HistoryFile } | undefined;
  #readBuffer: Buffer | undefined;
  #legacyBytes = 0;
  #diskDigest: string | undefined;
  #archive: HistoryHead | undefined;
  constructor(root: string, persistence: Persistence = 'disk') {
    this.#root = root;
    this.#persistence = persistence;
    this.#historyPath = join(
      root,
      '.aigame',
      'local',
      'workspace-history.json',
    );
    this.reload();
  }
  get cursor() {
    return this.#state.cursor;
  }
  get count() {
    return this.#state.entries.length;
  }
  entryAt(index: number) {
    // Existing callers receive a mutable reference. A subsequent reload must
    // still restore durable bytes even if they mutate that reference.
    this.#loadedDigest = undefined;
    this.#savedSnapshot = undefined;
    return this.#state.entries[index];
  }
  /** Transaction travel only needs one detached record, so its persisted prefix stays reusable. */
  snapshotEntryAt(index: number) {
    return this.#archive ? structuredClone(this.#state.entries[index]) : this.entryAt(index);
  }
  contains(id: string) {
    return this.#state.entries.some((entry) => entry.id === id);
  }
  activeEntry(id: string) {
    this.#loadedDigest = undefined;
    this.#savedSnapshot = undefined;
    return this.#state.entries
      .slice(0, this.cursor)
      .find((entry) => entry.id === id);
  }
  append(entry: HistoryEntry) {
    // A digest-bound state has no exposed mutable entries. After one append,
    // stage only the incoming payload's canonical copy, sharing prior entries.
    const privatePriorState = this.#loadedDigest !== undefined;
    const reuse = privatePriorState && this.#archive && this.cursor === this.#archive.count
      ? 'append' : undefined;
    this.#loadedDigest = undefined;
    this.#savedSnapshot = undefined;
    this.#state.entries = this.#state.entries.slice(0, this.cursor);
    this.#state.entries.push(entry);
    this.#state.cursor = this.count;
    if (this.#persistence !== 'memory' && privatePriorState) {
      const state: HistoryFile = {
        ...this.#state,
        entries: [
          ...this.#state.entries.slice(0, -1),
          JSON.parse(JSON.stringify(entry)) as HistoryEntry,
        ],
      };
      const digest = this.#save(state, reuse)!;
      this.#savedSnapshot = {
        digest,
        state,
      };
    } else {
      this.#save();
    }
  }
  moveCursor(cursor: number) {
    const reuse = this.#loadedDigest !== undefined && this.#archive ? 'cursor' : undefined;
    this.#loadedDigest = undefined;
    this.#savedSnapshot = undefined;
    this.#state.cursor = cursor;
    const digest = this.#save(this.#state, reuse);
    // Cursor-only publication retains the same private entries. Another undo
    // can verify their bytes without reparsing every before/after payload.
    if (reuse === 'cursor') this.#loadedDigest = digest;
  }
  #save(state: HistoryFile = this.#state, reuse?: 'append' | 'cursor'): string | undefined {
    if (this.#persistence === 'memory') return;
    const scratch = (this.#readBuffer ??= Buffer.allocUnsafe(64 * 1024));
    if (this.#archive || (this.#persistence === 'incremental' && this.#legacyBytes >= incrementalHistoryThreshold)) {
      const matchesHead = () => this.#fileDigest() === this.#diskDigest;
      const result = saveArchive(this.#root, this.#historyPath, state, scratch, this.#archive, reuse, matchesHead);
      this.#archive = result.head;
      this.#diskDigest = result.digest;
      return result.digest;
    }
    const digest = writeAtomicJsonParts(
      this.#historyPath,
      serializeHistoryJson(state),
      scratch,
    );
    if (this.#persistence === 'incremental') this.#legacyBytes = statSync(this.#historyPath).size;
    this.#diskDigest = digest;
    return digest;
  }
  #fileDigest(): string {
    const fd = openSync(this.#historyPath, 'r');
    try {
      const buffer = (this.#readBuffer ??= Buffer.allocUnsafe(64 * 1024));
      const hash = createHash('sha256');
      let count: number;
      while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0)
        hash.update(buffer.subarray(0, count));
      return hash.digest('hex');
    } finally {
      closeSync(fd);
    }
  }
  reload(): void {
    if (this.#persistence === 'memory') return;
    this.#reload(true);
  }
  #reload(retryChangedHead: boolean): void {
    if (!existsSync(this.#historyPath)) {
      this.#resetLegacy();
      return;
    }
    const digest = this.#fileDigest();
    const scratch = this.#readBuffer!;
    if (digest === this.#loadedDigest || digest === this.#savedSnapshot?.digest) {
      if (this.#archive) {
        try {
          readArchive(this.#root, this.#archive, scratch);
        } catch (error) {
          if (retryChangedHead && this.#fileDigest() !== digest) return this.#reload(false);
          throw error;
        }
      }
      if (this.#savedSnapshot) {
        this.#state = this.#savedSnapshot.state;
        this.#loadedDigest = digest;
        this.#savedSnapshot = undefined;
      }
      return;
    }
    this.#savedSnapshot = undefined;
    const bytes = readFileSync(this.#historyPath);
    let history: HistoryFile | HistoryHead;
    try {
      history = JSON.parse(bytes.toString('utf8'));
    } catch {
      this.#resetLegacy();
      return;
    }
    // Bind the parsed bytes rather than the earlier streamed check. A reader
    // outside a writer lock can see a newer generation between the two reads.
    const parsedDigest = createHash('sha256').update(bytes).digest('hex');
    if (history?.schemaVersion === '2.0.0') {
      const entries: HistoryEntry[] = [];
      try {
        readArchive(this.#root, history, scratch, entries);
        this.#archive = history;
      } catch (error) {
        if (retryChangedHead && this.#fileDigest() !== parsedDigest) return this.#reload(false);
        throw error;
      }
      this.#state = { ...history.metadata, schemaVersion: '1.0.0', cursor: history.cursor, entries };
      this.#loadedDigest = parsedDigest;
      this.#diskDigest = parsedDigest;
      return;
    }
    if (history?.schemaVersion === '1.0.0' && Array.isArray(history.entries) &&
        Number.isSafeInteger(history.cursor) && history.cursor >= 0 && history.cursor <= history.entries.length) {
      if (this.#persistence === 'incremental' && bytes.length >= incrementalHistoryThreshold)
        validateHistoryEntries(history.entries);
      this.#state = history;
      this.#legacyBytes = bytes.length;
      this.#archive = undefined;
      this.#loadedDigest = parsedDigest;
      this.#diskDigest = parsedDigest;
      return;
    }
    this.#resetLegacy();
  }
  #resetLegacy() {
    // An invalid/missing v2 head must never become an empty writable history.
    if (this.#archive || hasHistoryArchives(this.#root)) throw Error('WORKSPACE_HISTORY_INVALID');
    this.#loadedDigest = undefined;
    this.#savedSnapshot = undefined;
    this.#legacyBytes = 0;
    this.#diskDigest = undefined;
    this.#state = { schemaVersion: '1.0.0', cursor: 0, entries: [] };
  }
  summary(): WorkspaceHistorySummary {
    return {
      canUndo: this.#state.cursor > 0,
      canRedo: this.#state.cursor < this.#state.entries.length,
      undoLabel:
        this.#state.cursor > 0
          ? this.#state.entries[this.#state.cursor - 1].label
          : null,
      redoLabel:
        this.#state.cursor < this.#state.entries.length
          ? this.#state.entries[this.#state.cursor].label
          : null,
      transactionCount: this.#state.entries.length,
    };
  }
  audit() {
    return {
      cursor: this.cursor,
      events: this.#state.entries.map((entry, index) => ({
        sequence: index + 1,
        id: entry.id,
        label: entry.label,
        createdAt: entry.createdAt,
        applied: index < this.cursor,
      })),
    };
  }
}
