import { SceneAuthoringService } from './scene-authoring-service.ts';
import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { startSceneRenderSession } from './scene-render-session-process.ts';
import { validSceneRenderRequest } from '../contracts/scene-render-preview.ts';
import type { SceneRenderPreviewInput } from './scene-render-source.ts';
import { SceneRenderSessions } from '../electron/scene-render-sessions.ts';
import { ModelImportPreviewRequests } from '../electron/model-import-preview-requests.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../contracts/native-material-descriptor.ts';
import { startWindowsComputeGuard } from '../runtime-host/compute-process-guard.ts';

// Exercise the retained product owner; close after the first image in these
// original single-observation assertions. No production single-shot worker remains.
function startSceneRenderPreview(
  input: Omit<SceneRenderPreviewInput, 'outputDirectory'>,
  options: {
    signal?: AbortSignal;
    onProgress?: (phase: 'reading' | 'building') => void;
  } = {},
) {
  const result = (async () => {
    const task = startSceneRenderSession(
      input,
      options.signal ?? new AbortController().signal,
      options.onProgress,
    );
    try {
      return (await task.ready).image;
    } finally {
      task.cancel();
      await task.closed;
    }
  })();
  return {
    result,
    closed: result.then(
      () => {},
      () => {},
    ),
  };
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
// Test-only binary selection; never supplied by a project or production IPC.
const inspectorExecutable = process.env.AIGAME_SCENE_PREVIEW_TEST_EXECUTABLE
  ?? resolve('target/debug/ai-game-player.exe');
if (!isAbsolute(inspectorExecutable))
  throw new Error('AIGAME_SCENE_PREVIEW_TEST_EXECUTABLE must be an absolute path.');
// The host selects this tool independently of the inspected Player's location.
const computeGuardExecutable = resolve('target/debug/studio-compute-guard.exe');
const fixtureRoots: string[] = [];
after(() => {
  for (const root of fixtureRoots)
    rmSync(root, { recursive: true, force: true });
});
const scratch = () =>
  readdirSync(tmpdir())
    .filter((n) => n.startsWith('aigame-scene-view-'))
    .sort();
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'scene-preview-test-'));
  fixtureRoots.push(root);
  for (const p of ['scenes', 'scripts', 'assets']) mkdirSync(join(root, p));
  const scene = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'test:scene/main',
    name: 'Preview',
    space: '3d',
    objects: [
      {
        id: 'test:object/box',
        name: 'Box',
        parentId: null,
        order: 0,
        enabled: true,
        components: [
          {
            id: 'test:transform/box',
            type: 'core:transform3d',
            enabled: true,
            data: {
              position: { x: 0, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: { x: 2, y: 2, z: 2 },
            },
          },
          {
            id: 'test:mesh/box',
            type: 'render:mesh3d',
            enabled: true,
            data: { primitive: 'cube', mesh: '', material: '' },
          },
          {
            id: 'test:material/box',
            type: 'render:material',
            enabled: true,
            data: { ...Object.fromEntries(NATIVE_MATERIAL_DESCRIPTOR.fields.map(field => [field.name, structuredClone(field.default)])), color: '#cc6633' },
          },
        ],
      },
      {
        id: 'test:object/camera', name: 'Explicit renderer default', parentId: null,
        order: 1, enabled: true,
        components: [
          { id: 'test:transform/camera', type: 'core:transform3d', enabled: true,
            data: { position: { x: 0, y: 6, z: 12 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } } },
          { id: 'test:camera/main', type: 'render:camera3d', enabled: true,
            data: { primary: true, fieldOfView: 60, near: 0.1, far: 1000,
              projection: 'perspective', orthographicHeight: 18, clearColor: '#080d13' } },
        ],
      },
    ],
  };
  const source = JSON.stringify(scene),
    path = 'scenes/main.game.json';
  writeFileSync(join(root, path), source);
  writeFileSync(
    join(root, 'scripts/runtime.json'),
    JSON.stringify({
      // Explicit static-3D source contract: no invented UI/audio2 selection.
      version: 'game-project/9',
      scene: path,
      registry: 'scripts/components.json',
      builtin_components: ['core:transform3d', 'render:mesh3d', 'render:material', 'render:camera3d'],
      prefabs: [],
      modules: [{ id: 'test:editor-guard', source: 'scripts/editor-guard.ts' }],
      systems: [{ id: 'test:editor-guard-system', module: 'test:editor-guard', export: 'guard', writable: [], object_namespace: null }],
      seed: 17,
      input_actions: {},
      rendering: { version: 'native-scene-render/1' },
      resource_catalog: 'assets/runtime.json',
    }),
  );
  writeFileSync(
    join(root, 'assets/runtime.json'),
    JSON.stringify({ version: 'native-resource-catalog/3', resources: [] }),
  );
  // Engine descriptors come from the explicitly selected builtins; this source
  // declares no custom component type. Color belongs to the material component;
  // the original object's identity, transform and visible color are preserved.
  writeFileSync(join(root, 'scripts/components.json'), JSON.stringify({ schemaVersion: '2.0.0-alpha.1', components: [] }));
  writeFileSync(join(root, 'scripts/editor-guard.ts'),
    "import {defineSystem} from '@aigame/sdk'; throw new Error('EDITOR_MODULE_BODY_EXECUTED'); export const guard=defineSystem({onFixedUpdate(){throw new Error('EDITOR_TICK_EXECUTED');}});");
  return {
    root,
    source,
    path,
    input: {
      kind: 'scene-render-preview' as const,
      projectRoot: root,
      path,
      expectedSourceHash: hash(source),
      requestId: 'scene_test',
      inspectorExecutable,
      computeGuardExecutable,
    },
  };
}
async function rejected(
  input: ReturnType<typeof fixture>['input'],
  code: string,
) {
  const before = scratch(),
    task = startSceneRenderPreview(input);
  await assert.rejects(task.result, { code });
  await task.closed;
  assert.deepEqual(scratch(), before);
}
void test('preview identity and relative scene paths are checked before execution', async () => {
  const f = fixture();
  assert(validSceneRenderRequest(f.input));
  for (const path of [
    '../escape.game.json',
    'C:/outside.game.json',
    'scenes\\main.game.json',
    'scenes/main.txt',
    '/scene.game.json',
  ])
    assert(!validSceneRenderRequest({ ...f.input, path }));
  assert(!validSceneRenderRequest({ ...f.input, requestId: 'bad identity' }));
  assert(!validSceneRenderRequest({ ...f.input, expectedSourceHash: 'bad' }));
  const before = scratch(),
    controller = new AbortController();
  controller.abort();
  const task = startSceneRenderPreview(f.input, { signal: controller.signal });
  await assert.rejects(task.result);
  await task.closed;
  assert.deepEqual(scratch(), before);
});
void test('wrong source version and unbound scenes fail before native rendering', async () => {
  const f = fixture();
  await rejected(
    { ...f.input, expectedSourceHash: '0'.repeat(64) },
    'SCENE_RENDER_PREVIEW_STALE',
  );
  writeFileSync(
    join(f.root, 'scripts/runtime.json'),
    JSON.stringify({
      version: 'game-project/10',
      scene: 'scenes/other.game.json',
      rendering: { version: 'native-scene-render/1' },
    }),
  );
  await rejected(f.input, 'SCENE_RENDER_PREVIEW_UNBOUND');
  assert.equal(readFileSync(join(f.root, f.path), 'utf8'), f.source);
});
void test('ordinary native GPU snapshot returns exact source identity and bounded PNG, then releases scratch', async () => {
  const f = fixture(),
    before = scratch(),
    task = startSceneRenderPreview(f.input);
  const result = await task.result;
  await task.closed;
  assert.equal(result.sourceHash, hash(f.source));
  assert.equal(result.path, f.path);
  assert.equal(result.requestId, f.input.requestId);
  const png = Buffer.from(result.dataUrl.split(',')[1], 'base64');
  assert.equal(png.readUInt32BE(16), 960);
  assert.equal(png.readUInt32BE(20), 540);
  assert(png.length < 4 * 1024 * 1024);
  assert.deepEqual(scratch(), before);
  assert.equal(readFileSync(join(f.root, f.path), 'utf8'), f.source);
});
void test('cancellation during native rendering retires the worker and scratch without publishing an image', async () => {
  const f = fixture(),
    before = scratch(),
    controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined,
    building = false;
  const task = startSceneRenderPreview(f.input, {
    signal: controller.signal,
    onProgress(phase) {
      if (phase === 'building') {
        building = true;
        timer = setTimeout(() => controller.abort(), 100);
      }
    },
  });
  try {
    await assert.rejects(task.result);
    await task.closed;
    assert(building);
    assert.deepEqual(scratch(), before);
  } finally {
    if (timer) clearTimeout(timer);
  }
});
void test('source changes during rendering reject late pixels and preserve the new source', async () => {
  const f = fixture(),
    changed = f.source + '\n',
    before = scratch();
  const task = startSceneRenderPreview(f.input, {
    onProgress(phase) {
      if (phase === 'building') writeFileSync(join(f.root, f.path), changed);
    },
  });
  await assert.rejects(task.result, { code: 'SCENE_RENDER_PREVIEW_STALE' });
  await task.closed;
  assert.equal(readFileSync(join(f.root, f.path), 'utf8'), changed);
  assert.deepEqual(scratch(), before);
});
void test('native executable failure is explicit and removes temporary inputs', async () => {
  const f = fixture();
  await rejected(
    { ...f.input, inspectorExecutable: join(f.root, 'missing-player.exe') },
    'SCENE_RENDER_PREVIEW_FAILED',
  );
});
void test('oversize scene is rejected before native execution without removing the budget', async () => {
  const f = fixture(),
    source = f.source + ' '.repeat(16 * 1024 * 1024);
  writeFileSync(join(f.root, f.path), source);
  await rejected(
    { ...f.input, expectedSourceHash: hash(source) },
    'SCENE_RESOURCE_CONTEXT_BUDGET',
  );
});
void test('invalid saved socket binding is rejected rather than rendered as detached geometry', async () => {
  const f = fixture(),
    scene = JSON.parse(f.source);
  scene.objects[0].components[1].data.socketBinding = {
    ownerObjectId: 'missing',
  };
  const source = JSON.stringify(scene);
  writeFileSync(join(f.root, f.path), source);
  const before = scratch(),
    task = startSceneRenderPreview({
      ...f.input,
      expectedSourceHash: hash(source),
    });
  await assert.rejects(
    task.result,
    (e) =>
      e instanceof Error &&
      /socket|binding|required|schemaVersion/i.test(e.message),
  );
  await task.closed;
  assert.deepEqual(scratch(), before);
});

