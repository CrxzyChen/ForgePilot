import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readSceneAnimationLodResource } from '../studio/animation/animation-lod-resource.ts';
import { parseAnimationLodBinding } from '../studio/resource-validation/animation-lod-binding.ts';
const evidence = mkdtempSync(resolve('artifacts/p52-lod-resource-'));
const policy = JSON.parse(
  readFileSync(
    'artifacts/p52-animation-lod-G6xej1/native-fixture.json',
    'utf8',
  ),
).policy;
const policyText = JSON.stringify(policy),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
const results: unknown[] = [];
for (const [index, path] of process.argv.slice(2).entries()) {
  const fixture = JSON.parse(readFileSync(path, 'utf8'));
  const drawable = fixture.snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
  assert(drawable);
  const root = join(evidence, String(index)),
    sourcePath = drawable.animation.sourcePath;
  const sourceText = readFileSync(join(fixture.root, sourcePath), 'utf8');
  mkdirSync(dirname(join(root, sourcePath)), { recursive: true });
  mkdirSync(join(root, 'animations/lod'), { recursive: true });
  const lodPath = 'animations/lod/distance.lod.json';
  writeFileSync(join(root, sourcePath), sourceText);
  writeFileSync(join(root, lodPath), policyText);
  const binding = {
    schemaVersion: '1.0.0',
    lodPath,
    lodHash: hash(policyText),
    sourceHash: hash(sourceText),
  };
  const read = (
    a = drawable.animation,
    b: unknown = binding,
    mesh = drawable.asset.id,
  ) => readSceneAnimationLodResource(root, a, mesh, b);
  const admitted = read();
  assert.deepEqual(admitted.policy, policy);
  assert.equal(admitted.sourcePath, sourcePath);
  assert.deepEqual(
    admitted.guards.map((g) => g.hash),
    [binding.sourceHash, binding.lodHash],
  );
  assert.deepEqual(
    read(
      JSON.parse(JSON.stringify(drawable.animation)),
      JSON.parse(JSON.stringify(binding)),
    ),
    admitted,
  );
  for (const invalid of [
    { ...binding, lodHash: '0'.repeat(64) },
    { ...binding, sourceHash: '0'.repeat(64) },
  ])
    assert.throws(() => read(drawable.animation, invalid), /STALE/);
  assert.throws(() => read(drawable.animation, binding, 'mesh:wrong'), /MESH/);
  assert.throws(() => read(null), /BINDING|HOST/);
  for (const invalid of [
    { ...binding, lodPath: 'animations/lod/../escape.lod.json' },
    { ...binding, extra: true },
    { ...binding, schemaVersion: '2.0.0' },
  ])
    assert.throws(() => parseAnimationLodBinding(invalid), /BINDING/);
  writeFileSync(join(root, lodPath), policyText + '\n');
  assert.throws(() => read(), /STALE/);
  writeFileSync(join(root, lodPath), ' '.repeat(16385));
  assert.throws(() => read(), /BUDGET/);
  writeFileSync(join(root, lodPath), policyText);
  const badSource = JSON.parse(sourceText);
  if (drawable.animation.meshBindingId) badSource.meshes = [];
  else badSource.skins = [];
  const badText = JSON.stringify(badSource);
  writeFileSync(join(root, sourcePath), badText);
  assert.throws(() =>
    read(drawable.animation, { ...binding, sourceHash: hash(badText) }),
  );
  writeFileSync(join(root, sourcePath), sourceText);
  const alias = parseAnimationLodBinding(binding);
  alias.lodHash = '0'.repeat(64);
  assert.notEqual(alias.lodHash, binding.lodHash);
  results.push({
    fixture: path,
    version: drawable.animation.schemaVersion,
    passed: true,
    guardCount: admitted.guards.length,
  });
}
assert(results.length >= 2);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      results,
      staleMeshPathBudgetAndVersionRejected: true,
      serialization: true,
    },
    null,
    2,
  ),
);
console.log('PASS LOD binding/resource guards: ' + evidence);
