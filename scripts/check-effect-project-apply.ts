import type { FileState } from '../studio/contracts/project-transaction.ts';
import type { EffectApplyInput } from '../studio/contracts/effect-application.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { validateSharedEffect } from '../studio/asset-library/effect.ts';
import { prepareInstalledEffect } from '../studio/asset-library/effect-install.ts';
import { planEffectApply } from '../studio/effects/project.ts';
import { assembleEffectApplication } from '../studio/effects/effect-application.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../studio/contracts/native-camera3d-descriptor.ts';
import type { SharedAssetInstallation } from '../studio/contracts/shared-assets.ts';
import type {
  SceneDocument,
  SceneObjectDocument,
} from '../studio/contracts/scene-documents.ts';
import type { NativeAudioBindingsV2 } from '../studio/contracts/native-audio-v2.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/effect-project-apply-' + Date.now(),
);
assert(!existsSync(out));
mkdirSync(out, { recursive: true });
const checks: { id: string; status: 'PASS' }[] = [];
const put = (root: string, path: string, value: Buffer | unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(value) ? value : json(value));
};
const zero = { x: 0, y: 0, z: 0 },
  one = { x: 1, y: 1, z: 1 };
function fixture(id: string) {
  const root = join(out, id);
  mkdirSync(root);
  const f = sharedEffectFixture(),
    slot = hash('library:neutral/asset:effect').slice(0, 24),
    ids = new Map<string, string>();
  const mapId = (id: string) => {
    const next = ids.get(id) ?? 'copy:' + hash(id).slice(0, 24);
    ids.set(id, next);
    return next;
  };
  const model = parseModelRecipe(f.files.get(f.modelPath)!.toString('utf8'));
  model.modelId = mapId(model.modelId);
  const modelPath = 'models/library/' + slot + '/neutral.model.json',
    modelBytes = json(model),
    glb = exportModelGlb(modelBytes.toString('utf8'));
  const provenancePath = 'assets/provenance/library-' + slot + '.json';
  const mesh = {
    ...f.content.assets.find((a) => a.kind === 'mesh')!,
    id: mapId(f.source.layers[0].meshResourceId),
    path: 'assets/library/' + slot + '/mesh.glb',
    bytes: glb.bytes.length,
    sha256: hash(glb.bytes),
    provenancePath,
    source: {
      type: 'model-recipe',
      path: modelPath,
      modelId: model.modelId,
      sourceHash: hash(modelBytes),
    },
  };
  const oldAudio = f.content.assets.find((a) => a.kind === 'audio')!,
    audio = {
      ...oldAudio,
      id: mapId(oldAudio.id),
      path: 'assets/library/' + slot + '/audio/neutral.wav',
      provenancePath,
    };
  const files = new Map([
    [modelPath, modelBytes],
    [mesh.path, glb.bytes],
    [audio.path, f.files.get(oldAudio.path)!],
    [provenancePath, json({ version: 'shared-asset-origin/1' })],
  ]);
  const installed = prepareInstalledEffect(
    f.content,
    validateSharedEffect(f.content, f.files),
    [mesh, audio],
    files,
    slot,
    mapId,
  );
  files.set(installed.path, installed.bytes);
  const resources = [mesh, audio].map((a) => ({
    id: a.id,
    kind: a.kind,
    sourceHash: a.sha256,
    projectPath: a.path,
  }));
  const owned: SharedAssetInstallation = {
    libraryId: 'library:neutral',
    assetId: 'asset:effect',
    revision: 1,
    releaseHash: 'a'.repeat(64),
    name: 'Neutral',
    kind: 'effect',
    resourceId: installed.source.effectId,
    identities: Object.fromEntries(ids),
    effect: installed.effect,
    assets: Object.fromEntries([mesh, audio].map((a) => [a.id, hash(json(a))])),
    runtime: Object.fromEntries(resources.map((a) => [a.id, hash(json(a))])),
    files: [...files].map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: hash(bytes),
    })),
  };
  const object = (id: string): SceneObjectDocument => ({
    id,
    name: id,
    enabled: true,
    visible: true,
    locked: false,
    parentId: null,
    order: 0,
    components: [],
  });
  const camera = object('neutral:camera');
  camera.components = [
    {
      id: 'neutral:camera-transform',
      type: 'core:transform3d',
      enabled: true,
      data: { position: zero, rotation: zero, scale: one },
    },
    {
      id: 'neutral:camera-view',
      type: 'render:camera3d',
      enabled: true,
      data: Object.fromEntries(
        NATIVE_CAMERA3D_DESCRIPTOR.fields.map((f) => [
          f.name,
          structuredClone(f.default),
        ]),
      ),
    },
  ];
  const sound = object('neutral:sound');
  sound.components = [
    {
      id: 'neutral:bus',
      type: 'audio:bus',
      enabled: true,
      data: {
        schemaVersion: 'native-audio-bus/1',
        busId: 'bus:master',
        volume: 1,
        muted: false,
      },
    },
    {
      id: 'neutral:listener',
      type: 'audio:listener',
      enabled: true,
      data: { schemaVersion: 'native-audio-listener/1', position: zero },
    },
    {
      id: 'neutral:voice',
      type: 'audio:voice',
      enabled: true,
      data: {
        schemaVersion: 'native-audio-voice/1',
        voiceId: 'voice:original',
        clipId: audio.id,
        busId: 'bus:master',
        anchorTick: 0,
        positionUnits: 0,
        playSequence: 0,
        playing: false,
        loop: false,
        volume: 1,
      },
    },
  ];
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'neutral:scene',
    name: 'Neutral',
    space: '3d',
    objects: [camera, sound],
  };
  const audioBindings: NativeAudioBindingsV2 = {
    version: 'native-audio-bindings/2',
    buses: [
      { id: 'bus:master', key: { object: sound.id, component: 'neutral:bus' } },
    ],
    listener: { object: sound.id, component: 'neutral:listener' },
    voices: [
      {
        id: 'voice:original',
        key: { object: sound.id, component: 'neutral:voice' },
        emitter: null,
      },
    ],
  };
  const runtime = {
    version: 'game-project/10',
    scene: 'scenes/main.game.json',
    registry: 'capabilities/components.json',
    rendering: { version: 'native-scene-render/1' },
    audio: { version: 'native-scene-audio/2', source: 'scripts/audio.json' },
    resource_catalog: 'assets/runtime-catalog.json',
    builtin_components: ['core:transform3d', 'render:camera3d'],
    modules: [{ id: 'neutral:game', source: 'scripts/game.ts' }],
    systems: [
      {
        id: 'neutral:system',
        module: 'neutral:game',
        export: 'tick',
        writable: [{ object: sound.id, component: 'neutral:voice' }],
        object_namespace: null,
      },
    ],
    seed: 7,
    input_actions: {},
  };
  for (const [path, bytes] of files) put(root, path, bytes);
  put(root, 'project.aigame.json', {
    schemaVersion: '1.0.0',
    id: 'neutral:project',
    name: 'Neutral',
    engine: { version: '0.4.0-preview.1', projectFormat: '1.0.0' },
    entry: { scene: runtime.scene },
    templates: [{ id: 'core:game-sdk', version: '2.0.0-preview.10' }],
    targets: ['windows-x86_64'],
    defaultTarget: 'windows-x86_64',
    capabilities: ['3d'],
    paths: {
      assets: 'assets',
      scenes: 'scenes',
      tests: 'tests',
      replays: 'replays',
    },
  });
  put(root, 'assets/library-lock.json', {
    version: 'shared-asset-lock/5',
    installations: [owned],
  });
  put(root, 'assets/asset-manifest.json', {
    schemaVersion: '1.0.0',
    assets: [mesh, audio],
  });
  put(root, 'assets/runtime-catalog.json', {
    version: 'native-resource-catalog/5',
    resources,
  });
  put(root, runtime.scene, scene);
  put(root, 'scripts/runtime.json', runtime);
  put(root, runtime.audio.source, audioBindings);
  put(root, 'scripts/game.ts', Buffer.from('export function tick() {}\n'));
  const input: EffectApplyInput = {
    libraryId: owned.libraryId,
    assetId: owned.assetId,
    expectedSourceHash: installed.effect.sourceHash,
    scenePath: runtime.scene,
    expectedSceneHash: hash(json(scene)),
    systemId: 'neutral:system',
    instanceId: 'effect-instance:neutral',
    slots: Object.fromEntries(
      [
        ...installed.source.layers,
        ...installed.source.audio,
        ...installed.source.lights,
      ].map((c) => [c.id, 1]),
    ),
    busId: 'bus:master',
  };
  const saveScene = () => {
    put(root, runtime.scene, scene);
    input.expectedSceneHash = hash(json(scene));
  };
  return {
    root,
    owned,
    input,
    scene,
    runtime,
    audioBindings,
    installed,
    files,
    saveScene,
    resources,
  };
}
const decode = (file: FileState) =>
  JSON.parse(Buffer.from(file.content!, file.encoding).toString('utf8'));
