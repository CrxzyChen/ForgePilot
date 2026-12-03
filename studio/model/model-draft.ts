import { applyModelOperations } from './model-commands.ts';
import { buildModelGeometry } from './model-geometry.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from './model-recipe.ts';

const historyBytes = 32 * 1024 * 1024;

export interface ModelSaveTicket {
  readonly id: number;
  readonly source: string;
  readonly expectedSourceHash: string;
}

/** In-memory recovery only; never a project file or persistence authority. */
export interface ModelHistoryCheckpoint {
  source: string;
  past: string[];
  future: string[];
}

function fail(code: string, message: string): never {
  throw new ModelDocumentError(code, '', message);
}

/** Unsaved document state only. Persist through the shared registry with the save
 * ticket's expected hash; this controller grants no write/approval authority.
 * Geometry validation is synchronous here; a renderer must run expensive preview
 * work off its input thread rather than rebuilding on every pointer event.
 */
export class ModelDraft {
  #source: string;
  #savedSource: string;
  #baseHash: string;
  #past: string[] = [];
  #future: string[] = [];
  #gesture: { before: string } | null = null;
  #save: ModelSaveTicket | null = null;
  #nextSave = 0;
  #materialSources: ReadonlyMap<string, string>;

  constructor(
    source: string,
    sourceHash: string,
    materialSources: ReadonlyMap<string, string> = new Map(),
  ) {
    buildModelGeometry(source, { materialSources });
    this.#materialSources = new Map(materialSources);
    this.#source = this.#savedSource = source;
    this.#baseHash = sourceHash;
  }
  get source() {
    return this.#source;
  }
  get baseHash() {
    return this.#baseHash;
  }
  get dirty() {
    return this.#source !== this.#savedSource;
  }
  get canUndo() {
    return !this.#gesture && this.#past.length > 0;
  }
  get canRedo() {
    return !this.#gesture && this.#future.length > 0;
  }
  get gestureActive() {
    return this.#gesture !== null;
  }
  get saving() {
    return this.#save !== null;
  }

