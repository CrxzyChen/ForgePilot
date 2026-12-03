import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import type { createMotionFixture } from './motion-fixture.ts';
import { processObservation } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';

/** Real Release SDK path; baseline may record an actual failure without claiming qualification. */
export async function measureMotionRuntime(
  fixture: ReturnType<typeof createMotionFixture>,
  binary: string,
  output: string,
  sceneIndex: number,
  batch: number,
  observed: boolean,
  repetition: number,
) {
  const raw = join(
    output,
    `motion-${sceneIndex}-${batch}-${observed}-${repetition}.json.gz`,
  );
  const samples: NativeAdvance[] = [];
  let session: NativeProjectSession | undefined,
    warm: ReturnType<typeof processObservation> | undefined,
    final: ReturnType<typeof processObservation> | undefined;
  let state: unknown,
    failure: unknown,
    coldReadyMs: number | undefined,
    closeMs: number | undefined;
  const started = performance.now();
  try {
    session = await NativeProjectSession.open(fixture.root, binary, {
      manifestPath: fixture.manifests[sceneIndex],
      observe: false,
      render: false,
      observeTiming: observed,
      observeSdkAccess: observed,
    });
    coldReadyMs = performance.now() - started;
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(session.pid!);
      const reply: NativeAdvance = await session.advance(
        fixture.frames.slice(tick, tick + batch),
      );
      samples.push(reply);
      if (reply.failure) {
        failure = { phase: 'advance', tick, ...reply.failure };
        break;
      }
      assert.equal(reply.next_tick, tick + batch);
    }
    final = processObservation(session.pid!);
    if (!failure) {
      const store = new PlayerSaveStore(
        join(
          output,
          `motion-slots-${sceneIndex}-${batch}-${observed}-${repetition}`,
        ),
        'fixture:r14',
      );
      await session.savePersistent(store, 'slot-0');
      state = store.read('slot-0');
      assert.equal((state as { status: string }).status, 'loaded');
    }
  } catch (error) {
    failure = {
      phase: 'host',
      error: error instanceof Error ? error.stack : String(error),
    };
  } finally {
    if (session) {
      const closing = performance.now();
      await session.close();
      closeMs = performance.now() - closing;
      assert.equal(session.transportResidency.childProcesses, 0);
      assert.equal(session.transportResidency.queuedRequests, 0);
    }
  }
  const timing = samples
    .flatMap((s) => s.timing?.records ?? [])
    .filter((r) => r.tick >= 120 && r.committed)
    .map((r) => r.elapsed_ms);
  const last = samples.at(-1);
  const warmBackendWork = samples.find(
    (s) => s.next_tick === 120,
  )?.backend_work;
  if (!failure) assert.equal(timing.length, observed ? 600 : 0);
  const record = {
    sceneIndex,
    batch,
    observed,
    repetition,
    status: failure ? 'FAIL' : 'PASS',
    failure,
    coldReadyMs,
    closeMs,
    committedTicks: last?.next_tick ?? 0,
    stateHash: state
      ? createHash('sha256').update(JSON.stringify(state)).digest('hex')
      : null,
    timing,
    p95: timing.length ? percentile(timing, 0.95) : null,
    p99: timing.length ? percentile(timing, 0.99) : null,
    cpuMsPerTick: final && warm ? (final.cpuMs - warm.cpuMs) / 600 : null,
    peakRssBytes: final?.peakRssBytes ?? null,
    warmRssGrowthBytes: final && warm ? final.rssBytes - warm.rssBytes : null,
    work: last?.work,
    worldWork: last?.world_work,
    backendWork: last?.backend_work,
    contactWork: last?.contact_work,
    warmContactWork: samples.find((s) => s.next_tick === 120)?.contact_work,
    warmBackendWork,
    measuredSolverCaptures:
      observed && last?.backend_work?.physics && warmBackendWork?.physics
        ? last.backend_work.physics.cold_checkpoint_captures -
          warmBackendWork.physics.cold_checkpoint_captures
        : null,
    physicsWork: last?.backend_work?.physics ?? null,
    navigationWork: last?.backend_work?.navigation ?? null,
    raw,
    scope:
      'Actual ordinary solver/SDK CPU path; explicit complete save is outside timing. Baseline failures are recorded, never a functionality or latency PASS.',
  };
  writeFileSync(
    raw,
    gzipSync(JSON.stringify({ record, samples, warm, final, state })),
  );
  return record;
}
export function motionBudgetObservations(
  record: Awaited<ReturnType<typeof measureMotionRuntime>>,
) {
  const b = contract.budgets;
  return {
    runtimeSucceeded: record.status === 'PASS',
    p95: record.p95 === null ? 'NOT_RUN' : record.p95 <= b.tickElapsedP95Ms,
    p99: record.p99 === null ? 'NOT_RUN' : record.p99 <= b.tickElapsedP99Ms,
    meanCpu:
      record.cpuMsPerTick === null
        ? 'NOT_RUN'
        : record.cpuMsPerTick <= b.meanProcessCpuMsPerTick,
    peakRss:
      record.peakRssBytes === null
        ? 'NOT_RUN'
        : record.peakRssBytes <= b.runtimePeakRssMiB * 1024 ** 2,
    warmRssGrowth:
      record.warmRssGrowthBytes === null
        ? 'NOT_RUN'
        : record.warmRssGrowthBytes <= b.warmRssGrowthMiB * 1024 ** 2,
    fullWorldSnapshots: record.observed
      ? record.worldWork?.full_world_snapshots === 0
      : 'NOT_RUN',
    solverCheckpointCaptures: record.observed
      ? record.measuredSolverCaptures === 0
      : 'NOT_RUN',
    navigationSearchAndRaster: !record.observed
      ? 'NOT_RUN'
      : record.sceneIndex === 0
        ? record.navigationWork === null
        : record.navigationWork?.source_rasterizations === 1 &&
          record.navigationWork?.scheduling_units <= 720 * 64,
  };
}
