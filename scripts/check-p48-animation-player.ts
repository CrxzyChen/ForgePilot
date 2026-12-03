import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
import { prepareAnimationImportSnapshot } from '../studio/animation/animation-import-snapshot.ts';
import { planAnimationModel } from '../studio/animation/animation-model-plan.ts';
import { queryAnimationImport } from '../studio/animation/animation-import-query.ts';
import { spawnSync } from 'node:child_process';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { animationModelGpu } from '../studio/animation/animation-model-gpu.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
const root = mkdtempSync(resolve('artifacts/p48-player-animation-'));
mkdirSync(resolve(root, 'animations'));
const prepared = prepareAnimationImportSnapshot({
  bytes: animationPlayerGlb(),
  importId: 'import:player-triangle',
  animationId: 'animation:player-triangle',
  meshResourceId: 'mesh:player-triangle',
  ticksPerSecond: 60,
  missingNormals: 'generate-flat',
});
assert(prepared.bundle && prepared.plan.result);
for (const file of prepared.bundle.files) {
  const path = resolve(root, file.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, file.content);
}
const source = prepared.plan.result.source;
queryAnimationImport(root, {
  descriptorPath: prepared.bundle.descriptorPath,
  expectedDescriptorHash: prepared.bundle.descriptorHash,
});
const modelText = JSON.stringify(
  planAnimationModel({
    imported: prepared.plan.result,
    modelId: 'model:player-triangle',
    name: 'Analytic Player Triangle',
  }).model,
);
writeFileSync(
  resolve(root, 'animations/source.animation.json'),
  JSON.stringify(source),
);
const glb = exportModelGlb(modelText, undefined, undefined, {
  includeSourceVertexIds: true,
});
writeFileSync(resolve(root, 'model.glb'), glb.bytes);
const bounds: Record<string, number[][]> = {};
for (const tick of [0, 60]) {
  const poses = new Map(
    sampleAnimationClip(source, source.clips[0].id, tick, 60).poses.map((p) => [
      p.id,
      p.pose,
    ]),
  );
  const adapted = animationModelGpu(
    source,
    source.skins[0].id,
    modelText,
    poses,
  );
  const points = [
    ...skinAnimationPositions(
      source,
      source.skins[0].id,
      new Map(
        adapted.renderVertexIds.map((id, i) => [
          id,
          adapted.positions[i] as [number, number, number],
        ]),
      ),
      poses,
    ).values(),
  ];
  bounds[tick] = [
    Array.from({ length: 3 }, (_, i) => Math.min(...points.map((p) => p[i]))),
    Array.from({ length: 3 }, (_, i) => Math.max(...points.map((p) => p[i]))),
  ];
}
writeFileSync(resolve(root, 'bounds.json'), JSON.stringify(bounds));
const snapshot = {
  protocolVersion: '3.0.0-preview.1',
  kind: 'render.snapshot',
  sessionId: 'session:animation-test',
  generation: 1,
  sequence: 0,
  tick: 0,
  payload: {
    activeSceneId: 'scene:animation',
    resources: [],
    lights: [],
    cameras: [
      {
        id: 'camera:test',
        space: '3d',
        primary: true,
        transform3d: {
          position: [1, 1, 5],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        verticalFovRadians: Math.PI / 3,
        near: 0.1,
        far: 100,
        clearColor: [0.03, 0.05, 0.075, 1],
      },
    ],
    drawables: [
      {
        id: 'component:strip',
        objectId: 'object:strip',
        space: '3d',
        primitive: 'mesh3d',
        visible: true,
        layer: 0,
        transform3d: {
          position: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        tint: [1, 1, 1, 1],
        asset: {
          id: source.skins[0].meshResourceId,
          kind: 'mesh',
          sourceHash: glb.sourceHash,
          derivedHash: glb.sha256,
          projectPath: 'model.glb',
        },
        animation: {
          schemaVersion: '1.0.0',
          descriptorPath: prepared.bundle.descriptorPath,
          sourcePath: 'animations/source.animation.json',
          skinId: source.skins[0].id,
          state: {
            schemaVersion: '1.0.0',
            instanceId: 'animation-instance:strip',
            animationId: source.animationId,
            clipId: source.clips[0].id,
            simulationTicksPerSecond: 60,
            anchorTick: 0,
            positionTick: 0,
            speed: { numerator: 1, denominator: 1 },
            playing: true,
            loop: false,
          },
        },
      },
    ],
  },
};
writeFileSync(resolve(root, 'snapshot.json'), JSON.stringify(snapshot));
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_draw::tests::renders_scene_animation',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: { ...process.env, AIGAME_ANIMATED_PROJECT: root },
  },
);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  `PASS normal Player snapshot animation at 0/30/60 ticks and pause consistency: ${root}`,
);
