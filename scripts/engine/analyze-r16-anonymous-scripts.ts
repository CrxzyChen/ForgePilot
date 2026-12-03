import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { hashFile } from './evidence.ts';

const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const receiptPath = process.argv[2]!;
const gate = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(gate.status, 'PASS');
assert.deepEqual(gate.changedInputs, []);
assert.deepEqual(gate.failures, []); assert.deepEqual(gate.skips, []);
const inputs = new Set<string>([process.argv[1]!, receiptPath, require.resolve('source-map-js')]);
for (const file of readdirSync(dirname(require.resolve('source-map-js')), { recursive: true, withFileTypes: true }))
  if (file.isFile()) inputs.add(resolve(file.parentPath, file.name));
for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) {
  assert.equal(hashFile(p), h, p); inputs.add(p);
}
const root = gate.cases[0].details.output as string;
const read = (name: string) => { const p = resolve(root, name); inputs.add(p); return JSON.parse(readFileSync(p, 'utf8')); };
const captured = read('anonymous-script-sources.json');
assert.equal(captured.afterBothSamplersStopped, true);
assert(captured.completedAt >= captured.capturedAt);
assert(captured.capturedAt >= read('main-allocations.json').completed);
const profile = read('renderer-allocations-5.json').reply.profile;
const preloadPath = resolve(gate.cases[0].details.appRoot, 'dist/electron/preload/preload.cjs');
const mapPath = preloadPath + '.map'; inputs.add(preloadPath); inputs.add(mapPath);
const bundle = readFileSync(preloadPath, 'utf8');
const map = new SourceMapConsumer(JSON.parse(readFileSync(mapPath, 'utf8')));
type Frame = { url: string; scriptId: string; functionName: string; lineNumber: number; columnNumber: number };
type ProfileNode = { id: number; selfSize: number; callFrame: Frame; children: ProfileNode[] };
type CapturedScript = { scriptId: string; scriptSource: string };
type BoundSource = { path: string; line: number | null; column: number | null; uniqueBundleOffset: number; method: string };
type Row = { id: number; estimatedBytes: number; frame: Frame; source: BoundSource | null };
const sources = new Map<string, CapturedScript>();
for (const script of captured.sources) {
  assert(!sources.has(script.scriptId));
  assert.equal(script.metadata.scriptId, script.scriptId);
  assert.equal(script.metadata.length, script.scriptSource.length);
  assert.equal(script.metadata.url, '');
  assert.equal(script.metadata.isLiveEdit, false);
  assert.equal(script.metadata.executionContextAuxData.isDefault, true);
  sources.set(script.scriptId, script);
}
const seen = new Set<number>(), referenced = new Set<string>(), rows: Row[] = [];
let total = 0, boundBytes = 0, nativeBytes = 0;
function visit(node: ProfileNode) {
  assert(!seen.has(node.id) && node.selfSize >= 0); seen.add(node.id); total += node.selfSize;
  const frame = node.callFrame;
  if (!frame.url && Number(frame.scriptId) > 0) {
    referenced.add(frame.scriptId);
    const script = sources.get(frame.scriptId); assert(script, frame.scriptId);
    const lines = script.scriptSource.split('\n');
    assert(frame.lineNumber >= 0 && frame.lineNumber < lines.length);
    assert(frame.columnNumber >= 0 && frame.columnNumber <= lines[frame.lineNumber].length);
    let source: BoundSource | null = null;
    // Electron serializes executeInMainWorld as one parenthesized function.
    // Accept only a byte-exact, unique function occurrence in the bound bundle.
    if (script.scriptSource.startsWith('(function ') && script.scriptSource.endsWith(')')) {
      const body = script.scriptSource.slice(1, -1), index = bundle.indexOf(body);
      if (index >= 0 && bundle.indexOf(body, index + 1) === -1) {
        const local = lines.slice(0, frame.lineNumber).reduce((n: number, l: string) => n + l.length + 1, 0) + frame.columnNumber - 1;
        const before = bundle.slice(0, index + local), generatedLine = before.split('\n').length;
        const generatedColumn = before.length - (before.lastIndexOf('\n') + 1);
        const mapped = map.originalPositionFor({ line: generatedLine, column: generatedColumn });
        assert(mapped.source);
        const path = resolve(dirname(mapPath), mapped.source); inputs.add(path);
        assert.equal(readFileSync(path, 'utf8'), map.sourceContentFor(mapped.source));
        source = { path, line: mapped.line, column: mapped.column, uniqueBundleOffset: index, method: 'BYTE_EXACT_SERIALIZED_FUNCTION_AND_BOUND_SOURCE_MAP' };
        boundBytes += node.selfSize;
      }
    }
    if (node.selfSize) rows.push({ id: node.id, estimatedBytes: node.selfSize, frame, source });
  } else if (!frame.url) nativeBytes += node.selfSize;
  for (const child of node.children) visit(child);
}
visit(profile.head);
assert.deepEqual([...referenced].sort(), [...sources.keys()].sort());
assert(rows.some(r => r.source?.path.endsWith('full-state-relay.ts') && r.frame.functionName.endsWith('.onmessage')));
const relayRows = rows.filter(r => r.source?.path.endsWith('full-state-relay.ts'));
const result = { status: 'PASS', qualification: 'NOT_RUN', receipt: receiptPath, anonymousScripts: sources.size,
  rendererEstimatedBytes: total, byteExactSerializedFunctionBytes: boundBytes, nativePseudoFrameBytes: nativeBytes,
  relayRows, rows, hashes: Object.fromEntries([...inputs].map(p => [p, hashFile(p)])),
  limits: 'Same-parent script-ID/source attribution, not a leak or RSS cause. Includes MessageEvent data materialization and receiver work; sampling does not partition native deserialization from JS statements. Other anonymous sources and native pseudo-frames remain explicit.' };
const output = resolve(root, 'anonymous-script-attribution.json'); writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, status: result.status, anonymousScripts: sources.size, rendererEstimatedBytes: total, byteExactSerializedFunctionBytes: boundBytes, nativePseudoFrameBytes: nativeBytes, relayRows }));
