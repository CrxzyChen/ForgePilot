import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, totalmem, release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance-sampling.ts';
import { sampleAnimationInstanceBatch } from '../studio/animation/animation-batch.ts';
import type { AnimationInstance } from '../studio/contracts/animation-bindings.ts';

const output = mkdtempSync(resolve('artifacts/p52-animation-cpu-benchmark-'));
const sourcePath = 'tests/fixtures/animation/deformation-strip.animation.json';
const text = readFileSync(sourcePath, 'utf8');
const source = parseAnimationSource(text);
const results = [];
const percentile = (sorted: number[], ratio: number) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * ratio) - 1)];
for (const count of [1, 32, 256]) for (const phases of ['shared', 'distributed'] as const) {
  const states: AnimationInstance[] = Array.from({length: count}, (_, i) => ({
    schemaVersion: '1.0.0', instanceId: `animation-instance:benchmark-${i}`, animationId: source.animationId,
    clipId: source.clips[0].id, simulationTicksPerSecond: 60, anchorTick: 0,
    positionTick: phases === 'shared' ? 0 : i / count * source.clips[0].durationTicks,
    speed: {numerator: 1, denominator: 1}, playing: true, loop: true,
  }));
  const individual = (tick: number) => states.map(state => ({instanceId: state.instanceId, ...sampleAnimationInstance(source, state, tick)}));
  const expected = individual(27);
  const batch = sampleAnimationInstanceBatch(source, states, 27);
  assert.deepEqual(batch.samples, expected);
  for (const mode of ['individual', 'batch'] as const) {
    const sample = (tick: number) => mode === 'batch'
      ? sampleAnimationInstanceBatch(source, states, tick)
      : individual(tick);
    for (let tick = 0; tick < 20; tick++) sample(tick);
    const observations = [];
    const usageBefore = process.cpuUsage();
    const memoryBefore = process.memoryUsage();
    let observedMaxRss = memoryBefore.rss, observedMaxHeap = memoryBefore.heapUsed;
    for (let repeat = 0; repeat < 3; repeat++) for (let tick = 0; tick < 120; tick++) {
      const start = performance.now(); sample(tick); observations.push(performance.now() - start);
      const memory = process.memoryUsage();
      observedMaxRss = Math.max(observedMaxRss, memory.rss);
      observedMaxHeap = Math.max(observedMaxHeap, memory.heapUsed);
    }
    const cpu = process.cpuUsage(usageBefore);
    observations.sort((a, b) => a - b);
    results.push({instances: count, phases, mode, measuredFrames: observations.length,
      medianMs: percentile(observations, 0.5), p95Ms: percentile(observations, 0.95), maxMs: observations.at(-1),
      cpuUserMs: cpu.user / 1000, cpuSystemMs: cpu.system / 1000,
      memoryBefore, memoryAfter: process.memoryUsage(), observedMaxRss, observedMaxHeap,
      parityAtTick27: true});
  }
}
const report = {passed: true, sourcePath, sourceHash: createHash('sha256').update(text).digest('hex'),
  workload: {bones: source.skeletons.reduce((n, s) => n + s.bones.length, 0), tracks: source.clips[0].tracks.length,
    warmupFrames: 20, measuredTicks: [0, 119], repetitions: 3, instanceCounts: [1, 32, 256]},
  environment: {node: process.version, platform: process.platform, os: release(), cpu: cpus()[0].model,
    logicalCpus: cpus().length, physicalMemoryBytes: totalmem()}, results,
  limitations: ['CPU local pose sampling only; no palette, GPU, render or script time.',
    'Process RSS/heap observations include V8 caches and prior scenarios, not per-instance allocation or OS peak.',
    'cpuUser/System include measurement overhead; wall durations surround sampling only.',
    'No frame-rate target was defined in P47; values are measurements, not a performance-budget pass.']};
writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({output, workload: report.workload, results: results.map(r => ({instances: r.instances, phases:r.phases, mode:r.mode, p95Ms:r.p95Ms}))}, null, 2));
