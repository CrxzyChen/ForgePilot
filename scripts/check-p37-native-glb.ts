import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import type { ModelRecipe } from '../studio/model/model-types.ts';
import { modelPng } from './fixtures/model-png.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

// Developer-owned fixture, not evidence of independent Copilot game creation.
const scratch = mkdtempSync(resolve('artifacts/r6-native-glb-'));
const source = resolve('fixtures/authoring/collect-room-3d');
const root = join(scratch, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (path) =>
    !relative(source, path)
      .split(/[\\/]/u)
      .some((part) =>
        ['out', '.git', '.studio', 'node_modules'].includes(part),
      ),
});
const player = resolve('target/debug/ai-game-player.exe');
const recipe: ModelRecipe = {
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:gpu-test',
  name: 'Two material test',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'material:red',
      name: 'Embedded red texture',
      baseColor: [1, 1, 1, 1],
      baseColorTexture: { resourceId: 'image:red' },
    },
    { id: 'material:green', name: 'Green factor', baseColor: [0, 1, 0, 1] },
  ],
  parts: [-1, 1].map((side) => ({
    id: side < 0 ? 'part:left' : 'part:right',
    name: side < 0 ? 'Left' : 'Right',
    parentId: null,
    materialId: side < 0 ? 'material:red' : 'material:green',
    geometry: { kind: 'box', size: [0.8, 1.8, 0.8] },
    transform: {
      translation: [side * 0.55, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
  })),
};
const glb = exportModelGlb(JSON.stringify(recipe), {
  images: new Map([
    ['image:red', { bytes: modelPng(3, 255, 3), mimeType: 'image/png' }],
  ]),
  inspectorExecutable: player,
});
const assetPath = 'assets/imported/material-test.glb';
writeFileSync(join(root, assetPath), glb.bytes);
const manifestPath = join(root, 'assets/asset-manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
Object.assign(manifest.assets[0], {
  path: assetPath,
  mime: 'model/gltf-binary',
  bytes: glb.bytes.length,
  sha256: glb.sha256,
});
writeFileSync(manifestPath, JSON.stringify(manifest));
const scenePath = join(root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
for (const object of scene.objects) {
  if (object.id.startsWith('collect:item-')) {
    // No object material: the GLB's own colors must not receive a default grey tint.
    object.components = object.components.filter(
      (component: { type: string }) => component.type !== 'render:material',
    );
  }
}
writeFileSync(scenePath, JSON.stringify(scene));
const service = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: player,
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const build = await service.build('development');
assert(build.reachability.assets.includes(assetPath));
const executable = join(build.outputDirectory, build.executable);
const packagePath = join(build.outputDirectory, 'game/player-package.json');
const run = (args: string[]) =>
  spawnSync(executable, ['--package', packagePath, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 45000,
  });
const verify = run(['--verify']);
assert.equal(verify.status, 0, verify.stderr || verify.stdout);
assert.equal(JSON.parse(verify.stdout).validatedMeshCount, 1);
const capture = join(scratch, 'gpu.png');
const smoke = run(['--smoke', '3', '--smoke-capture', capture]);
assert.equal(smoke.status, 0, smoke.stderr || smoke.stdout);
const report = JSON.parse(smoke.stdout);
assert.equal(report.capturedGpuFrame, true);
assert.equal(report.renderer, 'wgpu-surface');
assert.equal(report.framesPresented, 3);
assert(readFileSync(capture).length > 1000);
const frame = readRgbaCapture(capture);
let redPixels = 0,
  greenPixels = 0;
for (let i = 0; i < frame.pixels.length; i += 4) {
  const r = frame.pixels[i]!,
    g = frame.pixels[i + 1]!,
    b = frame.pixels[i + 2]!;
  if (r > 80 && g < 15 && b < 15) redPixels++;
  if (g > 80 && r < 15 && b < 15) greenPixels++;
}
assert(redPixels > 300, `Embedded red texture missing: ${redPixels}`);
assert(greenPixels > 300, `Green part material missing: ${greenPixels}`);
// Compare the same authoritative tick through the shared GPU pipeline, not
// merely existence of a PNG (the previous CPU path silently skipped Mesh3D).
const observationPath = join(scratch, 'runtime-observation.json');
const observed = run(['--observe-runtime', observationPath]);
assert.equal(observed.status, 0, observed.stderr);
const observation = JSON.parse(readFileSync(observationPath, 'utf8'));
assert.equal(observation.tick, 1);
const snapshotPath = join(scratch, 'snapshot.json');
writeFileSync(snapshotPath, JSON.stringify(observation.renderSnapshot));
const nativeFixed = join(scratch, 'native-tick-1.png');
const nativeResult = run([
  '--smoke',
  '1',
  '--smoke-tick',
  '1',
  '--smoke-capture',
  nativeFixed,
]);
assert.equal(nativeResult.status, 0, nativeResult.stderr);
const offscreenPath = join(scratch, 'offscreen', 'tick-1.png');
const renderArgs = [
  '--render-snapshot',
  snapshotPath,
  '--asset-root',
  dirname(packagePath),
  '--output',
  offscreenPath,
];
const offscreenResult = run(renderArgs);
assert.equal(offscreenResult.status, 0, offscreenResult.stderr);
assert.deepEqual(
  readRgbaCapture(offscreenPath).pixels,
  readRgbaCapture(nativeFixed).pixels,
  'Offscreen observation must match native GPU texture/material/depth at tick 1.',
);
const firstOffscreen = readFileSync(offscreenPath);
assert.equal(run(renderArgs).status, 0);
assert.deepEqual(readFileSync(offscreenPath), firstOffscreen);
const overBudget = run([...renderArgs, '--width', '4097']);
assert.notEqual(overBudget.status, 0);
assert.match(overBudget.stderr, /OBSERVATION_VIEWPORT_BUDGET/);
assert.deepEqual(
  readFileSync(offscreenPath),
  firstOffscreen,
  'Rejected observation preserves prior output.',
);
writeFileSync(
  join(scratch, 'offscreen-parity.json'),
  JSON.stringify(
    {
      result: 'passed',
      tick: 1,
      sharedGpuPipeline: true,
      exactNativePixels: true,
      repeatedBytes: true,
      overBudgetRejected: true,
      offscreenPath,
      nativeFixed,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    gate: 'Windowless 3D observation matches native Player',
    result: 'passed',
    evidence: scratch,
  }),
);
const originalPackage = readFileSync(packagePath);
try {
  const missingPackage = JSON.parse(originalPackage.toString('utf8'));
  missingPackage.assets = missingPackage.assets.filter(
    (asset: { path: string }) => asset.path !== assetPath,
  );
  writeFileSync(packagePath, JSON.stringify(missingPackage));
  for (const args of [['--verify'], ['--smoke', '3']]) {
    const missing = run(args);
    assert.notEqual(
      missing.status,
      0,
      'Explicit missing mesh cannot become a cube.',
    );
    assert.match(
      missing.stderr + missing.stdout,
      /RUNTIME_RESOURCE_REFERENCE_INVALID/,
    );
    assert.match(missing.stderr + missing.stdout, /missing/);
  }
} finally {
  writeFileSync(packagePath, originalPackage);
}
// Keep the valid package metadata: only the physical artifact is unavailable.
// Both real Player entry paths must reject it, then recover without a rebuild.
const packagedAsset = join(build.outputDirectory, 'game', assetPath);
const physicalRecovery = [];
for (const failure of [
  'missing',
  'empty',
  'corrupt',
  'invalid-header',
] as const) {
  const backup = `${packagedAsset}.recovery-test`;
  if (failure === 'missing') renameSync(packagedAsset, backup);
  else if (failure === 'invalid-header') {
    const damaged = Buffer.from(glb.bytes);
    damaged[0] = 0;
    assert.equal(damaged.length, glb.bytes.length);
    writeFileSync(packagedAsset, damaged);
  } else
    writeFileSync(
      packagedAsset,
      failure === 'empty' ? Buffer.alloc(0) : Buffer.from('corrupt GLB'),
    );
  const diagnostics = [];
  try {
    for (const args of [['--verify'], ['--smoke', '3'], renderArgs]) {
      const rejected = run(args);
      assert.equal(
        rejected.error,
        undefined,
        'A timeout is not an asset diagnostic.',
      );
      assert.equal(rejected.signal, null);
      assert.notEqual(
        rejected.status,
        0,
        `${failure} GLB must not render a fallback cube.`,
      );
      assert.match(rejected.stderr + rejected.stdout, /GLB|mesh/iu);
      assert(
        (rejected.stderr + rejected.stdout).includes(assetPath),
        'Identify the failed model resource path.',
      );
      diagnostics.push({
        args,
        status: rejected.status,
        message: rejected.stderr + rejected.stdout,
      });
      assert.deepEqual(
        readFileSync(offscreenPath),
        firstOffscreen,
        'Failed model observation must preserve the last valid image.',
      );
    }
  } finally {
    if (failure === 'missing') renameSync(backup, packagedAsset);
    else writeFileSync(packagedAsset, glb.bytes);
  }
  assert.deepEqual(readFileSync(packagePath), originalPackage);
  const verified = run(['--verify']);
  assert.equal(verified.status, 0, verified.stderr);
  assert.equal(JSON.parse(verified.stdout).validatedMeshCount, 1);
  const recoveredObservation = run(renderArgs);
  assert.equal(recoveredObservation.status, 0, recoveredObservation.stderr);
  assert.deepEqual(readFileSync(offscreenPath), firstOffscreen);
  const restoredPath = join(scratch, `gpu-restored-${failure}.png`);
  const restored = run(['--smoke', '3', '--smoke-capture', restoredPath]);
  assert.equal(restored.status, 0, restored.stderr);
  assert.equal(JSON.parse(restored.stdout).capturedGpuFrame, true);
  assert.deepEqual(readRgbaCapture(restoredPath).pixels, frame.pixels);
  physicalRecovery.push({ failure, diagnostics, exactGpuFrameRestored: true });
}
writeFileSync(
  join(scratch, 'physical-resource-recovery.json'),
  JSON.stringify(
    {
      packageUnchanged: true,
      rebuiltBetweenAttempts: false,
      independentGameProduction: false,
      cases: physicalRecovery,
    },
    null,
    2,
  ),
);
// The implicit GLB color multiplier must equal explicit white in real Player pixels.
const neutralScene = structuredClone(scene);
for (const object of neutralScene.objects) {
  if (object.id.startsWith('collect:item-'))
    object.components.push({
      id: `${object.id}/neutral-material`,
      type: 'render:material',
      enabled: true,
      data: { color: '#ffffff' },
    });
}
writeFileSync(scenePath, JSON.stringify(neutralScene));
await service.build('development');
const neutralCapture = join(scratch, 'gpu-explicit-white.png');
const neutral = run(['--smoke', '3', '--smoke-capture', neutralCapture]);
assert.equal(neutral.status, 0, neutral.stderr || neutral.stdout);
assert.deepEqual(
  readRgbaCapture(neutralCapture).pixels,
  frame.pixels,
  'Absent object color must preserve the GLB colors exactly like explicit white.',
);
const overridePath = 'assets/imported/override-blue.png';
const overrideBytes = modelPng(3, 255, 3, [0, 0, 255]);
writeFileSync(join(root, overridePath), overrideBytes);
manifest.assets.push({
  id: 'image:override-blue',
  path: overridePath,
  kind: 'image',
  status: 'ready',
  mime: 'image/png',
  bytes: overrideBytes.length,
  sha256: createHash('sha256').update(overrideBytes).digest('hex'),
});
writeFileSync(manifestPath, JSON.stringify(manifest));
for (const object of scene.objects) {
  if (object.id.startsWith('collect:item-'))
    object.components.push({
      id: `${object.id}/override-material`,
      type: 'render:material',
      data: { color: '#ffffff', texture: 'image:override-blue' },
    });
}
writeFileSync(scenePath, JSON.stringify(scene));
const overrideBuild = await service.build('development');
assert(overrideBuild.reachability.assets.includes(overridePath));
const overrideCapture = join(scratch, 'gpu-object-texture.png');
const overrideRun = spawnSync(
  join(overrideBuild.outputDirectory, overrideBuild.executable),
  [
    '--package',
    join(overrideBuild.outputDirectory, 'game/player-package.json'),
    '--smoke',
    '3',
    '--smoke-capture',
    overrideCapture,
  ],
  { encoding: 'utf8', windowsHide: true, timeout: 45000 },
);
assert.equal(overrideRun.status, 0, overrideRun.stderr || overrideRun.stdout);
const overrideFrame = readRgbaCapture(overrideCapture);
const overridePixels = { red: 0, green: 0, blue: 0 };
for (let i = 0; i < overrideFrame.pixels.length; i += 4) {
  const r = overrideFrame.pixels[i]!,
    g = overrideFrame.pixels[i + 1]!,
    b = overrideFrame.pixels[i + 2]!;
  if (r > 80 && g < 15 && b < 15) overridePixels.red++;
  if (g > 80 && r < 15 && b < 15) overridePixels.green++;
  if (b > 80 && r < 15 && g < 15) overridePixels.blue++;
}
assert(
  overridePixels.blue > 300 &&
    overridePixels.red < redPixels / 10 &&
    overridePixels.green < greenPixels / 10,
  JSON.stringify(overridePixels),
);
console.log(
  JSON.stringify(
    {
      gate: 'P37 native GLB GPU integration',
      capture,
      report,
      parts: glb.partCount,
      triangles: glb.triangleCount,
      corruptRejected: true,
      physicalArtifactRecovery: physicalRecovery.map(
        ({ failure, exactGpuFrameRestored }) => ({
          failure,
          exactGpuFrameRestored,
        }),
      ),
      physicalRecoveryReport: join(scratch, 'physical-resource-recovery.json'),
      independentAcceptance: false,
      pixelParityVerified: false,
      redPixels,
      greenPixels,
      overridePixels,
      overrideCapture,
      objectTexturePrecedenceInBuiltPlayer: true,
      implicitColorMatchesExplicitWhitePixels: true,
      missingReferenceRejectedInVerifyAndWindow: true,
      neutralCapture,
      result: 'passed',
    },
    null,
    2,
  ),
);
