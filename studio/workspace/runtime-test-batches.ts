import { ProjectError } from '../contracts/project.ts';
import type { ProjectRuntimeResult, RunProjectOptions } from '../contracts/runtime-observation-types.ts';
import { evaluateRuntimeAssertions, parseRuntimeAssertions } from './runtime-test-assertions.ts';

// One simulated second keeps the 430-object campaign below the unchanged
// native 25-second guard, and returns the shared worker slot between batches.
export const TEST_BATCH_TICKS = 60;

/** Each callback executes one bounded shared-worker task, yielding its slot between batches. */
export async function runTestBatches(
  options: RunProjectOptions,
  run: (
    options: RunProjectOptions,
  ) => Promise<{ result: ProjectRuntimeResult; revision: string | null }>,
): Promise<ProjectRuntimeResult> {
  const ticks = options.ticks ?? 1;
  if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > 100_000)
    throw new ProjectError(
      'SCRIPT_TICK_COUNT_INVALID',
      'ticks 必须是 1 到 100000 的整数。',
    );
  const assertions = parseRuntimeAssertions(options.assertions);
  const snapshotTicks = [
    ...new Set([
      ...assertions.flatMap((a) =>
        a.compareTick === undefined ? [a.tick] : [a.tick, a.compareTick],
      ),
      ...(options.expectedHashes ?? []).map((h) => h.tick),
    ]),
  ];
  const endTick = (options.startTick ?? 0) + ticks;
  let next = options.startTick ?? 0;
  let previous: ProjectRuntimeResult | undefined;
  let revision: string | null | undefined;
  const snapshots: ProjectRuntimeResult['snapshots'] = [];
  const timeline: ProjectRuntimeResult['timeline'] = [];
  const systemTrace: ProjectRuntimeResult['systemTrace'] = [];
  const watches: ProjectRuntimeResult['watches'] = [];
  const audioEvents: ProjectRuntimeResult['audioEvents'] = [];
  const physicsEvents: ProjectRuntimeResult['physicsEvents'] = [];
  const saveRequests: ProjectRuntimeResult['saveRequests'] = [];
  const retention: NonNullable<ProjectRuntimeResult['testDebugRetention']> = {
    policy: 'recent-successful-calls',
    droppedTimelineEntries: 0,
    droppedSystemTraceEntries: 0,
    coalescedVisibilityEntries: 0,
  };
  const visibilityHistory = new Map<string, boolean>();
  // Only redundant successful-call/phase history is expendable. Commands,
  // lifecycle/gameplay events, errors, watches and assertion snapshots remain.
  const trimDebug = (
    entries: Array<Record<string, unknown>>,
    expendable: (entry: Record<string, unknown>) => boolean,
    limit: number,
  ) => {
    let excess = entries.filter(expendable).length - limit;
    if (excess <= 0) return 0;
    const removed = excess;
    let kept = 0;
    for (const entry of entries) {
      if (excess > 0 && expendable(entry)) excess--;
      else entries[kept++] = entry;
    }
    entries.length = kept;
    return removed;
  };
  let bytes = 0,
    operations = 0,
    events = 0,
    memory = 0;
  while (next < endTick) {
    const { result, revision: currentRevision } = await run({
      ...options,
      testFile: undefined,
      assertions: undefined,
      expectedHashes: undefined,
      snapshotTicks,
      persistTrace: false,
      startTick: next,
      ticks: Math.min(TEST_BATCH_TICKS, endTick - next),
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
    if (revision !== undefined && revision !== currentRevision)
      throw new ProjectError(
        'SCRIPT_TEST_REVISION_CHANGED',
        '测试期间项目修订发生变化，请重跑测试。',
      );
    revision = currentRevision;
    snapshots.push(...result.snapshots);
    for (const entry of result.timeline) {
      const kind = String(entry.kind);
      if (
        (kind === 'lifecycle:visible:queued' ||
          kind === 'lifecycle:visible:applied') &&
        typeof entry.objectId === 'string' &&
        typeof entry.visible === 'boolean'
      ) {
        const key = JSON.stringify([
          kind,
          entry.activeScene ?? result.activeScene,
          entry.objectId,
        ]);
        if (visibilityHistory.get(key) === entry.visible) {
          retention.coalescedVisibilityEntries++;
          continue;
        }
        visibilityHistory.set(key, entry.visible);
      } else if (kind.startsWith('lifecycle:')) {
        // Respawn, scene changes or other lifecycle operations invalidate identity.
        visibilityHistory.clear();
      }
      timeline.push(entry);
    }
    systemTrace.push(...result.systemTrace);
    watches.push(...result.watches);
    audioEvents.push(...result.audioEvents);
    physicsEvents.push(...result.physicsEvents);
    saveRequests.push(...result.saveRequests);
    retention.droppedTimelineEntries += trimDebug(
      timeline,
      (entry) =>
        ['phase:start', 'phase:end', 'script:hook'].includes(
          String(entry.kind),
        ),
      10_000,
    );
    retention.droppedSystemTraceEntries += trimDebug(
      systemTrace,
      (entry) => entry.status === 'completed',
      1_000,
    );
    bytes = Buffer.byteLength(
      JSON.stringify([
        snapshots,
        timeline,
        systemTrace,
        watches,
        audioEvents,
        physicsEvents,
        saveRequests,
      ]),
    );
    if (bytes > 64 * 1024 * 1024)
      throw new ProjectError(
        'SCRIPT_TEST_EVIDENCE_LIMIT',
        '测试证据超过 64 MiB 上限，未生成通过报告。',
      );
    operations += result.budgets.operations;
    events += result.budgets.events;
    memory = Math.max(memory, result.budgets.memoryUsedBytes);
    previous = result;
    if (result.status !== 'completed') break;
    if (result.tick <= next)
      throw new ProjectError(
        'SCRIPT_TEST_NO_PROGRESS',
        '测试批次没有推进 Tick。',
      );
    next = result.tick;
  }
  const result = previous!;
  Object.assign(result, {
    snapshots,
    timeline,
    systemTrace,
    watches,
    audioEvents,
    physicsEvents,
    saveRequests,
    testDebugRetention: retention,
  });
  Object.assign(result.budgets, {
    operations,
    events,
    memoryUsedBytes: memory,
  });
  evaluateRuntimeAssertions(
    result,
    assertions,
    options.testFile ?? 'tests/runtime.test.json',
  );
  for (const expected of options.expectedHashes ?? []) {
    const actual = snapshots.find((s) => s.tick === expected.tick);
    if (actual?.stateHash === expected.stateHash) continue;
    result.status = 'failed';
    result.diagnostics.push({
      code: 'REPLAY_HASH_MISMATCH',
      severity: 'error',
      message: `Tick ${expected.tick} 状态哈希不一致。`,
      tick: expected.tick,
      phase: 'engine:snapshot',
      systemId: null,
      objectId: null,
      moduleId: null,
      file: options.testFile ?? 'tests/runtime.test.json',
      line: 1,
      column: 1,
      stack: '',
      state: {
        expected: expected.stateHash,
        actual: actual?.stateHash ?? null,
      },
    });
  }
  return result;
}
