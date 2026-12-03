import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../schemas/model-recipe.schema.json' with { type: 'json' };
import { defaultLoft, validateLoft, buildLoftSurface } from '../studio/model/model-loft.ts';
import { controlBustFixture } from './fixtures/control-bust.ts';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const original = defaultLoft();
const sampled = {
  ...original,
  profileSampling: { interpolation: 'catmull-rom' as const, steps: 8 },
  uvMapping: {
    seamPointId: 'point:right',
    scale: [1, 1] as [number, number],
    offset: [0, 0] as [number, number],
  },
};
const surface = buildLoftSurface(sampled),
  base = buildLoftSurface(original);
assert.equal(surface.mesh.vertices.length, base.mesh.vertices.length * 8);
for (let row = 0; row < 9; row++)
  for (let col = 0; col < 4; col++)
    assert.deepEqual(
      surface.mesh.vertices[row * 32 + col * 8].position,
      base.mesh.vertices[row * 4 + col].position,
    );
assert(
  surface.mesh.vertices[4].position.every(
    (value, axis) => Math.abs(value - [0.0625, 0, 0.0625][axis]) < 1e-12,
  ),
);
assert.equal(surface.uv!.length, surface.mesh.faces.length);
assert.equal(
  surface.mesh.vertices.length -
    surface.mesh.edges.length +
    surface.mesh.faces.length,
  2,
);
assert.deepEqual(original, defaultLoft());
for (const sampling of [
  { interpolation: 'bad', steps: 4 },
  { interpolation: 'linear', steps: 0 },
  { interpolation: 'linear', steps: 17 },
  { interpolation: 'linear', steps: 2.5 },
])
  assert.throws(() => validateLoft({ ...original, profileSampling: sampling }));
assert.throws(
  () =>
    validateLoft({
      ...original,
      profileSampling: { interpolation: 'linear', steps: 16 },
      sections: original.sections.map((s) => ({
        ...s,
        points: [...s.points, { id: 'point:extra', position: [0, 0, 0] }],
      })),
    }),
  /64 points/,
);
const recipe = controlBustFixture();
recipe.parts[0].geometry = original;
const source = JSON.stringify(recipe),
  operation = {
    kind: 'part.update',
    partId: 'part:bust',
    patch: { geometry: sampled },
  };
const edited = applyModelOperations(source, [operation]);
const validator = new Ajv2020({ strict: false }).compile(schema);
assert(validator(JSON.parse(edited)), JSON.stringify(validator.errors));
assert(
  buildModelArtifact(edited).triangleCount >
    buildModelArtifact(source).triangleCount,
);
console.log(
  'PASS closed profile interpolation, exact source knots, complete seam UV, capped topology, bounds and shared part update.',
);
if (process.argv.includes('--observe')) {
  const evidence = mkdtempSync(resolve('artifacts/p42-profile-'));
  mkdirSync(join(evidence, 'projects'));
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(evidence, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: join(evidence, 'projects'),
    directoryName: 'profile',
    name: 'Curved hair profile',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
    playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  });
  try {
    const path = 'models/hair.model.json';
    registry.execute('model.create', {
      path,
      expectedSourceHash: null,
      recipe,
    });
    const saved = readFileSync(join(root, path), 'utf8'),
      input = {
        path,
        expectedSourceHash: modelSourceHash(saved),
        operations: [operation],
      };
    for (const bundled of [false, true]) {
      callImportMcp(
        root,
        'model.preview',
        { command: 'model.edit', input },
        { bundled },
      );
      assert.equal(readFileSync(join(root, path), 'utf8'), saved);
    }
    const changes = new StudioChangeSetService({
      projectRoot: root,
      kernelCliPath,
      registry,
    });
    const proposal = await changes.propose({
      summary: 'Round hair cross section',
      operations: [{ command: 'model.edit', input }],
    });
    changes.approve(proposal.id);
    changes.apply(proposal.id);
    const output = readFileSync(join(root, path), 'utf8');
    assert.equal(output, applyModelOperations(saved, [operation]));
    const observation = await registry.executeAsync('model.observe', {
      path,
      expectedSourceHash: modelSourceHash(output),
    });
    const images = (observation.data as { images: Array<{ data: string }> })
      .images;
    assert.equal(images.length, 3);
    images.forEach((image, index) =>
      writeFileSync(
        join(evidence, `hair-${index}.png`),
        Buffer.from(image.data, 'base64'),
      ),
    );
    changes.rollback(proposal.id);
    assert.equal(readFileSync(join(root, path), 'utf8'), saved);
    console.log(
      JSON.stringify({
        gate: 'P42 profile source/bundled MCP and native observation',
        result: 'passed',
        evidence,
        copilotAuthored: false,
      }),
    );
  } finally {
    registry.dispose();
    manager.closeProject();
  }
}
