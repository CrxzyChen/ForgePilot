import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, type BrowserWindow, type NativeImage } from 'electron';
import { StudioGameBuildService } from '../workspace/studio-game-build-service.ts';
import type { ModelRecipe } from '../model/model-types.ts';

const grid = 160;
type Mask = Set<number>;
function masks(image: NativeImage) {
  const { width, height } = image.getSize();
  const pixels = image.toBitmap();
  const result: Mask[] = Array.from({ length: 4 }, () => new Set());
  // Perspective projection scales both axes by viewport height. Sample the
  // common central field, without resizing UI or using a replacement renderer.
  for (let y = 0; y < grid; y++)
    for (let x = 0; x < grid; x++) {
      const px = Math.floor(
        width / 2 + ((x + 0.5) / grid - 0.5) * 0.8 * height,
      );
      const py = Math.floor(
        height / 2 + ((y + 0.5) / grid - 0.5) * 0.8 * height,
      );
      assert(px >= 0 && px < width && py >= 0 && py < height);
      const offset = (py * width + px) * 4;
      const b = pixels[offset],
        g = pixels[offset + 1],
        r = pixels[offset + 2];
      const color =
        r > 70 && g < 25 && b < 25
          ? 0
          : g > 70 && r < 25 && b < 25
            ? 1
            : b > 70 && r < 25 && g < 25
              ? 2
              : r > 70 && b > 70 && g < 25
                ? 3
                : -1;
      if (color >= 0) result[color].add(y * grid + x);
    }
  return result;
}
function bounds(mask: Mask) {
  const xs = [...mask].map((p) => p % grid),
    ys = [...mask].map((p) => Math.floor(p / grid));
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}
function compare(left: Mask, right: Mask) {
  assert(
    left.size > 60 && right.size > 60,
    'A colored shape must actually be rendered.',
  );
  const close = (source: Mask, target: Mask) =>
    [...source].filter((p) => {
      const x = p % grid,
        y = Math.floor(p / grid);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (
            x + dx >= 0 &&
            x + dx < grid &&
            y + dy >= 0 &&
            y + dy < grid &&
            target.has(p + dy * grid + dx)
          )
            return true;
        }
      return false;
    }).length / source.size;
  const recall = close(left, right),
    precision = close(right, left);
  const intersection = [...left].filter((p) => right.has(p)).length;
  const iou = intersection / (left.size + right.size - intersection);
  const ratio = left.size / right.size;
  assert(
    recall >= 0.98 &&
      precision >= 0.98 &&
      iou >= 0.8 &&
      ratio >= 0.9 &&
      ratio <= 1.1,
    JSON.stringify({
      recall,
      precision,
      iou,
      ratio,
      left: bounds(left),
      right: bounds(right),
    }),
  );
  return {
    recall,
    precision,
    iou,
    studioSamples: left.size,
    playerSamples: right.size,
  };
}

function colorParity(
  studio: NativeImage,
  player: NativeImage,
  mask: Mask,
  other: Mask,
) {
  const sample = (image: NativeImage) => {
    const { width, height } = image.getSize(),
      bytes = image.toBitmap();
    return (p: number) => {
      const x = Math.floor(
          width / 2 + (((p % grid) + 0.5) / grid - 0.5) * 0.8 * height,
        ),
        y = Math.floor(
          height / 2 +
            ((Math.floor(p / grid) + 0.5) / grid - 0.5) * 0.8 * height,
        );
      const offset = (y * width + x) * 4;
      return Math.max(bytes[offset], bytes[offset + 1], bytes[offset + 2]);
    };
  };
  const a = sample(studio),
    b = sample(player),
    errors: number[] = [];
  for (const p of mask) {
    let interior = true;
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++)
        if (!mask.has(p + y * grid + x) || !other.has(p + y * grid + x))
          interior = false;
    if (interior) errors.push(Math.abs(a(p) - b(p)));
  }
  assert(
    errors.length >= 30,
    'Need actual interior pixels, not only silhouette edges.',
  );
  errors.sort((a, b) => a - b);
  const median = errors[Math.floor(errors.length * 0.5)],
    p95 = errors[Math.floor(errors.length * 0.95)];
  assert(
    median <= 6 && p95 <= 18,
    JSON.stringify({ median, p95, samples: errors.length }),
  );
  return { median, p95, samples: errors.length };
}

