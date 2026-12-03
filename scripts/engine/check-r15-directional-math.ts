import assert from 'node:assert/strict';
import { selectedDirectionalShadow } from '../../studio/engine-math/selected-directional-shadow.ts';
import { directionalShadowFrame } from '../../studio/engine-math/model-shadow-frame.ts';
import {
  nativeDirectionalLights,
  validateSelectedLightCatalog,
} from '../../studio/presentation/native-directional-lights.ts';
import { selectedDirectionalLight } from '../../studio/resource-validation/native-directional-light-policy.ts';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';
import type { NativeAffine3D } from '../../studio/contracts/session-data.ts';
import { runEngineGate } from './evidence.ts';
const component = {
  id: 'instance:directional',
  type: 'render:directional-light',
  enabled: true,
  data: {
    color: '#ffffff',
    intensity: 1,
    ambientIntensity: 0.22,
    direction: { x: 1, y: -2, z: 1 },
    shadowEnabled: true,
  },
};
const object: SceneObjectDocument = {
  id: 'fixture:light',
  name: 'Directional',
  order: 0,
  parentId: null,
  visible: true,
  enabled: true,
  locked: false,
  components: [component],
};
const matrix: NativeAffine3D = [1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 2, 3];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'directional-math',
  'INTERNAL_DERIVED_SHADOW_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'selected-near-far-eye-clip-depth-bias-and-existing-shadow-dto-exact-mapping',
      run() {
        const center = [7, 2, 3],
          direction = [0, -1, 0] as const,
          settings = selectedDirectionalShadow(center),
          frame = directionalShadowFrame({ ...settings, direction });
        assert.equal(settings.radius, 49.85244140625);
        assert(Math.abs(frame.depthSpan - 99.9) < 1e-12);
        assert.equal(settings.resolution, 1024);
        assert.equal(settings.bias, 0.001);
        const eye = center.map((n, i) => n - (direction[i]! * (100 + 0.1)) / 2);
        const depth = (distance: number) => {
          const point = eye.map((n, i) => n + direction[i]! * distance),
            m = frame.matrix;
          return (
            m[2]! * point[0]! + m[6]! * point[1]! + m[10]! * point[2]! + m[14]!
          );
        };
        assert(Math.abs(depth(0.1)) < 1e-12);
        assert(Math.abs(depth(100) - 1) < 1e-12);
        assert(depth(0) < 0);
        assert(depth(101) > 1);
        assert(
          Math.abs(settings.bias / frame.depthSpan - 0.001 / 99.9) < 1e-15,
        );
        assert.throws(
          () => selectedDirectionalShadow([1e7, 0, 0]),
          /SHADOW_VOLUME/u,
        );
        assert.throws(
          () => selectedDirectionalShadow([0, NaN, 0]),
          /SHADOW_VOLUME/u,
        );
        return {
          clipNear: 0.1,
          clipFar: 100,
          depthSpan: frame.depthSpan,
          biasMeters: 0.001,
          normalizedBias: settings.bias / frame.depthSpan,
          oldDtoVersion: 1,
          sourceSupport: 'UNAVAILABLE_BEFORE_SOURCE_BINDING',
          actualGpu: 'NOT_RUN',
        };
      },
    },
    {
      id: 'committed-full-affine-direction-source-negatives-visibility-and-one-directional-budget',
      run() {
        const lights = nativeDirectionalLights(
          object,
          matrix,
          () => 'render:light',
        );
        assert.equal(lights.length, 1);
        assert.deepEqual(lights[0]!.shadow!.center, [7, 2, 3]);
        assert(Math.abs(lights[0]!.direction![1]! + 2 / Math.sqrt(6)) < 1e-12);
        const invalid = [
          { ...component.data, direction: { x: 0, y: 0, z: 0 } },
          { ...component.data, color: '#ffffff80' },
          { ...component.data, direction: { x: 101, y: 0, z: 0 } },
          { ...component.data, ambientIntensity: 2 },
          { ...component.data, shadowEnabled: 1 },
          { ...component.data, gpuHandle: 1 },
        ];
        for (const data of invalid)
          assert.throws(() =>
            selectedDirectionalLight({ ...component, data }, matrix),
          );
        assert.deepEqual(
          nativeDirectionalLights(
            { ...object, visible: false },
            matrix,
            () => 'render:light',
          ),
          [],
        );
        assert.deepEqual(
          nativeDirectionalLights(
            { ...object, components: [{ ...component, enabled: false }] },
            matrix,
            () => 'render:light',
          ),
          [],
        );
        assert.throws(() =>
          nativeDirectionalLights(
            object,
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            () => 'render:light',
          ),
        );
        assert.throws(
          () =>
            validateSelectedLightCatalog([
              ...lights,
              { ...lights[0]!, id: 'render:second' },
            ]),
          /one directional/u,
        );
        return {
          negativeCases: invalid.length,
          fullAffine: true,
          visibility: true,
          catalogLimit: 1,
          newSdkOperations: 0,
          hostGpu: 'NOT_RUN',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r15-directional-math.ts',
    'studio/engine-math/selected-directional-shadow.ts',
    'studio/engine-math/model-shadow-frame.ts',
    'studio/resource-validation/native-directional-light-policy.ts',
    'studio/resource-validation/native-render-policy.ts',
    'studio/presentation/native-directional-lights.ts',
    'schemas/native-directional-light-component.json',
    'docs/design/R15-DIRECTIONAL-SOURCE-CONTRACT.json',
  ],
);
