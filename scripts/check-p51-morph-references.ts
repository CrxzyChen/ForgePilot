import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { animationMorphRemovalReports } from '../studio/animation/animation-morph-references.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-references-'));
const root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const scenePath = 'scenes/main.game.json';
const sceneText = read(scenePath);
const drawable = base.snapshot.payload.drawables.find(
  (d: { morph?: unknown }) => d.morph,
);
const path: string = drawable.morph.morphPath;
const original = read(path);
const replacement = 'animations/morphs/migrated.morph.json';
const rejected = (action: () => unknown) => {
  assert.throws(action, { code: 'ANIMATION_MORPH_REFERENCE_IN_USE' });
  assert.equal(read(path), original);
  assert.equal(read(scenePath), sceneText);
};
rejected(() => registry.execute('project.file.trash', { path }));
rejected(() =>
  registry.execute('project.file.rename', { from: path, to: replacement }),
);
rejected(() =>
  registry.applyApprovedFiles('Reject dangling deletion', [
    { path, content: null },
  ]),
);
for (const alias of [
  `./${path}`,
  path.replace('animations/', 'animations//'),
  path.toUpperCase(),
]) {
  assert.throws(
    () => registry.execute('project.file.trash', { path: alias }),
    (error) =>
      /PATH_UNSAFE/.test(String(error)) ||
      (error as { code?: string }).code === 'MODEL_TRANSACTION_PATH_UNSAFE',
  );
  assert.equal(read(path), original);
}
assert(!existsSync(join(root, replacement)));
for (const alias of [`${path}.`, `${path} `]) {
  assert.throws(
    () =>
      animationMorphRemovalReports(
        root,
        [{ path: alias, content: original }],
        [{ path: alias, content: null }],
      ),
    { code: 'MODEL_TRANSACTION_PATH_UNSAFE' },
  );
}
console.log(
  'direct trash, rename and final transaction deletion rejected without writes',
);

// Target removal checks resource-scoped overrides and the final revision pin.
const prior = JSON.parse(original);
const targetId = prior.targets[0].id;
const next = structuredClone(prior);
next.targets[0].id = 'morph-target:replacement';
next.tracks = [];
const nextText = JSON.stringify(next);
const before = [{ path, content: original }];
const report = (scene: string) =>
  animationMorphRemovalReports(root, before, [
    { path, content: nextText },
    { path: scenePath, content: scene },
  ])[0];
assert(
  report(sceneText).references.length > 0,
  'stale resource pin must block target removal',
);
const pin = JSON.parse(sceneText);
function bindings(
  value: unknown,
  mutate: (b: Record<string, unknown>) => void,
) {
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (record.morphPath === path) mutate(record);
  for (const child of Object.values(record)) bindings(child, mutate);
}
bindings(pin, (b) => {
  b.morphHash = hash(nextText);
  b.weights = { [targetId]: 0.5 };
});
assert(
  report(JSON.stringify(pin)).references.length > 0,
  'removed override must block even with new pin',
);
bindings(pin, (b) => {
  b.weights = { 'morph-target:replacement': 0.5 };
});
const clean = report(JSON.stringify(pin));
assert(clean.complete && clean.references.length === 0);
console.log(
  'target removal requires both new resource hash and migrated overrides',
);

// Atomic resource relocation: all candidate documents are scanned together.
const movedScene = sceneText.replaceAll(path, replacement);
registry.applyApprovedFiles(
  'Migrate morph reference atomically',
  [
    { path, content: null },
    { path: replacement, content: Buffer.from(original) },
    { path: scenePath, content: Buffer.from(movedScene) },
  ],
  { [path]: hash(original), [replacement]: null, [scenePath]: hash(sceneText) },
);
assert(!existsSync(join(root, path)));
assert.equal(read(replacement), original);
assert.equal(read(scenePath), movedScene);
registry.execute('history.undo');
assert.equal(read(path), original);
assert.equal(read(scenePath), sceneText);
assert(!existsSync(join(root, replacement)));
registry.execute('history.redo');
assert.equal(read(replacement), original);
assert.equal(read(scenePath), movedScene);
console.log('atomic relocation and exact history undo/redo passed');

