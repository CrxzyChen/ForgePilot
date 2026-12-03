import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  prepareFootsteps,
  footstepState,
  advanceFootsteps,
} from '../sdk/game-sdk/recipes/footsteps.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clone = (value) => structuredClone(value);
const xyz = (x = 0, y = 1, z = 0) => ({ x, y, z });
const definition = () => ({
  version: 'footsteps/1',
  body: 'actor:neutral',
  transform: { object: 'actor:neutral', component: 'component:transform' },
  effectSourceHash: 'a'.repeat(64),
  effectBindingHash: 'b'.repeat(64),
  distancePerStep: 1,
  maxDistancePerTick: 0.25,
  continuityTolerance: 0.00001,
  footHeight: 0.9,
  sideOffset: 0.1,
});
const sample = (tick, x, translation = [0.25, 0, 0], extra = {}) => ({
  tick,
  body: 'actor:neutral',
  transform: { object: 'actor:neutral', component: 'component:transform' },
  position: xyz(x),
  movement: {
    snapshotTick: tick,
    translation,
    grounded: true,
    slidingDownSlope: false,
  },
  ...extra,
});
function initial(p = prepareFootsteps(definition())) {
  return advanceFootsteps(p, footstepState(p), sample(0, 0, [0, 0, 0]));
}
const cases = [];
async function check(id, work) {
  try {
    await work();
    cases.push({ id, status: 'PASS' });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: error.stack ?? String(error) });
  }
}

await check(
  'normalized-owned-definition-is-independent-and-version-bound',
  () => {
    const source = definition(),
      p = prepareFootsteps(source);
    const reversed = Object.fromEntries(Object.entries(definition()).reverse());
    reversed.transform = {
      component: 'component:transform',
      object: 'actor:neutral',
    };
    assert.equal(prepareFootsteps(reversed).definitionKey, p.definitionKey);
    source.transform.object = 'actor:changed';
    source.distancePerStep = 2;
    assert.equal(p.definition.transform.object, 'actor:neutral');
    assert.equal(p.definition.distancePerStep, 1);
    assert(
      Object.isFrozen(p) &&
        Object.isFrozen(p.definition) &&
        Object.isFrozen(p.definition.transform),
    );
    assert.throws(
      () => footstepState(JSON.parse(JSON.stringify(p))),
      /PREPARED_REQUIRED/,
    );
    const next = prepareFootsteps({ ...definition(), distancePerStep: 2 });
    assert.throws(
      () => advanceFootsteps(next, initial(p).state, sample(1, 0.25)),
      /STATE_IDENTITY/,
    );
  },
);

await check(
  'committed-distance-produces-one-alternating-positioned-step',
  () => {
    const p = prepareFootsteps(definition());
    let state = initial(p).state;
    const events = [];
    for (let tick = 1; tick <= 8; tick++) {
      const before = clone(state),
        result = advanceFootsteps(p, state, sample(tick, tick * 0.25));
      assert.deepEqual(state, before);
      assert(
        result.state.distanceRemainder >= 0 &&
          result.state.distanceRemainder < 1,
      );
      if (result.event) events.push(result.event);
      state = result.state;
    }
    assert.deepEqual(
      events.map((e) => [e.sequence, e.tick, e.side]),
      [
        [1, 4, 'left'],
        [2, 8, 'right'],
      ],
    );
    assert.deepEqual(events[0].position, { x: 1, y: 1 - 0.9, z: -0.1 });
    assert.deepEqual(events[1].position, { x: 2, y: 1 - 0.9, z: 0.1 });
    assert.deepEqual(events[0].normal, { x: 0, y: 1, z: 0 });
    assert.equal(state.distanceRemainder, 0);
  },
);

await check('wall-stationary-and-tiny-motion-clear-partial-stride', () => {
  const p = prepareFootsteps(definition());
  let state = initial(p).state;
  for (let t = 1; t <= 3; t++)
    state = advanceFootsteps(p, state, sample(t, t * 0.25)).state;
  assert.equal(state.distanceRemainder, 0.75);
  const wall = advanceFootsteps(p, state, sample(4, 0.75, [0, 0, 0]));
  assert.equal(wall.reason, 'idle');
  assert.equal(wall.state.distanceRemainder, 0);
  assert.equal(wall.event, null);
  const tiny = advanceFootsteps(
    p,
    wall.state,
    sample(5, 0.75001, [0.00001, 0, 0]),
  );
  assert.equal(tiny.reason, 'idle');
  assert.equal(tiny.state.distanceRemainder, 0);
  const invalid = sample(6, 1.00001);
  invalid.inputIntent = { x: 1, z: 0 };
  assert.throws(() => advanceFootsteps(p, tiny.state, invalid), /DATA_INVALID/);
  state = tiny.state;
  for (let t = 6; t <= 9; t++) {
    const r = advanceFootsteps(p, state, sample(t, 0.75001 + (t - 5) * 0.25));
    assert.equal(!!r.event, t === 9);
    state = r.state;
  }
});

