import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationSourceTick } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
const elbow = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.equal(elbow.status, 'PASS');
const output = mkdtempSync(resolve('artifacts/p51-elbow-native-'));
const scenarios = ['original', 'edited'].map((kind) => {
  const root = join(output, kind);
  cpSync(elbow.root, root, {
    recursive: true,
    filter: (p) =>
      !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
  });
  if (kind === 'edited') {
    const prior = readFileSync(join(root, elbow.sourcePath));
    const preview = callImportMcp<{ operations: unknown[] }>(
      root,
      'animation.preview',
      {
        path: elbow.sourcePath,
        expectedSourceHash: createHash('sha256').update(prior).digest('hex'),
        source: JSON.parse(
          readFileSync(
            join(dirname(process.argv[2]), 'edited.animation.json'),
            'utf8',
          ),
        ),
      },
    );
    const proposal = callImportMcp<{ id: string; proposalHash: string }>(
      root,
      'change.propose',
      {
        summary: 'Native continuous elbow weight acceptance',
        operations: preview.operations,
      },
    );
    callImportMcp(root, 'change.apply', proposal);
  }
  const source = parseAnimationSource(
    readFileSync(join(root, elbow.sourcePath), 'utf8'),
  );
  const skin = source.skins[0],
    asset = elbow.asset;
  const vertices = linkAnimationMesh(source, skin.id, {
    id: asset.id,
    source: readFileSync(join(root, asset.source.path), 'utf8'),
  });
  const snapshot = structuredClone(base.full.renderSnapshot);
  const drawable = snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
  snapshot.payload.drawables = [drawable];
  drawable.asset = {
    id: asset.id,
    kind: 'mesh',
    projectPath: asset.path,
    derivedHash: asset.sha256,
    sourceHash: asset.sha256,
    variant: 'default',
  };
  drawable.animation = {
    schemaVersion: '1.3.0',
    descriptorPath: null,
    sourcePath: elbow.sourcePath,
    skinId: skin.id,
    state: {
      schemaVersion: '1.0.0',
      instanceId: 'animation-instance:elbow-native',
      animationId: source.animationId,
      clipId: source.clips[0].id,
      simulationTicksPerSecond: 60,
      anchorTick: 0,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: false,
    },
  };
  snapshot.payload.cameras = [
    {
      id: 'camera:elbow-native',
      space: '3d',
      primary: true,
      transform3d: {
        position: [-0.35, 1, 3],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      near: 0.01,
      far: 100,
      verticalFovRadians: Math.PI / 3,
      clearColor: [0.031, 0.051, 0.075, 1],
    },
  ];
  const cases = [0, 15, 30].map((tick) => ({
    tick,
    positions: Object.fromEntries(
      skinAnimationPositions(
        source,
        skin.id,
        vertices,
        new Map(
          sampleAnimationSourceTick(
            source,
            source.clips[0].id,
            tick,
            false,
          ).poses.map((p) => [p.id, p.pose]),
        ),
      ),
    ),
  }));
  return {
    kind,
    root,
    sourcePath: elbow.sourcePath,
    skinId: skin.id,
    meshPath: asset.path,
    meshId: asset.id,
    partId: skin.meshPartId,
    snapshot,
    cases,
  };
});
const fixture = join(output, 'fixture.json');
writeFileSync(fixture, JSON.stringify({ output, scenarios }));
console.log(
  'Checking native GPU vertices, continuous elbow images and reconstruction.',
);
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_elbow_test::continuous_elbow',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_ELBOW_FIXTURE: fixture },
  },
);
writeFileSync(join(output, 'native.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status: 'PASS', fixture, sourceEvidence: resolve(process.argv[2]) },
    null,
    2,
  ),
);
console.log(
  'PASS original/edited continuous elbow native GPU vertices, images and reconstruction: ' +
    output,
);
