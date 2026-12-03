import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { parseAnimationLayerBinding } from '../studio/resource-validation/animation-layer-binding-parser.js';
import { type AnimationLayerBinding } from '../studio/contracts/animation-bindings.ts';
import { loadProjectAnimationLayerBinding } from '../studio/animation/animation-layer-project-runtime.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { createHash } from 'node:crypto';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-layer-binding-'));
const root = join(evidence, 'project');
cpSync(fixture.root, root, { recursive: true });
const descriptorPath =
  'models/imports/' +
  String(
    readdirSync(join(root, 'models/imports'), { recursive: true }).find((p) =>
      String(p).endsWith('animation.import.json'),
    ),
  ).replaceAll('\\', '/');
const results = [];
for (const index of [7, 22, 37]) {
  const c = fixture.cases[index];
  const binding: AnimationLayerBinding = {
    schemaVersion: '1.2.0',
    descriptorPath,
    sourcePath: fixture.sourcePath,
    skinId: fixture.skinId,
    layerStack: {
      path: c.stackPath,
      sourceHash: fixture.sourceHash,
      stackHash: c.stackHash,
      state: c.state,
    },
  };
  assert.deepEqual(parseAnimationLayerBinding(binding), binding);
  const savedPath = join(root, `layer-binding-${index}.json`);
  writeFileSync(savedPath, JSON.stringify(binding));
  const load = (value: unknown) =>
    loadProjectAnimationLayerBinding(
      root,
      value,
      fixture.meshId,
      resolve('target/debug/ai-game-player.exe'),
    );
  const loaded = load(binding);
  const preview = buildAnimationResourcePreview({
    kind: 'animation-resource-preview',
    requestId: 'layer-binding-' + index,
    projectRoot: root,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    resourceId: fixture.meshId,
    expectedArtifactHash: createHash('sha256')
      .update(readFileSync(join(root, fixture.meshPath)))
      .digest('hex'),
    expectedSourceHash: fixture.sourceHash,
    binding,
  });
  assert.deepEqual(preview.layerStack?.definition, loaded.definition);
  assert.equal(preview.layerStack?.hash, c.stackHash);
  assert.equal(preview.machine, undefined);
  assert(preview.parts.length > 0);
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    playerExecutablePath: resolve('target/debug/ai-game-player.exe'),
  });
  const requests = new ModelImportPreviewRequests();
  try {
    const request = {
      requestId: preview.requestId,
      resourceId: fixture.meshId,
      expectedArtifactHash: preview.artifactHash,
      expectedSourceHash: fixture.sourceHash,
      binding,
    };
    const background = await requests.animationResource(
      registry,
      request,
      () => true,
    );
    assert.deepEqual(background.layerStack, preview.layerStack);
    assert.deepEqual(background.parts, preview.parts);
    assert.deepEqual(background.guards, preview.guards);
    await assert.rejects(
      requests.animationResource(
        registry,
        {
          ...request,
          binding: { ...binding, state: binding.layerStack.state },
        },
        () => true,
      ),
    );
    await assert.rejects(
      requests.animationResource(registry, request, () => false),
    );
  } finally {
    registry.dispose();
  }
  assert(
    preview.guards.some(
      (g) => g.path === c.stackPath && g.sha256 === c.stackHash,
    ),
  );
  const sampled = loaded.sample(c.tick);
  const matrices = Object.entries(c.palette).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const view = new DataView(
    sampled.skin.paletteBytes.buffer,
    sampled.skin.paletteBytes.byteOffset,
    sampled.skin.paletteBytes.byteLength,
  );
  assert.equal(view.byteLength, matrices.length * 64);
  matrices.forEach(([, matrix], i) =>
    (matrix as number[]).forEach((value, j) =>
      assert.equal(view.getFloat32(i * 64 + j * 4, true), Math.fround(value)),
    ),
  );
  const reopened = load(JSON.parse(readFileSync(savedPath, 'utf8')));
  assert.deepEqual(reopened.sample(c.tick), sampled);
  assert.equal(reopened.revision, loaded.revision);
  assert(
    loaded.guards.some(
      (g) => g.path === c.stackPath && g.sha256 === c.stackHash,
    ),
  );
  assert.throws(() => loaded.sample(c.tick + 1));
  assert.throws(() => load({ ...binding, state: c.state }));
  assert.throws(() =>
    load({
      ...binding,
      layerStack: { ...binding.layerStack, path: '../outside.layers.json' },
    }),
  );
  assert.throws(() =>
    load({
      ...binding,
      layerStack: { ...binding.layerStack, sourceHash: '0'.repeat(64) },
    }),
  );
  assert.throws(() =>
    load({
      ...binding,
      layerStack: {
        ...binding.layerStack,
        state: { ...c.state, playbacks: {} },
      },
    }),
  );
  assert.throws(() => load({ ...binding, skinId: 'skin:wrong' }));
  const text = readFileSync(join(root, c.stackPath), 'utf8');
  writeFileSync(join(root, c.stackPath), text + '\n');
  assert.throws(() => loaded.assertCurrent());
  assert.throws(() => load(binding));
  writeFileSync(join(root, c.stackPath), text);
  loaded.assertCurrent();
  assert.deepEqual(JSON.parse(readFileSync(savedPath, 'utf8')), binding);
  results.push({
    index,
    binding,
    guards: loaded.guards,
    revision: loaded.revision,
  });
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      results,
      checks: [
        'three stack modes',
        'exact f32 palette',
        'save/reload',
        'revision receipt',
        'wrong tick/schema/path/source/state/skin rejected',
        'stale stack invalidates reuse and reload',
        'no binding writes',
      ],
    },
    null,
    2,
  ),
);
console.log(
  'PASS layer binding loader: three modes, saved state, source/stack receipts, exact palette and stale rejection: ' +
    evidence,
);
