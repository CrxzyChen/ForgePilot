import { assetCommands } from '../studio/commands/domains/asset-jobs.ts';
import { createAssetCommandContext } from '../studio/commands/host-contexts.ts';
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import {
  inspectGlb,
  validateTripoParameters,
} from '../studio/workspace/asset-jobs/tripo.ts';

const root = mkdtempSync(resolve('artifacts/tripo-assets-'));
const projectRoot = join(root, 'project');
cpSync(resolve('fixtures/authoring/tank-arena'), projectRoot, {
  recursive: true,
  filter: (path) =>
    !['.aigame', '.git', 'out'].includes(path.split(/[\\/]/u).at(-1) ?? ''),
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({ projectRoot, kernelCliPath });
const changes = new StudioChangeSetService({
  projectRoot,
  kernelCliPath,
  registry,
});
const json = Buffer.from(
  JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  }),
);
const size = Math.ceil(json.length / 4) * 4;
const glb = Buffer.alloc(20 + size + 8 + 36);
glb.write('glTF');
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(size, 12);
glb.writeUInt32LE(0x4e4f534a, 16);
glb.fill(32, 20, 20 + size);
json.copy(glb, 20);
glb.writeUInt32LE(36, 20 + size);
glb.writeUInt32LE(0x004e4942, 24 + size);
glb.writeFloatLE(1, 28 + size + 12);
glb.writeFloatLE(1, 28 + size + 28);
assert.equal(inspectGlb(glb).kind, 'model');
assert.throws(() => inspectGlb(Buffer.from('bad')));
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
let posts = 0;
let uploads = 0;
let mode = 'success';
const fetchImpl: typeof fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (
    new URL(url).hostname === 'cdn.tripo3d.ai' ||
    new URL(url).hostname === 'tripo-data.rg1.data.tripo3d.com'
  ) {
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    assert.equal(init?.redirect, 'error');
    return new Response(
      url.endsWith('.webp')
        ? Buffer.from('RIFF0000WEBP')
        : url.endsWith('.png')
          ? png
          : glb,
    );
  }
  assert.equal(
    new Headers(init?.headers).get('authorization'),
    'Bearer TEST_SECRET',
  );
  if (url.endsWith('/files')) {
    uploads++;
    assert.ok(init?.body instanceof FormData);
    return Response.json({ code: 0, data: { file_token: 'file_123' } });
  }
  if (url.includes('/generation/')) {
    posts++;
    assert.equal(typeof init?.body, 'string');
    const body = JSON.parse(init!.body as string);
    assert.equal(body.model, 'v3.1-20260211');
    assert.equal(body.imagePath, undefined);
    assert.equal(body.imageSha256, undefined);
    if (url.includes('image-to-model')) assert.equal(body.input, 'file_123');
    if (mode === 'quota')
      return Response.json(
        { code: 2010, message: 'TEST_SECRET private provider text' },
        { status: 403 },
      );
    if (mode === 'ambiguous') throw new Error('lost POST response TEST_SECRET');
    return Response.json({ code: 0, data: { task_id: `task_${posts}` } });
  }
  assert.ok(url.includes('/tasks/'));
  if (mode === 'poll-failure') throw new Error('query disconnected');
  return Response.json({
    code: 0,
    data: {
      status: 'success',
      output: {
        model_url:
          mode === 'cdn-webp'
            ? 'https://tripo-data.rg1.data.tripo3d.com/model.glb'
            : mode === 'untrusted-cdn'
              ? 'https://tripo-data.rg1.data.tripo3d.com.evil.test/model.glb'
              : 'https://cdn.tripo3d.ai/model.glb',
        rendered_image_url:
          mode === 'cdn-webp'
            ? 'https://tripo-data.rg1.data.tripo3d.com/preview.webp'
            : 'https://cdn.tripo3d.ai/preview.png',
      },
    },
  });
};
const make = () =>
  new StudioAssetJobBroker({
    projectRoot,
    registry,
    changes,
    fetchImpl,
    getCredentialRef: () => 'test-key',
    resolveCredential: () => 'TEST_SECRET',
  });
let broker = make();
const submit = (outputName: string, parameters = {}) =>
  broker.submit({
    kind: 'threeD',
    providerId: 'tripo',
    modelId: 'v3.1-20260211',
    prompt: 'A low-poly village house',
    outputName,
    parameters,
  });
