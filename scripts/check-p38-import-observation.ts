import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { freshObservationImport } from './fixtures/p38-fresh-import.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

// Reuses an explicitly supplied completed P37 import fixture; no fixture mutation.
const fresh = !process.argv[2] || process.argv[2].startsWith('--format=');
const root = fresh
  ? await freshObservationImport(process.argv[2]?.slice(9) ?? 'glb')
  : resolve(process.argv[2]!);
const directories = readdirSync(join(root, 'models/imports')).filter((name) =>
  /^[a-f0-9]{64}$/.test(name),
);
assert(directories.length > 0, 'An imported model is required.');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
});
for (const directory of directories.slice(0, 1)) {
  const path = `models/imports/${directory}/model.import.json`;
  const before = readFileSync(join(root, path));
  const args = {
    path,
    expectedSourceHash: createHash('sha256').update(before).digest('hex'),
  };
  const response = await registry.executeAsync('model.observe', args);
  const result = response.data as {
    images: {
      data: string;
      sourceHash: string;
      sha256: string;
      partIds: string[];
    }[];
  };
  assert.equal(result.images.length, 3);
  if (fresh) {
    assert.equal(new Set(result.images.map((image) => image.sha256)).size, 3);
    for (const [index, image] of result.images.entries()) {
      const capture = join(dirname(root), `observation-${index}.png`);
      writeFileSync(capture, Buffer.from(image.data, 'base64'));
      const frame = readRgbaCapture(capture);
      let red = 0;
      for (let pixel = 0; pixel < frame.pixels.length; pixel += 4)
        if (
          frame.pixels[pixel]! > 60 &&
          frame.pixels[pixel + 1]! < 20 &&
          frame.pixels[pixel + 2]! < 20
        )
          red++;
      assert(red > 100, `View ${index} must contain actual red model pixels.`);
    }
  }
  for (const image of result.images) {
    assert.equal(image.sourceHash, args.expectedSourceHash);
    assert(image.partIds.length > 0);
    assert.equal(
      createHash('sha256')
        .update(Buffer.from(image.data, 'base64'))
        .digest('hex'),
      image.sha256,
    );
  }
  const mcp = callImportMcp<{ images: { sha256: string }[] }>(
    root,
    'model.observe',
    args,
  );
  assert.deepEqual(
    mcp.images.map((image) => image.sha256),
    result.images.map((image) => image.sha256),
  );
  assert.deepEqual(readFileSync(join(root, path)), before);
  await assert.rejects(
    registry.executeAsync('model.observe', {
      ...args,
      expectedSourceHash: '0'.repeat(64),
    }),
    /changed before observation/,
  );
}
console.log(JSON.stringify({ result: 'passed', root, sharedAndMcp: true }));
