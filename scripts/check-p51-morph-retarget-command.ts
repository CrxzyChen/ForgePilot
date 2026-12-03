import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-command-'));
const root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
type Proposal = { id: string; proposalHash: string };
const apply = (operations: unknown[]) => {
  const p = callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Expression retarget fixture',
    operations,
  });
  callImportMcp(root, 'change.apply', p);
  return p;
};
const undo = (p: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: 'Undo expression retarget',
  });
  callImportMcp(root, 'change.apply', inverse);
  return inverse;
};
const sourcePath = base.info.animationPath,
  modelPath = base.info.modelPath,
  morphPath = base.info.morphResources[0].path;
const source = {
  sourcePath,
  modelPath,
  morphPath,
  skinId: base.info.morphResources[0].skinId,
  expectedSourceHash: hash(read(sourcePath)),
  expectedModelHash: hash(read(modelPath)),
  expectedMorphHash: hash(read(morphPath)),
};
const donor = JSON.parse(read(morphPath));
const receiverSource = JSON.parse(read(sourcePath));
receiverSource.animationId = 'animation:receiver';
const receiverPath = 'animations/receiver.animation.json';
writeFileSync(
  join(root, receiverPath),
  JSON.stringify(receiverSource, null, 2) + '\n',
);
const receiver = structuredClone(donor);
receiver.id = 'morph-set:receiver';
receiver.animationId = receiverSource.animationId;
receiver.targets[0].id = 'morph-target:receiver-smile';
receiver.targets[0].defaultWeight = 0.3;
receiver.tracks = [];
const targetPath = 'animations/morphs/receiver.morph.json';
const targetPreview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.morph.preview',
  {
    ...source,
    sourcePath: receiverPath,
    expectedSourceHash: hash(read(receiverPath)),
    morphPath: targetPath,
    expectedMorphHash: null,
    morph: receiver,
  },
);
apply(targetPreview.operations);
const target = {
  ...source,
  sourcePath: receiverPath,
  expectedSourceHash: hash(read(receiverPath)),
  morphPath: targetPath,
  expectedMorphHash: hash(read(targetPath)),
};
const profile = {
  schemaVersion: '1.0.0',
  id: 'morph-retarget:face',
  sourceMorphId: donor.id,
  targetMorphId: receiver.id,
  mapping: [
    {
      sourceTargetId: donor.targets[0].id,
      targetTargetId: receiver.targets[0].id,
      scale: 0.75,
      bias: -0.1,
    },
  ],
};
const profilePath = 'animations/morph-retarget/face.morph-retarget.json';
const input = {
  source,
  target,
  profilePath,
  expectedProfileHash: null,
  profile,
};
const preview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.morph.retarget.preview',
  input,
);
assert(!existsSync(join(root, profilePath)));
const created = apply(preview.operations);
assert.equal(read(profilePath), preview.content);
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
assert.throws(
  () => registry.execute('project.file.trash', { path: targetPath }),
  { code: 'ANIMATION_MORPH_REFERENCE_IN_USE' },
);
const renamed = structuredClone(receiver);
renamed.targets[0].id = 'morph-target:unmapped';
const targetEdit = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.morph.preview',
  { ...target, morph: renamed },
);
const blocked = callImportMcp(
  root,
  'change.propose',
  {
    summary: 'Reject removing mapped receiver target',
    operations: targetEdit.operations,
  },
  { expectError: true },
);
assert.match(JSON.stringify(blocked), /ANIMATION_MORPH_REFERENCE_IN_USE/);
const animation = JSON.parse(read(sourcePath));
const state = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:retarget',
  animationId: animation.animationId,
  clipId: animation.clips[0].id,
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: false,
};
const { profile: _profile, ...refs } = input;
const samples = [];
for (const simulationTick of [0, 15, 30, 60]) {
  const sample = callImportMcp<{
    sourceWeights: Record<string, number>;
    weights: Record<string, number>;
  }>(root, 'animation.morph.retarget.sample', {
    ...refs,
    expectedProfileHash: hash(read(profilePath)),
    state,
    simulationTick,
  });
  assert.equal(
    sample.weights[receiver.targets[0].id],
    sample.sourceWeights[donor.targets[0].id] * 0.75 - 0.1,
  );
  samples.push(sample);
}
const donorText = read(morphPath);
writeFileSync(join(root, morphPath), donorText + '\n');
const stale = callImportMcp(
  root,
  'animation.morph.retarget.sample',
  {
    ...refs,
    expectedProfileHash: hash(read(profilePath)),
    state,
    simulationTick: 30,
  },
  { expectError: true },
);
assert.match(JSON.stringify(stale), /STALE/);
writeFileSync(join(root, morphPath), donorText);
const editedProfile = structuredClone(profile);
editedProfile.mapping[0].scale = -0.5;
const edit = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.morph.retarget.preview',
  {
    ...input,
    expectedProfileHash: hash(read(profilePath)),
    profile: editedProfile,
  },
);
const edited = apply(edit.operations);
undo(edited);
assert.equal(read(profilePath), preview.content);
undo(created);
assert(!existsSync(join(root, profilePath)));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      root,
      passed: true,
      created,
      edited,
      samples,
      checks: [
        'distinct-animation-resources',
        'preview-no-write',
        'create-edit-inverse',
        'sample-mapping',
        'stale-source-rejected',
        'profile-reference-protection',
      ],
      scope:
        'MCP authoring/sampling only; no scene retarget binding or runtime rendering.',
    },
    null,
    2,
  ),
);
console.log(`PASS expression retarget MCP: ${output}`);
