import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { sampleAnimationSockets, type AnimationSocket } from '../studio/animation/animation-sockets.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { composeAnimationPoseLayers } from '../studio/animation/animation-pose-layers.ts';
import { animationIdentity, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const { source } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const original = JSON.stringify(source);
const offset = animationIdentity();
offset[12] = 1;
const socket: AnimationSocket = {
  id: 'socket:hand-tool',
  skeletonId: 'skeleton:body',
  boneId: 'bone:arm',
  offset,
};
const evidence = mkdtempSync(resolve('artifacts/p49-sockets-'));
const cases = [];
for (const tick of [0, 15, 30, 60])
  for (const weight of [0, 0.5, 1]) {
    const base = sampleAnimationClip(source, 'clip:walk', tick, 60).poses;
    const aim = sampleAnimationClip(source, 'clip:aim', tick, 60).poses;
    const poses = composeAnimationPoseLayers(base, [
      {
        id: 'layer:aim',
        mode: 'override',
        weight,
        mask: [{ kind: 'bone', id: 'bone:arm', weight: 1 }],
        poses: aim,
      },
    ]);
    const sampled = sampleAnimationSockets(source, poses, [socket]);
    const position = transformAnimationPoint(sampled[0].matrix, [0, 0, 0]);
    const expected = [
      tick / 10 + Math.cos((weight * Math.PI) / 2),
      1 + Math.sin((weight * Math.PI) / 2),
      0,
    ];
    position.forEach((v, i) =>
      assert(
        Math.abs(v - expected[i]) < 1e-12,
        JSON.stringify({ tick, weight, position, expected }),
      ),
    );
    assert.deepEqual(
      sampleAnimationSockets(
        source,
        JSON.parse(JSON.stringify(poses)),
        JSON.parse(JSON.stringify([socket])),
      ),
      sampled,
    );
    cases.push({
      tick,
      weight,
      position,
      analytic: expected,
      poses,
      expected: sampled,
    });
  }
const poses = sampleAnimationClip(source, 'clip:walk', 0, 60).poses;
for (const sockets of [
  [socket, socket],
  [{ ...socket, boneId: 'bone:missing' }],
  [{ ...socket, skeletonId: 'skeleton:missing' }],
  [{ ...socket, id: 'bad' }],
  Array.from({ length: 257 }, (_, i) => ({ ...socket, id: 'socket:' + i })),
  [{ ...socket, offset: Array(16).fill(0) as AnimationSocket['offset'] }],
]) {
  assert.throws(() => sampleAnimationSockets(source, poses, sockets));
}
assert.throws(() => sampleAnimationSockets(source, [], [socket]));
assert.throws(() =>
  sampleAnimationSockets(source, [...poses, ...poses], [socket]),
);
assert.equal(JSON.stringify(source), original);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', cases }, null, 2),
);
console.log(
  'PASS sampled bone sockets: 12 analytic blended poses, restore and invalid identities/budgets: ' +
    evidence,
);

const definition = {
  schemaVersion: '1.0.0',
  id: 'socket-set:test',
  sockets: [socket],
};
const fixturePath = join(evidence, 'native.json');
writeFileSync(
  fixturePath,
  JSON.stringify({
    source,
    definition,
    cases,
    invalid: [
      { ...definition, extra: true },
      { ...definition, schemaVersion: '9.0.0' },
      { ...definition, sockets: [socket, socket] },
      { ...definition, sockets: [{ ...socket, boneId: 'bone:missing' }] },
      { ...definition, sockets: [{ ...socket, offset: Array(16).fill(0) }] },
    ],
  }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_sockets::tests::matches_typescript_sockets',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_SOCKET_FIXTURE: fixturePath },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native socket admission and 12 final-pose matrices: ' + evidence,
);
