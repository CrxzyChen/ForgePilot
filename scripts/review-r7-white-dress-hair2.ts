import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { modelSourceHash, buildModelArtifact } from '../studio/model/model-build.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
const root = resolve('work/r7-studies/r7-white-dress-study'),
  path = 'models/character.model.json';
const id = 'changeset:27a1683a-97d2-4165-8c4f-bb154591847d',
  hash = '58f841f8a456f7017184ef1e86c8c41dee6336420fba83a8e13183a70cb302a2';
const expected =
  '76b8427542161b3a3f8a5ddfc803f5f03dac0a8cf3b8515bec253e41c234deef';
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
  const c = changes.read(id);
  assert.equal(c.status, 'awaitingApproval');
  assert.equal(c.proposalHash, hash);
  assert.equal(c.files.length, 1);
  assert.equal(c.files[0].path, path);
  assert.equal(c.operations.length, 1);
  assert.equal(c.operations[0].command, 'model.edit');
  const before = readFileSync(join(root, path), 'utf8'),
    input = c.operations[0].input as {
      expectedSourceHash: string;
      operations: Array<{ kind: string }>;
    };
  assert.equal(modelSourceHash(before), c.files[0].beforeHash);
  assert.equal(input.expectedSourceHash, modelSourceHash(before));
  assert.equal(input.operations.length, 21);
  assert.equal(
    input.operations.filter((o) => o.kind === 'part.update').length,
    20,
  );
  assert.equal(input.operations.filter((o) => o.kind === 'part.add').length, 1);
  const after = applyModelOperations(before, input.operations);
  assert.equal(modelSourceHash(after), c.files[0].afterHash);
  assert.equal(modelSourceHash(after), expected);
  const a = parseModelRecipe(before),
    b = parseModelRecipe(after);
  assert.equal(b.parts.length, a.parts.length + 1);
  assert.deepEqual(b.materials, a.materials);
  for (const old of a.parts) {
    const next = b.parts.find((p) => p.id === old.id);
    assert(next);
    if (!old.id.includes(':part/hair/')) {
      assert.deepEqual(next, old);
      continue;
    }
    assert(old.geometry.kind === 'loft' && next.geometry.kind === 'loft');
    const neutral = structuredClone(next);
    neutral.geometry = old.geometry;
    assert.deepEqual(neutral, old);
    // The restored edit retains existing section/point identities; positions vary.
    for (const section of old.geometry.sections) {
      const match: typeof section | undefined = next.geometry.sections.find(
        (s) => s.id === section.id,
      );
      assert(match);
      assert.deepEqual(
        match.points.map((p) => p.id),
        section.points.map((p) => p.id),
      );
    }
  }
  const scalp = b.parts.find(
    (p) => p.id === 'r7-white-dress-study:part/hair/scalp-foundation',
  );
  assert(scalp?.geometry.kind === 'controlMesh');
  assert.equal(scalp.geometry.mesh.vertices.length, 225);
  const built = buildModelArtifact(after);
  assert.equal(built.triangleCount, 66324);
  const evidence = join(root, '.aigame/local/r7-authoring/stage-b-hair2');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    join(evidence, 'review.json'),
    JSON.stringify(
      {
        id,
        hash,
        sourceHash: expected,
        triangles: built.triangleCount,
        author: 'Studio bundled Copilot',
        preservedBodyEyesMaterials: true,
        recoveredExactPreviewHash: true,
        visualAcceptance: 'NOT_RUN',
      },
      null,
      2,
    ),
  );
  if (process.argv.includes('--apply')) {
    changes.approve(id);
    changes.apply(id);
    assert.equal(readFileSync(join(root, path), 'utf8'), after);
    for (const [name, settings] of Object.entries({
      body: { views: ['front', 'side', 'perspective', 'back'] },
      face: {
        views: ['front', 'side', 'perspective'],
        focus: { center: [0, 1.56, 0.025], radius: 0.135 },
      },
    })) {
      const r = await registry.executeAsync('model.observe', {
          path,
          expectedSourceHash: expected,
          ...settings,
        }),
        data = r.data as { images: Array<{ data: string }> };
      assert(data.images?.length);
      data.images.forEach((im, i) =>
        writeFileSync(
          join(evidence, `${name}-${i}.png`),
          Buffer.from(im.data, 'base64'),
        ),
      );
      writeFileSync(
        join(evidence, `${name}-observation.json`),
        JSON.stringify(data, null, 2),
      );
    }
  }
  console.log(
    JSON.stringify({
      result: 'passed',
      evidence,
      sourceHash: expected,
      applied: process.argv.includes('--apply'),
    }),
  );
} finally {
  registry.dispose();
}