await check(
  'same-tick-exact-projection-deduplicates-and-changes-reject',
  () => {
    const p = prepareFootsteps(definition());
    const input = sample(1, 0.25),
      first = advanceFootsteps(p, initial(p).state, input);
    const reordered = {
      movement: {
        slidingDownSlope: false,
        grounded: true,
        translation: [0.25, 0, 0],
        snapshotTick: 1,
      },
      position: { z: 0, y: 1, x: 0.25 },
      transform: { component: 'component:transform', object: 'actor:neutral' },
      body: 'actor:neutral',
      tick: 1,
    };
    const duplicate = advanceFootsteps(p, first.state, reordered);
    assert.equal(duplicate.reason, 'duplicate');
    assert.equal(duplicate.event, null);
    assert.deepEqual(duplicate.state, first.state);
    for (const mutate of [
      (s) => (s.position.x += 0.01),
      (s) => (s.movement.grounded = false),
      (s) => (s.movement.translation[0] = 0.2),
    ]) {
      const changed = clone(input),
        before = clone(first.state);
      mutate(changed);
      assert.throws(
        () => advanceFootsteps(p, first.state, changed),
        /DUPLICATE_CHANGED/,
      );
      assert.deepEqual(first.state, before);
    }
    const raw = clone(input);
    raw.movement.collisions = [];
    assert.throws(() => advanceFootsteps(p, first.state, raw), /DATA_INVALID/);
  },
);

await check('airborne-sliding-and-regrounding-never-count-travel', () => {
  const p = prepareFootsteps(definition());
  let state = advanceFootsteps(p, initial(p).state, sample(1, 0.25)).state;
  for (const [tick, grounded, sliding, reason] of [
    [2, false, false, 'airborne'],
    [3, true, false, 'regrounded'],
    [4, true, true, 'sliding'],
    [5, true, false, 'regrounded'],
  ]) {
    const s = sample(tick, tick * 0.25);
    s.movement.grounded = grounded;
    s.movement.slidingDownSlope = sliding;
    const r = advanceFootsteps(p, state, s);
    assert.equal(r.reason, reason);
    assert.equal(r.event, null);
    assert.equal(r.state.distanceRemainder, 0);
    state = r.state;
  }
  const next = advanceFootsteps(p, state, sample(6, 1.5));
  assert.equal(next.reason, 'accumulating');
  assert.equal(next.state.distanceRemainder, 0.25);
});

await check('missing-gap-rewind-and-teleport-reanchor-without-catchup', () => {
  const p = prepareFootsteps(definition());
  const anchor = advanceFootsteps(p, initial(p).state, sample(1, 0.25)).state;
  const candidates = [
    [sample(2, 0.25, [0, 0, 0], { movement: null }), 'missing'],
    [sample(10, 0.5), 'gap'],
    [sample(0, 0), 'rewind'],
    [sample(2, 50, [0.25, 0, 0]), 'oversized'],
    [sample(2, 0.5, [8, 0, 0]), 'oversized'],
    [sample(2, 0.35, [0.2, 0, 0]), 'discontinuous'],
  ];
  for (const [s, reason] of candidates) {
    const result = advanceFootsteps(p, anchor, s);
    assert.equal(result.reason, reason);
    assert.equal(result.event, null);
    assert.equal(result.state.distanceRemainder, 0);
    assert.equal(result.state.stepSequence, 0);
    assert.deepEqual(result.state.lastPosition, s.position);
    assert.equal(result.state.lastTick, s.tick);
  }
});

