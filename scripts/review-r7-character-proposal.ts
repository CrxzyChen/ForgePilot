import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { buildModelArtifact, modelSourceHash } from '../studio/model/model-build.ts';
const whiteDress = process.argv.includes('--white-dress');
const root = resolve(
  whiteDress
    ? 'work/r7-studies/r7-white-dress-study'
    : 'work/projects/r7-character-study',
);
const id = whiteDress
  ? 'changeset:2371b268-eb36-43f0-9bc1-5dfc070033cd'
  : 'changeset:20622ff6-38a7-4604-a425-b2453a30ea1d';
const proposalHash = whiteDress
  ? 'b1ca8d70934509be7a415499de6103f06b8a92f4b9b69ef498e82b36975956a1'
  : '721e6badee9819bcbe8f11b43a8a221a7f39eb2c743be2e9b484bf510ede3f70';
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
try {
  const change = changes.read(id);
  assert.equal(change.proposalHash, proposalHash);
  assert.equal(change.files.length, 1);
  const file = JSON.parse(
    readFileSync(
      join(root, '.aigame/local/changes', `${id.replace(':', '_')}.json`),
      'utf8',
    ),
  ).files[0] as (typeof change.files)[number];
  assert.equal(file.path, 'models/character.model.json');
  assert.equal(file.beforeHash, null);
  assert.equal(change.operations.length, 1);
  assert.equal(change.operations[0].command, 'model.create');
  // Large textual diffs omit inline text; reconstruct the canonical source from
  // the reviewed create operation and require the exact preview hash.
  const recipe = parseModelRecipe(
    JSON.stringify((change.operations[0].input as { recipe: unknown }).recipe),
  );
  const source = `${JSON.stringify(recipe, null, 2)}\n`;
  assert.equal(modelSourceHash(source), change.files[0].afterHash);
  const artifact = buildModelArtifact(source);
  assert(
    recipe.parts.every((part) => part.geometry.kind === 'controlMesh'),
    'Review expected continuous control cages, not primitive assembly.',
  );
  console.log(
    JSON.stringify({
      reviewed: id,
      modelId: recipe.modelId,
      parts: artifact.partCount,
      triangles: artifact.triangleCount,
      bounds: artifact.geometry.bounds,
      sourceHash: modelSourceHash(source),
    }),
  );
  if (process.argv.includes('--apply')) {
    if (change.status === 'awaitingApproval') {
      assert(!existsSync(join(root, file.path)));
      changes.approve(id);
      changes.apply(id);
    } else assert(['applied', 'tested'].includes(change.status));
    assert.equal(readFileSync(join(root, file.path), 'utf8'), source);
    const observation = await registry.executeAsync('model.observe', {
      path: file.path,
      expectedSourceHash: modelSourceHash(source),
    });
    const evidence = join(root, '.aigame/local/r7-authoring/stage-a');
    mkdirSync(evidence, { recursive: true });
    const data = observation.data as { images: Array<{ data: string }> };
    assert.equal(data.images.length, 3);
    data.images.forEach((image, index) =>
      writeFileSync(
        join(evidence, `view-${index}.png`),
        Buffer.from(image.data, 'base64'),
      ),
    );
    writeFileSync(
      join(evidence, 'observation.json'),
      JSON.stringify(data, null, 2),
    );
    const authored = JSON.parse(
      readFileSync(
        join(root, '.aigame/local/r7-authoring/proposal-turn.json'),
        'utf8',
      ),
    );
    writeFileSync(
      join(evidence, 'authorship.json'),
      JSON.stringify(
        {
          threadId: authored.threadId,
          turnId: authored.turnId,
          proposalId: id,
          proposalHash,
          geometryAuthor: 'Studio bundled Copilot',
          applicationReviewer: 'outer development agent',
          ownerVisualAcceptance: 'NOT_RUN',
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({ applied: id, evidence, visualAcceptance: 'NOT_RUN' }),
    );
  }
} finally {
  registry.dispose();
}
