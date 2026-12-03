import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import contract from '../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json' with { type: 'json' };
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createSpaceResourceFixture } from './space-resource-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { processObservation, referenceMachine } from './reference-machine.ts';

mkdirSync('artifacts/engine-functional/r12-baseline', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r12-baseline/run-'),
);
const fixture = createSpaceResourceFixture(scratch);
const binary = resolve('target/release/game-runtime.exe');
const hardware = referenceMachine();
const artifacts: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return path;
};
const profile = raw('frozen-profile', {
  identity: 'r12-measurement-profile/1',
  hardware,
  binaryHash: hashFile(binary),
  buildProfile: 'release',
  fixture: contract.fixture,
  budgets: contract.budgets,
  scope:
    'BASELINE_ONLY; spatial alternate manifest measures unchanged object workload but admits no image resources; actual combined window/GPU resource qualification remains NOT_RUN',
  clock:
    'native Instant elapsed includes descheduling; Windows aggregate process CPU endpoint difference, not GPU time',
  memory: 'WorkingSet and PeakWorkingSet endpoints; not long-run leak proof',
});
const inputs = raw('fixture-inputs', fixture.frames);
type Delta = {
  transform_computations?: number;
  transform3d_computations?: number;
  transforms2d?: unknown[];
  transforms3d?: unknown[];
};
type Checkpoint = {
  tick: number;
  components: unknown[];
  state: {
    systems: Record<
      string,
      {
        updates: number;
        random: number;
        region: unknown;
        nearest: unknown;
        ray: unknown;
      }
    >;
  };
  [key: string]: unknown;
};
type Measurement = {
  batch: number;
  observed: boolean;
  repetition: number;
  nextTick: number;
  failure: unknown;
  timing: number[];
  p95: number | null;
  p99: number | null;
  cpuMsPerTick: number | null;
  peakRssBytes: number | null;
  warmRssGrowthBytes: number | null;
  stateHash: string;
  worldWork: NativeAdvance['world_work'];
  sdkSpatialWork: NativeAdvance['sdk_spatial_work'];
  work: NativeAdvance['work'] | null;
  transforms: { two: number; three: number };
  close: { children: number; queued: number };
  raw: string;
};
const runs: Measurement[] = [];
const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]!;
async function measure(batch: number, observed: boolean, repetition: number) {
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: fixture.root,
  });
  let session:
    | Awaited<ReturnType<typeof NativeProjectSession.open>>
    | undefined;
  let warm: ReturnType<typeof processObservation> | undefined;
  const samples: NativeAdvance[] = [];
  const m: Measurement = {
    batch,
    observed,
    repetition,
    nextTick: 0,
    failure: null,
    timing: [],
    p95: null,
    p99: null,
    cpuMsPerTick: null,
    peakRssBytes: null,
    warmRssGrowthBytes: null,
    stateHash: '',
    worldWork: undefined,
    sdkSpatialWork: undefined,
    work: null,
    transforms: { two: 0, three: 0 },
    close: { children: -1, queued: -1 },
    raw: join(
      scratch,
      `measurement-${batch}-${observed}-${repetition}.json.gz`,
    ),
  };
  try {
    session = await NativeProjectSession.open(fixture.root, binary, {
      client,
      manifestPath: fixture.spatialBaselineManifest,
      observe: false,
      render: false,
      observeTiming: observed,
      observeSdkAccess: observed,
      observeSdkSpatial: observed,
    });
    const frames = [...fixture.frames.slice(0, 120), ...fixture.frames];
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(client.pid!);
      const reply = await session.advance(frames.slice(tick, tick + batch));
      samples.push(reply);
      m.nextTick = reply.next_tick;
      m.work = reply.work;
      m.worldWork = reply.world_work;
      m.sdkSpatialWork = reply.sdk_spatial_work;
      for (const item of reply.ticks as Array<{ world: Delta }>) {
        m.transforms.two += item.world.transform_computations ?? 0;
        m.transforms.three += item.world.transform3d_computations ?? 0;
      }
      m.timing.push(
        ...(reply.timing?.records ?? [])
          .filter((r) => r.tick >= 120 && r.committed)
          .map((r) => r.elapsed_ms),
      );
      if (reply.failure) {
        m.failure = reply.failure;
        break;
      }
    }
    const final = processObservation(client.pid!);
    if (warm && m.nextTick === 720) {
      m.cpuMsPerTick = (final.cpuMs - warm.cpuMs) / 600;
      m.peakRssBytes = final.peakRssBytes;
      m.warmRssGrowthBytes = final.rssBytes - warm.rssBytes;
    }
    const checkpoint = (await session.checkpoint()) as Checkpoint;
    m.stateHash = createHash('sha256')
      .update(JSON.stringify(checkpoint))
      .digest('hex');
    if (!m.failure) {
      assert.equal(checkpoint.tick, 720);
      assert.equal(checkpoint.components.length, 1024 * 6);
      assert.equal(
        checkpoint.state.systems['fixture:space-system']?.updates,
        720,
      );
      assert.equal(m.work?.module_compilations, 1);
      assert.equal(m.timing.length, observed ? 600 : 0);
      if (observed) {
        assert.equal(m.sdkSpatialWork?.query_spatial_snapshot, 2160);
        assert.equal(m.sdkSpatialWork?.overflowed, false);
      }
    }
    if (m.timing.length) {
      m.p95 = percentile(m.timing, 0.95);
      m.p99 = percentile(m.timing, 0.99);
    }
    await session.close();
    m.close = {
      children: client.residency.childProcesses,
      queued: client.residency.queuedRequests,
    };
    assert.deepEqual(m.close, { children: 0, queued: 0 });
    writeFileSync(
      m.raw,
      gzipSync(
        JSON.stringify({ measurement: m, samples, checkpoint, warm, final }),
      ),
    );
    artifacts.push(m.raw);
    runs.push(m);
    return m;
  } finally {
    if (session) await session.close();
    else await client.dispose();
  }
}

