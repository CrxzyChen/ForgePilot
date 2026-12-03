import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import contract from '../docs/design/R11-RUNTIME-CONTRACT.json' with { type: 'json' };
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import type { NativeAdvance } from '../studio/contracts/session-data.ts';
import { createRuntimeFixture } from './engine/runtime-fixture.ts';
import {
  processObservation,
  referenceMachine,
} from './engine/reference-machine.ts';
import { hashFile, runEngineGate } from './engine/evidence.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r11-baseline', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-baseline/run-'),
);
const fixture = createRuntimeFixture(scratch);
const binary = resolve('target/release/game-runtime.exe');
const hardware = referenceMachine();
const frozenProfile = {
  version: 'r11-measurement-profile/1',
  hardware,
  binaryHash: hashFile(binary),
  buildProfile: 'release',
  fixture: contract.fixture,
  budgets: contract.budgets,
  method: {
    warmup:
      'first 120 input frames, followed by the full 600-frame fixture trace in the same resident session',
    warmupTicks: 120,
    measuredTicks: 600,
    measuredInputEvents: 120,
    repetitions: 3,
    clock:
      'native Tick Instant elapsed, includes OS descheduling; not CPU or frame time',
    cpu: 'Windows cumulative TotalProcessorTime difference over 600 measured ticks',
    memory:
      'Windows WorkingSet64 and lifetime PeakWorkingSet64, warm growth endpoints; not a continuous leak proof',
    window: 'NOT_RUN',
  },
};
// Freeze hardware and numeric targets before executing any measured run or implementing engine changes.
writeFileSync(
  join(scratch, 'frozen-profile.json'),
  JSON.stringify(frozenProfile, null, 2) + '\n',
);
writeFileSync(
  join(scratch, 'fixture-inputs.json'),
  JSON.stringify(fixture.frames) + '\n',
);
const inputs = [
  'docs/design/R11-RUNTIME-CONTRACT.json',
  'scripts/check-engine-p69-baseline.ts',
  'scripts/engine/runtime-fixture.ts',
  'scripts/engine/reference-machine.ts',
  'scripts/engine/evidence.ts',
  binary,
  ...nativeRuntimeEvidenceSources(),
  ...fixture.files,
  join(scratch, 'frozen-profile.json'),
  join(scratch, 'fixture-inputs.json'),
];
const sha = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const percentile = (values: number[], fraction: number) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1]!;
type Checkpoint = {
  tick: number;
  components: Array<
    [{ object: string; component: string }, { value: Record<string, number> }]
  >;
  state: {
    systems: Record<string, { updates: number; events: number }>;
    inputs: Record<string, number>;
    pending_events: unknown[];
  };
  [key: string]: unknown;
};
const runs: Array<{
  batch: number;
  observed: boolean;
  repetition: number;
  stateHash?: string;
  failure: unknown;
  tick: number;
  raw: string;
  timing: number[];
  work?: NativeAdvance['work'];
  sdk?: NativeAdvance['sdk_access_work'];
  cpuMsPerTick?: number;
  maxRssBytes?: number;
  warmRssGrowthBytes?: number;
  closeMs?: number;
  wire?: unknown;
}> = [];
const run = async (batch: number, observed: boolean, repetition: number) => {
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: fixture.root,
  });
  const record: (typeof runs)[number] = {
    batch,
    observed,
    repetition,
    failure: null,
    tick: 0,
    raw: join(scratch, `batch-${batch}-${observed}-${repetition}.json`),
    timing: [],
  };
  const raw: unknown[] = [];
  let session:
    | Awaited<ReturnType<typeof NativeProjectSession.open>>
    | undefined;
  let warm: ReturnType<typeof processObservation> | undefined;
  try {
    session = await NativeProjectSession.open(fixture.root, binary, {
      client,
      observe: false,
      observeTiming: observed,
      observeSdkAccess: observed,
    });
    const frames = [...fixture.frames.slice(0, 120), ...fixture.frames];
    for (let tick = 0; tick < frames.length; tick += batch) {
      if (tick === 120) warm = processObservation(client.pid!);
      const reply = await session.advance(frames.slice(tick, tick + batch));
      raw.push(reply);
      record.tick = reply.next_tick;
      record.work = reply.work;
      record.sdk = reply.sdk_access_work;
      if (reply.timing)
        for (const sample of reply.timing.records)
          if (sample.tick >= 120 && sample.committed)
            record.timing.push(sample.elapsed_ms);
      if (reply.failure) {
        record.failure = reply.failure;
        break;
      }
    }
    const finalProcess = processObservation(client.pid!);
    if (warm && record.tick === 720) {
      record.cpuMsPerTick = (finalProcess.cpuMs - warm.cpuMs) / 600;
      record.maxRssBytes = finalProcess.peakRssBytes;
      record.warmRssGrowthBytes = finalProcess.rssBytes - warm.rssBytes;
    }
    const checkpoint = (await session.checkpoint()) as Checkpoint;
    record.stateHash = sha(checkpoint);
    if (!record.failure) {
      assert.equal(checkpoint.tick, 720);
      assert.equal(checkpoint.components.length, 2048);
      for (const [key, component] of checkpoint.components)
        if (key.component === 'instance:state') {
          assert.equal(component.value.n, 720);
          assert.equal(component.value.input, 1);
          assert.equal(component.value.events, 192);
        }
      for (const state of Object.values(checkpoint.state.systems))
        assert.deepEqual(state, { updates: 720, events: 192 });
      assert.equal(checkpoint.state.inputs['fixture:action'], 1);
      assert.deepEqual(checkpoint.state.pending_events, []);
      assert.equal(record.work?.module_compilations, 16);
      assert.equal(record.work?.module_instantiations, 16 * 720);
      assert.equal(record.work?.system_calls, 16 * 720 + 12 * 16 * 16);
      if (observed) {
        assert.equal(record.timing.length, 600);
        assert.equal(record.sdk?.read_batch, 16 * 720);
        assert.equal(record.sdk?.write_batch, 2 * 16 * 720);
        assert.equal(record.sdk?.read_field, 16 * 720);
        assert.equal(record.sdk?.overflowed, false);
      } else {
        assert.equal(record.sdk, undefined);
        assert.equal(record.timing.length, 0);
      }
    }
    record.wire = client.work;
    const closing = performance.now();
    await session.close();
    record.closeMs = performance.now() - closing;
    assert.equal(client.residency.childProcesses, 0);
    assert.equal(client.residency.queuedRequests, 0);
    writeFileSync(
      record.raw,
      JSON.stringify({ record, raw, checkpoint, warm, finalProcess }, null, 2) +
        '\n',
    );
  } catch (error) {
    record.failure ??= String(error);
    writeFileSync(
      record.raw,
      JSON.stringify({ record, raw, error: String(error) }, null, 2) + '\n',
    );
  } finally {
    if (session) await session.close();
    else await client.dispose();
  }
  runs.push(record);
  return record;
};
let baseline: unknown;
await runEngineGate(
  'R11',
  'r11-runtime-foundation/1',
  'P69-02',
  'BASELINE',
  [
    {
      id: 'P69-02-C1',
      run: () => {
        const scene = JSON.parse(
          readFileSync(join(fixture.root, 'scenes/main.game.json'), 'utf8'),
        );
        assert.equal(scene.objects.length, 512);
        assert(
          scene.objects.every(
            (o: { components: unknown[] }) => o.components.length === 4,
          ),
        );
        const prepared = prepareNativeProjectDefinition(fixture.root);
        assert.equal(prepared.command.systems.length, 16);
        assert.equal(fixture.frames.length, 600);
        assert.equal(fixture.frames.flat().length, 120);
        assert.equal(prepared.command.seed, 1101);
        assert.equal(prepared.command.components.length, 2048);
        return {
          fixtureHash: sha(
            Object.fromEntries(
              fixture.files.map((path) => [
                path.slice(fixture.root.length + 1),
                hashFile(path),
              ]),
            ),
          ),
          inputHash: sha(fixture.frames),
          exactFixture: contract.fixture,
        };
      },
    },
    {
      id: 'P69-02-C2',
      run: async () => {
        for (let repeat = 0; repeat < 3; repeat++) await run(8, true, repeat);
        const measurements = runs.map((r) => ({
          repetition: r.repetition,
          functionStatus: r.failure ? 'FAIL' : 'PASS',
          failure: r.failure,
          p95: r.timing.length ? percentile(r.timing, 0.95) : null,
          p99: r.timing.length ? percentile(r.timing, 0.99) : null,
          max: r.timing.length ? Math.max(...r.timing) : null,
          cpuMsPerTick: r.cpuMsPerTick,
          maxRssBytes: r.maxRssBytes,
          warmRssGrowthBytes: r.warmRssGrowthBytes,
          closeMs: r.closeMs,
          raw: r.raw,
        }));
        baseline = {
          version: 'r11-failure-baseline/1',
          hardware,
          buildProfile: 'release',
          measurements,
          missing: [
            'world-copy bytes: NOT_IMPLEMENTED',
            'selected-value conversion bytes: NOT_IMPLEMENTED',
            'query nodes visited: NOT_IMPLEMENTED',
            'candidate validation work: NOT_IMPLEMENTED',
            'real-window input-visible latency: NOT_RUN',
            'two-host SDK integration: NOT_RUN',
            'long-term memory/queue: NOT_RUN',
          ],
          qualification: 'NOT_RUN',
        };
        writeFileSync(
          join(scratch, 'baseline.json'),
          JSON.stringify(baseline, null, 2) + '\n',
        );
        assert.equal(runs.length, 3);
        assert(
          runs.every(
            (r) =>
              typeof r.failure === 'string' ||
              r.failure === null ||
              typeof r.failure === 'object',
          ),
        );
        return baseline;
      },
    },
    {
      id: 'P69-02-C3',
      run: async () => {
        for (const [batch, observed] of [
          [1, true],
          [4, true],
          [8, false],
        ] as const)
          await run(batch, observed, 0);
        const actual = runs.filter((r) => r.failure === null);
        // Baseline remains acceptable if a real failure prevents equivalence; record it, never manufacture equality.
        const equivalent =
          actual.length === runs.length &&
          new Set(actual.map((r) => r.stateHash)).size === 1;
        assert(runs.every((r) => r.raw && r.tick >= 0));
        return {
          equivalence: equivalent ? 'PASS' : 'FAIL',
          cases: runs.map((r) => ({
            batch: r.batch,
            observed: r.observed,
            failure: r.failure,
            stateHash: r.stateHash,
            work: r.work,
            sdk: r.sdk,
            wire: r.wire,
            raw: r.raw,
          })),
          missingCounters: 'NOT_IMPLEMENTED',
          rawSamples:
            'runtime elapsed wall time; measured process CPU separate; no frame claim',
        };
      },
    },
    {
      id: 'P69-02-C4',
      run: () => {
        assert.equal(frozenProfile.hardware.scope, 'HEADLESS_CPU_BASELINE');
        assert.match(hardware.id, /^[a-f0-9]{64}$/u);
        assert.deepEqual(frozenProfile.budgets, contract.budgets);
        assert.equal(frozenProfile.method.measuredTicks, 600);
        assert.equal(frozenProfile.method.repetitions, 3);
        assert.equal(hashFile(binary), frozenProfile.binaryHash);
        return {
          profile: join(scratch, 'frozen-profile.json'),
          hardware: hardware.id,
          scope: 'FROZEN_BASELINE_METHOD_AND_BUDGETS',
          qualification: 'NOT_RUN',
        };
      },
    },
  ],
  inputs,
  () => [
    ...runs.map((r) => r.raw),
    join(scratch, 'baseline.json'),
    join(scratch, 'frozen-profile.json'),
    join(scratch, 'fixture-inputs.json'),
  ],
);
