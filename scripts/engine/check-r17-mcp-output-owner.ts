import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { McpOutput } from '../../studio/server/mcp-output.ts';
import { ReviewDeliveryStore } from '../../studio/server/review-delivery-store.ts';
import { sendReviewPage } from '../../studio/server/mcp-change-review.ts';
import { runEngineGate } from './evidence.ts';

type Done = (error?: Error | null) => void;
function fixture() {
  const callbacks: Done[] = [], failures: string[] = [];
  const output = new McpOutput({ write(_chunk: unknown, encoding: unknown, callback?: Done) { callbacks.push((typeof encoding === 'function' ? encoding : callback) as Done); return false; } } as Pick<NodeJS.WritableStream, 'write'>, code => failures.push(code));
  return { output, callbacks, failures };
}
const limit = 16 * 1024 * 1024;
const cases = [
  { id: 'byte-boundary-and-terminal-rejection', run() {
    const f = fixture(); f.output.write('x'.repeat(limit)); assert.equal(f.output.pendingBytes, limit); assert.equal(f.output.pendingFrames, 1);
    let rejected: Error | null | undefined; f.output.write('x', error => { rejected = error; });
    assert(rejected); assert.deepEqual(f.failures, ['MCP_OUTPUT_BACKPRESSURE']); assert.equal(f.callbacks.length, 1);
    f.callbacks[0]!(); f.callbacks[0]!(); assert.equal(f.output.pendingBytes, 0); assert.equal(f.output.pendingFrames, 0);
    f.output.write('later'); assert.equal(f.callbacks.length, 1); assert.equal(f.failures.length, 1);
    return { exactBytes: limit, plusOneRejected: true, doubleCallbackDoesNotUnderflow: true, noWritesAfterFailure: true };
  } },
  { id: 'frame-count-boundary', run() {
    const f = fixture(); for (let i = 0; i < 16; i++) f.output.write('x');
    assert.equal(f.output.pendingFrames, 16); f.output.write('x'); assert.equal(f.callbacks.length, 16); assert.deepEqual(f.failures, ['MCP_OUTPUT_BACKPRESSURE']);
    for (const callback of f.callbacks) callback(); assert.equal(f.output.pendingFrames, 0);
    return { admitted: 16, seventeenthRejected: true };
  } },
  { id: 'single-large-frame-keeps-existing-capacity', run() {
    const f = fixture(); f.output.write('x'.repeat(limit + 1)); assert.equal(f.output.pendingBytes, limit + 1); assert.equal(f.output.failed, false);
    f.callbacks[0]!(); f.output.write('later'); f.callbacks[1]!(); assert.equal(f.output.pendingBytes, 0); assert.deepEqual(f.failures, []);
    const blocked = fixture(); blocked.output.write('x'.repeat(limit + 1)); blocked.output.write('x'); assert.deepEqual(blocked.failures, ['MCP_OUTPUT_BACKPRESSURE']); assert.equal(blocked.callbacks.length, 1); blocked.callbacks[0]!();
    return { largeSingleBytes: limit + 1, subsequentAfterDrainAllowed: true, concurrentSecondRejected: true, mediaQualification: 'NOT_RUN' };
  } },
  { id: 'write-failures-release-once', run() {
    const asynchronous = fixture(); let completions = 0;
    asynchronous.output.write('x', error => { assert(error); completions++; }); asynchronous.callbacks[0]!(Error('broken pipe')); asynchronous.callbacks[0]!(Error('duplicate'));
    assert.equal(completions, 1); assert.equal(asynchronous.output.pendingBytes, 0); assert.deepEqual(asynchronous.failures, ['MCP_OUTPUT_WRITE_FAILED']);
    const errors: string[] = []; const synchronous = new McpOutput({ write() { throw Error('sync I/O failure'); } } as Pick<NodeJS.WritableStream, 'write'>, code => errors.push(code));
    synchronous.write('x'); assert.equal(synchronous.pendingFrames, 0); assert.deepEqual(errors, ['MCP_OUTPUT_WRITE_FAILED']);
    return { asynchronousFailure: true, synchronousFailure: true, singleCompletion: true };
  } },
  { id: 'review-receipt-waits-for-output-and-cancellation', async run() {
    for (const mode of ['success', 'failure', 'cancel'] as const) {
      const f = fixture(), store = new ReviewDeliveryStore(), signal = new AbortController();
      const binding = { id: 'changeset:output', proposalHash: 'a'.repeat(64), baseFingerprint: 'b'.repeat(64) };
      try {
        const manifest = store.open('owner', binding, '"content"'), page = store.preparePage('owner', manifest.session, binding, 0, 1);
        const pending = sendReviewPage(f.output, 1, page, signal.signal);
        assert.throws(() => store.complete('owner', manifest.session, binding, manifest.snapshotHash), { code: 'REVIEW_DELIVERY_INCOMPLETE' });
        if (mode === 'cancel') signal.abort();
        if (mode === 'failure') { const rejected = assert.rejects(pending, /broken pipe/); f.callbacks[0]!(Error('broken pipe')); await rejected; }
        else { f.callbacks[0]!(); assert.equal(await pending, mode === 'success'); }
        if (mode === 'success') assert(store.complete('owner', manifest.session, binding, manifest.snapshotHash));
        else assert.throws(() => store.complete('owner', manifest.session, binding, manifest.snapshotHash), { code: 'REVIEW_DELIVERY_INCOMPLETE' });
      } finally { store.dispose(); }
    }
    return { delayedCallbackRequired: true, failedWriteNeverCommitted: true, cancelledWriteNeverCommitted: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-output-owner', 'OUTPUT_CAPACITY_AND_REVIEW_DELIVERY_LIFECYCLE', cases, [process.argv[1]!, 'docs/design/R17-MCP-OUTPUT-CONTRACT-v1.json', 'docs/testing/R17-MCP-OUTPUT-BASELINE-v2.json', ...Object.keys(deps.metafile!.inputs)]);
