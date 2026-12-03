import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { stepAnimationEvents } from '../studio/animation/animation-event-step.js';
import { parseAnimationEventSet } from '../studio/animation/animation-events-parser.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { collectAnimationEvents, type AnimationEventMarker } from '../studio/animation/animation-events.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
import { controlAnimationInstance } from '../studio/animation/animation-instance.ts';
import { type AnimationInstance } from '../studio/contracts/animation-bindings.ts';
const source: AnimationSource = {
  schemaVersion: '1.0.0',
  animationId: 'animation:events',
  ticksPerSecond: 60,
  nodes: [],
  skeletons: [],
  skins: [],
  clips: [{ id: 'clip:walk', durationTicks: 10, tracks: [] }],
};
const state: AnimationInstance = {
  schemaVersion: '1.0.0',
  instanceId: 'animation-instance:walker',
  animationId: source.animationId,
  clipId: 'clip:walk',
  simulationTicksPerSecond: 60,
  anchorTick: 0,
  positionTick: 0,
  speed: { numerator: 1, denominator: 1 },
  playing: true,
  loop: true,
};
const markers: AnimationEventMarker[] = [
  {
    id: 'animation-event:step',
    clipId: 'clip:walk',
    tick: 3,
    payload: { foot: 'left' },
  },
  { id: 'animation-event:start', clipId: 'clip:walk', tick: 0, payload: {} },
  { id: 'animation-event:end', clipId: 'clip:walk', tick: 10, payload: {} },
];
const collect = (from: number, to: number, s = state) =>
  collectAnimationEvents(source, s, markers, from, to);
const full = collect(0, 35);
assert.equal(full.length, 10);
assert.deepEqual(
  full,
  Array.from({ length: 35 }, (_, i) => collect(i, i + 1)).flat(),
);
assert.deepEqual(full, [
  ...collect(0, 12),
  ...collect(12, 35, JSON.parse(JSON.stringify(state))),
]);
assert.deepEqual(
  collectAnimationEvents(source, state, [...markers].reverse(), 0, 35),
  full,
);
assert.deepEqual(collect(0, 0), []);
assert.deepEqual(collect(0, 35, { ...state, playing: false }), []);
assert.deepEqual(
  collect(0, 35, { ...state, speed: { numerator: 0, denominator: 1 } }),
  [],
);
assert.equal(collect(0, 35, { ...state, loop: false }).length, 2);
const slow = { ...state, speed: { numerator: 1, denominator: 3 } };
assert.deepEqual(
  collect(0, 105, slow),
  Array.from({ length: 105 }, (_, i) => collect(i, i + 1, slow)).flat(),
);
assert.equal(collect(0, 105, slow)[0].simulationTick, 9);
const paused = controlAnimationInstance(source, state, 4, { kind: 'pause' });
assert.deepEqual(collect(4, 20, paused), []);
const seek = controlAnimationInstance(source, paused, 20, {
  kind: 'seek',
  positionTick: 22,
});
const resumed = controlAnimationInstance(source, seek, 20, { kind: 'play' });
assert.equal(collect(20, 21, resumed)[0].simulationTick, 21);
assert.equal(collect(20, 21, resumed)[0].cycle, 2);
assert.throws(() => collect(0, 100000), /budget/);
assert.throws(() => collect(5, 4), /interval/);
assert.throws(
  () => collectAnimationEvents(source, state, [markers[0], markers[0]], 0, 5),
  /duplicate/,
);
assert.throws(
  () =>
    collectAnimationEvents(source, state, [{ ...markers[0], tick: 11 }], 0, 5),
  /outside/,
);
full[0].payload.foot = 'changed';
assert.equal(markers[0].payload.foot, 'left');
const evidence = mkdtempSync(resolve('artifacts/p49-events-'));
const definition = {
  schemaVersion: '1.0.0',
  id: 'animation-event-set:test',
  markers,
};
assert.deepEqual(
  parseAnimationEventSet(JSON.stringify(definition), source),
  definition,
);
assert.throws(() =>
  parseAnimationEventSet(
    JSON.stringify({ ...definition, unknown: true }),
    source,
  ),
);
assert.throws(
  () =>
    parseAnimationEventSet(
      JSON.stringify({
        ...definition,
        markers: [{ ...markers[0], clipId: 'clip:missing' }],
      }),
      source,
    ),
  /outside/,
);
assert.throws(() =>
  parseAnimationEventSet(
    JSON.stringify({
      ...definition,
      markers: [{ ...markers[0], payload: { nested: {} } }],
    }),
    source,
  ),
);
assert.throws(
  () => parseAnimationEventSet(' '.repeat(256 * 1024 + 1), source),
  /budget/,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { status: 'PASS', events: collect(0, 35), slow: collect(0, 105, slow) },
    null,
    2,
  ),
);
console.log(
  'PASS deterministic animation event intervals, loops, split restore, pause, seek, rational speed and budgets: ' +
    evidence,
);

const cases = [
  state,
  slow,
  { ...state, playing: false },
  { ...state, loop: false },
  { ...state, speed: { numerator: 0, denominator: 1 } },
  { ...state, speed: { numerator: 16, denominator: 1 } },
  resumed,
].flatMap((playback) =>
  [0, 1, 3, 10, 12, 35, 105]
    .filter((t) => t >= playback.anchorTick)
    .map((to) => ({
      state: playback,
      from: playback.anchorTick,
      to,
      expected: collect(playback.anchorTick, to, playback),
    })),
);
const nativeFixture = join(evidence, 'native.json');
for (const test of cases) {
  assert.deepEqual(
    stepAnimationEvents(
      { ...source, definition },
      test.state,
      test.from,
      test.to,
    ),
    test.expected,
  );
}
writeFileSync(
  nativeFixture,
  JSON.stringify({
    source,
    definition,
    cases: [
      ...cases,
      { state, from: 0, to: 100000, error: true },
      { state, from: 5, to: 4, error: true },
    ],
    invalid: [
      { ...definition, unknown: true },
      { ...definition, markers: [markers[0], markers[0]] },
      { ...definition, markers: [{ ...markers[0], tick: 11 }] },
      { ...definition, markers: [{ ...markers[0], payload: { nested: {} } }] },
    ],
  }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_events::tests::matches_typescript',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_EVENTS_FIXTURE: nativeFixture },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log('PASS native event collection vs TypeScript: ' + evidence);
