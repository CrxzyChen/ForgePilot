import type { EffectVersionInstance } from '../studio/contracts/shared-asset-versions.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import { assembleEffectApplication } from '../studio/effects/effect-application.ts';
import {
  effectInstanceLocation,
  effectInstanceModule,
  type EffectAssembly,
} from '../studio/effects/instance-module.ts';
import { rebindEffectInstance } from '../studio/effects/version-change.ts';

import type { EffectSource } from '../studio/contracts/effect-source.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { hash, json } from '../studio/asset-library/files.ts';

const out = resolve(
  process.argv[2] ?? 'artifacts/effect-version-change-' + Date.now(),
);
assert(!existsSync(out), 'Use a new evidence directory.');
mkdirSync(out, { recursive: true });
const cases: Array<{ id: string; status: 'PASS' }> = [];
function check(id: string, run: () => void) {
  run();
  cases.push({ id, status: 'PASS' });
  console.log('PASS', id);
}
const frameworkHash = hash(
  readFileSync('sdk/game-sdk/recipes/composite-effect.ts'),
);
const base = sharedEffectFixture().source;
base.layers[0].burst.surface = 'alpha';
base.layers[0].medium = {
  version: 'native-particle-medium/1',
  softDistance: 0.5,
  density: 0.3,
  lighting: 'smoke',
  scattering: 0.4,
};
const slots = { 'layer:smoke': 1, 'cue:impact': 1, 'light:flash': 1 };
const instanceId = 'instance:effect';
function assembly(source: EffectSource, selected = slots) {
  return assembleEffectApplication(source, hash(json(source)), {
    instanceId,
    slots: selected,
    busId: source.audio.length ? 'bus:scene' : null,
  });
}
function fixture() {
  const prior = assembly(structuredClone(base));
  const source = structuredClone(base);
  source.name = 'Changed source name';
  source.layers[0].meshResourceId = 'mesh:updated';
  source.layers[0].rotation.y = 30;
  source.layers[0].scale.z = 1.5;
  source.layers[0].burst.count = 6;
  source.layers[0].medium!.density = 0.6;
  source.audio[0].clipResourceId = 'audio:updated';
  source.audio[0].volume = 0.4;
  source.audio[0].referenceDistance = 3;
  source.lights[0].light.color = '#80b0ffff';
  source.lights[0].light.radius = 5;
  source.lights[0].light.intensity = 6;
  const next = assembly(source);
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:neutral',
    name: 'Neutral',
    space: '3d',
    objects: structuredClone(prior.objects),
  };
  const moduleBytes = effectInstanceModule(prior, frameworkHash);
  const selection: EffectVersionInstance = {
    kind: 'effect',
    scenePath: 'scenes/main.game.json',
    expectedSceneHash: hash(json(scene)),
    systemId: 'system:effect',
    instanceId,
    slots: { ...slots },
    busId: 'bus:scene',
    expectedSourceHash: prior.sourceHash,
    expectedModuleHash: hash(moduleBytes),
    expectedBindingHash: prior.binding.bindingHash,
    expectedFrameworkHash: frameworkHash,
  };
  return { prior, next, scene, moduleBytes, selection, frameworkHash };
}
function data(scene: SceneDocument, type: string) {
  const components = scene.objects
    .flatMap((o) => o.components)
    .filter((c) => c.type === type);
  assert.equal(components.length, 1, type);
  return components[0].data;
}
// Frozen format from the removed inline code in project.ts, independently retained
// here only as a compatibility oracle, never used for production generation.
function legacyModule(value: EffectAssembly) {
  return Buffer.from(
    "import { prepareEffect, type EffectDefinition, type EffectBindings } from '../engine/composite-effect.ts';\n" +
      'export const sourceHash = ' +
      JSON.stringify(value.sourceHash) +
      ';\n' +
      'export const frameworkHash = ' +
      JSON.stringify(frameworkHash) +
      ';\n' +
      'export const source: EffectDefinition = ' +
      JSON.stringify(value.source) +
      ';\n' +
      'export const binding: EffectBindings = ' +
      JSON.stringify(value.binding) +
      ';\n' +
      'export const prepared = prepareEffect(sourceHash, source, binding);\n',
  );
}
function rejected(input: ReturnType<typeof fixture>, pattern: RegExp) {
  const before = JSON.stringify(input);
  assert.throws(() => rebindEffectInstance(input), pattern);
  assert.equal(
    JSON.stringify(input),
    before,
    'failure may not mutate a passed candidate',
  );
}
try {
  check(
    'single-codegen-preserves-original-byte-format-and-stable-location',
    () => {
      const full = structuredClone(base),
        visual = structuredClone(base);
      full.name = '效果 "quoted" \\ newline\n';
      visual.audio = [];
      visual.lights = [];
      for (const source of [base, full, visual]) {
        const selected = Object.fromEntries(
          [...source.layers, ...source.audio, ...source.lights].map((c) => [
            c.id,
            1,
          ]),
        );
        const value = assembly(source, selected as typeof slots);
        assert(
          effectInstanceModule(value, frameworkHash).equals(
            legacyModule(value),
          ),
        );
      }
      const key = hash(instanceId).slice(0, 24);
      assert.deepEqual(effectInstanceLocation(instanceId), {
        moduleId: 'effect:' + key,
        modulePath: 'scripts/effects/' + key + '.ts',
      });
      assert.throws(() => effectInstanceLocation('not-semantic'));
      assert.throws(() => effectInstanceModule(assembly(base), 'invalid'));
    },
  );
  check(
    'source-leaf-upgrade-preserves-authored-transform-metadata-extra-components-and-inputs',
    () => {
      const f = fixture(),
        object = f.scene.objects[0];
      object.name = 'Authored label';
      object.order = 21;
      object.locked = true;
      object.visible = false;
      object.parentId = 'author:parent';
      f.scene.objects.push({
        id: 'author:parent',
        name: 'Parent',
        enabled: true,
        parentId: null,
        order: 0,
        components: [
          {
            id: 'author:parent/transform',
            type: 'core:transform3d',
            enabled: true,
            data: {
              position: { x: 5, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 0 },
              scale: { x: 1, y: 1, z: 1 },
            },
          },
        ],
      });
      object.components.push({
        id: 'author:note',
        type: 'game:note',
        enabled: false,
        data: { text: 'Keep me' },
      });
      const transform = object.components.find(
        (c) => c.type === 'core:transform3d',
      )!.data;
      (transform.position as { x: number }).x = 17;
      (transform.rotation as { x: number }).x = 9;
      (transform.scale as { x: number }).x = 1.2;
      const before = JSON.stringify(f);
      const result = rebindEffectInstance(f);
      assert.equal(JSON.stringify(f), before);
      assert.notEqual(result.scene, f.scene);
      const changed = result.scene.objects[0];
      assert.deepEqual(
        { ...changed, components: [] },
        { ...object, components: [] },
      );
      assert.deepEqual(changed.components.at(-1), object.components.at(-1));
      assert.deepEqual(result.scene.objects.at(-1), f.scene.objects.at(-1));
      const t = changed.components.find(
        (c) => c.type === 'core:transform3d',
      )!.data;
      assert.deepEqual(t.position, { x: 17, y: 0, z: 0 });
      assert.deepEqual(t.rotation, { x: 9, y: 30, z: 0 });
      assert.deepEqual(t.scale, { x: 1.2, y: 1, z: 1.5 });
      assert.equal(data(result.scene, 'render:mesh3d').mesh, 'mesh:updated');
      assert.equal(data(result.scene, 'render:burst3d').count, 6);
      assert.equal(data(result.scene, 'render:particle-medium').density, 0.6);
      assert.equal(data(result.scene, 'audio:emitter').referenceDistance, 3);
      assert.equal(data(result.scene, 'audio:voice').clipId, 'audio:updated');
      assert.equal(data(result.scene, 'audio:voice').volume, 0.4);
      assert.equal(data(result.scene, 'audio:voice').playSequence, 0);
      assert.deepEqual(data(result.scene, 'render:point-light'), {
        color: '#80b0ffff',
        intensity: 0,
        radius: 5,
      });
      assert.equal(result.changedComponents.length, 7);
      assert.equal(result.previousBindingHash, result.nextBindingHash);
      assert(result.moduleBytes.equals(legacyModule(f.next)));
      assert(!result.moduleBytes.equals(f.moduleBytes));
    },
  );
  check(
    'unchanged-and-already-target-author-values-are-not-overwritten',
    () => {
      const f = fixture(),
        first = rebindEffectInstance(f);
      const again = rebindEffectInstance({ ...f, scene: first.scene });
      assert.deepEqual(again.scene, first.scene);
      assert.equal(again.changedComponents.length, 0);
      const unchanged = fixture();
      unchanged.next = unchanged.prior;
      data(unchanged.scene, 'render:burst3d').count = 12;
      data(unchanged.scene, 'audio:voice').volume = 0.25;
      const result = rebindEffectInstance(unchanged);
      assert.deepEqual(result.scene, unchanged.scene);
      assert.equal(result.changedComponents.length, 0);
      assert(result.moduleBytes.equals(unchanged.moduleBytes));
    },
  );
  check(
    'overlapping-local-source-edits-reject-without-partial-mutation',
    () => {
      for (const mutate of [
        (f: ReturnType<typeof fixture>) => {
          data(f.scene, 'render:burst3d').count = 9;
        },
        (f: ReturnType<typeof fixture>) => {
          data(f.scene, 'audio:voice').clipId = 'audio:local';
        },
        (f: ReturnType<typeof fixture>) => {
          data(f.scene, 'render:particle-medium').density = 0.9;
        },
        (f: ReturnType<typeof fixture>) => {
          (f.scene.objects[0].components[0].data.rotation as { y: number }).y =
            -15;
        },
      ]) {
        const f = fixture();
        mutate(f);
        rejected(f, /字段存在本地修改/);
      }
    },
  );
  check(
    'complete-old-module-source-binding-framework-and-selection-are-proven',
    () => {
      for (const mutate of [
        (f: ReturnType<typeof fixture>) => {
          f.selection.expectedSourceHash = '0'.repeat(64);
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.expectedBindingHash = '0'.repeat(64);
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.expectedFrameworkHash = '0'.repeat(64);
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.expectedModuleHash = '0'.repeat(64);
        },
        (f: ReturnType<typeof fixture>) => {
          f.moduleBytes = Buffer.concat([
            f.moduleBytes,
            Buffer.from('// local edit\n'),
          ]);
          f.selection.expectedModuleHash = hash(f.moduleBytes);
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.slots['layer:smoke'] = 2;
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.busId = 'bus:other';
        },
        (f: ReturnType<typeof fixture>) => {
          f.selection.instanceId = 'instance:other';
        },
      ]) {
        const f = fixture();
        mutate(f);
        rejected(f, /旧源身份|旧绑定|框架版本|完整生成|拓扑/);
      }
    },
  );
  check(
    'changed-cue-slot-component-topology-and-missing-scene-identities-reject',
    () => {
      const removedMedium = fixture(),
        source = structuredClone(removedMedium.next.source);
      delete source.layers[0].medium;
      removedMedium.next = assembly(source);
      rejected(removedMedium, /拓扑/);
      const extraSlot = fixture();
      extraSlot.next = assembly(extraSlot.next.source, {
        ...slots,
        'layer:smoke': 2,
      });
      rejected(extraSlot, /拓扑/);
      const renamed = fixture(),
        renamedSource = structuredClone(renamed.next.source);
      renamedSource.layers[0].id = 'layer:other';
      renamed.next = assembly(renamedSource, {
        'layer:other': 1,
        'cue:impact': 1,
        'light:flash': 1,
      } as unknown as typeof slots);
      rejected(renamed, /拓扑/);
      for (const mutate of [
        (f: ReturnType<typeof fixture>) => {
          f.scene.objects.shift();
        },
        (f: ReturnType<typeof fixture>) => {
          f.scene.objects[0].components.shift();
        },
        (f: ReturnType<typeof fixture>) => {
          f.scene.objects[0].components[0].type = 'core:transform';
        },
        (f: ReturnType<typeof fixture>) => {
          f.scene.objects.push(structuredClone(f.scene.objects[0]));
        },
        (f: ReturnType<typeof fixture>) => {
          f.scene.objects[0].components.push(
            structuredClone(f.scene.objects[0].components[0]),
          );
        },
      ]) {
        const f = fixture();
        mutate(f);
        rejected(f, /不存在|身份|类型|重复/);
      }
      const huge = structuredClone(base);
      huge.layers = Array.from({ length: 5 }, (_, index) => ({
        ...structuredClone(base.layers[0]),
        id: 'layer:budget-' + index,
        burst: {
          ...structuredClone(base.layers[0].burst),
          count: 16,
          maxBursts: 4,
        },
      }));
      assert.throws(() => assembly(huge), { code: 'EFFECT_SOURCE_LIMIT' });
    },
  );
  check(
    'compatible-reverse-version-restores-generated-definition-with-author-edits-retained',
    () => {
      const f = fixture();
      (f.scene.objects[0].components[0].data.position as { z: number }).z = 12;
      const upgraded = rebindEffectInstance(f);
      const reverted = rebindEffectInstance({
        ...f,
        prior: f.next,
        next: f.prior,
        scene: upgraded.scene,
        moduleBytes: upgraded.moduleBytes,
        selection: {
          ...f.selection,
          expectedSourceHash: f.next.sourceHash,
          expectedModuleHash: hash(upgraded.moduleBytes),
          expectedBindingHash: f.next.binding.bindingHash,
        },
      });
      assert.deepEqual(reverted.scene, f.scene);
      assert(reverted.moduleBytes.equals(f.moduleBytes));
      assert.equal(
        reverted.changedComponents.length,
        upgraded.changedComponents.length,
      );
    },
  );
  writeFileSync(
    join(out, 'result.json'),
    json({
      status: 'PASS_PURE_EFFECT_REBIND',
      passed: cases.length,
      failed: 0,
      ignored: 0,
      cases,
      scope:
        'Exact generated module compatibility, typed compatible rebinding and source-leaf merge only. File transaction, full candidate compilation, native readiness and ordinary playback NOT_RUN.',
    }),
  );
} catch (error) {
  writeFileSync(
    join(out, 'failure.json'),
    json({
      status: 'FAIL',
      passed: cases.length,
      failed: 1,
      cases,
      error: String(error),
      stack: error instanceof Error ? error.stack : null,
    }),
  );
  throw error;
}