void test('retained views hold two bounded leases, bind workspace identity and retire before releasing scratch', async () => {
  const f = fixture(),
    before = scratch(),
    leases = new ModelImportPreviewRequests();
  const retired: string[] = [],
    sessions = new SceneRenderSessions(leases, (event) =>
      retired.push(event.previewId),
    );
  const owner = {},
    stranger = {};
  try {
    const first = sessions.open(
      owner,
      { ...f.input, requestId: 'lease_first' },
      () => true,
    );
    const second = sessions.open(
      owner,
      { ...f.input, requestId: 'lease_second' },
      () => true,
    );
    await assert.rejects(
      sessions.open(
        owner,
        { ...f.input, requestId: 'lease_third' },
        () => true,
      ),
      /Two preview requests/,
    );
    const [a, b] = await Promise.all([first, second]);
    assert.equal(a.dataUrl, b.dataUrl);
    const view = {
      previewId: 'lease_first',
      expectedSourceHash: f.input.expectedSourceHash,
      requestId: 'lease_view',
      sequence: 1,
      worldMatrix: null,
    };
    await assert.rejects(
      sessions.view(stranger, view, () => true),
      { code: 'SCENE_RENDER_PREVIEW_STATE' },
    );
    assert.equal(
      (await sessions.view(owner, view, () => true)).dataUrl,
      a.dataUrl,
    );
    const projection = a.selectionView.viewProjection,
      point = [
        (projection[12] / projection[15] + 1) * 480,
        (1 - projection[13] / projection[15]) * 270,
      ] as const;
    assert(
      point[0] >= 0 && point[0] <= 960 && point[1] >= 0 && point[1] <= 540,
    );
    const pick = {
      previewId: 'lease_first',
      expectedSourceHash: f.input.expectedSourceHash,
      requestId: 'lease_pick',
      sequence: 2,
      frameSequence: 1,
      point,
    };
    await assert.rejects(
      sessions.pick(stranger, pick, () => true),
      { code: 'SCENE_RENDER_PREVIEW_STATE' },
    );
    const hit = await sessions.pick(owner, pick, () => true);
    assert.equal(hit.objectId, 'test:object/box');
    assert.equal(hit.unavailableDraws, 0);
    assert.equal(hit.frameSequence, 1);
    assert(hit.trianglesTested > 0);
    assert.equal(hit.snapshotHash, a.snapshotHash);
    assert.equal(readFileSync(join(f.root, f.path), 'utf8'), f.source);
    await assert.rejects(
      sessions.pick(owner, { ...pick, previewId: 'lease_second' }, () => true),
      { code: 'SCENE_RENDER_PREVIEW_INPUT' },
    );
    await assert.rejects(
      sessions.view(
        owner,
        { ...view, expectedSourceHash: '0'.repeat(64) },
        () => true,
      ),
      { code: 'SCENE_RENDER_PREVIEW_STALE' },
    );
  } finally {
    await leases.retire(owner);
  }
  assert.deepEqual(retired.sort(), ['lease_first', 'lease_second']);
  assert.deepEqual(scratch(), before);
  await assert.rejects(
    sessions.open(
      owner,
      { ...f.input, requestId: 'retired_owner' },
      () => true,
    ),
    /Workspace changed/,
  );
});

