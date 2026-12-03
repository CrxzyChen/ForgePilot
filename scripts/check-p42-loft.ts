import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { MODEL_OPERATION_SCHEMA } from '../studio/model/model-operation-schema.ts';
import { defaultLoft, validateLoft, buildLoftControlMesh } from '../studio/model/model-loft.ts';
import { controlBustFixture } from './fixtures/control-bust.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
const g = defaultLoft(),
  recipe = controlBustFixture();
recipe.parts[0].geometry = g;
const source = JSON.stringify(recipe),
  artifact = buildModelArtifact(source),
  mesh = buildLoftControlMesh(g);
assert.equal(mesh.vertices.length, 36);
assert.equal(mesh.faces.length, 34);
assert.equal(mesh.vertices.length - mesh.edges.length + mesh.faces.length, 2);
const open = buildLoftControlMesh({ ...g, caps: false });
assert.equal(open.vertices.length - open.edges.length + open.faces.length, 0);
assert.equal(open.faces.length, mesh.faces.length - 2);
const thickGeometry = { ...g, caps: false, thickness: 0.01 };
// Developer garment fixture: editable waist/hip/hem rings, not final character art.
const garmentGeometry = {
  ...thickGeometry,
  sections: [
    { id: 'section:waist', y: 0.8, radius: 0.2 },
    { id: 'section:hip', y: 0.55, radius: 0.28 },
    { id: 'section:hem', y: 0, radius: 0.48 },
  ].map((section) => ({
    id: section.id,
    points: Array.from({ length: 16 }, (_, i) => ({
      id: `point:seam-${i}`,
      position: [
        -Math.sin((i * Math.PI) / 8) * section.radius,
        section.y,
        Math.cos((i * Math.PI) / 8) * section.radius,
      ] as [number, number, number],
    })),
  })),
};
assert(buildLoftControlMesh(garmentGeometry).faces.length > 100);
const thickMesh = buildLoftControlMesh(thickGeometry);
assert.equal(thickMesh.vertices.length, open.vertices.length * 2);
assert.equal(thickMesh.faces.length, open.faces.length * 2 + 8);
const incidence = new Map<string, number>();
for (const face of thickMesh.faces)
  for (const edge of face.edges)
    incidence.set(edge, (incidence.get(edge) ?? 0) + 1);
assert(
  [...incidence.values()].every((count) => count === 2),
  'Thickened open loft must have no unsealed boundaries',
);
for (let i = 0; i < thickMesh.vertices.length; i += 2) {
  const a = thickMesh.vertices[i].position,
    b = thickMesh.vertices[i + 1].position;
  assert(
    Math.abs(Math.hypot(...a.map((v, axis) => v - b[axis])) - 0.01) < 1e-10,
  );
}
assert.deepEqual(g, defaultLoft());
for (const thickness of [0, -1, NaN, Infinity])
  assert.throws(() => validateLoft({ ...g, caps: false, thickness }));
assert.throws(() => validateLoft({ ...g, thickness: 0.01 }));
const linear = buildLoftControlMesh({ ...g, interpolation: 'linear' });
assert.deepEqual(linear.vertices[4].position, [0.025, 0.1, 0.095]);
assert.notDeepEqual(linear.vertices[4].position, mesh.vertices[4].position);
const budget = structuredClone(g);
budget.steps = 32;
budget.sections = Array.from({ length: 128 }, (_, i) => ({
  id: `section:budget-${i}`,
  points: Array.from({ length: 64 }, (_, j) => ({
    id: `point:profile-${j}`,
    position: [j, i, 0] as [number, number, number],
  })),
}));
assert.throws(() => validateLoft(budget), /50,000/);
assert.deepEqual(buildModelArtifact(source), artifact);
assert(exportModelGlb(source).bytes.length > 0);
const validator = new Ajv2020({ strict: false, allErrors: true });
const validate = validator.compile(schema);
assert(validate(recipe), JSON.stringify(validate.errors));
const operation = {
  kind: 'loft.point.set',
  partId: 'part:bust',
  sectionId: 'section:middle',
  pointId: 'point:right',
  position: [0.22, 0.4, 0],
};
assert(validator.compile(MODEL_OPERATION_SCHEMA)([operation]));
const edited = applyModelOperations(source, [operation]);
assert.notEqual(buildModelArtifact(edited).artifactHash, artifact.artifactHash);
const insert = {
  kind: 'loft.section.insert',
  partId: 'part:bust',
  afterSectionId: 'section:root',
  newSectionId: 'section:shoulder',
  fraction: 0.5,
};
const remove = {
  kind: 'loft.section.remove',
  partId: 'part:bust',
  sectionId: 'section:shoulder',
};
assert(validator.compile(MODEL_OPERATION_SCHEMA)([insert, remove]));
const transform = {
  kind: 'loft.sections.transform',
  partId: 'part:bust',
  sectionIds: ['section:middle', 'section:tip'],
  pivot: [0.1, 0.4, 0],
  translation: [0.05, 0, 0],
  rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
  scale: [2, 1, 1],
};
assert(validator.compile(MODEL_OPERATION_SCHEMA)([transform]));
const transformed = JSON.parse(applyModelOperations(source, [transform]))
  .parts[0].geometry;
assert.deepEqual(transformed.sections[0], g.sections[0]);
assert.deepEqual(
  transformed.sections.map((s: (typeof g.sections)[number]) => [
    s.id,
    s.points.map((p) => p.id),
  ]),
  g.sections.map((s) => [s.id, s.points.map((p) => p.id)]),
);
const rotated = transformed.sections[1].points[1].position;
assert(
  Math.abs(rotated[0] - 0.15) < 1e-12 &&
    Math.abs(rotated[1] - 0.56) < 1e-12 &&
    Math.abs(rotated[2]) < 1e-12,
);
for (const bad of [
  { ...transform, sectionIds: ['section:missing'] },
  { ...transform, sectionIds: ['section:tip', 'section:tip'] },
  { ...transform, rotation: [0, 0, 0, 0] },
  { ...transform, scale: [0, 1, 1] },
  { ...transform, translation: [Infinity, 0, 0] },
])
  assert.throws(() => applyModelOperations(source, [bad]));
