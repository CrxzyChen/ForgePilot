import assert from 'node:assert/strict';
import { AnimationResourceLoader, animationResourceKey, type AnimationResourceTarget, type AnimationResourceState } from '../../studio/electron/renderer/animation-resource-loader.ts';
import type { AnimationResourcePreview, AnimationResourcePreviewRequest } from '../../studio/electron/model-import-preview-requests.ts';

const target = (hash: string): AnimationResourceTarget => ({
  resourceId: 'mesh:actor',
  expectedArtifactHash: 'c'.repeat(64),
  binding: {
    schemaVersion: '1.8.0',
    descriptorPath: null,
    sourcePath: 'animations/source.animation.json',
    sourceHash: hash,
    skinId: 'skin:actor',
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:actor',
      animationId: 'animation:actor',
      clipId: 'clip:idle',
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: true,
    },
  },
});
const a = target('a'.repeat(64)),
  b = target('b'.repeat(64));
assert.notEqual(animationResourceKey(a), animationResourceKey(b));
const moved = structuredClone(a);
assert(moved.binding.schemaVersion === '1.8.0');
moved.binding.state.positionTick = 12;
assert.equal(animationResourceKey(a), animationResourceKey(moved));

// Isolate cache/publication behavior from decoding, which has separate real-GPU coverage.
const response = (request: AnimationResourcePreviewRequest) =>
  ({
    requestId: request.requestId,
    resourceId: request.resourceId,
    artifactHash: request.expectedArtifactHash,
    sourceHash: request.expectedSourceHash,
    skinId: 'skin:actor',
    source: { animationId: 'animation:actor' },
    parts: [],
    guards: [],
  }) as unknown as AnimationResourcePreview;
const drain = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
let sourceHash = 'a'.repeat(64),
  calls = 0;
let states: AnimationResourceState[] = [];
const cancelled: string[] = [];
let finish: (() => void) | undefined;
const loader = new AnimationResourceLoader(
  {
    readSource: async () => ({ hash: sourceHash }),
    load: async (request) => {
      calls++;
      if (calls === 1)
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      return response(request);
    },
    cancel: (id) => {
      cancelled.push(id);
    },
  },
  (next) => {
    states = next;
  },
);
try {
  loader.setTargets([a]);
  await drain();
  assert.equal(calls, 1);
  sourceHash = 'b'.repeat(64);
  loader.setTargets([b]);
  assert.equal(cancelled.length, 1);
  finish!();
  await drain();
  assert.equal(calls, 2);
  assert.equal(states.length, 1);
  assert.equal(states[0]!.status, 'ready');
  assert.equal(states[0]!.data?.sourceHash, sourceHash);
  const changedClock = structuredClone(b);
  assert(changedClock.binding.schemaVersion === '1.8.0');
  changedClock.binding.state.playing = false;
  loader.setTargets([changedClock]);
  await drain();
  assert.equal(calls, 2, 'clock controls must not reload resources');
  loader.setTargets([a]);
  await drain();
  assert.equal(calls, 2, 'mismatched revision must fail before decode');
  assert.equal(states[0]!.status, 'error');
  assert.match(states[0]!.message!, /ANIMATION_SOURCE_REVISION_CONFLICT/);
} finally {
  loader.dispose();
}
console.log(
  'PASS animation source revision keys, late-result cancellation, control reuse and mismatch rejection',
);