const pending = submit('house.glb');
assert.equal(pending.status, 'awaitingApproval');
assert.equal(posts, 0);
const ready = await broker.approveAndRun(pending.id);
assert.equal(ready.status, 'awaitingReview', ready.error ?? '');
assert.equal(ready.candidates[0]?.mime, 'model/gltf-binary');
assert.ok(
  broker
    .previewCandidate(ready.id, ready.candidates[0]!.id)
    .dataUrl.startsWith('data:image/png;'),
);
const selected = await broker.select(ready.id, ready.candidates[0]!.id);
assert.ok(selected.importChangeSetId);
changes.approve(selected.importChangeSetId!);
changes.apply(selected.importChangeSetId!);
assert.ok(existsSync(join(projectRoot, 'assets/imported/house.glb')));
assert.equal(
  broker.list().find((job) => job.id === ready.id)?.status,
  'imported',
);
const importInput = {
  importId: 'import:tripo-house',
  modelId: 'model:tripo-house',
  resourceId: 'asset:tripo-house',
  sourcePath: 'assets/imported/house.glb',
  files: ['assets/imported/house.glb'],
  missingNormals: 'generate-flat',
  license: 'test-generated',
};
const strict = registry.execute('model.import.inspect', importInput).data as {
  status: string;
  report: { blockingLimitations: string[] };
};
assert.equal(strict.status, 'preview');
assert.deepEqual(strict.report.blockingLimitations, []);
const editable = registry.execute('model.import.inspect', {
  ...importInput,
  materialPolicy: 'base-color-only',
}).data as { status: string };
assert.equal(editable.status, 'preview', JSON.stringify(editable));
changes.rollback(selected.importChangeSetId!);
assert.equal(existsSync(join(projectRoot, 'assets/imported/house.glb')), false);
writeFileSync(join(projectRoot, 'reference.png'), png);
const image = submit('image.glb', { imagePath: 'reference.png' });
assert.equal((await broker.approveAndRun(image.id)).status, 'awaitingReview');
assert.equal(uploads, 1);
const modified = submit('modified.glb', { imagePath: 'reference.png' });
writeFileSync(
  join(projectRoot, 'reference.png'),
  Buffer.concat([png, Buffer.from('changed')]),
);
assert.equal((await broker.approveAndRun(modified.id)).status, 'failed');
assert.equal(uploads, 1);
mode = 'poll-failure';
const disconnected = submit('resume.glb');
const failed = await broker.approveAndRun(disconnected.id);
assert.equal(failed.status, 'failed');
assert.ok(failed.providerOperationId);
const previousPosts = posts;
mode = 'success';
broker = make();
assert.equal(
  (await broker.approveAndRetry(failed.id)).status,
  'awaitingReview',
);
assert.equal(posts, previousPosts);
// Simulate restart while a persisted provider operation was still running.
const storePath = join(projectRoot, '.aigame/local/asset-jobs/jobs.json');
const restartedStore = JSON.parse(readFileSync(storePath, 'utf8'));
const restartedJob = restartedStore.jobs.find(
  (job: { id: string }) => job.id === failed.id,
);
restartedJob.status = 'running';
restartedJob.candidates = [];
writeFileSync(storePath, JSON.stringify(restartedStore));
broker = make();
const recovered = await assetCommands.execute(
  'asset.resume',
  { id: failed.id },
  createAssetCommandContext(broker, () => [], 'codex'),
);
assert.equal(recovered.status, 'awaitingReview');
assert.equal(posts, previousPosts);
assetCommands.validateInput('asset.generate', {
  kind: 'threeD',
  providerId: 'tripo',
  modelId: 'v3.1-20260211',
  prompt: 'House',
  outputName: 'house.glb',
});
mode = 'ambiguous';
const lost = submit('lost.glb');
const ambiguous = await broker.approveAndRun(lost.id);
assert.equal(ambiguous.failure?.category, 'timeout-ambiguous');
broker = make();
await assert.rejects(
  () => broker.approveAndRetry(lost.id),
  /RECONCILIATION|查询|重复/u,
);
assert.equal(posts, previousPosts + 1);
mode = 'quota';
const quota = await broker.approveAndRun(submit('quota.glb').id);
assert.equal(quota.failure?.category, 'quota');
assert.equal(quota.providerSubmissionPending, false);
assert.equal(quota.failure?.message.includes('TEST_SECRET'), false);
mode = 'cdn-webp';
const cdn = await broker.approveAndRun(submit('cdn.glb').id);
assert.equal(cdn.status, 'awaitingReview');
assert.equal(cdn.candidates[0]?.previewImage?.mime, 'image/webp');
assert.ok(cdn.candidates[0]?.previewImage?.path.endsWith('.webp'));
mode = 'untrusted-cdn';
const blocked = await broker.approveAndRun(submit('blocked.glb').id);
assert.equal(blocked.failure?.code, 'ASSET_PROVIDER_URL_REJECTED');
assert.throws(
  () => validateTripoParameters({ generate_parts: true }),
  /texture=false/,
);
assert.throws(
  () =>
    validateTripoParameters({
      generate_parts: true,
      texture: false,
      pbr: true,
    }),
  /texture=false/,
);
validateTripoParameters({ generate_parts: true, texture: false, pbr: false });
mode = 'success';
const parts = await broker.approveAndRun(
  submit('parts.glb', { generate_parts: true, texture: false, pbr: false }).id,
);
assert.equal(parts.status, 'awaitingReview');
assert.equal(parts.parameters.generate_parts, true);
const store = readFileSync(
  join(projectRoot, '.aigame/local/asset-jobs/jobs.json'),
  'utf8',
);
assert.equal(store.includes('TEST_SECRET'), false);
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      cases: [
        'approval',
        'text',
        'image-upload',
        'reference-hash',
        'GLB',
        'preview',
        'transaction-import',
        'rollback',
        'resume-without-resubmit',
        'ambiguous-no-retry',
        'secret-redaction',
        'production-cdn-webp',
        'untrusted-cdn-rejected',
      ],
    },
    null,
    2,
  ),
);
writeFileSync(
  join(root, 'ui-fixture.json'),
  JSON.stringify({
    job: ready,
    providers: broker.providers(),
    preview: broker.previewCandidate(
      image.id,
      broker.list().find((job) => job.id === image.id)!.candidates[0]!.id,
    ).dataUrl,
  }),
);
console.log(root);
