import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import {
  defaultEnvironment,
  parseEnvironmentPreset,
} from '../studio/environment/preset.ts';
import { draftEnvironment } from '../studio/asset-library/environment.ts';
import {
  SharedAssetStore,
  validateRelease,
} from '../studio/asset-library/store.ts';
import { SharedAssetController } from '../studio/electron/shared-asset-controller.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { readSharedAssetLock } from '../studio/asset-library/project-install.ts';
import {
  projectEnvironments,
  planEnvironmentApply,
} from '../studio/environment/project.ts';
import { workspaceFingerprint } from '../studio/workspace/workspace-fingerprint.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { previewEnvironment } from '../studio/environment/preview.ts';
import {
  startSharedAssetOperation,
  importedPreviewProcessCount,
} from '../studio/model/model-import-preview-executor.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/environment-presets-check-' + Date.now(),
);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(join(out, 'projects'), { recursive: true });
const cases: string[] = [],
  pass = (id: string) => {
    cases.push(id);
    console.log('PASS', id);
  };
const save = (path: string, value: unknown) => writeFileSync(path, json(value));
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const preset = defaultEnvironment();
preset.dayNight.startHour = 6;
preset.dayNight.azimuthDegrees = -90;
for (const value of [
  { ...preset, version: 'bad' },
  { ...preset, world: {} },
  { ...preset, dayNight: { ...preset.dayNight, periodTicks: 3599 } },
  { ...preset, weather: { ...preset.weather, dropCount: 4097 } },
  { ...preset, nightLight: { version: 'bad', dayFactor: 0 } },
])
  assert.throws(() => parseEnvironmentPreset(value));
assert.deepEqual(parseEnvironmentPreset(preset), preset);
pass('bounded-exact-parameters-and-component-contracts');
const ajv = new Ajv2020({ strict: true });
const validators = [
  'environment-preset',
  'shared-asset-release',
  'shared-asset-lock',
].map((name) => ajv.compile(read('schemas/' + name + '.schema.json')));
assert(validators[0](preset), JSON.stringify(validators[0].errors));
const store = SharedAssetStore.initialize(join(out, 'library'));
const draft = draftEnvironment(store, {
  metadata: { name: '晴朗昼夜', tags: ['环境'], note: 'r1' },
  preset,
});
assert(validators[1](draft.release), JSON.stringify(validators[1].errors));
const v1 = store.publish(draft.draftHash);
assert.throws(() =>
  validateRelease({ ...draft.release, version: 'shared-asset-release/2' }),
);
assert.equal(store.read(v1.assetId, 1).release.content.assets.length, 0);
assert(!existsSync(join(store.root, 'project.aigame.json')));
const unused = draftEnvironment(store, {
  metadata: { name: '未选天气', tags: [], note: '' },
  preset: { ...preset, weather: { ...preset.weather, mode: 'rain' } },
});
store.publish(unused.draftHash);
pass('independent-environment-release-v3-and-no-fake-project');

