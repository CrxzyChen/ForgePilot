import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';

const base = resolve('artifacts/r10-native-spatial-project-v1');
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
  name: 'Spatial snapshot',
  preset: 'empty-2d',
  initializeGit: false,
});
const binary = resolve('target/debug/game-runtime.exe');
const put = (path: string, value: unknown) =>
  writeFileSync(join(project.root, path), JSON.stringify(value));
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/6',
  prefabs: [],
  modules: [{ id: 'spatial:module', source: 'scripts/spatial.ts' }],
  systems: [
    {
      id: 'spatial:run',
      module: 'spatial:module',
      export: 'run',
      writable: [],
      object_namespace: 'spatial',
    },
  ],
});
put('scripts/runtime.json', manifest);
put('scenes/main.game.json', {
  schemaVersion: '2.0.0-alpha.1',
  id: 'spatial:scene/main',
  name: 'Main',
  space: '2d',
  objects: ['root', 'child', 'static'].map((name, i) => ({
    id: `spatial:${name}`,
    name,
    parentId: i === 1 ? 'spatial:root' : null,
    enabled: true,
    visible: true,
    locked: false,
    order: i,
    components: [
      {
        id: 'instance:t',
        type: 'core:transform2d',
        enabled: true,
        data: {
          position: { x: i * 5, y: 0 },
          rotation: 0,
          scale: { x: 1, y: 1 },
        },
      },
      {
        id: 'instance:s',
        type: 'render:shape2d',
        enabled: true,
        data: {
          shape: 'rectangle',
          size: { x: 2, y: 2 },
          color: '#ffffff',
          layer: 0,
        },
      },
    ],
  })),
});
writeFileSync(
  join(project.root, 'scripts/spatial.ts'),
  `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.querySpatialSnapshot)throw Error('missing spatial SDK');
 const request={kind:'nearest' as const,point:[0,0,0] as [number,number,number],radius:1000,limit:256};
 const before=ctx.querySpatialSnapshot(request);
 if(before.snapshotTick!==ctx.tick||before.hits.length!==3||'work' in before)throw Error('snapshot contract');
 ctx.writeField('spatial:root','instance:t','/position/x',20+ctx.tick);
 const after=ctx.querySpatialSnapshot(request);
 for(let i=0;i<3;i++)if(before.hits[i].object!==after.hits[i].object||before.hits[i].distance!==after.hits[i].distance)throw Error('early spatial update');
 ctx.setState({tick:before.snapshotTick,objects:before.hits.map(h=>h.object),distances:before.hits.map(h=>h.distance)});
}});`,
);
const files = [
  'scripts/check-r10-native-spatial-project.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/capabilities/game-sdk-description.ts',
  'studio/capabilities/runtime-support.ts',
  'sdk/game-sdk/game-sdk.d.ts',
  'crates/engine-runtime/src/admission/mod.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'docs/testing/R10-NATIVE-SPATIAL-PROJECT-v1.json',
  binary,
];
const hashes = Object.fromEntries(
  files.map((p) => [
    p,
    createHash('sha256').update(readFileSync(p)).digest('hex'),
  ]),
);
const typed = spawnSync(
  process.execPath,
  [
    resolve('node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--target',
    'es2022',
    '--module',
    'commonjs',
    join(project.root, 'scripts/game-sdk.d.ts'),
    join(project.root, 'scripts/spatial.ts'),
  ],
  { encoding: 'utf8', windowsHide: true },
);
assert.equal(typed.status, 0, typed.stdout + typed.stderr);
assert.equal(
  prepareNativeProjectDefinition(project.root).command.spatial,
  'shape2d-snapshot/2',
);
const operation = describeRuntimeSdk(project.root).operations.find(
  (o) => o.name === 'ctx.querySpatialSnapshot',
);
assert.equal(operation?.state, 'available');
assert.equal(operation?.minManifest, 6);
const session = await NativeProjectSession.open(project.root, binary, {
  observe: true,
  render: true,
});
let restored: NativeProjectSession | undefined;
try {
  assert.equal(session.renderDiagnostic, undefined);
  const first = await session.advance([[], []]);
  assert.equal(first.failure, null);
  const checkpoint = (await session.checkpoint()) as { version: number };
  assert.equal(checkpoint.version, 5);
  restored = await NativeProjectSession.open(project.root, binary, {
    observe: true,
    render: true,
  });
  assert.notEqual(session.pid, restored.pid);
  await restored.restore(checkpoint);
  const a = await session.advance([[], []]);
  const b = await restored.advance([[], []]);
  assert.equal(a.failure, null);
  assert.equal(b.failure, null);
  assert.deepEqual(a.ticks, b.ticks);
  const stable = await session.checkpoint();
  assert.deepEqual(await restored.checkpoint(), stable);
  const payload = prepareNativePlayerPackage(
    project.root,
    { id: 'spatial:project', name: 'Spatial', version: '1.0.0' },
    'scenes/main.game.json',
    'test',
  ).payload;
  assert.equal(payload.runtime.native.program.spatial, 'shape2d-snapshot/2');
  writeFileSync(join(output, 'player-payload.json'), JSON.stringify(payload));
  manifest.version = 'game-project/5';
  put('scripts/runtime.json', manifest);
  assert.equal(
    prepareNativeProjectDefinition(project.root).command.spatial,
    undefined,
  );
  assert.equal(
    describeRuntimeSdk(project.root).operations.find(
      (o) => o.name === 'ctx.querySpatialSnapshot',
    )?.state,
    'requires-manifest-upgrade',
  );
  await assert.rejects(
    session.restore(stable),
    (e: unknown) =>
      !!e &&
      typeof e === 'object' &&
      'code' in e &&
      e.code === 'SDK_SPATIAL_MODEL_CONFLICT',
  );
  assert.deepEqual(await session.checkpoint(), stable);
  manifest.version = 'game-project/999';
  put('scripts/runtime.json', manifest);
  assert.throws(() => prepareNativeProjectDefinition(project.root), {
    code: 'NATIVE_PROJECT_VERSION',
  });
  manifest.version = 'game-project/6';
  put('scripts/runtime.json', manifest);
  assert(
    files.every(
      (p) =>
        createHash('sha256').update(readFileSync(p)).digest('hex') ===
        hashes[p],
    ),
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Explicit /6 process session, generated typed SDK, render projection initialization and development payload; no standalone Player run',
        hashes,
        hashesVerified: true,
        first,
        continued: a,
      },
      null,
      2,
    ),
  );
  console.log('PASS native spatial project', output);
} finally {
  await restored?.close();
  await session.close();
}
