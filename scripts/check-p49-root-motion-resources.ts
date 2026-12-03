import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { animationRootMotionResources } from '../studio/animation/animation-root-motion-resources.ts';
import { parseAnimationRootMotionBinding } from '../studio/resource-validation/animation-root-motion-binding.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-root-motion-resources-')),
  root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scene = JSON.parse(readFileSync(join(root, project.entry.scene), 'utf8'));
const owner = scene.objects.find(
  (o: {
    components: { type: string; enabled?: boolean; data: unknown }[];
    enabled?: boolean;
  }) => o.components.some((c) => c.type === 'render:mesh3d'),
);
const mesh = owner.components.find(
  (c: { type: string; enabled?: boolean; data: unknown }) =>
    c.type === 'render:mesh3d',
);
const fixture = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const text = JSON.stringify(fixture.source),
  hash = createHash('sha256').update(text).digest('hex');
delete mesh.data.animation.machine;
mesh.data.animation.schemaVersion = '1.0.0';
mesh.data.animation.state = fixture.cases[0].state;
writeFileSync(join(root, mesh.data.animation.sourcePath), text);
mesh.data.rootMotion = {
  schemaVersion: '1.0.0',
  sourceHash: hash,
  target: fixture.target,
};
const capture = () => animationRootMotionResources(root, [scene, scene]);
const result = capture();
assert.equal(Object.keys(result.resources).length, 1);
assert.equal(Object.keys(result.revisions).length, 1);
assert.deepEqual(
  result.resources[mesh.data.animation.sourcePath].source,
  fixture.source,
);
const saved = JSON.stringify(result);
writeFileSync(join(root, mesh.data.animation.sourcePath), text + '\n');
assert.throws(capture, /revision/);
assert.equal(
  JSON.stringify(result),
  saved,
  'Captured inputs must not change with disk',
);
writeFileSync(join(root, mesh.data.animation.sourcePath), text);
for (const invalid of [
  { ...mesh.data.rootMotion, extra: 1 },
  { ...mesh.data.rootMotion, sourceHash: 'bad' },
  { ...mesh.data.rootMotion, target: { kind: 'bone', id: 'x', pointer: 3 } },
])
  assert.throws(() => parseAnimationRootMotionBinding(invalid));
const original = structuredClone(mesh.data.rootMotion);
mesh.data.rootMotion.target.id = 'node:missing';
assert.throws(capture, /hierarchy root/);
mesh.data.rootMotion = original;
mesh.enabled = false;
assert.deepEqual(capture().resources, {});
mesh.enabled = true;
owner.enabled = false;
assert.deepEqual(capture().resources, {});
owner.enabled = true;
const path = mesh.data.animation.sourcePath;
mesh.data.animation.sourcePath = 'animations/../outside.animation.json';
assert.throws(capture);
mesh.data.animation.sourcePath = path;
assert.deepEqual(capture(), result);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', revisions: result.revisions }, null, 2),
);
console.log(
  'PASS root motion binding, immutable resource capture, deduplication, revision/path/target guards: ' +
    evidence,
);
