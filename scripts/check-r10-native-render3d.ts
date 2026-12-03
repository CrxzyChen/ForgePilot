import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { native3dComponents } from '../studio/resource-validation/native-render3d.ts';
import { componentRuntimeSupport } from '../studio/capabilities/runtime-support.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const glbMode = process.argv.includes('--glb');
const deviceLossMode = process.argv.includes('--device-loss');
const resourceMode = glbMode || process.argv.includes('--resources');
const mixedMode = process.argv.includes('--mixed');
const defaultTemplate = process.argv.includes('--default-template');
assert(
  !defaultTemplate || (!resourceMode && !deviceLossMode),
  'Default-template fixture uses the frozen primitive scene.',
);
const base = resolve(
  mixedMode
    ? resourceMode
      ? 'artifacts/r10-native-mixed-mesh-v1'
      : 'artifacts/r10-native-mixed-project-v1'
    : defaultTemplate
      ? 'artifacts/r10-native-default-render3d-v1'
      : resourceMode
        ? 'artifacts/r10-native-mesh-v1'
        : 'artifacts/r10-native-render3d-v1',
);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const created = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Native 3D render',
  preset: defaultTemplate ? (mixedMode ? 'empty' : 'empty-3d') : 'empty-2d',
  initializeGit: false,
});
const { root } = created;
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const project = read('project.aigame.json');
if (defaultTemplate) {
  assert(project.capabilities.includes('3d'));
  assert(
    created.manifest.templates.some(
      (t) => t.id === (mixedMode ? 'core:runtime-mixed' : 'core:runtime-3d'),
    ),
  );
} else {
  project.capabilities.push('3d');
  put('project.aigame.json', project);
}
const manifest = read('scripts/runtime.json');
const initialManifest = structuredClone(manifest);
if (defaultTemplate)
  assert.equal(
    manifest.version,
    mixedMode ? 'game-project/8' : 'game-project/7',
  );
