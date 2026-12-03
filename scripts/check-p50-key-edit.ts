import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { editAnimationKeys } from '../studio/animation/animation-key-edit.ts';
import type { AnimationSample } from '../studio/animation/animation-sampler.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p50-key-edit-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  name: 'Fractional animation time',
});
manager.closeProject();
const source = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
source.skins = [];
const path = 'animations/keys.animation.json';
const content = JSON.stringify(source);
const hash = createHash('sha256').update(content).digest('hex');
mkdirSync(join(project.root, 'animations'));
writeFileSync(join(project.root, path), content);
const parsed = parseAnimationSource(content);
const clipId = parsed.clips[0].id,
  trackId = 'track:move';
const key = {
  id: 'key:insert',
  tick: 15.5,
  value: [4, 0, 0] as [number, number, number],
};
const inserted = editAnimationKeys(parsed, clipId, trackId, {
  kind: 'key.upsert',
  key,
});
assert.equal(parsed.clips[0].tracks[0].keys.length, 2);
assert.equal(inserted.clips[0].tracks[0].keys[1].tick, 15.5);
const result = animationQueries.execute(
  'animation.sample',
  { path, expectedSourceHash: hash, clipId, sourceTick: 15.5 },
  { read: () => ({ path, hash, source: JSON.stringify(inserted) }) },
) as { sample: AnimationSample };
assert.deepEqual(
  result.sample.poses.find((p) => p.id === 'bone:root')!.pose.translation,
  [4, 0, 0],
);
assert.deepEqual(
  editAnimationKeys(inserted, clipId, trackId, {
    kind: 'key.remove',
    keyId: key.id,
  }),
  parsed,
);
const cubic = editAnimationKeys(inserted, clipId, trackId, {
  kind: 'track.interpolation',
  interpolation: 'CUBICSPLINE',
});
assert.deepEqual(cubic.clips[0].tracks[0].keys[1].inTangent, [0, 0, 0]);
assert.deepEqual(
  editAnimationKeys(cubic, clipId, trackId, {
    kind: 'track.interpolation',
    interpolation: 'LINEAR',
  }),
  inserted,
);
assert.throws(() =>
  editAnimationKeys(inserted, clipId, trackId, {
    kind: 'key.upsert',
    key: { ...key, id: 'key:collision' },
  }),
);
assert.throws(() =>
  editAnimationKeys(parsed, clipId, trackId, {
    kind: 'key.remove',
    keyId: 'key:missing',
  }),
);
const args = {
  path,
  expectedSourceHash: hash,
  clipId,
  trackId,
  edit: { kind: 'key.upsert', key },
};
const preview = callImportMcp<{ operations: unknown[] }>(
  project.root,
  'animation.keys.preview',
  args,
);
assert.equal(readFileSync(join(project.root, path), 'utf8'), content);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose',
  { summary: 'Insert semantic animation key', operations: preview.operations },
);
callImportMcp(project.root, 'change.apply', proposal);
assert.deepEqual(
  parseAnimationSource(readFileSync(join(project.root, path), 'utf8')),
  inserted,
);
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo inserted key',
  },
);
callImportMcp(project.root, 'change.apply', inverse);
assert.equal(readFileSync(join(project.root, path), 'utf8'), content);
assert.throws(() =>
  animationQueries.execute(
    'animation.keys.preview',
    { ...args, expectedSourceHash: '0'.repeat(64) },
    { read: () => ({ path, hash, source: content }) },
  ),
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      preciseSample: result.sample,
      preview,
      appliedAndRolledBack: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS key edit preview, fractional pose, interpolation, collision, MCP apply and rollback: ' +
    evidence,
);
