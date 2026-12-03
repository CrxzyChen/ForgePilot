import { animationChainGlb, animationChainPoint } from './fixtures/animation-chain-glb.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { planAnimationResourceCreate } from '../studio/animation/animation-resource-plan.ts';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
import { modelPng } from './fixtures/model-png.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { startAnimationResourcePreview, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import { verifyModelQueryReceipt } from '../studio/model/model-query-receipt.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { sampleAnimationInstance } from '../studio/animation/animation-instance.ts';
import { animationSkinPalette } from '../studio/animation/animation-skinning.ts';
const solid = process.argv.includes('--solid');
const normalMap = process.argv.includes('--normal-map');
const chain = normalMap || solid || process.argv.includes('--chain');
const evidence = mkdtempSync(resolve('artifacts/p48-animation-resource-'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: evidence,
  directoryName: 'project',
  name: 'Animation resource test',
  preset: 'empty-3d',
  initializeGit: false,
});
const root = project.root;
writeFileSync(
  join(root, 'assets/asset-manifest.json'),
  JSON.stringify({ schemaVersion: '1.0.0', assets: [] }),
);
const plan = planAnimationResourceCreate(
  {
    bytes: chain
      ? animationChainGlb(
          solid,
          normalMap ? modelPng(1, 255, 1, [218, 128, 218]) : undefined,
        )
      : animationPlayerGlb(),
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    importId: 'import:resource-preview',
    animationId: 'animation:resource-preview',
    meshResourceId: 'mesh:resource-preview',
    modelId: 'model:resource-preview',
    name: 'Resource preview',
    ticksPerSecond: 60,
    missingNormals: 'generate-flat',
  },
  (path) =>
    existsSync(join(root, path)) ? readFileSync(join(root, path)) : null,
);
assert.equal(plan.status, 'prepared');
assert(plan.animationPath && plan.descriptorPath && plan.asset);
for (const file of plan.files) {
  mkdirSync(dirname(join(root, file.path)), { recursive: true });
  writeFileSync(join(root, file.path), file.after);
}
const sourceBytes = readFileSync(join(root, plan.animationPath));
const source = parseAnimationSource(sourceBytes.toString('utf8'));
if (chain) {
  assert.equal(source.skeletons[0].bones.length, 2);
  assert(source.skins[0].vertices.some((v) => v.influences.length === 2));
}
const hash = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const binding = {
  schemaVersion: '1.0.0' as const,
  sourcePath: plan.animationPath,
  descriptorPath: plan.descriptorPath,
  skinId: source.skins[0].id,
  state: {
    schemaVersion: '1.0.0' as const,
    instanceId: 'animation-instance:resource-preview',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const input = {
  kind: 'animation-resource-preview' as const,
  requestId: 'resource_preview',
  projectRoot: root,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: 'mesh:resource-preview',
  expectedSourceHash: hash(sourceBytes),
  expectedArtifactHash: plan.asset.sha256,
  binding,
};
const before = new Map(
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => {
      const path = join(item.parentPath, item.name);
      return [path, hash(readFileSync(path))];
    }),
);
const sync = buildAnimationResourcePreview(input);
await verifyModelQueryReceipt(root, sync.guards);
assert.equal(sync.sourceHash, input.expectedSourceHash);
assert.equal(sync.parts.length, 1);
let pulses = 0;
const timer = setInterval(() => pulses++, 5);
const phases: string[] = [];
try {
  const asyncResult = await startAnimationResourcePreview(input, {
    onProgress: (phase) => phases.push(phase),
  }).result;
  assert.deepEqual(asyncResult, sync);
  assert(pulses > 0);
  assert(phases.includes('reading') && phases.includes('building'));
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(
    startAnimationResourcePreview(input, { signal: cancelled.signal }).result,
    /cancel/i,
  );
  const active = startAnimationResourcePreview(input, {
    onProgress: () => active.cancel(),
  });
  await assert.rejects(active.result, /cancel/i);
  assert.equal(importedPreviewProcessCount(), 0);
} finally {
  clearInterval(timer);
}
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  playerExecutablePath: input.inspectorExecutable,
});
const requests = new ModelImportPreviewRequests();
const request = {
  requestId: input.requestId,
  resourceId: input.resourceId,
  expectedArtifactHash: input.expectedArtifactHash,
  expectedSourceHash: input.expectedSourceHash,
  binding,
};
try {
  assert.deepEqual(
    await requests.animationResource(registry, request, () => true),
    sync,
  );
  await assert.rejects(
    requests.animationResource(
      registry,
      { ...request, expectedSourceHash: 'bad' },
      () => true,
    ),
    /Invalid/,
  );
  await assert.rejects(
    requests.animationResource(registry, request, () => false),
  );
  const pending = requests.animationResource(registry, request, () => true);
  assert(requests.cancel(registry, request.requestId));
  await assert.rejects(pending, /cancel/i);
  const disposed = registry.readAnimationResourcePreview(request);
  registry.dispose();
  await assert.rejects(disposed);
} finally {
  registry.dispose();
}
const packet = sync.parts[0];
const samples = [0, 30, 60].map((tick) => {
  const sample = sampleAnimationInstance(source, binding.state, tick);
  const poses = new Map(sample.poses.map((p) => [p.id, p.pose]));
  const matrices = animationSkinPalette(source, binding.skinId, poses);
  const palette = new Float32Array(
    packet.boneIds.flatMap((id) => matrices.get(id)!),
  );
  const view = new DataView(
    packet.vertexBytes.buffer,
    packet.vertexBytes.byteOffset,
    packet.vertexBytes.byteLength,
  );
  // Analytic imported triangle translates +1,+0.5 in one second.
  const expected = Array.from({ length: packet.vertexCount }, (_, i) => {
    const x = view.getFloat32(i * 128, true),
      y = view.getFloat32(i * 128 + 4, true),
      z = view.getFloat32(i * 128 + 8, true);
    return chain
      ? [
          animationChainPoint(x, y, tick)[0],
          animationChainPoint(x, y, tick)[1],
          z,
        ]
      : [x + tick / 60, y + tick / 120, z];
  });
  return {
    tick,
    vertexBytes: [...packet.vertexBytes],
    paletteBytes: [...new Uint8Array(palette.buffer)],
    expected,
  };
});
assert.throws(
  () =>
    buildAnimationResourcePreview({
      ...input,
      expectedSourceHash: '0'.repeat(64),
    }),
  /source changed/i,
);
assert.throws(
  () =>
    buildAnimationResourcePreview({
      ...input,
      expectedArtifactHash: '0'.repeat(64),
    }),
  /hash/i,
);
const edited = Buffer.from(sourceBytes.toString('utf8') + ' ');
writeFileSync(join(root, plan.animationPath), edited);
await assert.rejects(verifyModelQueryReceipt(root, sync.guards), /changed/i);
writeFileSync(join(root, plan.animationPath), sourceBytes);
// Updating the editable model registration cannot make an old published GLB current.
const manifestPath = join(root, 'assets/asset-manifest.json');
const originalManifest = readFileSync(manifestPath);
const manifest = JSON.parse(originalManifest.toString('utf8'));
const asset = manifest.assets.find(
  (row: { id: string }) => row.id === input.resourceId,
);
const modelPath = join(root, asset.source.path),
  originalModel = readFileSync(modelPath);
const model = JSON.parse(originalModel.toString('utf8'));
model.name += ' edited';
const modelBytes = Buffer.from(JSON.stringify(model));
writeFileSync(modelPath, modelBytes);
asset.source.sourceHash = hash(modelBytes);
writeFileSync(manifestPath, JSON.stringify(manifest));
assert.throws(
  () => buildAnimationResourcePreview(input),
  /registered editable model revision/,
);
writeFileSync(modelPath, originalModel);
writeFileSync(manifestPath, originalManifest);
for (const [path, digest] of before)
  assert.equal(hash(readFileSync(path)), digest, 'Source changed');
writeFileSync(join(root, 'packet.json'), JSON.stringify({ samples }));
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      pulses,
      phases,
      parts: sync.parts.length,
      guards: sync.guards.length,
      revision: sync.revision,
    },
    null,
    2,
  ),
);
console.log(
  `PASS animation resource preparation, worker parity, cancellation, stale rejection and no writes: ${root}`,
);
