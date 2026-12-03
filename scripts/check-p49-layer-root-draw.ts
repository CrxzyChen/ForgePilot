import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { rebaseAnimationLayerRootMotion } from '../studio/animation/animation-layer-root-motion.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p49-layer-root-draw-'));
const snapshot = structuredClone(input.frames[1].snapshot);
const draw = snapshot.payload.drawables[0];
snapshot.payload.drawables = [draw];
const binding = draw.animation,
  layer = binding.layerStack;
const source = JSON.parse(
  readFileSync(join(input.root, binding.sourcePath), 'utf8'),
);
const stack = JSON.parse(readFileSync(join(input.root, layer.path), 'utf8'));
const skin = source.skins.find((s: { id: string }) => s.id === binding.skinId);
const skeleton = source.skeletons.find(
  (s: { id: string }) => s.id === skin.skeletonId,
);
const target = {
  kind: 'bone' as const,
  id: skeleton.bones.find(
    (b: { parentId: string | null }) => b.parentId === null,
  ).id,
};
draw.rootMotion = {
  schemaVersion: '1.0.0',
  sourceHash: layer.sourceHash,
  target,
};
const actor = rebaseAnimationLayerRootMotion(
  source,
  stack,
  layer.state,
  target,
  { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
  true,
);
draw.transform3d.position = actor.translation;
draw.transform3d.rotation = actor.rotation;
delete draw.worldMatrix;
const path = join(output, 'snapshot.json');
writeFileSync(path, JSON.stringify(snapshot, null, 2));
const native = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::root_motion_world_pose_matches',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_ROOT_DRAW_PROJECT: input.root,
      AIGAME_ROOT_DRAW_SNAPSHOT: path,
    },
  },
);
writeFileSync(join(output, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
copyFileSync(join(output,'native-root-extracted.png'),join(output,'layer-0.png'));
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify(
    { root: input.root, output, frames: [{ index: 0, snapshot }] },
    null,
    2,
  ),
);
console.log(
  'PASS native GPU layer root extraction, world pixels and stale hash rejection: ' +
    output,
);
