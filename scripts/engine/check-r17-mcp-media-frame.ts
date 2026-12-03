import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { McpOutput } from '../../studio/server/mcp-output.ts';
import { prepareAdmittedMcpMediaFrame } from '../../studio/server/mcp-media-frame.ts';
import { admitMcpToolEnvelope } from '../../studio/server/mcp-wire-admission.ts';
import { ReviewDeliveryStore } from '../../studio/server/review-delivery-store.ts';
import { sendReviewPage } from '../../studio/server/mcp-change-review.ts';
import { runEngineGate } from './evidence.ts';

type Done = (error?: Error | null) => void;
const tick = () => new Promise<void>(resolve => queueMicrotask(resolve));
const bytes = (...s: string[]) => s.map(v => Buffer.from(v));
function fixture() {
  const callbacks: Done[] = [], written: string[] = [], failures: string[] = [];
  const output = new McpOutput({ write(chunk: Uint8Array | string, encoding: unknown, callback?: Done) {
    written.push(Buffer.from(chunk).toString());
    callbacks.push((typeof encoding === 'function' ? encoding : callback) as Done); return false;
  } } as Pick<NodeJS.WritableStream, 'write'>, code => failures.push(code));
  return { output, callbacks, written, failures };
}
const cases = [
  { id: 'exact-json-and-utf8-boundaries', run() {
    let variants = 0;
    for (const id of [undefined, null, 0, '引号"\\\n😀']) {
      const result = { '1': true, content: [
        { type: 'text', text: '中'.repeat(16383) + '😀\n\u0000\ud800', extra: undefined },
        { data: 'YQ==', type: 'image', mimeType: 'image/png', note: '😀'.repeat(16385), ignoredSymbol: Symbol('omit') },
        { type: 'image', mimeType: 'image/png', data: 'YWJj', extra: null },
      ], structuredContent: { text: '"\\\t', n: -0, optional: undefined }, isError: false, ignoredFunction: () => null };
      result.content.length = 5; // Original admission also permits sparse slots.
      const response = admitMcpToolEnvelope('model.observe', id, result);
      const expected = Buffer.from(JSON.stringify(response) + '\n');
      const frame = prepareAdmittedMcpMediaFrame('model.observe', response)!;
      // The prepared frame owns a snapshot even if the caller mutates metadata.
      result.content[0]!.text = 'changed'; result.content[1]!.data = 'Yg==';
      const chunks = [...frame.chunks]; assert(chunks.every(c => c.byteLength > 0 && c.byteLength <= 65536));
      assert.deepEqual(Buffer.concat(chunks), expected); assert.equal(frame.bytes, expected.length); variants++;
    }
    assert.equal(prepareAdmittedMcpMediaFrame('unknown', { jsonrpc: '2.0', result: null }), undefined);
    return { variants, exactWire: true, immutableSnapshot: true, surrogatePairsPreserved: true };
  } },
  { id: 'maximum-media-and-metadata-remain-admitted', run() {
    const results = [];
    for (const [name, size, count] of [['model.observe', 20 * 1024 * 1024, 5], ['build.read_verification', 32 * 1024 * 1024, 1]] as const) {
      const data = Buffer.alloc(size, 0x7f).toString('base64');
      const result = { content: Array.from({ length: count }, () => ({ type: 'image', mimeType: 'image/png', data })), structuredContent: { text: 'x'.repeat(3 * 1024 * 1024) } };
      const response = admitMcpToolEnvelope(name, 1, result);
      const frame = prepareAdmittedMcpMediaFrame(name, response)!;
      let n = 0, max = 0; for (const chunk of frame.chunks) { n += chunk.length; max = Math.max(max, chunk.length); }
      assert.equal(n, frame.bytes); assert(max <= 65536); assert(n > count * data.length);
      results.push({ name, rawBytesPerImage: size, images: count, bytes: n, maxChunkBytes: max });
    }
    return { results };
  } },
  { id: 'atomic-frame-order-and-callback-reservation', async run() {
    const f = fixture(); let done = 0;
    f.output.writeFrame(bytes('ab', '\n'), 3, () => done++);
    f.output.write('normal\n'); f.output.writeFrame(bytes('next', '\n'), 5);
    assert.deepEqual(f.written, ['ab']); assert.equal(f.output.pendingFrames, 3); assert.equal(f.output.pendingBytes, 15);
    f.callbacks[0]!(); f.callbacks[0]!(); await tick();
    assert.deepEqual(f.written, ['ab', '\n']); assert.equal(done, 0); assert.equal(f.output.pendingBytes, 15);
    f.callbacks[1]!(); await tick();
    assert.equal(done, 1); assert.deepEqual(f.written, ['ab', '\n', 'normal\n', 'next']);
    f.callbacks[3]!(); await tick(); f.callbacks[4]!(); await tick();
    assert.equal(f.output.pendingFrames, 1); f.callbacks[2]!(); assert.equal(f.output.pendingBytes, 0);
    return { exactOrder: f.written, duplicateCallbackIgnored: true, fullReservationUntilFinalCallback: true };
  } },
  { id: 'queued-capacity-and-large-idle-exception', async run() {
    const f = fixture(); f.output.writeFrame(bytes('a', '\n'), 2);
    for (let i = 0; i < 15; i++) f.output.write('n');
    assert.equal(f.output.pendingFrames, 16); f.output.write('overflow');
    assert.deepEqual(f.failures, ['MCP_OUTPUT_BACKPRESSURE']); assert.equal(f.output.pendingFrames, 1);
    f.callbacks[0]!(); await tick(); assert.equal(f.output.pendingBytes, 0); assert.deepEqual(f.written, ['a']);
    const big = fixture(); big.output.writeFrame([Buffer.alloc(65536)], 16 * 1024 * 1024 + 1);
    assert.equal(big.output.pendingBytes, 16 * 1024 * 1024 + 1); assert(!big.output.failed);
    big.output.write('x'); assert(big.output.failed); big.callbacks[0]!(); await tick(); assert.equal(big.output.pendingBytes, 0);
    return { sixteenReserved: true, seventeenthFatal: true, singleLargeAdmitted: true, secondWithLargeRejected: true };
  } },
  { id: 'failure-cancels-queued-review-without-receipt', async run() {
    const f = fixture(), store = new ReviewDeliveryStore();
    const binding = { id: 'changeset:chunks', proposalHash: 'a'.repeat(64), baseFingerprint: 'b'.repeat(64) };
    try {
      const manifest = store.open('owner', binding, '"content"');
      f.output.writeFrame(bytes('partial', '\n'), 8);
      const page = store.preparePage('owner', manifest.session, binding, 0, 1);
      const pending = sendReviewPage(f.output, 1, page, new AbortController().signal);
      const rejected = assert.rejects(pending, /MCP_OUTPUT_WRITE_FAILED/);
      f.callbacks[0]!(Error('broken pipe')); f.callbacks[0]!(); await rejected;
      assert.throws(() => store.complete('owner', manifest.session, binding, manifest.snapshotHash), { code: 'REVIEW_DELIVERY_INCOMPLETE' });
      assert.equal(f.output.pendingBytes, 0); assert.deepEqual(f.written, ['partial']);
      return { noReceipt: true, noQueuedSubmission: true, singleTerminal: f.failures.length === 1 };
    } finally { store.dispose(); }
  } },
  { id: 'invalid-frames-and-iterator-failures-are-terminal', async run() {
    const invalid: Iterable<Uint8Array>[] = [bytes('a'), bytes('abc'), [Buffer.alloc(65537)], [Buffer.alloc(0)],
      { [Symbol.iterator]() { return { next(): IteratorResult<Uint8Array> { throw Error('iterator failed'); } }; } }];
    for (const chunks of invalid) {
      const f = fixture(); let done = 0;
      f.output.writeFrame(chunks, 2, e => { assert(e); done++; });
      if (f.callbacks[0]) f.callbacks[0](); await tick();
      assert.deepEqual(f.failures, ['MCP_OUTPUT_WRITE_FAILED']); assert.equal(f.output.pendingBytes, 0); assert.equal(done, 1);
    }
    const f = fixture(); f.output.writeFrame(bytes('a'), 0); assert(f.output.failed); assert.equal(f.callbacks.length, 0);
    return { malformedCases: invalid.length + 1, noSuccess: true };
  } },
  { id: 'queued-iterator-cleanup-failure-keeps-cancelling', async run() {
    const f = fixture(); let cancelled = 0;
    f.output.writeFrame(bytes('a'), 1);
    const chunks = { [Symbol.iterator]() { return { next: () => ({ done: true as const, value: undefined }), return() { throw Error('cleanup failed'); } }; } };
    f.output.writeFrame(chunks, 1, e => { assert(e); cancelled++; });
    f.output.write('queued', e => { assert(e); cancelled++; });
    f.output.fail('MCP_OUTPUT_WRITE_FAILED'); assert.equal(cancelled, 2);
    f.callbacks[0]!(); await tick(); assert.equal(f.output.pendingFrames, 0);
    return { cancelled, cleanupDoesNotInterruptCancellation: true };
  } },
  { id: 'synchronous-callbacks-and-reentrant-order', async run() {
    const written: string[] = [], failures: string[] = [];
    const output: McpOutput = new McpOutput({ write(chunk: Uint8Array | string, encoding: unknown, callback?: Done) {
      const text = Buffer.from(chunk).toString(); written.push(text);
      ((typeof encoding === 'function' ? encoding : callback) as Done)();
      if (text === 'B') output.write('D');
      return true;
    } } as Pick<NodeJS.WritableStream, 'write'>, code => failures.push(code));
    const done = new Promise<void>(resolve => output.writeFrame((function* () { for (let i = 0; i < 10000; i++) yield Buffer.from('a'); })(), 10000, () => resolve()));
    output.write('B'); output.write('C'); await done; await tick();
    assert.equal(written.slice(0, 10000).join(''), 'a'.repeat(10000)); assert.deepEqual(written.slice(10000), ['B', 'C', 'D']);
    assert.equal(output.pendingBytes, 0); assert.deepEqual(failures, []);
    return { synchronousChunks: 10000, reentrantOrder: 'BCD', noStackOverflow: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-media-frame', 'MEDIA_FRAME_BYTES_ORDER_CAPACITY_AND_FAILURES', cases, [process.argv[1]!, 'docs/design/R17-MCP-MEDIA-CHUNKS-v1.json', ...Object.keys(deps.metafile!.inputs)]);
