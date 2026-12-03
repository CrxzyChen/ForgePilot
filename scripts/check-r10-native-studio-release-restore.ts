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

const base = resolve('artifacts/r10-native-studio-release-restore-v1');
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
  name: 'Release through load',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-project'), project.root, {
  recursive: true,
});
const path = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(path, 'utf8'));
manifest.persistence = 'native-persistence-mailbox/1';
manifest.input_actions['input:load'] = 'number';
writeFileSync(path, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'input/actions.json'),
  JSON.stringify({
    schemaVersion: '1.0.0',
    actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
  }),
);
writeFileSync(
  join(project.root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});
if(ctx.tick===1){if(ctx.takePersistenceResult(ctx.getState().save)?.outcome.status!=='saved')throw Error('Missing save outcome');ctx.setState({ready:true});}
if(ctx.tick>1&&ctx.readInput('input:load')===1)ctx.requestLoad('campaign');
ctx.writeField('fixture:actor','instance:position','/x',ctx.readField('fixture:actor','instance:position','/x')+(ctx.readInput('input:move')??0));}};`,
);
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const files = [
  ...nativeRuntimeEvidenceSources(),
  'studio/workspace/studio-command-registry.ts',
  'studio/workspace/workspace-types.ts',
  'scripts/check-r10-native-studio-release-restore.ts',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-RESTORE-v1.json',
  'docs/testing/R10-NATIVE-STUDIO-RELEASE-CONTROL-v2.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/runtime.json',
    'input/actions.json',
    'scripts/movement.ts',
    'scenes/main.game.json',
    'capabilities/components.json',
  ].map((p) => join(project.root, p)),
];
const fingerprint = () =>
  Object.fromEntries([...new Set(files)].map((p) => [p, hash(p)]));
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
  const trace = async () =>
    (
      await registry.executeAsync('runtime.read_trace', {
        components: [
          { object: 'fixture:actor', component: 'instance:position' },
        ],
      })
    ).data as {
      inputAudit: ReturnType<NativeStudioInputAudit['report']>;
      restoreInputs: {
        synchronized: Array<{ action: string; value: unknown }>;
      };
      observation: {
        components: Array<{ component: { value: { x: number } } }>;
      };
    };
  const position = async () =>
    (await trace()).observation.components[0]!.component.value.x;
  try {
    await registry.executeAsync('runtime.start', {
      ticks: 2,
      continuous: false,
    });
    const save = join(project.root, '.aigame/local/player-saves/campaign.json');
    const savedHash = hash(save);
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 1,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 1);
    for (let i = 0; i < 255; i++)
      registry.queueRuntimeInput({ action: 'input:move', value: 1 });
    registry.queueRuntimeInput({ action: 'input:load', value: 1 });
    assert.throws(
      () =>
        registry.queueRuntimeInput({
          action: 'input:move',
          value: 0,
          source: 'keyboard',
        }),
      { code: 'NATIVE_INPUT_QUEUE_LIMIT' },
    );
    const old = registry.snapshot().runtime;
    assert.equal(old.nativeReleaseControl!.pending, 1);
    await registry.executeAsync('runtime.advance_ticks', {
      sessionId: old.sessionId,
      generation: old.generation,
      expectedTick: old.tick,
      ticks: 8,
    });
    const loaded = registry.snapshot().runtime;
    assert.notEqual(loaded.sessionId, old.sessionId);
    assert.notEqual(loaded.generation, old.generation);
    assert.equal(loaded.tick, 1);
    assert.equal(loaded.status, 'paused');
    assert.equal(await position(), 0);
    assert.equal(loaded.nativeReleaseControl!.pending, 0);
    assert.equal(loaded.nativeReleaseControl!.cancelled, 1);
    const restored = await trace();
    assert.equal(
      restored.restoreInputs.synchronized.find((i) => i.action === 'input:move')
        ?.value,
      0,
    );
    assert.equal(loaded.nativeInput!.queued, 1);
    assert.throws(
      () =>
        registry.queueRuntimeInput(
          { action: 'input:move', value: 1, source: 'keyboard' },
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
      loaded.nativeInput,
    );
    for (let i = 0; i < 2; i++) {
      await registry.executeAsync('runtime.step_tick');
      assert.equal(await position(), 0);
    }
    assert.equal(hash(save), savedHash);
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 1,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 1);
    registry.queueRuntimeInput({
      action: 'input:move',
      value: 0,
      source: 'keyboard',
    });
    await registry.executeAsync('runtime.step_tick');
    assert.equal(await position(), 1);
    const audit = (await trace()).inputAudit;
    assert.equal(
      audit.accepted,
      audit.applied +
        audit.cancelled +
        audit.unconfirmed +
        audit.queued +
        audit.inFlight,
    );
    assert.equal(audit.queuePeak, 256);
    assert.equal(audit.queued, 0);
    assert.equal(audit.inFlight, 0);
    Object.assign(record, {
      status: 'PASS',
      oldSession: old.sessionId,
      newSession: loaded.sessionId,
      oldTick: old.tick,
      loadedTick: loaded.tick,
      loadedControl: loaded.nativeReleaseControl,
      synchronized: restored.restoreInputs.synchronized,
      savedHash,
      finalSaveHash: hash(save),
      audit,
    });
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
