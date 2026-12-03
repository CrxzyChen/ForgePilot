import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseEffectSource } from '../studio/resource-validation/effect-source.ts';
import { assembleEffectApplication } from '../studio/effects/effect-application.ts';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import {
  prepareEffect,
  effectState,
  triggerEffect,
  advanceEffect,
  cancelEffect,
  clearEffect,
} from '../sdk/game-sdk/recipes/composite-effect.ts';

// Neutral authored source: no copied game IDs, generated media, native launch,
// host admission mock or renderer success. Original cases exercise the guest
// recipe; color cases additionally use the real parser/application assembly.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clone = (value) => structuredClone(value);
const sourceHash = 'a'.repeat(64),
  bindingHash = 'b'.repeat(64);
const xyz = (x = 0, y = 0, z = 0) => ({ x, y, z });
function layer(id, delayTicks, offset = xyz()) {
  return {
    id,
    delayTicks,
    meshResourceId: 'mesh:neutral',
    offset,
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
function definition() {
  return {
    version: 'effect-source/1',
    effectId: 'effect:neutral',
    name: 'Neutral layered response',
    ticksPerSecond: 60,
    durationTicks: 40,
    layers: [layer('layer:flash', 0), layer('layer:dust', 4, xyz(0, 0.5, 0))],
    audio: [
      {
        id: 'audio:impact',
        delayTicks: 2,
        clipResourceId: 'clip:neutral',
        volume: 0.7,
        referenceDistance: 2,
        maximumDistance: 40,
      },
    ],
    lights: [
      {
        id: 'light:flash',
        delayTicks: 0,
        durationTicks: 8,
        offset: xyz(0, 2, 0),
        light: { color: '#ffd090', intensity: 8, radius: 12 },
        intensityCurve: xyz(0.25, 1, 0),
      },
    ],
    preview: { sampleTicks: [0, 2, 4, 40] },
  };
}
function bindings(d = definition()) {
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
const hit = () => ({
  position: xyz(1, 2, 3),
  normal: xyz(0, 1, 0),
  intensity: 1,
});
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
  c.calls.filter((c) => c.kind === 'write').flatMap((c) => c.rows);
const audio = (c) =>
  c.calls.filter((c) => c.kind === 'audio').map((c) => c.command);
const prepared = (d) => prepareEffect(sourceHash, d, bindings(d));
function particlesOnly(d) {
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

await check('owned-cue-specific-bindings-and-immediate-trigger', () => {
  const d = definition(),
    b = bindings(d),
    p = prepareEffect(sourceHash, d, b),
    s = effectState(p),
    c = context(10);
  d.layers[0].offset.x = 999;
  b.bursts[0].object = 'object:changed';
  assert(Object.isFrozen(p.definition.layers[0].offset));
  const seq = triggerEffect(c, s, p, hit());
  assert.equal(seq, 1);
  assert.equal(c.calls.length, 1);
  assert.equal(s.emitted, 2);
  assert.equal(s.pending.length, 1);
  const transform = writes(c).find(
    (w) => w.component === 'component:transform-0',
  );
  assert.deepEqual(transform.value.position, xyz(1, 2.035, 3));
  assert.equal(transform.object, 'object:burst-0');
  assert.equal(writes(c).find((w) => w.pointer === '/startTick').value, 11);
  assert.equal(c.values.get('component:light-0/intensity'), 2);
  assert.equal(audio(c).length, 0);
  assert.equal(
    writes(c).some((w) => w.component === 'component:burst-1'),
    false,
  );
});

await check('due-tick-event-order-late-bursts-and-independent-offset', () => {
  const d = particlesOnly(definition());
  d.layers[0].delayTicks = 10;
  d.layers[1].delayTicks = 2;
  const p = prepared(d),
    s = effectState(p),
    c = context(0);
  triggerEffect(c, s, p, hit());
  c.tick = 4;
  triggerEffect(c, s, p, hit());
  assert.equal(writes(c).find((w) => w.pointer === '/startTick').value, 3);
  c.calls.length = 0;
  c.tick = 10;
  advanceEffect(c, s, p);
  const starts = writes(c).filter((w) => w.pointer === '/startTick');
  assert.deepEqual(
    starts.map((w) => [w.component, w.value]),
    [
      ['component:burst-1', 7],
      ['component:burst-0', 11],
    ],
  );
  const dust = writes(c).find((w) => w.component === 'component:transform-1');
  assert.deepEqual(dust.value.position, xyz(1, 2.535, 3));
  c.tick = 14;
  advanceEffect(c, s, p);
  assert.equal(s.pending.length, 0);
  assert.equal(s.emitted, 4);
  assert.equal(s.omitted, 0);
});

await check('json-save-restore-and-authoritative-paused-tick', () => {
  const d = definition(),
    p = prepared(d),
    a = effectState(p),
    ca = context(20);
  triggerEffect(ca, a, p, hit());
  ca.tick = 21;
  advanceEffect(ca, a, p);
  const saved = JSON.stringify(a),
    b = JSON.parse(saved),
    restored = prepared(d),
    cb = context(21);
  advanceEffect(cb, b, restored);
  assert.equal(JSON.stringify(b), saved);
  ca.calls.length = 0;
  cb.calls.length = 0;
  for (let tick = 22; tick <= 31; tick++) {
    ca.tick = cb.tick = tick;
    advanceEffect(ca, a, p);
    advanceEffect(cb, b, restored);
  }
  assert.deepEqual(a, b);
  assert.deepEqual(ca.calls, cb.calls);
  assert.equal(a.activeLights.length, 0);
  assert.equal(a.pending.length, 0);
  assert.equal(audio(ca).length, 1);
  assert.equal(ca.values.get('component:light-0/intensity'), 0);
  ca.tick = 20;
  const before = clone(a),
    count = ca.calls.length;
  assert.throws(() => advanceEffect(ca, a, p), /TICK_REWIND/);
  assert.deepEqual(a, before);
  assert.equal(ca.calls.length, count);
});

await check('hash-binding-state-and-compound-errors-have-no-sdk-writes', () => {
  const p = prepared(definition()),
    good = effectState(p);
  for (const mutate of [
    (s) => {
      s.sourceHash = 'c'.repeat(64);
    },
    (s) => {
      s.bindingHash = 'd'.repeat(64);
    },
    (s) => {
      s.pending = [{ sequence: 2, triggerTick: 0, nextCue: 0, ...hit() }];
    },
    (s) => {
      s.burstTicks['slot:foreign'] = 0;
    },
    (s) => {
      s.status = 'failed';
    },
  ]) {
    const s = clone(good),
      c = context();
    mutate(s);
    const before = clone(s);
    assert.throws(() => triggerEffect(c, s, p, hit()), /COMPOSITE_EFFECT_/);
    assert.deepEqual(s, before);
    assert.equal(c.calls.length, 0);
  }
  const c = context(),
    s = effectState(p),
    invalid = hit();
  invalid.position.x = NaN;
  assert.throws(() => triggerEffect(c, s, p, invalid), /NUMBER_INVALID/);
  assert.deepEqual(s, good);
  assert.equal(c.calls.length, 0);
  const d = definition();
  d.layers[1].scale.x = -1;
  assert.throws(
    () => prepareEffect(sourceHash, d, bindings(d)),
    /NUMBER_INVALID/,
  );
  assert.equal(c.calls.length, 0);
});

await check('same-tick-slot-omission-never-borrows-another-cue', () => {
  const d = particlesOnly(definition()),
    p = prepared(d),
    s = effectState(p),
    c = context();
  triggerEffect(c, s, p, hit());
  triggerEffect(c, s, p, hit());
  assert.equal(s.emitted, 1);
  assert.equal(s.omitted, 1);
  assert.deepEqual(
    writes(c)
      .filter((w) => w.pointer === '/startTick')
      .map((w) => w.component),
    ['component:burst-0'],
  );
  c.tick = 1;
  triggerEffect(c, s, p, hit());
  assert.equal(s.emitted, 2);
  c.tick = 4;
  advanceEffect(c, s, p);
  assert.equal(s.emitted, 3);
  assert.equal(s.omitted, 2);
  assert.equal(
    writes(c)
      .filter((w) => w.pointer === '/startTick')
      .at(-1).component,
    'component:burst-1',
  );
});

await check('pending64-budget-and-expired-event-retirement', () => {
  const d = particlesOnly(definition());
  d.layers = [layer('layer:delayed', 10)];
  const p = prepared(d),
    s = effectState(p),
    c = context();
  for (let i = 1; i <= 64; i++) assert.equal(triggerEffect(c, s, p, hit()), i);
  assert.equal(triggerEffect(c, s, p, hit()), null);
  assert.equal(s.pending.length, 64);
  assert.equal(s.omitted, 1);
  assert.equal(c.calls.length, 0);
  const restored = JSON.parse(JSON.stringify(s));
  c.tick = 40;
  advanceEffect(c, restored, p);
  assert.equal(restored.pending.length, 0);
  assert.equal(restored.omitted, 65);
  assert.equal(c.calls.length, 0);
});

await check('delayed-audio-exact-tick-and-late-audio-explicit-omission', () => {
  const p = prepared(definition()),
    s = effectState(p),
    c = context();
  triggerEffect(c, s, p, hit());
  c.tick = 1;
  advanceEffect(c, s, p);
  assert.equal(audio(c).length, 0);
  c.tick = 2;
  advanceEffect(c, s, p);
  assert.deepEqual(audio(c), [
    {
      voice: 'voice:impact-0',
      control: { op: 'play', clip: 'clip:neutral', looping: false },
    },
  ]);
  assert.deepEqual(c.values.get('component:emitter-0/position'), xyz(1, 2, 3));
  advanceEffect(c, s, p);
  assert.equal(audio(c).length, 1);
  const late = effectState(p),
    lateContext = context();
  triggerEffect(lateContext, late, p, hit());
  lateContext.tick = 3;
  advanceEffect(lateContext, late, p);
  assert.equal(audio(lateContext).length, 0);
  assert.equal(late.omitted, 1);
  const absent = context();
  delete absent.controlAudio;
  const untouched = effectState(p);
  assert.throws(
    () => triggerEffect(absent, untouched, p, hit()),
    /AUDIO_UNAVAILABLE/,
  );
  assert.equal(absent.calls.length, 0);
  assert.deepEqual(untouched, effectState(p));
});

await check('light-curve-lifetime-and-reused-slot-has-one-owner', () => {
  const p = prepared(definition()),
    s = effectState(p),
    c = context();
  triggerEffect(c, s, p, hit());
  c.tick = 4;
  advanceEffect(c, s, p);
  assert.equal(c.values.get('component:light-0/intensity'), 8);
  c.tick = 5;
  triggerEffect(c, s, p, hit());
  assert.equal(c.values.get('component:light-0/intensity'), 2);
  assert.equal(s.activeLights.length, 1);
  c.tick = 8;
  advanceEffect(c, s, p);
  assert.equal(c.values.get('component:light-0/intensity'), 6.5);
  c.tick = 13;
  advanceEffect(c, s, p);
  assert.equal(c.values.get('component:light-0/intensity'), 0);
  assert.equal(s.activeLights.length, 0);
  const count = c.calls.length;
  c.tick = 14;
  advanceEffect(c, s, p);
  assert.equal(c.calls.length, count);
});

await check('cancel-only-unissued-cues-clear-stops-bound-outputs', () => {
  const p = prepared(definition()),
    s = effectState(p),
    c = context();
  const sequence = triggerEffect(c, s, p, hit());
  assert.equal(cancelEffect(c, s, p, sequence), true);
  assert.equal(cancelEffect(c, s, p, sequence), false);
  assert.equal(s.activeLights.length, 1);
  c.tick = 4;
  advanceEffect(c, s, p);
  assert.equal(c.values.get('component:light-0/intensity'), 8);
  assert.equal(audio(c).length, 0);
  assert.equal(
    writes(c).some((w) => w.component === 'component:burst-1'),
    false,
  );
  clearEffect(c, s, p);
  assert.equal(s.pending.length, 0);
  assert.equal(s.activeLights.length, 0);
  assert.equal(c.values.get('component:burst-0/startTick'), -1);
  assert.equal(c.values.get('component:burst-1/startTick'), -1);
  assert.equal(c.values.get('component:light-0/intensity'), 0);
  assert.equal(audio(c).at(-1).control.op, 'stop');
  const separate = effectState(p),
    other = context(4);
  triggerEffect(other, separate, p, hit());
  assert.equal(separate.pending.length, 1);
  assert.equal(s.pending.length, 0);
});

await check(
  'sdk-write-and-audio-failures-propagate-and-poison-local-state',
  () => {
    const d = definition();
    d.audio[0].delayTicks = 0;
    const p = prepared(d);
    for (const failing of ['writeBatch', 'controlAudio']) {
      const s = effectState(p),
        c = context();
      c[failing] = () => {
        throw Error('SDK_INJECTED_FAILURE');
      };
      assert.throws(
        () => triggerEffect(c, s, p, hit()),
        /SDK_INJECTED_FAILURE/,
      );
      assert.equal(s.status, 'failed');
      assert.equal(s.sequence, 0);
      assert.equal(s.emitted, 0);
      const count = c.calls.length;
      assert.throws(() => advanceEffect(c, s, p), /STATE_FAILED/);
      assert.equal(c.calls.length, count);
      if (failing === 'controlAudio') assert.equal(c.calls.length, 1); // Components already submitted; no fake recipe rollback.
    }
  },
);

await check(
  'binding-conflicts-budgets-and-immutable-state-reject-before-write',
  () => {
    const d = definition();
    for (const mutate of [
      (b) => {
        b.bursts[1].cueId = 'audio:impact';
      },
      (b) => {
        b.bursts[1].object = b.bursts[0].object;
      },
      (b) => {
        b.voices[0].voice = b.bursts[0].burst;
      },
      (b) => {
        b.bursts.pop();
      },
      (b) => {
        b.bursts = Array.from({ length: 17 }, (_, i) => ({
          ...b.bursts[0],
          id: `slot:b-${i}`,
        }));
      },
    ]) {
      const b = bindings(d);
      mutate(b);
      assert.throws(() => prepareEffect(sourceHash, d, b), /COMPOSITE_EFFECT_/);
    }
    assert.throws(
      () => prepareEffect('unverified', d, bindings(d)),
      /HASH_INVALID/,
    );
    const huge = clone(d);
    huge.layers[0].burst.unexpectedHuge = 'x'.repeat(256 * 1024);
    assert.throws(() => prepareEffect(sourceHash, huge, bindings(d)), /BUDGET/);
    const p = prepared(d),
      c = context(),
      s = Object.freeze(effectState(p));
    assert.throws(() => triggerEffect(c, s, p, hit()), /STATE_IMMUTABLE/);
    assert.equal(c.calls.length, 0);
    const bad = clone(d);
    bad.audio[0].maximumDistance = bad.audio[0].referenceDistance;
    assert.throws(() => prepared(bad), /DATA_INVALID/);
  },
);

await check('normal-orientation-native-order-and-intensity-clamp', () => {
  const d = particlesOnly(definition());
  d.layers = [layer('layer:normal', 0)];
  d.layers[0].orientToNormal = true;
  const p = prepared(d),
    s = effectState(p),
    c = context(),
    e = hit();
  e.normal = xyz(0, 0, 2);
  e.intensity = 100;
  triggerEffect(c, s, p, e);
  const t = writes(c).find((w) => w.pointer === '').value;
  assert(Math.abs(t.rotation.x - 90) < 1e-9);
  assert(Math.abs(t.rotation.y) < 1e-9);
  assert(Math.abs(t.rotation.z) < 1e-9);
  assert.deepEqual(t.scale, xyz(1.6, 1.6, 1.6));
  assert.deepEqual(t.position, xyz(1, 2, 3.035));
  const noAudio = context(),
    noBatch = effectState(p);
  delete noAudio.writeBatch;
  assert.throws(
    () => triggerEffect(noAudio, noBatch, p, hit()),
    /WRITE_BATCH_UNAVAILABLE/,
  );
  assert.equal(noBatch.sequence, 0);
});

await check(
  'tick-counter-limits-and-non-json-values-reject-without-mutation',
  () => {
    const p = prepared(definition()),
      c = context(2147483646),
      s = effectState(p);
    assert.throws(() => triggerEffect(c, s, p, hit()), /TICK_RANGE/);
    assert.equal(c.calls.length, 0);
    c.tick = 1;
    s.lastTick = 1;
    s.sequence = Number.MAX_SAFE_INTEGER;
    const before = clone(s);
    assert.throws(() => triggerEffect(c, s, p, hit()), /NUMBER_INVALID/);
    assert.deepEqual(s, before);
    assert.equal(c.calls.length, 0);
    const d = definition();
    d.layers[0].burst.hidden = undefined;
    assert.throws(() => prepared(d), /DATA_INVALID/);
    const fake = JSON.parse(JSON.stringify(p));
    assert.throws(() => effectState(fake), /PREPARED_REQUIRED/);
  },
);

await check('opaque-point-colors-agree-with-parser-and-application', () => {
  for (const color of [
    '#aBcD09',
    '#aBcD09FF',
    '#aBcD09ff',
    '#aBcD09Ff',
    '#aBcD09fF',
  ]) {
    const { source } = sharedEffectFixture();
    source.lights[0].light.color = color;
    const bytes = JSON.stringify(source);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const parsed = parseEffectSource(bytes);
    const selection = {
      instanceId: 'effect:color-check',
      slots: Object.fromEntries(
        [...parsed.layers, ...parsed.audio, ...parsed.lights].map((cue) => [
          cue.id,
          1,
        ]),
      ),
      busId: 'bus:neutral',
    };
    const assembly = assembleEffectApplication(parsed, hash, selection);
    const p = prepareEffect(hash, assembly.source, assembly.binding);
    assert.equal(parsed.lights[0].light.color, color);
    assert.equal(assembly.source.lights[0].light.color, color);
    assert.equal(p.definition.lights[0].light.color, color);
    assert.equal(p.sourceHash, hash);
    const row = assembly.binding.lights[0];
    assert.equal(row.cueId, parsed.lights[0].id);
    const authored = assembly.objects
      .find((object) => object.id === row.object)
      .components.find((component) => component.id === row.light);
    assert.deepEqual(authored.data, {
      ...parsed.lights[0].light,
      intensity: 0,
    });
    const s = effectState(p),
      c = context(0);
    triggerEffect(c, s, p, hit());
    assert.equal(
      c.values.get(row.light + '/intensity'),
      parsed.lights[0].light.intensity,
    );
    assert.equal(s.activeLights.length, 1);
    assert.equal(s.activeLights[0].slotId, row.id);
  }
});

await check(
  'transparent-invalid-point-colors-and-original-bounds-still-reject',
  () => {
    for (const color of [
      '#aBcD0980',
      '#aBcD0900',
      '#aBcD09FE',
      '#aBcD09F',
      '#aBcD09FFF',
      '#aBcD09FF\n',
      '#xBcD09FF',
      'aBcD09',
      'rgb(1,2,3)',
    ]) {
      const { source } = sharedEffectFixture();
      source.lights[0].light.color = color;
      const selection = {
        instanceId: 'effect:color-check',
        slots: Object.fromEntries(
          [...source.layers, ...source.audio, ...source.lights].map((cue) => [
            cue.id,
            1,
          ]),
        ),
        busId: 'bus:neutral',
      };
      assert.throws(() => parseEffectSource(JSON.stringify(source)));
      assert.throws(() =>
        assembleEffectApplication(source, sourceHash, selection),
      );
      assert.throws(
        () => prepareEffect(sourceHash, source, bindings(source)),
        /DATA_INVALID/,
      );
    }
    for (const [field, value] of [
      ['intensity', 17],
      ['radius', 0],
      ['radius', 2 ** -127],
    ]) {
      const { source } = sharedEffectFixture();
      source.lights[0].light.color = '#aBcD09FF';
      source.lights[0].light[field] = value;
      assert.throws(() => parseEffectSource(JSON.stringify(source)));
      assert.throws(() => prepareEffect(sourceHash, source, bindings(source)));
    }
    const { source } = sharedEffectFixture();
    source.lights[0].light.color = '#aBcD09FF';
    const b = bindings(source);
    for (let i = 1; i < 5; i++)
      b.lights.push({
        id: `slot:extra-${i}`,
        cueId: source.lights[0].id,
        object: `object:extra-${i}`,
        transform: `component:extra-transform-${i}`,
        light: `component:extra-light-${i}`,
      });
    assert.throws(() => prepareEffect(sourceHash, source, b), /BUDGET/);
    assert.throws(
      () =>
        assembleEffectApplication(source, sourceHash, {
          instanceId: 'effect:color-check',
          slots: Object.fromEntries(
            [...source.layers, ...source.audio, ...source.lights].map((cue) => [
              cue.id,
              cue.id === source.lights[0].id ? 5 : 1,
            ]),
          ),
          busId: 'bus:neutral',
        }),
      /预算/,
    );
  },
);

const refs = [
  'sdk/game-sdk/recipes/composite-effect.ts',
  'scripts/check-composite-effect-recipe.mjs',
  'studio/resource-validation/effect-source.ts',
  'studio/resource-validation/native-render-policy.ts',
  'studio/effects/effect-application.ts',
  'scripts/shared-effect-fixture.ts',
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
  version: 'composite-effect-recipe-checks/1',
  status: cases.every((c) => c.status === 'PASS')
    ? 'PASS_RECIPE_SCOPED'
    : 'FAIL',
  passed: cases.filter((c) => c.status === 'PASS').length,
  failed: cases.filter((c) => c.status === 'FAIL').length,
  ignored: 0,
  cases,
  sources,
  scope:
    'Independent copied Game SDK recipe, deterministic Tick scheduling and guest SDK command boundaries with neutral recording context, plus real source-parser/application-assembly color admission. Full resource/PCM validation and actual writeBatch/audio admission remain host/runtime responsibilities.',
  notRun: [
    'native execution',
    'GPU or ordinary windows',
    'native rollback integration',
    'audio device/hearing',
    'source SHA computation inside guest',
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
