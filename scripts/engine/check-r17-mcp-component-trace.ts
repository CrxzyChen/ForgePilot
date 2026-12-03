import assert from 'node:assert/strict';
import { Ajv } from 'ajv';
import { build } from 'esbuild';
import { MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA, parseMcpRuntimeTraceRequest } from '../../studio/server/mcp-runtime-trace.ts';
import { runEngineGate } from './evidence.ts';

const validate = new Ajv({ strict: true }).compile(MCP_RUNTIME_TRACE_COMPONENTS_SCHEMA);
const key = { object: 'fixture:object', component: 'fixture:component' };
const cases = [
  { id: 'status-default-and-empty-selection', run() {
    assert.deepEqual(parseMcpRuntimeTraceRequest({}), { input: {}, query: {} });
    assert.deepEqual(parseMcpRuntimeTraceRequest({ components: [] }), { input: { components: [] }, query: {} });
    assert(validate([])); return { statusOnlyPreserved: true };
  } },
  { id: 'exact256-stable-ids-and-owned-copy', run() {
    const components = Array.from({ length: 256 }, (_, i) => ({ ...key, object: `fixture:${i}` }));
    assert(validate(components)); const parsed = parseMcpRuntimeTraceRequest({ components });
    assert.deepEqual(parsed.input.components, components); components[0]!.object = 'fixture:changed';
    assert.equal(parsed.input.components![0]!.object, 'fixture:0');
    const maximum = [{ object: 'a:' + 'b'.repeat(254), component: 'c:d' }];
    assert(validate(maximum)); assert.deepEqual(parseMcpRuntimeTraceRequest({ components: maximum }).input.components, maximum);
    return { acceptedKeys: 256, maxIdCharacters: 256, sourceMutationIsolated: true };
  } },
  { id: 'schema-and-native-validator-reject-same-invalid-selection', run() {
    const invalid = [null, {}, 'all', Array.from({ length: 257 }, () => key), [null], [{ object: 'pointer', component: 'c:d' }],
      [{ ...key, index: 0 }], [{ object: 'a:' + 'b'.repeat(255), component: 'c:d' }], [{ object: 'a:b', component: 'c:非法' }]];
    for (const components of invalid) { assert(!validate(components)); assert.throws(() => parseMcpRuntimeTraceRequest({ components }), { code: 'NATIVE_OBSERVATION_INPUT' }); }
    return { invalidCases: invalid.length, noNativeDispatch: true };
  } },
  { id: 'projection-arguments-separated-from-native-command', run() {
    const query = { section: 'summary', offset: 0, limit: 20, expectedTraceId: 'trace:frozen' };
    assert.deepEqual(parseMcpRuntimeTraceRequest({ components: [key], ...query }), { input: { components: [key] }, query });
    assert.deepEqual(parseMcpRuntimeTraceRequest(query), { input: {}, query });
    return { projectionFields: Object.keys(query), noProjectionFieldsSentToNative: true };
  } },
];
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-mcp-component-trace', 'SHARED_MCP_TRACE_SELECTION_AND_SCHEMA', cases,
  ['docs/design/R17-MCP-COMPONENT-TRACE-v1.json', 'node_modules/ajv/package.json', ...Object.keys(deps.metafile!.inputs)]);
