import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { emissionTexturePixels } from './fixtures/emission-texture-pixels.ts';
const source = resolve(process.argv[2] ?? 'artifacts/p44-scene-7TQ2de/project'),
  rel = relative(resolve('artifacts'), source);
assert(rel && !rel.startsWith('..') && !isAbsolute(rel));
const evidence = mkdtempSync(resolve('artifacts/p44-toon-package-')),
  root = join(evidence, 'project');
cpSync(source, root, {
  recursive: true,
  filter: (p) => !['.aigame', '.git', 'out'].includes(p.split(/[\\/]/).at(-1)!),
});
const build = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const report = await build.build('release');
assert.equal(
  createHash('sha256').update(readFileSync(report.zipPath)).digest('hex'),
  report.zipSha256,
);
const run = (args: string[]) => {
  const result = spawnSync(
    join(report.outputDirectory, report.executable),
    [
      '--package',
      join(report.outputDirectory, 'game/player-package.json'),
      ...args,
    ],
    {
      cwd: report.outputDirectory,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
    },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
};
assert.equal(run(['--verify']).validatedMeshCount, 1);
const capture = join(evidence, 'package.png');
assert.equal(
  run(['--smoke', '3', '--smoke-capture', capture]).capturedGpuFrame,
  true,
);
const pixels = readRgbaCapture(capture).pixels;
let purple = 0,
  warm = 0;
for (let i = 0; i < pixels.length; i += 4) {
  const [r, g, b] = pixels.subarray(i, i + 3);
  if (r > 60 && b > r * 1.02 && g < r * 0.85) purple++;
  if (r > 100 && r > b * 1.2 && g > b * 1.05) warm++;
}
const emission = JSON.parse(
  readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
).emissiveFactor;
let emissionPixels = 0;
if (
  JSON.parse(
    readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
  ).emissiveTexture
) {
  const count = emissionTexturePixels(pixels);
  assert(count.red > 1000 && count.green > 1000, JSON.stringify(count));
  emissionPixels = count.red + count.green;
} else if (emission?.some((n: number) => n > 0)) {
  for (let i = 0; i < pixels.length; i += 4)
    if (
      pixels[i] > 120 &&
      pixels[i + 1] > 160 &&
      pixels[i + 2] > 80 &&
      pixels[i + 1] > pixels[i + 2] * 1.2
    )
      emissionPixels++;
  assert(emissionPixels > 1000, `Missing emission surface: ${emissionPixels}`);
} else assert(purple > 1000 && warm > 1000, JSON.stringify({ purple, warm }));
if (
  JSON.parse(
    readFileSync(join(root, 'assets/materials/toon.material.json'), 'utf8'),
  ).outline?.width > 0
) {
  let stroke = 0;
  for (let i = 0; i < pixels.length; i += 4)
    if (
      pixels[i] > 180 &&
      pixels[i + 1] < 70 &&
      pixels[i + 2] > 80 &&
      pixels[i + 2] < 160
    )
      stroke++;
  assert(stroke > 500, `Missing packaged outline: ${stroke}`);
}
const result = {
  result: 'passed',
  evidence,
  zipPath: report.zipPath,
  zipSha256: report.zipSha256,
  purple,
  warm,
  emissionPixels,
  extractedEnvironmentTested: false,
};
writeFileSync(join(evidence, 'evidence.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