void test('pending native selection retires before scratch is released on cancellation', async () => {
  const f = fixture(),
    before = scratch(),
    task = startSceneRenderSession(f.input, new AbortController().signal);
  try {
    await task.ready;
    const query = task.pick({
      requestId: 'cancel_pick',
      sequence: 1,
      frameSequence: 0,
      point: [480, 270],
    });
    task.cancel();
    await assert.rejects(query, { code: 'SCENE_RENDER_PREVIEW_CANCELLED' });
  } finally {
    task.cancel();
    await task.closed;
  }
  assert.deepEqual(scratch(), before);
});
void test('source change during native selection rejects the result and preserves edited source', async () => {
  const f = fixture(),
    before = scratch(),
    task = startSceneRenderSession(f.input, new AbortController().signal);
  const changed = f.source + '\n';
  try {
    await task.ready;
    const query = task.pick({
      requestId: 'changed_pick',
      sequence: 1,
      frameSequence: 0,
      point: [480, 270],
    });
    writeFileSync(join(f.root, f.path), changed);
    await assert.rejects(query, { code: 'SCENE_RENDER_PREVIEW_STALE' });
  } finally {
    task.cancel();
    await task.closed;
  }
  assert.deepEqual(scratch(), before);
  assert.equal(readFileSync(join(f.root, f.path), 'utf8'), changed);
});

