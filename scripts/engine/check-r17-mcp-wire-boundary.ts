import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { admitMcpToolEnvelope, validMcpRequestMetadata } from '../../studio/server/mcp-wire-admission.ts';
import { mcpJsonResult } from '../../studio/server/mcp-review-page.ts';
import { mcpErrorResult } from '../../studio/server/mcp-error-result.ts';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

const contractPath = 'docs/design/R17-MCP-WIRE-CONTRACT-v1.json';
const contract = readJson<{ dataBytes: Record<string, number>; maxRequestMetadataBytes: number; exceptionDataBytes: number }>(contractPath);
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const wireBytes = (id: unknown, result: unknown) => bytes({ jsonrpc: '2.0', id, result }) + 1;
const cases: EngineCase[] = [{ id: 'metadata-exact-utf8-and-plus-one', run() {
  for (const field of ['id', 'progressToken']) for (const prefix of ['', '中文😀"\\\n\u0000\ud800']) {
    const metadata = { id: 'request', progressToken: 'progress', [field]: prefix };
    metadata[field as 'id' | 'progressToken'] += 'x'.repeat(contract.maxRequestMetadataBytes - bytes(metadata));
    const request = { id: metadata.id, params: { _meta: { progressToken: metadata.progressToken } } };
    assert.equal(bytes(metadata), 4096); assert(validMcpRequestMetadata(request));
    if (field === 'id') request.id += 'x'; else request.params._meta.progressToken += 'x';
    assert.equal(validMcpRequestMetadata(request), false);
  }
  for (const id of [0, -1, 0.5, '', null, undefined]) assert(validMcpRequestMetadata({ id }));
  for (const id of [{}, [], true, Number.POSITIVE_INFINITY]) assert.equal(validMcpRequestMetadata({ id }), false);
  for (const token of [null, {}, false, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal(validMcpRequestMetadata({ id: 1, params: { _meta: { progressToken: token } } }), false);
  assert.equal(validMcpRequestMetadata(null), false);
  return { exactBytes: 4096, oneByteOver: 4097, encodingFieldCombinations: 4, invalidIdentityForms: 4, invalidTokenForms: 5 };
} }];
cases.push({ id: 'all-selected-envelopes-exact-and-plus-one', run() {
  const rows = [];
  for (const [name, dataBytes, exception] of [...Object.entries(contract.dataBytes).map(([n, b]) => [n, b, false] as const), ['unknown.tool', contract.exceptionDataBytes, true] as const]) {
    const maximum = 3 * dataBytes + 8192;
    // Deliberately bypass inner-data admission to exercise the outer guard itself.
    const result = { content: [{ type: 'text', text: '中文\\\n"' }], structuredContent: { text: '中文\\\n"' }, isError: exception, extension: '' };
    result.extension = 'x'.repeat(maximum - wireBytes(1, result));
    assert.equal(wireBytes(1, result), maximum);
    assert.equal(wireBytes(1, admitMcpToolEnvelope(name, 1, result, exception).result), maximum);
    result.extension += 'x';
    assert.equal(wireBytes(1, result), maximum + 1);
    assert.throws(() => admitMcpToolEnvelope(name, 1, result, exception), (error: unknown) => {
      const e = error as { code: string; details: { maxEnvelopeBytes: number; operationStatus: string; retry: string } };
      return e.code === 'MCP_RESPONSE_ENVELOPE_LIMIT' && e.details.maxEnvelopeBytes === maximum && e.details.operationStatus === 'MAY_HAVE_COMPLETED' && e.details.retry === 'RECONCILE_FIRST';
    });
    rows.push({ name, maxEnvelopeBytes: maximum });
  }
  return { profiles: rows, includesLf: true, admitsExactRejectsPlusOne: true };
} });
cases.push({ id: 'escaping-bound-and-exception-fallback', run() {
  for (const [name, dataBytes] of Object.entries(contract.dataBytes)) {
    const value = { text: '"\\'.repeat(Math.floor((dataBytes - 32) / 4)) };
    assert(bytes(value) <= dataBytes);
    const result = mcpJsonResult(value), id = 'x'.repeat(4000);
    assert(validMcpRequestMetadata({ id }));
    assert.equal(JSON.stringify(admitMcpToolEnvelope(name, id, result)), JSON.stringify({ jsonrpc: '2.0', id, result }));
    assert(wireBytes(id, result) <= 3 * dataBytes + 8192);
  }
  const cycle: Record<string, unknown> = {}; cycle.self = cycle;
  let caught: unknown; try { admitMcpToolEnvelope('test.run', 1, cycle); } catch (error) { caught = error; }
  assert.equal((caught as { code: string }).code, 'MCP_RESPONSE_ENVELOPE_INVALID');
  const failure = mcpErrorResult(caught), fallback = mcpJsonResult(failure, true);
  admitMcpToolEnvelope('test.run', 1, fallback, true);
  assert.equal((failure.details as { retry: string }).retry, 'RECONCILE_FIRST');
  return { dataProfiles: 9, admittedMetadataBytes: bytes({ id: 'x'.repeat(4000) }), completeEscapedParity: true, fallbackAdmitted: true };
} });
cases.push({ id: 'media-and-other-success-scope-preserved', run() {
  const value = { content: [{ type: 'image', mimeType: 'image/png', data: 'x'.repeat(1048576) }], isError: false };
  assert.equal(admitMcpToolEnvelope('model.observe', 1, value).result, value);
  assert.equal(admitMcpToolEnvelope('toString', 1, value).result, value);
  return { mediaQualification: 'NOT_RUN', textBudgetNotAppliedToMedia: true, inheritedObjectKeysNotProfiles: true };
} });

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-wire-boundary'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const data = { status: 'completed', diagnostics: [], text: '"\\'.repeat(400000) };
const path = 'tests/wire-report.test.json', skeleton = { testRunId: 'test-run:' + '0'.repeat(24), path, result: data };
data.text += 'x'.repeat(contract.dataBytes['test.result']! - bytes(skeleton));
const report = persistRuntimeTestReport(root, path, data); assert.equal(Buffer.byteLength(report.report), 2097152);
const transcript = join(out, 'actual-report-wire.jsonl');
cases.push({ id: 'actual-mcp-full-test-report-wire', async run() {
  const client = envelopeClient(root, transcript);
  try {
    const id = 'x'.repeat(4096 - bytes({ id: '' })); assert(validMcpRequestMetadata({ id }));
    // The JS client defaults to a numeric id but its Map/wire support both types.
    const call = client.call.bind(client) as (name: string, args: unknown, id: string | number) => ReturnType<typeof client.call>;
    const reply = await call('test.result', { id: report.testRunId, section: 'all' }, id);
    assert.equal(reply.result.isError, false); assert.deepEqual(reply.result.structuredContent, JSON.parse(report.report));
    assert.equal(reply.result.content[0].text, report.report);
    assert.equal(reply.bytes, wireBytes(id, reply.result)); assert(reply.bytes <= 3 * 2097152 + 8192);
    const source = await client.call('runtime.sdk.describe', {}); assert.equal(source.result.isError, false); assert(source.bytes <= 3 * 1048576 + 8192);
    return { dataBytes: 2097152, completeWireBytes: reply.bytes, requestMetadataBytes: 4096, descriptorWireBytes: source.bytes, actualStdoutMeasured: true, reportSha256: hashFile(report.reportPath), testExecution: 'NOT_RUN_STORED_DTO_FIXTURE' };
  } finally { await client.close(); }
} });
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-wire-boundary', 'COMPLETE_WIRE_AND_METADATA_BOUNDARIES', cases, [process.argv[1]!, contractPath, fixturePath, report.reportPath, ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => [transcript]);
