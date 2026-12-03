import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { admitMcpToolEnvelope } from '../../studio/server/mcp-wire-admission.ts';
import { readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/design/R17-MCP-MEDIA-ENVELOPE-v1.json';
const profile = readJson<{ nonImageEnvelopeBytes: number; families: Record<string, { maxImages: number; maxImageBytes: number }> }>(profilePath);
const limit = { code: 'MCP_RESPONSE_ENVELOPE_LIMIT' }, invalid = { code: 'MCP_RESPONSE_ENVELOPE_INVALID' };
const result = (images: unknown[], padding = '') => ({ content: images, structuredContent: { padding }, isError: false });
const image = (data = 'AAAA') => ({ type: 'image', mimeType: 'image/png', data });
const bytes = (n: number) => 'A'.repeat(Math.floor(n / 3) * 4) + (n % 3 === 1 ? 'AA==' : n % 3 === 2 ? 'AAA=' : '');
const admit = (name: string, value: unknown) => admitMcpToolEnvelope(name, 'media', value);
const cases = [
  { id: 'maximum-image-capacity', run() {
    for (const [name, budget] of Object.entries(profile.families)) {
      const data = bytes(budget.maxImageBytes), value = result(Array.from({ length: budget.maxImages }, () => image(data)));
      const reply = admit(name, value); assert.equal(reply.result, value);
      assert.equal(Buffer.byteLength(data), 4 * Math.ceil(budget.maxImageBytes / 3));
    }
    return { families: 3, modelRawBytes: 5 * 20 * 1024 * 1024, packageRawBytes: 32 * 1024 * 1024, noTruncation: true };
  } },
  { id: 'over-image-capacity', run() {
    for (const [name, budget] of Object.entries(profile.families)) assert.throws(() => admit(name, result([image(bytes(budget.maxImageBytes + 1))])), limit);
    return { families: 3, plusOneRawByteRejected: true };
  } },
  { id: 'image-count-and-mime', run() {
    for (const [name, budget] of Object.entries(profile.families)) {
      assert.throws(() => admit(name, result(Array.from({ length: budget.maxImages + 1 }, () => image()))), limit);
      assert.throws(() => admit(name, result([])), invalid);
      assert.throws(() => admit(name, result([{ ...image(), mimeType: 'image/jpeg' }])), invalid);
      assert.throws(() => admit(name, { content: {}, structuredContent: {} }), invalid);
    }
    return { families: 3, countAndShapeRejected: true };
  } },
  { id: 'malformed-base64', run() {
    const malformed: unknown[] = ['', 'A', 'AAA', 'A===', 'AA=A', '====', 'AA\nA', 'AAA-', 'AAA_', 'AB==', 'AAB=', null, 123];
    for (const data of malformed) assert.throws(() => admit('model.observe', result([{ ...image(), data }])), invalid);
    for (const data of ['AA==', 'AAA=', 'AAAA', '/w==', '//8=', '////']) assert.doesNotThrow(() => admit('model.observe', result([image(data)])));
    return { invalidVariants: malformed.length, validVariants: 6 };
  } },
  { id: 'non-image-exact-and-plus-one', run() {
    for (const name of Object.keys(profile.families)) {
      const value = result([image('')]);
      const used = Buffer.byteLength(JSON.stringify({ jsonrpc: '2.0', id: 'media', result: value }) + '\n');
      value.content = [image()]; value.structuredContent.padding = 'x'.repeat(profile.nonImageEnvelopeBytes - used);
      assert.doesNotThrow(() => admit(name, value)); value.structuredContent.padding += 'x';
      assert.throws(() => admit(name, value), limit);
    }
    return { exactBytesIncludingLf: profile.nonImageEnvelopeBytes, plusOneRejected: true };
  } },
  { id: 'escaped-and-invalid-metadata', run() {
    assert.throws(() => admit('model.observe', result([image()], '\u0000'.repeat(profile.nonImageEnvelopeBytes / 6))), limit);
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    assert.throws(() => admit('model.observe', { ...result([image()]), structuredContent: cycle }), invalid);
    assert.throws(() => admit('model.observe', { ...result([image()]), structuredContent: new Map() }), invalid);
    return { escapedBytesCounted: true, nonPlainAndCycleRejected: true };
  } },
  { id: 'exception-remains-bounded', run() {
    const value = { content: [{ type: 'text', text: 'failed' }], isError: true };
    assert.equal(admitMcpToolEnvelope('model.observe', 1, value, true).result, value);
    assert.throws(() => admitMcpToolEnvelope('model.observe', 1, { content: [{ type: 'text', text: 'x'.repeat(profile.nonImageEnvelopeBytes) }], isError: true }, true), limit);
    return { errorDoesNotRequireImage: true, existingExceptionEnvelopeRetained: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-media-envelope', process.argv.includes('--baseline') ? 'BASELINE' : 'MEDIA_WIRE_CAPACITY_AND_VALIDATION', cases, [profilePath, ...Object.keys(deps.metafile!.inputs)]);
