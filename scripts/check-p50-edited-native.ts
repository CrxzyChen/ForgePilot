import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p50-edited-native-'));
const fixture = resolve(process.argv[2]);
cpSync(join(fixture, 'project'), join(evidence, 'project'), {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
cpSync(join(fixture, 'snapshot.json'), join(evidence, 'snapshot.json'));
const root = join(evidence, 'project');
const snapshot = JSON.parse(
  readFileSync(join(evidence, 'snapshot.json'), 'utf8'),
);
const binding = snapshot.payload.drawables.find(
  (d: { animation?: { schemaVersion: string } }) =>
    d.animation?.schemaVersion === '1.3.0',
).animation;
const path = binding.sourcePath;
const read = () => readFileSync(join(root, path), 'utf8');
const source = JSON.parse(read());
const track = source.clips[0].tracks.find(
  (t: { target: { kind: string } }) => t.target.kind === 'bone',
);
const apply = (command: string, input: Record<string, unknown>) => {
  const preview = callImportMcp<{ operations: unknown[] }>(root, command, {
    path,
    expectedSourceHash: createHash('sha256').update(read()).digest('hex'),
    clipId: source.clips[0].id,
    ...input,
  });
  const proposal = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose',
    {
      summary: 'Edit animation render acceptance',
      operations: preview.operations,
    },
  );
  callImportMcp(root, 'change.apply', proposal);
  return proposal;
};
const keyProposal = apply('animation.keys.preview', {
  trackId: track.id,
  edit: {
    kind: 'key.upsert',
    key: {
      id: 'key:native-edit',
      tick: 7,
      value: [0, 0, Math.sin(0.2), Math.cos(0.2)],
    },
  },
});
const trimProposal = apply('animation.clip.trim_preview', {
  startTick: 5,
  endTick: 45,
  rotationToleranceRadians: 0.00001,
});
assert.equal(JSON.parse(read()).clips[0].durationTicks, 40);
const run = spawnSync(
  process.execPath,
  ['scripts/check-p50-authored-native.ts', evidence],
  { encoding: 'utf8', windowsHide: true, timeout: 120000 },
);
writeFileSync(join(evidence, 'render.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', root, keyProposal, trimProposal }, null, 2),
);
console.log('PASS MCP edited and trimmed source native rendering: ' + evidence);
