import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseAnimationLayerStack } from '../studio/animation/animation-layer-stack-parser.ts';
import { sampleAnimationLayerStack } from '../studio/animation/animation-layer-stack.ts';
import { editAnimationLayers, type AnimationLayerEdit } from '../studio/animation/animation-layer-edit.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source = parseAnimationSource(
  readFileSync(join(fixture.root, fixture.sourcePath), 'utf8'),
);
const prior = readFileSync(join(fixture.root, fixture.stackPath), 'utf8');
const stack = parseAnimationLayerStack(prior, source);
const evidence = mkdtempSync(resolve('artifacts/p50-layer-edit-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  name: 'Layer edits',
});
manager.closeProject();
const edits: AnimationLayerEdit[] = [
  { kind: 'layer.upsert', layer: { ...stack.layers[0], weight: 0 } },
];
const edited = editAnimationLayers(stack, source, edits);
assert.notDeepEqual(
  sampleAnimationLayerStack(source, edited, 15, { aim: 1 }),
  sampleAnimationLayerStack(source, stack, 15, { aim: 1 }),
);
assert.deepEqual(stack.layers[0].weight, { parameterId: 'aim' });
const two = editAnimationLayers(stack, source, [
  {
    kind: 'layer.upsert',
    layer: {
      id: 'layer:reset',
      treeId: stack.baseTreeId,
      mode: 'override',
      weight: 1,
      mask: null,
    },
  },
]);
const reversed = editAnimationLayers(two, source, [
  { kind: 'layers.order', ids: two.layers.map((l) => l.id).reverse() },
]);
assert.notDeepEqual(
  sampleAnimationLayerStack(source, two, 15, { aim: 1 }),
  sampleAnimationLayerStack(source, reversed, 15, { aim: 1 }),
);
assert.throws(() =>
  editAnimationLayers(two, source, [
    { kind: 'layers.order', ids: [two.layers[0].id] },
  ]),
);
assert.throws(() =>
  editAnimationLayers(two, source, [
    { kind: 'layers.order', ids: [two.layers[0].id, two.layers[0].id] },
  ]),
);
assert.throws(() =>
  editAnimationLayers(stack, source, [
    { kind: 'tree.remove', id: stack.layers[0].treeId },
  ]),
);
const removed = editAnimationLayers(stack, source, [
  { kind: 'tree.remove', id: stack.layers[0].treeId },
  { kind: 'layer.remove', id: stack.layers[0].id },
]);
assert.equal(removed.layers.length, 0);
assert.throws(() =>
  editAnimationLayers(stack, source, [
    { kind: 'base.set', treeId: 'tree:missing' },
  ]),
);
assert.throws(() =>
  editAnimationLayers(stack, source, [
    {
      kind: 'layer.upsert',
      layer: {
        ...stack.layers[0],
        mask: [{ kind: 'bone', id: 'bone:missing', weight: 1 }],
      },
    },
  ]),
);
const path = 'animations/layer-source.animation.json',
  stackPath = 'animations/layers/edit.layers.json';
mkdirSync(join(project.root, 'animations/layers'), { recursive: true });
const content = JSON.stringify(source),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
writeFileSync(join(project.root, path), content);
writeFileSync(join(project.root, stackPath), prior);
const args = {
  path,
  expectedSourceHash: hash(content),
  stackPath,
  expectedStackHash: hash(prior),
  edits,
};
const preview = callImportMcp<{ operations: unknown[] }>(
  project.root,
  'animation.layer_stack.edit_preview',
  args,
);
assert.equal(readFileSync(join(project.root, stackPath), 'utf8'), prior);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose',
  { summary: 'Edit layer weight', operations: preview.operations },
);
callImportMcp(project.root, 'change.apply', proposal);
assert.deepEqual(
  JSON.parse(readFileSync(join(project.root, stackPath), 'utf8')),
  edited,
);
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo layer edit',
  },
);
callImportMcp(project.root, 'change.apply', inverse);
assert.equal(readFileSync(join(project.root, stackPath), 'utf8'), prior);
const read = (p: string) =>
  p === path
    ? { path, source: content, hash: hash(content) }
    : { path: stackPath, source: prior, hash: hash(prior) };
assert.throws(() =>
  animationQueries.execute(
    'animation.layer_stack.edit_preview',
    { ...args, expectedStackHash: '0'.repeat(64) },
    { read: read },
  ),
);
assert.throws(() =>
  animationQueries.execute(
    'animation.layer_stack.edit_preview',
    { ...args, edits: [{ kind: 'layer.remove', index: 0 }] },
    { read: read },
  ),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { status: 'PASS', edited, reversed, preview, applyRollback: true },
    null,
    2,
  ),
);
console.log(
  'PASS layer semantic edits, order changes actual poses, invalid references, MCP apply/rollback: ' +
    evidence,
);