const inserted = applyModelOperations(source, [insert]);
assert.deepEqual(JSON.parse(inserted).parts[0].geometry.sections[1].points[0], {
  id: 'point:front',
  position: [0.05, 0.2, 0.09],
});
assert.deepEqual(
  JSON.parse(applyModelOperations(inserted, [remove])),
  JSON.parse(source),
);
assert(buildModelArtifact(inserted).triangleCount > artifact.triangleCount);
for (const invalid of [
  { ...insert, fraction: 0 },
  { ...insert, newSectionId: 'section:root' },
  { ...insert, afterSectionId: 'section:tip' },
  { ...remove, sectionId: 'section:missing' },
])
  assert.throws(() => applyModelOperations(source, [invalid]));
assert.throws(() =>
  applyModelOperations(source, [
    { ...remove, sectionId: 'section:middle' },
    { ...remove, sectionId: 'section:root' },
  ]),
);
assert.equal(
  JSON.parse(edited).parts[0].geometry.sections[1].points[1].position[0],
  0.22,
);
for (const mutate of [
  (v: typeof g) => {
    v.sections[1].id = v.sections[0].id;
  },
  (v: typeof g) => {
    v.sections[1].points[0].id = 'point:other';
  },
  (v: typeof g) => {
    v.steps = 33;
  },
  (v: typeof g) => {
    v.sections[0].points[0].position[0] = NaN;
  },
]) {
  const bad = structuredClone(g);
  mutate(bad);
  assert.throws(() => validateLoft(bad));
}
assert.throws(
  () =>
    buildLoftControlMesh(g, () => {
      throw new Error('cancelled');
    }),
  /cancelled/,
);
assert.throws(() =>
  applyModelOperations(source, [
    { ...operation, sectionId: 'section:missing' },
  ]),
);
const legacy = {
  ...recipe,
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
};
assert(!validate(legacy));
assert.throws(() => parseModelRecipe(JSON.stringify(legacy)));
assert.throws(
  () =>
    buildModelArtifact(
      JSON.stringify({
        ...recipe,
        materials: recipe.materials.map((m) => ({
          ...m,
          baseColorTexture: { resourceId: 'image:test' },
        })),
      }),
    ),
  /UV/,
);
console.log(
  JSON.stringify({
    gate: 'P42 source loft',
    result: 'passed',
    triangles: artifact.triangleCount,
    sourcePreserved: true,
    scope:
      'schema, correspondence, bounded build, semantic edit, GLB and explicit UV limitation',
  }),
);
if (process.argv.includes('--integration')) {
  const evidence = evidenceRun('p42-loft');
  mkdirSync(join(evidence, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(evidence, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const project = manager.createProject({
    parentDirectory: join(evidence, 'projects'),
    directoryName: 'loft',
    name: 'Loft integration',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  });
  try {
    const path = 'models/loft.model.json';
    registry.execute('model.create', {
      path,
      expectedSourceHash: null,
      recipe,
    });
    const operations = [
      insert,
      { ...operation, sectionId: 'section:shoulder' },
      remove,
      operation,
      {
        kind: 'part.update',
        partId: 'part:bust',
        patch: { geometry: garmentGeometry },
      },
      {
        ...transform,
        sectionIds: ['section:hem'],
        pivot: [0, 0, 0],
        translation: [0.12, 0, 0],
        rotation: [0, Math.sin(0.1), 0, Math.cos(0.1)],
        scale: [1.15, 1, 0.85],
      },
    ];
    const saved = readFileSync(join(project.root, path), 'utf8'),
      input = { path, expectedSourceHash: modelSourceHash(saved), operations };
    for (const bundled of [false, true]) {
      const preview = callImportMcp<{
        files: { after: Array<{ content: string }> };
      }>(
        project.root,
        'model.preview',
        { command: 'model.edit', input },
        { bundled },
      );
      assert.equal(
        preview.files.after[0].content,
        applyModelOperations(saved, operations),
      );
      assert.equal(readFileSync(join(project.root, path), 'utf8'), saved);
    }
    const changes = new StudioChangeSetService({
      projectRoot: project.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      registry,
    });
    const proposal = await changes.propose({
      summary: 'Loft semantic point edit',
      operations: [{ command: 'model.edit', input }],
    });
    assert.throws(() => changes.apply(proposal.id));
    changes.approve(proposal.id); // Isolated test controller approval, never agent self-approval.
    changes.apply(proposal.id);
    const result = readFileSync(join(project.root, path), 'utf8');
    assert.equal(result, applyModelOperations(saved, operations));
    const observation = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(result),
    });
    const images = (observation.data as { images: Array<{ data: string }> })
      .images;
    assert.equal(images.length, 3);
    images.forEach((image, i) =>
      writeFileSync(
        join(evidence, `loft-${i}.png`),
        Buffer.from(image.data, 'base64'),
      ),
    );
    changes.rollback(proposal.id);
    assert.equal(readFileSync(join(project.root, path), 'utf8'), saved);
    console.log(
      JSON.stringify({
        gate: 'P42 loft MCP and observation',
        result: 'passed',
        evidence,
        approvalRollback: true,
        copilotAuthored: false,
      }),
    );
  } finally {
    registry.dispose();
    manager.closeProject();
  }
}