await check(
  'serialized-restore-consumes-unprocessed-committed-sample-once',
  () => {
    const p = prepareFootsteps(definition());
    let live = initial(p).state;
    for (let t = 1; t <= 3; t++)
      live = advanceFootsteps(p, live, sample(t, t * 0.25)).state;
    // A complete engine save at Tick4 may contain this state consumed through
    // Tick3 and the completed solver's Tick4 result. Do not skip that result.
    let restored = JSON.parse(JSON.stringify(live));
    const restoredPrepared = prepareFootsteps(
      JSON.parse(JSON.stringify(definition())),
    );
    for (let t = 4; t <= 12; t++) {
      const a = advanceFootsteps(p, live, sample(t, t * 0.25));
      const b = advanceFootsteps(
        restoredPrepared,
        restored,
        sample(t, t * 0.25),
      );
      assert.deepEqual(b, a);
      if (t === 4) assert.equal(b.event.sequence, 1);
      const repeated = advanceFootsteps(
        restoredPrepared,
        b.state,
        sample(t, t * 0.25),
      );
      assert.equal(repeated.event, null);
      assert.deepEqual(repeated.state, b.state);
      live = a.state;
      restored = b.state;
    }
    assert.equal(restored.stepSequence, 3);
  },
);

await check(
  'identity-finite-and-schema-errors-reject-without-state-mutation',
  () => {
    const p = prepareFootsteps(definition()),
      state = initial(p).state,
      baseline = clone(state);
    for (const change of [
      (s) => (s.body = 'actor:other'),
      (s) => (s.transform.component = 'component:other'),
      (s) => (s.position.y = NaN),
      (s) => (s.movement.translation[0] = Infinity),
      (s) => (s.movement.snapshotTick = 0),
      (s) => (s.movement.grounded = 1),
      (s) => s.movement.translation.push(0),
      (s) => (s.tick = -1),
    ]) {
      const s = sample(1, 0.25);
      change(s);
      assert.throws(() => advanceFootsteps(p, state, s), /FOOTSTEPS_/);
      assert.deepEqual(state, baseline);
    }
    for (const change of [
      (s) => (s.definitionKey += 'x'),
      (s) => (s.lastPosition.x = 0.1),
      (s) => (s.lastSampleKey = 'x'.repeat(2049)),
      (s) => (s.distanceRemainder = 1),
      (s) => (s.stepSequence = Infinity),
      (s) => (s.lastSampleKey = '{bad'),
      (s) => (s.extra = true),
    ]) {
      const s = clone(state);
      change(s);
      const before = clone(s);
      assert.throws(
        () => advanceFootsteps(p, s, sample(1, 0.25)),
        /FOOTSTEPS_/,
      );
      assert.deepEqual(s, before);
    }
    let getterRead = false;
    const bad = definition();
    Object.defineProperty(bad, 'body', {
      enumerable: true,
      get() {
        getterRead = true;
        return 'actor:neutral';
      },
    });
    assert.throws(() => prepareFootsteps(bad), /DATA_INVALID/);
    assert.equal(getterRead, false);
  },
);

await check(
  'definition-budget-and-tolerance-cannot-mask-oversized-motion',
  () => {
    for (const fields of [
      { version: 'footsteps/2' },
      { distancePerStep: 0.049 },
      { distancePerStep: 4.01 },
      { maxDistancePerTick: 1.1 },
      { continuityTolerance: 0.1 },
      { footHeight: -1 },
      { sideOffset: 2 },
      { effectSourceHash: 'not-a-hash' },
      { effectBindingHash: 'A'.repeat(64) },
      { body: 'actor:' + 'x'.repeat(160) },
    ]) {
      assert.throws(
        () => prepareFootsteps({ ...definition(), ...fields }),
        /FOOTSTEPS_/,
      );
    }
    const p = prepareFootsteps({ ...definition(), continuityTolerance: 0.01 });
    const r = advanceFootsteps(
      p,
      initial(p).state,
      sample(1, 0.250001, [0.25, 0, 0]),
    );
    assert.equal(r.reason, 'oversized');
    assert.equal(r.event, null);
  },
);

