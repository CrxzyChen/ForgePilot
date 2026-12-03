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
const id = 'changeset:1f435cf7-7737-430e-bbdd-a3c7a0a090aa',
  hash = '50b681bc238e5cb1361e374377ab71259308b70f67ff232f1011a12264563810';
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
  const change = changes.read(id);
  assert.equal(change.proposalHash, hash);
  assert.equal(change.status, 'awaitingApproval');
  assert.equal(change.files.length, 1);
  assert.equal(change.files[0].path, path);
  assert.equal(change.operations.length, 1);
  assert.equal(change.operations[0].command, 'model.edit');
  const before = readFileSync(join(root, path), 'utf8'),
    input = change.operations[0].input as {
      expectedSourceHash: string;
      operations: Array<{
        kind: string;
        partId: string;
        patch: Record<string, unknown>;
      }>;
    };
  assert.equal(modelSourceHash(before), change.files[0].beforeHash);
  assert.equal(input.expectedSourceHash, modelSourceHash(before));
  assert.equal(input.operations.length, 1);
  assert.equal(input.operations[0].kind, 'part.update');
  assert.equal(
    input.operations[0].partId,
    'r7-white-dress-study:part/continuous-character-cage',
  );
  assert.deepEqual(Object.keys(input.operations[0].patch), ['geometry']);
  const after = applyModelOperations(before, input.operations);
  assert.equal(modelSourceHash(after), change.files[0].afterHash);
  const old = parseModelRecipe(before),
    next = parseModelRecipe(after);
  assert.deepEqual(next.materials, old.materials);
  assert.equal(next.parts.length, old.parts.length);
  const a = old.parts[0],
    b = next.parts[0];
  assert(
    a.geometry.kind === 'controlMesh' && b.geometry.kind === 'controlMesh',
  );
  assert.deepEqual({ ...b, geometry: a.geometry }, a);
  assert.equal(b.geometry.subdivision, a.geometry.subdivision);
  assert.equal(b.geometry.shading, a.geometry.shading);
  assert.deepEqual(next.parts.slice(1), old.parts.slice(1));
  assert.equal(b.geometry.mesh.vertices.length, 2363);
  assert.equal(b.geometry.mesh.faces.length, 2438);
  const current = new Map(b.geometry.mesh.vertices.map((v) => [v.id, v]));
  let removed = 0,
    moved = 0;
  for (const v of a.geometry.mesh.vertices) {
    const n = current.get(v.id);
    if (!n) {
      assert(
        /:v\/[rl]\/(palm-root|palm|knuckles|fingers|hand-end)(\/|$)/.test(v.id),
      );
      removed++;
    } else if (JSON.stringify(v.position) !== JSON.stringify(n.position)) {
      assert(/:v\/[rl]\/(ear1|concha)\//.test(v.id));
      moved++;
    }
  }
  assert.equal(removed, 98);
  assert.equal(moved, 16);
  const built = buildModelArtifact(after);
  const evidence = join(root, '.aigame/local/r7-authoring/stage-a-r6');
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    join(evidence, 'review.json'),
    JSON.stringify(
      {
        id,
        hash,
        beforeHash: modelSourceHash(before),
        afterHash: modelSourceHash(after),
        removed,
        moved,
        vertices: 2363,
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
      const result = await registry.executeAsync('model.observe', {
        path,
        expectedSourceHash: modelSourceHash(after),
        ...settings,
      });
      const data = result.data as { images: Array<{ data: string }> };
      data.images.forEach((image, i) =>
        writeFileSync(
          join(evidence, `${name}-${i}.png`),
          Buffer.from(image.data, 'base64'),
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
      applied: process.argv.includes('--apply'),
    }),
  );
} finally {
  registry.dispose();
}
