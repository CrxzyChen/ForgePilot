import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import recipeSchema from "../schemas/model-recipe.schema.json" with { type: "json" };
import materialSchema from "../schemas/material-source.schema.json" with { type: "json" };
import { parseModelRecipe } from "../studio/model/model-recipe.ts";
import {
  parseMaterialSource,
  resolveMaterialSources,
} from "../studio/model/material-source.ts";
import { materialTextureIds } from "../studio/model/material-textures.ts";
import { exportModelGlb } from "../studio/model/model-glb.ts";
import { inspectStaticGltfMaterial } from "../studio/model/model-gltf-material.ts";

const root = resolve(
  process.env.AIGAME_WATER_EVIDENCE ?? "artifacts/water-material-20261026",
);
mkdirSync(root, { recursive: true });
const water = {
  version: 1,
  skyTexture: { resourceId: "fixture:sky" },
  waveScale: 4,
  waveSpeed: 1,
  waveStrength: 0.3,
  shoreNormal: [0, 1],
  shoreOffset: 0,
  foamWidth: 4,
  foamStrength: 1,
  deepColor: [0.012, 0.07, 0.09],
  shallowColor: [0.06, 0.22, 0.19],
  reflectionStrength: 0.9,
};
const material = {
  id: "fixture:water",
  name: "Water",
  baseColor: [1, 1, 1, 1],
  pbr: { metallic: 0, roughness: 0.16 },
  water,
};
const recipe = {
  schemaVersion: "1.1.0",
  generatorVersion: "forgepilot-static-2",
  modelId: "fixture:water",
  name: "Water fixture",
  units: "meters",
  coordinateSystem: "right-handed-y-up",
  parameters: [],
  materials: [material],
  parts: [
    {
      id: "fixture:surface",
      name: "surface",
      parentId: null,
      materialId: material.id,
      geometry: { kind: "plane", width: 40, depth: 40 },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
// A shallow box uses an existing admitted primitive; its top is the test surface.
recipe.parts[0].geometry = { kind: "box", size: [40, 0.05, 40] } as any;
const ajv = new Ajv2020({ strict: false }),
  validateRecipe = ajv.compile(recipeSchema),
  validateMaterial = ajv.compile(materialSchema);
const checks: string[] = [];
const check = (name: string, fn: () => void) => {
  fn();
  checks.push(name);
};
check("recipe-and-shared-contract", () => {
  parseModelRecipe(JSON.stringify(recipe));
  assert(validateRecipe(recipe), JSON.stringify(validateRecipe.errors));
  const { id, ...channels } = material;
  const source = { schemaVersion: "1.0.0", materialId: id, ...channels };
  assert(validateMaterial(source), JSON.stringify(validateMaterial.errors));
  parseMaterialSource(JSON.stringify(source));
  const bound = structuredClone(recipe);
  (bound.materials[0] as any).sourceMaterialId = id;
  assert.deepEqual(
    resolveMaterialSources(
      bound as any,
      new Map([[id, JSON.stringify(source)]]),
    ).materials[0].water,
    water,
  );
  assert.deepEqual(materialTextureIds(material as any), ["fixture:sky"]);
});
check("water2-optical-contract-and-schema", () => {
  const candidate = structuredClone(recipe) as any;
  Object.assign(candidate.materials[0].water, {
    version: 2,
    surfaceY: 0.025,
    refractionStrength: 1,
    absorptionDistance: 8,
    sceneReflectionStrength: 1,
  });
  parseModelRecipe(JSON.stringify(candidate));
  assert(validateRecipe(candidate));
  const { id, ...channels } = candidate.materials[0];
  const shared = { schemaVersion: "1.0.0", materialId: id, ...channels };
  parseMaterialSource(JSON.stringify(shared));
  assert(validateMaterial(shared));
  for (const [key, value] of [
    ["surfaceY", 100001],
    ["refractionStrength", -1],
    ["absorptionDistance", 0],
    ["sceneReflectionStrength", 2],
  ]) {
    const bad = structuredClone(candidate);
    bad.materials[0].water[key] = value;
    assert.throws(() => parseModelRecipe(JSON.stringify(bad)));
    assert(!validateRecipe(bad));
  }
  for (const key of [
    "surfaceY",
    "refractionStrength",
    "absorptionDistance",
    "sceneReflectionStrength",
  ]) {
    const bad = structuredClone(candidate);
    delete bad.materials[0].water[key];
    assert.throws(() => parseModelRecipe(JSON.stringify(bad)));
    assert(!validateRecipe(bad));
  }
  const mixed = structuredClone(candidate);
  const swell = structuredClone(candidate);
  swell.materials[0].water.version = 3;
  assert(validateRecipe(swell));
  parseModelRecipe(JSON.stringify(swell));
  const sharedSwell = { ...shared, water: swell.materials[0].water };
  assert(validateMaterial(sharedSwell));
  parseMaterialSource(JSON.stringify(sharedSwell));
  delete swell.materials[0].water.surfaceY;
  assert(!validateRecipe(swell));
  assert.throws(() => parseModelRecipe(JSON.stringify(swell)));
  mixed.materials[0].water.version = 1;
  assert.throws(() => parseModelRecipe(JSON.stringify(mixed)));
  assert(!validateRecipe(mixed));
});
for (const [key, value] of [
  ["version", 2],
  ["waveScale", 0],
  ["waveSpeed", -1],
  ["waveStrength", 2],
  ["shoreNormal", [0, 0]],
  ["shoreOffset", 100001],
  ["foamWidth", 0],
  ["foamStrength", 2],
  ["reflectionStrength", 2],
  ["deepColor", [0, -1, 0]],
  ["skyTexture", { resourceId: "../sky" }],
  ["unknown", 1],
] as const) {
  check(`reject-${key}`, () => {
    const bad = structuredClone(recipe);
    (bad.materials[0].water as any)[key] = value;
    assert.throws(() => parseModelRecipe(JSON.stringify(bad)));
  });
}
for (const mutation of [
  { alphaMode: "BLEND" },
  { normalTexture: { resourceId: "fixture:sky" } },
  { pbr: { metallic: 1, roughness: 0.2 } },
  { emissiveFactor: [1, 0, 0] },
]) {
  check(`reject-combination-${Object.keys(mutation)[0]}`, () => {
    const bad = structuredClone(recipe);
    Object.assign(bad.materials[0], mutation);
    assert.throws(() => parseModelRecipe(JSON.stringify(bad)));
  });
}
check("missing-sky-never-falls-back", () =>
  assert.throws(() => exportModelGlb(JSON.stringify(recipe))),
);
const project = resolve("work/projects/beach-head-2002");
const image = readFileSync(
  resolve(project, "assets/imported/coastal-sky-v1.png"),
);
const glb = exportModelGlb(JSON.stringify(recipe), {
  images: new Map([["fixture:sky", { bytes: image, mimeType: "image/png" }]]),
  inspectorExecutable: resolve(
    process.env.AIGAME_PLAYER_EXECUTABLE ?? "target/debug/ai-game-player.exe",
  ),
});
writeFileSync(resolve(root, "neutral-water.glb"), glb.bytes);
const document = JSON.parse(
  glb.bytes.subarray(20, 20 + glb.bytes.readUInt32LE(12)).toString(),
);
check("sky-embedded-and-versioned", () => {
  assert.equal(document.materials[0].extras.forgepilotWater.version, 1);
  assert.equal(
    document.materials[0].extras.forgepilotWater.skyTexture.index,
    0,
  );
  assert.equal(document.images.length, 1);
});
check("strict-import-refuses-lossy-water-conversion", () =>
  assert.throws(() => inspectStaticGltfMaterial(document, 0), /Water/),
);
writeFileSync(
  resolve(root, "neutral-water.model.json"),
  JSON.stringify(recipe, null, 2),
);
writeFileSync(
  resolve(root, "authoring-tests.json"),
  JSON.stringify(
    {
      status: "PASS",
      cases: checks.length,
      failed: 0,
      skipped: 0,
      checks,
      glbHash: glb.sha256,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ status: "PASS", cases: checks.length, glbHash: glb.sha256 }),
);
