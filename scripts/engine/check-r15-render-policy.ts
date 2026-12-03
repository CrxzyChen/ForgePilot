import assert from 'node:assert/strict';
import {
  parseNativeMaterialPolicy,
  parseNativeRenderLight,
  parseNativeRenderSelection,
  validateNativeLightCatalog,
} from '../../studio/resource-validation/native-render-policy.ts';
import type { NativeAffine3D } from '../../studio/contracts/session-data.ts';
import type { RuntimeAssetReference } from '../../studio/contracts/runtime-session-protocol.ts';
import { runEngineGate } from './evidence.ts';

const world: NativeAffine3D = [1, 0, 0, 0, 1, 0, 0, 0, 1, 12, 8, -8];
const point = {
  kind: 'point',
  color: '#ffffff',
  intensity: 4,
  ambientIntensity: 0,
  radius: 20,
};
const directional = {
  kind: 'directional',
  color: '#ffffff',
  intensity: 1,
  ambientIntensity: 0.22,
  direction: [1, -2, 1],
  shadow: { resolution: 1024, near: 0.1, far: 100, bias: 0.001, pcfKernel: 3 },
};
const asset: RuntimeAssetReference = {
  id: 'image:r15',
  kind: 'image',
  projectPath: 'assets/image.png',
  sourceHash: 'a'.repeat(64),
};
const resources = new Map([[asset.id, asset]]);
const material = {
  mode: 'pbr',
  alpha: 'opaque',
  cutoff: 0.5,
  metallic: 0.25,
  roughness: 0.7,
  color: '#ffffff',
  doubleSided: false,
  textures: { baseColor: asset.id },
};
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'render-policy',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'detached-four-point-one-directional-normalized-affine-and-explicit-selection',
      run() {
        assert.equal(
          parseNativeRenderSelection(undefined, 'game-project/7'),
          undefined,
        );
        assert.deepEqual(
          parseNativeRenderSelection(
            { version: 'native-scene-render/1' },
            'game-project/9',
          ),
          { version: 'native-scene-render/1' },
        );
        const lights = Array.from({ length: 4 }, (_, i) =>
          parseNativeRenderLight(
            'light:point-' + i,
            'object:point-' + i,
            point,
            world,
          ),
        );
        const light = parseNativeRenderLight(
          'light:directional',
          'object:directional',
          directional,
          world,
        );
        assert.equal(light.kind, 'directional');
        assert.deepEqual(light.direction, [
          1 / Math.sqrt(6),
          -2 / Math.sqrt(6),
          1 / Math.sqrt(6),
        ]);
        lights.push(light);
        assert.deepEqual(validateNativeLightCatalog(lights), {
          point: 4,
          directional: 1,
          shadows: 1,
        });
        assert.equal(lights[0]!.kind, 'point');
        if (lights[0]!.kind === 'point')
          assert.deepEqual(lights[0]!.position, [12, 8, -8]);
        const input = structuredClone(point),
          matrix = [...world] as NativeAffine3D;
        const detached = parseNativeRenderLight(
          'light:detached',
          'object:detached',
          input,
          matrix,
        );
        input.radius = 1;
        matrix[9] = -1;
        assert.equal(detached.kind, 'point');
        if (detached.kind === 'point') {
          assert.equal(detached.radius, 20);
          assert.equal(detached.position[0], 12);
        }
        return {
          lights,
          sourceOwnership: 'DETACHED_VALUES_ONLY',
          targetRendering: 'NOT_IMPLEMENTED',
          scope:
            'Pure parsing and budgets, no backend admission or rendered success',
        };
      },
    },
    {
      id: 'actual-pbr-toon-opaque-mask-resources-and-independent-values',
      run() {
        const parsed = parseNativeMaterialPolicy(material, resources);
        assert.equal(parsed.mode, 'pbr');
        assert.equal(parsed.metallic, 0.25);
        assert.notEqual(parsed.textures.baseColor, asset);
        assert.deepEqual(parsed.textures.baseColor, asset);
        assert.equal(
          parseNativeMaterialPolicy(
            { ...material, mode: 'toon', alpha: 'mask' },
            resources,
          ).alpha,
          'mask',
        );
        Object.assign(parsed.textures.baseColor!, {
          sourceHash: 'b'.repeat(64),
        });
        assert.equal(asset.sourceHash, 'a'.repeat(64));
        const failures = [
          { ...material, alpha: 'blend' },
          { ...material, mode: 'unsupported' },
          { ...material, metallic: -1 },
          { ...material, roughness: NaN },
          { ...material, color: '#ffffff00' },
          { ...material, cutoff: 2 },
          { ...material, textures: { baseColor: 'gpu-buffer:0' } },
          { ...material, textures: { unsupported: asset.id } },
          { ...material, gpuHandle: 1 },
          { ...material, doubleSided: 1 },
        ];
        for (const value of failures)
          assert.throws(() => parseNativeMaterialPolicy(value, resources));
        assert.throws(() =>
          parseNativeMaterialPolicy(
            material,
            new Map([[asset.id, { ...asset, kind: 'mesh' }]]),
          ),
        );
        return {
          materialNegativeCases: failures.length + 1,
          variants: ['pbr/opaque', 'toon/mask'],
          rendererSupport: 'NOT_IMPLEMENTED',
        };
      },
    },
    {
      id: 'structured-light-shadow-selection-capacity-and-finite-gpu-negatives',
      run() {
        for (const version of [
          'native-scene-render/unknown',
          'native-scene-render/2',
        ])
          assert.throws(
            () => parseNativeRenderSelection({ version }, 'game-project/9'),
            { code: 'NATIVE_RENDER_SELECTION_INVALID' },
          );
        assert.throws(
          () =>
            parseNativeRenderSelection(
              { version: 'native-scene-render/1' },
              'game-project/8',
            ),
          { code: 'NATIVE_RENDER_SELECTION_INVALID' },
        );
        for (const value of [
          { ...point, radius: 0 },
          { ...point, radius: -1 },
          { ...point, radius: Infinity },
          { ...point, radius: Number.MIN_VALUE },
          { ...point, radius: 1e-40 },
          { ...point, ambientIntensity: 0.22 },
          { ...point, intensity: 17 },
          { ...point, intensity: NaN },
          { ...point, shadow: directional.shadow },
          { ...point, direction: [1, 0, 0] },
          { ...directional, direction: [0, 0, 0] },
          {
            ...directional,
            shadow: { ...directional.shadow, resolution: 2048 },
          },
          { ...directional, shadow: { ...directional.shadow, far: 0.1 } },
        ])
          assert.throws(() =>
            parseNativeRenderLight(
              'light:negative',
              'object:negative',
              value,
              world,
            ),
          );
        const pointLights = Array.from({ length: 5 }, (_, i) =>
          parseNativeRenderLight(
            'light:point-' + i,
            'object:point-' + i,
            point,
            world,
          ),
        );
        assert.throws(() => validateNativeLightCatalog(pointLights), {
          code: 'NATIVE_RENDER_LIGHT_BUDGET',
        });
        assert.throws(
          () => validateNativeLightCatalog([pointLights[0]!, pointLights[0]!]),
          { code: 'NATIVE_RENDER_POLICY_INVALID' },
        );
        assert.throws(
          () =>
            validateNativeLightCatalog([
              parseNativeRenderLight('light:a', 'object:a', directional, world),
              parseNativeRenderLight('light:b', 'object:b', directional, world),
            ]),
          { code: 'NATIVE_RENDER_LIGHT_BUDGET' },
        );
        assert.throws(() =>
          parseNativeRenderLight('light:a', 'object:a', point, [
            1,
            0,
            0,
            0,
            1,
            0,
            0,
            0,
            1,
            Infinity,
            0,
            0,
          ]),
        );
        return {
          selectionNegatives: 3,
          valueNegatives: 13,
          capacityNegatives: 3,
          invalidWorld: 1,
          sourceAndSolverMutation: 'NONE',
          scope:
            'Required rejection behavior only; not device, image or performance qualification',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r15-render-policy.ts',
    'studio/resource-validation/native-render-policy.ts',
    'studio/contracts/runtime-session-protocol.ts',
    'studio/contracts/session-data.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
  ],
  () => [],
);
