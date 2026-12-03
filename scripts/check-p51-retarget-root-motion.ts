import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnimationRetargetResource } from '../studio/animation/animation-retarget-binding.ts';
import { consumeAnimationRetargetRootMotion } from '../studio/animation/animation-retarget-root-motion.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const resource: AnimationRetargetResource = {
  binding: structuredClone(fixture.binding),
  source: JSON.parse(
    readFileSync(
      join(fixture.root, fixture.binding.retarget.sourcePath),
      'utf8',
    ),
  ),
  target: JSON.parse(
    readFileSync(join(fixture.root, fixture.binding.sourcePath), 'utf8'),
  ),
  profile: JSON.parse(
    readFileSync(
      join(fixture.root, fixture.binding.retarget.profilePath),
      'utf8',
    ),
  ),
};
const src = resource.source.skeletons
  .find((s) => s.id === resource.profile.sourceSkeletonId)!
  .bones.find((b) => b.parentId === null)!;
const dst = resource.target.skeletons
  .find((s) => s.id === resource.profile.targetSkeletonId)!
  .bones.find((b) => b.parentId === null)!;
const mapped = resource.profile.mapping.find((m) => m.targetBoneId === dst.id)!;
assert.equal(mapped.sourceBoneId, src.id);
mapped.translationScale = 2;
const clip = resource.source.clips.find(
  (c) => c.id === resource.binding.state.clipId,
)!;
clip.durationTicks = 60;
resource.source.ticksPerSecond = 60;
clip.tracks = [
  {
    id: 'track:root-translation',
    target: { kind: 'bone', id: src.id },
    path: 'translation',
    interpolation: 'LINEAR',
    keys: [
      { id: 'key:start', tick: 0, value: [...src.pose.translation] },
      {
        id: 'key:end',
        tick: 60,
        value: [
          src.pose.translation[0] + 2,
          src.pose.translation[1],
          src.pose.translation[2],
        ],
      },
    ],
  },
];
const state = resource.binding.state;
Object.assign(state, {
  anchorTick: 0,
  positionTick: 0,
  simulationTicksPerSecond: 60,
  playing: true,
  loop: true,
  speed: { numerator: 1, denominator: 1 },
});
const root = { kind: 'bone' as const, id: dst.id };
const identity = {
  translation: [0, 0, 0] as [number, number, number],
  rotation: [0, 0, 0, 1] as [number, number, number, number],
};
const close = (a: number[], b: number[]) =>
  a.forEach((v, i) => assert(Math.abs(v - b[i]) < 1e-8, `${a.join(',')} != ${b.join(',')}`));
for (const tick of [0, 15, 60, 61, 125, 240]) {
  const result = consumeAnimationRetargetRootMotion(
    resource,
    root,
    identity,
    0,
    tick,
  );
  close(result.actor.translation, [tick / 15, 0, 0]);
  close(
    result.sample.poses.find((p) => p.id === root.id)!.pose.translation,
    dst.pose.translation,
  );
}
const before = JSON.stringify(resource);
let actor = identity;
for (let tick = 0; tick < 125; tick++)
  actor = consumeAnimationRetargetRootMotion(
    resource,
    root,
    actor,
    tick,
    tick + 1,
  ).actor;
close(actor.translation, [125 / 15, 0, 0]);
assert.equal(JSON.stringify(resource), before);
const split = consumeAnimationRetargetRootMotion(
  resource,
  root,
  identity,
  0,
  47,
).actor;
const restored = consumeAnimationRetargetRootMotion(
  JSON.parse(before),
  root,
  JSON.parse(JSON.stringify(split)),
  47,
  125,
).actor;
close(restored.translation, actor.translation);
state.playing = false;
close(
  consumeAnimationRetargetRootMotion(resource, root, identity, 0, 60).actor
    .translation,
  [0, 0, 0],
);
state.playing = true;
state.speed = { numerator: 2, denominator: 1 };
close(
  consumeAnimationRetargetRootMotion(resource, root, identity, 0, 60).actor
    .translation,
  [8, 0, 0],
);
state.speed = { numerator: 1, denominator: 1 };
state.loop = false;
close(
  consumeAnimationRetargetRootMotion(resource, root, identity, 0, 120).actor
    .translation,
  [4, 0, 0],
);
state.loop = true;
clip.tracks.push({
  id: 'track:root-turn',
  target: { kind: 'bone', id: src.id },
  path: 'rotation',
  interpolation: 'LINEAR',
  keys: [
    { id: 'key:turn-start', tick: 0, value: [0, 0, 0, 1] },
    { id: 'key:turn-end', tick: 60, value: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
  ],
});
const turn = consumeAnimationRetargetRootMotion(
  resource,
  root,
  identity,
  0,
  240,
);
close(turn.actor.translation, [0, 0, 0]);
actor = identity;
for (let tick = 0; tick < 240; tick++)
  actor = consumeAnimationRetargetRootMotion(
    resource,
    root,
    actor,
    tick,
    tick + 1,
  ).actor;
close(actor.translation, turn.actor.translation);
assert(Math.abs(actor.rotation[3]) > 1 - 1e-8);
assert.throws(
  () =>
    consumeAnimationRetargetRootMotion(
      resource,
      { kind: 'node', id: root.id },
      identity,
      0,
      1,
    ),
  /target skeleton root/,
);
assert.throws(
  () => consumeAnimationRetargetRootMotion(resource, root, identity, 3, 2),
  /interval/,
);
dst.pose.scale = [2, 2, 2];
assert.throws(
  () => consumeAnimationRetargetRootMotion(resource, root, identity, 0, 1),
  /unit target root scale/,
);
console.log(
  'PASS target-proportioned root translation, extraction, 4-cycle turning, pause/speed/clamp, split restore and invalid roots',
);
