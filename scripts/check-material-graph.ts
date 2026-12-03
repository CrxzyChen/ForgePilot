import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import sourceSchema from '../schemas/material-source.schema.json' with { type: 'json' };
import recipeSchema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { validateMaterialGraph } from '../studio/resource-validation/material-graph.ts';
import {
  parseMaterialSource,
  resolveMaterialSources,
} from '../studio/model/material-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { inspectStaticGltfMaterial } from '../studio/model/model-gltf-material.ts';
import { modelExportCompatibility } from '../studio/model/model-export-compatibility.ts';

const root = resolve(
  process.env.AIGAME_GRAPH_EVIDENCE ?? 'artifacts/material-graph-20261026',
);
mkdirSync(root, { recursive: true });
const put = (name: string, value: unknown) =>
  writeFileSync(join(root, name), JSON.stringify(value, null, 2));
const graph = {
  version: 1,
  nodes: [
    { id: 'time', op: 'input', name: 'time' },
    { id: 'position', op: 'input', name: 'worldPosition' },
    { id: 'x', op: 'component', value: 'position', channel: 'x' },
    { id: 'phase', op: 'add', a: 'x', b: 'time' },
    { id: 'wave', op: 'sin', value: 'phase' },
    { id: 'half', op: 'constant', value: 0.5 },
    { id: 'scaled', op: 'multiply', a: 'wave', b: 'half' },
    { id: 'amount', op: 'add', a: 'scaled', b: 'half' },
    { id: 'blue', op: 'constant', value: [0.015, 0.08, 0.25] },
    { id: 'amber', op: 'constant', value: [1, 0.22, 0.015] },
    { id: 'color', op: 'mix', a: 'blue', b: 'amber', factor: 'amount' },
    { id: 'glow', op: 'multiply', a: 'color', b: 'half' },
    { id: 'uv', op: 'input', name: 'uv' },
    { id: 'u', op: 'component', value: 'uv', channel: 'x' },
    { id: 'rough', op: 'saturate', value: 'u' },
  ],
  outputs: { baseColor: 'color', emissive: 'glow', roughness: 'rough' },
};
const checks: string[] = [];
function check(name: string, fn: () => void) {
  fn();
  checks.push(name);
}
check('valid-dag', () => validateMaterialGraph(graph));
check('embedded-schemas-match-authority', () => {
  const { $schema, title, ...schema } = JSON.parse(
    readFileSync('schemas/material-graph.schema.json', 'utf8'),
  );
  assert.deepEqual(sourceSchema.properties.graph, schema);
  assert.deepEqual(
    recipeSchema.properties.materials.items.properties.graph,
    schema,
  );
});
const invalid: Array<{ name: string; graph: unknown }> = [];
function reject(name: string, mutate: (g: any) => void) {
  const g = structuredClone(graph);
  mutate(g);
  invalid.push({ name, graph: g });
  check(name, () =>
    assert.throws(
      () => validateMaterialGraph(g),
      (e: any) => e.diagnostic?.code === 'MATERIAL_GRAPH_INVALID',
    ),
  );
}
reject('cycle', (g) => (g.nodes.find((n: any) => n.id === 'phase').a = 'wave'));
reject('missing-reference', (g) => (g.outputs.baseColor = 'missing'));
reject('duplicate-id', (g) => g.nodes.push(g.nodes[0]));
reject('output-type', (g) => (g.outputs.baseColor = 'time'));
reject(
  'operand-type',
  (g) => (g.nodes.find((n: any) => n.id === 'phase').a = 'position'),
);
reject(
  'mix-type',
  (g) => (g.nodes.find((n: any) => n.id === 'color').factor = 'blue'),
);
reject('unknown-op', (g) => (g.nodes[0].op = 'rawWgsl'));
reject('unknown-field', (g) => (g.nodes[0].code = 'discard;'));
reject('unknown-input', (g) => (g.nodes[0].name = 'constructor'));
reject('unused-node', (g) =>
  g.nodes.push({ id: 'unused', op: 'constant', value: 1 }),
);
reject(
  'vector-component',
  (g) => (g.nodes.find((n: any) => n.id === 'x').channel = 'w'),
);
reject(
  'constant-budget',
  (g) => (g.nodes.find((n: any) => n.id === 'half').value = 10001),
);
reject('node-budget', (g) => {
  while (g.nodes.length < 65)
    g.nodes.push({ id: `n${g.nodes.length}`, op: 'constant', value: 1 });
});
reject('version', (g) => (g.version = 2));
reject('node-id-injection', (g) => (g.nodes[0].id = 'time;discard'));
const material = {
  id: 'fixture:graph',
  name: 'Animated graph',
  baseColor: [1, 1, 1, 1],
  pbr: { metallic: 0, roughness: 0.35 },
  graph,
};
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'fixture:graph',
  name: 'Material graph',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [material],
  parts: [
    {
      id: 'fixture:surface',
      name: 'Surface',
      parentId: null,
      materialId: material.id,
      geometry: { kind: 'box', size: [10, 2, 5] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const { id, ...channels } = material,
  source = { schemaVersion: '1.0.0', materialId: id, ...channels };
const ajv = new Ajv2020({ strict: false }),
  vs = ajv.compile(sourceSchema),
  vr = ajv.compile(recipeSchema);
check('source-recipe-schema-and-resolution', () => {
  assert(vs(source), JSON.stringify(vs.errors));
  assert(vr(recipe), JSON.stringify(vr.errors));
  parseMaterialSource(JSON.stringify(source));
  parseModelRecipe(JSON.stringify(recipe));
  const bound: any = structuredClone(recipe);
  bound.materials[0].sourceMaterialId = id;
  delete bound.materials[0].graph;
  assert.deepEqual(
    resolveMaterialSources(
      parseModelRecipe(JSON.stringify(bound)),
      new Map([[id, JSON.stringify(source)]]),
    ).materials[0].graph,
    graph,
  );
  delete (source as any).graph;
  assert.equal(
    resolveMaterialSources(
      parseModelRecipe(
        JSON.stringify({
          ...recipe,
          materials: [{ ...material, sourceMaterialId: id }],
        }),
      ),
      new Map([[id, JSON.stringify(source)]]),
    ).materials[0].graph,
    undefined,
  );
  (source as any).graph = graph;
});
for (const [key, value] of [
  ['alphaMode', 'BLEND'],
  ['toon', {}],
  ['water', {}],
  ['outline', { width: 0, color: [0, 0, 0] }],
  ['pbr', undefined],
] as const)
  check(`unsupported-${key}`, () => {
    const bad: any = { ...source, [key]: value };
    assert.throws(() => parseMaterialSource(JSON.stringify(bad)));
    assert(!vs(bad));
  });
const glb = exportModelGlb(JSON.stringify(recipe));
writeFileSync(join(root, 'graph.glb'), glb.bytes);
const doc = JSON.parse(
  glb.bytes.subarray(20, 20 + glb.bytes.readUInt32LE(12)).toString(),
);
check('required-native-capability', () => assert.deepEqual(doc.extensionsRequired, ['FORGEPILOT_material_graph']));
check('published-graph-preserved', () =>
  assert.deepEqual(doc.materials[0].extras.forgepilotMaterialGraph, graph),
);
check('strict-import-rejects-lossy-conversion', () =>
  assert.throws(() => inspectStaticGltfMaterial(doc, 0), /Required extensions/),
);
check('external-renderer-scope-explicit', () =>
  assert(
    modelExportCompatibility(
      parseModelRecipe(JSON.stringify(recipe)).materials,
    ).materials[0].warnings.some(
      (w) => w.code === 'MATERIAL_GRAPH_NATIVE_RENDERER_REQUIRED',
    ),
  ),
);
put('graph.json', graph);
put('invalid-graphs.json', invalid);
put('graph.model.json', recipe);
put('graph.material.json', source);
const snapshot: any = {
  payload: {
    cameras: [
      {
        id: 'fixture:camera',
        space: '3d',
        primary: true,
        transform3d: {
          position: [0, 6, 12],
          rotation: [-0.2279775235351884, 0, 0, 0.9736663950053749],
        },
        near: 0.1,
        far: 100,
        verticalFovRadians: 1.1,
        clearColor: '#17212e',
      },
    ],
    lights: [
      {
        id: 'fixture:sun',
        kind: 'directional',
        direction: [-0.4, -0.8, -0.3],
        color: [1, 1, 1, 1],
        intensity: 2,
        ambientIntensity: 0.36,
      },
    ],
    drawables: [
      {
        id: 'fixture:surface',
        space: '3d',
        primitive: 'mesh3d',
        visible: true,
        tint: [1, 1, 1, 1],
        transform3d: {
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  },
};
snapshot.payload.drawables[0].asset = {
  id: 'fixture:graph',
  kind: 'mesh',
  projectPath: 'graph.glb',
  sourceHash: glb.sha256,
};
put('snapshot.json', snapshot);
const plain = structuredClone(recipe);
delete (plain.materials[0] as any).graph;
const baseline = exportModelGlb(JSON.stringify(plain));
writeFileSync(join(root, 'plain.glb'), baseline.bytes);
snapshot.payload.drawables[0].asset = {
  id: 'fixture:plain',
  kind: 'mesh',
  projectPath: 'plain.glb',
  sourceHash: baseline.sha256,
};
put('plain-snapshot.json', snapshot);
const revised = structuredClone(recipe);
revised.materials[0].graph.nodes.find((n) => n.id === 'amber')!.value = [
  0.02, 1, 0.04,
];
const revision = exportModelGlb(JSON.stringify(revised));
writeFileSync(join(root, 'revised.glb'), revision.bytes);
snapshot.payload.drawables[0].asset = {
  id: 'fixture:graph',
  kind: 'mesh',
  projectPath: 'revised.glb',
  sourceHash: revision.sha256,
};
put('revised-snapshot.json', snapshot);
put('authoring-tests.json', {
  status: 'PASS',
  cases: checks.length,
  checks,
  failed: 0,
  skipped: 0,
  glbHash: glb.sha256,
});
console.log(JSON.stringify({ status: 'PASS', checks: checks.length }));
