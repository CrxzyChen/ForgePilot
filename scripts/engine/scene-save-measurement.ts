import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import { processObservation } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';
import type { createSceneSaveFixture } from './scene-save-fixture.ts';

/** Ordinary Release path. Timing/counters sampled before the explicit cold save. */
export async function measureSceneSaveRuntime(
  fixture: ReturnType<typeof createSceneSaveFixture>,
  binary: string,
  output: string,
  sceneIndex: number,
  batch: number,
  observed: boolean,
  repetition: number,
) {
  const session = await NativeProjectSession.open(fixture.root, binary, {
    manifestPath: fixture.manifests[sceneIndex],
    observe: false,
    render: false,
    observeTiming: observed,
    observeSdkAccess: observed,
  });
  const samples: NativeAdvance[] = [];
  let warm: ReturnType<typeof processObservation> | undefined;
  try {
    const frames = [...fixture.frames.slice(0, 120), ...fixture.frames];
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(session.pid!);
      const reply = await session.advance(frames.slice(tick, tick + batch));
      assert.equal(reply.failure, null, JSON.stringify(reply.failure));
      assert.equal(reply.next_tick, tick + batch);
      samples.push(reply);
    }
    const final = processObservation(session.pid!);
    assert(warm);
    const timing = samples
      .flatMap((s) => s.timing?.records ?? [])
      .filter((r) => r.tick >= 120 && r.committed)
      .map((r) => r.elapsed_ms);
    assert.equal(timing.length, observed ? 600 : 0);
    const store = new PlayerSaveStore(
      join(output, 'state-slots'),
      'fixture:r13-measurement',
    );
    await session.savePersistent(store, 'slot-0');
    const save = store.read('slot-0');
    assert.equal(save.status, 'loaded');
    const stateHash = createHash('sha256')
      .update(JSON.stringify(save))
      .digest('hex');
    const last = samples.at(-1)!;
    const raw = join(
      output,
      `scene-${sceneIndex}-batch-${batch}-observed-${observed}-repetition-${repetition}.json.gz`,
    );
    const record = {
      sceneIndex,
      batch,
      observed,
      repetition,
      timing,
      stateHash,
      p95: observed ? percentile(timing, 0.95) : null,
      p99: observed ? percentile(timing, 0.99) : null,
      cpuMsPerTick: (final.cpuMs - warm.cpuMs) / 600,
      peakRssBytes: final.peakRssBytes,
      warmRssGrowthBytes: final.rssBytes - warm.rssBytes,
      worldWork: last.world_work,
      work: last.work,
      raw,
      scope:
        'CPU/state baseline only; explicit final complete-state save occurs after measured samples and counters',
    };
    writeFileSync(
      raw,
      gzipSync(JSON.stringify({ record, samples, warm, final, save })),
    );
    return record;
  } finally {
    await session.close();
    assert.equal(session.transportResidency.childProcesses, 0);
    assert.equal(session.transportResidency.queuedRequests, 0);
  }
}
export function sceneRuntimeBudgets(
  record: Awaited<ReturnType<typeof measureSceneSaveRuntime>>,
) {
  assert(record.observed && record.p95 !== null && record.p99 !== null);
  return {
    p95: record.p95 <= contract.budgets.tickElapsedP95Ms,
    p99: record.p99 <= contract.budgets.tickElapsedP99Ms,
    meanCpu: record.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick,
    peakRss:
      record.peakRssBytes <= contract.budgets.runtimePeakRssMiB * 1024 ** 2,
    warmRssGrowth:
      record.warmRssGrowthBytes <=
      contract.budgets.warmRssGrowthMiB * 1024 ** 2,
    fullWorldSnapshots: record.worldWork?.full_world_snapshots === 0,
    moduleCompilations: record.work.module_compilations === 4,
  };
}
