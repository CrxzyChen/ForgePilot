import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
import type { NativePersistentAdvance } from '../studio/contracts/session-data.ts';
import type { RuntimeSessionSummary } from '../studio/workspace/workspace-types.ts';

const base = resolve('artifacts/r10-native-sdk-scene-dispatch-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'SDK scene dispatch',
  preset: 'empty-2d',
  initializeGit: false,
});
const root = project.root;
cpSync(resolve('fixtures/r10/native-render-2d'), root, { recursive: true });
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.persistence = 'native-persistence-mailbox/2';
manifest.input_actions['input:restore'] = 'number';
writeFileSync(join(root, 'scripts/runtime.json'), JSON.stringify(manifest));
const targetScene = JSON.parse(
  readFileSync(join(root, manifest.scene), 'utf8'),
);
targetScene.id = 'fixture:second';
targetScene.name = 'Second';
targetScene.objects[1].components[0].data.position.x = 100;
writeFileSync(
  join(root, 'scenes/second.game.json'),
  JSON.stringify(targetScene),
);
const target = {
  ...manifest,
  scene: 'scenes/second.game.json',
  seed: 123,
  input_actions: { 'input:move': 'number', 'input:target': 'number' },
  modules: [{ id: 'fixture:movement', source: 'scripts/second.ts' }],
};
writeFileSync(join(root, 'scripts/second.json'), JSON.stringify(target));
const bad = structuredClone(targetScene);
bad.objects[1].components[0].data.position.x = 'invalid-number';
writeFileSync(join(root, 'scenes/bad.game.json'), JSON.stringify(bad));
writeFileSync(
  join(root, 'scripts/bad.json'),
  JSON.stringify({ ...target, scene: 'scenes/bad.game.json' }),
);
writeFileSync(
  join(root, 'scripts/scenes.json'),
  JSON.stringify({
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:second': { manifest: 'scripts/second.json' },
      'fixture:bad': { manifest: 'scripts/bad.json' },
    },
  }),
);
writeFileSync(
  join(root, 'input/actions.json'),
  JSON.stringify({
    schemaVersion: '1.0.0',
    actions: [{ id: 'input:move', bindings: ['ArrowRight'] }],
  }),
);
writeFileSync(
  join(root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){
 if(ctx.tick===0){if(ctx.readInput('input:restore')===1)ctx.requestLoad('before');
 else ctx.setState({id:ctx.requestScene('fixture:unknown')});}
 if(ctx.tick===1){const result=ctx.takePersistenceResult(ctx.getState().id);
 if(result?.outcome.code!=='NATIVE_SCENE_UNKNOWN')throw Error('missing unknown scene result');
 ctx.setState({id:ctx.requestScene('fixture:bad')});}
 if(ctx.tick===2){const result=ctx.takePersistenceResult(ctx.getState().id);
 if(result?.outcome.status!=='failed')throw Error('invalid target accepted');ctx.setState(result);
 ctx.requestSave('before');ctx.requestScene('fixture:second');ctx.requestSave('after');}
}};`,
);
writeFileSync(
  join(root, 'scripts/second.ts'),
  `export const movement={onFixedUpdate(ctx){
 ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+(ctx.readInput('input:move')??0));
}};`,
);
const failureRoot = join(output, 'failed-project');
cpSync(root, failureRoot, { recursive: true });
writeFileSync(
  join(failureRoot, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){ctx.requestSave('never');ctx.requestScene('fixture:second');throw Error('abort');}};`,
);
const plainRoot = join(output, 'plain-project');
cpSync(root, plainRoot, { recursive: true });
const plainTarget = { ...target } as Record<string, unknown>;
delete plainTarget.persistence;
writeFileSync(
  join(plainRoot, 'scripts/second.json'),
  JSON.stringify(plainTarget),
);
const paths = [
  'scripts/check-r10-native-sdk-scene-dispatch.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-persistence-input.ts',
  'studio/runtime-host/native-persistence-checkpoint.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/workspace/runtime-control-service.ts',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'crates/engine-runtime/src/native_session.rs',
  'docs/testing/R10-NATIVE-SDK-SCENE-DISPATCH-v1.json',
  'target/debug/game-runtime.exe',
  ...[
    'scripts/runtime.json',
    'scripts/scenes.json',
    'scripts/second.json',
    'scripts/bad.json',
    'scripts/movement.ts',
    'scripts/second.ts',
    'scenes/main.game.json',
    'scenes/second.game.json',
    'scenes/bad.game.json',
    'capabilities/native-components.json',
    'input/actions.json',
  ].map((p) => join(root, p)),
  join(failureRoot, 'scripts/movement.ts'),
  join(plainRoot, 'scripts/second.json'),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const hosts: NativeSessionHost[] = [];
const persistence = {
  root: join(output, 'saves'),
  gameId: 'fixture:scene-dispatch',
};
const store = new PlayerSaveStore(persistence.root, persistence.gameId);
const open = async (projectRoot = root) => {
  const h = await NativeSessionHost.open(
    projectRoot,
    resolve('target/debug/game-runtime.exe'),
    {
      render: true,
      componentObservation: 'presentation-components/1',
      persistence,
    },
  );
  hosts.push(h);
  return h;
};
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const guards = (s: RuntimeSessionSummary) => ({
  sessionId: s.sessionId,
  generation: s.generation,
  expectedTick: s.tick,
});
const records: Record<string, unknown> = {};
try {
  const host = await open();
  const original = host.identity!;
  const pending = host.advancePersistent(Array.from({ length: 5 }, () => []));
  const queued = host.advancePersistent([
    [{ action: 'input:move', phase: 'value', value: 99 }],
  ]);
  const switched = await pending;
  const cancelled = await queued;
  records.switched = switched;
  records.queued = cancelled;
  assert.equal(switched.status, 'replaced');
  assert.equal(switched.committedFrames, 3);
  assert.equal(switched.cancelledFrames.length, 2);
  assert.deepEqual(
    switched.persistence.map((r) => r.status),
    ['failed', 'failed', 'saved', 'switched', 'failed'],
  );
  assert.equal(switched.persistence[0]!.code, 'NATIVE_SCENE_UNKNOWN');
  assert.equal(switched.persistence.at(-1)!.code, 'NATIVE_SAVE_SCENE_REPLACED');
  assert.equal(cancelled.cancelledFrames.length, 1);
  assert.equal(cancelled.committedFrames, 0);
  assert.equal(host.tick, 0);
  assert.equal(host.scenePath, 'scenes/second.game.json');
  assert.equal(host.selectedSceneId, 'fixture:second');
  assert.equal(host.seed, 123);
  assert.equal(host.inputType('input:restore'), undefined);
  assert.equal(host.inputType('input:target'), 'number');
  assert.notEqual(host.identity!.session, original.session);
  assert.equal(store.read('before').status, 'loaded');
  assert.equal(store.read('after').status, 'missing');
  assert.deepEqual(
    host
      .renderSnapshot(1, 1)!
      .payload.drawables.find((d) => d.objectId === 'fixture:actor')
      ?.transform2d?.position,
    [100, 0],
  );
  const restored = await open();
  const loaded = await restored.advancePersistent([
    [{ action: 'input:restore', phase: 'value', value: 1 }],
    [],
  ]);
  assert.equal(loaded.status, 'replaced');
  assert.equal(restored.scenePath, 'scenes/main.game.json');
  assert.equal(restored.tick, 3);
  const checkpoint = (await restored.checkpoint()) as {
    state: {
      persistence: {
        requests: Array<{
          operation: string;
          outcome: { status: string; code?: string };
        }>;
      };
    };
  };
  assert(
    checkpoint.state.persistence.requests
      .filter((r) => r.operation === 'scene')
      .every((r) => r.outcome.code === 'NATIVE_SAVE_RESTORE_CANCELLED'),
  );
  assert(
    checkpoint.state.persistence.requests.every((r) => r.outcome !== null),
  );
  await restored.advancePersistent([[]]);
  assert.equal(restored.scenePath, 'scenes/main.game.json');
  assert.equal(store.read('after').status, 'missing');
  records.restored = { loaded, checkpoint };
  const failing = await open(failureRoot);
  const failed = await failing.advancePersistent([[], [], []]);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.committedFrames, 0);
  assert.equal(failed.persistence.length, 0);
  assert.equal(failing.tick, 0);
  assert.equal(store.read('never').status, 'missing');
  records.failed = failed;
  const plain = await open(plainRoot);
  const plainSwitch = await plain.advancePersistent([[], [], []]);
  assert.equal(plainSwitch.status, 'replaced');
  assert.equal(plain.persistenceEnabled, false);
  await plain.advanceSummary([
    [{ action: 'input:move', phase: 'value', value: 4 }],
  ]);
  assert.deepEqual(
    plain
      .renderSnapshot(1, 1)!
      .payload.drawables.find((d) => d.objectId === 'fixture:actor')
      ?.transform2d?.position,
    [104, 0],
  );
  records.plainTarget = {
    plainSwitch,
    presentation: plain.renderSnapshot(1, 1),
  };
  await registry.executeAsync('runtime.start', { ticks: 1, continuous: false });
  const initial = registry.snapshot().runtime;
  registry.queueRuntimeInput({
    action: 'input:move',
    value: 3,
    source: 'keyboard',
  });
  registry.queueRuntimeInput({
    action: 'input:move',
    value: 99,
    source: 'automation',
    tick: 5,
  });
  await registry.executeAsync('runtime.advance_ticks', {
    ...guards(initial),
    ticks: 3,
  });
  const active = registry.snapshot().runtime;
  assert.equal(active.status, 'paused');
  assert.equal(active.tick, 0);
  assert.equal(active.generation, initial.generation! + 1);
  assert.equal(active.activeScene, 'scenes/second.game.json');
  assert.equal(active.seed, 123);
  assert.notEqual(active.sessionId, initial.sessionId);
  const trace = (await registry.executeAsync('runtime.read_trace')).data as {
    persistence: NativePersistentAdvance;
    pendingInputs: number;
    restoreInputs: { cancelled: unknown[] };
  };
  assert.equal(trace.persistence.cancelledFrames.length, 1);
  assert.equal(trace.pendingInputs, 1);
  assert.equal(trace.restoreInputs.cancelled.length, 1);
  await assert.rejects(
    registry.executeAsync('runtime.advance_ticks', {
      ...guards(initial),
      ticks: 1,
    }),
    { code: 'RUNTIME_CHECKPOINT_CONFLICT' },
  );
  registry.queueRuntimeInput({
    action: 'input:target',
    value: 4,
    source: 'automation',
  });
  assert.throws(
    () => registry.queueRuntimeInput({ action: 'input:restore', value: 1 }),
    { code: 'NATIVE_INPUT_DECLARATION' },
  );
  await registry.executeAsync('runtime.advance_ticks', {
    ...guards(active),
    ticks: 1,
  });
  assert.deepEqual(
    registry
      .snapshot()
      .runtime.renderSnapshot!.payload.drawables.find(
        (d) => d.objectId === 'fixture:actor',
      )?.transform2d?.position,
    [103, 0],
  );
  await registry.executeAsync('runtime.restart', {
    ticks: 1,
    continuous: false,
  });
  assert.equal(
    registry.snapshot().runtime.activeScene,
    'scenes/second.game.json',
  );
  records.studio = {
    initial,
    active,
    trace,
    restarted: registry.snapshot().runtime,
  };
  await registry.executeAsync('runtime.stop');
  const hashesVerified = paths.every((p) => hash(p) === hashes[p]);
  assert(hashesVerified);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        hashesVerified,
        records,
      },
      null,
      2,
    ),
  );
  console.log('PASS automatic SDK scene dispatch', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      { status: 'FAIL', error: String(error), hashes, records },
      null,
      2,
    ),
  );
  throw error;
} finally {
  registry.dispose();
  await Promise.all(hosts.map((h) => h.close()));
  await NativeSessionHost.shutdownIdleWorkers();
}
