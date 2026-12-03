import assert from 'node:assert/strict';
import { constrainRootMotionTranslation } from '../studio/animation/animation-root-motion-collision.js';
const transform = (x: number) => ({
  id: `transform:${x}`,
  type: 'core:transform3d',
  enabled: true,
  data: { position: { x, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } },
});
const actor = {
  id: 'object:actor',
  enabled: true,
  components: [
    transform(0),
    {
      id: 'collider:actor',
      type: 'physics:collider3d',
      enabled: true,
      data: {
        size: { x: 1, y: 1, z: 1 },
        offset: { x: 0.25, y: 0, z: 0 },
        isTrigger: false,
      },
    },
    {
      id: 'body:actor',
      type: 'physics:rigidbody3d',
      enabled: true,
      data: { bodyType: 'kinematic' },
    },
  ],
};
const wall = {
  id: 'object:wall',
  enabled: true,
  components: [
    transform(3),
    {
      id: 'collider:wall',
      type: 'physics:collider3d',
      enabled: true,
      data: { size: { x: 0.1, y: 10, z: 10 }, isTrigger: false },
    },
  ],
};
const result = constrainRootMotionTranslation(
  actor,
  [actor, wall],
  [100, 2, 0],
);
assert(Math.abs(result.position[0] - 2.2) < 1e-10);
assert.equal(result.position[1], 2);
const trigger = structuredClone(wall);
assert('isTrigger' in trigger.components[1].data);
trigger.components[1].data.isTrigger = true;
assert.deepEqual(
  constrainRootMotionTranslation(actor, [actor, trigger], [100, 2, 0]).position,
  [100, 2, 0],
);
const disabled = structuredClone(wall);
disabled.enabled = false;
assert.deepEqual(
  constrainRootMotionTranslation(actor, [actor, disabled], [100, 0, 0])
    .position,
  [100, 0, 0],
);
disabled.enabled = true;
disabled.components[1].enabled = false;
assert.deepEqual(
  constrainRootMotionTranslation(actor, [actor, disabled], [100, 0, 0])
    .position,
  [100, 0, 0],
);
const dynamic = structuredClone(actor);
const unbounded = { ...actor, components: [transform(0)] };
assert.deepEqual(
  constrainRootMotionTranslation(unbounded, [unbounded, wall], [100, 2, 0]),
  { position: [100, 2, 0], hits: [] },
);
const sensor = structuredClone(actor);
assert('isTrigger' in sensor.components[1].data);
sensor.components[1].data.isTrigger = true;
assert.deepEqual(
  constrainRootMotionTranslation(sensor, [sensor, wall], [100, 2, 0]).position,
  [100, 2, 0],
);
assert('bodyType' in dynamic.components[2].data);
dynamic.components[2].data.bodyType = 'dynamic';
assert.throws(
  () => constrainRootMotionTranslation(dynamic, [dynamic, wall], [1, 0, 0]),
  /KINEMATIC/,
);
console.log(
  'PASS root collision scene adapter: offset, wall slide, trigger, disabled objects/components and dynamic rejection',
);
