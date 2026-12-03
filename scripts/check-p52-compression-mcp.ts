import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
type Proposal = { id: string; proposalHash: string };
const evidence = mkdtempSync(resolve('artifacts/p52-compression-mcp-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: evidence,
  name: 'Compression Fixture',
});
const root = project.root,
  path = 'animations/compression.animation.json';
mkdirSync(join(root, 'animations'));
const original = readFileSync(process.argv[2], 'utf8');
writeFileSync(join(root, path), original);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const args = {
  path,
  expectedSourceHash: hash(original),
  translationError: 1e-10,
  rotationErrorRadians: 1e-7,
  scaleError: 0,
  sampleStepTicks: 0.25,
};
const catalog = callImportMcp<{ commands: string[]; tools: string[] }>(
  root,
  'capabilities.list',
  {},
);
assert(catalog.commands.includes('animation.compress.preview'));
assert(catalog.tools.includes('animation.compress.preview'));
const preview = callImportMcp<{
  operations: unknown[];
  compressionReport: { inputBytes: number; outputBytes: number };
}>(root, 'animation.compress.preview', args);
assert.equal(readFileSync(join(root, path), 'utf8'), original);
assert(
  preview.compressionReport.outputBytes < preview.compressionReport.inputBytes,
);
const stale = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Compress animation',
  operations: preview.operations,
});
writeFileSync(join(root, path), original + '\n');
callImportMcp(root, 'change.apply', stale, { expectError: true });
assert.equal(readFileSync(join(root, path), 'utf8'), original + '\n');
writeFileSync(join(root, path), original);
const proposal = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Compress animation',
  operations: preview.operations,
});
callImportMcp(root, 'change.apply', proposal);
const compressed = readFileSync(join(root, path), 'utf8');
assert(
  JSON.parse(compressed).clips[0].tracks[0].keys.length <
    JSON.parse(original).clips[0].tracks[0].keys.length,
);
for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
  const tick = JSON.parse(original).clips[0].durationTicks * fraction;
  const sampled = callImportMcp<{
    sample: {
      poses: {
        pose: { translation: number[]; rotation: number[]; scale: number[] };
      }[];
    };
  }>(root, 'animation.sample', {
    path,
    expectedSourceHash: hash(compressed),
    clipId: JSON.parse(original).clips[0].id,
    sourceTick: tick,
  });
  const expected = sampleAnimationSourceTick(
    JSON.parse(original),
    JSON.parse(original).clips[0].id,
    tick,
  ).poses[0].pose;
  const actual = sampled.sample.poses[0].pose;
  for (const [path, tolerance] of [
    ['translation', args.translationError],
    ['scale', args.scaleError],
  ] as const)
    assert(
      Math.hypot(...actual[path].map((v, i) => v - expected[path][i])) <=
        tolerance + 1e-12,
    );
  const a = actual.rotation,
    b = expected.rotation;
  const sign = a.reduce((sum, v, i) => sum + v * b[i], 0) < 0 ? -1 : 1;
  const chord = Math.hypot(
    ...a.map((v, i) => v / Math.hypot(...a) - (sign * b[i]) / Math.hypot(...b)),
  );
  assert(
    4 * Math.asin(Math.min(1, chord / 2)) <= args.rotationErrorRadians + 1e-12,
  );
}
const undo = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Undo animation compression',
});
callImportMcp(root, 'change.apply', undo);
assert.equal(readFileSync(join(root, path), 'utf8'), original);
const audit = readFileSync(join(root, '.aigame/audit.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
for (const p of [proposal, undo]) {
  const row = audit.find(
    (r) => r.action === 'changeset.apply' && r.changeId === p.id,
  );
  assert.equal(row?.status, 'ok');
  assert.equal(row.proposalHash, p.proposalHash);
  assert(row.approvalHash);
  assert.equal(row.approvalAuthority?.kind, 'codex');
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      preview,
      proposal,
      undo,
      staleRejected: true,
      freshProcessSamples: 5,
      exactInverse: true,
    },
    null,
    2,
  ),
);
manager.closeProject();
console.log(
  'PASS compression real MCP discovery, preview, stale apply, native admission, sampling and exact inverse: ' +
    evidence,
);