void test('native session waits for retiring resources before spawning its bounded owner', async () => {
  const f = fixture(),
    before = scratch(),
    leases = new ModelImportPreviewRequests(),
    owner = {},
    sessions = new SceneRenderSessions(leases, () => {});
  let releaseA!: () => void,
    releaseB!: () => void,
    ready = false;
  const a = leases.prepareChange(
    owner,
    'resource_a',
    () => true,
    () =>
      new Promise<void>((r) => {
        releaseA = r;
      }),
  );
  const b = leases.prepareChange(
    owner,
    'resource_b',
    () => true,
    () =>
      new Promise<void>((r) => {
        releaseB = r;
      }),
  );
  const cancelled = assert.rejects(a);
  const scene = sessions
    .open(owner, { ...f.input, requestId: 'queued_native' }, () => true)
    .then((image) => {
      ready = true;
      return image;
    });
  try {
    leases.cancel(owner, 'resource_a');
    await Promise.resolve();
    assert(!ready);
    assert.deepEqual(scratch(), before);
    releaseA();
    await cancelled;
    const image = await scene;
    assert.equal(image.kind, 'scene-render-preview');
    assert(ready);
  } finally {
    releaseA();
    releaseB();
    await Promise.allSettled([a, b]);
    await leases.retire(owner);
    await Promise.allSettled([scene]);
  }
  assert.deepEqual(scratch(), before);
});

