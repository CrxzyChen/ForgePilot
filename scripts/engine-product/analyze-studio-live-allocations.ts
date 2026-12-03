import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const receiptPath = resolve(process.argv[2]!);
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.status, 'PASS');
assert.equal(receipt.identity, 'engine-memory-attribution/1');
assert.equal(receipt.scope, 'ALLOCATION_ATTRIBUTION_DIAGNOSTIC_NOT_QUALIFICATION');
assert.deepEqual(receipt.changedInputs, []);
assert.deepEqual(receipt.skips, []);
for (const [path, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes }))
  assert.equal(hashFile(path), hash, path);
const root = dirname(resolve(receipt.cases[0].details.receipt));
const appRoot = resolve(root, 'app');
const inputs = new Set([resolve(process.argv[1]!), receiptPath, resolve('package-lock.json')]);
const mapperRoot = dirname(require.resolve('source-map-js'));
for (const entry of readdirSync(mapperRoot, { recursive: true, withFileTypes: true }))
  if (entry.isFile()) inputs.add(resolve(entry.parentPath, entry.name));
function read(name: string) {
  const path = resolve(root, name + '.json'); inputs.add(path);
  return JSON.parse(readFileSync(path, 'utf8'));
}
assert.deepEqual(read('diagnostic-start').sampling, {
  samplingInterval: 65536, stackDepth: 32,
  includeObjectsCollectedByMajorGC: false, includeObjectsCollectedByMinorGC: false,
});
const seal = read('diagnostic-trace-result');
assert.equal(seal.status, 'SEALED'); assert.equal(seal.forcedGc, false);
assert(!seal.result.dataLossOccurred);
assert.equal(read('workbench-result').cycles, 39);
type Frame = { url: string; functionName: string; lineNumber: number; columnNumber: number };
type HeapNode = { id: number; selfSize: number; callFrame: Frame; children: HeapNode[] };
type Sample = { size: number; nodeId: number; ordinal: number };
const maps = new Map<string, InstanceType<typeof SourceMapConsumer>>();
function location(frame: Frame) {
  const generated = { url: frame.url, line: frame.lineNumber + 1, column: frame.columnNumber, function: frame.functionName };
  if (!frame.url || frame.lineNumber < 0 || frame.columnNumber < 0)
    return { generated, source: null, mapping: 'NO_SOURCE_LOCATION' };
  const bundle = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url;
  if (!bundle.toLowerCase().startsWith((resolve(appRoot, 'dist/electron') + sep).toLowerCase()))
    return { generated, source: null, mapping: 'OUTSIDE_APP_BUNDLE' };
  const path = bundle + '.map';
  if (!existsSync(path)) return { generated, source: null, mapping: 'NO_SOURCE_MAP' };
  inputs.add(bundle); inputs.add(path);
  let consumer = maps.get(path);
  if (!consumer) { consumer = new SourceMapConsumer(JSON.parse(readFileSync(path, 'utf8'))); maps.set(path, consumer); }
  const mapped = consumer.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (!mapped.source) return { generated, source: null, mapping: 'UNMAPPED_POSITION' };
  const source = resolve(dirname(path), mapped.source);
  const present = existsSync(source);
  if (present) {
    inputs.add(source);
    assert.equal(readFileSync(source, 'utf8'), consumer.sourceContentFor(mapped.source), source);
  }
  return { generated, source: { path: source, line: mapped.line, column: mapped.column, name: mapped.name },
    mapping: present ? 'EXACT_SOURCE_CONTENT' : 'SOURCE_FILE_UNAVAILABLE' };
}
const summaries = [];
for (const role of ['main', 'renderer']) for (const cycle of [8, 18, 28, 38]) {
  const capture = read(`diagnostic-${role}-profile-${cycle}`);
  assert.equal(capture.cycle, cycle); assert(capture.completed >= capture.started);
  const profile = capture.reply.profile as { head: HeapNode; samples: Sample[] };
  const nodes = new Set<number>();
  const rows: Array<{ id: number; estimatedSelfBytes: number; location: ReturnType<typeof location>; parents: ReturnType<typeof location>[] }> = [];
  const bySource = new Map<string, number>();
  let selfBytes = 0, sampleBytes = 0;
  function visit(node: HeapNode, parents: Frame[]) {
    assert(!nodes.has(node.id)); nodes.add(node.id); assert(node.selfSize >= 0);
    selfBytes += node.selfSize;
    if (node.selfSize) {
      const at = location(node.callFrame);
      const source = at.source?.path ?? (node.callFrame.url || '(anonymous/native/evaluated)');
      bySource.set(source, (bySource.get(source) ?? 0) + node.selfSize);
      rows.push({ id: node.id, estimatedSelfBytes: node.selfSize, location: at, parents: parents.slice(-8).map(location) });
    }
    for (const child of node.children) visit(child, [...parents, node.callFrame]);
  }
  visit(profile.head, []);
  const ordinals = new Set<number>();
  for (const sample of profile.samples) {
    assert(nodes.has(sample.nodeId)); assert(!ordinals.has(sample.ordinal)); assert(sample.size > 0);
    ordinals.add(sample.ordinal); sampleBytes += sample.size;
  }
  assert(profile.samples.length > 0);
  rows.sort((a, b) => b.estimatedSelfBytes - a.estimatedSelfBytes);
  summaries.push({ role, cycle, treeNodes: nodes.size, samples: profile.samples.length,
    estimatedSelfBytes: selfBytes, estimatedSampleBytes: sampleBytes,
    bySource: [...bySource].map(([source, estimatedBytes]) => ({ source, estimatedBytes })).sort((a, b) => b.estimatedBytes - a.estimatedBytes), callsites: rows });
}
const heaps = Array.from({ length: 39 }, (_, cycle) => {
  const row = read('diagnostic-heap-' + cycle); assert.equal(row.cycle, cycle); return row;
});
const output = resolve(root, 'live-allocation-analysis.json');
writeFileSync(output, JSON.stringify({ identity: 'engine-studio-live-allocation-analysis/1', status: 'ANALYZED',
  qualification: 'NOT_RUN', scope: 'Sample weights estimate allocations not yet collected at each boundary; unreachable objects awaiting natural GC can remain. No forced GC. Profiles are neither an exact retained census nor RSS. All sampled callsites and unmapped/native frames remain explicit. Tracing and sampling perturb this diagnostic run.',
  summaries, heaps, hashes: Object.fromEntries([...inputs].map(path => [path, hashFile(path)])) }, null, 2));
console.log(JSON.stringify({ output, summaries: summaries.map(row => ({ role: row.role, cycle: row.cycle,
  estimatedMiB: row.estimatedSelfBytes / 1048576, topSources: row.bySource.slice(0, 6) })) }));
