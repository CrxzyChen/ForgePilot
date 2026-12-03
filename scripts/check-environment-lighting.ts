import assert from "node:assert/strict";
import { nativeBuiltinComponents } from "../studio/compiler/native-project-contract.ts";
import { selectedEnvironment } from "../studio/resource-validation/native-environment.ts";
import { nativeDirectionalLights } from "../studio/presentation/native-directional-lights.ts";
import type { SceneObjectDocument } from "../studio/contracts/scene-documents.ts";
import type { RuntimeAssetReference } from "../studio/contracts/runtime-session-protocol.ts";
const image: RuntimeAssetReference = {
  id: "neutral:sky",
  kind: "image",
  projectPath: "assets/sky.png",
  sourceHash: "a".repeat(64),
};
const resources = new Map([[image.id, image]]);
const light = {
  id: "neutral:sun",
  type: "render:directional-light",
  enabled: true,
  data: {
    color: "#ffffff",
    intensity: 0,
    ambientIntensity: 0,
    direction: { x: 0, y: -1, z: 0 },
    shadowEnabled: false,
  },
};
const env = {
  id: "neutral:environment",
  type: "render:environment",
  enabled: true,
  data: {
    version: "native-environment/1",
    image: image.id,
    intensity: 1,
    rotationDegrees: 0,
    tint: { x: 1, y: 1, z: 1 },
  },
};
const object = {
  id: "neutral:object",
  name: "Neutral",
  enabled: true,
  visible: true,
  locked: false,
  parentId: null,
  order: 0,
  components: [light, env],
} as SceneObjectDocument;
const expected = { ...env.data, image, tint: [1, 1, 1] };
assert.deepEqual(selectedEnvironment(object, resources), expected);
for (const patch of [
  { version: "/2" },
  { intensity: 9 },
  { intensity: NaN },
  { rotationDegrees: 361 },
  { image: "neutral:missing" },
  { tint: { x: 1, y: 1, z: 2 } },
  { tint: { x: 1, y: 1 } },
  { extra: true },
])
  assert.throws(() =>
    selectedEnvironment(
      {
        ...object,
        components: [light, { ...env, data: { ...env.data, ...patch } }],
      },
      resources,
    ),
  );
assert.throws(() =>
  selectedEnvironment({ ...object, components: [env] }, resources),
);
assert.throws(() =>
  selectedEnvironment({ ...object, components: [light, env, env] }, resources),
);
assert.throws(() =>
  selectedEnvironment(
    { ...object, components: [{ ...light, enabled: false }, env] },
    resources,
  ),
);
assert.equal(
  selectedEnvironment(
    { ...object, components: [light, { ...env, enabled: false }] },
    resources,
  ),
  undefined,
);
assert.throws(() =>
  nativeBuiltinComponents(["render:environment"], "game-project/9"),
);
assert.equal(
  nativeBuiltinComponents(["render:environment"], "game-project/10")[0].type,
  "render:environment",
);
const result = nativeDirectionalLights(
  object,
  [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  () => "render:neutral",
  resources,
);
assert.deepEqual(result[0].environment, expected);
assert.equal(result[0].intensity, 0);
console.log(
  JSON.stringify({
    status: "PASS",
    assertions: 17,
    scope:
      "explicit manifest, exact fields, version, resource catalog, ownership, bounded values and ordinary TS directional projection",
  }),
);
