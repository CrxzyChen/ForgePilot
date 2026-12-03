import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { animationLodResources } from '../studio/animation/animation-lod-resources.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
const evidence = mkdtempSync(resolve('artifacts/p52-lod-capture-'));
const policy = JSON.parse(
  readFileSync(
    'artifacts/p52-animation-lod-G6xej1/native-fixture.json',
    'utf8',
  ),
).policy;
const text = JSON.stringify(policy),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
const results: unknown[] = [];
for (const [index, path] of process.argv.slice(2).entries()) {
  const fixture = JSON.parse(readFileSync(path, 'utf8')),
    root = join(evidence, String(index));
  cpSync(fixture.root, root, {
    recursive: true,
    filter: (p) => !['.aigame', '.git'].includes(basename(p)),
  });
  const d = fixture.snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
  const sourceText = readFileSync(join(root, d.animation.sourcePath), 'utf8');
  const lodPath = 'animations/lod/test.lod.json';
  mkdirSync(join(root, 'animations/lod'), { recursive: true });
  writeFileSync(join(root, lodPath), text);
  const lod = {
    schemaVersion: '1.0.0',
    lodPath,
    lodHash: hash(text),
    sourceHash: hash(sourceText),
  };
  const component = {
    type: 'render:mesh3d',
    data: { mesh: d.asset.id, animation: d.animation, animationLod: lod },
  };
  const doc = {
    objects: [{ components: [component, structuredClone(component)] }],
  };
  const captured = animationLodResources(root, [doc]);
  assert.deepEqual(captured.stats, {
    instances: 2,
    files: 2,
    bytes: Buffer.byteLength(sourceText) + Buffer.byteLength(text),
  });
  assert.equal(Object.keys(captured.policies).length, 1);
  assert.deepEqual(captured.revisions, {
    [d.animation.sourcePath]: lod.sourceHash,
    [lodPath]: lod.lodHash,
  });
  assert.deepEqual(
    animationLodResources(root, JSON.parse(JSON.stringify([doc]))),
    captured,
  );
  const wrong = structuredClone(doc);
  wrong.objects[0].components[1].data.mesh = 'mesh:wrong';
  assert.throws(() => animationLodResources(root, [wrong]), /MESH/);
  wrong.objects[0].components[1] = structuredClone(component);
  wrong.objects[0].components[1].data.animationLod.sourceHash = '0'.repeat(64);
  assert.throws(() => animationLodResources(root, [wrong]), /STALE/);
  assert.equal(
    animationLodResources(root, [
      {
        objects: [{ enabled: false, components: wrong.objects[0].components }],
      },
    ]).stats.instances,
    0,
  );
  assert.equal(
    animationLodResources(root, [
      {
        objects: [
          {
            components: [{ ...wrong.objects[0].components[1], enabled: false }],
          },
        ],
      },
    ]).stats.instances,
    0,
  );
  const input = {
    kind: 'animation-resource-preview' as const,
    requestId: 'lod-test',
    projectRoot: root,
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
    resourceId: d.asset.id,
    expectedArtifactHash: d.asset.derivedHash,
    expectedSourceHash: lod.sourceHash,
    binding: d.animation,
    morph: d.morph,
    animationLod: lod,
  };
  const preview = buildAnimationResourcePreview(input);
  const {
    kind: _kind,
    projectRoot: _root,
    inspectorExecutable: _inspector,
    ...request
  } = input;
  const requests = new ModelImportPreviewRequests();
  const owner = {
    readAnimationResourcePreview: async (value: typeof request) =>
      buildAnimationResourcePreview({ ...input, ...value }),
  };
  const viaRequest = await requests.animationResource(
    owner,
    request,
    () => true,
  );
  assert.deepEqual(viaRequest.animationLod, preview.animationLod);
  assert.equal(viaRequest.revision, preview.revision);
  await assert.rejects(
    requests.animationResource(
      owner,
      { ...request, animationLod: { ...lod, lodHash: 'bad' } },
      () => true,
    ),
    /LOD_BINDING/,
  );
  assert.deepEqual(preview.animationLod, { binding: lod, policy });
  const guard = preview.guards.find((g) => g.path === lodPath);
  assert.deepEqual(guard, {
    path: lodPath,
    sha256: lod.lodHash,
    bytes: Buffer.byteLength(text),
  });
  const unchanged = buildAnimationResourcePreview({
    ...input,
    animationLod: undefined,
  });
  assert.notEqual(preview.revision, unchanged.revision);
  const changed = {
    ...policy,
    levels: policy.levels.map(
      (
        l: { id: string; minimumDistance: number; sampleEveryTicks: number },
        i: number,
      ) => ({ ...l, sampleEveryTicks: i === 2 ? 12 : l.sampleEveryTicks }),
    ),
  };
  const changedText = JSON.stringify(changed);
  writeFileSync(join(root, lodPath), changedText);
  assert.throws(() => animationLodResources(root, [doc]), /STALE/);
  assert.throws(() => buildAnimationResourcePreview(input), /STALE/);
  const refreshed = buildAnimationResourcePreview({
    ...input,
    animationLod: { ...lod, lodHash: hash(changedText) },
  });
  assert.notEqual(refreshed.revision, preview.revision);
  assert.equal(
    captured.policies[lodPath].definition.levels[2].sampleEveryTicks,
    8,
  );
  results.push({
    fixture: path,
    root,
    version: d.animation.schemaVersion,
    stats: captured.stats,
    guard,
    revision: preview.revision,
    refreshedRevision: refreshed.revision,
  });
}
assert(results.length >= 2);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      results,
      sharedPolicyHostValidation: true,
      receiptIncludesPolicy: true,
      staleAndRefresh: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS captured LOD resources and production preview receipt: ' + evidence,
);
