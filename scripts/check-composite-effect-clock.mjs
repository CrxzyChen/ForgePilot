import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import {
  prepareEffect,
  effectState,
  enqueueEffect,
  triggerEffect,
  advanceEffect,
  cancelEffect,
  clearEffect,
  pendingEffectCues,
} from '../sdk/game-sdk/recipes/composite-effect.ts';

// Independent v2 checks. The original 15 v1 recipe checks remain unchanged.
// Recorded SDK calls prove guest scheduling only, not native/audio/GPU delivery.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clone = (value) => structuredClone(value);
const xyz = (x = 0, y = 0, z = 0) => ({ x, y, z });
const sourceHash = 'a'.repeat(64),
  bindingHash = 'b'.repeat(64);
const clock = (tick, paused = false) => ({
  version: 'effect-clock/1',
  id: 'test:combat',
  tick,
  paused,
});
const event = (extra = {}) => ({
  version: 'effect-event/2',
  position: xyz(1, 2, 3),
  normal: xyz(0, 1, 0),
  ...extra,
});
function layer(id, delayTicks = 0) {
  return {
    id,
    delayTicks,
    meshResourceId: 'mesh:neutral',
    offset: xyz(),
    rotation: xyz(),
    scale: xyz(1, 1, 1),
    orientToNormal: false,
    burst: {
      version: 'native-burst3d/6',
      detachOnTrigger: true,
      maxBursts: 4,
      delayTicks: 0,
      frameBlend: true,
      direction: xyz(0, 1, 0),
      lighting: 'scene',
      startTick: -1,
      durationTicks: 20,
      count: 4,
      seed: 0,
      velocity: xyz(0, 1, 0),
      spread: 1,
      gravity: xyz(0, -1, 0),
      surface: 'alpha',
      facing: 'billboard',
      atlasColumns: 1,
      atlasRows: 1,
      atlasFrames: 1,
      scaleCurve: xyz(1, 1, 1),
      alphaCurve: xyz(1, 1, 0),
      colorStart: xyz(1, 1, 1),
      colorEnd: xyz(1, 1, 1),
      rotation: 0,
      angularVelocity: 0,
      worldSpace: false,
      origin: xyz(),
    },
  };
}
function voice(id, delayTicks = 2) {
  return {
    id,
    delayTicks,
    clipResourceId: 'clip:neutral',
    volume: 0.7,
    referenceDistance: 2,
    maximumDistance: 40,
  };
}
function light(id, delayTicks = 0) {
  return {
    id,
    delayTicks,
    durationTicks: 8,
    offset: xyz(0, 2, 0),
    light: { color: '#ffd090', intensity: 8, radius: 12 },
    intensityCurve: xyz(0.25, 1, 0),
  };
}
function definition() {
  return {
    version: 'effect-source/1',
    effectId: 'effect:neutral-clock',
    name: 'Neutral explicit-clock response',
    ticksPerSecond: 60,
    durationTicks: 40,
    layers: [layer('layer:flash'), layer('layer:dust', 4)],
    audio: [voice('audio:impact')],
    lights: [light('light:flash')],
    preview: { sampleTicks: [0, 2, 4, 40] },
  };
}
function bindings(d) {
  return {
    version: 'effect-bindings/1',
    bindingHash,
    bursts: d.layers.map((l, i) => ({
      id: `slot:burst-${i}`,
      cueId: l.id,
      object: `object:burst-${i}`,
      transform: `component:transform-${i}`,
      burst: `component:burst-${i}`,
    })),
    voices: d.audio.map((a, i) => ({
      id: `slot:audio-${i}`,
      cueId: a.id,
      object: `object:audio-${i}`,
      emitter: `component:emitter-${i}`,
      voice: `voice:impact-${i}`,
    })),
    lights: d.lights.map((l, i) => ({
      id: `slot:light-${i}`,
      cueId: l.id,
      object: `object:light-${i}`,
      transform: `component:light-transform-${i}`,
      light: `component:light-${i}`,
    })),
  };
}
const prepared = (d = definition()) =>
  prepareEffect(sourceHash, d, bindings(d));
