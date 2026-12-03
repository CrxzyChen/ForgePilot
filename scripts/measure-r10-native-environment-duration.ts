import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, release, totalmem } from 'node:os';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import type { NativeSdkAccessWork } from '../studio/contracts/session-data.ts';
import type { NativeSdkSpatialWork } from '../studio/contracts/session-data.ts';

import { PerformanceEnvironmentSampler } from './r10/performance-environment-sampler.ts';
import { assessEnvironment, type EnvironmentSample } from './r10/performance-environment.ts';

type Sample = {
  tick: number;
  nativeMs: number;
  roundTripMs: number;
  overheadMs: number;
};
const planPath = 'docs/testing/R10-NATIVE-DURATION-v5.json';
const plan = JSON.parse(readFileSync(planPath, 'utf8')) as {
  warmupSeconds: number;
  sampleSeconds: number;
  repetitions: number;
};
const binary = resolve('target/release/game-runtime.exe');
const percentile = (values: number[], p: number) => {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.max(0, Math.ceil(p * ordered.length) - 1)]!;
};
const stats = (
  samples: Sample[],
  key: 'nativeMs' | 'roundTripMs' | 'overheadMs',
) => {
  const values = samples.map((s) => s[key]);
  return {
    p50: percentile(values, 0.5),
    p95: percentile(values, 0.95),
    p99: percentile(values, 0.99),
    max: Math.max(...values),
  };
};

