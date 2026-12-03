import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { readNativeUiPresentationResourceV2 } from '../../studio/compiler/native-ui-presentation-resource-v2.ts';
import { NativeUiResourceReplyOwner } from '../../studio/electron/native-ui-resource-reply.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../studio/contracts/native-ui-view-v2.ts';
import type { NativeUiPresentationResourceV2 } from '../../studio/contracts/native-ui-presentation-resource-v2.ts';
import { runEngineGate } from './evidence.ts';

const maximum = 25 * 1024 * 1024;
const base = resolve('artifacts/engine-functional/r16-encoded-buffer-bound');
await mkdir(base, { recursive: true });
const fixture = await mkdtemp(join(base, 'fixture-'));
// Reader-boundary fixture only: these bytes are not an admitted/decoded image.
const bytes = new Uint8Array(maximum).fill(17);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const file = join(fixture, 'reader-only.png');
await writeFile(file, bytes);
bytes.buffer.transfer(0);
const sources = [{ id: 'image:bound' as const, kind: 'image' as const, sourceHash: sha256, projectPath: 'reader-only.png' }];
const view: NativeUiViewSummaryV2 = {
  version: 'native-ui-view/2', token: 'bound-test',
  source: { source: 'reader-boundary-only', sha256, bytes: maximum },
  nodes: [], font: NATIVE_UI_FONT_V2, observeWork: false,
  images: [{ id: 'image:bound', sha256, width: 1, height: 1, encodedBytes: maximum, decodedBytes: 4 }],
};
const read = (input = view) => readNativeUiPresentationResourceV2(
  fixture, input, sources, 'image:bound', undefined, () => {},
);
const receipt = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const errorCode = (error: unknown) => (error as { code?: string }).code;
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(done => { release = done; });
  return { promise, release };
}
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, packages: 'external', platform: 'node', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'encoded-buffer-bound', 'LOGICAL_BACKING_CAPACITY_NOT_PROCESS_MEMORY', [
  { id: 'real-reader-maximum-backing-and-invalid-size-boundaries', async run() {
    const result = await read();
    assert.equal(result.bytes.byteLength, maximum);
    assert.equal(result.bytes.buffer.byteLength, maximum + 1);
    assert.equal(createHash('sha256').update(result.bytes).digest('hex'), sha256);
    result.bytes.buffer.transfer(0);
    for (const encodedBytes of [0, maximum + 1, NaN]) {
      await assert.rejects(read({ ...view, images: [{ ...view.images[0]!, encodedBytes }] }), { code: 'NATIVE_UI_RESOURCE_SIZE' });
    }
    await assert.rejects(read({ ...view, images: [{ ...view.images[0]!, encodedBytes: maximum - 1 }] }), { code: 'NATIVE_UI_RESOURCE_CHANGED' });
    const changedHash = '0'.repeat(64);
    await assert.rejects(readNativeUiPresentationResourceV2(fixture,
      { ...view, images: [{ ...view.images[0]!, sha256: changedHash }] },
      [{ ...sources[0]!, sourceHash: changedHash }], 'image:bound', undefined, () => {},
    ), { code: 'NATIVE_UI_RESOURCE_CHANGED' });
    return { encodedBytes: maximum, backingBytes: maximum + 1, rejectedInvalidSizes: 3, rejectedChangedResources: 2,
      scope: 'Real file IO and hash validation; no codec, browser, garbage collection or RSS assertion.' };
  } },
  { id: 'retired-read-plus-current-reply-share-two-backing-slots', async run() {
    const owner = new NativeUiResourceReplyOwner();
    const allocated: NativeUiPresentationResourceV2[] = [];
    const pending: Promise<unknown>[] = [];
    const releases: (() => void)[] = [];
    const samples: { phase: string; backingBytes: number }[] = [];
    const sample = (phase: string) => {
      const backingBytes = allocated.reduce((sum, value) => sum + value.bytes.buffer.byteLength, 0);
      samples.push({ phase, backingBytes });
      assert(backingBytes <= 2 * (maximum + 1));
      return backingBytes;
    };
    // Return a wrapper so start() does not await the intentionally blocked operation.
    async function start(frame: string, n: number) {
      const ready = latch(), finish = latch();
      releases.push(finish.release);
      let failure: unknown;
      const operation = owner.read(frame, receipt(n), async () => {
        try {
          const resource = await read(); allocated.push(resource); ready.release();
          await finish.promise; return resource;
        } catch (error) { failure = error; ready.release(); throw error; }
      }).catch(error => { failure = error; ready.release(); return errorCode(error); });
      pending.push(operation);
      await ready.promise;
      if (failure) throw failure;
      return { operation };
    }
    let rejectedCallbacks = 0;
    const forbidden = async () => { rejectedCallbacks++; return read(); };
    try {
      const a = await start('a/frame', 1);
      owner.retire('a/');
      await owner.read('b/frame', receipt(2), async () => { const resource = await read(); allocated.push(resource); return resource; });
      assert.equal(sample('retired-read-and-current-reply'), 2 * (maximum + 1));
      await assert.rejects(owner.read('blocked/frame', receipt(3), forbidden), { code: 'NATIVE_UI_RESOURCE_BUSY' });
      assert(owner.acknowledge('b/frame', receipt(2)));
      assert.equal(sample('acknowledged-current-reply'), maximum + 1);
      const c = await start('c/frame', 4);
      owner.retire('c/');
      assert.equal(sample('two-retired-unsettled-reads'), 2 * (maximum + 1));
      await assert.rejects(owner.read('blocked/frame', receipt(5), forbidden), { code: 'NATIVE_UI_RESOURCE_BUSY' });
      releases.forEach(release => release());
      assert.deepEqual(await Promise.all([a.operation, c.operation]), ['NATIVE_UI_SESSION_STALE', 'NATIVE_UI_SESSION_STALE']);
      assert.equal(sample('all-settled'), 0);
      assert.equal(rejectedCallbacks, 0);
      return { maximumLiveBackingBytes: 2 * (maximum + 1), rejectedBeforeRead: 2, samples,
        scope: 'Reachable buffers owned by this installed-reader/reply-owner composition. Detached or unreachable storage can remain resident; no process-memory tolerance is derived.' };
    } finally {
      releases.forEach(release => release());
      await Promise.all(pending);
      owner.retire('b/'); owner.retire('c/');
      for (const resource of allocated) if (resource.bytes.buffer.byteLength) resource.bytes.buffer.transfer(0);
    }
  } },
], [...Object.keys(deps.metafile.inputs), file, 'docs/testing/R16-RESOURCE-REPLY-CAPACITY-v1.json',
  'studio/electron/main.ts', 'studio/electron/native-ui-command-bridge.ts', 'studio/workspace/runtime-control-service.ts']);
