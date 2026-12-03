import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharpFactory from 'sharp';
import { neutralAnimationGlb } from './r10/neutral-animation-glb.ts';
import { prepareAnimationImportSnapshot } from '../studio/animation/animation-import-snapshot.ts';
import { planAnimationModel } from '../studio/animation/animation-model-plan.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';

const sharp = sharpFactory as (path: string) => {
  removeAlpha(): {
    raw(): {
      toBuffer(options: { resolveWithObject: true }): Promise<{
        data: Buffer;
        info: { width: number; height: number; channels: number };
      }>;
    };
  };
};

const root = evidenceRun('r10-animation-fixture');
const executable = resolve('target/release/ai-game-player.exe');
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const runs = [];
const referenceMasks = new Map<number, string>();
for (const materials of [1, 4, 8]) {
  const directory = join(root, `materials-${materials}`);
  mkdirSync(directory);
  const bytes = neutralAnimationGlb(materials);
  assert.deepEqual(bytes, neutralAnimationGlb(materials));
  const prepared = prepareAnimationImportSnapshot({
    bytes,
    importId: 'import:r10-grid',
    animationId: 'animation:r10-grid',
    meshResourceId: 'mesh:r10-grid',
    ticksPerSecond: 60,
    missingNormals: 'reject',
  });
  assert(prepared.bundle && prepared.plan.result);
  for (const file of prepared.bundle.files) {
    const path = join(directory, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.content);
  }
  const source = prepared.plan.result.source;
  assert.equal(source.skins.length, materials);
  assert.equal(
    source.skins.reduce((sum, skin) => sum + skin.vertices.length, 0),
    1536,
  );
  const model = planAnimationModel({
    imported: prepared.plan.result,
    modelId: 'model:r10-grid',
    name: 'R10 neutral skinned grid',
  }).model;
  assert(model);
  mkdirSync(join(directory, 'animations'));
  writeFileSync(
    join(directory, 'animations/source.animation.json'),
    JSON.stringify(source),
  );
  const drawables = source.skins.flatMap((skin, part) => {
    const partModel = {
      ...model,
      parts: model.parts.filter((p) => p.id === skin.meshPartId),
    };
    assert.equal(partModel.parts.length, 1);
    const glb = exportModelGlb(
      JSON.stringify(partModel),
      undefined,
      undefined,
      { includeSourceVertexIds: true },
    );
    const path = `part-${part}.glb`;
    writeFileSync(join(directory, path), glb.bytes);
    return [0, 1].map((actor) => ({
      id: `mesh:${actor}:${part}`,
      objectId: `actor:${actor}`,
      space: '3d',
      primitive: 'mesh3d',
      visible: true,
      layer: 0,
      transform3d: {
        position: [actor === 0 ? -1.25 : 1.25, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      tint: [1, 1, 1, 1],
      asset: {
        id: skin.meshResourceId,
        kind: 'mesh',
        sourceHash: glb.sourceHash,
        derivedHash: glb.sha256,
        projectPath: path,
      },
      animation: {
        schemaVersion: '1.0.0',
        descriptorPath: prepared.bundle!.descriptorPath,
        sourcePath: 'animations/source.animation.json',
        skinId: skin.id,
        state: {
          schemaVersion: '1.0.0',
          instanceId: `animation-instance:${actor}`,
          animationId: source.animationId,
          clipId: source.clips[0].id,
          simulationTicksPerSecond: 60,
          anchorTick: 0,
          positionTick: actor * 30,
          speed: { numerator: 1, denominator: 1 },
          playing: true,
          loop: false,
        },
      },
    }));
  });
  const snapshots = [];
  for (const tick of [0, 30]) {
    const snapshot = {
      protocolVersion: '3.0.0-preview.1',
      kind: 'render.snapshot',
      sessionId: 'session:r10-grid',
      generation: 1,
      sequence: tick,
      tick,
      payload: {
        activeSceneId: 'scene:r10-grid',
        resources: [],
        lights: [],
        drawables,
        cameras: [
          {
            id: 'camera:r10-grid',
            space: '3d',
            primary: true,
            transform3d: {
              position: [0, 0, 6],
              rotation: [0, 0, 0, 1],
              scale: [1, 1, 1],
            },
            verticalFovRadians: 1.0471975512,
            near: 0.1,
            far: 100,
            clearColor: [0.03, 0.05, 0.075, 1],
          },
        ],
      },
    };
    const snapshotPath = join(directory, `tick-${tick}.json`);
    const output = join(directory, `tick-${tick}.png`);
    writeFileSync(snapshotPath, JSON.stringify(snapshot));
    const started = performance.now();
    const child = spawnSync(
      executable,
      [
        '--render-snapshot',
        snapshotPath,
        '--asset-root',
        directory,
        '--output',
        output,
        '--width',
        '1280',
        '--height',
        '720',
      ],
      {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 90000,
        env: { ...process.env, AIGAME_ANIMATION_PROFILE: '1' },
      },
    );
    writeFileSync(
      join(directory, `tick-${tick}.stdout.txt`),
      child.stdout ?? '',
    );
    writeFileSync(
      join(directory, `tick-${tick}.stderr.txt`),
      child.stderr ?? '',
    );
    assert.equal(child.status, 0, child.stderr);
    const elapsedMs = performance.now() - started;
    const { data, info } = await sharp(output)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 1280);
    assert.equal(info.height, 720);
    const visible = [0, 0];
    const mask = Buffer.alloc(info.width * info.height);
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * info.channels;
        // Blue is identical in all materials; green intentionally changes.
        // Using green here would misclassify antialiased boundary pixels.
        if (data[i + 2] > 80) {
          visible[x < 640 ? 0 : 1]++;
          mask[y * info.width + x] = 1;
        }
      }
    assert(
      visible.every((count) => count > 10000),
      'Both actors must render',
    );
    const silhouetteHash = hash(mask);
    if (materials === 1) referenceMasks.set(tick, silhouetteHash);
    else
      assert.equal(
        silhouetteHash,
        referenceMasks.get(tick),
        'Material partition must preserve visible geometry',
      );
    snapshots.push({
      tick,
      elapsedMs,
      visiblePixels: visible,
      imageHash: hash(readFileSync(output)),
      silhouetteHash,
      snapshotHash: hash(readFileSync(snapshotPath)),
    });
  }
  assert.notEqual(
    snapshots[0].imageHash,
    snapshots[1].imageHash,
    'Animation must change the rendered image',
  );
  runs.push({
    materials,
    actors: 2,
    verticesPerActor: 1536,
    bonesPerActor: 16,
    sourceHash: hash(bytes),
    snapshots,
  });
  console.log(`PASS ${materials} materials, two actors, two animation ticks`);
}
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      kind: 'r10-animation-fixture',
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      executableHash: hash(readFileSync(executable)),
      generatorHash: hash(readFileSync('scripts/r10/neutral-animation-glb.ts')),
      runs,
      limitations: [
        'Analytic articulated grid, not final character art',
        'Separate cold renderer process per snapshot; elapsed is not frame time',
        'No warm residency or work-counter assertions yet',
      ],
    },
    null,
    2,
  ),
);
console.log(`Evidence: ${root}`);
