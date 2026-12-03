import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSweepSurface, defaultSweep, sweepStations, validateSweep } from '../studio/model/model-sweep.ts';
import { controlPropFixture } from './fixtures/control-prop.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };

const source = defaultSweep(),
  before = structuredClone(source);
const result = buildSweepSurface(source);
assert.deepEqual(source, before);
assert.deepEqual(
  buildSweepSurface(source),
  result,
  'Deterministic generated geometry',
);
assert(result.mesh.vertices.every((v) => v.position.every(Number.isFinite)));
assert.equal(
  result.mesh.vertices.length -
    result.mesh.edges.length +
    result.mesh.faces.length,
  2,
);
assert(
  result.mesh.edges.every(
    (e) => result.mesh.faces.filter((f) => f.edges.includes(e.id)).length === 2,
  ),
);
const straight = {
  ...source,
  interpolation: 'linear' as const,
  path: [
    source.path[0],
    {
      ...source.path[2],
      position: [0, 1, 0] as [number, number, number],
      scale: [2, 3] as [number, number],
    },
  ],
};
const stations = sweepStations(straight);
assert.deepEqual(stations.sections[0].points[0].position, [0.06, 0, 0]);
assert.deepEqual(stations.sections.at(-1)!.points[0].position, [0.12, 1, 0]);
assert(
  Math.abs(stations.sections.at(-1)!.points[2].position[2] + 0.18) < 1e-12,
);
const rolled = structuredClone(straight);
rolled.path[1].roll = Math.PI / 2;
const tip = sweepStations(rolled).sections.at(-1)!.points[0].position;
assert(Math.abs(tip[0]) < 1e-12 && Math.abs(tip[2] + 0.12) < 1e-12);
const mapped = buildSweepSurface({
  ...source,
  uvMapping: {
    seamPointId: source.profile[0].id,
    scale: [1, 1],
    offset: [0, 0],
  },
});
assert.equal(mapped.uv!.length, mapped.mesh.faces.length);
const thick = buildSweepSurface({ ...source, caps: false, thickness: 0.005 });
assert(
  thick.mesh.edges.every(
    (e) => thick.mesh.faces.filter((f) => f.edges.includes(e.id)).length === 2,
  ),
);
for (const invalid of [
  { ...source, steps: 0 },
  { ...source, steps: 17 },
  { ...source, up: [0, 0, 0] },
  { ...source, profile: [...source.profile].reverse() },
  {
    ...source,
    path: [source.path[0], { ...source.path[1], id: source.path[0].id }],
  },
  {
    ...source,
    path: [
      source.path[0],
      { ...source.path[1], position: source.path[0].position },
    ],
  },
  { ...source, path: [source.path[0], { ...source.path[1], scale: [0, 1] }] },
  { ...source, thickness: 0.1 },
  { ...source, accidental: true },
])
  assert.throws(() => validateSweep(invalid));
assert.throws(
  () => buildSweepSurface({ ...straight, up: [0, 1, 0] }),
  (error: unknown) =>
    Boolean(
      error &&
      typeof error === 'object' &&
      'diagnostic' in error &&
      (error.diagnostic as { path: string }).path.includes('parallel'),
    ),
);
assert.throws(
  () =>
    buildSweepSurface({
      ...straight,
      path: [
        straight.path[0],
        straight.path[1],
        { ...straight.path[0], id: 'path:reverse' },
      ],
    }),
  /cusp/,
);
let checks = 0;
assert.throws(
  () =>
    buildSweepSurface(source, () => {
      if (++checks === 3) throw new Error('cancel');
    }),
  /cancel/,
);
assert.deepEqual(source, before);
const recipe = controlPropFixture();
recipe.parts[0].geometry = source;
const text = JSON.stringify(recipe),
  parsed = parseModelRecipe(text);
assert.deepEqual(parsed.parts[0].geometry, source);
const checkSchema = new Ajv2020({ strict: false }).compile(schema);
assert(checkSchema(recipe), JSON.stringify(checkSchema.errors));
assert(!checkSchema({ ...recipe, schemaVersion: '1.0.0' }));
assert.throws(
  () =>
    parseModelRecipe(
      JSON.stringify({
        ...recipe,
        schemaVersion: '1.0.0',
        generatorVersion: 'forgepilot-static-1',
      }),
    ),
  /migration/,
);
const artifact = buildModelArtifact(text);
assert(artifact.triangleCount > 0);
assert(exportModelGlb(text).bytes.length > 0);
const changed = structuredClone(source);
changed.path[1].scale = [1.2, 1.2];
const edited = applyModelOperations(text, [
  {
    kind: 'part.update',
    partId: recipe.parts[0].id,
    patch: { geometry: changed },
  },
]);
assert.deepEqual(parseModelRecipe(edited).parts[0].geometry, changed);
assert.notEqual(buildModelArtifact(edited).artifactHash, artifact.artifactHash);
assert.deepEqual(buildModelArtifact(text), artifact);
// Execute the shipped Copilot example rather than asserting instructional wording.
const skill = readFileSync(
  'templates/3d/files/.agents/skills/author-static-model/SKILL.md',
  'utf8',
);
const samples = [...skill.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)]
  .map((match) => JSON.parse(match[1]) as unknown)
  .filter((sample) =>
    Boolean(
      sample &&
      typeof sample === 'object' &&
      'kind' in sample &&
      sample.kind === 'sweep',
    ),
  );
assert.equal(samples.length, 1);
const documented = validateSweep(samples[0]);
const taughtEdit = applyModelOperations(text, [
  {
    kind: 'part.update',
    partId: recipe.parts[0].id,
    patch: { geometry: documented },
  },
]);
assert(checkSchema(JSON.parse(taughtEdit)), JSON.stringify(checkSchema.errors));
assert.deepEqual(parseModelRecipe(taughtEdit).parts[0].geometry, documented);
assert(buildModelArtifact(taughtEdit).triangleCount > 0);
assert(exportModelGlb(taughtEdit).bytes.length > 0);
console.log(
  JSON.stringify({
    result: 'passed',
    scope: 'sweep source schema/reducer/build/GLB',
    deterministic: true,
    taperRoll: true,
    closedTopology: true,
    uv: true,
    thickness: true,
    cancellation: true,
    protocolIntegrated: true,
    shippedSkillExample: true,
    nativeEditor: false,
  }),
);
