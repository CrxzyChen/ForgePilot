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
import type { NativeStudioInputAudit } from '../studio/runtime-host/native-studio-input-audit.ts';

const base = resolve('artifacts/r10-native-studio-release-multi-v2');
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
  name: 'Multiple physical releases',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const actions = Array.from(
  { length: 256 },
  (_, i) => `input:action-${String(i).padStart(3, '0')}`,
);
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.input_actions = Object.fromEntries(
  actions.map((action, i) => [action, i % 2 ? 'boolean' : 'number']),
);
writeFileSync(manifestPath, JSON.stringify(manifest));
const secondScene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
);
secondScene.id = 'fixture:second';
writeFileSync(
  join(project.root, 'scenes/second.game.json'),
  JSON.stringify(secondScene),
);
writeFileSync(
  join(project.root, 'scripts/second.json'),
  JSON.stringify({ ...manifest, scene: 'scenes/second.game.json' }),
);
writeFileSync(
  join(project.root, 'scripts/scenes.json'),
  JSON.stringify({
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:first': { manifest: 'scripts/runtime.json' },
      'fixture:second': { manifest: 'scripts/second.json' },
    },
  }),
);
writeFileSync(
  join(project.root, 'scripts/movement.ts'),
  `const actions=${JSON.stringify(actions)};export const movement={onFixedUpdate(ctx){let sum=0;for(const action of actions)sum+=Number(ctx.readInput(action)??0);ctx.writeField('fixture:actor','instance:position','/x',sum);}};`,
);
const files = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'studio/workspace/workspace-types.ts',
  'scripts/check-r10-native-studio-release-multi.ts',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-MULTI-v2.json',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-CONTROL-v1.json',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-CONTROL-v2.json',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-WORLD-v1.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/runtime.json',
    'scripts/second.json',
    'scripts/scenes.json',
    'scenes/second.game.json',
    'scripts/movement.ts',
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
  const record: Record<string, unknown> = { repetition, status: 'RUNNING' };
  runs.push(record);
  const registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  });
  const control = () => registry.snapshot().runtime.nativeReleaseControl!;
  const input = (
    action: string,
    value: number,
    source = 'keyboard',
    tick?: number,
  ) =>
    registry.queueRuntimeInput({
      action,
      value,
      source,
      ...(tick === undefined ? {} : { tick }),
    });
  const trace = async () =>
    (
      await registry.executeAsync('runtime.read_trace', {
        components: [
          { object: 'fixture:actor', component: 'instance:position' },
        ],
      })
    ).data as {
      inputAudit: ReturnType<NativeStudioInputAudit['report']>;
      observation: {
        components: Array<{ component: { value: { x: number } } }>;
      };
    };
  const position = async () =>
    (await trace()).observation.components[0]!.component.value.x;
  try {
    await registry.executeAsync('runtime.start', {
      ticks: 1,
      continuous: false,
    });
    for (const action of actions.slice(0, 256)) input(action, 1);
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 256);
    assert.throws(() => input('input:undeclared', 1), {
      code: 'NATIVE_INPUT_DECLARATION',
    });
    assert.equal(registry.snapshot().runtime.nativeInput!.accepted, 256);
    for (let i = 0; i < 256; i++) input(actions[0]!, 1, 'automation');
    assert.throws(() => input(actions[0]!, 0, 'automation'), {
      code: 'NATIVE_INPUT_QUEUE_LIMIT',
    });
    assert.throws(
      () => input(actions[0]!, 0, 'keyboard', registry.snapshot().runtime.tick),
      { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
    );
    assert.equal(control().pending, 0);
    for (let i = 255; i >= 0; i--) {
      const source = ['keyboard', 'pointer', 'gamepad'][i % 3]!;
      for (let duplicate = 0; duplicate < 2; duplicate++)
        assert.throws(() => input(actions[i]!, 0, source), {
          code: 'NATIVE_INPUT_QUEUE_LIMIT',
        });
    }
    assert.equal(control().pending, 256);
    assert.equal(control().deferred, 256);
    assert.throws(() => input(actions[0]!, 1), {
      code: 'NATIVE_INPUT_RELEASE_PENDING',
    });
    record.pending = control();
    record.beforeDrain = registry.snapshot().runtime.nativeInput;
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 256);
    const first = registry.snapshot().runtime;
    await registry.executeAsync('runtime.advance_ticks', {
      sessionId: first.sessionId,
      generation: first.generation,
      expectedTick: first.tick,
      ticks: 8,
    });
    assert.equal(registry.snapshot().runtime.tick, first.tick + 8);
    assert.equal(await position(), 0);
    const completed = await trace();
    const audit = completed.inputAudit;
    for (const key of ['accepted', 'submitted', 'applied'] as const)
      assert.equal(audit[key], 768);
    for (const key of [
      'cancelled',
      'unconfirmed',
      'queued',
      'inFlight',
    ] as const)
      assert.equal(audit[key], 0);
    assert.equal(audit.queuePeak, 256);
    const releases = audit.events.filter(
      (e) => e.stage === 'accepted' && e.sequence! > 512,
    );
    assert.deepEqual(
      releases.map((e) => e.action),
      actions.slice(0, 256),
    );
    assert(
      releases.every(
        (e) => e.tick === first.tick && (e.value === 0 || e.value === false),
      ),
    );
    assert.equal(control().pending, 0);
    assert.equal(control().queued, 256);
    record.completed = control();
    record.audit = audit;
    record.releaseTick = first.tick;
    record.finalTick = registry.snapshot().runtime.tick;
    input(actions[0]!, 1);
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 1);
    input(actions[0]!, 0);
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 0);
    for (const action of actions) input(action, 1);
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 256);
    for (let i = 0; i < 256; i++) input(actions[0]!, 1, 'automation');
    for (const action of actions)
      assert.throws(() => input(action, 0), {
        code: 'NATIVE_INPUT_QUEUE_LIMIT',
      });
    assert.equal(control().pending, 256);
    const old = registry.snapshot().runtime;
    await registry.executeAsync('runtime.switch_scene', {
      sceneId: 'fixture:second',
      sessionId: old.sessionId,
      generation: old.generation,
      expectedTick: old.tick,
    });
    const replaced = registry.snapshot().runtime;
    assert.notEqual(replaced.sessionId, old.sessionId);
    assert.notEqual(replaced.generation, old.generation);
    assert.equal(control().pending, 0);
    assert.equal(control().cancelled, 256);
    assert.equal(replaced.nativeInput!.queued, 256);
    assert.equal(replaced.nativeInput!.queuePeak, 256);
    assert.throws(
      () =>
        registry.queueRuntimeInput(
          { action: actions[0], value: 1, source: 'keyboard' },
          {
            projectRoot: project.root,
            sessionId: old.sessionId!,
            generation: old.generation!,
          },
        ),
      { code: 'WORKSPACE_RUNTIME_INPUT_STALE' },
    );
    assert.deepEqual(
      registry.snapshot().runtime.nativeInput,
      replaced.nativeInput,
    );
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 0);
    record.worldReplacement = {
      oldSession: old.sessionId,
      newSession: replaced.sessionId,
      oldGeneration: old.generation,
      newGeneration: replaced.generation,
      control: control(),
      audit: registry.snapshot().runtime.nativeInput,
    };
    record.status = 'PASS';
  } catch (error) {
    record.status = 'FAIL';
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
  : runs.every((r) => r.status === 'PASS')
    ? 'PASS'
    : 'FAIL';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status, qualification: 'NOT_RUN', hashes, changed, runs },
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
      error: r.error,
    })),
  }),
);
if (status !== 'PASS') process.exitCode = 1;
