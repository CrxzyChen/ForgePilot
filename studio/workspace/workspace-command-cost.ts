import { AsyncLocalStorage } from 'node:async_hooks';

export type WorkspaceAsyncCostPhase =
  | 'authoring-preview-request' | 'authoring-source-validation'
  | 'review-input-module-load' | 'review-worker-module-load' | 'review-worker-request'
  | 'compute-service-discovery' | 'compute-submit' | 'compute-result'
  | 'compute-close' | 'compute-service-release';

export type WorkspaceCostPhase = WorkspaceAsyncCostPhase | 'authoring-persist'
  | 'transaction-owner' | 'lock-acquire-wait' | 'lock-release-wait'
  | 'legacy-lock-recovery' | 'history-reload' | 'pending-recovery'
  | 'transaction-action' | 'history-conflict-check' | 'morph-reference-check'
  | 'pending-prepared' | 'source-apply' | 'pending-applied'
  | 'history-append' | 'history-cursor-save' | 'pending-retire'
  | 'registry-snapshot'
  | 'build-source-revision' | 'build-manifest-read' | 'build-config-read' | 'build-native-prepare' | 'build-output-select' | 'build-payload-copy' | 'build-payload-hashes' | 'build-report-admission' | 'build-manifest-write' | 'build-archive' | 'build-archive-hash' | 'build-report-write' | 'build-report-read';

type RecordState = 'RUNNING' | 'SUCCEEDED' | 'FAILED';
type CostRecord = {
  id: number;
  parentId: number | null;
  phase: WorkspaceCostPhase | 'command';
  startMs: number;
  endMs: number | null;
  durationMs: number | null;
  status: RecordState;
};
type Handle = { observer: WorkspaceCommandCostObserver | undefined };
type Context = { handle: Handle; parentId: number };
let storage: AsyncLocalStorage<Context> | undefined;
const commands = new Set(['prefab.create', 'scene.component.update', 'project.file.write', 'history.undo', 'history.redo']);
const buildCommands = new Set(['build.windows', 'build.native', 'build.read_report', 'release.package']);
const authoringCommands = new Set(['change.propose', 'change.review.file']);
const asyncPhases = new Set<WorkspaceAsyncCostPhase>([
  'authoring-preview-request', 'authoring-source-validation',
  'review-input-module-load', 'review-worker-module-load', 'review-worker-request',
  'compute-service-discovery', 'compute-submit', 'compute-result',
  'compute-close', 'compute-service-release',
]);
const authoringPhases = new Set<WorkspaceCostPhase>(['authoring-persist', ...asyncPhases]);
const buildPhases = new Set<WorkspaceCostPhase>(['build-source-revision', 'build-manifest-read', 'build-config-read', 'build-native-prepare', 'build-output-select', 'build-payload-copy', 'build-payload-hashes', 'build-report-admission', 'build-manifest-write', 'build-archive', 'build-archive-hash', 'build-report-write', 'build-report-read']);
const phases = new Set<WorkspaceCostPhase>([
  'transaction-owner', 'lock-acquire-wait', 'lock-release-wait', 'legacy-lock-recovery',
  'history-reload', 'pending-recovery', 'transaction-action', 'history-conflict-check',
  'morph-reference-check', 'pending-prepared', 'source-apply', 'pending-applied',
  'history-append', 'history-cursor-save', 'pending-retire', 'registry-snapshot',
]);

/** One caller-owned execution. No source/return/error objects are retained. */
export class WorkspaceCommandCostObserver {
  readonly #version: 'workspace-command-cost/1' | 'workspace-command-cost/2' | 'workspace-command-cost/3';
  readonly #records: CostRecord[] = [];
  #state: 'NOT_STARTED' | RecordState = 'NOT_STARTED';
  #command: string | null = null;
  #origin = 0;
  #dropped = 0;

  constructor(version: string) {
    if (version !== 'workspace-command-cost/1' && version !== 'workspace-command-cost/2' && version !== 'workspace-command-cost/3') throw new Error('WORKSPACE_COST_VERSION');
    this.#version = version;
  }

