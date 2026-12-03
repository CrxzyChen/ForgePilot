import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ObjResourceLoader, objResourceKey } from '../studio/electron/renderer/obj-resource-loader.ts';
const hash = (text: string | Buffer) =>
  createHash('sha256').update(text).digest('hex');
const url = (text: string) =>
  `data:model/obj;base64,${Buffer.from(text).toString('base64')}`;
const a = { path: 'assets/mesh.obj', hash: hash('first') };
const b = { path: a.path, hash: hash('second') };
const pending: Array<(source: string) => void> = [];
let reads = 0,
  updates = 0;
const loader = new ObjResourceLoader(
  async () => {
    reads++;
    return await new Promise<string>((resolve) => pending.push(resolve));
  },
  () => updates++,
);
const settle = async (check: () => boolean) => {
  for (let i = 0; i < 1000 && !check(); i++)
    await new Promise((resolve) => setTimeout(resolve, 1));
  assert(check(), 'loader did not settle');
};
loader.setTargets([a, a]);
assert.equal(reads, 1);
loader.setTargets([b]);
pending.shift()!(url('first'));
await settle(() => reads === 2);
assert.deepEqual(loader.sources, {});
pending.shift()!(url('second'));
await settle(() => Boolean(loader.sources[objResourceKey(b)]));
for (let i = 0; i < 8; i++) loader.setTargets([b, b]);
assert.equal(reads, 2);
loader.setTargets([a]);
pending.shift()!(url('corrupt'));
await settle(() => Boolean(loader.error));
assert.deepEqual(loader.sources, {});
loader.retry();
pending.shift()!(url('first'));
await settle(() => Boolean(loader.sources[objResourceKey(a)]));
assert.equal(loader.error, undefined);
loader.setTargets([]);
assert.deepEqual(loader.sources, {});
loader.setTargets([b]);
loader.dispose();
const before = updates;
pending.shift()!(url('second'));
await new Promise((resolve) => setTimeout(resolve, 20));
assert.equal(updates, before);
assert.deepEqual(loader.sources, {});
const base = resolve('artifacts/r10-obj-resource-preview-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'studio/electron/renderer/obj-resource-loader.ts',
  'scripts/check-r10-obj-resource-loader.ts',
  'docs/testing/R10-OBJ-RESOURCE-PREVIEW-v1.json',
];
const result = {
  status: 'PASS',
  qualification: 'NOT_RUN',
  reads,
  warmReads: 0,
  staleDiscarded: true,
  hashMismatchRejected: true,
  retry: true,
  release: true,
  disposedReplyDiscarded: true,
  hashes: Object.fromEntries(files.map((f) => [f, hash(readFileSync(f))])),
};
writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
console.log('PASS OBJ resource loader', output);