  checkpoint(): ModelHistoryCheckpoint {
    this.#idle();
    return {
      source: this.#source,
      past: [...this.#past],
      future: [...this.#future],
    };
  }

  static recover(
    checkpoint: ModelHistoryCheckpoint,
    sourceHash: string,
    materialSources: ReadonlyMap<string, string> = new Map(),
  ): ModelDraft {
    if (
      !checkpoint ||
      typeof checkpoint.source !== 'string' ||
      !Array.isArray(checkpoint.past) ||
      !Array.isArray(checkpoint.future) ||
      checkpoint.past.length + checkpoint.future.length > 128
    )
      fail('MODEL_HISTORY_INVALID', 'Invalid model history checkpoint.');
    const entries = [
      checkpoint.source,
      ...checkpoint.past,
      ...checkpoint.future,
    ];
    // Current and immediately preceding revisions may each be a large model,
    // including after undo swaps them. Additional history keeps its existing budget.
    const sizes = entries
      .map((source) =>
        typeof source === 'string' ? source.length * 2 : Infinity,
      )
      .sort((a, b) => b - a);
    if (
      sizes[0] > MODEL_SOURCE_SAFETY_BYTES * 2 ||
      sizes.reduce((sum, size) => sum + size, 0) >
        Math.max(
          40 * 1024 * 1024,
          sizes[0] + Math.max(historyBytes, sizes[1] ?? 0),
        )
    )
      fail(
        'MODEL_HISTORY_INVALID',
        'Model history checkpoint exceeds its budget.',
      );
    // Validate all restored history before accepting any of it. This stays in the worker.
    for (const source of new Set(entries))
      buildModelGeometry(source, { materialSources });
    const draft = new ModelDraft(
      checkpoint.source,
      sourceHash,
      materialSources,
    );
    draft.#past = [...checkpoint.past];
    draft.#future = [...checkpoint.future];
    return draft;
  }

  #idle() {
    if (this.#gesture)
      fail(
        'MODEL_GESTURE_ACTIVE',
        'Finish or cancel the active model gesture first.',
      );
  }
  setMaterialSources(materialSources: ReadonlyMap<string, string>) {
    this.#idle();
    buildModelGeometry(this.#source, { materialSources });
    this.#materialSources = new Map(materialSources);
  }
  #candidate(source: string, operations: unknown) {
    const candidate = applyModelOperations(source, operations);
    buildModelGeometry(candidate, { materialSources: this.#materialSources });
    return candidate;
  }
  #record(before: string) {
    if (before === this.#source) return;
    this.#past.push(before);
    this.#future = [];
    // Bounded UTF-16 history storage. Source itself is already schema-budgeted.
    let bytes = this.#past.reduce((sum, source) => sum + source.length * 2, 0);
    while (
      this.#past.length > 1 &&
      (this.#past.length > 128 || bytes > historyBytes)
    )
      bytes -= this.#past.shift()!.length * 2;
  }
  apply(operations: unknown) {
    this.#idle();
    const next = this.#candidate(this.#source, operations);
    const before = this.#source;
    this.#source = next;
    this.#record(before);
  }
  beginGesture() {
    this.#idle();
    this.#gesture = { before: this.#source };
  }
  previewGesture(operations: unknown) {
    if (!this.#gesture)
      fail(
        'MODEL_GESTURE_MISSING',
        'Begin a model gesture before previewing it.',
      );
    // Recompute from the gesture start, not the last preview (no accumulated drift).
    this.#source = this.#candidate(this.#gesture.before, operations);
  }
  commitGesture() {
    if (!this.#gesture)
      fail('MODEL_GESTURE_MISSING', 'No model gesture to commit.');
    const before = this.#gesture.before;
    this.#gesture = null;
    this.#record(before);
  }
  cancelGesture() {
    if (!this.#gesture) return;
    this.#source = this.#gesture.before;
    this.#gesture = null;
  }
  undo() {
    this.#idle();
    if (!this.#past.length) return;
    buildModelGeometry(this.#past.at(-1)!, {
      materialSources: this.#materialSources,
    });
    this.#future.push(this.#source);
    this.#source = this.#past.pop()!;
  }
  redo() {
    this.#idle();
    if (!this.#future.length) return;
    buildModelGeometry(this.#future.at(-1)!, {
      materialSources: this.#materialSources,
    });
    this.#past.push(this.#source);
    this.#source = this.#future.pop()!;
  }
  prepareSave(): ModelSaveTicket {
    this.#idle();
    if (this.#save)
      fail('MODEL_SAVE_ACTIVE', 'A model save is already pending.');
    this.#save = Object.freeze({
      id: ++this.#nextSave,
      source: this.#source,
      expectedSourceHash: this.#baseHash,
    });
    return this.#save;
  }
  #verifyTicket(ticket: ModelSaveTicket) {
    if (
      !this.#save ||
      ticket.id !== this.#save.id ||
      ticket.source !== this.#save.source ||
      ticket.expectedSourceHash !== this.#baseHash ||
      ticket.expectedSourceHash !== this.#save.expectedSourceHash
    )
      fail(
        'MODEL_SOURCE_CONFLICT',
        'The save result no longer belongs to this document revision.',
      );
  }
  acknowledgeSave(ticket: ModelSaveTicket, sourceHash: string) {
    this.#verifyTicket(ticket);
    this.#savedSource = ticket.source;
    this.#baseHash = sourceHash;
    this.#save = null;
  }
  rejectSave(ticket: ModelSaveTicket) {
    this.#verifyTicket(ticket);
    this.#save = null;
  }
  reload(source: string, sourceHash: string, expectedBaseHash: string) {
    this.#idle();
    if (expectedBaseHash !== this.#baseHash)
      fail(
        'MODEL_SOURCE_CONFLICT',
        'The document changed while reload was pending.',
      );
    if (this.dirty)
      fail(
        'MODEL_DRAFT_DIRTY',
        'Keep or explicitly discard unsaved model edits before reload.',
      );
    if (this.#save)
      fail('MODEL_SAVE_ACTIVE', 'Wait for the pending save before reloading.');
    buildModelGeometry(source, { materialSources: this.#materialSources });
    this.#source = this.#savedSource = source;
    this.#baseHash = sourceHash;
    this.#past = [];
    this.#future = [];
  }
}