const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'manager'),
  engineVersion: '0.4.0-preview.1',
});
function create(name: string) {
  const project = manager.createProject({
    parentDirectory: join(out, 'projects'),
    name,
    directoryName: name,
    preset: 'empty-3d',
    initializeGit: false,
  });
  manager.closeProject();
  const root = project.root,
    scene = read(join(root, 'scenes/main.game.json')),
    runtime = read(join(root, 'scripts/runtime.json'));
  const object = (
    id: string,
    position: number[],
    components: Array<{ type: string; data: unknown }>,
    scale = [1, 1, 1],
    rotation = [0, 0, 0],
  ) => ({
    id: 'neutral:' + id,
    name: id,
    parentId: null,
    enabled: true,
    visible: true,
    locked: false,
    order: scene.objects.length,
    components: [
      {
        type: 'core:transform3d',
        data: {
          position: { x: position[0], y: position[1], z: position[2] },
          rotation: { x: rotation[0], y: rotation[1], z: rotation[2] },
          scale: { x: scale[0], y: scale[1], z: scale[2] },
        },
      },
      ...components,
    ].map((c, i) => ({ ...c, id: 'neutral:' + id + '/c' + i, enabled: true })),
  });
  scene.objects = [
    object(
      'camera',
      [0, 3, 12],
      [
        {
          type: 'render:camera3d',
          data: {
            fieldOfView: 55,
            primary: true,
            near: 0.1,
            far: 200,
            clearColor: '#8191ac',
            projection: 'perspective',
            orthographicHeight: 30,
          },
        },
      ],
      [1, 1, 1],
      [-8, 0, 0],
    ),
    object(
      'sun',
      [0, 0, 0],
      [
        {
          type: 'render:directional-light',
          data: {
            direction: { x: 0.5, y: -1, z: -0.5 },
            color: '#ffffff',
            intensity: 2,
            ambientIntensity: 0.2,
            shadowEnabled: true,
          },
        },
      ],
    ),
    object(
      'lamp',
      [-2, 3, 2],
      [
        {
          type: 'render:point-light',
          data: { color: '#ffc080', intensity: 5, radius: 8 },
        },
      ],
    ),
    ...['ground', 'stone', 'metal'].map((id, i) =>
      object(
        id,
        i === 0 ? [0, -0.25, 0] : [i === 1 ? -2 : 2, 1, 0],
        [
          {
            type: 'render:mesh3d',
            data: { primitive: 'cube', mesh: '', material: '' },
          },
          {
            type: 'render:material',
            data: {
              ...Object.fromEntries(
                read('schemas/native-material-component.json').fields.map(
                  (f: { name: string; default: unknown }) => [
                    f.name,
                    f.default,
                  ],
                ),
              ),
              color: '#b9b6ab',
              roughness: i === 2 ? 0.2 : 0.8,
              metallic: i === 2 ? 1 : 0,
            },
          },
        ],
        i === 0 ? [40, 0.5, 40] : [2, 2, 2],
      ),
    ),
  ];
  runtime.version = 'game-project/10';
  runtime.rendering = { version: 'native-scene-render/1' };
  runtime.ui = { version: 'native-ui-catalog/5', source: 'ui/catalog.json' };
  mkdirSync(join(root, 'ui'), { recursive: true });
  save(join(root, 'ui/catalog.json'), {
    version: 'native-ui-catalog/5',
    entry: 'neutral:ui/main',
    documents: [
      {
        id: 'neutral:ui/main',
        source: 'ui/main.ui.json',
        bindings: [],
        stateBindings: [],
      },
    ],
  });
  save(join(root, 'ui/main.ui.json'), {
    version: 'native-ui-document/2',
    font: {
      face: 'font:noto-sans-sc',
      missingFace: 'reject',
      missingGlyph: 'reject',
    },
    nodes: [],
  });
  runtime.builtin_components = [
    ...new Set(
      scene.objects.flatMap((o: { components: Array<{ type: string }> }) =>
        o.components.map((c) => c.type),
      ),
    ),
  ];
  save(join(root, 'scenes/main.game.json'), scene);
  save(join(root, 'scripts/runtime.json'), runtime);
  return root;
}
const a = create('environment-a'),
  b = create('environment-b');
const exe = resolve('target/debug/ai-game-player.exe'),
  kernel = resolve('target/debug/kernelctl.exe');
const registryA = new StudioCommandRegistry({
    projectRoot: a,
    playerExecutablePath: exe,
    kernelCliPath: kernel,
  }),
  registryB = new StudioCommandRegistry({
    projectRoot: b,
    playerExecutablePath: exe,
    kernelCliPath: kernel,
  });
