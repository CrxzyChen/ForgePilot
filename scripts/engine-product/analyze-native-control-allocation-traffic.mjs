/** Inclusive allocation sampling: traffic estimates, never live/process bytes. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from '../engine/evidence.ts';

const require = createRequire(import.meta.url), { SourceMapConsumer } = require('source-map-js');
const hashes = {}, maps = new Map(), mappedFrames = new Map(), sourceChecks = new Map();
function read(path) { path = resolve(path); hashes[path] = hashFile(path); return JSON.parse(readFileSync(path, 'utf8')); }
const receiptPath = resolve(process.argv[2]), receipt = read(receiptPath);
assert.equal(receipt.identity, 'engine-native-control-allocation-traffic/1'); assert.equal(receipt.status, 'RECORDED_DIAGNOSTIC');
assert.deepEqual(receipt.errors, []); assert.deepEqual(receipt.changedInputs, []);
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(p), h, p);
const collector = read(receipt.collectors[0].path), actor = read(collector.actorReceipt.path);
assert.equal(collector.identity, 'engine-native-control-diagnostic-memory/1'); assert.equal(collector.coverage.status, 'COMPLETE_SAMPLED_WINDOW');
assert.equal(actor.status, 'PASS'); assert.equal(actor.cases.length, 4); assert(actor.cases.every(c => c.status === 'PASS'));
for (const key of ['failures', 'skips', 'changedInputs']) assert.deepEqual(actor[key], []);
function mapFrame(frame) {
  if (!frame.url || frame.lineNumber < 0) return { frame, mapping: 'NO_SOURCE_LOCATION' };
  let path; try { path = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url; } catch { return { frame, mapping: 'NON_FILE_URL' }; }
  const mapPath = path + '.map';
  if (!existsSync(mapPath)) return { frame, mapping: 'NO_SOURCE_MAP' };
  let map = maps.get(mapPath); if (!map) { hashes[path] = hashFile(path); map = new SourceMapConsumer(read(mapPath)); maps.set(mapPath, map); }
  const location = map.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (!location.source) return { frame, mapping: 'UNMAPPED_POSITION' };
  const source = resolve(dirname(mapPath), location.source), key = mapPath + '\n' + source;
  if (!sourceChecks.has(key)) {
    const exact = existsSync(source) && readFileSync(source, 'utf8') === map.sourceContentFor(location.source, true);
    if (exact) hashes[source] = hashFile(source);
    sourceChecks.set(key, exact);
  }
  const exact = sourceChecks.get(key);
  return { frame, mapping: exact ? 'EXACT_SOURCE_CONTENT' : 'EMBEDDED_OR_UNAVAILABLE_SOURCE', source: { path: source, line: location.line, column: location.column } };
}
function mapped(frame) {
  const key = JSON.stringify(frame);
  if (!mappedFrames.has(key)) mappedFrames.set(key, mapFrame(frame));
  return mappedFrames.get(key);
}
function flatten(profile) {
  const sites = new Map();
  function walk(node, ancestors) {
    assert(node.selfSize >= 0); const frames = [...ancestors, node.callFrame];
    if (node.selfSize) {
      const key = JSON.stringify(frames), before = sites.get(key);
      sites.set(key, { bytes: (before?.bytes ?? 0) + node.selfSize, frames });
    }
    for (const child of node.children ?? []) walk(child, frames);
  }
  walk(profile.head, []); return sites;
}
function ranked(sites) {
  return [...sites.values()].sort((a, b) => b.bytes - a.bytes).map(s => ({ estimatedBytes: s.bytes,
    stack: s.frames.map(mapped), nearestApplicationFrame: [...s.frames].reverse().find(f => f.url.replaceAll('\\', '/').includes('/engine-mcp/')) ?? null }));
}
function difference(before, after) {
  const changes = new Map();
  for (const [key, site] of after) changes.set(key, { ...site, bytes: site.bytes - (before.get(key)?.bytes ?? 0) });
  for (const [key, site] of before) if (!after.has(key)) changes.set(key, { ...site, bytes: -site.bytes });
  const negative = [...changes.values()].filter(s => s.bytes < 0);
  return { cumulativeMonotonic: negative.length === 0, negativeSites: ranked(new Map([...changes].filter(([, v]) => v.bytes < 0))),
    estimatedBytes: [...changes.values()].reduce((n, s) => n + s.bytes, 0), sites: ranked(changes).filter(s => s.estimatedBytes !== 0) };
}
const owners = [];
for (const report of receipt.diagnostics) {
  assert.equal(report.status, 'RECORDED_DIAGNOSTIC'); assert.equal(report.profiles.length, 9);
  const snapshots = report.profiles.map(p => { const r = read(p.path); return { label: p.label, sites: flatten(r.profile), path: p.path }; });
  const groups = [];
  for (const direction of ['forward', 'restore']) {
    const group = snapshots.filter(s => s.label.direction === direction);
    assert.deepEqual(group.map(s => [s.label.boundary, s.label.block]), [['begin', 0], ['end', 0], ['end', 1], ['end', 2]]);
    for (let i = 0; i < 3; i++) groups.push({ direction, block: i, from: group[i].path, to: group[i+1].path, ...difference(group[i].sites, group[i+1].sites) });
  }
  owners.push({ pid: report.pid, threadId: report.threadId, isMainThread: report.isMainThread, groups,
    final: { estimatedBytes: [...snapshots.at(-1).sites.values()].reduce((n, s) => n + s.bytes, 0), sites: ranked(snapshots.at(-1).sites) } });
}
assert.equal(owners.length, 2); assert.equal(new Set(owners.map(o => o.pid)).size, 1);
hashes[resolve(process.argv[1])] = hashFile(process.argv[1]); hashes[require.resolve('source-map-js')] = hashFile(require.resolve('source-map-js'));
const result = { identity: 'native-control-allocation-traffic-analysis/1', status: 'ANALYZED_DIAGNOSTIC', qualification: 'NOT_RUN', formalAdmission: false,
  nativeCoverage: collector.coverage, originalFunctionalCases: 4, owners, hashes,
  limitations: ['Inclusive sampling estimates cumulative JavaScript allocation traffic, including subsequently collected objects; it is not retained/native/Windows private-commit memory.',
    'Boundary profiles can lag actual actor boundaries. Non-monotonic stack differences are preserved and cannot establish traffic totals.',
    'Observer allocations and unmapped/native call paths remain explicit. No diagnostic value replaces the original failed unprofiled numeric result.'] };
const output = join(dirname(receiptPath), 'traffic-analysis.json'); writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, status: result.status, owners: owners.map(o => ({ threadId: o.threadId, isMainThread: o.isMainThread,
  groups: o.groups.map(g => ({ direction: g.direction, block: g.block, cumulativeMonotonic: g.cumulativeMonotonic, estimatedBytes: g.estimatedBytes, sites: g.sites.slice(0, 4) })), finalEstimatedBytes: o.final.estimatedBytes, finalSites: o.final.sites.slice(0, 5) })) }));
