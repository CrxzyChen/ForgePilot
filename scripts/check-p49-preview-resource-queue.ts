import assert from 'node:assert/strict';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
const requests = new ModelImportPreviewRequests();
const started: string[] = [];
const finish = new Map<string, () => void>();
const owner = {
  readModelResourcePreview: async (id: string) => {
    started.push(id);
    await new Promise<void>((resolve) => finish.set(id, resolve));
    return {} as never;
  },
};
const run = (id: string, current = () => true) =>
  requests.resource(
    owner as never,
    {
      requestId: id,
      resourceId: 'mesh:test',
      expectedArtifactHash: 'a'.repeat(64),
    },
    current,
    () => {},
  );
const a = run('a'),
  b = run('b'),
  c = run('c');
assert.deepEqual(started, ['a', 'b']);
const cancelled = run('cancelled');
const rejected = assert.rejects(cancelled, /cancelled/);
assert(requests.cancel(owner, 'cancelled'));
await rejected;
assert(!started.includes('cancelled'));
let current = true;
const stale = run('stale', () => current);
const staleRejected = assert.rejects(stale, /changed/);
current = false;
finish.get('a')!();
await a;
await Promise.resolve();
assert.deepEqual(started, ['a', 'b', 'c']);
finish.get('b')!();
await b;
await staleRejected;
finish.get('c')!();
await c;
const next = run('next');
finish.get('next')!();
await next;
console.log(
  'PASS bounded concurrent resource queue, queued cancellation, stale workspace and slot reuse',
);
