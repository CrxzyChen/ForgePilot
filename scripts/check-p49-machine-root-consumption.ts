import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { consumeAnimationMachineRootMotion, type AnimationRootMotionDelta } from '../studio/animation/animation-root-motion.ts';
import { createAnimationMachineState, stepAnimationMachine, type AnimationMachine } from '../studio/animation/animation-state-machine.ts';
import type { AnimationSource } from '../studio/contracts/animation-source.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const source: AnimationSource = fixture.source;
source.nodes.push({
  id: 'node:child',
  parentId: fixture.target.id,
  pose: { translation: [0, 1, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
});
source.clips[1].tracks.push({
  id: 'track:child-lift',
  target: { kind: 'node', id: 'node:child' },
  path: 'translation',
  interpolation: 'LINEAR',
  keys: [
    { id: 'key:child-start', tick: 0, value: [0, 1, 0] },
    { id: 'key:child-end', tick: 10, value: [0, 11, 0] },
  ],
});
const machine: AnimationMachine = {
  schemaVersion: '1.0.0',
  id: 'machine:root',
  entryStateId: 'state:slow',
  parameters: [{ id: 'go', default: false }],
  states: [
    { id: 'state:slow', clipId: source.clips[0].id, loop: true },
    { id: 'state:fast', clipId: source.clips[1].id, loop: true },
  ],
  transitions: [
    {
      id: 'transition:go',
      from: 'state:slow',
      to: 'state:fast',
      priority: 0,
      durationTicks: 4,
      conditions: [{ parameterId: 'go', operator: 'eq', value: true }],
    },
  ],
};
let state = createAnimationMachineState(
  machine,
  source,
  'animation-instance:root-machine',
  60,
);
let actor: AnimationRootMotionDelta = {
  translation: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};
const initial = structuredClone(state),
  cases = [];
let checkpoint: { state: typeof state; actor: typeof actor } | undefined;
const before = JSON.stringify({ source, machine });
for (let tick = 1; tick <= 15; tick++) {
  const prior = structuredClone({ state, actor });
  const result = consumeAnimationMachineRootMotion(
    source,
    state,
    fixture.target,
    actor,
    tick,
  );
  actor = result.actor;
  assert.deepEqual(
    result.sample.poses.find((p) => p.id === fixture.target.id)!.pose
      .translation,
    [2, 0, 0],
  );
  assert.deepEqual(
    result.sample.poses.find((p) => p.id === 'node:child')!.pose.translation,
    [0, 1 + Math.min(1, (tick - 1) / 4) * ((tick - 1) % 10), 0],
  );
  state = stepAnimationMachine(
    machine,
    state,
    tick,
    tick === 1 ? { go: true } : {},
  );
  const rendered = consumeAnimationMachineRootMotion(
    source,
    state,
    fixture.target,
    actor,
    tick,
  );
  assert.deepEqual(rendered.actor, actor);
  assert.deepEqual(
    rendered.sample.poses.find((p) => p.id === fixture.target.id)!.pose
      .translation,
    [2, 0, 0],
  );
  cases.push({ ...prior, tick, result });
  if (tick === 3) checkpoint = JSON.parse(JSON.stringify({ state, actor }));
  if (tick === 5) assert.equal(actor.translation[0], 9);
}
assert.equal(actor.translation[0], 39);
assert(checkpoint);
for (let tick = 4; tick <= 15; tick++) {
  checkpoint.actor = consumeAnimationMachineRootMotion(
    source,
    checkpoint.state,
    fixture.target,
    checkpoint.actor,
    tick,
  ).actor;
  checkpoint.state = stepAnimationMachine(machine, checkpoint.state, tick);
}
assert.deepEqual(checkpoint, { state, actor });
assert.equal(JSON.stringify({ source, machine }), before);
assert.throws(
  () =>
    consumeAnimationMachineRootMotion(
      source,
      initial,
      fixture.target,
      actor,
      2,
    ),
  /next fixed tick/,
);
const output = mkdtempSync(resolve('artifacts/p49-machine-root-consumption-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      source,
      machine,
      target: fixture.target,
      cases,
      checkpoint,
    },
    null,
    2,
  ),
);
console.log(
  'PASS machine root consumption: pre-transition interval, fade, stable extracted origin, child pose, loops and restore: ' +
    output,
);
