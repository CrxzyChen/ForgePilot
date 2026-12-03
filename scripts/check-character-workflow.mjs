import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
const root = resolve('output/imagegen/white-dress-workflow-v3');
const plan = JSON.parse(readFileSync(join(root, 'plan.json'), 'utf8'));
const ids = new Set(plan.parts.map((p) => p.id));
assert.equal(ids.size, 16);
for (const part of plan.parts) {
  const visited = new Set([part.id]);
  let parent = part.parent;
  while (parent !== 'body') {
    assert.ok(ids.has(parent));
    assert.ok(!visited.has(parent));
    visited.add(parent);
    parent = plan.parts.find((p) => p.id === parent).parent;
  }
  assert.ok(part.brief.length > 50);
  assert.ok(part.repeat >= 1);
}
const hash = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
for (const id of ['assembly', ...ids, 'eyes-r2', 'hair-cap-r2']) {
  const receipt = JSON.parse(
    readFileSync(join(root, `${id}.receipt.json`), 'utf8'),
  );
  assert.equal(receipt.exitCode, 0);
  assert.equal(receipt.model, 'gpt-image-2');
  assert.equal(receipt.promptSha256, hash(join(root, `${id}.txt`)));
  assert.equal(receipt.output.sha256, hash(join(root, `${id}.png`)));
  assert.equal(receipt.inputs.length, 2);
  for (const input of receipt.inputs)
    assert.equal(input.sha256, hash(input.path));
  const image = readFileSync(join(root, `${id}.png`));
  assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(image.readUInt32BE(16), 2048);
  assert.equal(image.readUInt32BE(20), 1536);
}
console.log(
  JSON.stringify({
    parts: ids.size,
    images: ids.size + 3,
    planGraph: 'acyclic',
    integrity: 'passed',
    visualQuality: 'requires review',
    meshAssembly: 'not tested',
  }),
);
