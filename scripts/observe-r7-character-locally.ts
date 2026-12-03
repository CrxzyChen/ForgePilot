import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const whiteDress = process.argv.includes('--white-dress');
const root = resolve(
    whiteDress
      ? 'work/r7-studies/r7-white-dress-study'
      : 'work/projects/r7-character-study',
  ),
  path = 'models/character.model.json';
const source = readFileSync(join(root, path), 'utf8');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
try {
  const lighting = process.argv.includes('--back-light')
    ? { direction: [0.4, -0.6, 0.8], color: [1, 1, 1], intensity: 0.8 }
    : undefined;
  let focus = process.argv.includes('--face')
    ? {
        center: whiteDress ? [0, 1.56, 0.025] : [0, 1.63, 0.035],
        radius: 0.135,
      }
    : undefined;
  if (process.argv.includes('--hand')) {
    assert(whiteDress);
    const part = JSON.parse(source).parts[0];
    assert.deepEqual(part.transform, {
      translation: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    const points = part.geometry.mesh.vertices
      .filter((v: { id: string }) => v.id.includes(':v/r/hand/'))
      .map((v: { position: number[] }) => v.position) as number[][];
    assert(points.length > 0);
    const min = [0, 1, 2].map((a) => Math.min(...points.map((p) => p[a]))),
      max = [0, 1, 2].map((a) => Math.max(...points.map((p) => p[a])));
    focus = {
      center: min.map((v, a) => (v + max[a]) / 2),
      radius: Math.hypot(...max.map((v, a) => v - min[a])) * 0.6,
    };
  }
  const views = focus
    ? ['front', 'side', 'perspective']
    : ['back', 'left-perspective'];
  const request = {
    path,
    expectedSourceHash: modelSourceHash(source),
    views,
    ...(lighting ? { lighting } : {}),
    ...(focus ? { focus } : {}),
  };
  const result = await registry.executeAsync('model.observe', request);
  const data = result.data as { images: Array<{ data: string; view: string }> };
  assert.equal(data.images.length, views.length);
  if (process.argv.includes('--mcp'))
    for (const bundled of [false, true]) {
      const reply = callImportMcp<{
        images: Array<{ view: string; sourceHash: string }>;
      }>(root, 'model.observe', { ...request, views: [views[0]] }, { bundled });
      assert.equal(reply.images.length, 1);
      assert.equal(reply.images[0].view, views[0]);
      assert.equal(reply.images[0].sourceHash, modelSourceHash(source));
    }
  const evidence = join(
    root,
    '.aigame/local/r7-authoring',
    process.argv.includes('--hand')
      ? 'stage-a-r6-hand'
      : focus
        ? 'stage-a-face'
        : lighting
          ? 'stage-a-back-light'
          : 'stage-a-extra',
  );
  mkdirSync(evidence, { recursive: true });
  data.images.forEach((image, index) =>
    writeFileSync(
      join(evidence, `view-${index}.png`),
      Buffer.from(image.data, 'base64'),
    ),
  );
  writeFileSync(
    join(evidence, 'observation.json'),
    JSON.stringify(data, null, 2),
  );
  assert.equal(readFileSync(join(root, path), 'utf8'), source);
  console.log(
    JSON.stringify({
      result: 'passed',
      evidence,
      sourceUnchanged: true,
      externalTransmission: false,
    }),
  );
} finally {
  registry.dispose();
}
