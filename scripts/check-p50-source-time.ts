import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import type { AnimationSample } from '../studio/animation/animation-sampler.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p50-source-time-'));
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
source.clips[0].durationTicks = 60.5;
const path = 'animations/fraction.animation.json',
  content = JSON.stringify(source),
  hash = createHash('sha256').update(content).digest('hex');
mkdirSync(join(project.root, 'animations'));
writeFileSync(join(project.root, path), content);
const args = { path, expectedSourceHash: hash, clipId: source.clips[0].id };
const read = () => ({ path, source: content, hash });
const precise = animationQueries.execute(
  'animation.sample',
  { ...args, sourceTick: 15.5 },
  { read: read },
) as { sample: AnimationSample };
assert.equal(precise.sample.sourceTick, 15.5);
assert(
  Math.abs(
    precise.sample.poses.find((p) => p.id === 'bone:root')!.pose
      .translation[0] -
      31 / 60,
  ) < 1e-12,
);
const rational = animationQueries.execute(
  'animation.sample',
  { ...args, simulationTick: 31, simulationTicksPerSecond: 120 },
  { read: read },
);
assert.deepEqual(precise, rational);
for (const time of [
  { sourceTick: -1 },
  { sourceTick: Infinity },
  { sourceTick: 1, simulationTick: 1, simulationTicksPerSecond: 60 },
  { sourceTick: 1, simulationTicksPerSecond: 60 },
  {},
])
  assert.throws(() =>
    animationQueries.execute(
      'animation.sample',
      { ...args, ...time },
      { read: read },
    ),
  );
assert.throws(() =>
  animationQueries.execute(
    'animation.sample',
    { ...args, expectedSourceHash: '0'.repeat(64), sourceTick: 15.5 },
    { read: read },
  ),
);
const mcp = callImportMcp(project.root, 'animation.sample', {
  ...args,
  sourceTick: 15.5,
});
assert.deepEqual(mcp, precise);
const endpoint = callImportMcp<{ sample: { sourceTick: number } }>(
  project.root,
  'animation.sample',
  { ...args, sourceTick: 100 },
);
assert.equal(endpoint.sample.sourceTick, 60.5);
const loop = callImportMcp<{ sample: { sourceTick: number } }>(
  project.root,
  'animation.sample',
  { ...args, sourceTick: 61, loop: true },
);
assert.equal(loop.sample.sourceTick, 0.5);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', precise, endpoint, loop }, null, 2),
);
console.log(
  'PASS fractional source time: rational legacy equivalence, MCP, fractional endpoint/loop, ambiguity/range/stale rejection: ' +
    evidence,
);
