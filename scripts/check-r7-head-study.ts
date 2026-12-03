import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';

const root = resolve('work/r7-studies/r7-white-dress-study');
const path = 'models/head-design-study.model.json';
const refine = process.argv.includes('--refine');
const evidence = join(
  root,
  `.aigame/local/r7-authoring/head-design-study${refine ? '-r2' : ''}`,
);
const oldPath = join(root, 'models/character.model.json');
const oldSource = readFileSync(oldPath, 'utf8');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
try {
  const candidates = changes
    .list()
    .filter(
      (c) =>
        c.files.length === 1 &&
        c.files[0].path === path &&
        c.operations.length === 1 &&
        c.operations[0].command === (refine ? 'model.edit' : 'model.create'),
    );
  assert.equal(
    candidates.length,
    1,
    'Expected one unambiguous head-only proposal',
  );
  const change = changes.read(candidates[0].id);
  const input = change.operations[0].input as {
    path: string;
    expectedSourceHash: string | null;
    recipe: unknown;
    operations: unknown;
  };
  assert.equal(input.path, path);
  mkdirSync(evidence, { recursive: true });
  let source: string;
  if (refine) {
    const snapshot = join(evidence, 'before.model.json');
    const before = existsSync(snapshot)
      ? readFileSync(snapshot, 'utf8')
      : readFileSync(join(root, path), 'utf8');
    assert.equal(modelSourceHash(before), input.expectedSourceHash);
    source = applyModelOperations(before, input.operations);
    assert.equal(modelSourceHash(source), change.files[0].afterHash);
    const previous = parseModelRecipe(before),
      next = parseModelRecipe(source);
    assert.deepEqual(next.materials, previous.materials, 'No material tricks');
    assert.deepEqual(
      next.parts.map((p) => p.id),
      previous.parts.map((p) => p.id),
      'Preserve part identities',
    );
    if (!existsSync(snapshot)) writeFileSync(snapshot, before);
  } else {
    assert.equal(input.expectedSourceHash, null);
    source = JSON.stringify(input.recipe, null, 2) + '\n';
  }
  const recipe = parseModelRecipe(source);
  const build = buildModelArtifact(source);
  assert.equal(
    build.artifactHash,
    buildModelArtifact(source).artifactHash,
    'Deterministic build',
  );
  const head = recipe.parts.find((p) => p.geometry.kind === 'controlMesh');
  assert(
    head?.geometry.kind === 'controlMesh',
    'Continuous head cage required',
  );
  assert(
    recipe.parts.some((p) => p.geometry.kind === 'loft'),
    'Editable hair loft required',
  );
  // Test the actual authored geometry through the shared reducer, not a replacement fixture.
  const vertex =
    head.geometry.mesh.vertices.find((v) => /cheek/i.test(v.id)) ??
    head.geometry.mesh.vertices[0];
  const displaced = [...vertex.position] as [number, number, number];
  displaced[0] += 0.002;
  const edited = applyModelOperations(source, [
    {
      kind: 'mesh.vertices.set',
      partId: head.id,
      vertices: [{ id: vertex.id, position: displaced }],
    },
  ]);
  assert.notEqual(buildModelArtifact(edited).artifactHash, build.artifactHash);
  const restored = applyModelOperations(edited, [
    { kind: 'mesh.vertices.set', partId: head.id, vertices: [vertex] },
  ]);
  assert.deepEqual(
    parseModelRecipe(restored),
    recipe,
    'Local edit exactly reversible',
  );
  const lock = recipe.parts.find((p) => p.geometry.kind === 'loft');
  assert(lock?.geometry.kind === 'loft');
  const section = lock.geometry.sections.at(-1)!;
  const point = section.points[0];
  const tip = [...point.position] as [number, number, number];
  tip[0] += 0.003;
  const tipEdit = (position: [number, number, number]) => [
    {
      kind: 'loft.point.set',
      partId: lock.id,
      sectionId: section.id,
      pointId: point.id,
      position,
    },
  ];
  const editedHair = applyModelOperations(source, tipEdit(tip));
  assert.notEqual(
    buildModelArtifact(editedHair).artifactHash,
    build.artifactHash,
  );
  assert.deepEqual(
    parseModelRecipe(applyModelOperations(editedHair, tipEdit(point.position))),
    recipe,
  );
  mkdirSync(evidence, { recursive: true });
  if (process.argv.includes('--apply')) {
    if (change.status === 'awaitingApproval') changes.approve(change.id);
    if (changes.read(change.id).status === 'approved') changes.apply(change.id);
    assert(existsSync(join(root, path)));
    assert.deepEqual(
      parseModelRecipe(readFileSync(join(root, path), 'utf8')),
      recipe,
    );
    const saved = readFileSync(join(root, path), 'utf8');
    const observed = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(saved),
      views: ['front', 'side', 'perspective', 'back'],
    });
    const data = observed.data as {
      images: Array<{ data: string; view: string }>;
    };
    assert.equal(data.images.length, 4);
    for (const im of data.images)
      writeFileSync(
        join(evidence, `${im.view}.png`),
        Buffer.from(im.data, 'base64'),
      );
  }
  assert.equal(readFileSync(oldPath, 'utf8'), oldSource);
  const report = {
    changeId: change.id,
    proposalHash: change.proposalHash,
    parts: recipe.parts.length,
    triangles: build.triangleCount,
    sourceHash: modelSourceHash(source),
    author: 'Studio Copilot',
    oldCharacterUnchanged: true,
    deterministicBuild: true,
    localVertexEditReversible: true,
    localHairEditReversible: true,
    editVertexId: vertex.id,
    applied: process.argv.includes('--apply'),
    visualAcceptance: 'pending',
    scope: 'Static head and hair geometry; no full character or UI acceptance',
  };
  writeFileSync(join(evidence, 'checks.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally {
  registry.dispose();
}