const state = (p) =>
  effectState(p, { version: 'effect-execution/2', clockId: 'test:combat' });
function context(tick = 0) {
  const calls = [],
    values = new Map();
  return {
    tick,
    calls,
    values,
    writeBatch(rows) {
      calls.push({ kind: 'write', tick: this.tick, rows: clone(rows) });
      for (const r of rows) values.set(r.component + r.pointer, clone(r.value));
    },
    controlAudio(command) {
      calls.push({ kind: 'audio', tick: this.tick, command: clone(command) });
    },
  };
}
const writes = (c) =>
  c.calls.filter((x) => x.kind === 'write').flatMap((x) => x.rows);
const audio = (c) =>
  c.calls.filter((x) => x.kind === 'audio').map((x) => x.command);
const starts = (c) => writes(c).filter((x) => x.pointer === '/startTick');
function rejectWithoutWrites(c, s, operation, pattern = /COMPOSITE_EFFECT_/) {
  const before = clone(s),
    count = c.calls.length;
  assert.throws(operation, pattern);
  assert.deepEqual(s, before);
  assert.equal(c.calls.length, count);
}
function count(c, s, p, k, kind) {
  const before = clone(s),
    callCount = c.calls.length;
  const result = pendingEffectCues(c, s, p, k, kind);
  assert.deepEqual(
    s,
    before,
    'pending inspection must not advance or mutate state',
  );
  assert.equal(
    c.calls.length,
    callCount,
    'pending inspection must not issue SDK calls',
  );
  return result;
}
function burstOnly(delay = 0) {
  const d = definition();
  d.layers = [layer('layer:only', delay)];
  d.audio = [];
  d.lights = [];
  return d;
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

await check('dynamic-audio-reorders-cues-and-late-audio-is-omitted', () => {
  const d = burstOnly();
  d.audio = [
    voice('audio:first', 1),
    voice('audio:second', 2),
    voice('audio:third', 3),
  ];
  const p = prepared(d),
    s = state(p),
    c = context(100);
  const e = event({
    omitCues: ['layer:only'],
    audioDelays: [{ cueId: 'audio:first', additionalTicks: 4 }],
  });
  assert.equal(triggerEffect(c, s, p, e, clock(0)), 1);
  assert.equal(count(c, s, p, clock(0), 'voice'), 3);
  assert.equal(c.calls.length, 0);
  for (const t of [2, 3, 5]) {
    c.tick = 100 + t;
    advanceEffect(c, s, p, clock(t));
  }
  assert.deepEqual(
    audio(c).map((a) => a.voice),
    ['voice:impact-1', 'voice:impact-2', 'voice:impact-0'],
  );
  assert.equal(count(c, s, p, clock(5), 'voice'), 0);
  const before = c.calls.length;
  advanceEffect(c, s, p, clock(5));
  assert.equal(c.calls.length, before);
  const late = state(p),
    lc = context(100);
  triggerEffect(lc, late, p, e, clock(0));
  const omitted = late.omitted;
  lc.tick = 106;
  advanceEffect(lc, late, p, clock(6));
  assert.equal(audio(lc).length, 0);
  assert.equal(late.omitted - omitted, 3);
  assert.equal(count(lc, late, p, clock(6), 'voice'), 0);
});

await check('paused-selective-clear-keeps-audio-resume-exactly-once', () => {
  const p = prepared(),
    s = state(p),
    c = context(100);
  triggerEffect(c, s, p, event(), clock(0));
  assert.equal(c.values.get('component:burst-0/startTick'), 101);
  assert.equal(c.values.get('component:light-0/intensity'), 2);
  c.tick = 103;
  clearEffect(c, s, p, clock(0, true), {
    cancelPending: ['burst', 'light'],
    stopActive: ['burst', 'light'],
  });
  assert.equal(c.values.get('component:burst-0/startTick'), -1);
  assert.equal(c.values.get('component:light-0/intensity'), 0);
  assert.equal(
    audio(c).length,
    0,
    'selective visual clear must not stop a voice',
  );
  assert.equal(count(c, s, p, clock(0, true), 'burst'), 0);
  assert.equal(count(c, s, p, clock(0, true), 'voice'), 1);
  const quiet = c.calls.length;
  const restored = JSON.parse(JSON.stringify(s)),
    rc = context(110);
  c.tick = 110;
  advanceEffect(c, s, p, clock(0, true));
  advanceEffect(rc, restored, p, clock(0, true));
  assert.equal(c.calls.length, quiet);
  c.tick = 111;
  rc.tick = 111;
  advanceEffect(c, s, p, clock(1));
  advanceEffect(rc, restored, p, clock(1));
  assert.equal(audio(c).length, 0);
  c.tick = 112;
  rc.tick = 112;
  advanceEffect(c, s, p, clock(2));
  advanceEffect(rc, restored, p, clock(2));
  assert.equal(audio(c).filter((a) => a.control.op === 'play').length, 1);
  advanceEffect(c, s, p, clock(2));
  advanceEffect(rc, restored, p, clock(2));
  c.tick = 113;
  rc.tick = 113;
  advanceEffect(c, s, p, clock(3));
  advanceEffect(rc, restored, p, clock(3));
  assert.equal(audio(c).length, 1);
  assert.deepEqual(s, restored);
  assert.deepEqual(c.calls.slice(quiet), rc.calls);
  clearEffect(c, s, p, clock(3));
  assert.equal(audio(c).at(-1).control.op, 'stop');
  assert.equal(count(c, s, p, clock(3), 'voice'), 0);
});

await check('paused-scheduling-keeps-active-light-on-real-runtime-age', () => {
  const p = prepared(),
    s = state(p),
    c = context(100);
  triggerEffect(c, s, p, event(), clock(0));
  c.tick = 104;
  advanceEffect(c, s, p, clock(0, true));
  assert.equal(c.values.get('component:light-0/intensity'), 8);
  assert.equal(count(c, s, p, clock(0, true), 'voice'), 1);
  assert.equal(count(c, s, p, clock(0, true), 'burst'), 1);
  assert.equal(audio(c).length, 0);
  c.tick = 108;
  advanceEffect(c, s, p, clock(0, true));
  assert.equal(c.values.get('component:light-0/intensity'), 0);
  assert.equal(audio(c).length, 0);
  assert.equal(starts(c).length, 1);
});

await check(
  'json-restored-clock-state-matches-independent-continuation',
  () => {
    const d = definition(),
      p = prepared(d),
      a = state(p),
      ca = context(100);
    triggerEffect(ca, a, p, event(), clock(0));
    ca.tick = 101;
    advanceEffect(ca, a, p, clock(1));
    const saved = JSON.stringify(a),
      b = JSON.parse(saved),
      other = prepared(d),
      cb = context(101);
    ca.calls.length = 0;
    advanceEffect(ca, a, p, clock(1));
    advanceEffect(cb, b, other, clock(1));
    assert.deepEqual(a, b);
    assert.deepEqual(ca.calls, cb.calls);
    ca.calls.length = cb.calls.length = 0;
    for (let t = 2; t <= 12; t++) {
      ca.tick = cb.tick = 100 + t;
      advanceEffect(ca, a, p, clock(t));
      advanceEffect(cb, b, other, clock(t));
    }
    assert.deepEqual(a, b);
    assert.deepEqual(ca.calls, cb.calls);
    assert.equal(audio(ca).filter((x) => x.control.op === 'play').length, 1);
    assert.equal(ca.values.get('component:light-0/intensity'), 0);
    assert.equal(count(cb, b, other, clock(12), 'voice'), 0);
  },
);

await check(
  'real-tick-slot-exclusivity-survives-clear-and-logical-pause',
  () => {
    const p = prepared(burstOnly()),
      s = state(p),
      c = context(100);
    triggerEffect(c, s, p, event(), clock(0));
    clearEffect(c, s, p, clock(0));
    triggerEffect(c, s, p, event(), clock(0));
    assert.deepEqual(
      starts(c).map((x) => x.value),
      [101, -1],
    );
    assert.equal(s.emitted, 1);
    assert.equal(s.omitted, 1);
    c.tick = 101;
    triggerEffect(c, s, p, event(), clock(1));
    assert.equal(starts(c).at(-1).value, 102);
    assert.equal(s.emitted, 2);
  },
);

await check(
  'enqueue-is-write-free-ordered-and-does-not-drain-old-capacity',
  () => {
    const d = burstOnly(),
      b = bindings(d);
    b.bursts.push({
      id: 'slot:burst-copy',
      cueId: 'layer:only',
      object: 'object:burst-copy',
      transform: 'component:transform-copy',
      burst: 'component:burst-copy',
    });
    const p = prepareEffect(sourceHash, d, b),
      s = state(p),
      c = context(10);
    assert.equal(
      enqueueEffect(c, s, p, event({ position: xyz(1, 0, 0) }), clock(0)),
      1,
    );
    assert.equal(
      enqueueEffect(c, s, p, event({ position: xyz(2, 0, 0) }), clock(0)),
      2,
    );
    assert.equal(c.calls.length, 0);
    assert.equal(count(c, s, p, clock(0), 'burst'), 2);
    advanceEffect(c, s, p, clock(0));
    assert.deepEqual(
      writes(c)
        .filter((x) => x.pointer === '')
        .map((x) => x.value.position.x),
      [1, 2],
    );
    assert.deepEqual(
      starts(c).map((x) => x.value),
      [11, 11],
    );
    assert.equal(s.emitted, 2);
    const queued = prepared(burstOnly(10)),
      full = state(queued),
      qc = context();
    for (let n = 1; n <= 64; n++)
      assert.equal(enqueueEffect(qc, full, queued, event(), clock(0)), n);
    qc.tick = 10;
    assert.equal(enqueueEffect(qc, full, queued, event(), clock(10)), null);
    assert.equal(
      qc.calls.length,
      0,
      'enqueue must not free due events by issuing them',
    );
    assert.equal(count(qc, full, queued, clock(10), 'burst'), 64);
    const expired = JSON.parse(JSON.stringify(full)),
      xc = context(40);
    advanceEffect(xc, expired, queued, clock(40));
    assert.equal(count(xc, expired, queued, clock(40), 'burst'), 0);
    assert.equal(
      xc.calls.length,
      0,
      'expired events retire without a late native output',
    );
    advanceEffect(qc, full, queued, clock(10));
    assert.equal(starts(qc).length, 1);
    assert.equal(count(qc, full, queued, clock(10), 'burst'), 0);
  },
);

await check(
  'cancel-removes-only-unissued-cues-and-retains-active-light',
  () => {
    const p = prepared(),
      s = state(p),
      c = context(100);
    const seq = triggerEffect(c, s, p, event(), clock(0));
    const before = c.calls.length;
    assert.equal(cancelEffect(c, s, p, seq, clock(0)), true);
    assert.equal(cancelEffect(c, s, p, seq, clock(0)), false);
    assert.equal(c.calls.length, before);
    assert.equal(count(c, s, p, clock(0), 'voice'), 0);
    c.tick = 104;
    advanceEffect(c, s, p, clock(4));
    assert.equal(c.values.get('component:light-0/intensity'), 8);
    assert.equal(audio(c).length, 0);
    assert.equal(starts(c).length, 1);
    c.tick = 108;
    advanceEffect(c, s, p, clock(8));
    assert.equal(c.values.get('component:light-0/intensity'), 0);
  },
);

await check(
  'execution-event-source-and-binding-versions-reject-without-writes',
  () => {
    const p = prepared();
    assert.throws(
      () =>
        effectState(p, {
          version: 'effect-execution/99',
          clockId: 'test:combat',
        }),
      /COMPOSITE_EFFECT_/,
    );
    for (const mutate of [
      (s) => {
        s.sourceHash = 'c'.repeat(64);
      },
      (s) => {
        s.bindingHash = 'd'.repeat(64);
      },
      (s) => {
        s.version = 'effect-state/99';
      },
    ]) {
      const s = state(p),
        c = context();
      mutate(s);
      rejectWithoutWrites(c, s, () =>
        triggerEffect(c, s, p, event(), clock(0)),
      );
    }
    const s = state(p),
      c = context();
    rejectWithoutWrites(c, s, () =>
      triggerEffect(
        c,
        s,
        p,
        { position: xyz(), normal: xyz(0, 1, 0) },
        clock(0),
      ),
    );
    rejectWithoutWrites(c, s, () => triggerEffect(c, s, p, event()));
    rejectWithoutWrites(c, s, () =>
      triggerEffect(c, s, p, event(), { ...clock(0), id: 'test:other' }),
    );
    const legacy = effectState(p);
    rejectWithoutWrites(c, legacy, () =>
      triggerEffect(c, legacy, p, event(), clock(0)),
    );
    for (const policy of [
      { cancelPending: ['unknown'], stopActive: [] },
      { cancelPending: ['voice', 'voice'], stopActive: [] },
      { cancelPending: [], stopActive: ['burst', 'burst'] },
    ])
      rejectWithoutWrites(c, s, () => clearEffect(c, s, p, clock(0), policy));
  },
);

await check(
  'event-overrides-are-bounded-cue-specific-and-horizon-checked',
  () => {
    const p = prepared();
    for (const e of [
      event({ audioDelays: [{ cueId: 'audio:foreign', additionalTicks: 1 }] }),
      event({ audioDelays: [{ cueId: 'layer:flash', additionalTicks: 1 }] }),
      event({ audioDelays: [{ cueId: 'audio:impact', additionalTicks: 601 }] }),
      event({ audioDelays: [{ cueId: 'audio:impact', additionalTicks: 599 }] }),
      event({ audioDelays: [{ cueId: 'audio:impact', additionalTicks: -1 }] }),
      event({ audioDelays: [{ cueId: 'audio:impact', additionalTicks: 0.5 }] }),
      event({
        audioDelays: [
          { cueId: 'audio:impact', additionalTicks: 1 },
          { cueId: 'audio:impact', additionalTicks: 2 },
        ],
      }),
      event({ omitCues: ['cue:foreign'] }),
      event({ omitCues: ['layer:flash', 'layer:flash'] }),
      event({
        omitCues: ['audio:impact'],
        audioDelays: [{ cueId: 'audio:impact', additionalTicks: 601 }],
      }),
    ]) {
      const s = state(p),
        c = context();
      rejectWithoutWrites(c, s, () => triggerEffect(c, s, p, e, clock(0)));
    }
    const d = definition();
    d.durationTicks = 4000;
    const long = prepared(d),
      s = state(long),
      c = context();
    rejectWithoutWrites(c, s, () =>
      triggerEffect(
        c,
        s,
        long,
        event({
          audioDelays: [{ cueId: 'audio:impact', additionalTicks: 201 }],
        }),
        clock(0),
      ),
    );
    const edgeDefinition = definition();
    edgeDefinition.audio[0].delayTicks = 0;
    const edgePrepared = prepared(edgeDefinition),
      edge = state(edgePrepared),
      ec = context(100);
    triggerEffect(
      ec,
      edge,
      edgePrepared,
      event({
        omitCues: ['layer:flash', 'layer:dust', 'light:flash'],
        audioDelays: [{ cueId: 'audio:impact', additionalTicks: 600 }],
      }),
      clock(0),
    );
    ec.tick = 700;
    advanceEffect(ec, edge, edgePrepared, clock(600));
    assert.equal(audio(ec).filter((x) => x.control.op === 'play').length, 1);
  },
);

await check(
  'clock-rewind-paused-progress-and-overspeed-reject-without-writes',
  () => {
    const p = prepared(burstOnly(10)),
      s = state(p),
      c = context(100);
    enqueueEffect(c, s, p, event(), clock(5));
    for (const [tick, k] of [
      [101, clock(4)],
      [101, clock(6, true)],
      [101, clock(7)],
      [100, clock(6)],
      [99, clock(5)],
      [101, { ...clock(6), version: 'effect-clock/99' }],
    ]) {
      c.tick = tick;
      rejectWithoutWrites(c, s, () => advanceEffect(c, s, p, k));
    }
  },
);

await check(
  'late-visual-mapping-requires-unambiguous-clock-runtime-delta',
  () => {
    const p = prepared(burstOnly(2)),
      a = state(p),
      ca = context(100);
    enqueueEffect(ca, a, p, event(), clock(0));
    ca.tick = 105;
    rejectWithoutWrites(ca, a, () => advanceEffect(ca, a, p, clock(3)));
    const b = state(p),
      cb = context(100);
    enqueueEffect(cb, b, p, event(), clock(0));
    cb.tick = 103;
    advanceEffect(cb, b, p, clock(3));
    assert.deepEqual(
      starts(cb).map((x) => x.value),
      [103],
      'late native start retains actual due Tick + 1',
    );
    for (const operation of ['enqueue', 'cancel', 'clear']) {
      const s = state(p),
        c = context(100);
      enqueueEffect(c, s, p, event(), clock(0));
      const extra =
        operation === 'cancel'
          ? enqueueEffect(c, s, p, event(), clock(0))
          : null;
      advanceEffect(c, s, p, clock(0));
      c.tick = 104;
      if (operation === 'enqueue') enqueueEffect(c, s, p, event(), clock(2));
      if (operation === 'cancel') cancelEffect(c, s, p, extra, clock(2));
      if (operation === 'clear')
        clearEffect(c, s, p, clock(2), { cancelPending: [], stopActive: [] });
      c.tick = 105;
      rejectWithoutWrites(
        c,
        s,
        () => advanceEffect(c, s, p, clock(3)),
        /CLOCK_MAPPING_AMBIGUOUS/,
      );
    }
    const recent = state(p),
      rc = context(100);
    advanceEffect(rc, recent, p, clock(0));
    rc.tick = 104;
    enqueueEffect(rc, recent, p, event(), clock(2));
    rc.tick = 107;
    advanceEffect(rc, recent, p, clock(5));
    assert.deepEqual(
      starts(rc).map((x) => x.value),
      [107],
      'a later captured trigger is a valid mapping anchor',
    );
  },
);

await check(
  'sdk-failure-poisons-v2-state-without-fake-external-rollback',
  () => {
    const d = definition();
    d.audio[0].delayTicks = 0;
    const p = prepared(d);
    for (const failing of ['writeBatch', 'controlAudio']) {
      const s = state(p),
        c = context();
      c[failing] = () => {
        throw Error('SDK_INJECTED_CLOCK_FAILURE');
      };
      assert.throws(
        () => triggerEffect(c, s, p, event(), clock(0)),
        /SDK_INJECTED_CLOCK_FAILURE/,
      );
      assert.equal(s.status, 'failed');
      assert.equal(s.sequence, 0);
      assert.equal(s.emitted, 0);
      const issued = c.calls.length;
      assert.throws(() => advanceEffect(c, s, p, clock(0)), /STATE_FAILED/);
      assert.equal(c.calls.length, issued);
      if (failing === 'controlAudio')
        assert.equal(
          issued,
          1,
          'already submitted components are not rolled back by recipe',
        );
    }
  },
);

await check(
  'state-64k-bound-rejects-complete-next-state-before-any-sdk-call',
  () => {
    const d = definition();
    d.durationTicks = 620;
    d.layers = Array.from({ length: 16 }, (_, i) =>
      layer(`layer:bound-${i}`, 600),
    );
    d.audio = Array.from({ length: 16 }, (_, i) =>
      voice(`audio:bound-${i}`, 600),
    );
    d.lights = Array.from({ length: 4 }, (_, i) =>
      light(`light:bound-${i}`, 600),
    );
    const p = prepared(d),
      s = state(p),
      c = context();
    let failure = null,
      accepted = 0;
    for (let i = 0; i < 64; i++) {
      const before = clone(s);
      try {
        assert.notEqual(enqueueEffect(c, s, p, event(), clock(0)), null);
        accepted++;
      } catch (error) {
        assert.match(String(error), /COMPOSITE_EFFECT_.*BUDGET/);
        assert.deepEqual(s, before);
        failure = error;
        break;
      }
      assert(Buffer.byteLength(JSON.stringify(s)) <= 64 * 1024);
    }
    assert(
      failure,
      '36-cue progress records must reach the 64KiB state bound before 64 events',
    );
    assert(accepted > 0 && accepted < 64);
    assert.equal(c.calls.length, 0);
  },
);

await check(
  'caller-shared32-report-is-read-only-and-not-an-sdk-global-limit',
  () => {
    const d = burstOnly(10);
    d.audio = [voice('audio:pending', 10)];
    const p = prepared(d),
      s = state(p),
      c = context();
    for (let i = 0; i < 12; i++) enqueueEffect(c, s, p, event(), clock(0));
    const externalPending = 20;
    assert.equal(externalPending + count(c, s, p, clock(0), 'voice'), 32);
    assert.equal(
      externalPending + count(c, s, p, clock(0), 'voice') < 32,
      false,
    );
    // Explicit caller policy can decline here. The recipe has its own 64-event cap.
    assert.equal(enqueueEffect(c, s, p, event(), clock(0)), 13);
    assert.equal(externalPending + count(c, s, p, clock(0), 'voice'), 33);
    assert.equal(c.calls.length, 0);
    c.tick = 10;
    assert.equal(
      count(c, s, p, clock(10), 'voice'),
      13,
      'a report must not drain due work to manufacture capacity',
    );
    rejectWithoutWrites(c, s, () =>
      pendingEffectCues(c, s, p, clock(10), 'unknown'),
    );
  },
);

await check(
  'full-trigger-omits-new-event-but-drains-old-due-voices-on-time',
  () => {
    const d = burstOnly();
    d.audio = [voice('audio:due', 2)];
    const p = prepared(d),
      s = state(p),
      c = context();
    for (let i = 1; i <= 64; i++) {
      assert.equal(enqueueEffect(c, s, p, event(), clock(0)), i);
    }
    assert.equal(c.calls.length, 0);
    assert.equal(count(c, s, p, clock(0), 'voice'), 64);
    c.tick = 2;
    assert.equal(triggerEffect(c, s, p, event(), clock(2)), null);
    assert.deepEqual(audio(c), [
      {
        voice: 'voice:impact-0',
        control: { op: 'play', clip: 'clip:neutral', looping: false },
      },
    ]);
    assert.deepEqual(
      starts(c).map((x) => x.value),
      [1],
    );
    assert.equal(count(c, s, p, clock(2), 'voice'), 0);
    assert.equal(count(c, s, p, clock(2), 'burst'), 0);
    assert.equal(s.emitted, 2);
    assert.equal(s.omitted, 128); // New two-cue event + 63 competing old events.
    const issued = c.calls.length;
    c.tick = 3;
    advanceEffect(c, s, p, clock(3));
    assert.equal(
      c.calls.length,
      issued,
      'on-time voice must not be stranded until a late next Tick',
    );
  },
);

await check(
  'saved-clock-anchors-reject-impossible-spans-and-execution-accessors',
  () => {
    const d = burstOnly(10);
    d.audio = [voice('audio:delayed', 10)];
    const p = prepared(d),
      baseline = state(p),
      c = context(100);
    enqueueEffect(c, baseline, p, event(), clock(10));
    for (const mutate of [
      (s) => {
        s.pending[0].triggerClockTick = 5;
      },
      (s) => {
        s.lastDrain = { runtimeTick: 100, clockTick: 9 };
      },
      (s) => {
        s.lastDrain = { runtimeTick: 99, clockTick: 8 };
      },
    ]) {
      const saved = JSON.parse(JSON.stringify(baseline));
      mutate(saved);
      rejectWithoutWrites(c, saved, () =>
        advanceEffect(c, saved, p, clock(10)),
      );
    }
    const ordered = state(p),
      oc = context(100);
    enqueueEffect(oc, ordered, p, event(), clock(10));
    oc.tick = 110;
    enqueueEffect(oc, ordered, p, event(), clock(11));
    oc.tick = 120;
    advanceEffect(oc, ordered, p, clock(12));
    assert.equal(oc.calls.length, 0);
    const reversed = JSON.parse(JSON.stringify(ordered));
    reversed.pending[1].triggerClockTick = 9;
    rejectWithoutWrites(oc, reversed, () =>
      advanceEffect(oc, reversed, p, clock(12)),
    );

    const cross = state(p),
      cc = context(100);
    enqueueEffect(cc, cross, p, event(), clock(10));
    cc.tick = 105;
    advanceEffect(cc, cross, p, clock(11));
    cc.tick = 110;
    enqueueEffect(cc, cross, p, event(), clock(12));
    const inconsistent = JSON.parse(JSON.stringify(cross));
    inconsistent.pending[0].triggerClockTick = 12;
    rejectWithoutWrites(cc, inconsistent, () =>
      advanceEffect(cc, inconsistent, p, clock(12)),
    );

    let getterReads = 0;
    const accessor = { clockId: 'test:combat' };
    Object.defineProperty(accessor, 'version', {
      enumerable: true,
      get() {
        getterReads++;
        return 'effect-execution/2';
      },
    });
    assert.throws(() => effectState(p, accessor), /COMPOSITE_EFFECT_/);
    assert.equal(
      getterReads,
      0,
      'execution options must reject accessors before reading them',
    );
    assert.throws(
      () =>
        effectState(p, { version: 'effect-execution/2', clockId: Infinity }),
      /COMPOSITE_EFFECT_/,
    );
    assert.throws(
      () =>
        effectState(p, {
          version: 'effect-execution/2',
          clockId: 'test:combat',
          extra: true,
        }),
      /COMPOSITE_EFFECT_/,
    );
  },
);

const refs = [
  'sdk/game-sdk/recipes/composite-effect.ts',
  'scripts/check-composite-effect-clock.mjs',
  'scripts/check-composite-effect-recipe.mjs',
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
  version: 'composite-effect-clock-checks/1',
  status: cases.every((c) => c.status === 'PASS')
    ? 'PASS_RECIPE_CLOCK_SCOPED'
    : 'FAIL',
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
  cases,
  sources,
  scope:
    'Actual copied guest recipe with neutral recording SDK context. Explicit logical-clock scheduling, real-Tick output stamps, bounded state, read-only pending reports and failure semantics; original v1 checks are separate and unchanged.',
  notRun: [
    'native execution',
    'actual VM/solver save restore',
    'GPU or ordinary windows',
    'audio device/hearing',
    'physical input timing',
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
