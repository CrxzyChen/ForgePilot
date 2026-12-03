import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import contract from '../docs/design/R11-RUNTIME-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createRuntimeFixture } from './engine/runtime-fixture.ts';
import { createRuntimeWindowFixture } from './engine/runtime-window-fixture.ts';
import { measureRuntime, percentile } from './engine/runtime-measurement.ts';
import { referenceMachine } from './engine/reference-machine.ts';
import { runEngineGate } from './engine/evidence.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { PerformanceEnvironmentSampler } from './r10/performance-environment-sampler.ts';

mkdirSync('artifacts/engine-functional/r11-scheduling', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-scheduling/run-'),
);
const binary = resolve('target/release/game-runtime.exe');
const player = resolve('target/release/ai-game-player.exe');
const fixture = createRuntimeFixture(scratch);
const windowFixture = createRuntimeWindowFixture(scratch);
const failureFixtures = ['exception', 'timeout', 'async', 'queue'].map(
  (mode) => {
    const fixture = createRuntimeFixture(scratch, `failure-${mode}`);
    const source = join(fixture.root, 'scripts/group-0.ts');
    const injection =
      mode === 'exception'
        ? "if(ctx.tick===2)throw Error('neutral injected failure');"
        : mode === 'timeout'
          ? 'if(ctx.tick===2)while(true){}'
          : mode === 'async'
            ? 'if(ctx.tick===2)(async()=>{await 0})()'
            : 'if(ctx.tick===1)while(true){}';
    writeFileSync(
      source,
      readFileSync(source, 'utf8').replace(
        'onFixedUpdate(ctx) {',
        `onFixedUpdate(ctx) {${injection}\n`,
      ),
    );
    return { ...fixture, mode };
  },
);
const baselineProfile = resolve(
  'artifacts/engine-functional/r11-baseline/run-iIlrFW/frozen-profile.json',
);
const frozen = JSON.parse(readFileSync(baselineProfile, 'utf8'));
const hardware = referenceMachine();
assert.equal(
  hardware.id,
  frozen.hardware.id,
  'Reference hardware changed; no automatic budget replacement',
);
assert.deepEqual(contract.budgets, frozen.budgets);
const profilePath = join(scratch, 'measurement-profile.json');
writeFileSync(
  profilePath,
  JSON.stringify(
    {
      hardware,
      frozenBaseline: baselineProfile,
      budgets: frozen.budgets,
      runtime: binary,
      player,
      build: 'release',
      windowScope:
        'Posted Win32 input to composed desktop pixels; physical input and scan-out NOT_RUN',
      slowWindowScope:
        'Existing 500ms cancellable worker hold; actual guest CPU blockage tested independently in Studio',
    },
    null,
    2,
  ),
);
const artifacts: string[] = [];
const runs: Awaited<ReturnType<typeof measureRuntime>>[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return value;
}
function registry(root: string) {
  return new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    worldRuntimePath: binary,
  });
}
const inputs = [
  'docs/design/R11-RUNTIME-CONTRACT.json',
  baselineProfile,
  profilePath,
  'scripts/check-engine-p70-scheduling.ts',
  'scripts/engine/runtime-measurement.ts',
  'scripts/engine/runtime-window-fixture.ts',
  'scripts/engine/check-runtime-window.py',
  'scripts/engine/runtime-fixture.ts',
  'scripts/engine/reference-machine.ts',
  'scripts/engine/evidence.ts',
  'scripts/r10/performance-environment-sampler.ts',
  'scripts/r10/read-performance-environment.ps1',
  'studio/workspace/runtime-control-service.ts',
  'studio/workspace/studio-command-registry.ts',
  binary,
  player,
  ...nativeRuntimeEvidenceSources(),
  ...readdirSync('crates/player/src', { recursive: true })
    .filter(
      (p): p is string => typeof p === 'string' && /\.(rs|wgsl)$/u.test(p),
    )
    .map((p) => join('crates/player/src', p)),
  'crates/player/Cargo.toml',
  ...fixture.files,
  ...windowFixture.files,
  ...failureFixtures.flatMap((f) => f.files),
];
await runEngineGate(
  'R11',
  'r11-runtime-foundation/1',
  'P70-02',
  'IMPLEMENTATION',
  [
    {
      id: 'P70-02-C1',
      async run() {
        for (const [batch, observed] of [
          [1, true],
          [4, true],
          [8, true],
          [8, false],
        ] as const) {
          console.log(
            `Scheduling equivalence: batch=${batch}, diagnostics=${observed}`,
          );
          const run = await measureRuntime(
            fixture,
            binary,
            scratch,
            batch,
            observed,
            0,
          );
          runs.push(run);
          artifacts.push(run.raw);
        }
        assert.equal(new Set(runs.map((r) => r.stateHash)).size, 1);
        return raw('equivalence', {
          measuredTicks: 600,
          measuredInputs: 120,
          warmupTicks: 120,
          runs,
        });
      },
    },
    {
      id: 'P70-02-C2',
      async run() {
        const records = [];
        for (const f of failureFixtures.filter((f) => f.mode !== 'queue')) {
          const session = await NativeProjectSession.open(f.root, binary);
          try {
            const result = await session.advance([
              [],
              [],
              [],
              [],
              [],
              [],
              [],
              [],
            ]);
            records.push({ mode: f.mode, result });
            assert(result.failure);
            assert.equal(
              result.failure.code,
              f.mode === 'timeout'
                ? 'SDK_EXECUTION_TIMEOUT'
                : f.mode === 'async'
                  ? 'SDK_ASYNC_UNSUPPORTED'
                  : 'SDK_SYSTEM_FAILED',
            );
            assert.equal(result.failure.source, 'scripts/group-0.ts');
            assert.equal(result.failure.system, 'fixture:system-0');
            assert.equal(result.next_tick, 2);
            assert.equal(result.ticks.length, 2);
            const saved = (await session.checkpoint()) as { tick: number };
            assert.equal(saved.tick, 2);
            await assert.rejects(session.advance([[]]), {
              code: 'NATIVE_LIFECYCLE_FAILED',
            });
          } finally {
            await session.close();
          }
        }
        const f = failureFixtures.find((f) => f.mode === 'queue')!;
        const client = new NativeRuntimeClient({
          executable: binary,
          projectRoot: f.root,
        });
        const session = await NativeProjectSession.open(f.root, binary, {
          client,
        });
        try {
          await session.advance([[]]);
          const pending = Array.from({ length: 17 }, () =>
            session.advance([[]]).then(
              (value) => ({ status: 'resolved', value }),
              (error) => ({ status: 'rejected', code: error.code as string }),
            ),
          );
          await delay(50);
          const start = performance.now();
          await session.close();
          const closeMs = performance.now() - start;
          const results = await Promise.all(pending);
          assert.equal(
            results.filter(
              (r) =>
                r.status === 'rejected' &&
                'code' in r &&
                r.code === 'NATIVE_LIFECYCLE_QUEUE_LIMIT',
            ).length,
            1,
          );
          assert(results.every((r) => r.status === 'rejected'));
          assert(closeMs <= contract.budgets.closeCompletionMaxMs);
          assert.equal(client.residency.childProcesses, 0);
          assert.equal(client.residency.queuedRequests, 0);
          records.push({
            mode: 'queue',
            requested: 17,
            capacity: 16,
            results,
            closeMs,
          });
        } finally {
          await session.close();
        }
        return raw('failure-and-overload', records);
      },
    },
    {
      id: 'P70-02-C3',
      async run() {
        const host = registry(fixture.root);
        let controls: unknown;
        try {
          await host.executeAsync('runtime.start', {
            ticks: 1,
            continuous: false,
          });
          const initial = host.snapshot().runtime;
          assert.equal(initial.tick, 1);
          await host.executeAsync('runtime.pause');
          await delay(40);
          assert.equal(host.snapshot().runtime.tick, 1);
          host.queueRuntimeInput({ action: 'fixture:action', value: 1 });
          await host.executeAsync('runtime.step_tick');
          assert.equal(host.snapshot().runtime.tick, 2);
          assert.equal(host.snapshot().runtime.status, 'paused');
          const trace = (
            await host.executeAsync('runtime.read_trace', {
              components: [
                { object: 'fixture:object-000', component: 'instance:state' },
              ],
            })
          ).data;
          await host.executeAsync('runtime.restart', {
            ticks: 1,
            continuous: false,
          });
          const restarted = host.snapshot().runtime;
          assert.equal(restarted.tick, 1);
          assert.notEqual(restarted.sessionId, initial.sessionId);
          controls = { initial, trace, restarted };
        } finally {
          await host.executeAsync('runtime.stop');
          host.dispose();
          await NativeSessionHost.shutdownIdleWorkers();
        }
        const slow = registry(
          failureFixtures.find((f) => f.mode === 'queue')!.root,
        );
        const sampler = new PerformanceEnvironmentSampler();
        const record: Record<string, unknown> = { controls };
        try {
          await sampler.sample([process.pid]);
          await slow.executeAsync('runtime.start', {
            ticks: 1,
            continuous: false,
          });
          const opened = (await slow.executeAsync('runtime.read_trace'))
            .data as { hostPid: number };
          const before = await sampler.sample([opened.hostPid]);
          slow.queueRuntimeInput({ action: 'fixture:action', value: 1 });
          let settled = false;
          const pending = slow.executeAsync('runtime.step_tick').then(
            (value) => {
              settled = true;
              return { resolved: true, value };
            },
            (error) => {
              settled = true;
              return { resolved: false, code: error.code as string };
            },
          );
          await delay(150);
          const during = await sampler.sample([opened.hostPid]);
          const a = before.processes.find((p) => p.pid === opened.hostPid)!;
          const b = during.processes.find((p) => p.pid === opened.hostPid)!;
          assert.equal(a.startTicks, b.startTicks);
          const cpuMs = Number(BigInt(b.cpuTicks) - BigInt(a.cpuTicks)) / 10000;
          assert(cpuMs > 0);
          assert.equal(settled, false);
          const inputMs = [];
          for (let i = 0; i < 255; i++) {
            const start = performance.now();
            const reply = slow.queueRuntimeInput({
              action: 'fixture:action',
              value: i,
            });
            inputMs.push(performance.now() - start);
            assert.equal(reply.tick, 2);
          }
          assert.throws(
            () =>
              slow.queueRuntimeInput({ action: 'fixture:action', value: 999 }),
            { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
          );
          const traceStart = performance.now();
          const trace = (await slow.executeAsync('runtime.read_trace')).data;
          const traceMs = performance.now() - traceStart;
          assert.equal(settled, false);
          assert(percentile(inputMs, 0.95) <= 100);
          assert(traceMs <= 100);
          const start = performance.now();
          const stop = slow.executeAsync('runtime.stop');
          assert.equal(slow.snapshot().runtime.status, 'stopped');
          const acknowledgedMs = performance.now() - start;
          await stop;
          const closeMs = performance.now() - start;
          const outcome = await pending;
          assert.equal(outcome.resolved, false);
          assert(acknowledgedMs <= 100);
          assert(closeMs <= 2000);
          assert.throws(() => process.kill(opened.hostPid, 0));
          const audit = slow.snapshot().runtime.nativeInput!;
          assert.equal(audit.accepted, 256);
          assert.equal(audit.cancelled, 255);
          assert.equal(audit.unconfirmed, 1);
          assert.equal(audit.queued, 0);
          assert.equal(audit.inFlight, 0);
          Object.assign(record, {
            before,
            during,
            cpuMs,
            inputMs,
            trace,
            traceMs,
            acknowledgedMs,
            closeMs,
            outcome,
            audit,
          });
        } finally {
          sampler.close();
          await slow.executeAsync('runtime.stop');
          slow.dispose();
          await NativeSessionHost.shutdownIdleWorkers();
          raw('controls-and-blocked-guest', record);
        }
        return record;
      },
    },
    {
      id: 'P70-02-C4',
      async run() {
        const measurements = [];
        for (let repetition = 1; repetition <= 3; repetition++) {
          console.log(`Reference runtime budgets: repetition=${repetition}`);
          const run = await measureRuntime(
            fixture,
            binary,
            scratch,
            8,
            true,
            repetition,
          );
          measurements.push(run);
          artifacts.push(run.raw);
        }
        const windows = [];
        for (const mode of ['normal', 'slow']) {
          const output = join(scratch, `window-${mode}`);
          const result = spawnSync(
            'python',
            [
              '-X',
              'utf8',
              'scripts/engine/check-runtime-window.py',
              player,
              windowFixture.packagePath,
              output,
              mode,
            ],
            { encoding: 'utf8', windowsHide: true, timeout: 45000 },
          );
          artifacts.push(
            ...['result.json', 'stdout.txt', 'stderr.txt'].map((p) =>
              join(output, p),
            ),
          );
          const report = JSON.parse(
            readFileSync(join(output, 'result.json'), 'utf8'),
          );
          windows.push(report);
          assert.equal(result.status, 0, result.stdout + result.stderr);
          assert.equal(report.status, 'PASS');
          assert.deepEqual(report.failures, []);
          assert.deepEqual(report.skips, []);
          assert.equal(report.exitCode, 0);
        }
        raw('performance-and-real-window', { measurements, windows });
        for (const run of measurements) {
          assert(
            run.p95! <= contract.budgets.tickElapsedP95Ms,
            `P95 ${run.p95}`,
          );
          assert(
            run.p99! <= contract.budgets.tickElapsedP99Ms,
            `P99 ${run.p99}`,
          );
          assert(
            run.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick,
            `CPU ${run.cpuMsPerTick}`,
          );
          assert(
            run.maxRssBytes <= contract.budgets.runtimePeakRssMiB * 1024 ** 2,
          );
          assert(
            run.warmRssGrowthBytes <=
              contract.budgets.warmRssGrowthMiB * 1024 ** 2,
          );
          assert.equal(run.worldWork!.full_world_snapshots, 0);
          assert.equal(run.stateHash, runs[0]!.stateHash);
        }
        return {
          measurements,
          windows,
          qualification: 'R11_REFERENCE_SCOPE_ONLY',
          hardwareInput: 'NOT_RUN',
          scanOut: 'NOT_RUN',
        };
      },
    },
  ],
  inputs,
  () => artifacts,
);
