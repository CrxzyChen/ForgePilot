import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { validNativeSdkSpatialDiagnostic } from '../studio/runtime-host/native-sdk-spatial-work.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-sdk-spatial-restore-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: 'test',
});
const fixtures = [];
for (const kind of ['ordinary', 'physics2d', 'physics3d']) {
  const dimension = kind === 'physics3d' ? '3d' : '2d';
  const physical = kind !== 'ordinary';
  const project = manager.createProject({
    parentDirectory: output,
    directoryName: kind,
    name: kind,
    preset: 'empty-2d',
    initializeGit: false,
  });
  const put = (p, v) => writeFileSync(join(project.root, p), JSON.stringify(v));
  const axes = dimension === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
  const vector = (x, other = x) =>
    Object.fromEntries(axes.map((a) => [a, a === 'x' ? x : other]));
  const manifest = JSON.parse(
    readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
  );
  Object.assign(manifest, {
    version: dimension === '2d' ? 'game-project/6' : 'game-project/7',
    persistence: 'native-persistence-mailbox/2',
    prefabs: [],
    input_actions: { 'input:control': 'number' },
    builtin_components: physical
      ? [
          `core:transform${dimension}`,
          `physics:collider${dimension}`,
          `physics:rigidbody${dimension}`,
        ]
      : [],
    modules: [{ id: 'fixture:module', source: 'scripts/work.ts' }],
    systems: [
      {
        id: 'fixture:work',
        module: 'fixture:module',
        export: 'work',
        writable: [],
        object_namespace: 'fixture',
      },
    ],
    ...(physical
      ? {
          physics: {
            version: 'native-scene-physics/1',
            dimension,
            gravity: axes.map(() => 0),
            capacity: 8,
            layers: [{ name: 'solid', collidesWith: ['solid'] }],
          },
        }
      : {}),
  });
  put('scripts/runtime.json', manifest);
  put('input/actions.json', { schemaVersion: '1.0.0', actions: [] });
  const component = (id, type, data) => ({ id, type, enabled: true, data });
  const scene = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'fixture:main',
    name: 'Main',
    space: dimension,
    objects: [
      {
        id: 'fixture:body',
        name: 'Body',
        enabled: true,
        parentId: null,
        order: 0,
        components: physical
          ? [
              component('instance:t', `core:transform${dimension}`, {
                position: vector(0.1, 0),
                rotation: dimension === '2d' ? 0 : vector(0),
                scale: vector(1),
              }),
              component('instance:c', `physics:collider${dimension}`, {
                shape: 'box',
                size: vector(1),
                offset: vector(0),
                isTrigger: false,
                layer: 'solid',
              }),
              component('instance:r', `physics:rigidbody${dimension}`, {
                bodyType: 'dynamic',
                velocity: vector(1, 0),
                gravityScale: 1,
                mass: 1,
                linearDamping: 0,
              }),
            ]
          : [],
      },
    ],
  };
  put('scenes/main.game.json', scene);
  put('scenes/second.game.json', { ...scene, id: 'fixture:second' });
  put('scripts/second.json', { ...manifest, scene: 'scenes/second.game.json' });
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: { 'fixture:second': { manifest: 'scripts/second.json' } },
  });
  writeFileSync(
    join(project.root, 'scripts/work.ts'),
    `export const work={onFixedUpdate(ctx){
    const query={kind:'nearest',point:[0,0,0],radius:10,limit:2};
    ctx.querySpatialSnapshot(query);
    try{ctx.querySpatialSnapshot({...query,limit:0});throw Error('invalid query accepted')}
    catch(e){if(e.code!=='SDK_SPATIAL_QUERY_LIMIT')throw e}
    const action=ctx.readInput('input:control');
    if(action===1)ctx.requestSave('campaign');
    if(action===2)ctx.requestLoad('campaign');
    if(action===3)ctx.requestScene('fixture:second');
    if(action===4)throw Error('failed spatial Tick');
  }};`,
  );
  fixtures.push({ kind, root: project.root, physical });
  manager.closeProject();
}
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'scripts/check-r10-native-sdk-spatial-restore.mjs',
    'docs/testing/R10-NATIVE-SDK-SPATIAL-RESTORE-v1.json',
    'studio/workspace/studio-command-registry.ts',
    ...['debug', 'release'].map((build) => `target/${build}/game-runtime.exe`),
    ...fixtures.flatMap(({ root }) =>
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
    ),
  ]),
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const rows = [];
let error;
try {
  for (const build of ['debug', 'release'])
    for (const fixture of fixtures)
      for (let repetition = 0; repetition < 3; repetition++) {
        const registry = new StudioCommandRegistry({
          projectRoot: fixture.root,
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
          worldRuntimePath: resolve(`target/${build}/game-runtime.exe`),
        });
        const record = {
          build,
          kind: fixture.kind,
          repetition,
          status: 'RUNNING',
          samples: [],
        };
        rows.push(record);
        const trace = async (stage) => {
          const value = await registry.executeNativeLive('runtime.read_trace', {
            components: fixture.physical
              ? [{ object: 'fixture:body', component: 'instance:t' }]
              : [],
          });
          assert(validNativeSdkSpatialDiagnostic(value.sdkSpatial));
          assert.equal(value.sdkSpatial.qualification, 'NOT_EVALUATED');
          record.samples.push({
            stage,
            spatial: value.sdkSpatial,
            sessionId: value.sessionId,
            tick: value.tick,
            persistence: value.persistence,
            components: value.observation?.components,
          });
          return value;
        };
        const observed = async (stage, count, tick, failed = false) => {
          const value = await trace(stage),
            diagnostic = value.sdkSpatial;
          assert.equal(diagnostic.status, 'OBSERVED');
          assert.equal(diagnostic.sample.session, value.sessionId);
          assert.equal(diagnostic.sample.sampledTick, tick);
          assert.equal(diagnostic.sample.failedTick, failed);
          assert.deepEqual(diagnostic.sample.counters, {
            version: 'native-sdk-spatial-counters/1',
            query_spatial_snapshot: count,
            overflowed: false,
          });
          return value;
        };
        const step = async (action, ticks = 1) => {
          registry.queueRuntimeInput({
            action: 'input:control',
            value: action,
            source: 'automation',
          });
          if (ticks === 1)
            await registry.executeNativeLive('runtime.step_tick');
          else {
            const state =
              await registry.executeNativeLive('runtime.read_state');
            await registry.executeNativeLive('runtime.advance_ticks', {
              sessionId: state.sessionId,
              generation: state.generation,
              expectedTick: state.tick,
              ticks,
            });
          }
        };
        try {
          await registry.executeNativeLive('runtime.run', {
            ticks: 2,
            continuous: false,
          });
          const initial = await observed('initial', 4, 2);
          await step(1);
          const saved = await observed('saved', 6, 3);
          assert.equal(saved.sessionId, initial.sessionId);
          assert(
            saved.persistence.persistence.some((r) => r.status === 'saved'),
          );
          const savePath = join(
            fixture.root,
            '.aigame/local/player-saves/campaign.json',
          );
          const save = JSON.parse(readFileSync(savePath, 'utf8'));
          record.saveHash = hash(savePath);
          record.saveVersion = save.dataVersion;
          assert.equal(save.dataVersion, fixture.physical ? 3 : 2);
          await step(0);
          const beforeLoad = await observed('before-load', 8, 4);
          await step(2, 8);
          const loaded = await trace('loaded');
          assert.equal(loaded.sdkSpatial.status, 'NOT_SAMPLED');
          assert.notEqual(loaded.sessionId, initial.sessionId);
          assert.equal(loaded.tick, 3);
          assert(
            loaded.persistence.persistence.some((r) => r.status === 'loaded'),
          );
          assert.equal(hash(savePath), record.saveHash);
          assert.deepEqual(
            loaded.observation.components,
            saved.observation.components,
          );
          await step(0);
          const continued = await observed('after-load', 2, 4);
          assert.equal(continued.sessionId, loaded.sessionId);
          assert.deepEqual(
            continued.observation.components,
            beforeLoad.observation.components,
          );
          await step(3, 8);
          const switched = await trace('switched');
          assert.equal(switched.sdkSpatial.status, 'NOT_SAMPLED');
          assert.notEqual(switched.sessionId, loaded.sessionId);
          assert.equal(switched.tick, 0);
          assert(
            switched.persistence.persistence.some(
              (r) => r.status === 'switched',
            ),
          );
          await step(0);
          await observed('after-switch', 2, 1);
          await step(4);
          const failed = await observed('failed', 4, 1, true);
          assert.equal(failed.sessionId, switched.sessionId);
          await registry.executeNativeLive('runtime.stop');
          assert.equal(
            (await trace('stopped')).sdkSpatial.status,
            'NO_SESSION',
          );
          record.status = 'PASS';
        } finally {
          await registry.executeNativeLive('runtime.stop').catch(() => {});
          registry.dispose();
        }
      }
  for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
} catch (cause) {
  error = cause.stack ?? String(cause);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
const status = error ? 'FAIL' : 'PASS';
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status, error, qualification: 'NOT_RUN', rows, hashes },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, rows: rows.length, error }));
if (error) process.exitCode = 1;
