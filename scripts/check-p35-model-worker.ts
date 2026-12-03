import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { startModelBuild, modelBuildWorkerCount } from '../studio/model/model-build-executor.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const recipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:worker',
  name: 'Worker fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:default', name: 'Default', baseColor: [1, 1, 1, 1] },
  ],
  parts: [
    {
      id: 'part:sphere',
      name: 'Sphere',
      parentId: null,
      materialId: 'material:default',
      geometry: { kind: 'sphere', radius: 1, segments: 20, rings: 11 },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      array: {
        instanceIds: Array.from({ length: 249 }, (_, i) => `part:copy-${i}`),
        step: [3, 0, 0],
      },
    },
  ],
};
const source = JSON.stringify(recipe);
const options = process.argv.includes('--bundled')
  ? {
      workerUrl: pathToFileURL(resolve('dist/electron/model-worker/worker.js')),
    }
  : {};
const baseline = modelBuildWorkerCount();
let timerTicks = 0,
  progress = 0;
const timer = setInterval(() => timerTicks++, 5);
try {
  const result = await startModelBuild(source, {
    ...options,
    onProgress: () => progress++,
  }).result;
  assert.equal(result.artifactHash, buildModelArtifact(source).artifactHash);
  assert.ok(timerTicks > 2);
  assert.equal(progress, 1);
  assert.equal(modelBuildWorkerCount(), baseline);
  const errorIs = (code: string) => (error: unknown) =>
    error instanceof ModelDocumentError && error.diagnostic.code === code;
  await assert.rejects(
    startModelBuild('{', options).result,
    errorIs('MODEL_JSON'),
  );
  const started = performance.now();
  const cancelled = startModelBuild(source, options);
  cancelled.cancel();
  await assert.rejects(cancelled.result, errorIs('MODEL_BUILD_CANCELLED'));
  const cancelMs = performance.now() - started;
  assert.ok(cancelMs < 1000, `cancel took ${cancelMs}ms`);
  const runningController = new AbortController();
  let runningCancelStarted = 0;
  const running = startModelBuild(source, {
    ...options,
    signal: runningController.signal,
    onProgress: () => {
      runningCancelStarted = performance.now();
      runningController.abort();
    },
  });
  await assert.rejects(running.result, errorIs('MODEL_BUILD_CANCELLED'));
  assert.ok(
    runningCancelStarted > 0 && performance.now() - runningCancelStarted < 1000,
  );
  const signal = AbortSignal.abort();
  await assert.rejects(
    startModelBuild(source, { ...options, signal }).result,
    errorIs('MODEL_BUILD_CANCELLED'),
  );
  for (let i = 0; i < 10; i++) {
    const small = { ...recipe, parts: [] };
    await startModelBuild(JSON.stringify(small), options).result;
    assert.equal(modelBuildWorkerCount(), baseline);
  }
  const first = startModelBuild(source, options),
    second = startModelBuild(source, options),
    third = startModelBuild(source, options);
  // This is the low-level transport. Shared service admission now owns the concurrency limit.
  const settled = Promise.allSettled([
    first.result,
    second.result,
    third.result,
  ]);
  first.cancel();
  second.cancel();
  third.cancel();
  assert.ok((await settled).every((entry) => entry.status === 'rejected'));
  assert.equal(modelBuildWorkerCount(), baseline);
  console.log(
    JSON.stringify({
      gate: 'P35 model worker',
      bundled: !!options.workerUrl,
      sameArtifact: true,
      mainThreadTimerTicks: timerTicks,
      cancelMs: Math.round(cancelMs),
      reopenBuilds: 10,
      activeWorkers: modelBuildWorkerCount(),
      durableJobsValidated: false,
      runningCancellation: true,
      result: 'passed',
    }),
  );
} finally {
  clearInterval(timer);
}
