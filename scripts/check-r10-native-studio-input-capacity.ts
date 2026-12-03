import { NativeSessionHost as SessionImplementation } from '../studio/runtime-host/native-session-host.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';

const base = resolve('artifacts/r10-native-studio-input-capacity-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
console.log('Native input capacity evidence', output);
const files = [
  'studio/workspace/runtime-control-service.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'studio/runtime-host/native-studio-input-policy.ts',
  'studio/workspace/workspace-types.ts',
  'studio/workspace/studio-command-registry.ts',
  'scripts/check-r10-native-studio-input-capacity.ts',
  'docs/testing/R10-NATIVE-STUDIO-INPUT-CAPACITY-v2.json',
  'docs/testing/R10-REFERENCE-PROFILE-v1.json',
  'target/debug/game-runtime.exe',
];
const fingerprints = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      existsSync(p)
        ? createHash('sha256').update(readFileSync(p)).digest('hex')
        : null,
    ]),
  );
const hashes = fingerprints();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Input capacity',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const input = (tick: number) =>
  registry.execute('runtime.input', { action: 'input:move', value: 1, tick })
    .data as { inputSequence: number };
const state = () => registry.snapshot().runtime;
const rejected = (tick: number) => {
  try {
    input(tick);
    return null;
  } catch (error) {
    return error as { code: string; details: unknown };
  }
};
// oxlint-disable-next-line typescript/unbound-method -- Called with explicit this and restored in finally.
const originalAdvance = SessionImplementation.prototype.advanceSummary;
let release: (() => void) | undefined;
try {
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  assert.deepEqual(state().nativeInputPolicy, {
    version: 'native-studio-input-queue/2',
    capacity: 256,
    perTick: 256,
    futureTicks: 64,
    accounting: 'queued-and-in-flight',
    overflow: 'reject-new-input',
  });
  const policy = state().nativeInputPolicy!;
  // Attempting to edit a returned snapshot cannot change admission policy.
  (policy as { capacity: number }).capacity = 1024;
  const first = state().tick;
  assert.equal(rejected(first + 64)?.code, 'NATIVE_INPUT_TICK');
  assert.equal(state().nativeInput!.accepted, 0);
  for (let i = 0; i < 128; i++) input(first);
  for (let i = 0; i < 128; i++) input(first + 1);
  const overflow = rejected(first + 2);
  writeFileSync(
    join(output, 'capacity-observation.json'),
    JSON.stringify(
      {
        expectedTotalLimit: 256,
        overflow: overflow
          ? { code: overflow.code, details: overflow.details }
          : null,
        summary: state(),
        hashes,
      },
      null,
      2,
    ),
  );
  assert.equal(overflow?.code, 'NATIVE_INPUT_QUEUE_LIMIT');
  assert.deepEqual(overflow.details, {
    policyVersion: 'native-studio-input-queue/2',
    capacity: 256,
    perTick: 256,
    outstanding: 256,
    frameInputs: 0,
    targetTick: first + 2,
  });
  assert.equal(state().nativeInput!.accepted, 256);
  assert.equal(state().nativeInput!.queued, 256);
  await registry.executeAsync('runtime.step_tick');
  assert.equal(state().nativeInput!.applied, 128);
  assert.equal(state().nativeInput!.queued, 128);
  for (let i = 0; i < 128; i++) {
    const receipt = input(first + 2);
    assert.equal(receipt.inputSequence, 257 + i);
  }
  assert.equal(rejected(first + 3)?.code, 'NATIVE_INPUT_QUEUE_LIMIT');
  let arrived!: () => void;
  const observed = new Promise<void>((yes) => {
    arrived = yes;
  });
  const gate = new Promise<void>((yes) => {
    release = yes;
  });
  SessionImplementation.prototype.advanceSummary = async function (...args) {
    const result = await originalAdvance.apply(this, args);
    arrived();
    await gate;
    return result;
  };
  const advancing = registry.executeAsync('runtime.step_tick');
  await observed;
  assert.equal(state().nativeInput!.inFlight, 128);
  assert.equal(state().nativeInput!.queued, 128);
  assert.equal(rejected(first + 3)?.code, 'NATIVE_INPUT_QUEUE_LIMIT');
  release!();
  await advancing;
  SessionImplementation.prototype.advanceSummary = originalAdvance;
  assert.equal(state().nativeInput!.applied, 256);
  assert.equal(state().nativeInput!.queued, 128);
  assert.equal(state().nativeInput!.queuePeak, 256);
  await registry.executeAsync('runtime.stop');
  assert.equal(state().nativeInput!.cancelled, 128);
  assert.equal(state().nativeInput!.accepted, 384);
  assert.equal(state().nativeInput!.unconfirmed, 0);
  const trace = (await registry.executeAsync('runtime.read_trace')).data;
  assert.deepEqual(fingerprints(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        trace,
        hashes,
        hashesVerified: true,
      },
      null,
      2,
    ),
  );
  console.log('PASS native Studio cross-Tick input capacity', output);
} finally {
  release?.();
  SessionImplementation.prototype.advanceSummary = originalAdvance;
  await registry.executeAsync('runtime.stop');
  registry.dispose();
  await NativeSessionHost.shutdownIdleWorkers();
}
