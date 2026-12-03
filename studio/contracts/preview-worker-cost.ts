import { utf8ByteLength } from './utf8.ts';
export const PREVIEW_WORKER_COST_VERSION = 'preview-worker-cost/1' as const;
export type PreviewWorkerCostSnapshot = {
  format: typeof PREVIEW_WORKER_COST_VERSION;
  requestId: string;
  clock: 'worker-monotonic-relative-ms';
  moduleStartMs: 0;
  moduleEndMs: number;
  handlerStartMs: number;
  handlerEndMs: number;
  handlerStatus: 'SUCCEEDED' | 'FAILED';
};

export function parsePreviewWorkerCost(value: unknown, requestId: string, succeeded: boolean): PreviewWorkerCostSnapshot {
  const invalid = (): never => { throw new Error('Invalid preview worker cost snapshot.'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const v = value as Record<string, unknown>;
  const keys = ['format','requestId','clock','moduleStartMs','moduleEndMs','handlerStartMs','handlerEndMs','handlerStatus'];
  if (Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k)) ||
      utf8ByteLength(JSON.stringify(v)) > 1024 || v.format !== PREVIEW_WORKER_COST_VERSION ||
      typeof v.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(v.requestId) || v.requestId !== requestId ||
      v.clock !== 'worker-monotonic-relative-ms' || v.moduleStartMs !== 0 ||
      v.handlerStatus !== (succeeded ? 'SUCCEEDED' : 'FAILED')) return invalid();
  let previous = 0;
  for (const key of ['moduleEndMs','handlerStartMs','handlerEndMs']) {
    const n = v[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < previous) return invalid();
    previous = n;
  }
  return { ...v } as PreviewWorkerCostSnapshot;
}
