import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { summarizeTest } from '../../studio/server/mcp-result-projections.ts';
import { runEngineGate, type EngineCase } from './evidence.ts';

const maxBytes = 2 * 1024 * 1024;
const identity = { testRunId: 'test-run:' + '1'.repeat(24), path: 'tests/boundary.test.json', message: 'Test failed.', reportSha256: '2'.repeat(64), detailTool: { name: 'test.result', arguments: { id: 'test-run:' + '1'.repeat(24) } } };
const counts = { snapshots: 0, timeline: 0, systemTrace: 0, audioEvents: 0, physicsEvents: 0 };
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const result = (message: string) => ({ status: 'failed', tick: 0, seed: 1701, activeScene: 'scenes/main.game.json', stateHash: null, diagnostics: [{ code: 'SDK_SYSTEM_FAILED', severity: 'error', message, file: 'scripts/neutral.ts', systemId: 'system:neutral', tick: 0 }] });
// Independent serialization oracle: the original public summary fields/order.
const expected = (data: ReturnType<typeof result>) => ({ passed: false, ...data, counts, ...identity });
const cases: EngineCase[] = ['ASCII', 'UTF8-and-escapes'].map(id => ({ id, run() {
  const prefix = id === 'ASCII' ? '' : '中文😀"\\\n\u0000\ud800';
  const padding = maxBytes - bytes(expected(result(prefix)));
  const data = result(prefix + 'x'.repeat(padding));
  const exact = summarizeTest(data, identity);
  assert.equal(bytes(expected(data)), maxBytes);
  assert.equal(JSON.stringify(exact), JSON.stringify(expected(data)));
  assert.equal(bytes(exact), maxBytes);
  const over = result(data.diagnostics[0]!.message + 'x');
  assert.equal(bytes(expected(over)), maxBytes + 1);
  const reduced = summarizeTest(over, identity);
  assert.equal(JSON.stringify(reduced), JSON.stringify({ ...expected(over), diagnostics: [], diagnosticsStatus: 'OMITTED_OVER_BUDGET', diagnosticsCount: 1 }));
  assert(bytes(reduced) <= maxBytes); assert.equal(over.diagnostics[0]!.message.length, data.diagnostics[0]!.message.length + 1);
  return { exactBytes: bytes(exact), rejectedFullBytes: bytes(expected(over)), reducedBytes: bytes(reduced), originalEvidenceUnchanged: true };
} }));
cases.push({ id: 'metadata-overflow-remains-rejected', run() {
  for (const field of ['path', 'message', 'testRunId'] as const) assert.throws(() => summarizeTest(result('x'.repeat(maxBytes)), { ...identity, [field]: 'x'.repeat(maxBytes) }), { code: 'TEST_RESULT_RESPONSE_LIMIT' });
  return { independentMetadataFields: 3, noOversizedFallback: true };
} });
cases.push({ id: 'verdict-and-invalid-data-preserved', run() {
  assert.equal(summarizeTest({ status: 'completed', diagnostics: [{ severity: 'error', message: 'x'.repeat(maxBytes) }] }, identity).passed, false);
  assert.equal(summarizeTest({ status: 'completed', diagnostics: [{ severity: 'warning', message: 'x'.repeat(maxBytes) }] }, identity).passed, true);
  assert.equal(summarizeTest({}, identity).passed, false);
  assert.throws(() => summarizeTest({ diagnostics: [new Date()] }, identity), { code: 'TEST_RESULT_RESPONSE_INVALID' });
  return { inconsistentCompletedWithErrorRejected: true, warningsDoNotInventFailure: true, unknownNotPassed: true, nonJsonRejected: true };
} });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-test-run-return-boundary', 'JSON_ORACLE_AND_COMPLETE_IDENTITY_BOUNDARIES', cases, [process.argv[1]!, 'docs/design/R17-TEST-RUN-RETURN-CONTRACT-v1.json', ...Object.keys(deps.metafile!.inputs)]);
