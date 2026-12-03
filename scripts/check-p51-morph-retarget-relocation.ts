import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationMorphRemovalReports } from '../studio/animation/animation-morph-references.ts';
import { readAnimationMorphRetargetResource, sampleAnimationMorphRetargetResource } from '../studio/animation/animation-morph-retarget-resource.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-relocation-'));
const root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const scenePath = 'scenes/main.game.json',
  originalScene = read(scenePath);
const scene = JSON.parse(originalScene);
type Proposal = { id: string; proposalHash: string };
const evidence = [];
for (const role of ['receiver', 'donor']) {
  const mesh = scene.objects[0].components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
  const binding = mesh.data.morph;
  const path =
    role === 'receiver' ? binding.morphPath : binding.retarget.morphPath;
  const replacement = `animations/morphs/relocated-${role}.morph.json`;
  const original = read(path),
    profile = read(binding.retarget.profilePath);
  const sample = () => {
    const current = JSON.parse(read(scenePath)).objects[0].components[1].data;
    const admitted = readAnimationMorphRetargetResource(
      root,
      current.animation,
      current.mesh,
      current.morph,
    );
    return [0, 15, 30, 60].map((tick) =>
      sampleAnimationMorphRetargetResource(admitted, tick),
    );
  };
  const expected = sample();
  const deletion = callImportMcp(
    root,
    'change.propose',
    {
      summary: 'Reject dangling expression removal',
      operations: [{ command: 'project.file.trash', input: { path } }],
    },
    { expectError: true },
  );
  assert.match(JSON.stringify(deletion), /ANIMATION_MORPH_REFERENCE_IN_USE/);
  assert.equal(read(path), original);
  assert.equal(read(scenePath), originalScene);
  const moved = structuredClone(scene);
  const operations: { command: string; input: Record<string, unknown> }[] = [
    {
      command: 'project.file.create',
      input: { path: replacement, content: original },
    },
  ];
  for (const object of moved.objects) {
    const component = object.components.find(
      (c: { type: string }) => c.type === 'render:mesh3d',
    );
    if (role === 'receiver') component.data.morph.morphPath = replacement;
    else component.data.morph.retarget.morphPath = replacement;
    operations.push({
      command: 'scene.mesh.morph',
      input: {
        scene: scenePath,
        objectId: object.id,
        componentId: component.id,
        morph: component.data.morph,
      },
    });
  }
  operations.push({ command: 'project.file.trash', input: { path } });
  // Keeping just an identity with changed expression content is not relocation.
  const changed = JSON.parse(original);
  changed.targets[0].defaultWeight += 0.125;
  const report = animationMorphRemovalReports(
    root,
    [{ path, content: original }],
    [
      { path, content: null },
      { path: replacement, content: JSON.stringify(changed) },
      { path: scenePath, content: JSON.stringify(moved) },
    ],
  )[0];
  assert(report.complete);
  assert(
    report.references.some((r) => r.path.endsWith('.morph-retarget.json')),
  );
  const proposal = callImportMcp<Proposal>(root, 'change.propose', {
    summary: `Relocate ${role} expression resource`,
    operations,
  });
  assert.equal(read(scenePath), originalScene);
  assert.equal(read(path), original);
  assert(!existsSync(join(root, replacement)));
  callImportMcp(root, 'change.apply', proposal);
  assert(!existsSync(join(root, path)));
  assert.equal(read(replacement), original);
  assert.equal(read(binding.retarget.profilePath), profile);
  assert.deepEqual(sample(), expected);
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: `Restore ${role} resource location`,
  });
  callImportMcp(root, 'change.apply', inverse);
  assert.equal(read(scenePath), originalScene);
  assert.equal(read(path), original);
  assert(!existsSync(join(root, replacement)));
  assert.deepEqual(sample(), expected);
  evidence.push({
    role,
    proposal: proposal.id,
    inverse: inverse.id,
    samples: expected,
  });
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      evidence,
      exactInverse: true,
      profileIdentityRetained: true,
      changedReplacementRejected: true,
    },
    null,
    2,
  ),
);
console.log(output);
