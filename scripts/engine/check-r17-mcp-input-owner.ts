import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { build } from 'esbuild';
import { McpInput, MCP_INPUT_FRAME_BYTES } from '../../studio/server/mcp-input.ts';
import { readJson, runEngineGate } from './evidence.ts';

function fixture(limit: number) {
  const stream = new PassThrough(), input = new McpInput(stream, limit);
  const lines: string[] = []; let limits = 0, closes = 0;
  input.on('line', line => lines.push(line)); input.on('limit', () => limits++); input.on('close', () => closes++);
  return { stream, input, lines, get limits() { return limits; }, get closes() { return closes; } };
}
const cases = [
  { id: 'budget-and-raw-byte-boundaries', run() {
    assert.equal(MCP_INPUT_FRAME_BYTES, readJson<{ maxFrameBytes: number }>('docs/design/R17-MCP-INPUT-FRAMING-v1.json').maxFrameBytes);
    for (const split of [1, 2, 3, 7, 100]) {
      const f = fixture(7), wire = Buffer.from('你🙂\n你🙂x\nping\n');
      for (let offset = 0; offset < wire.length; offset += split) f.stream.write(wire.subarray(offset, offset + split));
      assert.deepEqual(f.lines, ['你🙂', 'ping']); assert.equal(f.limits, 1);
      assert.equal(f.input.bufferedBytes, 0); assert.equal(f.input.allocatedBytes, 0); f.input.close();
    }
    return { utf8Exact: 7, plusOneRejected: true, chunkSplits: 5 };
  } },
  { id: 'tiny-chunks-own-bounded-slabs', run() {
    const f = fixture(65539), one = Buffer.from('x');
    for (let i = 0; i < 65539; i++) f.stream.write(one);
    assert.equal(f.input.bufferedBytes, 65539); assert.equal(f.input.allocatedBytes, 65539); assert.equal(f.input.bufferedSlabs, 2);
    one[0] = 121; f.stream.write('\n'); assert.deepEqual(f.lines, ['x'.repeat(65539)]);
    assert.equal(f.input.allocatedBytes, 0); f.input.close();
    return { oneByteChunks: 65539, slabs: 2, originalChunkNotRetained: true };
  } },
  { id: 'overflow-before-delimiter-releases-and-resynchronizes', run() {
    const f = fixture(8); f.stream.write('12345678'); assert.equal(f.input.bufferedBytes, 8);
    f.stream.write('9'); assert.equal(f.limits, 1); assert.equal(f.input.allocatedBytes, 0);
    f.stream.write('ignored suffix'); assert.equal(f.limits, 1); assert.deepEqual(f.lines, []);
    f.stream.write('\nvalid\n123456789\nnext\n'); assert.equal(f.limits, 2); assert.deepEqual(f.lines, ['valid', 'next']);
    f.input.close(); return { rejectedWithoutTerminator: true, noSuffixDelivery: true, subsequentFrameAccepted: true };
  } },
  { id: 'cr-lf-crlf-and-utf8-replacement', run() {
    const f = fixture(16);
    for (const bytes of [Buffer.from('a\r'), Buffer.from('\nb\rc\n\n\r\n'), Buffer.from([0xff, 0xe4]), Buffer.from([0xb8, 0xad, 13]), Buffer.from([10])]) f.stream.write(bytes);
    assert.deepEqual(f.lines, ['a', 'b', 'c', '�中']); assert.equal(f.limits, 0); f.input.close();
    return { delimitersExcluded: true, splitCrLf: true, replacementAndSplitUtf8: true };
  } },
  { id: 'eof-final-frame-and-discarded-suffix', async run() {
    for (const [wire, expected, limits] of [['ok', ['ok'], 0], ['12345678', ['12345678'], 0], ['123456789', [], 1], ['123456789\nok', ['ok'], 1]] as const) {
      const f = fixture(8), closed = once(f.input, 'close'); f.stream.end(wire); await closed;
      assert.deepEqual(f.lines, expected); assert.equal(f.limits, limits); assert.equal(f.closes, 1); assert.equal(f.input.allocatedBytes, 0);
    }
    return { eofVariants: 4, closeOnce: true };
  } },
  { id: 'close-stops-current-chunk-and-frees-input', run() {
    for (const event of ['line', 'limit']) {
      const f = fixture(8); f.input.on(event, f.input.close);
      f.stream.write(event === 'line' ? 'first\nsecond\n' : '123456789\nnext\n');
      assert.deepEqual(f.lines, event === 'line' ? ['first'] : []); assert.equal(f.closes, 1);
      assert.equal(f.input.bufferedSlabs, 0); assert.equal(f.stream.listenerCount('data'), 0);
      f.input.close(); assert.equal(f.closes, 1); f.stream.destroy();
    }
    const pending = fixture(8); pending.stream.write('partial'); pending.input.close(); assert.equal(pending.input.allocatedBytes, 0); assert.deepEqual(pending.lines, []);
    return { synchronousCloseStopsDispatch: true, partialDiscardedOnExplicitClose: true };
  } },
  { id: 'stream-error-and-close-retire-once', async run() {
    const f = fixture(8), error = Error('input transport failed'); const errors: Error[] = [];
    f.input.on('error', e => errors.push(e)); f.stream.write('partial'); const closed = once(f.stream, 'close'); f.stream.destroy(error); await closed.catch(e => assert.equal(e, error));
    assert.deepEqual(errors, [error]); assert.deepEqual(f.lines, []); assert.equal(f.closes, 1); assert.equal(f.input.bufferedBytes, 0);
    return { errorPreserved: true, partialNotDispatched: true, closeOnce: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-input-owner', 'INPUT_FRAME_STORAGE_AND_LIFECYCLE', cases, ['docs/design/R17-MCP-INPUT-FRAMING-v1.json', ...Object.keys(deps.metafile!.inputs)]);