const lifetime = new AbortController();
let active = a;
const owner = (root: string, registry: StudioCommandRegistry) => ({
  root,
  registry,
  signal: lifetime.signal,
  isCurrent: () => active === root,
});
const owners = { [a]: owner(a, registryA), [b]: owner(b, registryB) };
const controller = new SharedAssetController({
  storageRoot: join(out, 'app'),
  inspectorExecutable: exe,
  project: () => owners[active] ?? null,
  trash: async () => {
    throw Error('not used');
  },
});
try {
  await controller.connect(
    store.root,
    'connect',
    controller.connections().hash,
  );
  const install = async (
    root: string,
    item = v1,
    expectedInstalledHash: string | null = null,
  ) => {
    active = root;
    const review = await controller.prepareImport(store.libraryId, {
      assetId: item.assetId,
      revision: item.revision,
      releaseHash: item.releaseHash,
      expectedInstalledHash,
    });
    return controller.confirmImport(review.token);
  };
  const original = readFileSync(join(a, 'scenes/main.game.json'));
  const installed = await install(a);
  await install(b);
  assert(original.equals(readFileSync(join(a, 'scenes/main.game.json'))));
  for (const root of [a, b]) {
    const lock = readSharedAssetLock(root);
    assert.equal(lock.installations.length, 1);
    assert(validators[2](lock), JSON.stringify(validators[2].errors));
    assert.equal(lock.installations[0].assetId, v1.assetId);
    assert.equal(lock.installations[0].files.length, 1);
    assert.equal(Object.keys(lock.installations[0].runtime).length, 0);
  }
  assert.notEqual(
    readSharedAssetLock(a).installations[0].resourceId,
    readSharedAssetLock(b).installations[0].resourceId,
  );
  pass(
    'cross-project-selected-copy-only-remaps-id-without-scene-or-runtime-edit',
  );
  const input = (root: string) => {
    const context = projectEnvironments(root),
      local = context.presets[0],
      scene = context.scenes[0];
    return {
      libraryId: local.libraryId,
      assetId: local.assetId,
      expectedSourceHash: local.sourceHash,
      scenePath: scene.path,
      expectedSceneHash: scene.sourceHash,
      sunObjectId: scene.suns[0].id,
      nightLightObjectIds: [scene.lamps[0].id],
      parameters: local.preset,
    };
  };
  active = a;
  const initialInput = input(a),
    fp = workspaceFingerprint(a);
  assert.throws(
    () => registryA.execute('environment.preset.apply', initialInput),
    /ChangeSet/,
  );
  const canceled = await controller.prepareEnvironment(initialInput);
  controller.cancel(canceled.token);
  assert.throws(() => controller.confirmImport(canceled.token), /失效/);
  const switched = await controller.prepareEnvironment(initialInput);
  active = b;
  assert.throws(() => controller.confirmImport(switched.token), /切换/);
  active = a;
  assert.equal(workspaceFingerprint(a), fp);
  const stale = await controller.prepareEnvironment(initialInput);
  writeFileSync(join(a, 'scene-note.txt'), 'changed');
  assert.throws(() => controller.confirmImport(stale.token), /变化/);
  pass('application-cancel-project-switch-fingerprint-and-AI-gate');
  const p = input(a);
  p.parameters.dayNight.startHour = 18;
  const review = await controller.prepareEnvironment(p);
  assert.equal(review.intent, 'environment-apply');
  assert.deepEqual(review.files.map((f) => f.path).sort(), [
    'scenes/main.game.json',
    'scripts/runtime.json',
  ]);
  controller.confirmImport(review.token);
  let scene = read(join(a, 'scenes/main.game.json'));
  const sun = () =>
    scene.objects.find((o: { id: string }) => o.id === 'neutral:sun');
  assert.equal(
    sun().components.find(
      (c: { type: string }) => c.type === 'render:day-night',
    ).data.startHour,
    18,
  );
  assert.equal(projectEnvironments(a).presets[0].preset.dayNight.startHour, 6);
  registryA.execute('history.undo');
  assert(original.equals(readFileSync(join(a, 'scenes/main.game.json'))));
  registryA.execute('history.redo');
  pass('manual-apply-adjustments-preserve-library-copy-and-support-undo-redo');
  const staleScene = input(a);
  staleScene.expectedSceneHash = '0'.repeat(64);
  assert.throws(() => planEnvironmentApply(a, staleScene), /场景已变化/);
  const current = readFileSync(join(a, 'scenes/main.game.json'));
  scene.objects.push({ ...structuredClone(sun()), id: 'neutral:other' });
  save(join(a, 'scenes/main.game.json'), scene);
  assert.throws(() => planEnvironmentApply(a, input(a)), /其他昼夜/);
  writeFileSync(join(a, 'scenes/main.game.json'), current);
  const runpath = join(a, 'scripts/runtime.json'),
    run = readFileSync(runpath),
    old = read(runpath);
  old.version = 'game-project/9';
  save(runpath, old);
  assert.throws(() => planEnvironmentApply(a, input(a)), /Project10/);
  writeFileSync(runpath, run);
  pass('stale-scene-duplicate-owner-and-incompatible-runtime-rejected');
  const next = structuredClone(preset);
  next.weather!.mode = 'rain';
  next.dayNight.startHour = 12;
  const d2 = draftEnvironment(store, {
    metadata: { name: v1.name, tags: [], note: 'r2', assetId: v1.assetId },
    preset: next,
  });
  const v2 = store.publish(d2.draftHash);
  const sceneApplied = readFileSync(join(a, 'scenes/main.game.json'));
  await install(a, v2, v1.releaseHash);
  assert.equal(projectEnvironments(a).presets[0].preset.weather!.mode, 'rain');
  assert.equal(
    readSharedAssetLock(a).installations[0].resourceId,
    installed.installation.resourceId,
  );
  assert(sceneApplied.equals(readFileSync(join(a, 'scenes/main.game.json'))));
  await install(a, v1, v2.releaseHash);
  assert.equal(projectEnvironments(a).presets[0].preset.weather!.mode, 'clear');
  const localPath = join(a, installed.installation.files[0].path),
    localBytes = readFileSync(localPath);
  writeFileSync(localPath, Buffer.concat([localBytes, Buffer.from(' ')]));
  await assert.rejects(() => install(a, v2, v1.releaseHash), /本地|修改|变化/);
  writeFileSync(localPath, localBytes);
  pass('upgrade-downgrade-stable-id-scene-independent-and-local-edit-guard');
  active = b;
  const ai = new StudioChangeSetService({
    projectRoot: b,
    kernelCliPath: kernel,
    registry: registryB,
    defaultReviewProtocol: 'changeset-review/2',
  });
  const request = input(b);
  request.parameters.weather!.mode = 'rain';
  request.parameters.dayNight.periodTicks = 3600;
  const proposal = await ai.propose({
    summary: 'Apply rainy environment',
    operations: [{ command: 'environment.preset.apply', input: request }],
  });
  assert(proposal.files.some((f) => f.path === 'scenes/main.game.json'));
  ai.approve(proposal.id);
  assert.equal(ai.apply(proposal.id).status, 'applied');
  save(join(out, 'changeset.json'), {
    id: proposal.id,
    files: proposal.files.map((f) => f.path),
  });
  pass('AI-environment-application-through-existing-ChangeSet-review');
  active = '';
  assert.equal(controller.project(), null);
  const preview = await controller.request(store.libraryId, 'preview', {
    assetId: v1.assetId,
    revision: 1,
    releaseHash: v1.releaseHash,
  });
  assert.equal(preview.kind, 'environment');
  if (preview.kind !== 'environment') throw Error('kind');
  assert.equal(preview.samples.length, 4);
  assert.equal(new Set(preview.samples.map((s) => hash(s.dataUrl))).size, 4);
  for (const [i, sample] of preview.samples.entries())
    writeFileSync(
      join(out, 'phase-' + i + '.png'),
      Buffer.from(sample.dataUrl.split(',')[1], 'base64'),
    );
  pass(
    'project-independent-native-four-phase-GPU-preview-and-worker-retirement',
  );
  controller.disconnect(store.libraryId, controller.connections().hash);
  renameSync(store.root, join(out, 'library-offline'));
  active = a;
  const off = input(a);
  off.parameters.dayNight.periodTicks = 3600;
  const offline = await controller.prepareEnvironment(off);
  controller.confirmImport(offline.token);
  assert(!existsSync(store.root));
  assert.equal(projectEnvironments(a).presets.length, 1);
  pass(
    'library-disconnected-and-moved-project-can-adjust-and-apply-local-copy',
  );
  const scratch = () =>
    readdirSync(tmpdir()).filter((n) => n.startsWith('aigame-environment-'));
  const originalScratch = new Set(scratch());
  await assert.rejects(
    previewEnvironment(preset, join(out, 'missing-player.exe')),
    (e: unknown) =>
      (e as { code?: string }).code === 'ENVIRONMENT_PREVIEW_FAILED',
  );
  assert.deepEqual(new Set(scratch()), originalScratch);
  pass('native-preview-start-failure-releases-private-directory');
  const cancellation = new AbortController();
  const previewing = previewEnvironment(preset, exe, cancellation.signal);
  const created = scratch().filter((n) => !originalScratch.has(n));
  assert(
    created.length,
    'Native preview must have started before cancellation.',
  );
  cancellation.abort();
  await assert.rejects(
    previewing,
    (e: unknown) =>
      (e as { code?: string }).code === 'ENVIRONMENT_PREVIEW_CANCELLED',
  );
  assert.deepEqual(new Set(scratch()), originalScratch);
  pass('native-preview-cancel-waits-for-close-and-removes-scratch');
  const worker = startSharedAssetOperation({
    kind: 'shared-assets',
    requestId: 'environment-cancel',
    libraryRoot: out,
    inspectorExecutable: exe,
    operation: 'environmentPreview',
    input: { preset },
  });
  const cancelled = assert.rejects(
    worker.result,
    (e: unknown) =>
      (e as { diagnostic?: { code: string } }).diagnostic?.code ===
      'MODEL_IMPORT_PREVIEW_CANCELLED',
  );
  worker.cancel();
  await cancelled;
  await worker.closed;
  assert.equal(importedPreviewProcessCount(), 0);
  pass('preview-worker-cancellation-retires-process-and-concurrency');
  save(join(out, 'fixtures.json'), {
    a,
    b,
    library: join(out, 'library-offline'),
    libraryId: store.libraryId,
    asset: v1,
    assetV2: v2,
    executable: exe,
  });
  save(join(out, 'result.json'), {
    status: 'PASS',
    cases: cases.map((id) => ({ id, status: 'PASS' })),
    failures: [],
    skips: [],
    nativeWindows: 'PENDING_SEPARATE_VALIDATION',
  });
} finally {
  controller.dispose();
  await registryA.dispose();
  await registryB.dispose();
}
