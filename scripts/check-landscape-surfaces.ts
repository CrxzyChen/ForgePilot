import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import graphSchema from '../schemas/material-graph.schema.json' with { type: 'json' };
import scatterSchema from '../schemas/landscape-distribution.schema.json' with { type: 'json' };
import { validateMaterialGraph } from '../studio/resource-validation/material-graph.ts';
import { materialTextureIds } from '../studio/model/material-textures.ts';
import type { ScatterSource } from '../studio/landscape/scatter.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';
import { scatterLandscape, excluded } from '../studio/landscape/scatter.ts';
import { ModelAuthoringService } from '../studio/model/model-authoring-service.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { modelPng } from './fixtures/model-png.ts';
const root = resolve(
  process.env.AIGAME_LAYER_EVIDENCE ??
    'artifacts/frontier-landscape-20261103/graph-v2',
);
mkdirSync(root, { recursive: true });
const checks: string[] = [],
  check = (name: string, fn: () => void) => {
    fn();
    checks.push(name);
  },
  put = (n: string, v: unknown) =>
    writeFileSync(join(root, n), JSON.stringify(v, null, 2));
type FixtureNode = {
  id: string;
  op: string;
  name?: string;
  value?: number | number[] | string;
  a?: string;
  b?: string;
  uv?: string;
  channel?: string;
  factor?: string;
};
type FixtureGraph = {
  version: number;
  layerTexture?: { resourceId?: string; index?: number };
  nodes: FixtureNode[];
  outputs: Record<string, string>;
};
const node = (g: FixtureGraph, id: string) => {
  const n = g.nodes.find((n) => n.id === id);
  assert(n);
  return n;
};
const graph: FixtureGraph = {
  version: 2,
  layerTexture: { resourceId: 'fixture:soil' },
  nodes: [
    { id: 'uv', op: 'input', name: 'worldXZ' },
    { id: 'scale', op: 'constant', value: 0.3 },
    { id: 'coords', op: 'multiply', a: 'uv', b: 'scale' },
    { id: 'grass', op: 'sample', channel: 'baseColor', uv: 'coords' },
    { id: 'soil', op: 'sample', channel: 'layer', uv: 'coords' },
    { id: 'noise', op: 'noise', value: 'coords' },
    { id: 'time', op: 'input', name: 'time' },
    { id: 'wave', op: 'sin', value: 'time' },
    { id: 'half', op: 'constant', value: 0.5 },
    { id: 'swing', op: 'multiply', a: 'wave', b: 'half' },
    { id: 'factor', op: 'add', a: 'noise', b: 'swing' },
    { id: 'blend', op: 'mix', a: 'grass', b: 'soil', factor: 'factor' },
    { id: 'tint', op: 'constant', value: [0.8, 0.9, 0.8] },
    { id: 'color', op: 'multiply', a: 'blend', b: 'tint' },
    { id: 'rough', op: 'saturate', value: 'factor' },
  ],
  outputs: { baseColor: 'color', roughness: 'rough' },
};
const ajv = new Ajv2020({ strict: false }),
  vg = ajv.compile(graphSchema),
  vs = ajv.compile(scatterSchema);
