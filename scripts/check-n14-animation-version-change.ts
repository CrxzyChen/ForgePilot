import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import {
  rebindAnimationInstances,
  type AnimationRebindInput,
} from '../studio/asset-library/animation-version-change.ts';
import { compileNativeAnimation } from '../studio/compiler/native-animation.ts';
import { compileNativeAnimationSkins } from '../studio/compiler/native-animation-skins.ts';
import type { NativeOpenCommand } from '../studio/contracts/compiled-project.ts';
import { hash } from '../studio/asset-library/files.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/animation-version-change-' + Date.now(),
);
assert(
  !existsSync(out),
  'Use a fresh result directory; do not overwrite a failure.',
);
mkdirSync(out, { recursive: true });
const sources = Object.fromEntries(
  [
    'studio/asset-library/animation-version-change.ts',
    'studio/contracts/shared-asset-versions.ts',
    'scripts/check-n14-animation-version-change.ts',
    'scripts/shared-animation-fixture.ts',
    'studio/compiler/native-animation.ts',
    'studio/compiler/native-animation-skins.ts',
    'studio/animation/animation-instance.ts',
    'docs/development/contracts/C11-A2-VERSION-TRANSITION.md',
  ].map((path) => [path, hash(readFileSync(path))]),
);
const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
  [];
function check(id: string, run: () => void) {
  try {
    run();
    cases.push({ id, status: 'PASS' });
    console.log('PASS', id);
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
    throw error;
  }
}
function fixture(): AnimationRebindInput {
  const f = sharedAnimationFixture(),
    priorSource = f.source,
    nextSource = structuredClone(priorSource);
  nextSource.clips[0]!.durationTicks += 10;
  nextSource.clips[0]!.tracks[0]!.keys[0]!.value[0] += 0.125;
  nextSource.skins[0]!.meshResourceId = 'asset:mesh-r2';
  const priorPackage = f.content.animation!,
    nextPackage = {
      ...priorPackage,
      sourcePath: 'animations/library/example/next.animation.json',
      sourceHash: hash(JSON.stringify(nextSource)),
      meshResourceId: 'asset:mesh-r2',
    };
  const clockKey = { object: 'test:clock', component: 'test:clock/component' },
    skinKey = { object: 'test:mesh', component: 'test:mesh/derived-skin' },
    instanceId = 'animation-instance:neutral';
  return {
    priorSource,
    nextSource,
    priorPackage,
    nextPackage,
    selections: [
      {
        kind: 'animation',
        scenePath: 'scenes/main.game.json',
        expectedSceneHash: 'a'.repeat(64),
        instanceId,
        clockKey,
        skinKeys: [skinKey],
        expectedSourceHash: priorPackage.sourceHash,
        expectedClockCatalogHash: 'b'.repeat(64),
        expectedSkinCatalogHash: 'c'.repeat(64),
      },
    ],
    scene: {
      schemaVersion: '2.0.0-alpha.1',
      id: 'scene:neutral',
      name: 'Neutral',
      space: '3d',
      objects: [
        {
          id: clockKey.object,
          name: 'Clock',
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
                instanceId,
                animationId: priorSource.animationId,
                clipId: priorSource.clips[0]!.id,
                simulationTicksPerSecond: 60,
                anchorTick: 17,
                positionTick: 80.5,
                speedNumerator: 3,
                speedDenominator: 2,
                playing: false,
                loop: false,
              },
            },
            {
              id: 'test:business',
              type: 'test:controller',
              enabled: true,
              data: { script: 'scripts/game.ts', untouched: true },
            },
          ],
        },
        {
          id: skinKey.object,
          name: 'Mesh',
          enabled: true,
          parentId: null,
          order: 1,
          components: [
            {
              id: 'test:mesh/component',
              type: 'render:mesh3d',
              enabled: true,
              data: {
                mesh: priorPackage.meshResourceId,
                material: 'material:untouched',
              },
            },
            {
              id: 'test:transform',
              type: 'core:transform3d',
              enabled: true,
              data: { position: { x: 7, y: 8, z: 9 } },
            },
          ],
        },
      ],
    },
    clocks: {
      version: 'native-animation-clocks/1',
      catalog: [
        {
          id: priorSource.animationId,
          ticks_per_second: priorSource.ticksPerSecond,
          clips: priorSource.clips.map((c) => ({
            id: c.id,
            duration_ticks: c.durationTicks,
          })),
        },
      ],
      bindings: [
        { id: instanceId, key: clockKey, animation: priorSource.animationId },
      ],
    },
    skins: {
      version: 'native-animation-skins/1',
      bindings: [
        {
          ...skinKey,
          instance: instanceId,
          sourcePath: priorPackage.sourcePath,
          sourceHash: priorPackage.sourceHash,
          skinId: priorPackage.skinId,
        },
      ],
    },
  };
}
function rejected(edit: (input: AnimationRebindInput) => void) {
  const input = fixture();
  edit(input);
  const before = structuredClone(input);
  assert.throws(() => rebindAnimationInstances(input));
  assert.deepEqual(input, before, 'A rejected plan may not mutate any input.');
}

