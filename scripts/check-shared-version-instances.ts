import type { FileState } from '../studio/contracts/project-transaction.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { discoverVersionInstances } from '../studio/asset-library/version-instances.ts';
import {
  executeSharedAssetOperation,
  validateSharedAssetOperation,
} from '../studio/asset-library/operations.ts';
import { planVersionBindings } from '../studio/asset-library/project-version-change.ts';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import { assembleEffectApplication } from '../studio/effects/effect-application.ts';
import {
  effectInstanceLocation,
  effectInstanceModule,
} from '../studio/effects/instance-module.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import type { SharedAssetInstallation } from '../studio/contracts/shared-assets.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/shared-version-instances-' + Date.now(),
);
assert(!existsSync(out), 'Preserve earlier failures.');
mkdirSync(out, { recursive: true });
const cases: string[] = [];
const libraryId = 'library:neutral',
  assetId = 'asset:neutral',
  releaseHash = 'a'.repeat(64);
const recipePath = resolve('sdk/game-sdk/recipes/composite-effect.ts'),
  recipe = readFileSync(recipePath);
const host = { recipePath };
const input = { assetId, expectedInstalledHash: releaseHash };
const scenePath = 'scenes/main.game.json';
const put = (root: string, path: string, value: Buffer | object) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), Buffer.isBuffer(value) ? value : json(value));
};
const get = (root: string, path: string) => readFileSync(join(root, path));
const parsed = (root: string, path: string) =>
  JSON.parse(get(root, path).toString('utf8'));
