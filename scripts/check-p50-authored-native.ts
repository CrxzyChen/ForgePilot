import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const evidence = resolve(process.argv[2]);
const root = join(evidence, 'project');
const snapshot = JSON.parse(
  readFileSync(join(evidence, 'snapshot.json'), 'utf8'),
);
snapshot.payload.drawables = snapshot.payload.drawables.filter(
  (d: { animation?: { schemaVersion: string } }) =>
    d.animation?.schemaVersion === '1.3.0',
);
assert.equal(snapshot.payload.drawables.length, 1);
snapshot.payload.cameras = [
  {
    id: 'camera:authored',
    space: '3d',
    primary: true,
    transform3d: {
      position: [0, 1, 4],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    near: 0.01,
    far: 100,
    verticalFovRadians: Math.PI / 3,
    clearColor: [0.031, 0.051, 0.075, 1],
  },
];
writeFileSync(join(root, 'projectSnapshot.json'), JSON.stringify(snapshot));
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::renders_authored_source_without_import',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_AUTHORED_SOURCE_PROJECT: root },
  },
);
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS native authored binding GPU rendering and rejection checks: ' +
    evidence,
);