await check('single-step-capacity-counter-and-output-bounds-are-atomic', () => {
  const p = prepareFootsteps({ ...definition(), maxDistancePerTick: 1 });
  let state = initial(p).state;
  state = advanceFootsteps(p, state, sample(1, 0.75, [0.75, 0, 0])).state;
  const r = advanceFootsteps(p, state, sample(2, 1.75, [1, 0, 0]));
  assert.equal(r.event.sequence, 1);
  assert.equal(r.state.distanceRemainder, 0.75);
  const exhausted = { ...state, stepSequence: 2147483646 },
    before = clone(exhausted);
  assert.throws(
    () => advanceFootsteps(p, exhausted, sample(2, 1.75, [1, 0, 0])),
    /SEQUENCE_LIMIT/,
  );
  assert.deepEqual(exhausted, before);
  const edge = prepareFootsteps({
    ...definition(),
    distancePerStep: 0.05,
    maxDistancePerTick: 0.05,
    sideOffset: 1,
    footHeight: 0,
  });
  const a = sample(0, 1e6, [0, 0, 0]);
  const anchored = advanceFootsteps(edge, footstepState(edge), a).state;
  const b = sample(1, 1e6, [0, 0, 0.05]);
  b.position.z = 0.05;
  const keep = clone(anchored);
  assert.throws(() => advanceFootsteps(edge, anchored, b), /NUMBER_INVALID/);
  assert.deepEqual(anchored, keep);
});

await check(
  'continuity-tolerance-never-adds-unsupported-position-distance',
  () => {
    const p = prepareFootsteps({
      ...definition(),
      distancePerStep: 0.05,
      maxDistancePerTick: 0.05,
      continuityTolerance: 0.01,
    });
    for (const [positionStep, correctedStep] of [
      [0, 0.005],
      [0.00001, 0.005],
      [0.005, 0],
      [0.005, 0.00001],
    ]) {
      let state = initial(p).state;
      for (let tick = 1; tick <= 20; tick++) {
        const before = clone(state);
        const r = advanceFootsteps(
          p,
          state,
          sample(tick, tick * positionStep, [correctedStep, 0, 0]),
        );
        assert.equal(r.reason, 'idle');
        assert.equal(r.event, null);
        assert.equal(r.state.distanceRemainder, 0);
        assert.deepEqual(state, before);
        state = r.state;
      }
    }
    for (const [positionStep, correctedStep] of [
      [0.0025, 0.005],
      [0.005, 0.0025],
    ]) {
      let state = initial(p).state;
      for (let tick = 1; tick <= 11; tick++) {
        const r = advanceFootsteps(
          p,
          state,
          sample(tick, tick * positionStep, [correctedStep, 0, 0]),
        );
        assert.equal(r.event, null);
        assert.equal(r.reason, 'accumulating');
        assert(Math.abs(r.state.distanceRemainder - tick * 0.0025) < 1e-14);
        state = r.state;
      }
      const stopped = advanceFootsteps(
        p,
        state,
        sample(12, 11 * positionStep, [correctedStep, 0, 0]),
      );
      assert.equal(stopped.reason, 'idle');
      assert.equal(stopped.event, null);
      assert.equal(stopped.state.distanceRemainder, 0);
    }
    const beforeStep = advanceFootsteps(
      p,
      initial(p).state,
      sample(1, 0.02, [0.025, 0, 0]),
    ).state;
    const stepped = advanceFootsteps(
      p,
      beforeStep,
      sample(2, 0.05, [0.035, 0, 0]),
    );
    assert.equal(stepped.event.sequence, 1);
    assert.deepEqual(stepped.event.position, { x: 0.05, y: 1 - 0.9, z: -0.1 });
  },
);

const refs = [
  'sdk/game-sdk/recipes/footsteps.ts',
  'scripts/check-footstep-recipe.mjs',
  'sdk/game-sdk/recipes/README.md',
  'docs/development/contracts/C11-A1-FOOTSTEPS.md',
];
const sources = await Promise.all(
  refs.map(async (name) => ({
    path: name,
    sha256: createHash('sha256')
      .update(await fs.readFile(path.join(root, name)))
      .digest('hex'),
  })),
);
const result = {
  version: 'footstep-recipe-checks/1',
  status: cases.every((c) => c.status === 'PASS')
    ? 'PASS_PURE_RECIPE_SCOPED'
    : 'FAIL',
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
  cases,
  sources,
  scope:
    'Neutral authored motion samples and state-machine checks only. No SDK/runtime/solver invocation or renderer/audio output.',
  notRun: [
    'real physics corrected movement',
    'ordinary Player/Studio',
    'actual foot contact or bone phase',
    'GPU particles',
    'audio delivery/hearing',
    'performance qualification',
  ],
};
const output = process.argv.indexOf('--output');
if (output !== -1) {
  const destination = path.resolve(process.argv[output + 1]);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, JSON.stringify(result, null, 2) + '\n', {
    flag: 'wx',
  });
}
console.log(JSON.stringify(result));
if (result.failed) process.exitCode = 1;