  async run<T>(command: string, action: () => T | Promise<T>): Promise<T> {
    if (this.#state !== 'NOT_STARTED') throw new Error('WORKSPACE_COST_ALREADY_USED');
    if (!commands.has(command) && !(this.#version !== 'workspace-command-cost/1' && buildCommands.has(command)) && !(this.#version === 'workspace-command-cost/3' && authoringCommands.has(command))) throw new Error('WORKSPACE_COST_COMMAND');
    this.#state = 'RUNNING';
    this.#command = command;
    this.#origin = performance.now();
    const root: CostRecord = { id: 0, parentId: null, phase: 'command', startMs: 0,
      endMs: null, durationMs: null, status: 'RUNNING' };
    this.#records.push(root);
    const handle: Handle = { observer: this };
    storage ??= new AsyncLocalStorage<Context>();
    try {
      const result = await storage.run({ handle, parentId: 0 }, action);
      this.#state = root.status = 'SUCCEEDED';
      return result;
    } catch (error) {
      this.#state = root.status = 'FAILED';
      throw error;
    } finally {
      root.endMs = performance.now() - this.#origin;
      root.durationMs = root.endMs;
      // Long-lived async resources may inherit the context. Retire its reference
      // to this collector so they cannot retain or append completed histories.
      handle.observer = undefined;
    }
  }

  measure<T>(phase: WorkspaceCostPhase, context: Context, action: () => T): T {
    if (this.#state !== 'RUNNING') return action();
    if (this.#version !== 'workspace-command-cost/3' && authoringPhases.has(phase)) return action();
    if ((!phases.has(phase) && !(this.#version !== 'workspace-command-cost/1' && buildPhases.has(phase)) && !(this.#version === 'workspace-command-cost/3' && phase === 'authoring-persist')) || this.#records.length >= 128) {
      this.#dropped++;
      return action();
    }
    const row: CostRecord = { id: this.#records.length, parentId: context.parentId,
      phase, startMs: performance.now() - this.#origin, endMs: null, durationMs: null, status: 'RUNNING' };
    this.#records.push(row);
    try {
      const result = storage!.run({ handle: context.handle, parentId: row.id }, action);
      row.status = 'SUCCEEDED';
      return result;
    } catch (error) {
      row.status = 'FAILED';
      throw error;
    } finally {
      row.endMs = performance.now() - this.#origin;
      row.durationMs = row.endMs - row.startMs;
    }
  }

  measureAsync<T>(phase: WorkspaceAsyncCostPhase, context: Context, action: () => Promise<T>): Promise<T> {
    if (this.#state !== 'RUNNING' || this.#version !== 'workspace-command-cost/3') return action();
    if (!asyncPhases.has(phase) || this.#records.length >= 128) {
      this.#dropped++;
      return action();
    }
    const id = this.#records.length;
    this.#records.push({ id, parentId: context.parentId, phase,
      startMs: performance.now() - this.#origin, endMs: null, durationMs: null, status: 'RUNNING' });
    const handle = context.handle;
    // Settlement callbacks retain only the retired handle and numeric record ID,
    // never this collector, its history, or the action's value/error.
    const finish = (status: 'SUCCEEDED' | 'FAILED') => {
      const observer = handle.observer;
      if (observer) observer.#finishAsync(id, status);
    };
    try {
      return storage!.run({ handle, parentId: id }, action).then(
        value => { finish('SUCCEEDED'); return value; },
        error => { finish('FAILED'); throw error; },
      );
    } catch (error) {
      finish('FAILED');
      throw error;
    }
  }

  #finishAsync(id: number, status: 'SUCCEEDED' | 'FAILED') {
    const row = this.#records[id];
    row.status = status;
    row.endMs = performance.now() - this.#origin;
    row.durationMs = row.endMs - row.startMs;
  }

  snapshot() {
    return structuredClone({ format: this.#version,
      command: this.#command, state: this.#state,
      complete: this.#state !== 'NOT_STARTED' && this.#state !== 'RUNNING' && this.#dropped === 0 &&
        (this.#version !== 'workspace-command-cost/3' || this.#records.every(row => row.status !== 'RUNNING')),
      maxRecords: 128, maxReturnedBytes: 65536, droppedRecords: this.#dropped,
      timing: 'inclusive-monotonic-wall-time-not-additive' as const, records: this.#records });
  }
}

/** Synchronous internal phases only. The unobserved path never reads a clock. */
export function workspaceSyncCostPhase<T>(phase: WorkspaceCostPhase, action: () => T): T {
  const context = storage?.getStore();
  return context?.handle.observer ? context.handle.observer.measure(phase, context, action) : action();
}

/** The default and legacy paths return the original promise without reading a clock. */
export function workspaceAsyncCostPhase<T>(phase: WorkspaceAsyncCostPhase, action: () => Promise<T>): Promise<T> {
  const context = storage?.getStore();
  return context?.handle.observer ? context.handle.observer.measureAsync(phase, context, action) : action();
}
