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
const r2 = process.argv.includes('--r2');
const r3 = process.argv.includes('--r3');
const r4 = process.argv.includes('--r4');
const r5 = process.argv.includes('--r5');
assert([r2, r3, r4, r5].filter(Boolean).length <= 1);
const id = r5
    ? 'changeset:3e9f74c4-27b4-4ba8-8608-7f328f3de4f2'
    : r4
      ? 'changeset:9f448ec0-74a0-43d6-84fa-c3c8da3a19cc'
      : r3
        ? 'changeset:1c06a2a4-96fd-4c06-b31a-c92375f47806'
        : r2
          ? 'changeset:13285f8c-7035-4760-9571-5b64cd6a9b9a'
          : 'changeset:b40c209e-eb4c-494c-ac4e-e2bc5b1cc0bc',
  hash = r5
    ? 'aa397da0402725844690b1657a0a2666f0cb3db7ec87081258fbbe188a61293a'
    : r4
      ? 'e77dc48d9a1f41150c8980804657555ec1e9fe9ab06406910d79693b6743dbf5'
      : r3
        ? '082437f5e5d4df9e23ec7545b98405ac7ff7eaa586a40acbc5cd7da14df461ab'
        : r2
          ? '651a823c93ae4d2b4c22a17c307db7a61b8ecc186df355e03ca7629dfb7a001c'
          : '46f2c3b3e62f19fb1605bb93c532162a60865e7e3e1990bfc4def9b39c24269a';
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
  assert.equal(change.files.length, 1);
  assert.equal(change.files[0].path, path);
  assert.equal(change.status, 'awaitingApproval');
  assert.equal(change.operations.length, 1);
  assert.equal(change.operations[0].command, 'model.edit');
  const before = readFileSync(join(root, path), 'utf8');
  assert.equal(modelSourceHash(before), change.files[0].beforeHash);
  const input = change.operations[0].input as {
    expectedSourceHash: string;
    operations: Array<{ kind: string }>;
  };
  assert.equal(input.expectedSourceHash, modelSourceHash(before));
  assert(
    input.operations.every((op) =>
      (r4
        ? ['part.update']
        : r3
          ? ['part.update', 'mesh.vertices.set']
          : r2
            ? [
                'part.update',
                'mesh.face.extrude',
                'mesh.vertices.set',
                'material.set',
                'part.add',
              ]
            : ['mesh.vertices.set', 'mesh.vertices.relax']
      ).includes(op.kind),
    ),
  );
  const after = applyModelOperations(before, input.operations);
  assert.equal(modelSourceHash(after), change.files[0].afterHash);
  const old = parseModelRecipe(before),
    next = parseModelRecipe(after);
  assert.equal(next.parts.length, old.parts.length + (r2 ? 2 : 0));
  if (!r2) assert.deepEqual(next.materials, old.materials);
  else {
    for (const material of old.materials)
      assert.deepEqual(
        next.materials.find((m) => m.id === material.id),
        material,
      );
    assert(
      next.parts
        .slice(old.parts.length)
        .every(
          (p) => p.id.endsWith('-eye-globe') && p.geometry.kind === 'sphere',
        ),
    );
  }
  let moved = 0;
  for (let p = 0; p < old.parts.length; p++) {
    const a = old.parts[p],
      b = next.parts[p];
    if (r5 && a.geometry.kind === 'sphere') {
      assert.deepEqual(a, b);
      continue;
    }
    if ((r3 || r4) && a.geometry.kind === 'sphere') {
      assert(a.id.endsWith('-eye-globe'));
      assert.deepEqual(b.geometry, { ...a.geometry, shading: 'smooth' });
      assert.deepEqual(
        { ...b, geometry: a.geometry, transform: a.transform },
        a,
      );
      continue;
    }
    assert(
      a.geometry.kind === 'controlMesh' && b.geometry.kind === 'controlMesh',
    );
    if (!r2 && !r4) {
      assert.deepEqual(a.geometry.mesh.edges, b.geometry.mesh.edges);
      assert.deepEqual(a.geometry.mesh.faces, b.geometry.mesh.faces);
    }
    assert.deepEqual(
      a.geometry.mesh.vertices.map((v) => v.id),
      b.geometry.mesh.vertices
        .slice(0, a.geometry.mesh.vertices.length)
        .map((v) => v.id),
    );
    if (r2 || r4) {
      assert.equal(
        b.geometry.mesh.vertices.length,
        a.geometry.mesh.vertices.length + 32,
      );
      assert.equal(b.geometry.subdivision, a.geometry.subdivision);
    }
    if (r4)
      assert.equal(
        b.geometry.mesh.faces.length,
        a.geometry.mesh.faces.length + 24,
      );
    for (let i = 0; i < a.geometry.mesh.vertices.length; i++)
      if (
        JSON.stringify(a.geometry.mesh.vertices[i].position) !==
        JSON.stringify(b.geometry.mesh.vertices[i].position)
      )
        moved++;
    const neutral = structuredClone(b);
    assert(neutral.geometry.kind === 'controlMesh');
    if (r2 || r4) neutral.geometry = a.geometry;
    else neutral.geometry.mesh.vertices = a.geometry.mesh.vertices;
    assert.deepEqual(
      neutral,
      a,
      'Unrelated part properties must remain unchanged',
    );
  }
  assert(moved > 0);
  if (r3) assert.equal(moved, 64);
  const built = buildModelArtifact(after);
  const evidence = join(
    root,
    `.aigame/local/r7-authoring/stage-a-r${r5 ? 5 : r4 ? 4 : r3 ? 3 : r2 ? 2 : 1}`,
  );
  mkdirSync(evidence, { recursive: true });
  writeFileSync(
    join(evidence, 'review.json'),
    JSON.stringify(
      {
        id,
        proposalHash: hash,
        beforeHash: modelSourceHash(before),
        afterHash: modelSourceHash(after),
        moved,
        triangles: built.triangleCount,
        geometryAuthor: 'Studio bundled Copilot',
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
      moved,
      applied: process.argv.includes('--apply'),
    }),
  );
} finally {
  registry.dispose();
}