await runEngineGate(
  'R12',
  contract.identity,
  'P72-02',
  'BASELINE',
  [
    {
      id: 'P72-02-C1',
      run() {
        assert.equal(fixture.objects.length, 1024);
        assert.equal(
          fixture.objects.filter((o) => o.parentId !== null).length,
          16,
        );
        assert.equal(
          fixture.resources.filter((r) => r.kind === 'mesh').length,
          4,
        );
        assert.equal(
          fixture.resources.filter((r) => r.kind === 'image').length,
          8,
        );
        assert.equal(fixture.frames.length, 600);
        assert.equal(fixture.frames.flat().length, 120);
        for (const r of fixture.resources)
          assert.equal(
            hashFile(join(fixture.root, r.projectPath)),
            r.sourceHash,
          );
        const description = raw('fixture-description', {
          fixture: contract.fixture,
          fileHashes: Object.fromEntries(
            fixture.files.map((path) => [path, hashFile(path)]),
          ),
          scope: fixture.scope,
          authoringObjects: 1024,
          alternateManifest: fixture.spatialBaselineManifest,
        });
        return {
          description,
          scale: contract.fixture,
          authoringHashesVerified: true,
        };
      },
    },
    {
      id: 'P72-02-C2',
      async run() {
        let targetAdmission: unknown;
        try {
          prepareNativeProjectDefinition(fixture.root);
          targetAdmission = {
            status: 'PASS',
            scope:
              'Compiler admission only; no image runtime or GPU qualification',
          };
        } catch (error) {
          targetAdmission = {
            status: 'NOT_IMPLEMENTED',
            failure:
              error instanceof Error
                ? {
                    name: error.name,
                    message: error.message,
                    code: (error as { code?: string }).code,
                  }
                : String(error),
          };
        }
        const first = await measure(8, true, 1);
        return {
          raw: raw('failure-baseline', {
            targetAdmission,
            spatialRuntime: {
              status: first.failure ? 'FAIL' : 'PASS',
              failure: first.failure,
              nextTick: first.nextTick,
              measurement: first.raw,
            },
            resourceGpuFixture: {
              status: 'NOT_RUN',
              reason:
                '1024 instance/4 mesh/8 image window, resource cancellation and device/lifetime fixture not yet implemented; existing ignored tests are not accepted',
            },
            localQueryTraversalCounters: {
              status: 'NOT_IMPLEMENTED',
              reason:
                'current protocol counts query entries only, not visited nodes/tested leaves/index updates',
            },
            parentExperiment: {
              status: 'NOT_RUN',
              reason: 'separate parent-only 17-node oracle belongs to P73-01',
            },
            qualification: 'NOT_RUN',
          }),
          baselineRecorded: true,
        };
      },
    },
    {
      id: 'P72-02-C3',
      async run() {
        for (const [batch, observed, repetition] of [
          [1, true, 1],
          [4, true, 1],
          [8, true, 2],
          [8, true, 3],
          [8, false, 1],
        ] as const)
          await measure(batch, observed, repetition);
        assert.equal(runs.length, 6);
        const successful = runs.filter((m) => !m.failure);
        if (successful.length) {
          assert(
            successful.every((m) => m.stateHash === successful[0]!.stateHash),
            'Batch/observation modes changed authoritative checkpoint',
          );
        }
        const comparison = raw('equivalence-and-work', {
          runs,
          successful: successful.length,
          failures: runs.filter((m) => m.failure),
          equivalence: successful.length === 6 ? 'PASS' : 'NOT_RUN',
          rawStateScope:
            'Full checkpoint incl components, object hierarchy, RNG, system state and inputs; no renderer/GPU inference',
          unavailable:
            'Spatial node/leaf/update attribution remains NOT_IMPLEMENTED; entry counts and transform computations are recorded, not a substitute',
        });
        return { comparison, actualRuns: 6, baselineOnly: true };
      },
    },
    {
      id: 'P72-02-C4',
      run() {
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        assert.equal(contract.frozen, true);
        assert.equal(contract.budgets.status, 'FROZEN_TARGET_NOT_RUN');
        assert.equal(contract.fixture.objects, 1024);
        assert.equal(contract.fixture.staticObjects, 960);
        assert.equal(contract.fixture.movingObjects, 64);
        const qualifications = runs.map((m) => ({
          batch: m.batch,
          observed: m.observed,
          repetition: m.repetition,
          tickP95:
            m.p95 === null
              ? 'NOT_RUN'
              : m.p95 <= contract.budgets.tickElapsedP95Ms
                ? 'WITHIN_TARGET'
                : 'OVER_TARGET',
          cpuMean:
            m.cpuMsPerTick === null
              ? 'NOT_RUN'
              : m.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick
                ? 'WITHIN_TARGET'
                : 'OVER_TARGET',
          simulationFailure: m.failure,
          qualification: 'NOT_RUN',
        }));
        return {
          raw: raw('budget-baseline', {
            profile,
            qualifications,
            budgets: contract.budgets,
            window: 'NOT_RUN',
            gpu: 'NOT_RUN',
            lifecycle30Cycles: 'NOT_RUN',
            deviceGenerations4: 'NOT_RUN',
            performanceQualification: 'NOT_RUN',
          }),
          budgetChanges: 0,
          baselineDoesNotRequireFeatureOrPerformancePass: true,
        };
      },
    },
  ],
  [
    'docs/design/R12-SPACE-RESOURCE-CONTRACT.json',
    'scripts/engine/check-p72-baseline.ts',
    'scripts/engine/space-resource-fixture.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    binary,
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
    profile,
    inputs,
  ],
  () => artifacts,
);
