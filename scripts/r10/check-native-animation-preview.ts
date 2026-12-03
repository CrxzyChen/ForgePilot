import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildAnimationResourcePreview } from '../../studio/animation/animation-resource-preview.ts';
import { createHash } from 'node:crypto';
import { startAnimationResourcePreview } from '../../studio/model/model-import-preview-executor.ts';
import { verifyModelQueryReceipt } from '../../studio/model/model-query-receipt.ts';
import { buildModelResourcePreview } from '../../studio/model/model-resource-preview.ts';

const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const reference = resolve(
  'artifacts/r10-native-animation-projection-v1/run-bvpv1z9z',
);
const fixture = JSON.parse(
  readFileSync(join(reference, 'inputs/fixture.json'), 'utf8'),
);
const rows = [];
for (const materials of [1, 4, 8]) {
  const root = join(out, `materials-${materials}`);
  cpSync(join(reference, `inputs/materials-${materials}`), root, {
    recursive: true,
  });
  if (process.argv.includes('--secondary')) {
    const entryPath = join(root, 'scripts/runtime.json');
    const entry = JSON.parse(readFileSync(entryPath, 'utf8'));
    writeFileSync(join(root, 'scripts/secondary.json'), JSON.stringify(entry));
    const original = JSON.parse(
      readFileSync(join(root, entry.resource_catalog), 'utf8'),
    );
    // An entry-scene revision must not shadow the requested secondary artifact.
    entry.resource_catalog = 'scripts/old-resources.json';
    writeFileSync(
      join(root, entry.resource_catalog),
      JSON.stringify({
        ...original,
        resources: original.resources.map((r: any) => ({
          ...r,
          sourceHash: '0'.repeat(64),
          derivedHash: '0'.repeat(64),
        })),
      }),
    );
    writeFileSync(entryPath, JSON.stringify(entry));
    writeFileSync(
      join(root, 'scripts/scenes.json'),
      JSON.stringify({
        version: 'native-scene-catalog/1',
        scenes: { 'scene:secondary': { manifest: 'scripts/secondary.json' } },
      }),
    );
  }
  // Native rendering must not depend on legacy editable-model registrations.
  writeFileSync(
    join(root, 'assets/asset-manifest.json'),
    JSON.stringify({ schemaVersion: '1.0.0', assets: [] }),
  );
  const drawables = fixture.cases.find((c: any) => c.materials === materials)
    .frames[0].snapshot.payload.drawables;
  const unique = [
    ...new Map<string, any>(
      drawables.map((d: any) => [d.asset.id, d]),
    ).values(),
  ];
  for (const draw of unique) {
    const input = {
      kind: 'animation-resource-preview' as const,
      requestId: 'native_preview',
      projectRoot: root,
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      resourceId: draw.asset.id,
      expectedArtifactHash: draw.asset.derivedHash ?? draw.asset.sourceHash,
      expectedSourceHash: draw.animation.sourceHash,
      binding: draw.animation,
    };
    const preview = buildAnimationResourcePreview(input);
    const model = buildModelResourcePreview({
      ...input,
      kind: 'resource-preview',
    });
    assert.equal(model.artifactHash, input.expectedArtifactHash);
    assert(preview.parts.length > 0);
    assert(
      preview.parts.every(
        (p) =>
          p.vertexCount > 0 && p.vertexBytes.length === p.vertexCount * 128,
      ),
    );
    const worker = await startAnimationResourcePreview(input).result;
    await verifyModelQueryReceipt(root, worker.guards);
    if (process.argv.includes('--secondary')) {
      const paths = worker.guards.map((g) => g.path);
      assert(paths.includes('scripts/scenes.json'));
      assert(paths.includes('scripts/secondary.json'));
      assert(!paths.includes('scripts/old-resources.json'));
      assert(!paths.includes('scripts/runtime.json'));
    }
    assert.equal(worker.revision, preview.revision);
    assert.deepEqual(
      worker.parts.map((p) => [...p.vertexBytes]),
      preview.parts.map((p) => [...p.vertexBytes]),
    );
    assert.equal(worker.sourceHash, input.expectedSourceHash);
    for (const guard of worker.guards) {
      const path = join(root, guard.path),
        bytes = readFileSync(path);
      try {
        writeFileSync(path, Buffer.concat([bytes, Buffer.from('\n')]));
        await assert.rejects(
          verifyModelQueryReceipt(root, worker.guards),
          (error: any) =>
            error.diagnostic?.code === 'MODEL_RESOURCE_QUERY_STALE',
        );
      } finally {
        writeFileSync(path, bytes);
      }
    }
    for (const patch of [
      { expectedArtifactHash: '0'.repeat(64) },
      { resourceId: 'mesh:missing' },
      { binding: { ...input.binding, skinId: 'skin:missing' } },
      { binding: { ...input.binding, sourceHash: '0'.repeat(64) } },
      { constraints: {} },
    ])
      assert.throws(() =>
        buildAnimationResourcePreview({ ...input, ...patch }),
      );
    const sourcePath = join(root, input.binding.sourcePath),
      original = readFileSync(sourcePath);
    try {
      writeFileSync(sourcePath, Buffer.concat([original, Buffer.from('\n')]));
      assert.throws(
        () => buildAnimationResourcePreview(input),
        /source revision mismatch/,
      );
      const modified = JSON.parse(original.toString('utf8'));
      const skin = modified.skins.find(
        (s: any) => s.id === input.binding.skinId,
      );
      skin.vertices[0].vertexId = 'vertex:missing';
      const text = JSON.stringify(modified),
        hash = createHash('sha256').update(text).digest('hex');
      writeFileSync(sourcePath, text);
      assert.throws(
        () =>
          buildAnimationResourcePreview({
            ...input,
            expectedSourceHash: hash,
            binding: { ...input.binding, sourceHash: hash },
          }),
        /Missing or oversized semantic influences/,
      );
    } finally {
      writeFileSync(sourcePath, original);
    }
    const legacy = { ...input.binding, schemaVersion: '1.3.0' };
    delete legacy.sourceHash;
    assert.throws(
      () => buildAnimationResourcePreview({ ...input, binding: legacy }),
      /Expected a ready model-recipe mesh resource/,
    );
    rows.push({
      materials,
      resourceId: draw.asset.id,
      parts: worker.parts.length,
      vertices: worker.parts.reduce((n, p) => n + p.vertexCount, 0),
      guards: worker.guards.map((g) => g.path),
    });
  }
}
writeFileSync(
  join(out, 'checks.json'),
  JSON.stringify({ status: 'PASS', rows }, null, 2),
);
console.log('PASS native animation viewport resource preparation');