const check = async (
  name: string,
  run: (root: string) => void | Promise<void>,
) => {
  const root = join(out, String(cases.length));
  mkdirSync(root);
  await run(root);
  cases.push(name);
  console.log('PASS', name);
};
function owner(
  root: string,
  kind: 'animation' | 'effect',
  source: { animationId?: string; effectId?: string },
  descriptor: object,
  path: string,
  bytes: Buffer,
  mesh?: string,
) {
  const prior = {
    libraryId,
    assetId,
    revision: 1,
    releaseHash,
    name: 'Neutral',
    kind,
    resourceId: source.animationId ?? source.effectId!,
    identities: {},
    assets: mesh ? { [mesh]: 'b'.repeat(64) } : {},
    runtime: mesh ? { [mesh]: 'c'.repeat(64) } : {},
    files: [{ path, bytes: bytes.length, sha256: hash(bytes) }],
    [kind]: descriptor,
  } as SharedAssetInstallation;
  put(root, path, bytes);
  put(root, 'assets/library-lock.json', {
    version: 'shared-asset-lock/5',
    installations: [prior],
  });
  return prior;
}
function effect(root: string, count = 2) {
  const source = sharedEffectFixture().source,
    bytes = json(source),
    sourceHash = hash(bytes);
  const path =
    'effects/library/' +
    hash(libraryId + '/' + assetId).slice(0, 24) +
    '/neutral.effect.json';
  const prior = owner(
    root,
    'effect',
    source,
    { version: 'shared-effect-package/1', sourcePath: path, sourceHash },
    path,
    bytes,
  );
  const assemblies = Array.from({ length: count }, (_, i) =>
    assembleEffectApplication(source, sourceHash, {
      instanceId: 'instance:effect-' + i,
      slots: Object.fromEntries(
        [...source.layers, ...source.audio, ...source.lights].map((c) => [
          c.id,
          1,
        ]),
      ),
      busId: 'bus:scene',
    }),
  );
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:main',
    name: 'Neutral',
    space: '3d',
    objects: assemblies.flatMap((a) => a.objects),
  };
  const runtime = {
    version: 'game-project/10',
    scene: scenePath,
    modules: assemblies.map((a) => {
      const l = effectInstanceLocation(
        a.binding.bursts[0].id.split('/').slice(0, -2).join('/'),
      );
      put(root, l.modulePath, effectInstanceModule(a, hash(recipe)));
      return { id: l.moduleId, source: l.modulePath };
    }),
    systems: [
      { id: 'system:effects', writable: assemblies.flatMap((a) => a.writable) },
    ],
    audio: { version: 'native-scene-audio/2', source: 'audio/bindings.json' },
  };
  put(root, scenePath, scene);
  put(root, 'scripts/runtime.json', runtime);
  put(root, 'audio/bindings.json', {
    voices: assemblies.flatMap((a) => a.voices),
  });
  put(root, 'scripts/engine/composite-effect.ts', recipe);
  return { prior, source, path, scene, runtime, assemblies };
}
function animation(root: string) {
  const f = sharedAnimationFixture(),
    source = f.source,
    bytes = json(source),
    path =
      'animations/library/' +
      hash(libraryId + '/' + assetId).slice(0, 24) +
      '/neutral.animation.json';
  const prior = owner(
    root,
    'animation',
    source,
    { ...f.content.animation!, sourcePath: path, sourceHash: hash(bytes) },
    path,
    bytes,
    f.content.animation!.meshResourceId,
  );
  const clockKey = { object: 'object:clock', component: 'component:clock' },
    skinKey = { object: 'object:mesh', component: 'component:derived-skin' },
    instance = 'animation-instance:neutral';
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:main',
    name: 'Animation',
    space: '3d',
    objects: [
      {
        id: clockKey.object,
        name: 'Independent clock',
        enabled: true,
        parentId: null,
        order: 0,
        components: [
          {
            id: clockKey.component,
            type: 'animation:clock',
            enabled: true,
            data: {
              schemaVersion: '1.0.0',
              instanceId: instance,
              animationId: source.animationId,
              clipId: source.clips[0].id,
              simulationTicksPerSecond: 60,
              anchorTick: 17,
              positionTick: 80.5,
              speedNumerator: 3,
              speedDenominator: 2,
              playing: false,
              loop: false,
            },
          },
        ],
      },
      {
        id: skinKey.object,
        name: 'Independent skin',
        enabled: true,
        parentId: null,
        order: 1,
        components: [
          {
            id: 'component:mesh',
            type: 'render:mesh3d',
            enabled: true,
            data: { mesh: f.content.animation!.meshResourceId, material: '' },
          },
        ],
      },
    ],
  };
  const clocks = {
    version: 'native-animation-clocks/1',
    catalog: [
      {
        id: source.animationId,
        ticks_per_second: source.ticksPerSecond,
        clips: source.clips.map((c) => ({
          id: c.id,
          duration_ticks: c.durationTicks,
        })),
      },
    ],
    bindings: [{ id: instance, key: clockKey, animation: source.animationId }],
  };
  const skins = {
    version: 'native-animation-skins/1',
    bindings: [
      {
        ...skinKey,
        instance,
        sourcePath: path,
        sourceHash: hash(bytes),
        skinId: source.skins[0].id,
      },
    ],
  };
  put(root, scenePath, scene);
  put(root, 'animations/clocks.json', clocks);
  put(root, 'animations/skins.json', skins);
  put(root, 'scripts/runtime.json', {
    version: 'game-project/9',
    scene: scenePath,
    modules: [],
    systems: [],
    animation: {
      version: 'native-scene-animation/2',
      source: 'animations/clocks.json',
      skins: 'animations/skins.json',
    },
  });
  return { prior, source, path, scene, clocks, skins, clockKey, skinKey };
}
try {
  await check(
    'effect-canonical-multiple-cue-pins-readonly-and-unselected-protection',
    (root) => {
      const f = effect(root),
        before = get(root, scenePath),
        r = discoverVersionInstances(root, libraryId, input, host);
      assert.equal(r.conflicts.length, 0);
      assert.equal(r.candidates.length, 2);
      assert(get(root, scenePath).equals(before));
      for (const row of r.candidates) {
        assert.equal(row.selection.kind, 'effect');
        if (row.selection.kind !== 'effect') throw Error('kind');
        assert.equal(
          row.selection.expectedSourceHash,
          f.prior.effect!.sourceHash,
        );
        assert.equal(row.selection.systemId, 'system:effects');
        assert.equal(row.selection.busId, 'bus:scene');
        assert.equal(
          row.selection.expectedModuleHash,
          hash(get(root, effectInstanceLocation(row.instanceId).modulePath)),
        );
      }
    },
  );
  await check(
    'generated-module-edit-and-duplicate-registration-reject-without-execution',
    (root) => {
      const f = effect(root, 1),
        p = f.runtime.modules[0].source;
      put(
        root,
        p,
        Buffer.concat([
          get(root, p),
          Buffer.from('throw new Error("must not execute");\n'),
        ]),
      );
      assert(
        discoverVersionInstances(root, libraryId, input, host).conflicts
          .length > 0,
      );
      put(root, p, effectInstanceModule(f.assemblies[0], hash(recipe)));
      f.runtime.modules.push(f.runtime.modules[0]);
      put(root, 'scripts/runtime.json', f.runtime);
      assert(
        discoverVersionInstances(root, libraryId, input, host).conflicts
          .length > 0,
      );
    },
  );
  await check(
    'permissions-framework-and-voice-component-identity-remain-strict',
    (root) => {
      const f = effect(root, 1);
      f.runtime.systems.push({
        id: 'system:other',
        writable: [f.runtime.systems[0].writable[0]],
      });
      put(root, 'scripts/runtime.json', f.runtime);
      assert(
        discoverVersionInstances(root, libraryId, input, host).conflicts
          .length > 0,
      );
      f.runtime.systems.pop();
      put(root, 'scripts/runtime.json', f.runtime);
      put(
        root,
        'scripts/engine/composite-effect.ts',
        Buffer.from('locally changed'),
      );
      assert(
        discoverVersionInstances(root, libraryId, input, host).conflicts
          .length > 0,
      );
      put(root, 'scripts/engine/composite-effect.ts', recipe);
      f.scene.objects
        .flatMap((o) => o.components)
        .find((c) => c.type === 'audio:voice')!.data.voiceId = 'voice:wrong';
      put(root, scenePath, f.scene);
      assert(
        discoverVersionInstances(root, libraryId, input, host).conflicts
          .length > 0,
      );
    },
  );
  await check(
    'stale-installed-release-source-edit-and-unsafe-input-refuse',
    (root) => {
      const f = effect(root, 1);
      assert.throws(() =>
        discoverVersionInstances(
          root,
          libraryId,
          { ...input, expectedInstalledHash: 'f'.repeat(64) },
          host,
        ),
      );
      assert.throws(() =>
        validateSharedAssetOperation('projectVersionInstances', {
          ...input,
          recipePath,
        }),
      );
      put(root, f.path, Buffer.concat([get(root, f.path), Buffer.from(' ')]));
      assert.throws(() =>
        discoverVersionInstances(root, libraryId, input, host),
      );
    },
  );
  await check(
    'animation-independent-keys-complete-pins-and-clock-state-readonly',
    (root) => {
      const f = animation(root),
        before = get(root, scenePath),
        r = discoverVersionInstances(root, libraryId, input, {});
      assert.equal(r.conflicts.length, 0);
      assert.equal(r.candidates.length, 1);
      const selection = r.candidates[0].selection;
      assert.equal(selection.kind, 'animation');
      if (selection.kind !== 'animation') throw Error('kind');
      assert.deepEqual(selection.clockKey, f.clockKey);
      assert.deepEqual(selection.skinKeys, [f.skinKey]);
      assert.equal(
        selection.expectedSkinCatalogHash,
        hash(get(root, 'animations/skins.json')),
      );
      assert(get(root, scenePath).equals(before));
      const extra = structuredClone(f.clocks.bindings[0]);
      extra.id = 'instance:other';
      extra.key = { object: 'object:other', component: 'component:other' };
      f.clocks.bindings.push(extra);
      put(root, 'animations/clocks.json', f.clocks);
      assert(
        discoverVersionInstances(root, libraryId, input, {}).conflicts.length >
          0,
      );
      const guard = (p: string) => get(root, p);
      assert.throws(() =>
        planVersionBindings(
          f.prior,
          f.prior,
          {
            version: 'shared-asset-version-change/1',
            instances: [
              {
                ...selection,
                expectedClockCatalogHash: hash(
                  get(root, 'animations/clocks.json'),
                ),
              },
            ],
          },
          new Map<string, FileState>(),
          new Map(),
          guard,
          {},
        ),
      );
    },
  );
  await check(
    'animation-stale-skin-orphan-and-direct-contract-not-guessed',
    (root) => {
      const f = animation(root);
      f.skins.bindings[0].sourceHash = 'e'.repeat(64);
      put(root, 'animations/skins.json', f.skins);
      assert(
        discoverVersionInstances(root, libraryId, input, {}).conflicts.length >
          0,
      );
      f.clocks.bindings = [];
      put(root, 'animations/clocks.json', f.clocks);
      assert(
        discoverVersionInstances(root, libraryId, input, {}).conflicts.length >
          0,
      );
      put(root, 'scripts/runtime.json', {
        version: 'game-project/9',
        scene: scenePath,
        modules: [],
        systems: [],
      });
      f.scene.objects[1].components.push({
        id: 'component:direct',
        type: 'render:animation',
        enabled: true,
        data: { sourcePath: f.path },
      });
      put(root, scenePath, f.scene);
      assert(
        discoverVersionInstances(root, libraryId, input, {}).conflicts.length >
          0,
      );
    },
  );
  await check('empty-installed-copy-and-bounded-untrusted-module', (root) => {
    const f = effect(root, 0);
    let r = discoverVersionInstances(root, libraryId, input, host);
    assert.equal(r.candidates.length, 0);
    assert.equal(r.conflicts.length, 0);
    f.runtime.modules.push({
      id: 'effect:unknown',
      source: 'scripts/effects/unknown.ts',
    });
    put(root, 'scripts/runtime.json', f.runtime);
    put(root, 'scripts/effects/unknown.ts', Buffer.alloc(1024 * 1024 + 1));
    r = discoverVersionInstances(root, libraryId, input, host);
    assert(r.conflicts.length > 0);
    assert.equal(r.candidates.length, 0);
  });
  await check(
    'worker-operation-uses-trusted-library-project-and-no-store-or-native',
    async (root) => {
      effect(root, 1);
      const reply = await executeSharedAssetOperation(
        {
          kind: 'shared-assets',
          requestId: 'discovery',
          libraryRoot: join(root, 'nonexistent-library'),
          libraryId,
          projectRoot: root,
          inspectorExecutable: join(root, 'does-not-exist.exe'),
          effectRecipePath: recipePath,
          operation: 'projectVersionInstances',
          input,
        },
        new AbortController().signal,
      );
      assert.equal(reply.requestId, 'discovery');
      assert.equal(
        (reply.value as { candidates: unknown[] }).candidates.length,
        1,
      );
      assert(!existsSync(join(root, 'nonexistent-library')));
    },
  );
  const sources = Object.fromEntries(
    [
      'studio/asset-library/version-instances.ts',
      'studio/asset-library/operations.ts',
      'studio/electron/shared-asset-controller.ts',
      'studio/contracts/library-manager.ts',
      'studio/asset-library/project-version-change.ts',
      'studio/effects/instance-module.ts',
      'studio/asset-library/animation-version-change.ts',
      'scripts/check-shared-version-instances.ts',
    ].map((p) => [p, hash(readFileSync(p))]),
  );
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS_PURE_DISCOVERY_SCOPE',
      passed: cases.length,
      failed: 0,
      ignored: 0,
      cases,
      sources,
      scope:
        'Real readonly project files, canonical helpers and worker operation; no native compiler, UI, migration transaction or target compatibility qualification.',
    }),
  );
} catch (error) {
  writeFileSync(
    join(out, 'failure.json'),
    json({
      cases,
      error: String(error),
      stack: error instanceof Error ? error.stack : null,
    }),
  );
  throw error;
}
