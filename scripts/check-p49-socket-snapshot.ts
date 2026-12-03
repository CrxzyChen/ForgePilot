import { sceneSocketAttachments, projectSceneSocketSnapshot, parseAnimationSocketBinding } from '../studio/animation/animation-socket-binding.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  cpSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { projectSocketSnapshot } from '../studio/animation/animation-socket-snapshot.ts';
import { animationIdentity } from '../studio/engine-math/animation-math.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-socket-snapshot-')),
  root = join(evidence, 'project');
cpSync(input.root, root, { recursive: true });
const first = input.frames[0].snapshot.payload.drawables[0],
  second = input.frames[0].snapshot.payload.drawables[1];
const source = JSON.parse(
  readFileSync(join(root, first.animation.sourcePath), 'utf8'),
);
const skin = source.skins.find(
    (s: { id: string }) => s.id === first.animation.skinId,
  ),
  skeleton = source.skeletons.find(
    (s: { id: string }) => s.id === skin.skeletonId,
  );
const socketPath = 'animations/sockets/scene-test.sockets.json';
mkdirSync(join(root, 'animations/sockets'), { recursive: true });
const socketText = JSON.stringify({
  schemaVersion: '1.0.0',
  id: 'socket-set:scene-test',
  sockets: [
    {
      id: 'socket:tip',
      skeletonId: skeleton.id,
      boneId: skeleton.bones.at(-1).id,
      offset: animationIdentity(),
    },
  ],
});
writeFileSync(join(root, socketPath), socketText);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const localMatrix = animationIdentity();
localMatrix[0] = localMatrix[5] = localMatrix[10] = 0.3;
localMatrix[12] = 0.7;
const attachment = {
  objectId: second.objectId,
  ownerObjectId: first.objectId,
  ownerComponentId: first.id,
  socketId: 'socket:tip',
  socketPath,
  sourceHash: first.animation.layerStack.sourceHash,
  socketHash: hash(socketText),
  localMatrix,
};
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return { path, source, hash: hash(source) };
};
const { objectId: _objectId, ...socketBinding } = attachment;
const scene: SceneDocument = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'scene:socket-test',
  name: 'Socket scene',
  space: '3d',
  objects: [first, second].map((d, i) => ({
    id: d.objectId,
    name: 'Mesh ' + i,
    enabled: true,
    parentId: null,
    order: i,
    components: [
      {
        id: d.id,
        type: 'render:mesh3d',
        enabled: true,
        data: {
          animation: d.animation,
          mesh: d.asset.id,
          ...(i === 1
            ? { socketBinding: { schemaVersion: '1.0.0', ...socketBinding } }
            : {}),
        },
      },
    ],
  })),
};
const scenePath = join(root, 'socket-test.scene.json');
writeFileSync(scenePath, JSON.stringify(scene));
const reopened: SceneDocument = JSON.parse(readFileSync(scenePath, 'utf8'));
const extracted = sceneSocketAttachments(reopened);
assert.equal(extracted.length, 1);
assert.equal(extracted[0].objectId, second.objectId);
assert.throws(() =>
  parseAnimationSocketBinding({
    ...socketBinding,
    schemaVersion: '1.0.0',
    extra: true,
  }),
);
const disabled = structuredClone(scene);
disabled.objects[1].components[0].enabled = false;
assert.deepEqual(sceneSocketAttachments(disabled), []);
const badOwner = structuredClone(scene);
badOwner.objects[0].enabled = false;
assert.throws(() => sceneSocketAttachments(badOwner));
const original = JSON.stringify(input);
const frames = input.frames.map(
  (f: {
    index: number;
    snapshot: Parameters<typeof projectSocketSnapshot>[0];
  }) => ({
    index: f.index,
    snapshot: projectSceneSocketSnapshot(f.snapshot, reopened, read),
  }),
);
assert.equal(JSON.stringify(input), original);
assert.notDeepEqual(
  frames[0].snapshot.payload.drawables[1].worldMatrix,
  frames[2].snapshot.payload.drawables[1].worldMatrix,
);
assert.deepEqual(
  projectSocketSnapshot(
    JSON.parse(JSON.stringify(input.frames[0].snapshot)),
    JSON.parse(JSON.stringify([attachment])),
    read,
  ),
  frames[0].snapshot,
);
for (const bad of [
  { ...attachment, ownerComponentId: 'component:missing' },
  { ...attachment, sourceHash: '0'.repeat(64) },
  { ...attachment, socketId: 'socket:missing' },
])
  assert.throws(() =>
    projectSocketSnapshot(input.frames[0].snapshot, [bad], read),
  );
assert.equal(readFileSync(join(root, socketPath), 'utf8'), socketText);
const fixture = join(evidence, 'fixture.json');
writeFileSync(
  fixture,
  JSON.stringify({
    root,
    output: evidence,
    frames,
    assertFollowerVisible: true,
  }),
);
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::renders_layer_binding',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_LAYER_DRAW_FIXTURE: fixture },
  },
);
writeFileSync(join(evidence, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
const electron = spawnSync(
  process.execPath,
  ['scripts/check-p49-layer-viewport.ts', fixture],
  { encoding: 'utf8', windowsHide: true, timeout: 120000 },
);
writeFileSync(
  join(evidence, 'electron.log'),
  electron.stdout + electron.stderr,
);
assert.equal(electron.status, 0, electron.stdout + electron.stderr);
console.log(
  'PASS project socket snapshot resolution, nine native/Electron follow frames, immutable inputs and restore: ' +
    evidence,
);
