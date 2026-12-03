import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { NativeUiResourceReplyOwner } from '../../studio/electron/native-ui-resource-reply.ts';
import type { NativeUiPresentationResourceV2 } from '../../studio/contracts/native-ui-presentation-resource-v2.ts';
import { runEngineGate } from './evidence.ts';

const receipt = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const resource = (): NativeUiPresentationResourceV2 => ({ kind: 'image', mime: 'image/png', token: 'session',
  metadata: { id: 'image:test', sha256: 'a'.repeat(64), width: 1, height: 1, encodedBytes: 8, decodedBytes: 4 },
  bytes: new Uint8Array(8).fill(7) });
function held() {
  let resolve!: (value: NativeUiPresentationResourceV2) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<NativeUiPresentationResourceV2>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const code = (error: unknown) => (error as { code?: string }).code;
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, packages: 'external', platform: 'node', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-game-ui-audio/1', 'resource-reply-capacity', process.argv.includes('--baseline') ? 'BASELINE' : 'UNSETTLED_READ_CAPACITY_NOT_RSS_QUALIFICATION', [
  { id: 'retirement-churn-cannot-start-unbounded-physical-reads', async run() {
    const owner = new NativeUiResourceReplyOwner();
    const reads: ReturnType<typeof held>[] = [], pending: Promise<unknown>[] = [], bytes: NativeUiPresentationResourceV2[] = [];
    for (let i = 0; i < 16; i++) {
      const read = held();
      pending.push(owner.read(`${i}/frame`, receipt(i), () => { reads.push(read); return read.promise; }).catch(code));
      owner.retire(`${i}/`);
    }
    // Settle every admitted read before asserting, including the old unbounded implementation.
    for (const read of reads) { const value = resource(); bytes.push(value); read.resolve(value); }
    const results = await Promise.all(pending);
    assert.equal(reads.length, 2, `Retirement admitted ${reads.length} unresolved read callbacks; expected at most2`);
    assert.deepEqual(results.slice(0, 2), ['NATIVE_UI_SESSION_STALE', 'NATIVE_UI_SESSION_STALE']);
    assert(results.slice(2).every(value => value === 'NATIVE_UI_RESOURCE_BUSY'));
    assert(bytes.every(value => value.bytes.byteLength === 0));
    const fresh = resource(); await owner.read('fresh/frame', receipt(20), async () => fresh);
    assert(owner.acknowledge('fresh/frame', receipt(20))); assert.equal(fresh.bytes.byteLength, 0);
    return { requested: 16, admitted: reads.length, rejectedBeforeCallback: 14, detachedLateBuffers: bytes.length };
  } },
  { id: 'late-failure-releases-reservation-without-releasing-newer-reply', async run() {
    const owner = new NativeUiResourceReplyOwner(), first = held(), second = held();
    const failure = Error('owned IO failure');
    const old = owner.read('a/old', receipt(1), () => first.promise).catch(e => e);
    owner.retire('a/');
    const newer = owner.read('b/old', receipt(2), () => second.promise).catch(e => e);
    owner.retire('b/');
    let entered = false;
    const blocked = owner.read('c/frame', receipt(3), async () => { entered = true; return resource(); }).catch(code);
    const blockedResult = await blocked;
    // Clear any incorrectly admitted predecessor before later assertions.
    owner.retire('c/');
    first.reject(failure); assert.equal(await old, failure);
    const value = resource(); await owner.read('d/current', receipt(4), async () => value);
    const late = resource(); second.resolve(late);
    assert.equal(code(await newer), 'NATIVE_UI_SESSION_STALE');
    assert.equal(late.bytes.byteLength, 0);
    assert.equal(value.bytes.byteLength, 8);
    assert.equal(owner.acknowledge('b/old', receipt(2)), false);
    assert.equal(owner.acknowledge('d/current', receipt(4)), true);
    assert.equal(value.bytes.byteLength, 0);
    assert.equal(entered, false); assert.equal(blockedResult, 'NATIVE_UI_RESOURCE_BUSY');
  } },
  { id: 'synchronous-read-failure-and-invalid-request-do-not-consume-capacity', async run() {
    const owner = new NativeUiResourceReplyOwner(); const failure = Error('synchronous read failure');
    for (let i = 0; i < 8; i++) {
      await assert.rejects(owner.read('a/frame', receipt(i), () => { throw failure; }), e => e === failure);
      await assert.rejects(owner.read('a/frame', 'invalid', async () => { assert.fail('invalid receipt reached callback'); }), { code: 'NATIVE_UI_RESOURCE_RECEIPT_INVALID' });
      const value = resource(); await owner.read('a/frame', receipt(i), async () => value);
      assert(owner.acknowledge('a/frame', receipt(i))); assert.equal(value.bytes.byteLength, 0);
    }
  } },
], [...Object.keys(deps.metafile.inputs), 'docs/testing/R16-RESOURCE-REPLY-CAPACITY-v1.json']);
