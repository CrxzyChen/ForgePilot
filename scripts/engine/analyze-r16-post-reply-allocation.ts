import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashFile } from './evidence.ts';

const require = createRequire(import.meta.url);
const { SourceMapConsumer } = require('source-map-js');
const receiptPath = process.argv[2]!;
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes }))
  assert.equal(hashFile(path), hash, path);
const { output: out, appRoot } = receipt.cases[0].details;
const inputs = new Set([process.argv[1]!, receiptPath, 'package-lock.json', require.resolve('source-map-js')]);
const read = (name: string) => { const p = join(out, name + '.json'); inputs.add(p); return JSON.parse(readFileSync(p, 'utf8')); };
const start = read('allocation-start');
assert.deepEqual(start.sampling, { samplingInterval: 65536, stackDepth: 32,
  includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
const profiles = [];
const capturedByRole = [];
for (const role of ['main', 'renderer']) {
const captured = read(role+'-script-sources');
capturedByRole.push({role,requested:captured.requested,rows:captured.rows});
const scripts = new Map<string, { file?: string; status: string; metadata: { url?: string } | null }>();
for (const row of captured.rows) {
  assert(!scripts.has(row.scriptId)); scripts.set(row.scriptId, row);
  if (row.status === 'CAPTURED') {
    const p = join(out, row.file); inputs.add(p);
    assert.equal(hashFile(p), row.sha256); assert.equal(readFileSync(p).byteLength, row.bytes);
  }
}
type Frame = { url: string; functionName: string; lineNumber: number; columnNumber: number; scriptId: string };
type Node = { id: number; selfSize: number; callFrame: Frame; children: Node[] };
const maps = new Map<string, InstanceType<typeof SourceMapConsumer>>();
function location(frame: Frame) {
  const script = scripts.get(frame.scriptId);
  const result = { generated: frame, capturedSource: script?.status === 'CAPTURED' ? join(out, script.file!) : null,
    source: null as null | { path: string; line: number; column: number; name: string | null } };
  if (!frame.url || frame.lineNumber < 0 || frame.columnNumber < 0) return result;
  const bundle = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url;
  if (!resolve(bundle).toLowerCase().startsWith(resolve(appRoot, 'dist/electron').toLowerCase() + '\\')) return result;
  const path = bundle + '.map'; if (!existsSync(path)) return result;
  inputs.add(bundle); inputs.add(path);
  let map = maps.get(path);
  if (!map) { map = new SourceMapConsumer(JSON.parse(readFileSync(path, 'utf8'))); maps.set(path, map); }
  const mapped = map.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (mapped.source) {
    const source = resolve(dirname(path), mapped.source); inputs.add(source);
    assert.equal(readFileSync(source, 'utf8'), map.sourceContentFor(mapped.source), source);
    result.source = { path: source, line: mapped.line, column: mapped.column, name: mapped.name };
  }
  return result;
}
let previousOrdinal = 0;
for (const cycle of [5]) {
  const capture = read(role+'-allocations-' + cycle), raw = capture.reply.profile;
  assert(capture.completed >= capture.started && capture.started >= start.samplingStarted);
  const nodes = new Map<number, Node>();
  const rows: Array<{ id: number; bytes: number; location: ReturnType<typeof location>; parents: ReturnType<typeof location>[] }> = [];
  const bySource = new Map<string, number>(), windowBySource = new Map<string, number>();
  const key = (n: Node) => location(n.callFrame).source?.path ?? n.callFrame.url ?? '';
  function visit(node: Node, parents: Frame[]) {
    assert(!nodes.has(node.id)); nodes.set(node.id, node); assert(node.selfSize >= 0);
    const source = key(node) || '(native/anonymous)';
    bySource.set(source, (bySource.get(source) ?? 0) + node.selfSize);
    if (node.selfSize) rows.push({ id: node.id, bytes: node.selfSize, location: location(node.callFrame), parents: parents.slice(-8).map(location) });
    for (const child of node.children) visit(child, [...parents, node.callFrame]);
  }
  visit(raw.head, []);
  const ordinals = new Set<number>(); let unknown = 0, unknownBytes = 0, windowSamples = 0, windowBytes = 0;
  for (const sample of raw.samples) {
    assert(sample.size > 0 && !ordinals.has(sample.ordinal)); ordinals.add(sample.ordinal);
    const node = nodes.get(sample.nodeId);
    if (!node) { unknown++; unknownBytes += sample.size; }
    if (sample.ordinal > previousOrdinal) {
      windowSamples++; windowBytes += sample.size;
      const source = node ? key(node) || '(native/anonymous)' : '(unmapped-node)';
      windowBySource.set(source, (windowBySource.get(source) ?? 0) + sample.size);
    }
  }
  const maximumOrdinal = Math.max(...ordinals); assert(maximumOrdinal > previousOrdinal);
  const sorted = (m: Map<string, number>) => [...m].map(([source, bytes]) => ({ source, bytes })).sort((a, b) => b.bytes - a.bytes);
  rows.sort((a, b) => b.bytes - a.bytes);
  profiles.push({ role, cycle, started: capture.started, completed: capture.completed, treeNodes: nodes.size,
    cumulativeTreeBytes: [...nodes.values()].reduce((n, node) => n + node.selfSize, 0),
    cumulativeSampleBytes: raw.samples.reduce((n: number, s: { size: number }) => n + s.size, 0),
    samples: raw.samples.length, unknownSamples: unknown, unknownBytes,
    previousOrdinal, maximumOrdinal, windowSamples, windowBytes,
    bySource: sorted(bySource), windowBySource: sorted(windowBySource), topCallsites: rows.slice(0, 50) });
  previousOrdinal = maximumOrdinal;
}
}
const gc = read('natural-gc'); assert.equal(gc.forced, false); assert.equal(gc.gcOverflow, 0);
const cycles = read('cycles') as Array<{ cycle: number; afterCloseMain: { heapTotal: number; heapUsed: number } }>; assert.equal(cycles.length, 6);
let since = start.samplingStarted;
const heapAndGc = cycles.map((c: { cycle: number; afterCloseMain: { heapTotal: number; heapUsed: number } }) => {
  const snapshot = read('main-spaces-' + c.cycle); assert(snapshot.at > since);
  const events = gc.gcEvents.filter((e: { startTime: number }) => e.startTime >= since && e.startTime <= snapshot.at);
  const kinds: Record<string, { count: number; durationMs: number }> = {};
  for (const e of events) {
    assert(Number.isFinite(e.duration) && e.duration >= 0);
    const row = kinds[String(e.detail.kind)] ??= { count: 0, durationMs: 0 }; row.count++; row.durationMs += e.duration;
  }
  const result = { cycle: c.cycle, from: since, to: snapshot.at, heapTotal: c.afterCloseMain.heapTotal,
    heapUsed: c.afterCloseMain.heapUsed, spaces: snapshot.spaces, rendererHeap: read('renderer-heap-'+c.cycle).usage, gcKinds: kinds };
  since = snapshot.at; return result;
});
const report = { identity: 'r16-post-reply-allocation/1', status: 'ANALYZED', qualification: 'NOT_RUN',
  scope: 'Cumulative sampled allocations and ordinal windows, not retained objects/RSS. Profiles and source retrieval perturb the main process. Natural GC interval assignment uses event startTime; no forced GC or causal inference.',
  profiles, heapAndGc, gcEvents: gc.gcEvents.length, capturedByRole,
  unavailableScripts: capturedByRole.flatMap(c=>c.rows.filter((r: { status: string }) => r.status !== 'CAPTURED').map((r: unknown)=>({role:c.role,record:r}))),
  hashes: Object.fromEntries([...inputs].map(p => [p, hashFile(p)])) };
const result = join(out, 'post-reply-allocation-analysis.json'); writeFileSync(result, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ result, gcEvents: report.gcEvents, unavailableScripts: report.unavailableScripts.length,
  profiles: profiles.map(p => ({ role:p.role, cycle: p.cycle, cumulativeTreeBytes: p.cumulativeTreeBytes,
    windowBytes: p.windowBytes, unknownSamples: p.unknownSamples, topSources: p.windowBySource.slice(0, 10), topCallsites: p.topCallsites.slice(0, 5) })),
  heaps: heapAndGc.map(h => ({ cycle: h.cycle, heapTotalMiB: h.heapTotal / 1048576, heapUsedMiB: h.heapUsed / 1048576, gcKinds: h.gcKinds })) }));
