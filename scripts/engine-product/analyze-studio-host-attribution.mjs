/** Sampled CPU stacks and bounded delay observations; no causal/latency PASS. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from '../engine/evidence.ts';

const require = createRequire(import.meta.url), { SourceMapConsumer } = require('source-map-js');
const receiptPath = resolve(process.argv[2]), out = dirname(receiptPath), read = p => JSON.parse(readFileSync(p, 'utf8'));
const receipt = read(receiptPath); assert.equal(receipt.identity, 'studio-host-overload-attribution/1'); assert.equal(receipt.status, 'COLLECTED_DIAGNOSTIC');
for (const [p, h] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(p), h, p);
const capture = read(receipt.profile), profile = read(join(out, 'cpu-profile.json'));
assert.equal(capture.status, 'COLLECTED_DIAGNOSTIC'); assert.equal(capture.forcedGc, false); assert.equal(capture.overflow, 0);
assert(profile.samples.length > 0 && profile.samples.length === profile.timeDeltas.length);
const inputs = new Set([process.argv[1], receiptPath, receipt.profile, join(out, 'cpu-profile.json'), 'node_modules/@types/node/inspector.generated.d.ts']);
const mapperRoot = dirname(require.resolve('source-map-js'));
for (const e of readdirSync(mapperRoot, { recursive: true, withFileTypes: true })) if (e.isFile()) inputs.add(resolve(e.parentPath, e.name));
const consumers = new Map();
function mapFrame(frame) {
  const generated = { ...frame, line: frame.lineNumber + 1 };
  if (!frame.url || frame.lineNumber < 0 || frame.columnNumber < 0) return { generated, mapping: 'NO_SOURCE_LOCATION' };
  let path; try { path = frame.url.startsWith('file:') ? fileURLToPath(frame.url) : frame.url; } catch { return { generated, mapping: 'NON_FILE_URL' }; }
  const mapPath = path + '.map';
  if (!path.includes(sep + 'dist' + sep + 'electron' + sep) || !existsSync(mapPath)) return { generated, mapping: 'NO_APP_SOURCE_MAP' };
  inputs.add(path); inputs.add(mapPath);
  let consumer = consumers.get(mapPath); if (!consumer) { consumer = new SourceMapConsumer(read(mapPath)); consumers.set(mapPath, consumer); }
  const location = consumer.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  if (!location.source) return { generated, mapping: 'UNMAPPED_POSITION' };
  const source = resolve(dirname(mapPath), location.source), present = existsSync(source);
  if (present) { assert.equal(readFileSync(source, 'utf8'), consumer.sourceContentFor(location.source), source); inputs.add(source); }
  return { generated, mapping: present ? 'EXACT_SOURCE_CONTENT' : 'SOURCE_FILE_UNAVAILABLE', source: { path: source, line: location.line, column: location.column, name: location.name } };
}
const nodes = new Map(), parents = new Map();
for (const node of profile.nodes) { assert(!nodes.has(node.id)); nodes.set(node.id, { ...node, location: mapFrame(node.callFrame) });
  for (const id of node.children ?? []) { assert(!parents.has(id)); parents.set(id, node.id); } }
function productAncestor(id) {
  const seen = new Set();
  while (id !== undefined) { assert(!seen.has(id)); seen.add(id); const node = nodes.get(id); assert(node);
    if (node.location.mapping === 'EXACT_SOURCE_CONTENT') return node.location.source;
    id = parents.get(id);
  }
  return null;
}
let elapsedUs = 0;
const samples = profile.samples.map((id, i) => {
  assert(nodes.has(id)); const deltaUs = profile.timeDeltas[i]; assert(Number.isFinite(deltaUs) && deltaUs >= 0); elapsedUs += deltaUs;
  return { id, deltaUs, elapsedUs, startMin: capture.clock.startBefore + elapsedUs / 1000, startMax: capture.clock.startAfter + elapsedUs / 1000 };
});
const cpuDurationMs = (profile.endTime - profile.startTime) / 1000;
const clockBracketConsistent = cpuDurationMs >= capture.clock.stopBefore - capture.clock.startAfter - 2
  && cpuDurationMs <= capture.clock.stopAfter - capture.clock.startBefore + 2;
function ranking(selected) {
  const counts = new Map();
  for (const sample of selected) { const row = counts.get(sample.id) ?? { id: sample.id, samples: 0, intervalWeightMs: 0 }; row.samples++; row.intervalWeightMs += sample.deltaUs / 1000; counts.set(sample.id, row); }
  return [...counts.values()].sort((a, b) => b.intervalWeightMs - a.intervalWeightMs).map(row => ({ ...row, location: nodes.get(row.id).location, nearestMappedProductAncestor: productAncestor(row.id) }));
}
const failurePath = join(out, 'failure-runtime.json'), failure = existsSync(failurePath) ? read(failurePath) : null;
if (failure) inputs.add(failurePath);
const failureAtHostMs = failure && Number.isFinite(failure.observedAt) && Number.isFinite(failure.timeOriginUnixMs)
  ? failure.timeOriginUnixMs + failure.observedAt - capture.clock.timeOriginUnixMs : null;
const cyclesPath = join(out, 'cycles.json'), cycles = read(cyclesPath); inputs.add(cyclesPath);
const runningFrames = cycles.map(c => ({ cycle: c.cycle, firstFrameAt: c.frames[0].completedAt, lastFrameAt: c.frames.at(-1).completedAt }));
const pendingPath = join(out, `cycle-${cycles.length}-pending.json`);
if (existsSync(pendingPath)) { inputs.add(pendingPath); const pending = read(pendingPath); if (pending.frames.length) runningFrames.push({
  cycle: pending.cycle, firstFrameAt: pending.frames[0].completedAt, lastFrameAt: pending.frames.at(-1).completedAt,
  partial: true, failureObservedAt: failureAtHostMs,
}); }
const gaps = capture.records.filter(r => r.kind === 'event-loop-gap').sort((a, b) => b.durationMs - a.durationMs);
const detailedGaps = gaps.slice(0, 30).map(gap => ({ ...gap,
  overlappingCapturedFrameIntervals: runningFrames.filter(r => gap.start < r.lastFrameAt && gap.start + gap.durationMs > r.firstFrameAt),
  gc: capture.records.filter(r => r.kind === 'gc' && r.start < gap.start + gap.durationMs && r.start + r.durationMs > gap.start),
  sampleClockBracketMs: capture.clock.startAfter - capture.clock.startBefore,
  rankedSamples: clockBracketConsistent ? ranking(samples.filter(s => s.startMax >= gap.start && s.startMin <= gap.start + gap.durationMs)).slice(0, 15) : [],
}));
const failureWindow = failureAtHostMs === null || !clockBracketConsistent ? null : {
  observedAtHostMs: failureAtHostMs, beforeMs: 500, afterMs: 100,
  rankedSamples: ranking(samples.filter(s => s.startMax >= failureAtHostMs - 500 && s.startMin <= failureAtHostMs + 100)),
  records: capture.records.filter(r => r.start + r.durationMs >= failureAtHostMs - 500 && r.start <= failureAtHostMs + 100),
};
const result = { identity: 'studio-host-attribution-analysis/1', status: 'ANALYZED_DIAGNOSTIC', qualification: 'NOT_RUN', formalAdmission: false,
  workloadStatus: receipt.workloadStatus, completedCycles: receipt.completedCycles, workloadFailure: receipt.workloadFailure, failure,
  cpuDurationMs, samples: samples.length, clockBracketConsistent, clock: capture.clock, failureWindow,
  maximumGapMs: gaps[0]?.durationMs ?? 0, runningFrameIntervals: runningFrames, gaps: detailedGaps, allNodeRanking: ranking(samples),
  limitations: ['Profiler and gap tracing perturb scheduling; this is not CPU, frame, memory or latency qualification.',
    'Sample interval weights span wall-clock intervals, not exact CPU execution time. Idle/program/native/unmapped samples remain explicit.',
    'GC and sampled stacks overlapping a gap establish correlation, not complete ownership or causality. Child VM/native-runtime delays require their own observations.',
    'Start/stop brackets retain clock uncertainty. If inconsistent, cross-record sample alignment is not claimed.'],
  hashes: Object.fromEntries([...inputs].map(p => [resolve(p), hashFile(p)])) };
const output = join(out, 'analysis.json'); writeFileSync(output, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, status: result.status, workloadStatus: result.workloadStatus, completedCycles: result.completedCycles, cpuDurationMs,
  maximumGapMs: result.maximumGapMs, clockBracketConsistent, failure, topGaps: detailedGaps.slice(0, 4), topSamples: result.allNodeRanking.slice(0, 5) }));
