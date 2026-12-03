import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveAnimationSocketAttachments } from '../studio/animation/animation-socket-follow.ts';
import { animationIdentity, animationPoseMatrix, transformAnimationPoint } from '../studio/engine-math/animation-math.ts';
const authored = new Map(
  ['object:arm', 'object:tool', 'object:tip'].map((id) => [
    id,
    animationIdentity(),
  ]),
);
authored.get('object:arm')![12] = 10;
authored.get('object:arm')![0] = 2;
const bind = animationIdentity();
bind[12] = 3;
const bone = animationPoseMatrix({
  translation: [3, 1, 0],
  rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2],
  scale: [1, 1, 1],
});
const local = animationIdentity();
local[12] = 1;
const owners = [
  {
    objectId: 'object:arm',
    bindMatrix: bind,
    sockets: [{ id: 'socket:hand', matrix: bone }],
  },
  {
    objectId: 'object:tool',
    bindMatrix: animationIdentity(),
    sockets: [{ id: 'socket:end', matrix: local }],
  },
];
const attachments = [
  {
    objectId: 'object:tool',
    ownerObjectId: 'object:arm',
    socketId: 'socket:hand',
    localMatrix: local,
  },
  {
    objectId: 'object:tip',
    ownerObjectId: 'object:tool',
    socketId: 'socket:end',
    localMatrix: animationIdentity(),
  },
];
const before = JSON.stringify({ authored: [...authored], owners, attachments });
const result = resolveAnimationSocketAttachments(authored, owners, attachments);
const point = transformAnimationPoint(result.get('object:tool')!, [0, 0, 0]);
[10, 2, 0].forEach((v, i) => assert(Math.abs(v - point[i]) < 1e-12));
const tip = transformAnimationPoint(result.get('object:tip')!, [0, 0, 0]);
[10, 3, 0].forEach((v, i) => assert(Math.abs(v - tip[i]) < 1e-12));
assert.deepEqual(
  resolveAnimationSocketAttachments(
    authored,
    [...owners].reverse(),
    [...attachments].reverse(),
  ),
  result,
);
assert.equal(
  JSON.stringify({ authored: [...authored], owners, attachments }),
  before,
);
const shear = animationIdentity();
shear[4] = 0.75;
const sheared = resolveAnimationSocketAttachments(
  authored,
  [
    {
      ...owners[0],
      bindMatrix: animationIdentity(),
      sockets: [{ id: 'socket:hand', matrix: shear }],
    },
  ],
  [attachments[0]],
);
assert.equal(
  sheared.get('object:tool')![4],
  1.5,
  'Preserve shear under owner scale',
);
assert.throws(() =>
  resolveAnimationSocketAttachments(authored, owners, [
    ...attachments,
    attachments[0],
  ]),
);
assert.throws(() =>
  resolveAnimationSocketAttachments(authored, owners, [
    { ...attachments[0], ownerObjectId: 'object:missing' },
  ]),
);
assert.throws(() =>
  resolveAnimationSocketAttachments(authored, owners, [
    { ...attachments[0], ownerObjectId: 'object:tool', socketId: 'socket:end' },
  ]),
);
const evidence = mkdtempSync(resolve('artifacts/p49-socket-follow-'));
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    { status: 'PASS', result: [...result], sheared: [...sheared] },
    null,
    2,
  ),
);
console.log(
  'PASS socket follow: bind-space conversion, chained owners, scale/shear, order independence and cycles: ' +
    evidence,
);
