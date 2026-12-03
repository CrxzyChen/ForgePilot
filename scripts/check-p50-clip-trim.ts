import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { trimAnimationClip } from '../studio/animation/animation-clip-trim.ts';
import { sampleAnimationTrack } from '../studio/animation/animation-sampler.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p50-clip-trim-'));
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
const original = parseAnimationSource(JSON.stringify(source));
const clip = original.clips[0];
const rotation = clip.tracks.find((t) => t.path === 'rotation')!;
rotation.interpolation = 'CUBICSPLINE';
for (const key of rotation.keys) {
  key.inTangent = [0, 0, 0, 0];
  key.outTangent = [0, 0, 0, 0];
}
rotation.keys[0].outTangent = [0.002, 0.001, 0.008, -0.001];
const curve = clip.tracks.find((t) => t.id === 'track:curve')!;
curve.keys[0].tick = 10;
curve.keys[1].tick = 50;
const step = clip.tracks.find((t) => t.interpolation === 'STEP')!;
step.keys[1].tick = 25;
const baseline = JSON.stringify(original);
let comparisons = 0,
  maxError = 0;
for (const [start, end] of [
  [5, 55],
  [15.5, 49.25],
  [0, 25],
  [25, 60],
  [10, 50],
]) {
  const result = trimAnimationClip(original, clip.id, start, end, 0.00001);
  assert.equal(JSON.stringify(original), baseline);
  const restored = parseAnimationSource(JSON.stringify(result.source));
  for (let i = 0; i <= 1000; i++) {
    const time = ((end - start) * i) / 1000;
    for (let j = 0; j < clip.tracks.length; j++) {
      const a = sampleAnimationTrack(clip.tracks[j], time + start),
        b = sampleAnimationTrack(restored.clips[0].tracks[j], time);
      const error =
        clip.tracks[j].path === 'rotation'
          ? 2 *
            Math.acos(
              Math.min(1, Math.abs(a.reduce((sum, v, k) => sum + v * b[k], 0))),
            )
          : Math.max(...a.map((v, k) => Math.abs(v - b[k])));
      maxError = Math.max(maxError, error);
      assert(
        error < 0.000011,
        `${start}/${end} ${clip.tracks[j].id} ${time}: ${error}`,
      );
      comparisons++;
    }
  }
  assert.deepEqual(
    result,
    trimAnimationClip(original, clip.id, start, end, 0.00001),
  );
}
assert.deepEqual(
  trimAnimationClip(original, clip.id, 0, 60, 0.00001).source,
  original,
);
for (const [start, end] of [
  [10, 10],
  [-1, 20],
  [0, 61],
  [NaN, 20],
])
  assert.throws(() =>
    trimAnimationClip(original, clip.id, start, end, 0.00001),
  );
const path = 'animations/trim.animation.json',
  content = JSON.stringify(original),
  hash = createHash('sha256').update(content).digest('hex');
mkdirSync(join(project.root, 'animations'));
writeFileSync(join(project.root, path), content);
const args = {
  path,
  expectedSourceHash: hash,
  clipId: clip.id,
  startTick: 15.5,
  endTick: 49.25,
  rotationToleranceRadians: 0.00001,
};
const preview = callImportMcp<{ operations: unknown[] }>(
  project.root,
  'animation.clip.trim_preview',
  args,
);
assert.equal(readFileSync(join(project.root, path), 'utf8'), content);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose',
  { summary: 'Trim animation clip', operations: preview.operations },
);
callImportMcp(project.root, 'change.apply', proposal);
assert.deepEqual(
  parseAnimationSource(readFileSync(join(project.root, path), 'utf8')),
  trimAnimationClip(original, clip.id, 15.5, 49.25, 0.00001).source,
);
const inverse = callImportMcp<{ id: string; proposalHash: string }>(
  project.root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo clip trim',
  },
);
callImportMcp(project.root, 'change.apply', inverse);
assert.equal(readFileSync(join(project.root, path), 'utf8'), content);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { status: 'PASS', comparisons, maxError, preview, applyRollback: true },
    null,
    2,
  ),
);
console.log(
  'PASS trim dense sampling, clamped cubic, quaternion, STEP, MCP apply and rollback: ' +
    evidence,
);