/** Developer-controlled shape matrix through actual Studio and packaged Player. */
function textureVariation(image: NativeImage, mask: Mask) {
  const { width, height } = image.getSize(),
    bytes = image.toBitmap();
  const values: number[] = [];
  for (const p of mask) {
    let interior = true;
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++)
        if (!mask.has(p + y * grid + x)) interior = false;
    if (!interior) continue;
    const x = Math.floor(
      width / 2 + (((p % grid) + 0.5) / grid - 0.5) * 0.8 * height,
    );
    const y = Math.floor(
      height / 2 + ((Math.floor(p / grid) + 0.5) / grid - 0.5) * 0.8 * height,
    );
    values.push(bytes[(y * width + x) * 4]);
  }
  assert(
    values.length >= 30,
    'Need interior plane samples for texture evidence.',
  );
  values.sort((a, b) => a - b);
  const range =
    values[Math.floor(values.length * 0.95)] -
    values[Math.floor(values.length * 0.05)];
  assert(
    range >= 12,
    `Expected a visible texture ramp on the uniformly lit plane, got ${range}.`,
  );
  return { range, samples: values.length };
}

export async function verifyModelShapeParity(
  window: BrowserWindow,
  repository: string,
  root: string,
  evidence: string,
) {
  const js = async (code: string) => {
    try {
      return await window.webContents.executeJavaScript(code);
    } catch (error) {
      throw new Error(
        `Shape probe failed in ${code.slice(0, 350)}: ${String(error)}`,
      );
    }
  };
  const recipe: ModelRecipe = {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:shape-parity',
    name: 'Static shape matrix',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      [1, 0, 0, 1],
      [0, 1, 0, 1],
      [0, 0, 1, 1],
      [1, 0, 1, 1],
    ].map((color, i) => ({
      id: `material:shape-${i}`,
      name: `Shape ${i}`,
      baseColor: color as [number, number, number, number],
    })),
    parts: [
      {
        id: 'part:concave',
        name: 'Concave L',
        parentId: null,
        materialId: 'material:shape-0',
        geometry: {
          kind: 'extrusion',
          outline: [
            [-0.5, -0.7],
            [0.5, -0.7],
            [0.5, -0.1],
            [-0.1, -0.1],
            [-0.1, 0.7],
            [-0.5, 0.7],
          ],
          depth: 0.3,
        },
        transform: {
          translation: [-1.3, 0.2, 0],
          rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
          scale: [1, 1, 1],
        },
      },
      {
        id: 'part:sphere',
        name: 'Sphere',
        parentId: null,
        materialId: 'material:shape-1',
        geometry: { kind: 'sphere', radius: 0.5, segments: 24, rings: 12 },
        transform: {
          translation: [0, 0.2, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1.2, 1],
        },
      },
      {
        id: 'part:cylinder',
        name: 'Tilted cylinder',
        parentId: null,
        materialId: 'material:shape-2',
        geometry: {
          kind: 'cylinder',
          radius: 0.35,
          height: 1.25,
          segments: 24,
        },
        transform: {
          translation: [1.3, 0.2, 0],
          rotation: [0, 0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)],
          scale: [1, 0.9, 1],
        },
      },
      {
        id: 'part:plane',
        name: 'Plane',
        parentId: null,
        materialId: 'material:shape-3',
        geometry: { kind: 'plane', size: [1, 0.4] },
        transform: {
          translation: [0, -1, 0],
          rotation: [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
          scale: [1, 1, 1],
        },
      },
    ],
  };
  const textured = process.env.AIGAME_STUDIO_P37_TEXTURE_PARITY === '1';
  if (textured) {
    // Asymmetric sRGB ramp: UV reversal and a missing/white texture must not
    // produce the same image. This fixture is deterministic, not generated art.
    const pixels = Buffer.alloc(16 * 16 * 4);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const offset = (y * 16 + x) * 4;
        pixels.fill(160 + x * 3 + y * 2, offset, offset + 3);
        pixels[offset + 3] = 255;
      }
    const png = nativeImage
      .createFromBitmap(pixels, { width: 16, height: 16 })
      .toPNG();
    const path = 'assets/shape-gradient.png';
    writeFileSync(join(root, path), png);
    const manifestPath = join(root, 'assets/asset-manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.assets.push({
      id: 'image:shape-gradient',
      path,
      kind: 'image',
      status: 'ready',
      mime: 'image/png',
      bytes: png.length,
      sha256: createHash('sha256').update(png).digest('hex'),
    });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    for (const material of recipe.materials)
      material.baseColorTexture = { resourceId: 'image:shape-gradient' };
  }
  const setup = await js(`(async()=>{
    const api=window.aiGameStudio.workspace,unwrap=r=>{if(!r.ok)throw Error(r.error.message);return r.value},ex=async(c,i)=>unwrap(await api.execute(c,i));
    const scene='scenes/binding-ui.scene.json',path='models/shape-parity.model.json',resourceId='mesh:shape-parity';
    await ex('model.create',{path,expectedSourceHash:null,recipe:${JSON.stringify(recipe)}});
    let q=(await ex('model.resource.query',{path,resourceId})).data;
    await ex('model.resource.publish',{path,resourceId,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    q=(await ex('model.resource.query',{path,resourceId})).data;
    const read=()=>api.readText(scene).then(unwrap),doc=JSON.parse((await read()).source);
    for(const o of doc.objects) if(!['test:binding-ui','test:viewport-camera'].includes(o.id))await ex('scene.object.trash',{scene,objectId:o.id});
    for(const [id,position] of [['test:binding-ui',{x:0,y:0,z:0}],['test:viewport-camera',{x:0,y:0,z:8}]]){
      const o=JSON.parse((await read()).source).objects.find(o=>o.id===id);
      await ex('scene.component.update',{scene,objectId:id,componentId:o.components.find(c=>c.type==='core:transform3d').id,data:{position,rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}});
    }
    const file=await read(),o=JSON.parse(file.source).objects.find(o=>o.id==='test:binding-ui');
    await ex('model.resource.bind',{path,resourceId,scene,objectId:o.id,componentId:o.components.find(c=>c.type==='render:mesh3d').id,expectedSceneHash:file.hash,expectedSourceHash:q.sourceHash,expectedManifestHash:q.manifestHash,expectedArtifactHash:q.artifactHash});
    await ex('scene.set_startup',{scene});
    return {hash:q.artifactHash,artifact:q.artifactPath};
  })()`);
  const poses = [];
  for (const pose of [
    {
      name: 'identity',
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
    {
      name: 'oblique',
      rotation: { x: 8, y: 18, z: 7 },
      scale: { x: 1.1, y: 0.85, z: 1.2 },
    },
    {
      name: 'mirrored',
      rotation: { x: 0, y: 15, z: 0 },
      scale: { x: -1, y: 1, z: 1 },
    },
  ]) {
    if (textured) pose.name = `textured-${pose.name}`;
    console.log('[shape-parity] pose', pose.name);
    const update = await js(
      `(async()=>{try{const api=window.aiGameStudio.workspace,scene='scenes/binding-ui.scene.json';const file=await api.readText(scene);if(!file.ok)throw Error(file.error.message);const o=JSON.parse(file.value.source).objects.find(o=>o.id==='test:binding-ui');const data=${JSON.stringify({ position: { x: 0, y: 0, z: 0 }, rotation: pose.rotation, scale: pose.scale })};const r=await api.execute('scene.component.update',{scene,objectId:o.id,componentId:o.components.find(c=>c.type==='core:transform3d').id,data});if(!r.ok)throw Error(r.error.message);return null}catch(error){return String(error)}})()`,
    );
    assert.equal(update, null);
    await js(
      `document.querySelector('.engine-viewport [title="刷新模型资源"]').click();document.querySelector('.engine-viewport [title="重置 Scene 视图 (Home)"]').click()`,
    );
    const deadline = Date.now() + 25000;
    while (
      !(await js(
        `document.querySelector('.engine-viewport[data-engine-viewport="scene"]')?.dataset.modelResourceKeys.includes(${JSON.stringify('mesh:shape-parity@' + setup.hash)})`,
      ))
    ) {
      if (Date.now() >= deadline) {
        writeFileSync(
          join(evidence, 'shape-load-failure.png'),
          (await window.webContents.capturePage()).toPNG(),
        );
        const diagnostic = await js(
          `(()=>{const v=document.querySelector('.engine-viewport[data-engine-viewport="scene"]');return {text:v?.textContent,keys:v?.dataset.modelResourceKeys}})()`,
        );
        assert.fail(
          `Shape resource did not become ready: ${JSON.stringify(diagnostic)}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    const rect = await js(
      `(()=>{const r=document.querySelector('.engine-viewport[data-engine-viewport="scene"]').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const studioImage = await window.webContents.capturePage(rect);
    writeFileSync(
      join(evidence, `shape-matrix-${pose.name}-studio.png`),
      studioImage.toPNG(),
    );
    const studioMasks = masks(studioImage);
    if (textured) {
      textureVariation(studioImage, studioMasks[3]);
      const size = studioImage.getSize();
      const flat = nativeImage.createFromBitmap(
        Buffer.alloc(size.width * size.height * 4, 129),
        size,
      );
      assert.throws(
        () => textureVariation(flat, studioMasks[3]),
        /visible texture ramp/,
        'Uniform texture loss must fail this oracle.',
      );
    }
    const fill = studioMasks.map((mask) => {
      const b = bounds(mask);
      return mask.size / ((b.right - b.left + 1) * (b.bottom - b.top + 1));
    });
    assert(
      fill[0] < 0.82 && fill[1] > 0.6 && fill[1] < 0.88,
      `Concavity and curved silhouette must survive: ${JSON.stringify(fill)}`,
    );
    const sceneTab = await js(
      `document.querySelector('.document-tab-select[aria-selected="true"]').title`,
    );
    await js(
      `document.querySelector('.titlebar-run button[title="运行游戏"]').click()`,
    );
    const gameDeadline = Date.now() + 25000;
    while (
      !(await js(
        `document.querySelector('.engine-viewport[data-engine-viewport="game"]')?.dataset.modelResourceKeys.includes(${JSON.stringify('mesh:shape-parity@' + setup.hash)})`,
      ))
    ) {
      assert(
        Date.now() < gameDeadline,
        'Game Runtime must load the published model.',
      );
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await js(
      `document.querySelector('.titlebar-run button[title="暂停"]').click()`,
    );
    while (
      !(await js(
        `document.querySelector('.game-runtime-editor header [data-status]')?.dataset.status === 'paused'`,
      ))
    ) {
      assert(Date.now() < gameDeadline, 'Game Runtime pause must acknowledge.');
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    const gameSnapshot = await js(
      `(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(r.error.message);return r.value.runtime.renderSnapshot})()`,
    );
    assert.equal(gameSnapshot.protocolVersion, '3.0.0-preview.1');
    assert(gameSnapshot.payload.drawables.length > 0, 'Game frame must contain the fixture geometry.');
    await js(
      `document.querySelector('.engine-viewport[data-engine-viewport="game"]').scrollIntoView({block:'center',inline:'nearest'})`,
    );
    await js(
      'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    const gameRect = await js(
      `(()=>{const r=document.querySelector('.engine-viewport[data-engine-viewport="game"]').getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height)}})()`,
    );
    const gameGeometry = await js(
      `(()=>{const area=document.querySelector('.document-editor').getBoundingClientRect(),view=document.querySelector('.engine-viewport[data-engine-viewport="game"]').getBoundingClientRect(),editor=document.querySelector('.game-runtime-editor');return {inside:view.left>=area.left-1&&view.right<=area.right+1&&view.top>=area.top-1&&view.bottom<=area.bottom+1,horizontalOverflow:editor.scrollWidth>editor.clientWidth+1,areaWidth:area.width,viewportWidth:view.width}})()`,
    );
    assert(
      gameGeometry.inside && !gameGeometry.horizontalOverflow,
      JSON.stringify(gameGeometry),
    );
    const gameImage = await window.webContents.capturePage(gameRect);
    const gameCapture = join(evidence, `shape-matrix-${pose.name}-game.png`);
    writeFileSync(gameCapture, gameImage.toPNG());
    const gameMasks = masks(gameImage);
    const gameTexture = textured
      ? textureVariation(gameImage, gameMasks[3])
      : undefined;
    const gameComparisons = studioMasks.map((mask, index) =>
      compare(mask, gameMasks[index]),
    );
    const gameColors = studioMasks.map((mask, index) =>
      colorParity(studioImage, gameImage, mask, gameMasks[index]),
    );
    await js(
      `document.querySelector('.titlebar-run button[title="停止"]').click()`,
    );
    const stopDeadline = Date.now() + 25000;
    while (
      !(await js(
        `document.querySelector('.game-runtime-editor header [data-status]')?.dataset.status === 'stopped'`,
      ))
    ) {
      assert(Date.now() < stopDeadline, 'Game Runtime stop must acknowledge.');
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    await js(
      `Array.from(document.querySelectorAll('.document-tab-select')).find(tab=>tab.title===${JSON.stringify(sceneTab)}).click()`,
    );
    const builder = new StudioGameBuildService({
      projectRoot: root,
      runtimeExecutablePath: join(
        repository,
        'target/debug/ai-game-player.exe',
      ),
      engineVersion: '0.4.0-preview.1',
    });
    const profiles = [];
    for (const profile of ['development', 'release'] as const) {
      const build = await builder.build(profile),
        capture = join(evidence, `shape-matrix-${pose.name}-${profile}.png`);
      const result = spawnSync(
        join(build.outputDirectory, build.executable),
        [
          '--package',
          join(build.outputDirectory, 'game/player-package.json'),
          '--smoke',
          '3',
          '--smoke-capture',
          capture,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 45000 },
      );
      assert.equal(result.status, 0, result.stderr || result.stdout);
      const report = JSON.parse(result.stdout);
      assert.equal(report.capturedGpuFrame, true);
      const playerImage = nativeImage.createFromPath(capture);
      const playerMasks = masks(playerImage);
      const comparisons = studioMasks.map((mask, index) =>
        compare(mask, playerMasks[index]),
      );
      const b = bounds(playerMasks[0]),
        rectangle: Mask = new Set();
      for (let y = b.top; y <= b.bottom; y++)
        for (let x = b.left; x <= b.right; x++) rectangle.add(y * grid + x);
      assert.throws(
        () => compare(studioMasks[0], rectangle),
        'A filled rectangle substitute must fail this oracle.',
      );
      const colors = studioMasks.map((mask, index) =>
        colorParity(studioImage, playerImage, mask, playerMasks[index]),
      );
      profiles.push({
        profile,
        capture,
        comparisons,
        colors,
        texture: textured
          ? textureVariation(playerImage, playerMasks[3])
          : undefined,
      });
    }
    poses.push({
      pose,
      artifact: setup,
      shapeKinds: recipe.parts.map((p) => p.geometry.kind),
      fill,
      profiles,
      gameViewport: {
        texture: gameTexture,
        geometry: gameGeometry,
        capture: gameCapture,
        comparisons: gameComparisons,
        colors: gameColors,
        pausedSnapshotParity: true,
      },
      actualRuntimeProjectionParity: true,
      independentAcceptance: false,
      result: 'passed',
    });
  }
  const report = {
    textured,
    artifact: setup,
    poses,
    result: 'passed',
    independentAcceptance: false,
  };
  writeFileSync(
    join(evidence, 'shape-matrix.json'),
    JSON.stringify(report, null, 2),
  );
  return report;
}
