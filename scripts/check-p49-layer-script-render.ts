import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const input = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const reference = JSON.parse(readFileSync(process.argv[3], 'utf8')).frames[0]
  .snapshot;
const evidence = mkdtempSync(resolve('artifacts/p49-layer-script-render-'));
// Preserve every actual script animation checkpoint. Supply a fixed observation
// camera and separate the two meshes without changing their animation states.
for (const frame of input.frames) {
  frame.snapshot.payload.cameras = structuredClone(reference.payload.cameras);
  frame.snapshot.payload.lights = structuredClone(reference.payload.lights);
  if (!input.preserveTransforms)
    frame.snapshot.payload.drawables.forEach(
      (d: { transform3d: unknown }, i: number) => {
        d.transform3d = structuredClone(
          reference.payload.drawables[i].transform3d,
        );
      },
    );
}
input.output = evidence;
input.scenario = 'script';
const fixture = join(evidence, 'fixture.json');
writeFileSync(fixture, JSON.stringify(input));
const run = spawnSync(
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
writeFileSync(join(evidence, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
const viewport = spawnSync(
  process.execPath,
  ['scripts/check-p49-layer-viewport.ts', fixture],
  { encoding: 'utf8', windowsHide: true, timeout: 120000 },
);
writeFileSync(
  join(evidence, 'viewport.log'),
  viewport.stdout + viewport.stderr,
);
assert.equal(viewport.status, 0, viewport.stdout + viewport.stderr);
console.log(
  'PASS actual script snapshots across native and Electron rendering: ' +
    evidence,
);