// Newly introduced references must block an inverse even if absent at proposal time.
mkdirSync(join(root, 'prefabs'), { recursive: true });
writeFileSync(
  join(root, 'prefabs/late.json'),
  JSON.stringify({ morphPath: replacement }),
);
assert.throws(() => registry.execute('history.undo'), {
  code: 'ANIMATION_MORPH_REFERENCE_IN_USE',
});
assert.equal(read(scenePath), movedScene);
assert.equal(read(replacement), original);
// Replace the outside test mutation with an unrelated scoped target reference.
writeFileSync(
  join(root, 'prefabs/late.json'),
  JSON.stringify({
    morphPath: 'animations/morphs/other.morph.json',
    weights: { [targetId]: 1 },
  }),
);
registry.execute('history.undo');
assert.equal(read(path), original);
// An unreadable authored document cannot be treated as proof of no references.
writeFileSync(join(root, 'prefabs/late.json'), '{');
const incomplete = animationMorphRemovalReports(root, before, [
  { path, content: null },
  { path: scenePath, content: movedScene },
])[0];
assert(!incomplete.complete && incomplete.diagnostics.length > 0);
writeFileSync(join(root, 'prefabs/late.json'), '{}');
type Proposal = { id: string; proposalHash: string };
const deletion = callImportMcp(
  root,
  'change.propose',
  {
    summary: 'Reject deleting a bound morph resource',
    operations: [{ command: 'project.file.trash', input: { path } }],
  },
  { expectError: true },
);
assert.match(JSON.stringify(deletion), /ANIMATION_MORPH_REFERENCE_IN_USE/);
assert.equal(read(path), original);
const migrationInput = {
  summary: 'Relocate morph resource and migrate scene reference',
  operations: [
    {
      command: 'project.file.create',
      input: { path: replacement, content: original },
    },
    {
      command: 'scene.mesh.morph',
      input: {
        scene: scenePath,
        objectId: drawable.objectId,
        componentId: drawable.id,
        morph: { ...drawable.morph, morphPath: replacement },
      },
    },
    { command: 'project.file.trash', input: { path } },
  ],
};
const staleMigration = callImportMcp<Proposal>(
  root,
  'change.propose',
  migrationInput,
);
writeFileSync(
  join(root, 'prefabs/late.json'),
  JSON.stringify({ morphPath: path }),
);
const staleResult = callImportMcp(root, 'change.apply', staleMigration, {
  expectError: true,
});
// The outer ChangeSet baseline rejects this before reaching the commit guard.
assert.equal((staleResult as { code: string }).code, 'CHANGESET_BASE_CHANGED');
assert.equal(read(path), original);
assert.equal(read(scenePath), sceneText);
assert(!existsSync(join(root, replacement)));
writeFileSync(join(root, 'prefabs/late.json'), '{}');
const migration = callImportMcp<Proposal>(
  root,
  'change.propose',
  migrationInput,
);
assert.equal(read(scenePath), sceneText, 'proposal does not mutate live scene');
assert.equal(read(path), original);
callImportMcp(root, 'change.apply', migration);
assert(!existsSync(join(root, path)));
assert.equal(read(replacement), original);
assert.equal(
  JSON.parse(read(scenePath)).objects[0].components[1].data.morph.morphPath,
  replacement,
);
const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: migration.id,
  expectedProposalHash: migration.proposalHash,
  summary: 'Restore original morph resource and binding',
});
callImportMcp(root, 'change.apply', inverse);
assert.equal(read(scenePath), sceneText);
assert.equal(read(path), original);
assert(!existsSync(join(root, replacement)));
console.log('real MCP preview/apply/inverse relocation passed');
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      root,
      passed: true,
      checks: [
        'trash',
        'rename',
        'approved-commit',
        'target-pin',
        'target-override',
        'atomic-relocation',
        'exact-undo-redo',
        'late-inverse-reference',
        'scoped-target-id',
        'incomplete-scan',
        'mcp-deletion-rejection',
        'path-alias-rejection',
        'mcp-late-reference-rejection',
        'mcp-migration-apply-inverse',
      ],
      limitation:
        'Explicit MCP operations tested; no automatic target migration planner, import ownership migration or UI acceptance claimed.',
    },
    null,
    2,
  ),
);
console.log(`morph reference checks passed: ${output}`);
