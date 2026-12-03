import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
const root = resolve('output/imagegen/white-dress-workflow-v4');
const plan = JSON.parse(readFileSync(join(root, 'repairs.json'), 'utf8'));
assert.equal(new Set(plan.jobs.map((j) => j.id)).size, 10);
const hash = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const revisions = readdirSync(root)
  .filter((name) => name.endsWith('.job.json'))
  .map((name) => JSON.parse(readFileSync(join(root, name), 'utf8')));
for (const job of plan.jobs) assert.ok(job.owns && job.excludes && job.parent);
for (const job of [...plan.jobs, ...revisions]) {
  const receipt = JSON.parse(
    readFileSync(join(root, `${job.id}.receipt.json`), 'utf8'),
  );
  assert.equal(receipt.model, 'gpt-image-2');
  assert.equal(receipt.exitCode, 0);
  assert.deepEqual(
    receipt.inputs.map((i) => i.path),
    job.inputs.map((i) => resolve(i)),
  );
  for (const input of receipt.inputs)
    assert.equal(input.sha256, hash(input.path));
  assert.equal(receipt.promptSha256, hash(join(root, `${job.id}.txt`)));
  assert.equal(receipt.output.sha256, hash(join(root, `${job.id}.png`)));
  const png = readFileSync(receipt.output.path);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 2048);
  assert.equal(png.readUInt32BE(20), 1536);
}
console.log(
  JSON.stringify({
    jobs: plan.jobs.length + revisions.length,
    integrity: 'passed',
    boundaryFields: 'present',
    visualAcceptance: 'separate',
    meshFit: 'not tested',
  }),
);