check('layer-graph-schema-and-types', () => {
  validateMaterialGraph(graph);
  assert(vg(graph), JSON.stringify(vg.errors));
});
const invalid: { name: string; graph: FixtureGraph }[] = [];
for (const [name, mutate] of [
  ['version-one-rejects-layer', (g: FixtureGraph) => (g.version = 1)],
  ['missing-resource', (g: FixtureGraph) => delete g.layerTexture],
  [
    'unsafe-resource',
    (g: FixtureGraph) => (g.layerTexture = { resourceId: '../soil' }),
  ],
  [
    'sample-coordinate-type',
    (g: FixtureGraph) => (node(g, 'soil').uv = 'half'),
  ],
  [
    'unknown-sampler',
    (g: FixtureGraph) => (node(g, 'soil').channel = 'arbitrary'),
  ],
  ['noise-type', (g: FixtureGraph) => (node(g, 'noise').value = 'half')],
  [
    'layer-not-used',
    (g: FixtureGraph) => (node(g, 'soil').channel = 'baseColor'),
  ],
  ['nonfinite', (g: FixtureGraph) => (node(g, 'scale').value = Infinity)],
] as const) {
  const g = structuredClone(graph);
  mutate(g);
  check(name, () => assert.throws(() => validateMaterialGraph(g)));
  const native = structuredClone(g);
  if (native.layerTexture)
    native.layerTexture = { index: name === 'unsafe-resource' ? -1 : 1 };
  invalid.push({
    name: name === 'unsafe-resource' ? 'invalid-published-layer-index' : name,
    graph: native,
  });
}
validateMaterialGraph(graph);
const recipe: ModelRecipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'fixture:landscape',
  name: 'Layered surface',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'fixture:surface',
      name: 'Two independent images',
      baseColor: [1, 1, 1, 1],
      baseColorTexture: { resourceId: 'fixture:grass' },
      pbr: { metallic: 0, roughness: 0.9 },
      graph,
    },
  ],
  parts: [
    {
      id: 'fixture:ground',
      name: 'Ground',
      parentId: null,
      materialId: 'fixture:surface',
      geometry: { kind: 'box', size: [16, 0.1, 16] },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const images = new Map([
    [
      'fixture:grass',
      {
        bytes: modelPng(16, 255, 16, [70, 150, 40]),
        mimeType: 'image/png' as const,
      },
    ],
    [
      'fixture:soil',
      {
        bytes: modelPng(16, 255, 16, [180, 90, 35]),
        mimeType: 'image/png' as const,
      },
    ],
  ]),
  textureInputs = {
    images,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  };
check('both-image-dependencies-enumerated', () =>
  assert.deepEqual(materialTextureIds(recipe.materials[0]), [
    'fixture:grass',
    'fixture:soil',
  ]),
);
check('missing-layer-image-rejected', () =>
  assert.throws(() =>
    exportModelGlb(JSON.stringify(recipe), {
      ...textureInputs,
      images: new Map([['fixture:grass', images.get('fixture:grass')!]]),
    }),
  ),
);
const snapshot = {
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
        asset: { id: '', kind: 'mesh', projectPath: '', sourceHash: '' },
      },
    ],
  },
};
for (const name of ['graph', 'plain', 'revised']) {
  const r = structuredClone(recipe);
  if (name === 'plain') delete r.materials[0].graph;
  if (name === 'revised')
    node(r.materials[0].graph!, 'tint').value = [0.2, 0.6, 1];
  const result = exportModelGlb(JSON.stringify(r), textureInputs);
  writeFileSync(join(root, name + '.glb'), result.bytes);
  snapshot.payload.drawables[0].asset = {
    id: 'fixture:' + name,
    kind: 'mesh',
    projectPath: name + '.glb',
    sourceHash: result.sha256,
  };
  put(name === 'graph' ? 'snapshot.json' : name + '-snapshot.json', snapshot);
  if (name === 'graph') {
    const doc = JSON.parse(
      result.bytes.subarray(20, 20 + result.bytes.readUInt32LE(12)).toString(),
    );
    put('graph.json', doc.materials[0].extras.forgepilotMaterialGraph);
    check('published-layer-resolves-embedded-image', () =>
      assert.equal(doc.images.length, 2),
    );
  }
}
put('invalid-graphs.json', invalid);
put('graph.model.json', recipe);
const source: ScatterSource = {
  version: 'landscape-distribution/1',
  namespace: 'fixture:',
  seed: 57,
  spacing: 3,
  jitter: 0.35,
  density: 0.8,
  patchScale: 12,
  patchiness: 0.4,
  minDistance: 1.5,
  maxInstances: 512,
  y: 0.02,
  regions: [{ id: 'all', min: [-30, -30], max: [30, 30] }],
  cells: [
    { id: 'west', min: [-40, -40], max: [0, 40] },
    { id: 'east', min: [0, -40], max: [40, 40] },
  ],
  exclusions: [
    {
      kind: 'corridor',
      points: [
        [-30, 0],
        [30, 0],
      ],
      radius: 3,
    },
    { kind: 'disc', center: [10, 10], radius: 6 },
  ],
  prototypes: [
    { resourceId: 'fixture:grass', weight: 3, scale: [0.7, 1.3] },
    { resourceId: 'fixture:shrub', weight: 1, scale: [0.6, 1.1] },
  ],
};
const result = scatterLandscape(source);
check('scatter-schema-determinism-and-public-entry', () => {
  assert(vs(source), JSON.stringify(vs.errors));
  assert(result.placements.length > 100);
  assert.deepEqual(result, scatterLandscape(source));
  assert.deepEqual(
    new ModelAuthoringService('.').read('landscape.scatter.preview', {
      source,
    }),
    result,
  );
});
check('scatter-spacing-exclusion-and-cell-ownership', () => {
  for (const [i, p] of result.placements.entries()) {
    const xz: [number, number] = [p.position[0], p.position[2]];
    assert(!excluded(xz, source.exclusions));
    assert.equal(p.cellId, p.position[0] < 0 ? 'west' : 'east');
    for (const q of result.placements.slice(i + 1))
      assert(
        Math.hypot(
          p.position[0] - q.position[0],
          p.position[2] - q.position[2],
        ) >= source.minDistance,
      );
  }
});
check('scatter-seed-revision-and-order', () => {
  assert.notDeepEqual(
    result.placements,
    scatterLandscape({ ...source, seed: 58 }).placements,
  );
  assert.deepEqual(
    result.placements,
    scatterLandscape({
      ...source,
      cells: [...source.cells].reverse(),
      prototypes: [...source.prototypes].reverse(),
    }).placements,
  );
});
for (const [name, patch] of [
  ['instance-budget', { maxInstances: 1 }],
  ['candidate-budget', { spacing: 0.25 }],
  ['missing-cell', { cells: [source.cells[0]] }],
  [
    'overlap',
    { cells: [source.cells[0], { ...source.cells[0], id: 'overlap' }] },
  ],
  ['bad-version', { version: 'landscape-distribution/0' }],
  ['nonfinite-seed', { seed: NaN }],
] as const)
  check('scatter-rejects-' + name, () =>
    assert.throws(() => scatterLandscape({ ...source, ...patch })),
  );
put('authoring-tests.json', {
  status: 'PASS',
  checks,
  failed: 0,
  skipped: 0,
  placements: result.placements.length,
});
console.log(
  JSON.stringify({
    status: 'PASS',
    checks: checks.length,
    placements: result.placements.length,
  }),
);
