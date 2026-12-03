import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const volumeStudy = process.argv.includes('--volume-study');
const root = resolve(
  volumeStudy
    ? 'output/imagegen/white-dress-volume-v2'
    : 'output/imagegen/white-dress-design-v1',
);
const hash = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
for (const stage of ['front', 'turnaround', 'details']) {
  const receipt = JSON.parse(
    readFileSync(join(root, `${stage}.receipt.json`), 'utf8'),
  );
  assert.equal(receipt.model, 'gpt-image-2');
  assert.equal(receipt.exitCode, 0);
  assert.equal(receipt.promptSha256, hash(join(root, `${stage}.txt`)));
  assert.equal(receipt.output.path, join(root, `${stage}.png`));
  assert.equal(receipt.output.sha256, hash(receipt.output.path));
  assert.equal(receipt.inputs.length, stage === 'front' ? 1 : 2);
  for (const input of receipt.inputs)
    assert.equal(input.sha256, hash(input.path));
  const png = readFileSync(receipt.output.path);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(
    png.readUInt32BE(16),
    stage === 'front' && !volumeStudy ? 1024 : 2048,
  );
  assert.equal(png.readUInt32BE(20), 1536);
}
console.log(
  'Character design outputs passed: three PNGs, exact sizes, model receipts and source/prompt/output hashes. Visual consistency requires separate review.',
);
