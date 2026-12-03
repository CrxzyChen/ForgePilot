import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join, basename } from 'node:path';
import { createRequire } from 'node:module';
import { hashFile } from './evidence.ts';

// Offline verification only: captured Debugger sources are data, never executed.
const receiptPath = process.argv[2];
assert(receiptPath, 'Pass the completed current anonymous allocation receipt');
const hashes: Record<string, string> = {};
function read(path: string) { hashes[path] = hashFile(path); return readFileSync(path, 'utf8'); }
function json(path: string) { return JSON.parse(read(path)); }
const receipt = json(receiptPath);
assert.equal(receipt.status, 'PASS');
assert.deepEqual(receipt.failures, []); assert.deepEqual(receipt.skips, []); assert.deepEqual(receipt.changedInputs, []);
for (const map of [receipt.hashes, receipt.artifactHashes]) {
  for (const [path, sha] of Object.entries(map)) { read(path); assert.equal(hashes[path], sha, path); }
}
const root = receipt.cases[0].details.output as string;
const appRoot = receipt.cases[0].details.appRoot as string;
type Node = { id: number; selfSize: number; callFrame: { scriptId: string; url: string; functionName: string; lineNumber: number; columnNumber: number }; children: Node[] };
type Source = { scriptId: string; status: string; file: string; bytes: number; sha256: string; metadata: { scriptId: string } };
const summaries = [];
const sourceTables = new Map<string, Map<string, { row: Source; source: string }>>();
const profileTables = new Map<string, Node[]>();
for (const role of ['renderer', 'main']) {
  const capture = json(join(root, role === 'renderer' ? 'renderer-allocations-5.json' : 'main-allocations.json'));
  const nodes: Node[] = [];
  function walk(node: Node) { nodes.push(node); for (const child of node.children) walk(child); }
  walk(capture.reply.profile.head);
  assert.equal(new Set(nodes.map(n => n.id)).size, nodes.length);
  const ids = new Set(nodes.map(n => n.callFrame.scriptId).filter(id => id && id !== '0'));
  const manifest = json(join(root, role + '-script-sources.json'));
  assert.equal(manifest.role, role); assert.equal(manifest.requested, ids.size);
  assert.deepEqual(manifest.limits, { scripts: 512, bytes: 67108864 });
  assert.deepEqual(new Set(manifest.rows.map((r: Source) => r.scriptId)), ids);
  assert.equal(manifest.rows.length, ids.size);
  const sources = new Map<string, { row: Source; source: string }>();
  let bytes = 0;
  for (const row of manifest.rows as Source[]) {
    assert.equal(row.status, 'CAPTURED'); assert.equal(row.metadata.scriptId, row.scriptId);
    assert.equal(basename(row.file), row.file); assert(row.file.startsWith(role + '-script-'));
    const path = join(root, row.file), source = read(path);
    assert.equal(hashes[path], row.sha256); assert.equal(Buffer.byteLength(source), row.bytes);
    bytes += row.bytes; sources.set(row.scriptId, { row, source });
  }
  assert.equal(bytes, manifest.totalBytes); assert(bytes <= manifest.limits.bytes); assert(ids.size <= manifest.limits.scripts);
  const byScript = [...sources].map(([id, { row }]) => ({ scriptId: id, file: row.file,
    estimatedSelfBytes: nodes.filter(n => n.callFrame.scriptId === id).reduce((sum, n) => sum + n.selfSize, 0) })).sort((a, b) => b.estimatedSelfBytes - a.estimatedSelfBytes);
  const pseudoBytes = nodes.filter(n => !n.callFrame.scriptId || n.callFrame.scriptId === '0').reduce((s, n) => s + n.selfSize, 0);
  const total = nodes.reduce((s, n) => s + n.selfSize, 0);
  assert.equal(byScript.reduce((s, n) => s + n.estimatedSelfBytes, pseudoBytes), total);
  summaries.push({ role, scripts: ids.size, capturedBytes: bytes, estimatedSelfBytes: total, pseudoFrameBytes: pseudoBytes, byScript });
  sourceTables.set(role, sources); profileTables.set(role, nodes);
}

const preloadPath = join(appRoot, 'dist/electron/preload/preload.cjs');
const preload = read(preloadPath), mapPath = preloadPath + '.map';
const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const packageRoot = dirname(require.resolve('source-map-js'));
for (const entry of readdirSync(packageRoot, { recursive: true, withFileTypes: true })) if (entry.isFile()) read(join(entry.parentPath, entry.name));
read('package-lock.json');
const consumer = new SourceMapConsumer(json(mapPath));
const matches = [];
for (const [id, { source }] of sourceTables.get('renderer')!) {
  if (!source.startsWith('(function ') || !source.endsWith(')')) continue;
  const body = source.slice(1, -1), at = preload.indexOf(body);
  if (at < 0) continue;
  assert.equal(preload.indexOf(body, at + 1), -1, 'Serialized function must be unique');
  for (const node of profileTables.get('renderer')!.filter(n => n.callFrame.scriptId === id && n.selfSize > 0)) {
    const frame = node.callFrame;
    const sourceLines = source.split('\n');
    const offset = sourceLines.slice(0, frame.lineNumber).reduce((n, line) => n + line.length + 1, 0) + frame.columnNumber;
    assert(offset > 0 && offset < source.length - 1);
    const prefix = preload.slice(0, at + offset - 1), lines = prefix.split('\n');
    const mapped = consumer.originalPositionFor({ line: lines.length, column: lines[lines.length - 1]!.length });
    assert(mapped.source);
    const path = resolve(dirname(mapPath), mapped.source);
    assert.equal(read(path), consumer.sourceContentFor(mapped.source));
    matches.push({ id: node.id, estimatedSelfBytes: node.selfSize, frame, source: { path, line: mapped.line, column: mapped.column }, uniqueBundleOffset: at });
  }
}
assert(matches.length > 0);
assert(matches.every(m => m.source.path === resolve('studio/electron/full-state-relay.ts')));
const historicalPath = 'artifacts/engine-functional/r16-full-state-relay-script-attribution/run-gZ5d7H/anonymous-script-attribution.json';
const historical = json(historicalPath);
assert.equal(historical.status, 'PASS');
const base = resolve('artifacts/engine-functional/r16-current-anonymous-allocation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'source-audit-'));
read(process.argv[1]!);
const result = { identity: 'r16-current-script-sources/1', status: 'PASS', qualification: 'NOT_RUN',
  cases: [
    { id: 'complete-profile-source-id-and-byte-hash-coverage', status: 'PASS', details: summaries },
    { id: 'byte-exact-serialized-function-and-current-source-map', status: 'PASS', details: matches },
    { id: 'historical-attribution-not-a-new-discovery', status: 'PASS', details: { historicalPath, historicalEstimatedBytes: historical.byteExactSerializedFunctionBytes } },
  ],
  limits: 'Cumulative sampled allocations including MessageEvent materialization; not retained memory or a partition of native deserialization versus JS. Existing callback identity evidence is unchanged. No additional bridge copy inferred. Native pseudo-frames remain unresolved. Current original long RSS failure remains authoritative.',
  hashes,
};
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output: join(out, 'result.json'), status: result.status, roles: summaries.map(s => ({ role: s.role, scripts: s.scripts, capturedBytes: s.capturedBytes })), matches }));
