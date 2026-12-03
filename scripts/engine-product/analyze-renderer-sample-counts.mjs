/** Counts are independent of malformed profiler time deltas; never repair them. */
import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from '../engine/evidence.ts';
const require = createRequire(import.meta.url), { SourceMapConsumer } = require('source-map-js');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const receipt = resolve(process.argv[2]), gate = read(receipt);
assert.equal(gate.status, 'PASS'); assert.deepEqual(gate.failures, []); assert.deepEqual(gate.skips, []); assert.deepEqual(gate.changedInputs, []);
const bindings = {[receipt]: hashFile(receipt), [import.meta.filename]: hashFile(import.meta.filename), [require.resolve('source-map-js')]: hashFile(require.resolve('source-map-js'))};
for (const [path, hash] of Object.entries({...gate.hashes, ...gate.artifactHashes})) { assert.equal(hashFile(path), hash, path); bindings[path] = hash; }
const profilePath = gate.cases[0].details.cpu.path, profile = read(profilePath), nodes = new Map(), parents = new Map(), maps = new Map();
assert.equal(hashFile(profilePath), gate.cases[0].details.cpu.sha256);
assert.equal(profile.samples.length, profile.timeDeltas.length);
for (const node of profile.nodes) {
  assert(!nodes.has(node.id)); const frame = node.callFrame; let mapped = null;
  const bundle = frame.url?.startsWith('file:') ? fileURLToPath(frame.url) : frame.url && isAbsolute(frame.url) ? frame.url : null;
  if (bundle && frame.lineNumber >= 0 && frame.columnNumber >= 0 && existsSync(bundle + '.map')) {
    const path = resolve(bundle + '.map'), expected = gate.hashes[path] ?? gate.artifactHashes[path];
    assert(expected); assert.equal(hashFile(path), expected);
    let map = maps.get(path); if (!map) { map = new SourceMapConsumer(read(path)); maps.set(path, map); }
    mapped = map.originalPositionFor({line: frame.lineNumber + 1, column: frame.columnNumber});
  }
  nodes.set(node.id, {id: node.id, frame, mapped, samples: 0});
  for (const child of node.children ?? []) { assert(!parents.has(child)); parents.set(child, node.id); }
}
const owners = new Map(), invalidTimeDeltas = [];
for (let i = 0; i < profile.samples.length; i++) {
  const node = nodes.get(profile.samples[i]), delta = profile.timeDeltas[i]; assert(node);
  if (!Number.isFinite(delta) || delta < 0) invalidTimeDeltas.push({index: i, node: node.id, delta});
  node.samples++;
  const chain = [], seen = new Set();
  for (let row = node; row; row = nodes.get(parents.get(row.id))) { assert(!seen.has(row.id)); seen.add(row.id); chain.push(row); }
  const owner = ['(idle)', '(program)', '(garbage collector)'].includes(node.frame.functionName) ? node.frame.functionName :
    chain.find(row => row.mapped?.source?.replaceAll('\\', '/').includes('/studio/'))?.mapped.source ?? node.frame.url ?? '(generated/native)';
  owners.set(owner || '(generated/native)', (owners.get(owner || '(generated/native)') ?? 0) + 1);
}
const result = {identity: 'n08-renderer-sample-counts/1', status: invalidTimeDeltas.length ? 'COUNT_ONLY_INVALID_TIME_DELTAS' : 'COUNT_ONLY', qualification: 'NOT_RUN',
  receipt, profilePath, samples: profile.samples.length, invalidTimeDeltas, timeAttribution: 'NOT_COMPUTED',
  owners: [...owners].map(([source, samples]) => ({source, samples})).sort((a, b) => b.samples - a.samples),
  nodes: [...nodes.values()].sort((a, b) => b.samples - a.samples), bindings,
  limitation: 'Unweighted sample counts only; irregular timing and profiling overhead prevent interpreting these as CPU time percentages or exact function/line costs. Original time deltas are neither clipped, dropped nor reordered; the failed weighted analyzer remains unchanged.'};
const path = resolve(dirname(profilePath), 'renderer-sample-counts.json');
writeFileSync(path, JSON.stringify(result, null, 2), {flag: 'wx'});
console.log(JSON.stringify({path, status: result.status, invalidTimeDeltas, owners: result.owners.slice(0, 8), hot: result.nodes.slice(0, 10)}));
