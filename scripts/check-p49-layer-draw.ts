import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const mesh = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const template = JSON.parse(readFileSync(process.argv[3], 'utf8')).frames[0]
  .snapshot;
const evidence = mkdtempSync(resolve('artifacts/p49-layer-draw-'));
const root = join(evidence, 'project');
cpSync(mesh.root, root, { recursive: true });
const meshHash = createHash('sha256')
  .update(readFileSync(join(root, mesh.meshPath)))
  .digest('hex');
const frames = [0, 1, 2, 15, 16, 17, 30, 31, 32].map((index) => {
  const c = mesh.cases[index];
  const snapshot = structuredClone(template);
  snapshot.tick = c.tick;
  snapshot.payload.drawables.forEach(
    (drawable: (typeof template.payload.drawables)[number], i: number) => {
      const state = structuredClone(c.state);
      state.instanceId = 'animation-instance:draw-' + i;
      if (i !== 0) state.parameters.upper = 0;
      drawable.animation = {
        schemaVersion: '1.2.0',
        descriptorPath: drawable.animation.descriptorPath,
        sourcePath: mesh.sourcePath,
        skinId: mesh.skinId,
        layerStack: {
          path: c.stackPath,
          sourceHash: mesh.sourceHash,
          stackHash: c.stackHash,
          state,
        },
      };
      drawable.asset.derivedHash = meshHash;
    },
  );
  return { index, snapshot };
});
const fixture = join(evidence, 'fixture.json');
writeFileSync(fixture, JSON.stringify({ root, output: evidence, frames }));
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
console.log(
  'PASS native scene layer bindings: nine two-instance frames, mode/weight differences, exact rebuild and invalid binding rejection: ' +
    evidence,
);
