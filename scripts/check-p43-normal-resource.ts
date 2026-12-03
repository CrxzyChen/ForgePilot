import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { startModelResourcePreview } from '../studio/model/model-import-preview-executor.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
assert(process.argv[2], 'Pass the completed normal-native fixture directory');
const fixture = resolve(process.argv[2]),
  evidence = mkdtempSync(resolve('artifacts/p43-normal-resource-')),
  root = join(evidence, 'project');
mkdirSync(join(root, 'assets'), { recursive: true });
const cases = [];
const workerOptions = process.argv.includes('--bundled')
  ? {
      workerUrl: pathToFileURL(
        resolve('dist/electron/import-preview-worker/worker.js'),
      ),
    }
  : {};
const pbrMode = process.argv.includes('--pbr');
const pbrTextureMode = process.argv.includes('--pbr-texture');
const aoMode = process.argv.includes('--ao');
const channels = process.argv.includes('--channels');
for (const name of aoMode
  ? ['diffuse', 'toon', 'pbr', 'emission'].flatMap((mode) =>
      ['128-0', '128-1', '0-1', '0-0.5', '255-1'].map(
        (suffix) => `${mode}-${suffix}`,
      ),
    )
  : pbrTextureMode
    ? ['scalar', 'mapped', 'unused', 'zero-scalar', 'zero-mapped', 'pattern']
    : pbrMode
      ? ['legacy', 'dielectric', 'metal-polished', 'metal-rough', 'metal-zero']
      : [
          'base',
          'zero',
          'normal',
          'neutral',
          'authored-rotated',
          ...(channels ? ['channels-shared', 'channels-distinct'] : []),
        ]) {
  const bytes = readFileSync(join(fixture, `${name}.glb`)),
    hash = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(root, 'assets/model.glb'), bytes);
  writeFileSync(
    join(root, 'assets/asset-manifest.json'),
    JSON.stringify({
      assets: [
        {
          id: 'mesh:normal-test',
          kind: 'mesh',
          status: 'ready',
          sha256: hash,
          path: 'assets/model.glb',
        },
      ],
    }),
  );
  const input = {
    kind: 'resource-preview' as const,
    projectRoot: root,
    resourceId: 'mesh:normal-test',
    expectedArtifactHash: hash,
    requestId: `normal-${name.replaceAll('.', '-')}`,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  };
  const data = await startModelResourcePreview(input, workerOptions).result;
  if (name.startsWith('channels-')) {
    const material = data.preview.draw.geometry.materials[0];
    for (const key of [
      'baseColorTexture',
      'emissiveTexture',
      'normalTexture',
      'metallicRoughnessTexture',
      'occlusionTexture',
    ] as const)
      assert(material[key]);
    assert.equal(data.preview.images.length, 1);
  }
  if (aoMode) {
    assert(data.preview.draw.geometry.materials[0].occlusionTexture);
    assert.equal(data.preview.draw.textures.length, 1);
  } else if (pbrTextureMode) {
    assert(data.preview.draw.geometry.materials[0].pbr);
    if (['mapped', 'unused', 'zero-mapped', 'pattern'].includes(name)) {
      assert(data.preview.draw.geometry.materials[0].metallicRoughnessTexture);
      assert.equal(data.preview.draw.textures.length, 1);
    }
  } else if (pbrMode) {
    const expected =
      name === 'legacy'
        ? undefined
        : {
            metallic: name === 'dielectric' ? 0 : 1,
            roughness:
              name === 'dielectric'
                ? 0.3
                : name === 'metal-polished'
                  ? 0.2
                  : name === 'metal-rough'
                    ? 0.8
                    : 0,
          };
    assert.deepEqual(data.preview.draw.geometry.materials[0].pbr, expected);
  } else {
    if (name !== 'base')
      assert(data.preview.draw.geometry.materials.some((m) => m.normalTexture));
    assert(
      data.preview.draw.geometry.meshes.every(
        (m) => m.tangents?.length === (m.positions.length / 3) * 4,
      ),
    );
  }
  cases.push({
    name,
    data,
    geometry: data.preview.draw.geometry,
    normal: [128, 128, 255, 255],
    scale: null,
    ...(aoMode
      ? {
          options: {
            lighting: {
              direction: [0, 0, -1],
              color: [1, 1, 1],
              intensity: 0,
              ambientIntensity: 1,
            },
          },
        }
      : {}),
  });
  await assert.rejects(
    startModelResourcePreview(
      { ...input, expectedArtifactHash: 'f'.repeat(64) },
      workerOptions,
    ).result,
  );
}
writeFileSync(
  join(evidence, 'cases.json'),
  JSON.stringify(cases, (_key, value) =>
    value instanceof Uint8Array ? [...value] : value,
  ),
);
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: evidence,
    emptyOutDir: false,
    lib: {
      entry: resolve('scripts/fixtures/normal-scene-renderer.ts'),
      formats: ['iife'],
      name: 'NormalScene',
      fileName: () => 'renderer.js',
    },
  },
});
const run = spawnSync(
  electron as unknown as string,
  [resolve('scripts/fixtures/normal-scene-electron.mjs'), evidence],
  { windowsHide: true, encoding: 'utf8', timeout: 45000 },
);
assert.equal(run.status, 0, run.stderr || run.stdout || String(run.error));
const comparisons = [];
for (const { name } of cases) {
  const a = readRgbaCapture(join(evidence, `${name}.png`)).pixels,
    b = readRgbaCapture(
      join(fixture, `${name}${aoMode ? '-native' : ''}.png`),
    ).pixels;
  let error = 0,
    count = 0,
    bad = 0;
  for (let y = 120; y < 390; y++)
    for (let x = 160; x < 350; x++) {
      if (aoMode && (x < 200 || x >= 312 || y < 200 || y >= 312)) continue;
      if ((pbrMode || pbrTextureMode) && Math.hypot(x - 256, y - 256) > 95)
        continue;
      const i = (y * 512 + x) * 4;
      for (let c = 0; c < 3; c++) {
        const delta = Math.abs(a[i + c] - b[i + c]);
        error += delta;
        count++;
        if (delta > 3) bad++;
      }
    }
  const item = { name, meanError: error / count, badRatio: bad / count };
  assert(item.meanError < 1.5 && item.badRatio < 0.02, JSON.stringify(item));
  comparisons.push(item);
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      result: 'passed',
      pbrMode,
      aoMode,
      channels,
      workerVerified: true,
      staleHashRejected: true,
      comparisons,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ result: 'passed', evidence, comparisons }));
