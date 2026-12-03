import { workspaceSyncCostPhase as costPhase } from './workspace-command-cost.ts';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ProjectError } from '../contracts/project.ts';

let mutexWorker: Worker | undefined;
let workerFailed = false;

/** Windows mutex lifetime belongs to the OS, not to a stale filesystem marker. */
export function withWorkspaceWriteLock<T>(
  projectRoot: string,
  action: () => T,
): T {
  if (process.platform !== 'win32') return withFileLock(projectRoot, action);
  if (workerFailed)
    throw new ProjectError(
      'WORKSPACE_LOCK_UNAVAILABLE',
      '项目互斥服务已停止，请重新打开进程。',
      {
        identity: 'workspace-lock-failure/1',
        phase: 'service',
        observedState: 'stopped',
      },
    );
  const workerStartedThisCall = !mutexWorker;
  if (!mutexWorker) {
    const url = import.meta.url.endsWith('.ts')
      ? new URL('./workspace-write-lock-worker.ts', import.meta.url)
      : new URL('../workspace-lock-worker/worker.js', import.meta.url);
    mutexWorker = new Worker(url, { execArgv: [] });
    mutexWorker.on('error', () => {
      workerFailed = true;
    });
    mutexWorker.on('exit', () => {
      workerFailed = true;
    });
    mutexWorker.unref();
  }
  const root = realpathSync(projectRoot).toLowerCase();
  const identity = createHash('sha256').update(root).digest('hex');
  const shared = new SharedArrayBuffer(8),
    state = new Int32Array(shared);
  const release = () => {
    Atomics.store(state, 1, 1);
    Atomics.notify(state, 1);
  };
  mutexWorker.postMessage({
    path: `\\\\.\\pipe\\forgepilot-workspace-${identity}`,
    shared,
  });
  const acquireWait = costPhase('lock-acquire-wait', () =>
    Atomics.wait(state, 0, 0, 2000),
  );
  const acquired = Atomics.load(state, 0);
  if (acquired !== 1) {
    release();
    throw new ProjectError(
      acquired === 2 ? 'WORKSPACE_WRITE_BUSY' : 'WORKSPACE_LOCK_UNAVAILABLE',
      acquired === 2
        ? '另一个项目事务正在执行，请稍后重试。'
        : '项目互斥服务未响应，未执行写入。',
      lockFailureDetails('acquire', acquireWait, acquired, workerStartedThisCall),
    );
  }
  let result!: T;
  let actionFailed = false;
  let actionError: unknown;
  let releaseWait: ReturnType<typeof Atomics.wait> = 'not-equal';
  try {
    costPhase('legacy-lock-recovery', () => recoverLegacyLock(projectRoot));
    result = action();
  } catch (error) {
    actionFailed = true;
    actionError = error;
  } finally {
    release();
    releaseWait = costPhase('lock-release-wait', () =>
      Atomics.wait(state, 0, 1, 2000),
    );
  }
  const releaseState = Atomics.load(state, 0);
  const released = releaseState === 3;
  if (!released) workerFailed = true;
  if (actionFailed) throw actionError;
  if (!released)
    throw new ProjectError(
      'WORKSPACE_LOCK_RELEASE_FAILED',
      '事务互斥释放未确认，请检查事务状态后重试。',
      lockFailureDetails('release', releaseWait, releaseState, workerStartedThisCall),
    );
  return result;
}

/** Describe the exact caller observation without exposing the private pipe or shared memory. */
function lockFailureDetails(
  phase: 'acquire' | 'release',
  waitResult: ReturnType<typeof Atomics.wait>,
  observedState: number,
  workerStartedThisCall: boolean,
) {
  return {
    identity: 'workspace-lock-failure/1',
    phase,
    waitResult,
    observedState:
      ['pending', 'acquired', 'busy', 'released', 'service-error'][observedState] ??
      'unknown',
    timeoutMs: 2000,
    workerStartedThisCall,
  };
}

function recoverLegacyLock(projectRoot: string): void {
  const path = join(projectRoot, '.aigame', 'local', 'workspace-write.lock');
  if (!existsSync(path)) return;
  let dead = false;
  try {
    const owner = JSON.parse(readFileSync(path, 'utf8')) as {
      schemaVersion?: string;
      pid?: number;
      token?: string;
    };
    if (
      owner.schemaVersion === '1.0.0' &&
      Number.isSafeInteger(owner.pid) &&
      owner.pid! > 0 &&
      typeof owner.token === 'string'
    ) {
      try {
        process.kill(owner.pid!, 0);
      } catch (error) {
        dead = (error as NodeJS.ErrnoException).code === 'ESRCH';
      }
    }
  } catch {
    /* Unknown legacy ownership is never reclaimed automatically. */
  }
  if (!dead)
    throw new ProjectError(
      'WORKSPACE_WRITE_BUSY',
      '旧版事务仍存活或锁归属未知，不会抢占。',
    );
  // Preserve the old ownership record for diagnosis. The OS mutex serializes recovery.
  renameSync(path, `${path}.recovered-${randomUUID()}`);
}

/** Other platforms retain conservative file locking until their OS gate exists. */
function withFileLock<T>(projectRoot: string, action: () => T): T {
  const path = join(projectRoot, '.aigame', 'local', 'workspace-write.lock');
  // A freshly opened source tree need not have a local history directory yet.
  // Creating its parent does not reclaim an existing/unknown lock owner.
  mkdirSync(dirname(path), { recursive: true });
  const token = randomUUID();
  let handle: number;
  try {
    handle = openSync(path, 'wx');
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'EEXIST'
    )
      throw new ProjectError(
        'WORKSPACE_WRITE_BUSY',
        '另一个项目事务正在执行，或存在需要恢复的中断事务。请稍后重试；不会抢占或删除未知锁。',
      );
    throw error;
  }
  try {
    writeFileSync(
      handle,
      JSON.stringify({ schemaVersion: '1.0.0', token, pid: process.pid }),
    );
    return action();
  } finally {
    closeSync(handle);
    // Never remove a lock whose ownership changed unexpectedly.
    if (existsSync(path)) {
      let owner: { token?: string } = {};
      try {
        owner = JSON.parse(readFileSync(path, 'utf8'));
      } catch {
        /* Preserve corrupt ownership for explicit recovery. */
      }
      if (owner.token === token) unlinkSync(path);
    }
  }
}
