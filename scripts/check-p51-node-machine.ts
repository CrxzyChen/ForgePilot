import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { sampleAnimationNodeMachine } from '../studio/animation/animation-node-machine.ts';
import { createAnimationMachineState, stepAnimationMachine, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
import { deformAnimationMorph } from '../studio/animation/animation-morph.ts';
import { transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const { source, morph, vertices } = JSON.parse(
  readFileSync(process.argv[2], 'utf8'),
);
// The rest clip intentionally has no TRS or morph tracks: both must use defaults.
source.clips.push({ id: 'clip:rest', durationTicks: 60, tracks: [] });
const output = mkdtempSync(resolve('artifacts/p51-node-machine-'));
const results = [];
for (const duration of [0, 12, 30]) {
  const machine: AnimationMachine = {
    schemaVersion: '1.0.0',
    id: 'machine:face',
    entryStateId: 'state:rest',
    parameters: [{ id: 'active', default: false }],
    states: [
      { id: 'state:rest', clipId: 'clip:rest', loop: false },
      { id: 'state:expression', clipId: 'clip:expression', loop: false },
    ],
    transitions: [
      {
        id: 'transition:in',
        from: 'state:rest',
        to: 'state:expression',
        priority: 0,
        durationTicks: duration,
        conditions: [{ parameterId: 'active', operator: 'eq', value: true }],
      },
      {
        id: 'transition:out',
        from: 'state:expression',
        to: 'state:rest',
        priority: 0,
        durationTicks: duration,
        conditions: [{ parameterId: 'active', operator: 'eq', value: false }],
      },
    ],
  };
  let state = createAnimationMachineState(
    machine,
    source,
    'animation-instance:face',
    60,
  );
  let restored = structuredClone(state);
  const original = JSON.stringify({ source, morph, machine });
  const sample = (s: typeof state) =>
    sampleAnimationNodeMachine(
      source,
      'mesh-binding:face',
      'mesh:face',
      'part:face',
      s,
      morph,
    );
  for (let tick = 0; tick <= 110; tick++) {
    if (tick) {
      const parameters: Record<string, number | boolean> =
        tick === 5 ? { active: true } : tick === 75 ? { active: false } : {};
      state = stepAnimationMachine(machine, state, tick, parameters);
      restored = stepAnimationMachine(machine, restored, tick, parameters);
    }
    const fadeIn = duration
      ? Math.min(1, Math.max(0, (tick - 5) / duration))
      : Number(tick >= 5);
    const fadeOut =
      tick < 75 ? 1 : duration ? Math.max(0, 1 - (tick - 75) / duration) : 0;
    const f = Math.min(1, Math.max(0, (tick - 5) / 60)) * fadeIn * fadeOut;
    const sampled = sample(state);
    const point = deformAnimationMorph(morph, vertices, sampled.weights).find(
      (v) => v.id === 'vertex:b',
    )!;
    const position = transformAnimationPoint(sampled.matrix, point.position);
    const expected = [3 + 3 * f, f, 0];
    position.forEach((n, i) =>
      assert(
        Math.abs(n - expected[i]) < 1e-10,
        JSON.stringify({ duration, tick, position, expected }),
      ),
    );
    assert.deepEqual(sample(restored), sampled);
    // Serialize inside both entry and exit fades, then continue from that state.
    restored = JSON.parse(JSON.stringify(restored));
    assert.deepEqual(
      sampleAnimationNodeMachine(
        source,
        'mesh-binding:face',
        'mesh:face',
        'part:face',
        state,
      ).weights,
      {},
    );
  }
  assert.equal(JSON.stringify({ source, morph, machine }), original);
  assert.throws(
    () =>
      sampleAnimationNodeMachine(
        source,
        'mesh-binding:face',
        'mesh:wrong',
        'part:face',
        state,
        morph,
      ),
    /REFERENCE/,
  );
  results.push({
    durationTicks: duration,
    analyticTicks: 111,
    continuedJsonRestoreExact: true,
  });
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ passed: true, results }, null, 2),
);
console.log('PASS node machine/morph analytical composition: ' + output);
