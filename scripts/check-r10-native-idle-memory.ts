import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { equalParsedJson } from './r10/equal-parsed-json.ts';
import { NATIVE_WORKER_IDLE_TIMEOUT_MS } from '../studio/runtime-host/native-worker-pool.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { computeNativePath } from '../studio/runtime-host/compute-native-path.ts';

type Memory = {
  processId: number;
  privateBytes?: number;
  workingSetBytes?: number;
  exited?: boolean;
};
const empty = { worker: 0, native: 0, requests: 0 };
const binary = resolve('target/release/game-runtime.exe');
const script = resolve('scripts/check-r10-native-idle-memory.ts');
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length / 2) - 1]!;

async function trial(project: string, output: string) {
  const sampler = spawn(
    'powershell.exe',
    ['-NoProfile', '-File', resolve('scripts/r10/read-process-memory.ps1')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let pending:
    | { resolve: (v: Memory[]) => void; reject: (e: Error) => void }
    | undefined;
  const lines = createInterface({ input: sampler.stdout });
  lines.on('line', (line) => {
    const p = pending;
    pending = undefined;
    try {
      p?.resolve(JSON.parse(line));
    } catch (e) {
      p?.reject(e as Error);
    }
  });
  sampler.on('error', (e) => {
    pending?.reject(e);
    pending = undefined;
  });
  sampler.on('exit', (code) => {
    pending?.reject(Error(`memory sampler exited ${code}`));
    pending = undefined;
  });
  sampler.stderr.on('data', (chunk) => process.stderr.write(chunk));
  const sample = (ids: number[]) =>
    new Promise<Memory[]>((resolve, reject) => {
      assert.equal(pending, undefined);
      pending = { resolve, reject };
      sampler.stdin.write(JSON.stringify(ids) + '\n');
    });
  const samples: Array<{
    phase: string;
    cycle: number;
    timestamp: number;
    processes: Memory[];
  }> = [];
  const collect = async (phase: string, cycle: number, ids = [process.pid]) => {
    const processes = await sample(ids);
    for (const row of processes)
      if (!row.exited) {
        assert(Number.isSafeInteger(row.privateBytes) && row.privateBytes! > 0);
        assert(
          row.privateBytes! <= 1024 * 1024 * 1024,
          'private memory peak exceeded',
        );
      }
    samples.push({ phase, cycle, timestamp: Date.now(), processes });
    if (phase === 'baseline' || phase === 'final')
      assert.deepEqual(NativeSessionHost.poolResidency, {
        idle: 0,
        retiring: 0,
      });
    return processes;
  };
  const settleIdle = async (phase: string) => {
    const started = performance.now();
    while (
      NativeSessionHost.poolResidency.idle ||
      NativeSessionHost.poolResidency.retiring
    ) {
      assert.ok(
        performance.now() - started < NATIVE_WORKER_IDLE_TIMEOUT_MS + 10000,
        'Idle worker retirement deadline exceeded',
      );
      await collect(phase, -1);
      await delay(500);
    }
    // Same production idle policy and post-retirement settle at both ends.
    // No explicit shutdown or forced GC before either measurement window.
    await delay(5000);
    assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
  };
  const window = async (phase: string) => {
    const values = [];
    const started = performance.now();
    while (performance.now() - started < 60_000) {
      values.push((await collect(phase, -1))[0]!.privateBytes!);
      await delay(500);
    }
    assert(values.length >= 100);
    return median(values);
  };
  const exercise = async (session: NativeSessionHost) => {
    const first = await session.advance(Array.from({ length: 8 }, () => []));
    assert.equal(first.failure, null);
    const expectedAccess = {
      version: 'native-sdk-access-counters/1',
      read_field: 16384,
      write_field: 2048,
      read_batch: 0,
      write_batch: 0,
      read_view: 0,
      view_read: 0,
      overflowed: false,
    };
    assert.deepEqual(first.sdk_access_work, expectedAccess);
    const expectedSpatial = {
      version: 'native-sdk-spatial-counters/1',
      query_spatial_snapshot: 0,
      overflowed: false,
    };
    assert.deepEqual(first.sdk_spatial_work, expectedSpatial);
    const saved = await session.checkpoint();
    const old = (await session.observe([])).session;
    await session.restore(saved);
    assert.notEqual((await session.observe([])).session, old);
    assert.equal(
      equalParsedJson(await session.checkpoint(), saved),
      true,
      'Complete restored checkpoint differs',
    );
    const resumed = await session.advance(Array.from({ length: 8 }, () => []));
    assert.equal(resumed.failure, null);
    assert.deepEqual(resumed.sdk_access_work, expectedAccess);
    assert.deepEqual(resumed.sdk_spatial_work, expectedSpatial);
    const final = (await session.checkpoint()) as {
      tick: number;
      components: Array<
        [unknown, { value: { value: number; updates: number } }]
      >;
    };
    const observed = await session.observeNative([
      { object: 'fixture:object-0', component: 'instance:state-0' },
      { object: 'fixture:object-511', component: 'instance:state-511' },
    ]);
    assert.equal(
      (observed.components[0]!.component!.value as { updates: number }).updates,
      16,
    );
    assert.equal(
      (observed.components[1]!.component!.value as { updates: number }).updates,
      0,
    );
    assert.equal(final.tick, 16);
    for (const [, { value }] of final.components)
      assert.equal(value.updates, value.value < 256 ? 16 : 0);
    return {
      sdkAccess: resumed.sdk_access_work!,
      sdkSpatial: {
        before: first.sdk_spatial_work!,
        after: resumed.sdk_spatial_work!,
      },
    };
  };
  const closedSessions: NativeSessionHost[] = [];
  const cycles = [];
  let before = 0;
  let after: number | null = null;
  let growth: number | null = null;
  try {
    // Exercise the complete measured chain before the steady baseline.
    const warmUntil = performance.now() + 10_000;
    let warmCycles = 0;
    while (performance.now() < warmUntil) {
      const warm = await NativeSessionHost.open(project, binary, {
        observe: true,
        componentObservation: 'presentation-components/4',
        observeSdkAccess: true,
        observeSdkSpatial: true,
      });
      try {
        await exercise(warm);
      } finally {
        await warm.close();
      }
      assert.deepEqual(warm.residency, empty);
      assert.deepEqual(NativeSessionHost.poolResidency, {
        idle: 1,
        retiring: 0,
      });
      warmCycles++;
    }
    console.log('Full-chain warmup cycles', warmCycles);
    await settleIdle('baseline-idle-expiration');
    before = await window('baseline');
    console.log('lifecycle baseline ready', process.pid, before);
    for (let cycle = 0; cycle < 100; cycle++) {
      const session = await NativeSessionHost.open(project, binary, {
        observe: true,
        componentObservation: 'presentation-components/4',
        observeSdkAccess: true,
        observeSdkSpatial: true,
      });
      const pid = session.pid!;
      let counters;
      try {
        counters = await exercise(session);
        await collect('resident', cycle, [process.pid, pid]);
      } finally {
        await session.close();
      }
      closedSessions.push(session);
      await delay(5000);
      assert.deepEqual(session.residency, empty);
      assert.equal(session.identity, undefined);
      assert.equal(session.renderSnapshot(0, 0), undefined);
      const memory = await collect('settled', cycle, [process.pid, pid]);
      assert.equal(memory[1]!.exited, true, 'native child survived close');
      assert.deepEqual(NativeSessionHost.poolResidency, {
        idle: 1,
        retiring: 0,
      });
      cycles.push({
        cycle,
        pid,
        ...counters,
        residency: session.residency,
        pool: NativeSessionHost.poolResidency,
      });
      writeFileSync(
        output,
        JSON.stringify(
          { status: 'RUNNING', pid: process.pid, before, cycles, samples },
          null,
          2,
        ),
      );
      if ((cycle + 1) % 10 === 0)
        console.log('lifecycle cycles', cycle + 1, 'of100', process.pid);
    }
    await settleIdle('final-idle-expiration');
    after = await window('final');
    // Production idle expiration already retired the cache at both windows.
    await NativeSessionHost.shutdownIdleWorkers();
    assert.deepEqual(NativeSessionHost.poolResidency, { idle: 0, retiring: 0 });
    assert.equal(closedSessions.length, 100);
    growth = after - before;
    assert(after <= 768 * 1024 * 1024, 'steady private memory exceeded');
    assert(
      growth <= 16 * 1024 * 1024,
      'lifecycle private memory growth exceeded',
    );
    writeFileSync(
      output,
      JSON.stringify(
        {
          status: 'PASS',
          pid: process.pid,
          before,
          after,
          growth,
          cycles,
          samples,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    writeFileSync(
      output,
      JSON.stringify(
        {
          status: 'FAIL',
          error: String(error),
          before,
          after,
          growth,
          cycles,
          samples,
        },
        null,
        2,
      ),
    );
    throw error;
  } finally {
    await NativeSessionHost.shutdownIdleWorkers();
    sampler.stdin.end();
    lines.close();
    sampler.kill();
  }
}

if (process.argv[2] === '--trial') {
  await trial(process.argv[3]!, process.argv[4]!);
} else {
  assert.equal(process.platform, 'win32');
  const base = resolve('artifacts/r10-native-lifecycle-v10');
  mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, 'run-'));
  const project = join(output, 'project');
  const generated = createNativeAccessFixture(project);
  console.log('Lifecycle evidence directory:', output);
  const files = [
    binary,
    computeNativePath('studio-compute-guard'),
    ...nativeRuntimeEvidenceSources(),
    script,
    'scripts/verify-r10-native-lifecycle.mjs',
    'scripts/r10/read-process-memory.ps1',
    'scripts/r10/native-access-fixture.ts',
    'scripts/r10/equal-parsed-json.ts',
    'docs/testing/R10-NATIVE-CHECKPOINT-COMPARISON-v1.json',
    'docs/testing/R10-NATIVE-LIFECYCLE-v10.json',
    'docs/testing/R10-NATIVE-WORKER-IDLE-v1.json',
    'docs/testing/R10-NATIVE-SELECTED-INITIALIZATION-v1.json',
    'docs/testing/R10-NATIVE-COMPONENT-RECORDS-v1.json',
    'docs/testing/R10-NATIVE-OBJECT-INITIALIZATION-v1.json',
    'docs/testing/R10-NATIVE-METADATA-COPY-v1.json',
    'docs/testing/R10-NATIVE-METADATA-STORAGE-v1.json',
    'docs/testing/R10-NATIVE-METADATA-KEY-SCAN-v1.json',
    'docs/testing/R10-NATIVE-OBSERVATION-REPORT-v1.json',
    'docs/testing/R10-NATIVE-COMPONENT-CHARGE-v1.json',
    'docs/testing/R10-NATIVE-PIPE-TRANSFER-v1.json',
    'crates/engine-world/src/native_components.rs',
    'crates/engine-world/src/native_components/single_write.rs',
    'docs/testing/R10-NATIVE-ROOT-WRITE-v1.json',
    'crates/engine-world/src/native_components/delta_selection.rs',
    'crates/engine-runtime/src/native_execution.rs',
    'docs/testing/R10-NATIVE-PRESENTATION-CONSUMER-v1.json',
    'docs/testing/R10-NATIVE-SELECTED-DELTA-v1.json',
    'crates/engine-runtime/src/native_session.rs',
    'crates/engine-runtime/src/bin/game-runtime.rs',
    'docs/testing/R10-NATIVE-REPLY-BUFFER-v1.json',
    'crates/engine-runtime/src/native_session/wire.rs',
    'crates/engine-runtime/src/native_session/timing.rs',
    'studio/runtime-host/native-tick-timing.ts',
    'docs/testing/R10-NATIVE-TIMING-v1.json',
    'docs/testing/R10-NATIVE-RESTORE-OWNERSHIP-v1.json',
    'docs/testing/R10-NATIVE-RESTORE-OWNERSHIP-v2.json',
    'docs/testing/R10-NATIVE-ADVANCE-OWNERSHIP-v1.json',
    'docs/testing/R10-NATIVE-OVERLAY-RECORDS-v1.json',
    'docs/testing/R10-REFERENCE-PROFILE-v1.json',
    'studio/runtime-host/native-session-host.ts',
    'studio/runtime-host/native-pipe-chunk.ts',
    'studio/workspace/runtime-session-worker.ts',
    'studio/runtime-host/native-worker-pool.ts',
    'studio/runtime-host/native-host-reply.ts',
    'studio/presentation/native-render-bridge.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-definition-cache.ts',
    'studio/compiler/native-module-compiler.ts',
    'studio/presentation/native-world-projection.ts',
    'studio/resource-validation/native-component-value.ts',
    'studio/resource-validation/native-immutable-data.ts',
    'docs/testing/R10-NATIVE-IMMUTABLE-CHARGE-v1.json',
    'studio/resource-validation/native-component-observation.ts',
    'studio/resource-validation/native-object-observation.ts',
    'studio/presentation/native-object-projection.ts',
    'studio/presentation/native-transform3d-projection.ts',
    'studio/compiler/native-project-contract.ts',
    'studio/compiler/native-prefab-loader.ts',
    'studio/runtime-host/adapters/native-runtime-client.ts',
    'studio/compiler/native-prepared-request.ts',
    'docs/testing/R10-NATIVE-PREPARED-OPEN-v1.json',
    'docs/testing/R10-NATIVE-DEPENDENCY-FINGERPRINT-v1.json',
    'studio/runtime-host/adapters/native-reply-scan.ts',
    'docs/testing/R10-NATIVE-CHECKPOINT-FORWARD-v1.json',
    ...generated.map((p) => join(project, p)),
  ];
  const hashes = Object.fromEntries(
    [...new Set(files.map((file) => resolve(file)))]
      .sort()
      .map((path) => [
        path,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
  );
  writeFileSync(
    join(output, 'source-hashes.json'),
    JSON.stringify(hashes, null, 2),
  );
  const runs: unknown[] = [];
  let failure: string | undefined;
  try {
    for (let repetition = 0; repetition < 3; repetition++) {
      const path = join(output, `trial-${repetition}.json`);
      const child = spawn(
        process.execPath,
        [script, '--trial', project, path],
        {
          windowsHide: true,
          stdio: 'inherit',
        },
      );
      const code = await new Promise<number | null>((resolve, reject) => {
        child.on('error', reject);
        child.on('exit', resolve);
      });
      runs.push(JSON.parse(readFileSync(path, 'utf8')));
      assert.equal(code, 0, `trial ${repetition} failed; see ${path}`);
    }
  } catch (error) {
    failure = String(error);
  }
  const changed = Object.entries(hashes)
    .filter(
      ([path, expected]) =>
        createHash('sha256').update(readFileSync(path)).digest('hex') !==
        expected,
    )
    .map(([path]) => path);
  if (changed.length)
    failure = `Source changed during measurement: ${changed.join(', ')}`;
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        lifecycleMemory: failure ? 'FAIL' : 'PASS',
        fixtureRevision: 'native-lifecycle/10',
        qualification: 'NOT_RUN',
        error: failure,
        output,
        runs,
        notRunTrials: 3 - runs.length,
        hashes,
        hashesVerified: changed.length === 0,
        changed,
      },
      null,
      2,
    ),
  );
  if (failure) throw Error(failure);
  console.log('PASS native pooled lifecycle memory', output);
}