try {
  check(
    'independent-clock-mesh-keys-preserve-business-and-clock-parameters',
    () => {
      const input = fixture(),
        before = structuredClone(input),
        output = rebindAnimationInstances(input);
      assert.deepEqual(input, before);
      const expectedScene = structuredClone(input.scene);
      expectedScene.objects[1]!.components[0]!.data.mesh =
        input.nextPackage.meshResourceId;
      assert.deepEqual(output.scene, expectedScene);
      assert.deepEqual(output.clocks.bindings, input.clocks.bindings);
      assert.deepEqual(
        output.clocks.catalog[0]!.clips,
        input.nextSource.clips.map((c) => ({
          id: c.id,
          duration_ticks: c.durationTicks,
        })),
      );
      assert.deepEqual(output.skins.bindings[0], {
        ...input.skins.bindings[0],
        sourcePath: input.nextPackage.sourcePath,
        sourceHash: input.nextPackage.sourceHash,
      });
      output.scene.objects[0]!.name = 'mutated output';
      assert.deepEqual(input, before, 'No shared mutable output references.');
    },
  );
  check('result-enters-existing-clock-and-skin-compilers', () => {
    const input = fixture(),
      output = rebindAnimationInstances(input);
    const components: NativeOpenCommand['components'] =
      output.scene.objects.flatMap((object) =>
        object.components.map(
          (c) =>
            [
              { object: object.id, component: c.id },
              { component_type: c.type, enabled: c.enabled, value: c.data },
            ] as NativeOpenCommand['components'][number],
        ),
      );
    const admitted = compileNativeAnimation(output.clocks, components);
    const result = compileNativeAnimationSkins(
      output.skins,
      admitted,
      components,
      [
        {
          id: 'asset:mesh-r2',
          kind: 'mesh',
          projectPath: 'assets/next.glb',
          sourceHash: 'd'.repeat(64),
        },
      ],
      (path) => {
        assert.equal(path, input.nextPackage.sourcePath);
        return JSON.stringify(input.nextSource);
      },
    );
    assert.equal(result.work.bindings, 1);
    assert.equal(result.work.sourceReads, 1);
  });
  check('explicit-old-release-rebind-restores-authored-bindings', () => {
    const input = fixture(),
      output = rebindAnimationInstances(input);
    const back = rebindAnimationInstances({
      ...input,
      ...output,
      priorSource: input.nextSource,
      nextSource: input.priorSource,
      priorPackage: input.nextPackage,
      nextPackage: input.priorPackage,
      selections: input.selections.map((s) => ({
        ...s,
        expectedSourceHash: input.nextPackage.sourceHash,
      })),
    });
    assert.deepEqual(back, {
      scene: input.scene,
      clocks: input.clocks,
      skins: input.skins,
    });
  });
  check('duplicate-selections-clock-and-skin-keys-fail-atomically', () => {
    rejected((x) => x.selections.push(structuredClone(x.selections[0]!)));
    rejected((x) =>
      x.selections[0]!.skinKeys.push(
        structuredClone(x.selections[0]!.skinKeys[0]!),
      ),
    );
    rejected((x) =>
      x.clocks.bindings.push(structuredClone(x.clocks.bindings[0]!)),
    );
    rejected((x) =>
      x.skins.bindings.push(structuredClone(x.skins.bindings[0]!)),
    );
  });
  check('selected-clock-and-skin-identity-pins-must-match', () => {
    rejected((x) => {
      x.selections[0]!.clockKey.component = 'test:missing';
    });
    rejected((x) => {
      x.selections[0]!.expectedSourceHash = 'e'.repeat(64);
    });
    rejected((x) => {
      x.skins.bindings[0]!.sourceHash = 'e'.repeat(64);
    });
    rejected((x) => {
      x.skins.bindings[0]!.sourcePath = 'animations/other.animation.json';
    });
    rejected((x) => {
      x.skins.bindings[0]!.instance = 'animation-instance:other';
    });
    rejected((x) => {
      x.scene.objects[1]!.components[0]!.data.mesh = 'asset:other';
    });
    rejected((x) => {
      x.scene.objects[1]!.components.push({
        id: 'test:mesh/derived-skin',
        type: 'test:occupied',
        enabled: true,
        data: {},
      });
    });
  });
  check(
    'unselected-shared-clock-and-old-hash-skin-cannot-inherit-upgrade',
    () => {
      rejected((x) => {
        x.clocks.bindings.push({
          ...x.clocks.bindings[0]!,
          id: 'animation-instance:other',
          key: { object: 'test:other', component: 'test:other/clock' },
        });
      });
      rejected((x) => {
        x.skins.bindings.push({
          ...x.skins.bindings[0]!,
          object: 'test:other',
          component: 'test:other/skin',
          instance: 'animation-instance:other',
        });
      });
      rejected((x) => {
        x.skins.bindings.push({
          ...x.skins.bindings[0]!,
          object: 'test:other',
          component: 'test:other/skin',
          sourceHash: 'e'.repeat(64),
          sourcePath: 'animations/other.animation.json',
        });
      });
    },
  );
  check('all-explicit-mesh-bindings-of-one-clock-migrate', () => {
    const input = fixture(),
      second = structuredClone(input.scene.objects[1]!);
    second.id = 'test:mesh-two';
    second.components.forEach((c) => {
      c.id += '-two';
    });
    input.scene.objects.push(second);
    const skinKey = {
      object: second.id,
      component: 'test:mesh-two/derived-skin',
    };
    input.selections[0]!.skinKeys.push(skinKey);
    input.skins.bindings.push({ ...input.skins.bindings[0]!, ...skinKey });
    const output = rebindAnimationInstances(input);
    assert(
      output.skins.bindings.every(
        (b) => b.sourceHash === input.nextPackage.sourceHash,
      ),
    );
    assert.equal(
      output.scene.objects[2]!.components[0]!.data.mesh,
      input.nextPackage.meshResourceId,
    );
  });
  check('local-skin-clip-bone-and-part-identities-are-not-retargeted', () => {
    rejected((x) => {
      x.nextSource.animationId = 'animation:other';
    });
    rejected((x) => {
      x.nextSource.skins[0]!.id = 'skin:other';
    });
    rejected((x) => {
      x.nextSource.skins[0]!.meshPartId = 'part:other';
    });
    rejected((x) => {
      x.nextSource.clips.pop();
    });
    rejected((x) => {
      x.nextSource.skeletons[0]!.bones.pop();
    });
    rejected((x) => {
      x.nextSource.skins[0]!.vertices.pop();
    });
  });
  check('invalid-clock-parameters-are-rejected-not-reset', () => {
    rejected((x) => {
      x.scene.objects[0]!.components[0]!.data.speedDenominator = 0;
    });
    rejected((x) => {
      x.scene.objects[0]!.components[0]!.data.positionTick = -1;
    });
    rejected((x) => {
      x.scene.objects[0]!.components[0]!.data.clipId = 'clip:missing';
    });
    rejected((x) => {
      x.clocks.catalog[0]!.clips[0]!.duration_ticks += 1;
    });
  });
  check('bounded-selection-and-authored-version-contract-stay-explicit', () => {
    rejected((x) => {
      x.selections = [];
    });
    rejected((x) => {
      x.selections = Array.from({ length: 65 }, () =>
        structuredClone(x.selections[0]!),
      );
    });
    rejected((x) => {
      x.selections[0]!.skinKeys = [];
    });
    rejected((x) => {
      x.selections[0]!.skinKeys = Array.from({ length: 65 }, () => ({
        object: 'test:mesh',
        component: 'test:skin',
      }));
    });
    rejected((x) => {
      x.clocks.version = 'native-animation-clocks/7';
    });
    rejected((x) => {
      x.nextSource.skins.push(structuredClone(x.nextSource.skins[0]!));
    });
  });
} finally {
  const sourceChanges = Object.entries(sources)
    .filter(([path, digest]) => hash(readFileSync(path)) !== digest)
    .map(([path]) => path);
  writeFileSync(
    join(out, 'result.json'),
    JSON.stringify(
      {
        status:
          cases.length === 10 &&
          cases.every((c) => c.status === 'PASS') &&
          !sourceChanges.length
            ? 'PASS_PURE_TYPED_REBIND'
            : 'FAIL',
        cases,
        passed: cases.filter((c) => c.status === 'PASS').length,
        failed: cases.filter((c) => c.status === 'FAIL').length,
        ignored: 0,
        sources,
        sourceChanges,
        scope:
          'Pure typed authoring rebind and existing clock/skin compiler admission only. No native model publication, transaction, windows, live session migration or performance qualification.',
      },
      null,
      2,
    ) + '\n',
  );
  assert.deepEqual(sourceChanges, []);
}