const apply = (root: string, files: FileState[]) => {
  for (const f of files) {
    assert(f.content !== null);
    put(root, f.path, Buffer.from(f.content, f.encoding));
  }
};
function check(id: string, run: () => void) {
  run();
  checks.push({ id, status: 'PASS' });
  console.log('PASS', id);
}
try {
  check("first-audio-effect-admits-only-complete-candidate-voices", () => {
    const f = fixture("first-audio");
    f.scene.objects[1].components = f.scene.objects[1].components.filter(
      (component) => component.type !== "audio:voice",
    );
    f.runtime.systems[0].writable = [];
    f.audioBindings.voices = [];
    f.input.slots["cue:impact"] = 2;
    f.saveScene();
    put(f.root, "scripts/runtime.json", f.runtime);
    put(f.root, "scripts/audio.json", f.audioBindings);
    const beforeAudio = readFileSync(join(f.root, "scripts/audio.json"));
    const beforeScene = readFileSync(join(f.root, f.runtime.scene));
    const plan = planEffectApply(f.root, f.input);
    const audio = decode(
      plan.after.find((file) => file.path === "scripts/audio.json")!,
    );
    const scene = decode(
      plan.after.find((file) => file.path === f.runtime.scene)!,
    ) as SceneDocument;
    assert.deepEqual(audio.buses, f.audioBindings.buses);
    assert.deepEqual(audio.listener, f.audioBindings.listener);
    assert.equal(audio.voices.length, 2);
    assert.equal(
      new Set(audio.voices.map((voice: { id: string }) => voice.id)).size,
      2,
    );
    for (const voice of audio.voices) {
      const component = scene.objects
        .find((object) => object.id === voice.key.object)
        ?.components.find((component) => component.id === voice.key.component);
      assert.equal(component?.type, "audio:voice");
      assert.equal(component?.data.voiceId, voice.id);
      assert.equal(
        component?.data.clipId,
        f.installed.source.audio[0].clipResourceId,
      );
      assert.equal(component?.data.playing, false);
    }
    assert(
      !scene.objects
        .flatMap((object) => object.components)
        .some((component) => component.id === "neutral:voice"),
    );
    assert.deepEqual(
      decode(plan.before.find((file) => file.path === "scripts/audio.json")!)
        .voices,
      [],
    );
    assert(
      readFileSync(join(f.root, "scripts/audio.json")).equals(beforeAudio),
    );
    assert(readFileSync(join(f.root, f.runtime.scene)).equals(beforeScene));
    assert(!existsSync(join(f.root, "scripts/effects")));
  });
  check(
    "first-audio-candidate-keeps-container-schema-and-identity-rejection",
    () => {
      const variants: Array<{
        id: string;
        alter: (value: NativeAudioBindingsV2) => unknown;
        expected: RegExp;
      }> = [
        {
          id: "missing-voices",
          alter: ({ voices: _voices, ...value }) => value,
          expected: /音频绑定不是已选/,
        },
        { id: "null-source", alter: () => null, expected: /音频绑定不是已选/ },
        { id: "array-source", alter: () => [], expected: /音频绑定不是已选/ },
        {
          id: "null-voices",
          alter: (value) => ({ ...value, voices: null }),
          expected: /音频绑定不是已选/,
        },
        {
          id: "wrong-version",
          alter: (value) => ({ ...value, version: "native-audio-bindings/1" }),
          expected: /Expected exact native-audio-bindings\/2/,
        },
        {
          id: "extra-field",
          alter: (value) => ({ ...value, ignored: true }),
          expected: /Expected exact native-audio-bindings\/2/,
        },
        {
          id: "empty-bus",
          alter: (value) => ({ ...value, buses: [] }),
          expected: /Expected exact native-audio-bindings\/2/,
        },
        {
          id: "invalid-listener",
          alter: (value) => ({
            ...value,
            listener: { object: "neutral:sound" },
          }),
          expected: /Expected exact native-audio-bindings\/2/,
        },
        {
          id: "duplicate-bus",
          alter: (value) => ({
            ...value,
            buses: [...value.buses, ...value.buses],
          }),
          expected: /Invalid or duplicate audio bus/,
        },
      ];
      for (const variant of variants) {
        const f = fixture("first-" + variant.id);
        f.audioBindings.voices = [];
        f.scene.objects[1].components = f.scene.objects[1].components.filter(
          (component) => component.type !== "audio:voice",
        );
        f.saveScene();
        put(f.root, "scripts/audio.json", variant.alter(f.audioBindings));
        const before = readFileSync(join(f.root, "scripts/audio.json"));
        assert.throws(
          () => planEffectApply(f.root, f.input),
          variant.expected,
          variant.id,
        );
        assert(readFileSync(join(f.root, "scripts/audio.json")).equals(before));
        assert(!existsSync(join(f.root, "scripts/effects")));
      }
    },
  );
  check("empty-selected-audio-with-no-added-voices-remains-invalid", () => {
    const f = fixture("no-added-audio");
    const clipId = f.installed.source.audio[0].clipResourceId;
    const clipFile = f.owned.files.find((file) => file.path.endsWith(".wav"))!;
    f.installed.source.audio = [];
    const sourceBytes = json(f.installed.source);
    f.owned.effect!.sourceHash = hash(sourceBytes);
    f.input.expectedSourceHash = hash(sourceBytes);
    const sourceFile = f.owned.files.find(
      (file) => file.path === f.owned.effect!.sourcePath,
    )!;
    sourceFile.sha256 = hash(sourceBytes);
    sourceFile.bytes = sourceBytes.length;
    f.owned.files = f.owned.files.filter((file) => file.path !== clipFile.path);
    delete f.owned.assets[clipId];
    delete f.owned.runtime[clipId];
    delete f.input.slots["cue:impact"];
    f.input.busId = null;
    f.audioBindings.voices = [];
    f.scene.objects[1].components = f.scene.objects[1].components.filter(
      (component) => component.type !== "audio:voice",
    );
    f.saveScene();
    put(f.root, f.owned.effect!.sourcePath, sourceBytes);
    put(f.root, "assets/library-lock.json", {
      version: "shared-asset-lock/5",
      installations: [f.owned],
    });
    put(f.root, "scripts/audio.json", f.audioBindings);
    assert.throws(
      () => planEffectApply(f.root, f.input),
      /Expected exact native-audio-bindings\/2/,
    );
    assert(!existsSync(join(f.root, "scripts/effects")));
  });
  check(
    'reviewed-plan-pins-complete-closure-without-writing-or-auto-trigger',
    () => {
      const f = fixture('plan'),
        beforeScene = readFileSync(join(f.root, f.runtime.scene)),
        beforeScript = readFileSync(join(f.root, 'scripts/game.ts'));
      const plan = planEffectApply(f.root, f.input);
      assert(readFileSync(join(f.root, f.runtime.scene)).equals(beforeScene));
      assert(!existsSync(join(f.root, 'scripts/engine/composite-effect.ts')));
      for (const file of f.owned.files)
        assert(
          plan.before.some(
            (b) =>
              b.path === file.path &&
              hash(Buffer.from(b.content!, b.encoding)) === file.sha256,
          ),
        );
      for (const path of [
        'project.aigame.json',
        'assets/library-lock.json',
        'assets/asset-manifest.json',
        'assets/runtime-catalog.json',
        'scripts/runtime.json',
        'scripts/audio.json',
      ])
        assert(plan.before.some((f) => f.path === path));
      const runtime = decode(
        plan.after.find((b) => b.path === 'scripts/runtime.json')!,
      );
      assert.equal(runtime.systems.length, 1);
      assert.deepEqual(
        runtime.systems[0].writable.slice(0, 1),
        f.runtime.systems[0].writable,
      );
      assert.equal(runtime.systems[0].writable.length, 7);
      assert.equal(runtime.modules.length, 3);
      assert(
        !runtime.builtin_components.some((s: string) => s.startsWith('audio:')),
      );
      assert(
        readFileSync(join(f.root, 'scripts/game.ts')).equals(beforeScript),
      );
      assert.deepEqual(
        decode(plan.after.find((b) => b.path === 'assets/library-lock.json')!),
        { version: 'shared-asset-lock/5', installations: [f.owned] },
      );
      const module = plan.after.find((b) =>
        b.path.startsWith('scripts/effects/'),
      )!;
      const source = Buffer.from(module.content!, module.encoding).toString();
      assert(source.includes('export const prepared'));
      assert(source.includes('export const binding'));
      assert(!source.includes('triggerEffect('));
      assert.deepEqual(plan.data, f.owned);
    },
  );
  check('stale-source-scene-and-runtime-versions-reject-atomically', () => {
    const f = fixture('stale');
    assert.throws(
      () =>
        planEffectApply(f.root, {
          ...f.input,
          expectedSourceHash: '0'.repeat(64),
        }),
      /源已变化/,
    );
    assert.throws(
      () =>
        planEffectApply(f.root, {
          ...f.input,
          expectedSceneHash: '0'.repeat(64),
        }),
      /场景已变化/,
    );
    put(f.root, 'scripts/runtime.json', {
      ...f.runtime,
      version: 'game-project/9',
    });
    assert.throws(() => planEffectApply(f.root, f.input));
    assert(!existsSync(join(f.root, 'scripts/effects')));
  });
  check('installed-files-catalog-and-asset-records-are-exact-guards', () => {
    const f = fixture('guards'),
      file = f.owned.files.find((v) => v.path.endsWith('.wav'))!;
    put(f.root, file.path, Buffer.from('corrupt'));
    assert.throws(() => planEffectApply(f.root, f.input), /依赖已变化/);
    put(f.root, file.path, f.files.get(file.path)!);
    const catalog = {
      version: 'native-resource-catalog/5',
      resources: structuredClone(f.resources),
    };
    catalog.resources[0].sourceHash = 'b'.repeat(64);
    put(f.root, 'assets/runtime-catalog.json', catalog);
    assert.throws(() => planEffectApply(f.root, f.input), /运行资源版本已变化/);
    put(f.root, 'assets/runtime-catalog.json', {
      version: 'native-resource-catalog/5',
      resources: f.resources,
    });
    const assetPath = 'assets/asset-manifest.json',
      manifest = JSON.parse(readFileSync(join(f.root, assetPath), 'utf8'));
    manifest.assets[0].mime = 'bad';
    put(f.root, assetPath, manifest);
    assert.throws(() => planEffectApply(f.root, f.input), /注册记录已变化/);
  });
  check('existing-slots-system-and-recipe-are-never-overwritten', () => {
    const f = fixture('conflicts');
    assert.throws(
      () => planEffectApply(f.root, { ...f.input, systemId: 'system:missing' }),
      /已有/,
    );
    put(
      f.root,
      'scripts/engine/composite-effect.ts',
      Buffer.from('different recipe'),
    );
    assert.throws(
      () => planEffectApply(f.root, f.input),
      /不同版本效果 recipe/,
    );
    const other = fixture('collision');
    other.scene.objects.push({
      ...structuredClone(other.scene.objects[0]),
      id: other.input.instanceId + '/occupied',
    });
    other.saveScene();
    assert.throws(
      () => planEffectApply(other.root, other.input),
      /身份已被占用/,
    );
  });
  check(
    'audio-uses-selected-existing-bus-listener-and-entire-voice-set',
    () => {
      const f = fixture('audio');
      assert.throws(
        () => planEffectApply(f.root, { ...f.input, busId: 'bus:missing' }),
        /已有的音频总线/,
      );
      f.scene.objects[1].enabled = false;
      f.saveScene();
      assert.throws(() => planEffectApply(f.root, f.input), /未启用/);
      f.scene.objects[1].enabled = true;
      f.saveScene();
      const original = structuredClone(f.audioBindings);
      f.audioBindings.voices[0].id = 'voice:wrong';
      put(f.root, 'scripts/audio.json', f.audioBindings);
      assert.throws(
        () => planEffectApply(f.root, f.input),
        /Invalid or duplicate initial voice/,
      );
      put(f.root, 'scripts/audio.json', original);
      const plan = planEffectApply(f.root, f.input),
        after = decode(
          plan.after.find((v) => v.path === 'scripts/audio.json')!,
        );
      assert.deepEqual(after.buses, original.buses);
      assert.deepEqual(after.listener, original.listener);
      assert.deepEqual(after.voices[0], original.voices[0]);
      assert.equal(after.voices.length, 2);
    },
  );
  check('whole-scene-particle-and-point-capacity-is-not-per-instance', () => {
    const f = fixture('capacity');
    const existing = assembleEffectApplication(
      f.installed.source,
      f.input.expectedSourceHash,
      {
        instanceId: 'other:effect',
        slots: { 'layer:smoke': 16, 'cue:impact': 1, 'light:flash': 1 },
        busId: 'bus:master',
      },
    );
    f.scene.objects.push(
      ...existing.objects.filter((o) =>
        o.components.some((c) => c.type === 'render:burst3d'),
      ),
    );
    f.saveScene();
    assert.throws(() => planEffectApply(f.root, f.input), /16 emitters/);
    const particles = fixture('particle-capacity');
    const dense = structuredClone(particles.installed.source);
    dense.layers[0].burst.count = 16;
    dense.layers[0].burst.maxBursts = 4;
    const denseSlots = assembleEffectApplication(
      dense,
      particles.input.expectedSourceHash,
      {
        instanceId: 'other:particles',
        slots: { 'layer:smoke': 4, 'cue:impact': 1, 'light:flash': 1 },
        busId: 'bus:master',
      },
    );
    particles.scene.objects.push(
      ...denseSlots.objects.filter((o) =>
        o.components.some((c) => c.type === 'render:burst3d'),
      ),
    );
    particles.saveScene();
    assert.equal(
      particles.scene.objects.filter((o) =>
        o.components.some((c) => c.type === 'render:burst3d'),
      ).length,
      4,
    );
    assert.throws(
      () => planEffectApply(particles.root, particles.input),
      /256 particles/,
    );
    const p = fixture('point-capacity');
    const lights = assembleEffectApplication(
      p.installed.source,
      p.input.expectedSourceHash,
      {
        instanceId: 'other:points',
        slots: { 'layer:smoke': 1, 'cue:impact': 1, 'light:flash': 4 },
        busId: 'bus:master',
      },
    );
    p.scene.objects.push(
      ...lights.objects.filter((o) =>
        o.components.some((c) => c.type === 'render:point-light'),
      ),
    );
    p.saveScene();
    assert.throws(
      () => planEffectApply(p.root, p.input),
      /At most4 enabled points/,
    );
  });
  check(
    'model-pbr-image-closure-does-not-require-independent-runtime-row',
    () => {
      const f = fixture('pbr-closure');
      const manifestPath = 'assets/asset-manifest.json';
      const manifest = JSON.parse(
        readFileSync(join(f.root, manifestPath), 'utf8'),
      );
      const mesh = manifest.assets.find(
        (a: { kind: string }) => a.kind === 'mesh',
      );
      const model = parseModelRecipe(
        readFileSync(join(f.root, mesh.source.path), 'utf8'),
      );
      const imageId = 'image:installed-pbr',
        path =
          'assets/library/' +
          hash('library:neutral/asset:effect').slice(0, 24) +
          '/pbr.png';
      const bytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
        'base64',
      );
      model.materials[0].baseColorTexture = { resourceId: imageId };
      const modelBytes = json(model);
      mesh.source.sourceHash = hash(modelBytes);
      const image = {
        id: imageId,
        kind: 'image',
        status: 'ready',
        path,
        mime: 'image/png',
        bytes: bytes.length,
        sha256: hash(bytes),
      };
      manifest.assets.push(image);
      f.owned.assets[mesh.id] = hash(json(mesh));
      f.owned.assets[imageId] = hash(json(image));
      const modelFile = f.owned.files.find(
        (row) => row.path === mesh.source.path,
      )!;
      modelFile.bytes = modelBytes.length;
      modelFile.sha256 = hash(modelBytes);
      f.owned.files.push({ path, bytes: bytes.length, sha256: hash(bytes) });
      put(f.root, path, bytes);
      put(f.root, mesh.source.path, modelBytes);
      put(f.root, manifestPath, manifest);
      put(f.root, 'assets/library-lock.json', {
        version: 'shared-asset-lock/5',
        installations: [f.owned],
      });
      assert(!f.resources.some((r) => r.id === imageId));
      const plan = planEffectApply(f.root, f.input);
      assert(
        plan.before.some(
          (row) =>
            row.path === path &&
            hash(Buffer.from(row.content!, row.encoding)) === image.sha256,
        ),
      );
      // This is source closure admission only; it does not re-export/decode the model or image.
      put(f.root, path, Buffer.from('changed image'));
      assert.throws(() => planEffectApply(f.root, f.input), /依赖已变化/);
    },
  );
  check('whole-audio-voice-capacity-uses-original-validator', () => {
    const f = fixture('voices');
    const original = f.scene.objects[1].components.find(
      (c) => c.type === 'audio:voice',
    )!;
    for (let n = 1; n < 128; n++) {
      const component = structuredClone(original);
      component.id = 'neutral:voice-' + n;
      component.data.voiceId = 'voice:original-' + n;
      f.scene.objects[1].components.push(component);
      f.audioBindings.voices.push({
        id: String(component.data.voiceId),
        key: { object: 'neutral:sound', component: component.id },
        emitter: null,
      });
    }
    f.saveScene();
    put(f.root, 'scripts/audio.json', f.audioBindings);
    assert.throws(
      () => planEffectApply(f.root, f.input),
      /Expected exact native-audio-bindings\/2/,
    );
  });
  check('first-apply-only-same-recipe-reused-new-instance-explicit', () => {
    const f = fixture('repeat'),
      plan = planEffectApply(f.root, f.input);
    apply(f.root, plan.after);
    f.input.expectedSceneHash = hash(
      readFileSync(join(f.root, f.input.scenePath)),
    );
    assert.throws(() => planEffectApply(f.root, f.input), /重复应用/);
    const next = planEffectApply(f.root, {
      ...f.input,
      instanceId: 'effect-instance:second',
    });
    assert.equal(
      decode(next.after.find((f) => f.path === 'scripts/runtime.json')!).systems
        .length,
      1,
    );
    const beforeRecipe = next.before.find(
        (f) => f.path === 'scripts/engine/composite-effect.ts',
      )!,
      afterRecipe = next.after.find((f) => f.path === beforeRecipe.path)!;
    assert.deepEqual(afterRecipe, beforeRecipe);
  });
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS_PURE_APPLICATION_PLAN',
      passed: checks.length,
      failed: 0,
      ignored: 0,
      cases: checks,
      scope:
        'Pure reviewed file plans and existing TS render/audio/module admission. No ChangeSet commit, native image decode, game or GPU execution.',
    }),
  );
} catch (error) {
  writeFileSync(
    join(out, 'failure.json'),
    json({
      status: 'FAIL',
      cases: checks,
      error: String(error),
      stack: error instanceof Error ? error.stack : null,
    }),
  );
  throw error;
}
