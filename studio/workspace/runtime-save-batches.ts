import { ProjectError } from '../contracts/project.ts';
import { packRuntimeSnapshots, validateRuntimeSnapshotPages } from '../runtime-host/runtime-snapshot-pages.ts';
import { type RuntimeSnapshotPages } from '../contracts/runtime-test-data.ts';
import type { ProjectRuntimeResult, RunProjectOptions } from '../contracts/runtime-observation-types.ts';
import type { PlayerSaveReceiptInput, PlayerSaveRequest, PlayerSaveReceipt } from '../contracts/player-save-data.ts';

/** A save is committed only after its whole Tick; its receipt is visible on the next Tick. */
export async function runSaveBatches(
  options: RunProjectOptions,
  receiptInputs: PlayerSaveReceiptInput[],
  run: (options: RunProjectOptions) => Promise<ProjectRuntimeResult>,
  execute?: (requests: PlayerSaveRequest[]) => Promise<PlayerSaveReceipt[]>,
): Promise<ProjectRuntimeResult> {
  const endTick = (options.startTick ?? 0) + (options.ticks ?? 1);
  let next = options.startTick ?? 0;
  let previous: ProjectRuntimeResult | undefined;
  const arrays = [
    'snapshots',
    'timeline',
    'systemTrace',
    'watches',
    'audioEvents',
    'physicsEvents',
    'saveRequests',
  ] as const;
  const history: Record<(typeof arrays)[number], unknown[]> = {
    snapshots: [],
    timeline: [],
    systemTrace: [],
    watches: [],
    audioEvents: [],
    physicsEvents: [],
    saveRequests: [],
  };
  let bytes = 0,
    operations = 0,
    events = 0,
    memory = 0;
  let snapshotPages: RuntimeSnapshotPages | undefined;
  do {
    const result = await run({
      ...options,
      startTick: next,
      ticks: Math.min(30, endTick - next),
      yieldOnSaveRequest: execute !== undefined,
      saveReceiptInputs: receiptInputs,
      ...(previous
        ? {
            sceneState: previous.scene,
            activeScene: previous.activeScene,
            started: true,
            randomState: previous.randomState,
            pendingEvents: previous.pendingEvents,
            pendingLifecycle: previous.pendingLifecycle,
            physicsContacts: previous.physicsContacts,
          }
        : {}),
    });
    for (const key of arrays) {
      if (key !== 'snapshots')
        bytes += Buffer.byteLength(JSON.stringify(result[key]));
      history[key].push(...result[key]);
    }
    let snapshotBytes = Buffer.byteLength(JSON.stringify(history.snapshots));
    if (snapshotPages || snapshotBytes > 16 * 1024 * 1024) {
      const packed = packRuntimeSnapshots(history.snapshots);
      snapshotPages = {
        codec: 'gzip-json-v1',
        count: (snapshotPages?.count ?? 0) + packed.count,
        pages: [...(snapshotPages?.pages ?? []), ...packed.pages],
      };
      validateRuntimeSnapshotPages(snapshotPages);
      history.snapshots = [];
      snapshotBytes = Buffer.byteLength(JSON.stringify(snapshotPages));
    }
    if (bytes + snapshotBytes > 64 * 1024 * 1024)
      throw new ProjectError(
        'SCRIPT_SAVE_EVIDENCE_LIMIT',
        'Save batch evidence exceeds 64 MiB.',
      );
    operations += result.budgets.operations;
    events += result.budgets.events;
    memory = Math.max(memory, result.budgets.memoryUsedBytes);
    previous = result;
    // A breakpoint may interrupt a Tick after a request; do not commit that partial Tick.
    if (result.status !== 'completed') break;
    if (result.tick <= next)
      throw new ProjectError(
        'SCRIPT_SAVE_NO_PROGRESS',
        'Save batch did not advance.',
      );
    if (result.saveRequests.length && execute)
      receiptInputs.push({
        tick: result.tick,
        receipts: await execute(result.saveRequests),
      });
    next = result.tick;
  } while (next < endTick);
  Object.assign(previous!, history);
  if (snapshotPages) Object.assign(previous!, { snapshotPages });
  Object.assign(previous!.budgets, {
    operations,
    events,
    memoryUsedBytes: memory,
  });
  return previous!;
}
