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
const id = 'changeset:97202444-a1cc-4c2b-84e6-6be7ba36a55b',
  hash = '752bf7e75e81a95483efdf36bcbee560c632ad1611e6f783239a822fbb321ee3';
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
  assert(
    input.operations.every((o) =>
      ['mesh.vertices.set', 'material.set', 'part.add'].includes(o.kind),
    ),
  );
  const after = applyModelOperations(before, input.operations);
  assert.equal(modelSourceHash(after), c.files[0].afterHash);
  const a = parseModelRecipe(before),
    b = parseModelRecipe(after);
  assert.equal(b.parts.length, a.parts.length + 20);
  assert.equal(b.materials.length, a.materials.length + 2);
  for (const m of a.materials)
    assert.deepEqual(
      b.materials.find((x) => x.id === m.id),
      m,
    );
  assert.deepEqual(b.parts.slice(1, a.parts.length), a.parts.slice(1));
  assert(
    b.parts
      .slice(a.parts.length)
      .every((p) => p.id.includes(':part/hair/') && p.geometry.kind === 'loft'),
  );
  const old = a.parts[0],
    next = b.parts[0];
  assert(
    old.geometry.kind === 'controlMesh' && next.geometry.kind === 'controlMesh',
  );
  assert.deepEqual(old.geometry.mesh.faces, next.geometry.mesh.faces);
  assert.deepEqual(old.geometry.mesh.edges, next.geometry.mesh.edges);
  assert.equal(
    old.geometry.mesh.vertices.length,
    next.geometry.mesh.vertices.length,
  );
  let moved = 0;
  old.geometry.mesh.vertices.forEach((v, i) => {
    const n =
      next.geometry.kind === 'controlMesh'
        ? next.geometry.mesh.vertices[i]
        : null;
    assert(n);
    assert.equal(v.id, n.id);
    if (JSON.stringify(v.position) !== JSON.stringify(n.position)) {
      assert(/:v\/(philtrum|nose|bridge|face-detail)\//.test(v.id));
      moved++;
    }
  });
  const neutral = structuredClone(next);
  assert(neutral.geometry.kind === 'controlMesh');
  neutral.geometry.mesh.vertices = old.geometry.mesh.vertices;
  assert.deepEqual(neutral, old);
  assert(moved > 0);
  const built = buildModelArtifact(after),
    evidence = join(root, '.aigame/local/r7-authoring/stage-b-hair1');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    join(evidence, 'review.json'),
    JSON.stringify(
      {
        id,
        hash,
        sourceHash: modelSourceHash(after),
        moved,
        addedHairParts: 20,
        triangles: built.triangleCount,
        author: 'Studio bundled Copilot',
        visualAcceptance: 'NOT_RUN',
      },
      null,
      2,
    ),
  );
  if (process.argv.includes('--apply')) {
    changes.approve(id);
    changes.apply(id);
    assert(readFileSync(join(root, path), 'utf8') === after);
    for (const [name, settings] of Object.entries({
      body: { views: ['front', 'side', 'perspective', 'back'] },
      face: {
        views: ['front', 'side', 'perspective'],
        focus: { center: [0, 1.56, 0.025], radius: 0.135 },
      },
    })) {
      const r = await registry.executeAsync('model.observe', {
          path,
          expectedSourceHash: modelSourceHash(after),
          ...settings,
        }),
        data = r.data as { images: Array<{ data: string }> };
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
      moved,
      applied: process.argv.includes('--apply'),
    }),
  );
} finally {
  registry.dispose();
}
