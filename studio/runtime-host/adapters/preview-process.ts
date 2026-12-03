import { spawn, type Serializable } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { NativeCompileCacheLease, NativeCompileCachePort } from '../native-compile-cache.ts';
import { PREVIEW_WORKER_COST_VERSION, PREVIEW_WORKER_COST_PRELOAD, parsePreviewWorkerCost, type PreviewWorkerCostSnapshot } from './preview-worker-cost.ts';

export type PreviewProcessExit = {
  version: 'preview-process-exit/1';
  exitCode: number | null;
  signal: string | null;
  stderrBytes: number;
  stderrHead: string;
  stderrTail: string;
  stderrTruncated: boolean;
};
/** Trusted host-selected cold authoring capacity; never a project-controlled process argument. */
export const PREVIEW_PROCESS_PROFILES = Object.freeze({
  'ordinary/1': Object.freeze({ heapMiB: 512, timeoutMs: 30000, maximumTimeoutMs: 60000 }),
  'large-animation-authoring/1': Object.freeze({ heapMiB: 2048, timeoutMs: 180000, maximumTimeoutMs: 180000 }),
});
export type PreviewProcessProfile = keyof typeof PREVIEW_PROCESS_PROFILES;

export type PreviewProcessOptions = {
  /** Opt-in worker cancellation for domains that own an asynchronous child process. */
  cooperativeCancel?: boolean;
  signal?: AbortSignal;
  onProgress?: (phase: 'reading' | 'building') => void;
  timeoutMs?: number;
  /** Internal composition selects a fixed bounded task profile after source admission. */
  processProfile?: PreviewProcessProfile;
  /** Trusted host composition only; never decoded from task/project inputs. */
  compileCache?: NativeCompileCachePort;
  /** Explicit trusted diagnostics for the changeset worker only. */
  costObservation?: typeof PREVIEW_WORKER_COST_VERSION;
};
/** One private process. Admission and scratch ownership belong to its domain adapter. */
export function startPreviewProcess<T>(
  input: Serializable,
  options: PreviewProcessOptions & {
    workerUrl: URL;
    validInput: boolean;
    matches: (reply: T) => boolean;
    error: (suffix: string, message: string, diagnostic?: PreviewProcessExit) => Error;
    decodeError: (reply: Record<string, unknown>) => Error | undefined;
  },
) {
  const error = options.error;
  const selected = options.costObservation !== undefined;
  let resolveCost: ((snapshot: PreviewWorkerCostSnapshot) => void) | undefined;
  let rejectCost: ((error: unknown) => void) | undefined;
  const workerCost = selected ? new Promise<PreviewWorkerCostSnapshot>((resolve, reject) => { resolveCost = resolve; rejectCost = reject; }) : undefined;
  void workerCost?.catch(() => {});
  const costField = workerCost ? { workerCost } : {};
  const rejected = (failure: Error) => {
    rejectCost?.(failure);
    return { result: Promise.reject<T>(failure), closed: Promise.resolve(), started: false, cancel: () => {}, ...costField };
  };
  const requestId = selected && input && typeof input === 'object' && 'requestId' in input ? input.requestId : undefined;
  if (selected && (options.costObservation !== PREVIEW_WORKER_COST_VERSION || typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(requestId)))
    return rejected(error('INVALID', 'Invalid preview cost selection or request identity.'));
  if (options.signal?.aborted)
    return rejected(error('CANCELLED', 'Preview cancelled before start.'));
  const profile = options.processProfile ?? 'ordinary/1';
  if (!Object.hasOwn(PREVIEW_PROCESS_PROFILES, profile))
    return rejected(error('INVALID', 'Invalid preview process profile.'));
  const capacity = PREVIEW_PROCESS_PROFILES[profile];
  const timeoutMs = options.timeoutMs ?? capacity.timeoutMs;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > capacity.maximumTimeoutMs)
    return rejected(error('INVALID', 'Invalid preview timeout.'));
  if (!options.validInput)
    return rejected(error('INVALID', 'Invalid preview identity.'));
  let cacheLease: NativeCompileCacheLease | undefined;
  try { cacheLease = options.compileCache?.lease(); } catch { /* Cache is optional. */ }
  let child;
  try {
    child = spawn(
      process.execPath,
      [`--max-old-space-size=${capacity.heapMiB}`, ...(selected ? ['--import', PREVIEW_WORKER_COST_PRELOAD] : []), fileURLToPath(options.workerUrl)],
      {
        windowsHide: true,
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        env: {
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          NODE_ENV: 'production',
          ELECTRON_RUN_AS_NODE: '1',
          ...(cacheLease ? { NODE_COMPILE_CACHE: cacheLease.directory } : {}),
        },
      },
    );
  } catch (reason) {
    const failed = rejected(error('START_FAILED', String(reason)));
    const closed = Promise.resolve().then(() => cacheLease?.release()).then(() => {}, () => {});
    return { ...failed, closed };
  }
  let confirmClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    confirmClosed = resolve;
  });
  let failure: Error | undefined,
    received: T | undefined,
    settled = false;
  let observedCost: PreviewWorkerCostSnapshot | undefined;
  let forceStop:ReturnType<typeof setTimeout>|undefined;
  const stop = (reason: Error) => {
    if (settled) return;
    failure ??= reason;
    if(options.cooperativeCancel&&child.connected){
      if(!forceStop){child.send({type:'cancel'},()=>{});forceStop=setTimeout(()=>child.kill(),2000);}
    }else child.kill();
  };
  const cancel = () => stop(error('CANCELLED', 'Preview cancelled.'));
  const result = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => stop(error('TIMEOUT', 'Preview exceeded its time budget.')),
      timeoutMs,
    );
    let stderrBytes = 0;
    let stderrHead = Buffer.alloc(0);
    let stderrTail = Buffer.alloc(0);
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrHead.length < 1024) stderrHead = Buffer.concat([stderrHead, chunk.subarray(0, 1024 - stderrHead.length)]);
      stderrTail = Buffer.concat([stderrTail, chunk.subarray(-4096)]).subarray(-4096);
      if (stderrBytes > 16384)
        stop(
          error('OUTPUT_LIMIT', 'Worker diagnostic output exceeded budget.'),
        );
    });
    child.on('error', (reason) => {
      failure ??= error('PROCESS_FAILED', reason.message);
    });
    child.on('message', (message: unknown) => {
      if (failure || settled) return;
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        stop(error('PROTOCOL', 'Invalid worker response.'));
        return;
      }
      const reply = message as Record<string, unknown>;
      if (Object.hasOwn(reply, 'workerCost') && (!selected || !['result','error'].includes(String(reply.type)))) {
        stop(error('PROTOCOL', 'Unexpected worker cost snapshot.'));
        return;
      }
      if (
        reply.type === 'progress' &&
        (reply.phase === 'reading' || reply.phase === 'building')
      ) {
        try {
          options.onProgress?.(reply.phase);
        } catch {
          stop(error('CALLBACK_FAILED', 'Progress callback failed.'));
        }
        return;
      }
      try {
        if (selected && (reply.type === 'result' || reply.type === 'error')) {
          if (observedCost) throw new Error('Duplicate worker cost snapshot.');
          observedCost = parsePreviewWorkerCost(reply.workerCost, requestId as string, reply.type === 'result');
        }
        if (
          reply.type === 'result' &&
          reply.result !== undefined &&
          options.matches(reply.result as T)
        )
          received = reply.result as T;
        else if (reply.type === 'error') {
          const decoded = options.decodeError(reply);
          if (decoded) failure = decoded;
          else stop(error('PROTOCOL', 'Invalid worker response.'));
        } else stop(error('PROTOCOL', 'Invalid worker response.'));
      } catch {
        stop(error('PROTOCOL', 'Invalid worker response.'));
      }
    });
    child.once('close', (code, signal) => {
      settled = true;
      clearTimeout(timer);
      if(forceStop)clearTimeout(forceStop);
      options.signal?.removeEventListener('abort', cancel);
      void (async () => {
        try { await cacheLease?.release(); } catch { /* Preserve actual worker result/error. */ }
        if (observedCost) resolveCost?.(observedCost);
        else rejectCost?.(failure ?? error('PROCESS_FAILED', 'Preview exited without a cost snapshot.'));
        if (failure) reject(failure);
        else if (code !== 0 || received === undefined)
          reject(error('PROCESS_FAILED', 'Preview exited without a valid result.', {
            version: 'preview-process-exit/1', exitCode: code, signal,
            stderrBytes, stderrHead: stderrHead.toString('utf8'), stderrTail: stderrTail.toString('utf8'),
            stderrTruncated: stderrBytes > stderrHead.length + stderrTail.length,
          }));
        else resolve(received);
        confirmClosed();
      })();
    });
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted) cancel();
    else
      try {
        child.send(input, (reason) => {
          if (reason) stop(error('PROCESS_FAILED', reason.message));
        });
      } catch (reason) {
        stop(error('PROCESS_FAILED', String(reason)));
      }
  });
  return { result, closed, cancel, started: true, ...costField };
}
