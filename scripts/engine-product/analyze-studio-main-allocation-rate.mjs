import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const require = createRequire(import.meta.url), { SourceMapConsumer } = require('source-map-js');
const receiptPath = resolve(process.argv[2]), read = p => JSON.parse(readFileSync(p, 'utf8')), receipt = read(receiptPath);
assert.equal(receipt.status, 'PASS'); assert.equal(receipt.scope, 'ALLOCATION_RATE_DIAGNOSTIC_NOT_QUALIFICATION');
for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(receipt[key], []);
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(p), h, p);
const root = dirname(receipt.cases[0].details.receipt), method = read(resolve(root, 'specialization.json')), appRoot = method.appRoot;
const capture = read(resolve(root, 'main-allocation-profile.json')), profile = capture.reply.profile;
assert.equal(read(resolve(root, 'workbench-result.json')).cycles, 3);
assert.deepEqual(capture.sampling, { samplingInterval: 32768, stackDepth: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
assert.equal(capture.forcedGc, false); assert(capture.completed > capture.started);
const inputs = new Set([process.argv[1], receiptPath, resolve(root, 'main-allocation-profile.json'), resolve(root, 'main-allocation-start.json'), resolve(root, 'specialization.json')]);
const mapperRoot = dirname(require.resolve('source-map-js'));
for (const e of readdirSync(mapperRoot, { recursive: true, withFileTypes: true })) if (e.isFile()) inputs.add(resolve(e.parentPath, e.name));
const maps = new Map();
function location(frame) {
  const generated = { url: frame.url, line: frame.lineNumber + 1, column: frame.columnNumber, function: frame.functionName };
  if (!frame.url || frame.lineNumber < 0 || frame.columnNumber < 0) return { generated, source: null, mapping: 'NO_SOURCE_LOCATION' };
  const bundle = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url;
  if (!bundle.toLowerCase().startsWith((resolve(appRoot, 'dist/electron') + sep).toLowerCase())) return { generated, source: null, mapping: 'OUTSIDE_APP_BUNDLE' };
  const path = bundle + '.map'; if (!existsSync(path)) return { generated, source: null, mapping: 'NO_SOURCE_MAP' };
  inputs.add(bundle); inputs.add(path);
  let consumer = maps.get(path);
  if (!consumer) { consumer = new SourceMapConsumer(read(path)); maps.set(path, consumer); }
  const mapped = consumer.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (!mapped.source) return { generated, source: null, mapping: 'UNMAPPED_POSITION' };
  const source = resolve(dirname(path), mapped.source), present = existsSync(source);
  if (present) { inputs.add(source); assert.equal(readFileSync(source, 'utf8'), consumer.sourceContentFor(mapped.source), source); }
  return { generated, source: { path: source, line: mapped.line, column: mapped.column, name: mapped.name }, mapping: present ? 'EXACT_SOURCE_CONTENT' : 'SOURCE_FILE_UNAVAILABLE' };
}
const nodes = new Set(), calls = [], direct = new Map(), nearestProduct = new Map();
let estimatedSelfBytes = 0, estimatedSampleBytes = 0;
function visit(node, parents) {
  assert(!nodes.has(node.id)); nodes.add(node.id); assert(node.selfSize >= 0); estimatedSelfBytes += node.selfSize;
  const at = location(node.callFrame), stack = [...parents, at];
  if (node.selfSize) {
    const key = at.source?.path ?? (node.callFrame.url || '(anonymous/native/evaluated)');
    direct.set(key, (direct.get(key) ?? 0) + node.selfSize);
    const owner = stack.findLast(frame => frame.source && frame.mapping === 'EXACT_SOURCE_CONTENT');
    const attribution = owner ? `${owner.source.path}:${owner.source.line}` : '(no mapped product ancestor)';
    nearestProduct.set(attribution, (nearestProduct.get(attribution) ?? 0) + node.selfSize);
    calls.push({ id: node.id, estimatedSelfBytes: node.selfSize, location: at, nearestMappedProductAncestor: owner ?? null, parents: parents.slice(-12) });
  }
  for (const child of node.children) visit(child, stack);
}
visit(profile.head, []);
const ordinals = new Set(), samplesWithoutTreeNode = [];
for (const sample of profile.samples) {
  assert(!ordinals.has(sample.ordinal) && sample.size > 0);
  if (!nodes.has(sample.nodeId)) samplesWithoutTreeNode.push(sample);
  ordinals.add(sample.ordinal); estimatedSampleBytes += sample.size;
}
assert(profile.samples.length > 0);
const ranked = map => [...map].map(([source, estimatedBytes]) => ({ source, estimatedBytes })).sort((a, b) => b.estimatedBytes - a.estimatedBytes);
calls.sort((a, b) => b.estimatedSelfBytes - a.estimatedSelfBytes);
const result = { identity: 'studio-main-allocation-rate-analysis/1', status: 'ANALYZED_DIAGNOSTIC', qualification: 'NOT_RUN',
  durationMs: capture.completed - capture.started, samples: profile.samples.length, estimatedSelfBytes, estimatedSampleBytes,
  startMemory: read(resolve(root, 'main-allocation-start.json')).memory, endMemory: capture.memory,
  sampleTreeCoverage: samplesWithoutTreeNode.length ? 'PARTIAL_MAPPING' : 'ALL_SAMPLE_NODES_PRESENT', samplesWithoutTreeNode,
  unassignedSampleBytes: samplesWithoutTreeNode.reduce((sum, sample) => sum + sample.size, 0),
  directSources: ranked(direct), nearestMappedProductAncestors: ranked(nearestProduct), calls,
  interpretation: 'Estimated cumulative sampled allocation traffic including collected objects. Not live retained bytes, exact total allocation, memory qualification or proof of a leak. Direct and ancestor groupings are alternate overlapping views; never sum them. Sample IDs absent from the returned head tree remain explicitly unassigned; no cause for the profiler discrepancy is inferred.',
  hashes: Object.fromEntries([...inputs].map(p => [p, hashFile(p)])) };
const output = resolve(root, 'main-allocation-rate-analysis.json'); writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, durationMs: result.durationMs, estimatedMiB: estimatedSelfBytes / 1048576,
  sampleTreeCoverage: result.sampleTreeCoverage, unassignedSampleBytes: result.unassignedSampleBytes,
  directSources: result.directSources.slice(0, 12), nearestProductAncestors: result.nearestMappedProductAncestors.slice(0, 16) }));
