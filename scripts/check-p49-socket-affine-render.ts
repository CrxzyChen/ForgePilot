import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { animationPoseMatrix, multiplyAnimationMatrices, animationIdentity } from '../studio/engine-math/animation-math.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-socket-affine-'));
input.output = evidence;
for (const frame of input.frames)
  for (const [i, d] of frame.snapshot.payload.drawables.entries()) {
    const t = d.transform3d;
    const shear = animationIdentity();
    shear[4] = 0.35;
    shear[0] = i === 1 ? -0.8 : 0.8;
    d.worldMatrix = multiplyAnimationMatrices(
      animationPoseMatrix({
        translation: t.position,
        rotation: t.rotation,
        scale: t.scale,
      }),
      shear,
    );
  }
const fixture = join(evidence, 'fixture.json');
writeFileSync(fixture, JSON.stringify(input));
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
assert.notDeepEqual(
  readFileSync(join(evidence, 'layer-0.png')),
  readFileSync(
    join(
      JSON.parse(readFileSync(process.argv[2], 'utf8')).output,
      'layer-0.png',
    ),
  ),
  'Affine transform must change actual pixels',
);
console.log(
  'PASS actual affine shear/reflection rendering across native and Electron: ' +
    evidence,
);
