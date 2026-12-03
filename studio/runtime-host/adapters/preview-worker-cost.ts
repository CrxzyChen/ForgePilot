import { PREVIEW_WORKER_COST_VERSION, type PreviewWorkerCostSnapshot } from '../../contracts/preview-worker-cost.ts';
export { PREVIEW_WORKER_COST_VERSION, parsePreviewWorkerCost, type PreviewWorkerCostSnapshot } from '../../contracts/preview-worker-cost.ts';

const marker = Symbol.for('ai-game.preview-worker-cost/1');
type State = { origin: number; moduleEndMs?: number; handlerStartMs?: number };
const state = () => (globalThis as Record<symbol, State | undefined>)[marker];

/** Fixed trusted preload only. No project string is evaluated or interpolated. */
export const PREVIEW_WORKER_COST_PRELOAD = 'data:text/javascript,' + encodeURIComponent(
  'globalThis[Symbol.for("ai-game.preview-worker-cost/1")]={origin:performance.now()};',
);

export function markPreviewWorkerModulesReady(): void {
  const current = state();
  if (current) current.moduleEndMs = performance.now() - current.origin;
}

export function beginPreviewWorkerHandler(): void {
  const current = state();
  if (current) current.handlerStartMs = performance.now() - current.origin;
}

export function finishPreviewWorkerHandler(requestId: string, succeeded: boolean): PreviewWorkerCostSnapshot | undefined {
  const current = state();
  if (!current) return undefined;
  delete (globalThis as Record<symbol, State | undefined>)[marker];
  if (current.moduleEndMs === undefined || current.handlerStartMs === undefined)
    throw new Error('Preview worker cost lifecycle is incomplete.');
  return { format: PREVIEW_WORKER_COST_VERSION, requestId,
    clock: 'worker-monotonic-relative-ms', moduleStartMs: 0,
    moduleEndMs: current.moduleEndMs, handlerStartMs: current.handlerStartMs,
    handlerEndMs: performance.now() - current.origin,
    handlerStatus: succeeded ? 'SUCCEEDED' : 'FAILED' };
}

