import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { PerformanceEnvironmentSampler } from './r10/performance-environment-sampler.ts';
import type { EnvironmentSample } from './r10/performance-environment.ts';

const base = resolve('artifacts/r10-native-studio-slow-input-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
console.log('Native slow-input evidence', output);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Slow native input',
  preset: 'empty-2d',
  initializeGit: false,
});
const generated = createNativeAccessFixture(project.root);
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.input_actions = { 'input:move': 'number' };
writeFileSync(manifestPath, JSON.stringify(manifest));
const sourcePath = join(project.root, 'scripts/work.ts');
const source = readFileSync(sourcePath, 'utf8');
assert(source.includes('onFixedUpdate(ctx) {'));
writeFileSync(
  sourcePath,
  source.replace(
    'onFixedUpdate(ctx) {',
    'onFixedUpdate(ctx) { if(ctx.tick===1){while(true){}}',
  ),
);
const files = [
  'studio/workspace/runtime-control-service.ts',
  'studio/runtime-host/native-studio-input-policy.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/studio-command-registry.ts',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'scripts/check-r10-native-studio-slow-input.ts',
  'scripts/r10/native-access-fixture.ts',
  'scripts/r10/performance-environment-sampler.ts',
  'scripts/r10/read-performance-environment.ps1',
  'docs/testing/R10-NATIVE-STUDIO-SLOW-INPUT-v1.json',
  'target/debug/game-runtime.exe',
  ...generated.map((p) => join(project.root, p)),
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const sampler = new PerformanceEnvironmentSampler();
const runs: Array<Record<string, unknown>> = [];
let failure: unknown;
function cpuDelta(
  before: EnvironmentSample,
  after: EnvironmentSample,
  pid: number,
) {
  const a = before.processes.find((p) => p.pid === pid),
    b = after.processes.find((p) => p.pid === pid);
  assert(a && b);
  assert.equal(a.startTicks, b.startTicks);
  const ticks = BigInt(b.cpuTicks) - BigInt(a.cpuTicks);
  assert(ticks >= BigInt(0));
  return Number(ticks) / 10000;
}
try {
  await sampler.sample([process.pid]);
  for (let repetition = 0; repetition < 3; repetition++) {
    const record: Record<string, unknown> = { repetition, status: 'RUNNING' };
    runs.push(record);
    const registry = new StudioCommandRegistry({
      projectRoot: project.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
    });
    try {
      await registry.executeAsync('runtime.start', {
        ticks: 1,
        continuous: false,
      });
      const opened = (
        await registry.executeAsync('runtime.read_trace', {
          components: [
            { object: 'fixture:object-0', component: 'instance:state-0' },
          ],
        })
      ).data as {
        hostPid: number;
        observation: {
          components: Array<{ component: { value: { updates: number } } }>;
        };
      };
      assert.equal(
        opened.observation.components[0]!.component.value.updates,
        1,
      );
      const pid = opened.hostPid;
      record.pid = pid;
      const before = await sampler.sample([process.pid, pid]);
      record.before = before;
      registry.queueRuntimeInput({ action: 'input:move', value: 1 });
      let settled = false;
      const started = performance.now();
      const advance = registry.executeAsync('runtime.step_tick').then(
        (result) => {
          settled = true;
          return { resolved: true, status: result.runtime!.status };
        },
        (error) => {
          settled = true;
          return { resolved: false, code: error.code as string };
        },
      );
      await delay(150);
      const middle = await sampler.sample([process.pid, pid]);
      record.middle = middle;
      const middleCpu = cpuDelta(before, middle, pid);
      record.middleCpuMs = middleCpu;
      assert(
        middleCpu > 0,
        'Native process has not demonstrated active CPU work',
      );
      assert.equal(settled, false, 'Probe ended before input exercise');
      const inputMs: number[] = [];
      record.inputMs = inputMs;
      for (let i = 0; i < 255; i++) {
        const start = performance.now();
        const receipt = registry.queueRuntimeInput({
          action: 'input:move',
          value: i,
        });
        inputMs.push(performance.now() - start);
        assert.equal(receipt.tick, 2);
      }
      const rejectStart = performance.now();
      assert.throws(
        () => registry.queueRuntimeInput({ action: 'input:move', value: 999 }),
        { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
      );
      record.rejectMs = performance.now() - rejectStart;
      const traceStart = performance.now();
      const during = (await registry.executeAsync('runtime.read_trace')).data;
      record.traceMs = performance.now() - traceStart;
      record.during = during;
      assert.equal(settled, false, 'Status query waited for the native system');
      assert(inputMs.every((ms) => ms <= 100));
      assert(Number(record.rejectMs) <= 100);
      assert(Number(record.traceMs) <= 100);
      await delay(Math.max(0, 520 - (performance.now() - started)));
      const after = await sampler.sample([process.pid, pid]);
      record.after = after;
      record.pendingDurationMs = performance.now() - started;
      record.nativeCpuMs = cpuDelta(before, after, pid);
      assert(Number(record.pendingDurationMs) >= 500);
      assert(Number(record.nativeCpuMs) >= 50);
      assert.equal(settled, false, 'Native deadline completed before stop');
      const stopStart = performance.now();
      const stopped = registry.executeAsync('runtime.stop');
      assert.equal(registry.snapshot().runtime.status, 'stopped');
      record.stopAcknowledgedMs = performance.now() - stopStart;
      await stopped;
      record.stopCompletedMs = performance.now() - stopStart;
      record.advance = await advance;
      assert.equal((record.advance as { resolved: boolean }).resolved, false);
      assert(Number(record.stopAcknowledgedMs) <= 100);
      assert(Number(record.stopCompletedMs) <= 1000);
      assert.throws(() => process.kill(pid, 0));
      const final = registry.snapshot().runtime.nativeInput!;
      record.input = final;
      assert.equal(final.accepted, 256);
      assert.equal(final.applied, 0);
      assert.equal(final.cancelled, 255);
      assert.equal(final.unconfirmed, 1);
      assert.equal(final.queued, 0);
      assert.equal(final.inFlight, 0);
      record.status = 'PASS';
    } catch (error) {
      record.status = 'FAIL';
      record.error =
        error instanceof Error
          ? { message: error.message, stack: error.stack }
          : String(error);
      throw error;
    } finally {
      await registry.executeAsync('runtime.stop');
      registry.dispose();
      await NativeSessionHost.shutdownIdleWorkers();
      writeFileSync(
        join(output, `trial-${repetition}.json`),
        JSON.stringify(record, null, 2),
      );
    }
  }
  assert.deepEqual(fingerprint(), hashes);
} catch (error) {
  failure = error;
} finally {
  sampler.close();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Development Studio response under real blocked native execution; no OS/GPU/release claim',
      runs,
      notRunTrials: 3 - runs.length,
      hashes,
      hashesVerified: JSON.stringify(fingerprint()) === JSON.stringify(hashes),
      error:
        failure instanceof Error
          ? { message: failure.message, stack: failure.stack }
          : failure,
    },
    null,
    2,
  ),
);
if (failure) throw failure;
console.log('PASS real native slow-input responsiveness', output);
