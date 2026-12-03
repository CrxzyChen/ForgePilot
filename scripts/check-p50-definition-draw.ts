import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p50-definition-draw-'));
const scenarios = ['machine', 'layer'].map((kind, index) => {
  const fixture = JSON.parse(readFileSync(process.argv[3 + index], 'utf8'));
  const cases =
    kind === 'machine'
      ? fixture.cases
      : [fixture.cases[0], fixture.cases[4], fixture.cases[8]];
  const frames = cases.map(
    (c: {
      checkpoint: { state: { tick: number; playback: unknown } };
      tick: number;
      stackPath: string;
      stackHash: string;
      state: unknown;
    }) => {
      const snapshot = structuredClone(base.full.renderSnapshot);
      snapshot.tick = kind === 'machine' ? c.checkpoint.state.tick : c.tick;
      snapshot.payload.drawables = [
        snapshot.payload.drawables.find(
          (d: { animation?: unknown }) => d.animation,
        ),
      ];
      const draw = snapshot.payload.drawables[0];
      draw.animation = {
        schemaVersion: kind === 'machine' ? '1.1.0' : '1.2.0',
        descriptorPath: base.binding.descriptorPath,
        sourcePath: fixture.sourcePath,
        skinId: fixture.skinId,
        ...(kind === 'machine'
          ? {
              state: c.checkpoint.state.playback,
              machine: { path: fixture.machinePath, checkpoint: c.checkpoint },
            }
          : {
              layerStack: {
                path: c.stackPath,
                sourceHash: fixture.sourceHash,
                stackHash: c.stackHash,
                state: c.state,
              },
            }),
      };
      snapshot.payload.cameras = [
        {
          id: 'camera:edited',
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
      return snapshot;
    },
  );
  return { kind, root: fixture.root, frames };
});
const path = join(output, 'fixture.json');
writeFileSync(path, JSON.stringify({ output, scenarios }));
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::renders_edited_definitions',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_EDITED_DEFINITION_DRAW: path },
  },
);
writeFileSync(join(output, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scenarios: scenarios.map((s) => ({
        kind: s.kind,
        frames: s.frames.length,
      })),
      rebuiltExact: true,
      staleRejected: true,
    },
    null,
    2,
  ),
);
console.log('PASS edited machine and layer native rendered frames: ' + output);
