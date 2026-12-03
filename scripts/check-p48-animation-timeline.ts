import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { animationTimelineView } from '../studio/electron/renderer/animation-timeline-view.ts';
const source = JSON.parse(
  readFileSync(
    'tests/fixtures/animation/analytic-chain.animation.json',
    'utf8',
  ),
);
const first = animationTimelineView(source, '')!;
assert.equal(first.totalTracks, source.clips[0].tracks.length);
assert.equal(
  first.duration,
  source.clips[0].durationTicks / source.ticksPerSecond,
);
assert.equal(
  first.tracks[0].keyframes.at(-1)!.time,
  source.clips[0].tracks[0].keys.at(-1).tick / source.ticksPerSecond,
);
source.clips.push({ id: 'clip:second', durationTicks: 120, tracks: [] });
const second = animationTimelineView(source, 'clip:second')!;
assert.equal(second.clipId, 'clip:second');
assert.equal(second.totalTracks, 0);
for (const schemaVersion of ['1.2.0', '1.3.0']) {
  const morphOnly = animationTimelineView(
    { ...source, schemaVersion },
    'clip:second',
  )!;
  assert.equal(morphOnly.duration, 2);
  assert.deepEqual(morphOnly.tracks, []);
}
assert.throws(() =>
  animationTimelineView({ ...source, schemaVersion: '99.0.0' }, ''),
);
assert.equal(
  animationTimelineView(source, 'clip:removed')!.clipId,
  first.clipId,
);
assert.equal(animationTimelineView({ duration: 1, tracks: [] }, ''), null);
assert.throws(() =>
  animationTimelineView({ ...source, ticksPerSecond: 0 }, ''),
);
assert.throws(() => animationTimelineView({ ...source, clips: [null] }, ''));
console.log(
  'PASS source timeline: tick conversion, clip selection, removed-clip fallback, legacy fallback and malformed input',
);
