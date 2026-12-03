import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { previewAnimationMorphMigration } from '../studio/animation/animation-morph-migration.ts';
import { scanAnimationReferences } from '../studio/animation/animation-reference-scan.ts';
import { sampleAnimationMorphCommand } from '../studio/animation/animation-morph-command.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-migration-'));
const root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return { path, source, hash: hash(source) };
};
const scenePath = 'scenes/main.game.json';
const scene = JSON.parse(read(scenePath).source);
const mesh = scene.objects[0].components[1].data;
const path: string = mesh.morph.morphPath;
const morph = JSON.parse(read(path).source);
const oldId = morph.targets[0].id;
const newId = 'morph-target:migrated-expression';
const secondId = 'morph-target:secondary-expression';
morph.targets.push({
  id: secondId,
  name: 'Secondary expression',
  defaultWeight: 0,
  deltas: [],
});
const original = JSON.stringify(morph, null, 2) + '\n';
writeFileSync(join(root, path), original);
mesh.morph.morphHash = hash(original);
mesh.morph.weights = { [oldId]: 0.75 };
const sceneText = JSON.stringify(scene, null, 2) + '\n';
writeFileSync(join(root, scenePath), sceneText);
mkdirSync(join(root, 'prefabs'), { recursive: true });
const prefabPath = 'prefabs/expression.json';
const prefabText = JSON.stringify({
  binding: { ...mesh.morph, weights: { [oldId]: -0.25 } },
});
writeFileSync(join(root, prefabPath), prefabText);
morph.targets[0].id = newId;
morph.targets.pop();
for (const track of morph.tracks)
  if (track.targetId === oldId) track.targetId = newId;
const sourcePath = mesh.animation.sourcePath;
const modelPaths = scanAnimationReferences(root, []).documents.filter((d) =>
  d.path.endsWith('.model.json'),
);
assert.equal(modelPaths.length, 1);
const modelPath = modelPaths[0].path;
const input = {
  sourcePath,
  modelPath,
  morphPath: path,
  skinId: mesh.animation.skinId,
  expectedSourceHash: read(sourcePath).hash,
  expectedModelHash: read(modelPath).hash,
  expectedMorphHash: hash(original),
  morph,
  targetMap: { [oldId]: newId, [secondId]: newId },
};
const scan = (ids: readonly string[]) => scanAnimationReferences(root, ids);
const plan = previewAnimationMorphMigration(input, read, scan);
assert.equal(plan.references.length, 2);
assert.throws(
  () => previewAnimationMorphMigration({ ...input, targetMap: {} }, read, scan),
  /MIGRATION_MAP/,
);
assert.throws(
  () =>
    previewAnimationMorphMigration(
      { ...input, targetMap: { [oldId]: 'morph-target:absent' } },
      read,
      scan,
    ),
  /MIGRATION_MAP/,
);
const dropped = previewAnimationMorphMigration(
  { ...input, targetMap: { [oldId]: null, [secondId]: null } },
  read,
  scan,
);
assert.deepEqual(
  JSON.parse(dropped.files.find((f) => f.path === prefabPath)!.content).binding
    .weights,
  {},
);
const collision = JSON.stringify({
  binding: { ...mesh.morph, weights: { [oldId]: 0.5, [secondId]: 0.25 } },
});
writeFileSync(join(root, prefabPath), collision);
assert.throws(
  () => previewAnimationMorphMigration(input, read, scan),
  /MIGRATION_COLLISION/,
);
writeFileSync(join(root, prefabPath), prefabText);
assert.throws(
  () =>
    previewAnimationMorphMigration(
      {
        ...plan.operations[0].input,
        expectedReferenceRevision: '0'.repeat(64),
      },
      read,
      scan,
      true,
    ),
  /MIGRATION_STALE/,
);
console.log('target map, drop, collision and reference revision checks passed');
const sample = (tick: number) => {
  const { morph: _m, targetMap: _t, ...args } = input;
  return sampleAnimationMorphCommand(
    {
      ...args,
      expectedMorphHash: read(path).hash,
      simulationTick: tick,
      state: mesh.animation.state,
    },
    read,
  );
};
const samples = [0, 15, 30, 60].map(sample);
type Proposal = { id: string; proposalHash: string };
const preview = callImportMcp<typeof plan>(
  root,
  'animation.morph.migrate_preview',
  input,
);
assert.deepEqual(preview, plan);
assert.equal(read(scenePath).source, sceneText);
assert.equal(read(path).source, original);
const proposal = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Migrate expression target and scene/prefab overrides',
  operations: preview.operations,
});
callImportMcp(root, 'change.apply', proposal);
const changed = read(path);
for (const [index, tick] of [0, 15, 30, 60].entries()) {
  const after = sample(tick);
  assert.deepEqual(after.vertices, samples[index].vertices);
  assert.equal(after.weights[newId], samples[index].weights[oldId]);
}
assert.equal(JSON.parse(changed.source).targets[0].id, newId);
for (const [p, weight] of [
  [scenePath, 0.75],
  [prefabPath, -0.25],
] as const) {
  const document = JSON.parse(read(p).source);
  const binding =
    p === scenePath
      ? document.objects[0].components[1].data.morph
      : document.binding;
  assert.equal(binding.morphHash, changed.hash);
  assert.deepEqual(binding.weights, { [newId]: weight });
}
const rollback = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Undo target migration',
});
callImportMcp(root, 'change.apply', rollback);
assert.equal(read(path).source, original);
assert.equal(read(scenePath).source, sceneText);
assert.equal(read(prefabPath).source, prefabText);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      root,
      passed: true,
      proposal,
      rollback,
      referenceCount: plan.references.length,
      checks: [
        'explicit-map',
        'drop-policy',
        'collision-rejected',
        'stale-scan-rejected',
        'shared-MCP-preview-parity',
        'scene-prefab-weight-preservation',
        'binding-version-refresh',
        'exact-inverse',
      ],
      limitation:
        'No migration UI, dynamic script references, import ownership or rendered acceptance claimed.',
    },
    null,
    2,
  ),
);
console.log(`morph target migration passed: ${output}`);
