import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { rebaseAnimationMachineRootMotion } from '../studio/animation/animation-root-motion.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { root, args } = fixture;
const snapshot = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const project = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
);
const scene = JSON.parse(readFileSync(join(root, project.entry.scene), 'utf8'));
const original = scene.objects
  .flatMap(
    (o: { components: { data: Record<string, unknown> }[] }) => o.components,
  )
  .find(
    (c: { data: { animation?: { machine?: { path: string } } } }) =>
      c.data.animation?.machine?.path === args.machine.path,
  ).data.animation;
const draw = snapshot.payload.drawables[0];
snapshot.payload.drawables = [draw];
snapshot.tick = args.simulationTick;
draw.animation = {
  ...original,
  machine: args.machine,
  state: args.machine.checkpoint.state.playback,
};
draw.rootMotion = args.rootMotion;
const source = JSON.parse(readFileSync(join(root, args.path), 'utf8'));
const actor = rebaseAnimationMachineRootMotion(
  source,
  args.machine.checkpoint.state,
  args.rootMotion.target,
  { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
  true,
);
draw.transform3d.position = actor.translation;
draw.transform3d.rotation = actor.rotation;
delete draw.worldMatrix;
const output = mkdtempSync(resolve('artifacts/p49-machine-root-draw-'));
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
      AIGAME_ROOT_DRAW_PROJECT: root,
      AIGAME_ROOT_DRAW_SNAPSHOT: path,
    },
  },
);
writeFileSync(join(output, 'native.log'), native.stdout + native.stderr);
assert.equal(native.status, 0, native.stdout + native.stderr);
console.log(
  'PASS native GPU machine root fade extraction world-pose parity and stale hash rejection: ' +
    output,
);