Object.assign(manifest, {
  ...(!defaultTemplate
    ? {
        version: mixedMode ? 'game-project/8' : 'game-project/7',
        prefabs: [],
        builtin_components: [
          ...(mixedMode
            ? ['core:transform2d', 'render:shape2d', 'render:camera2d']
            : []),
          'core:transform3d',
          'render:camera3d',
          'render:mesh3d',
          'render:material',
        ],
      }
    : {}),
  modules: [{ id: 'fixture:module', source: 'scripts/render.ts' }],
  systems: [
    {
      id: 'fixture:system',
      module: 'fixture:module',
      export: 'run',
      writable: [],
      object_namespace: 'fixture',
    },
  ],
});
put('scripts/runtime.json', manifest);
const objects: SceneDocument['objects'] = [
  'root',
  'child',
  'leaf',
  'static',
  'camera',
].map((name, i) => ({
  id: `fixture:${name}`,
  name,
  parentId: i === 1 ? 'fixture:root' : i === 2 ? 'fixture:child' : null,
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
        position: {
          x: i === 0 ? -1 : i === 2 ? 1 : i === 3 ? 2.5 : 0,
          y: 0,
          z: i === 4 ? 10 : 0,
        },
        rotation: { x: 0, y: i === 1 ? 30 : 0, z: i === 0 ? 20 : 0 },
        scale: { x: i === 0 ? -1.5 : 1, y: i === 1 ? 1.4 : 1, z: 1 },
      },
    },
    ...(i > 0 && i < 4
      ? [
          {
            id: 'instance:m',
            type: 'render:mesh3d',
            enabled: true,
            data: { primitive: 'cube', mesh: '', material: '' },
          },
          {
            id: 'instance:c',
            type: 'render:material',
            enabled: true,
            data: {
              color: ['', '#55bbff', '#ff8855', '#55ff88'][i],
              roughness: 0.7,
              texture: '',
            },
          },
        ]
      : []),
    ...(i === 4
      ? [
          {
            id: 'instance:camera',
            type: 'render:camera3d',
            enabled: true,
            data: {
              fieldOfView: 60,
              near: 0.1,
              far: 100,
              primary: true,
              clearColor: '#101820',
            },
          },
        ]
      : []),
  ],
}));
if (mixedMode) {
  for (const index of [0, 1, 4])
    objects[index]!.components.push({
      id: 'instance:t2',
      type: 'core:transform2d',
      enabled: true,
      data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
    });
  objects[1]!.components.push({
    id: 'instance:overlay',
    type: 'render:shape2d',
    enabled: true,
    data: {
      shape: 'rectangle',
      size: { x: 5, y: 0.6 },
      color: '#ff00ff',
      layer: -2000,
    },
  });
  objects[4]!.components.push({
    id: 'instance:camera2',
    type: 'render:camera2d',
    enabled: true,
    data: { primary: true, zoom: 1, clearColor: '#000000' },
  });
  const sdk = describeRuntimeSdk(root);
  assert.equal(sdk.state, 'selection-checked');
  const query = sdk.operations.find(
    (op) => op.name === 'ctx.querySpatialSnapshot',
  )!;
  assert.equal(query.state, 'available');
  assert(query.visibility.includes('space=2d|3d'));
}
if (resourceMode) {
  let bytes: string | Buffer =
    'v -0.5 -0.5 0\nv 0.5 -0.5 0\nv 0 0.5 0\nf 1 2 3\n';
  if (glbMode)
    bytes = exportModelGlb(
      JSON.stringify({
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
        modelId: 'model:fixture',
        name: 'Fixture',
        units: 'meters',
        coordinateSystem: 'right-handed-y-up',
        parameters: [],
        materials: [
          { id: 'material:plain', name: 'Plain', baseColor: [1, 1, 1, 1] },
        ],
        parts: [
          {
            id: 'part:box',
            name: 'Box',
            parentId: null,
            materialId: 'material:plain',
            geometry: { kind: 'box', size: [0.6, 1.3, 0.8] },
            transform: {
              translation: [0, 0, 0],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
          },
        ],
      }),
      {
        images: new Map(),
        inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      },
    ).bytes;
  const meshPath = glbMode ? 'assets/mesh.glb' : 'assets/mesh.obj';
  writeFileSync(join(root, meshPath), bytes);
  manifest.resource_catalog = 'assets/native-resources.json';
  put('scripts/runtime.json', manifest);
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/1',
    resources: [
      {
        id: 'fixture:mesh',
        kind: 'mesh',
        projectPath: meshPath,
        sourceHash: createHash('sha256').update(bytes).digest('hex'),
      },
    ],
  });
  for (const object of objects)
    for (const component of object.components)
      if (component.type === 'render:mesh3d')
        (component.data as Record<string, unknown>).mesh = 'fixture:mesh';
}
put('scenes/main.game.json', {
  schemaVersion: '2.0.0-alpha.1',
  id: 'fixture:scene',
  name: 'Main',
  space: mixedMode ? 'mixed' : '3d',
  objects,
});
writeFileSync(
  join(root, 'scripts/render.ts'),
  `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===1)ctx.writeField('fixture:root','instance:t','/position/x',-0.75);
 if(ctx.tick===2)ctx.writeField('fixture:static','instance:c','/roughness',0.25);
 if(ctx.tick===4)ctx.writeField('fixture:static','instance:c','/roughness',2);
 if(ctx.tick===5)ctx.writeField('fixture:static','instance:c','/roughness',0.25);
 if(ctx.tick===6)ctx.setComponentEnabled('fixture:leaf','instance:m',false);
 if(ctx.tick===7)ctx.setComponentEnabled('fixture:leaf','instance:m',true);
 if(ctx.tick===8){const o=ctx.readObject!('fixture:child');ctx.writeObjectState!('fixture:child',{...o.local,visible:false});}
 ${
   mixedMode
     ? `
 const q=ctx.querySpatialSnapshot!({kind:'nearest',point:[0,0,0],radius:1000,limit:256,space:'2d'});
 const space:'2d'|'3d'=q.space;if(space!=='2d')throw Error('query space');
 if(ctx.tick===9)ctx.writeField('fixture:root','instance:t2','/position/x',1);
 if(ctx.tick===10)ctx.destroy('fixture:child');
 `
     : ''
 }
 ctx.setState({tick:ctx.tick});
}});`,
);
const files = [
  ...nativeRuntimeEvidenceSources(),
  ...['templates', 'studio/project', 'studio/workspace'].flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .filter(
        (file): file is string =>
          typeof file === 'string' && /\.(ts|json|md)$/u.test(file),
      )
      .map((file) => join(dir, file)),
  ),
  'scripts/check-r10-native-render3d.ts',
  'schemas/game-sdk-description.schema.json',
  'docs/testing/R10-NATIVE-MIXED-PROJECT-v1.json',
  'studio/presentation/native-render3d.ts',
  'studio/presentation/native-render-projection.ts',
  'studio/compiler/native-runtime-selection.ts',
  'studio/workspace/player-build-service.ts',
  'studio/capabilities/runtime-support.ts',
  'studio/electron/renderer/webgl3d-renderer.ts',
  'crates/player/src/native_render3d.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/main.rs',
  'crates/player/src/resources/read.rs',
  'crates/player/src/resources/pool.rs',
  'crates/player/src/device_recovery.rs',
  'docs/testing/R10-DEVICE-RECOVERY-v1.json',
  'crates/player/src/static_mesh_gpu.rs',
  'crates/player/src/native_resources.rs',
  'studio/workspace/studio-game-build-service.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/compiler/native-resource-catalog.ts',
  'docs/testing/R10-NATIVE-RENDER3D-v1.json',
  ...(defaultTemplate ? ['docs/testing/R10-NATIVE-DEFAULT-3D-v1.json'] : []),
  'docs/testing/R10-NATIVE-MESH-v1.json',
  'target/debug/ai-game-player.exe',
  'target/debug/game-runtime.exe',
  join(root, 'scripts/render.ts'),
  join(root, 'scenes/main.game.json'),
  join(root, 'scripts/runtime.json'),
  join(root, 'project.aigame.json'),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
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
    join(root, 'scripts/game-sdk.d.ts'),
    join(root, 'scripts/render.ts'),
  ],
  { encoding: 'utf8', windowsHide: true },
);
assert.equal(typed.status, 0, typed.stdout + typed.stderr);
assert.equal(
  componentRuntimeSupport(root)('render:mesh3d', true).scope,
  'data-and-3d-presentation',
);
manifest.version = 'game-project/6';
put('scripts/runtime.json', manifest);
assert.throws(() => prepareNativeProjectDefinition(root), {
  code: mixedMode ? 'NATIVE_SCENE_SPACE' : 'NATIVE_BUILTIN_UNSUPPORTED',
});
manifest.version = mixedMode ? 'game-project/8' : 'game-project/7';
put('scripts/runtime.json', manifest);
if (mixedMode) {
  manifest.version = 'game-project/7';
  put('scripts/runtime.json', manifest);
  assert.throws(() => prepareNativeProjectDefinition(root), {
    code: 'NATIVE_SCENE_SPACE',
  });
  manifest.version = 'game-project/8';
  put('scripts/runtime.json', manifest);
  const scene = read('scenes/main.game.json');
  put('scenes/main.game.json', { ...scene, space: '3d' });
  assert.throws(() => prepareNativeProjectDefinition(root), {
    code: 'NATIVE_SCENE_SPACE',
  });
  put('scenes/main.game.json', scene);
}
for (const mutate of [
  (o: (typeof objects)[number]) => {
    (o.components[1]!.data as Record<string, unknown>).primitive = 'sphere';
  },
  (o: (typeof objects)[number]) => {
    (o.components[1]!.data as Record<string, unknown>).mesh = 'asset:mesh';
  },
  (o: (typeof objects)[number]) => {
    (o.components[2]!.data as Record<string, unknown>).texture = 'asset:image';
  },
]) {
  const bad = structuredClone(objects[1]!);
  mutate(bad);
  assert.throws(() => native3dComponents(bad));
}
for (const fields of [
  { fieldOfView: 0 },
  { fieldOfView: 180 },
  { fieldOfView: 1e-100 },
  { near: 1e-100 },
  { near: 1, far: 0.5 },
]) {
  const bad = structuredClone(objects[4]!);
  Object.assign(bad.components[1]!.data, fields);
  assert.throws(() => native3dComponents(bad));
}
const transparent = structuredClone(objects[1]!);
Object.assign(transparent.components[2]!.data, { color: '#ffffff80' });
assert.throws(() => native3dComponents(transparent));
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  assert.equal(session.renderDiagnostic, undefined);
  const initial = session.renderSnapshot(1, 0)!;
  assert.equal(initial.payload.drawables.length, mixedMode ? 4 : 3);
  if (mixedMode)
    assert.deepEqual(
      initial.payload.cameras.map((c) => c.space),
      ['3d', '2d'],
    );
  const counts = [session.renderWork.convertedObjects];
  for (let i = 0; i < 4; i++) {
    assert.equal((await session.advance([[]])).failure, null);
    counts.push(session.renderWork.convertedObjects);
    if (i === 0)
      assert.equal(session.renderSnapshot(1, 0)!.payload, initial.payload);
  }
  assert.deepEqual(
    counts.map((v, i) => (i ? v - counts[i - 1]! : 0)),
    [0, 0, 2, 1, 0],
  );
  const snapshot = session.renderSnapshot(1, 0)!;
  for (const d of snapshot.payload.drawables.filter((d) => d.space === '3d'))
    assert.deepEqual(
      d.worldMatrix!.filter((_, i) => ![3, 7, 11, 15].includes(i)),
      session.objectPresentation(d.objectId)!.matrix3d,
    );
  writeFileSync(
    join(output, 'snapshot.json'),
    JSON.stringify(snapshot, null, 2),
  );
  const checkpoint = await session.checkpoint();
  const built = await new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
    engineVersion: 'test',
  }).build('development');
  const isolated = mkdtempSync(join(tmpdir(), 'r10-render3d-'));
  const binary = join(isolated, 'Player.exe'),
    packageFile = join(isolated, 'player-package.json');
  copyFileSync(join(built.outputDirectory, built.executable), binary);
  copyFileSync(
    join(built.outputDirectory, 'game/player-package.json'),
    packageFile,
  );
  if (resourceMode)
    cpSync(
      join(built.outputDirectory, 'game/assets'),
      join(isolated, 'assets'),
      { recursive: true },
    );
  const request = join(isolated, 'request.json');
  writeFileSync(request, JSON.stringify({ ticks: 4, inputs: [] }));
  const run = (args: string[], name: string) => {
    const r = spawnSync(binary, ['--package', packageFile, ...args], {
      cwd: isolated,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        PATH: join(process.env.SystemRoot!, 'System32'),
        AIGAME_PLAYER_SMOKE_DEVICE_LOSS_AT_FRAME:
          deviceLossMode && name === 'smoke' ? '1' : '',
      },
    });
    writeFileSync(join(output, name + '.txt'), r.stdout + r.stderr);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r;
  };
  for (let i = 0; i < 3; i++) {
    const target = join(output, `observed-${i}.json`);
    run(['--observe-runtime', target, '--request', request], `run-${i}`);
    const observed = JSON.parse(readFileSync(target, 'utf8'));
    assert.equal(observed.checkpoint.version, mixedMode ? 8 : 7);
    assert.deepEqual(observed.checkpoint, checkpoint);
    assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
  }
  const capture = join(output, 'player.png');
  const smoke = JSON.parse(
    run(
      ['--smoke', '3', '--smoke-tick', '4', '--smoke-capture', capture],
      'smoke',
    ).stdout,
  );
  assert.equal(smoke.ok, true);
  assert.equal(smoke.drawableCount, mixedMode ? 4 : 3);
  assert.equal(smoke.capturedGpuFrame, true);
  if (mixedMode) {
    const image = readRgbaCapture(capture);
    const i =
      (Math.floor(image.height / 2) * image.width +
        Math.floor(image.width / 2)) *
      4;
    assert(
      image.pixels[i]! > 240 &&
        image.pixels[i + 1]! < 16 &&
        image.pixels[i + 2]! > 240,
      'Mixed 2D overlay must cover the image center using its own camera, regardless of negative layer',
    );
  }
  assert.equal(smoke.deviceRecoveryAttempts, deviceLossMode ? 1 : 0);
  assert.equal(
    smoke.staticMeshResources.deviceGeneration,
    deviceLossMode ? 2 : 1,
  );
  if (resourceMode) {
    assert.equal(snapshot.payload.resources.length, 1);
    assert(
      snapshot.payload.drawables
        .filter((d) => d.space === '3d')
        .every((d) => d.asset?.id === 'fixture:mesh'),
    );
    assert.equal(smoke.staticMeshResources.work.read_attempts, 1);
    assert.equal(smoke.staticMeshResources.work.decoded_models, 1);
    assert.equal(smoke.staticMeshResources.work.gpu_uploads, 1);
    assert.equal(smoke.staticMeshResources.backgroundReads.submitted, 1);
    assert.equal(smoke.staticMeshResources.backgroundReads.delivered, 1);
    assert.equal(smoke.staticMeshResources.backgroundReads.cancelled, 0);
    assert.equal(smoke.staticMeshResources.backgroundReads.discarded, 0);
    assert.equal(smoke.staticMeshResources.cpuResourcePool.worker_limit, 2);
    assert.equal(smoke.staticMeshResources.cpuResourcePool.queue_capacity, 8);
    assert.equal(smoke.staticMeshResources.cpuResourcePool.active, 0);
    assert.equal(smoke.staticMeshResources.cpuResourcePool.queued, 0);
  }
  assert.equal((await session.advance([[]])).failure, null);
  assert(session.renderDiagnostic);
  assert.equal(session.renderSnapshot(1, 0), undefined);
  await session.advance([[]]);
  assert.equal(session.renderDiagnostic, undefined);
  assert.deepEqual(session.renderSnapshot(1, 0)!.payload, snapshot.payload);
  await session.advance([[]]);
  assert.equal(
    session.renderSnapshot(1, 0)!.payload.drawables.length,
    mixedMode ? 3 : 2,
  );
  await session.advance([[]]);
  assert.equal(
    session.renderSnapshot(1, 0)!.payload.drawables.length,
    mixedMode ? 4 : 3,
  );
  await session.advance([[]]);
  assert.equal(
    session.renderSnapshot(1, 0)!.payload.drawables.filter((d) => d.visible)
      .length,
    1,
  );
  if (mixedMode) {
    await session.advance([[]]);
    const overlay = session
      .renderSnapshot(1, 0)!
      .payload.drawables.find((d) => d.space === '2d')!;
    assert.equal(overlay.transform2d!.matrix![4], 1);
    await session.advance([[]]);
    assert.equal(session.renderSnapshot(1, 0)!.payload.drawables.length, 1);
  }
  for (const p of files) assert.equal(hash(p), hashes[p]);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        hashesVerified: true,
        defaultTemplate,
        mixedMode,
        initialManifest,
        counts,
        built,
        isolated,
        smoke,
        capture,
      },
      null,
      2,
    ),
  );
  console.log('PASS native 3D render', output);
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
  await session.close();
}