if (process.argv[2] === '--trial') {
  const output = resolve(process.argv[3]!);
  const trial = Number(process.argv[4]);
  const project = join(output, 'project');
  const openedAt = performance.now();
  const session = await NativeSessionHost.open(project, binary, {
    observe: true,
    observeTiming: true,
    observeSdkAccess: true,
    observeSdkSpatial: true,
    componentObservation: 'presentation-components/4',
  });
  const openMs = performance.now() - openedAt;
  const samples: Sample[] = [];
  let warmupTicks = 0;
  let finalSdkAccess: NativeSdkAccessWork | undefined;
  let finalSdkSpatial: NativeSdkSpatialWork | undefined;
  const sampler = new PerformanceEnvironmentSampler();
  const environmentSamples: EnvironmentSample[] = [];
  const trackedPids = [process.pid, session.pid!];
  try {
    assert.ok(Number.isSafeInteger(session.pid));
    // Initialize PowerShell/CIM before warmup and timed sampling.
    await sampler.sample(trackedPids);
    const step = async () => {
      const start = performance.now();
      const result = await session.advance([[]]);
      const roundTripMs = performance.now() - start;
      assert.equal(result.failure, null);
      assert.equal(result.component_observation, 'presentation-components/4');
      assert.deepEqual(result.sdk_access_work, {
        version: 'native-sdk-access-counters/1',
        read_field: 2048 * result.next_tick,
        write_field: 256 * result.next_tick,
        read_batch: 0,
        write_batch: 0,
        read_view: 0,
        view_read: 0,
        overflowed: false,
      });
      finalSdkAccess = result.sdk_access_work;
      assert.deepEqual(result.sdk_spatial_work, {
        version: 'native-sdk-spatial-counters/1',
        query_spatial_snapshot: 0,
        overflowed: false,
      });
      finalSdkSpatial = result.sdk_spatial_work;
      for (const tick of result.ticks)
        assert.deepEqual(
          (tick as { world: { components: unknown } }).world.components,
          [],
        );
      assert.equal(result.work.module_compilations, 1);
      assert.equal(result.timing?.records.length, 1);
      const record = result.timing!.records[0]!;
      assert.equal(record.committed, true);
      assert.ok(record.elapsed_ms <= roundTripMs);
      return {
        tick: record.tick,
        nativeMs: record.elapsed_ms,
        roundTripMs,
        overheadMs: roundTripMs - record.elapsed_ms,
      };
    };
    const warmupStart = performance.now();
    while (performance.now() - warmupStart < plan.warmupSeconds * 1000) {
      await step();
      warmupTicks++;
    }
    console.log(`trial ${trial}: warmup ${warmupTicks} ticks; sampling`);
    const warmupElapsedMs = performance.now() - warmupStart;
    environmentSamples.push(await sampler.sample(trackedPids));
    let environmentAt = performance.now();
    const sampleStart = performance.now();
    while (performance.now() - sampleStart < plan.sampleSeconds * 1000) {
      samples.push(await step());
      if (performance.now() - environmentAt >= 1000) {
        environmentSamples.push(await sampler.sample(trackedPids));
        environmentAt = performance.now();
      }
    }
    environmentSamples.push(await sampler.sample(trackedPids));
    const environmentWindows = [];
    for (let i = 1; i < environmentSamples.length; i++) {
      const end = environmentSamples[i]!;
      let startIndex = i - 1;
      if (end.elapsedMs - environmentSamples[startIndex]!.elapsedMs < 1000)
        startIndex--;
      assert.ok(startIndex >= 0);
      environmentWindows.push({
        startIndex,
        endIndex: i,
        ...assessEnvironment(environmentSamples[startIndex]!, end, trackedPids),
      });
    }
    const aggregate = assessEnvironment(
      environmentSamples[0]!,
      environmentSamples.at(-1)!,
      trackedPids,
    );
    const environment = {
      status:
        aggregate.status === 'PASS' &&
        environmentWindows.every((w) => w.status === 'PASS')
          ? 'PASS'
          : 'INVALID_ENVIRONMENT',
      trackedPids,
      aggregate,
      windows: environmentWindows,
    };
    const sampleElapsedMs = performance.now() - sampleStart;
    const checkpoint = (await session.checkpoint()) as {
      tick: number;
      components: Array<[{ object: string }, { value: { updates: number } }]>;
    };
    assert.equal(checkpoint.tick, warmupTicks + samples.length);
    assert.equal(checkpoint.components.length, 512);
    for (const [key, data] of checkpoint.components) {
      const index = Number(key.object.split('-').at(-1));
      assert.ok(Number.isInteger(index) && index >= 0 && index < 512);
      assert.equal(data.value.updates, index < 256 ? checkpoint.tick : 0);
    }
    const observed = await session.observeNative([
      { object: 'fixture:object-0', component: 'instance:state-0' },
      { object: 'fixture:object-511', component: 'instance:state-511' },
    ]);
    assert.equal(
      (observed.components[0]!.component!.value as { updates: number }).updates,
      checkpoint.tick,
    );
    assert.equal(
      (observed.components[1]!.component!.value as { updates: number }).updates,
      0,
    );
    const result = {
      status: 'COMPLETE',
      environment,
      qualification: 'NOT_RUN',
      pid: process.pid,
      trial,
      openMs,
      warmupTicks,
      warmupElapsedMs,
      finalSdkAccess,
      finalSdkSpatial,
      sampleElapsedMs,
      samples,
      native: stats(samples, 'nativeMs'),
      roundTrip: stats(samples, 'roundTripMs'),
      overhead: stats(samples, 'overheadMs'),
    };
    writeFileSync(
      join(output, `trial-${trial}.json`),
      JSON.stringify(result, null, 2) + '\n',
    );
    console.log(
      JSON.stringify({
        trial,
        count: samples.length,
        native: result.native,
        roundTrip: result.roundTrip,
      }),
    );
  } finally {
    writeFileSync(
      join(output, `environment-trial-${trial}.json`),
      JSON.stringify({ trackedPids, samples: environmentSamples }, null, 2) +
        '\n',
    );
    sampler.close();
    await session.close();
    await NativeSessionHost.shutdownIdleWorkers();
  }
} else {
  const base = resolve('artifacts/r10-native-duration-v5');
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  const generated = createNativeAccessFixture(join(output, 'project')).map(
    (p) => join(output, 'project', p),
  );
  const sources = execFileSync(
    'rg',
    ['--files', 'crates/engine-runtime/src', 'studio/runtime-host', 'studio/presentation', 'studio/contracts', 'studio/compiler', 'scripts/r10'],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\r?\n/);
  const files = [
    ...nativeRuntimeEvidenceSources(),
    ...sources,
    planPath,
    'docs/testing/R10-WINDOWS-PERFORMANCE-ENVIRONMENT-v1.json',
    'scripts/measure-r10-native-environment-duration.ts',
    binary,
    ...generated,
  ];
  const hashes = () =>
    Object.fromEntries(
      files.map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
    );
  const before = hashes();
  writeFileSync(
    join(output, 'source-hashes.json'),
    JSON.stringify(before, null, 2) + '\n',
  );
  writeFileSync(
    join(output, 'environment.json'),
    JSON.stringify(
      {
        node: process.version,
        os: release(),
        cpu: cpus()[0]?.model,
        logicalProcessors: cpus().length,
        memoryBytes: totalmem(),
        powerPlan: execFileSync('powercfg', ['/getactivescheme'], {
          encoding: 'utf8',
        }),
        filesystemCache: 'uncontrolled',
        qualification:
          'NOT_RUN: AC and aggregate unattributed CPU observed per trial; per-Tick CPU and complete-frame qualification remain unmeasured',
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`Diagnostic output: ${output}`);
  for (let trial = 1; trial <= plan.repetitions; trial++) {
    await new Promise<void>((done, reject) => {
      const child = spawn(
        process.execPath,
        [
          resolve('scripts/measure-r10-native-environment-duration.ts'),
          '--trial',
          output,
          String(trial),
        ],
        { stdio: 'inherit' },
      );
      child.once('error', reject);
      child.once('exit', (code) =>
        code === 0 ? done() : reject(Error(`Trial ${trial} exited ${code}`)),
      );
    });
  }
  assert.deepEqual(hashes(), before);
  const trials = Array.from(
    { length: plan.repetitions },
    (_, i) =>
      JSON.parse(readFileSync(join(output, `trial-${i + 1}.json`), 'utf8')) as {
        environment: { status: string };
        samples: Sample[];
        native: { p50: number };
        roundTrip: { p50: number };
      },
  );
  const samples = trials.flatMap((t) => t.samples);
  const spread = (key: 'native' | 'roundTrip') => {
    const medians = trials.map((t) => t[key].p50);
    return (
      (Math.max(...medians) - Math.min(...medians)) / percentile(medians, 0.5)
    );
  };
  const summary = {
    status: 'COMPLETE',
    qualification: 'NOT_RUN',
    sourceHashesVerified: true,
    environmentStatus: trials.every((t) => t.environment.status === 'PASS')
      ? 'PASS'
      : 'INVALID_ENVIRONMENT',
    sampleCount: samples.length,
    native: stats(samples, 'nativeMs'),
    roundTrip: stats(samples, 'roundTripMs'),
    overhead: stats(samples, 'overheadMs'),
    relativeSpreadOfRunMedians: {
      native: spread('native'),
      roundTrip: spread('roundTrip'),
    },
  };
  writeFileSync(
    join(output, 'summary.json'),
    JSON.stringify(summary, null, 2) + '\n',
  );
  console.log(JSON.stringify(summary));
}