void test('transient native move rotate scale bind current state and reset exactly without authoring writes', async()=>{
  const f=fixture(),before=scratch();
  copyFileSync(resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),join(f.root,'project.aigame.json'));
  const task=startSceneRenderSession(f.input,new AbortController().signal);
  try {
    const initial=(await task.ready).image;let sequence=0;
    for(const [tool,delta] of [['move',{x:2,y:0,z:0}],['rotate',{x:0,y:35,z:0}],['scale',{x:.8,y:.3,z:0}]] as const) {
      const r=await task.transform({requestId:'transform_'+tool,sequence:++sequence,edit:{objectId:'test:object/box',tool,delta}});
      assert.notEqual(r.image.stateHash,initial.stateHash);assert.equal(r.image.snapshotHash,initial.snapshotHash);
      assert.notEqual(r.image.dataUrl,initial.dataUrl);assert(r.image.selectionGeometry?.shapes.length);
      const view=await task.render({requestId:'view_'+tool,sequence:++sequence,worldMatrix:null});
      assert.equal(view.image.stateHash,r.image.stateHash);assert.equal(view.image.dataUrl,r.image.dataUrl);
      const geometry=r.image.selectionGeometry!,shape=geometry.shapes[0],vp=r.image.selectionView.viewProjection,m=shape.worldMatrix;
      const clip=[0,1,2,3].map(i=>vp[i]*m[12]+vp[i+4]*m[13]+vp[i+8]*m[14]+vp[i+12]);
      const frameSequence=sequence;
      const hit=await task.pick({requestId:'pick_'+tool,sequence:++sequence,frameSequence,point:[(clip[0]/clip[3]+1)*480,(1-clip[1]/clip[3])*270]});
      assert.equal(hit.objectId,'test:object/box');assert.equal(hit.stateHash,r.image.stateHash);
      const reset=await task.transform({requestId:'reset_'+tool,sequence:++sequence,edit:null});
      assert.equal(reset.image.dataUrl,initial.dataUrl);assert.equal(reset.image.stateHash,initial.stateHash);
      assert.equal(readFileSync(join(f.root,f.path),'utf8'),f.source);
    }
  } finally {task.cancel();await task.closed;assert.deepEqual(scratch(),before);}
});
void test('transform source revision and cancellation retire without publishing late candidates',async()=>{
  for(const mode of ['stale','cancel'] as const){
    const f=fixture(),before=scratch();copyFileSync(resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),join(f.root,'project.aigame.json'));
    const task=startSceneRenderSession(f.input,new AbortController().signal);
    await task.ready;
    if(mode==='stale')writeFileSync(join(f.root,f.path),f.source+'\n');
    const result=task.transform({requestId:'transform_'+mode,sequence:1,edit:{objectId:'test:object/box',tool:'move',delta:{x:1,y:0,z:0}}});
    if(mode==='cancel')task.cancel();
    if(mode==='stale')await assert.rejects(result,{code:'SCENE_RENDER_PREVIEW_STALE'});
    else await assert.rejects(result);
    await task.closed;assert.equal(readFileSync(join(f.root,f.path),'utf8'),f.source+(mode==='stale'?'\n':''));assert.deepEqual(scratch(),before);
  }
});

