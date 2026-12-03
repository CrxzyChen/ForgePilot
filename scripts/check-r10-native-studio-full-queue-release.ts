import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-studio-full-queue-release-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Full queue release',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const files = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'studio/runtime-host/native-studio-input-policy.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'scripts/check-r10-native-studio-full-queue-release.ts',
  'docs/testing/R10-NATIVE-STUDIO-FULL-QUEUE-RELEASE-v1.json',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-CONTROL-v1.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/movement.ts',
    'scripts/runtime.json',
    'scenes/main.game.json',
    'capabilities/components.json',
  ].map((p) => join(project.root, p)),
];
const fingerprint = () =>
  Object.fromEntries(
    [...new Set(files)].map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const runs: Array<Record<string, unknown>> = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  });
  const record: Record<string, unknown> = { repetition, status: 'RUNNING' };
  runs.push(record);
  try {
    await registry.executeAsync('runtime.start', {
      ticks: 1,
      continuous: false,
    });
    const position = async () => {
      const trace = (
        await registry.executeAsync('runtime.read_trace', {
          components: [
            { object: 'fixture:actor', component: 'instance:position' },
          ],
        })
      ).data as {
        observation: {
          components: Array<{ component: { value: { x: number } } }>;
        };
      };
      return trace.observation.components[0]!.component.value.x;
    };
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 1,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    record.heldX = await position();
    const sequences = [];
    for (let i = 0; i < 256; i++)
      sequences.push(
        registry.queueRuntimeInput({
          action: 'input:move',
          value: 1,
          source: 'automation',
        }).inputSequence,
      );
    record.acceptedSequences = sequences;
    record.full = registry.snapshot().runtime.nativeInput;
    try {
      record.releaseReceipt = registry.queueRuntimeInput({
        action: 'input:move',
        value: 0,
        source: 'keyboard',
      });
    } catch (error) {
      const failure = error as {
        code?: string;
        message?: string;
        details?: unknown;
      };
      record.releaseError = {
        code: failure.code,
        message: failure.message,
        details: failure.details,
      };
    }
    const control = () => registry.snapshot().runtime.nativeReleaseControl!;
    assert.equal(control().pending, 1);
    assert.equal(control().deferred, 1);
    assert.throws(
      () =>
        registry.queueRuntimeInput({
          action: 'input:move',
          value: 0,
          source: 'keyboard',
        }),
      { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
    );
    assert.equal(control().deferred, 1);
    assert.throws(
      () =>
        registry.queueRuntimeInput({
          action: 'input:move',
          value: 1,
          source: 'keyboard',
        }),
      { code: 'NATIVE_INPUT_RELEASE_PENDING' },
    );
    record.deferredControl = control();
    const positions = [];
    for (let i = 0; i < 3; i++) {
      await registry.executeAsync('runtime.step_tick');
      positions.push(await position());
    }
    record.positions = positions;
    const audit = registry.snapshot().runtime.nativeInput!;
    record.finalAudit = audit;
    assert.equal(
      audit.accepted,
      audit.applied +
        audit.cancelled +
        audit.unconfirmed +
        audit.queued +
        audit.inFlight,
    );
    assert.equal(audit.queued, 0);
    assert.equal(audit.inFlight, 0);
    assert.equal(audit.queuePeak, 256);
    assert.equal(control().pending, 0);
    assert.equal(control().queued, 1);
    record.completedControl = control();
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 1,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    const freshPressed = await position();
    assert.equal(freshPressed, positions[2]! + 1);
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 0,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), freshPressed);
    const armBarrier = async () => {
      registry.queueRuntimeInput({
        action: 'input:move',
        value: 1,
        source: 'keyboard',
      });
      await registry.executeAsync('runtime.step_tick');
      for (let i = 0; i < 256; i++)
        registry.queueRuntimeInput({ action: 'input:move', value: 1 });
      assert.throws(
        () =>
          registry.queueRuntimeInput({
            action: 'input:move',
            value: 0,
            source: 'keyboard',
          }),
        { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
      );
    };
    await armBarrier();
    const initial = registry.snapshot().runtime;
    const batchX = await position();
    await registry.executeAsync('runtime.advance_ticks', {
      sessionId: initial.sessionId,
      generation: initial.generation,
      expectedTick: initial.tick,
      ticks: 8,
    });
    assert.equal(registry.snapshot().runtime.tick, initial.tick + 8);
    assert.equal(await position(), batchX + 1);
    record.batch = {
      firstTick: initial.tick,
      finalTick: registry.snapshot().runtime.tick,
      beforeX: batchX,
      afterX: await position(),
      control: control(),
    };
    await armBarrier();
    const cancellations = control().cancelled;
    await registry.executeAsync('runtime.stop');
    assert.equal(control().pending, 0);
    assert.equal(control().cancelled, cancellations + 1);
    record.stoppedControl = control();
    await registry.executeAsync('runtime.start', {
      ticks: 1,
      continuous: false,
    });
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 0);
    assert.equal(control().pending, 0);
    assert.equal(control().deferred, 0);
    record.restartedControl = control();
    record.status =
      positions[1] === positions[0] && positions[2] === positions[1]
        ? 'RELEASE_STATE_PASS'
        : 'FAIL_HELD_INPUT';
  } catch (error) {
    record.status = 'ERROR';
    record.error = String(error);
  } finally {
    await registry.executeAsync('runtime.stop');
    registry.dispose();
  }
}
const after = fingerprint();
const changed = Object.keys(hashes).filter((p) => hashes[p] !== after[p]);
const status = changed.length
  ? 'INVALID_REVISION'
  : runs.every((r) => r.status === 'RELEASE_STATE_PASS')
    ? 'RELEASE_STATE_PASS'
    : 'FAIL';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status,
      qualification: 'NOT_RUN',
      scope:
        'Three real native Studio sessions; held-input state regression only, not complete frozen-contract acceptance',
      hashes,
      changed,
      runs,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  JSON.stringify({
    status,
    output,
    runs: runs.map((r) => ({
      repetition: r.repetition,
      status: r.status,
      positions: r.positions,
      releaseError: r.releaseError,
      error: r.error,
    })),
  }),
);
if (status !== 'RELEASE_STATE_PASS') process.exitCode = 1;
