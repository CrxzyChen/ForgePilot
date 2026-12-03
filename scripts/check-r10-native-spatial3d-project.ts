import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { componentRuntimeSupport } from '../studio/capabilities/runtime-support.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';

const base = resolve('artifacts/r10-native-spatial3d-project-v3');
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
  version: 'game-project/7',
  builtin_components: ['core:transform3d', 'spatial:bounds3d'],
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
  space: '3d',
  objects: ['root', 'child', 'grandchild', 'static'].map((name, i) => ({
    id: `spatial:${name}`,
    name,
    parentId: i === 1 ? 'spatial:root' : i === 2 ? 'spatial:child' : null,
    enabled: true,
    visible: true,
    locked: false,
    order: i,
    components: [
      {
        id: 'instance:t',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: 0, y: 0, z: i * 5 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      },
      {
        id: 'instance:s',
        type: 'spatial:bounds3d',
        enabled: true,
        data: {
          min: { x: -1, y: -1, z: -1 },
          max: { x: 1, y: 1, z: 1 },
          layers: 1,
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
 if(before.snapshotTick!==ctx.tick||before.hits.length!==4||'work' in before)throw Error('snapshot contract');
 ctx.writeField('spatial:root','instance:t','/position/z',20+ctx.tick);
 if(ctx.tick===0&&JSON.stringify(before.hits.map(h=>h.distance))!=='[0,4,14,14]')throw Error('3D oracle');
 const after=ctx.querySpatialSnapshot(request);
 for(let i=0;i<4;i++)if(before.hits[i].object!==after.hits[i].object||before.hits[i].distance!==after.hits[i].distance)throw Error('early spatial update');
 ctx.setState({tick:before.snapshotTick,objects:before.hits.map(h=>h.object),distances:before.hits.map(h=>h.distance)});
}});`,
);
const files = [
  'scripts/check-r10-native-spatial3d-project.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/presentation/native-transform3d-projection.ts',
  'studio/compiler/native-project-contract.ts',
  'studio/compiler/native-runtime-selection.ts',
  'studio/capabilities/capability-registry.ts',
  'schemas/component-runtime-support.schema.json',
  'schemas/game-sdk-description.schema.json',
  'Cargo.lock',
  'package-lock.json',
  'studio/capabilities/game-sdk-description.ts',
  'studio/capabilities/runtime-support.ts',
  'sdk/game-sdk/game-sdk.d.ts',
  'crates/engine-runtime/src/admission/mod.rs',
  'crates/engine-runtime/src/bin/game-runtime.rs',
  'docs/testing/R10-NATIVE-SPATIAL3D-PROJECT-v3.json',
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
  'bounds3d-snapshot/1',
);
const operation = describeRuntimeSdk(project.root).operations.find(
  (o) => o.name === 'ctx.querySpatialSnapshot',
);
assert.equal(operation?.state, 'available');
assert.equal(operation?.minManifest, 6);
assert.equal(
  componentRuntimeSupport(project.root)('spatial:bounds3d', true).scope,
  'data-and-spatial-3d',
);
const session = await NativeProjectSession.open(project.root, binary, {
  observe: true,
  render: false,
});
let restored: NativeProjectSession | undefined;
try {
  assert.equal(session.renderDiagnostic, undefined);
  const initial = session.objectPresentation('spatial:grandchild')!;
  assert.deepEqual(initial.matrix3d, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 15]);
  initial.matrix3d![11] = 999;
  assert.equal(
    session.objectPresentation('spatial:grandchild')!.matrix3d![11],
    15,
  );
  const first = await session.advance([[], []]);
  assert.equal(first.failure, null);
  assert.equal(
    session.objectPresentation('spatial:grandchild')!.matrix3d![11],
    36,
  );
  assert.equal(session.objectPresentation('spatial:static')!.matrix3d![11], 15);
  const checkpoint = (await session.checkpoint()) as { version: number };
  assert.equal(checkpoint.version, 7);
  restored = await NativeProjectSession.open(project.root, binary, {
    observe: true,
    render: false,
  });
  assert.notEqual(session.pid, restored.pid);
  await restored.restore(checkpoint);
  assert.deepEqual(
    restored.objectPresentation('spatial:grandchild'),
    session.objectPresentation('spatial:grandchild'),
  );
  const a = await session.advance([[], []]);
  const b = await restored.advance([[], []]);
  assert.equal(a.failure, null);
  assert.equal(b.failure, null);
  assert.deepEqual(a.ticks, b.ticks);
  const stable = await session.checkpoint();
  assert.deepEqual(await restored.checkpoint(), stable);
  const program = prepareNativeProjectDefinition(project.root).command;
  assert.equal(program.spatial, 'bounds3d-snapshot/1');
  writeFileSync(join(output, 'compiled-program.json'), JSON.stringify(program));
  const packageResult = prepareNativePlayerPackage(
    project.root,
    { id: 'spatial:project', name: 'Spatial', version: '1.0.0' },
    'scenes/main.game.json',
    'test',
  );
  assert.equal(
    packageResult.payload.runtime.native.program.spatial,
    'bounds3d-snapshot/1',
  );
  const visual = await NativeProjectSession.open(project.root, binary, {
    observe: true,
    render: true,
  });
  try {
    assert.equal(visual.renderDiagnostic, undefined);
    assert.equal(visual.renderSnapshot(1, 0)!.payload.drawables.length, 0);
  } finally {
    await visual.close();
  }
  const scene = JSON.parse(
    readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
  );
  for (const invalid of [
    { min: { x: 2, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 }, layers: 1 },
    {
      min: { x: -1, y: -1, z: -1 },
      max: { x: 1, y: 1, z: 1 },
      layers: 4294967296,
    },
  ]) {
    const bad = structuredClone(scene);
    bad.objects[0].components[1].data = invalid;
    put('scenes/main.game.json', bad);
    await assert.rejects(
      NativeProjectSession.open(project.root, binary, {
        observe: true,
        render: false,
      }),
      { code: 'SDK_SPATIAL_INVALID' },
    );
  }
  put('scenes/main.game.json', scene);
  for (let repeat = 0; repeat < 2; repeat++) {
    const fresh = await NativeProjectSession.open(project.root, binary, {
      observe: true,
      render: false,
    });
    try {
      await fresh.restore(checkpoint);
      const run = await fresh.advance([[], []]);
      assert.deepEqual(run.ticks, a.ticks);
      assert.deepEqual(await fresh.checkpoint(), stable);
      assert.deepEqual(
        fresh.objectPresentation('spatial:grandchild'),
        session.objectPresentation('spatial:grandchild'),
      );
    } finally {
      await fresh.close();
    }
  }
  manifest.version = 'game-project/6';
  put('scripts/runtime.json', manifest);
  assert.equal(
    componentRuntimeSupport(project.root)('spatial:bounds3d', true).state,
    'invalid-configuration',
  );
  assert.throws(() => prepareNativeProjectDefinition(project.root), {
    code: 'NATIVE_BUILTIN_UNSUPPORTED',
  });
  manifest.builtin_components = [];
  put('scripts/runtime.json', manifest);
  await assert.rejects(session.restore(stable), {
    code: 'SDK_SPATIAL_MODEL_CONFLICT',
  });
  assert.deepEqual(await session.checkpoint(), stable);
  manifest.builtin_components = ['core:transform3d', 'spatial:bounds3d'];
  manifest.version = 'game-project/999';
  put('scripts/runtime.json', manifest);
  assert.throws(() => prepareNativeProjectDefinition(project.root), {
    code: 'NATIVE_PROJECT_VERSION',
  });
  manifest.version = 'game-project/7';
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
          'Explicit /7 process session, generated typed SDK, 3D bounds and three restored processes; no standalone Player or 3D presentation run',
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
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        hashes,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
} finally {
  await restored?.close();
  await session.close();
}