void test('source handoff updates the ordinary owner source identity and retires stale callers',async()=>{
  const f=fixture(),before=scratch();copyFileSync(resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),join(f.root,'project.aigame.json'));
  const leases=new ModelImportPreviewRequests(),retired:import('../contracts/scene-render-preview.ts').SceneRenderRetired[]=[],owner={},sessions=new SceneRenderSessions(leases,event=>retired.push(event));
  let changedHash='';
  try {
    await sessions.open(owner,f.input,()=>true);
    const edit={objectId:'test:object/box',tool:'move' as const,delta:{x:1,y:0,z:0}},preview=await sessions.transform(owner,{previewId:f.input.requestId,requestId:'before_source',sequence:1,expectedSourceHash:hash(f.source),edit},()=>true);
    const candidate=new SceneAuthoringService(f.root).mutate('scene.transform.move',{scene:f.path,objectId:edit.objectId,delta:edit.delta,expectedSourceHash:hash(f.source)}).after.find(x=>x.path===f.path)!.content!;
    writeFileSync(join(f.root,f.path),candidate);changedHash=hash(candidate);
    const request={previewId:f.input.requestId,requestId:'adopt_source',sequence:2,expectedSourceHash:hash(f.source),nextSourceHash:changedHash};
    await assert.rejects(sessions.rebase({},request,()=>true),{code:'SCENE_RENDER_PREVIEW_STATE'});
    const accepted=await sessions.rebase(owner,request,()=>true);assert.equal(accepted.kind,'source-adopted');assert(accepted.kind==='source-adopted');assert(accepted.reusedFrame);assert.equal(accepted.image.sourceHash,changedHash);assert.equal(accepted.image.dataUrl,preview.dataUrl);
    const view=await sessions.view(owner,{previewId:f.input.requestId,requestId:'new_source_view',sequence:3,expectedSourceHash:changedHash,worldMatrix:null},()=>true);assert.equal(view.dataUrl,preview.dataUrl);
    await assert.rejects(sessions.view(owner,{previewId:f.input.requestId,requestId:'old_source_view',sequence:4,expectedSourceHash:hash(f.source),worldMatrix:null},()=>true),{code:'SCENE_RENDER_PREVIEW_STALE'});
    assert.equal(readFileSync(join(f.root,f.path),'utf8'),candidate);
  } finally {await leases.retire(owner);}
  assert.equal(retired.length,1);assert.equal(retired[0].sourceHash,changedHash);assert.deepEqual(scratch(),before);
});
void test('source handoff requires fresh admission for fixed payload changes and retires before reopening',async()=>{
  const f=fixture(),before=scratch(),leases=new ModelImportPreviewRequests(),owner={},sessions=new SceneRenderSessions(leases,()=>{});
  try {
    await sessions.open(owner,f.input,()=>true);const scene=JSON.parse(f.source);scene.objects[0].order=4;const source=JSON.stringify(scene);writeFileSync(join(f.root,f.path),source);
    const result=await sessions.rebase(owner,{previewId:f.input.requestId,requestId:'new_layer',sequence:1,expectedSourceHash:hash(f.source),nextSourceHash:hash(source)},()=>true);
    assert.equal(result.kind,'source-readmission');assert.deepEqual(scratch(),before);
    const next=await sessions.open(owner,{...f.input,requestId:'fresh_admission',expectedSourceHash:hash(source)},()=>true);assert.equal(next.sourceHash,hash(source));
  } finally {await leases.retire(owner);}
  assert.deepEqual(scratch(),before);
});

void test('Windows scene admission rejects missing or relative trusted guard paths before allocation', {
  skip: process.platform !== 'win32',
}, () => {
  const f = fixture(), before = scratch();
  for (const guard of [undefined, '', 'target/debug/studio-compute-guard.exe']) {
    assert.throws(
      () => startSceneRenderSession(
        { ...f.input, computeGuardExecutable: guard },
        new AbortController().signal,
      ),
      { code: 'SCENE_RENDER_PREVIEW_INPUT' },
    );
    assert.deepEqual(scratch(), before);
  }
  assert.equal(readFileSync(join(f.root, f.path), 'utf8'), f.source);
});

void test('explicit compute guard paths are validated without falling back to the installed resolver', {
  skip: process.platform !== 'win32',
}, () => {
  for (const guard of ['', 'studio-compute-guard.exe'])
    assert.throws(
      () => startWindowsComputeGuard(undefined, guard),
      /absolute trusted compute guard executable/u,
    );
});

void test('missing absolute trusted guard fails before source admission and retires worker scratch', {
  skip: process.platform !== 'win32',
}, async () => {
  const f = fixture(), before = scratch();
  const guard = join(f.root, 'missing-compute-guard.exe');
  const task = startSceneRenderSession({
    ...f.input,
    computeGuardExecutable: guard,
    inspectorExecutable: join(f.root, 'must-not-start-player.exe'),
    expectedSourceHash: '0'.repeat(64),
  }, new AbortController().signal);
  try {
    await assert.rejects(task.ready, (error: unknown) => {
      const failure = error as Error & { code?: string };
      assert.equal(failure.code, 'SCENE_RENDER_PREVIEW_FAILED');
      assert(failure.message.includes(guard));
      assert.match(failure.message, /ENOENT/u);
      return true;
    });
    await task.closed;
    assert.equal((task.failure() as { code?: string })?.code, 'SCENE_RENDER_PREVIEW_FAILED');
    assert.deepEqual(scratch(), before);
    assert.equal(readFileSync(join(f.root, f.path), 'utf8'), f.source);
  } finally {
    task.cancel();
    await task.closed;
  }
});
