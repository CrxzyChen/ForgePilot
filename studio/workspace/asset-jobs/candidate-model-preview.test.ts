import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { StudioAssetJobBroker } from './index.ts';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import type { StudioCommandRegistry } from '../studio-command-registry.ts';
import { exportModelGlb } from '../../model/model-glb.ts';
import { readGlbContainer } from '../../model/model-glb-container.ts';
import { importedPreviewProcessCount } from '../../model/model-import-preview-executor.ts';
import { modelPng } from '../../../scripts/fixtures/model-png.ts';
import { animationPlayerGlb } from '../../../scripts/fixtures/animation-player-glb.ts';
import { sampleAnimationSourceTick } from '../../animation/animation-sampler.ts';
import { animationSkinPalette } from '../../animation/animation-skinning.ts';
import { animationNodeMeshPoseTransform } from '../../animation/animation-node-mesh-sampling.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { assertAssetCandidateAnimationBudget } from '../../model/asset-candidate-preview-budget.ts';

const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const fixtureGlb = () =>
  exportModelGlb(
    JSON.stringify({
      schemaVersion: '1.0.0',
      generatorVersion: 'forgepilot-static-1',
      modelId: 'model:preview-test',
      name: 'Candidate preview',
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      parameters: [],
      materials: [
        { id: 'material:stone', name: 'Stone', baseColor: [0.4, 0.5, 0.6, 1] },
      ],
      parts: [
        {
          id: 'part:body',
          name: 'Body',
          parentId: null,
          materialId: 'material:stone',
          geometry: { kind: 'box', size: [1, 2, 1] },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    }),
  ).bytes;
function editGlb(
  bytes: Buffer,
  edit: (document: Record<string, unknown>) => void,
) {
  const { document, binary } = readGlbContainer(bytes);
  assert(binary);
  edit(document);
  return packGlb(document, binary);
}
function packGlb(document: Record<string, unknown>, binary: Uint8Array) {
  const json = Buffer.from(JSON.stringify(document)),
    padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
  json.copy(padded);
  const result = Buffer.alloc(28 + padded.length + binary.length);
  result.writeUInt32LE(0x46546c67, 0);
  result.writeUInt32LE(2, 4);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(padded.length, 12);
  result.writeUInt32LE(0x4e4f534a, 16);
  padded.copy(result, 20);
  result.writeUInt32LE(binary.length, 20 + padded.length);
  result.writeUInt32LE(0x004e4942, 24 + padded.length);
  Buffer.from(binary).copy(result, 28 + padded.length);
  return result;
}

/** Existing analytic fixture plus explicit authored normals: preview never invents missing normals. */
function animatedFixtureGlb(mode: 'skin' | 'rig' | 'node') {
  const { document, binary } = readGlbContainer(animationPlayerGlb());
  assert(binary);
  const normals = Buffer.alloc(36);
  for (let index = 0; index < 3; index++) normals.writeFloatLE(1, index * 12 + 8);
  const views = document.bufferViews as object[], accessors = document.accessors as object[];
  const primitive = (document.meshes as { primitives: { attributes: Record<string, number> }[] }[])[0].primitives[0];
  primitive.attributes.NORMAL = accessors.length;
  accessors.push({ bufferView: views.length, componentType: 5126, type: 'VEC3', count: 3 });
  views.push({ buffer: 0, byteOffset: binary.length, byteLength: normals.length });
  const result = Buffer.concat([binary, normals]);
  (document.buffers as { byteLength: number }[])[0].byteLength = result.length;
  if (mode === 'rig') delete document.animations;
  else if (mode === 'node') {
    delete document.skins;
    delete (document.nodes as { skin?: number }[])[1].skin;
    delete primitive.attributes.JOINTS_0;
    delete primitive.attributes.WEIGHTS_0;
    (document.animations as { channels: { target: { node: number } }[] }[])[0].channels[0].target.node = 1;
  } else {
    const clips = document.animations as { name: string }[];
    clips.push({ ...structuredClone(clips[0]), name: 'Second motion' });
  }
  return packGlb(document, result);
}

void test('candidate model preview uses exact bounded local sources without writes or provider calls', async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'aigame-candidate-model-'));
  const root = join(scratch, 'project'),
    directory = '.aigame/local/asset-candidates';
  mkdirSync(join(root, directory), { recursive: true });
  mkdirSync(join(root, '.aigame/local/asset-jobs'), { recursive: true });
  const original = fixtureGlb();
  let networkCalls = 0;
  const create = (
    options: {
      bytes?: Buffer;
      path?: string;
      declaredBytes?: number;
      parameters?: Record<string, string>;
      disk?: Buffer;
    } = {},
  ) => {
    const bytes = options.bytes ?? original,
      path = options.path ?? `${directory}/model.glb`,
      sha256 = hash(bytes);
    if (!options.path) writeFileSync(join(root, path), options.disk ?? bytes);
    const job: StudioAssetJob = {
      id: 'asset-job:preview',
      kind: 'threeD',
      requestedKind: 'threeD',
      idempotencyKey: 'preview-test',
      toolCallId: 'preview-test',
      completionRunId: null,
      planStepId: null,
      executionSource: 'broker-provider',
      providerId: 'test-provider',
      credentialRef: null,
      modelId: 'static-fixture',
      endpointClass: 'local',
      parameterSchemaId: 'fixture:static-model',
      routeSource: 'request-override',
      prompt: 'Local test fixture, never sent to a provider',
      outputName: 'model.glb',
      variants: 1,
      attempts: 1,
      status: 'awaitingReview',
      parameters: options.parameters ?? {},
      attemptHistory: [
        {
          id: 'asset-attempt:preview',
          number: 1,
          status: 'succeeded',
          startedAt: '2026-11-09T00:00:00.000Z',
          finishedAt: '2026-11-09T00:00:00.000Z',
          reconciliation: 'not-required',
        },
      ],
      retryPolicy: {
        maxAttempts: 1,
        backoffBaseMs: 1000,
        backoffCapMs: 30000,
        nextRetryAt: null,
      },
      progress: {
        stage: 'finalizing',
        fraction: 1,
        message: 'Local fixture awaits review',
      },
      candidates: [
        {
          id: 'candidate:preview',
          artifactId: 'artifact:preview',
          path,
          sha256,
          mime: 'model/gltf-binary',
          bytes: options.declaredBytes ?? bytes.length,
          media: {
            kind: 'model',
            format: 'glb',
            meshes: 1,
            materials: 1,
            animations: 0,
          },
          reviewState: 'awaitingReview',
          recommendation: null,
          decision: null,
          parentCandidateId: null,
        },
      ],
      selectedCandidateId: null,
      importedAssetId: null,
      importChangeSetId: null,
      reviewDecisionId: null,
      rejectedCandidateIds: [],
      regeneration: null,
      error: null,
      failure: null,
      providerOperationId: null,
      remoteCancellationGuaranteed: false,
      estimatedCostCny: 0,
      costEstimateConfigured: false,
      actualCostCny: null,
      approval: null,
      createdAt: '2026-11-09T00:00:00.000Z',
      updatedAt: '2026-11-09T00:00:00.000Z',
    };
    writeFileSync(
      join(root, '.aigame/local/asset-jobs/jobs.json'),
      JSON.stringify({ schemaVersion: '2.0.0', jobs: [job] }),
    );
    const broker = new StudioAssetJobBroker({
      projectRoot: root,
      registry: {} as StudioCommandRegistry,
      audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
      fetchImpl: async () => {
        networkCalls++;
        throw new Error('Preview must not call a provider');
      },
    });
    const request = {
      requestId: randomUUID(),
      jobId: job.id,
      candidateId: job.candidates[0].id,
      expectedSha256: sha256,
    };
    return { broker, request };
  };
  const files = () =>
    Object.fromEntries(
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => {
          const path = join(entry.parentPath, entry.name);
          return [relative(root, path), hash(readFileSync(path))];
        }),
    );
  try {
    await t.test(
      'real worker returns drawable geometry, preserves state and releases process',
      async () => {
        const { broker, request } = create(),
          before = files();
        let responsive = false;
        setImmediate(() => {
          responsive = true;
        });
        const result = await broker.previewCandidateModel(request);
        assert(responsive);
        assert.equal(result.requestId, request.requestId);
        assert.equal(result.sha256, request.expectedSha256);
        assert.equal(result.jobId, request.jobId);
        assert.equal(result.candidateId, request.candidateId);
        assert.equal(result.model.draw.geometry.triangleCount, 12);
        assert.equal(result.model.draw.geometry.meshes.length, 1);
        assert.equal(result.model.images.length, 0);
        assert.deepEqual(files(), before);
        assert.equal(importedPreviewProcessCount(), 0);
        assert.equal(networkCalls, 0);
      },
    );
    await t.test(
      'rejects stale request and invalid candidate identity before reading',
      async () => {
        const { broker, request } = create();
        await assert.rejects(
          broker.previewCandidateModel({
            ...request,
            expectedSha256: 'f'.repeat(64),
          }),
          /候选版本已变化/,
        );
        await assert.rejects(
          broker.previewCandidateModel({
            ...request,
            candidateId: 'candidate:foreign',
          }),
          /候选不存在/,
        );
        await assert.rejects(
          broker.previewCandidateModel({
            ...request,
            arbitraryPath: 'secret',
          } as typeof request),
          /请求无效/,
        );
      },
    );
    await t.test('rejects modified GLB bytes and malformed GLB', async () => {
      const changed = Buffer.from(original);
      changed[changed.length - 1] ^= 1;
      let value = create({ disk: changed });
      await assert.rejects(
        value.broker.previewCandidateModel(value.request),
        /候选内容已变化/,
      );
      value = create({ bytes: Buffer.from('not a GLB') });
      await assert.rejects(
        value.broker.previewCandidateModel(value.request),
        /Truncated GLB/,
      );
    });
    await t.test(
      'rejects traversal and junctions instead of using external files',
      async () => {
        writeFileSync(join(root, 'outside.glb'), original);
        let value = create({ path: `${directory}/../../../outside.glb` });
        await assert.rejects(
          value.broker.previewCandidateModel(value.request),
          /path|路径|segments/,
        );
        const outside = join(scratch, 'outside');
        mkdirSync(outside);
        writeFileSync(join(outside, 'model.glb'), original);
        symlinkSync(outside, join(root, directory, 'linked'), 'junction');
        value = create({ path: `${directory}/linked/model.glb` });
        await assert.rejects(
          value.broker.previewCandidateModel(value.request),
          /路径不安全/,
        );
      },
    );
    await t.test('retains the 32 MiB candidate source budget', async () => {
      let value = create({ declaredBytes: 32 * 1024 * 1024 + 1 });
      await assert.rejects(
        value.broker.previewCandidateModel(value.request),
        /32 MiB/,
      );
      value = create();
      truncateSync(join(root, directory, 'model.glb'), 32 * 1024 * 1024 + 1);
      await assert.rejects(
        value.broker.previewCandidateModel(value.request),
        /读取预算/,
      );
    });
    await t.test(
      'rejects malformed animation tables and external dependencies without deleting source data',
      async () => {
        for (const field of ['skins', 'animations']) {
          const bytes = editGlb(original, (document) => {
              document[field] = [{}];
            }),
            value = create({ bytes });
          await assert.rejects(
            value.broker.previewCandidateModel(value.request),
            (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === (field === 'skins' ? 'ANIMATION_GLTF_HIERARCHY_INVALID' : 'ANIMATION_GLTF_CLIP_INVALID'),
          );
          assert.equal(
            hash(readFileSync(join(root, directory, 'model.glb'))),
            hash(bytes),
          );
        }
        const value = create({
          bytes: editGlb(original, (document) => {
            (document.buffers as Record<string, unknown>[])[0].uri =
              'https://example.invalid/external.bin';
          }),
        });
        await assert.rejects(
          value.broker.previewCandidateModel(value.request),
          /Unsafe dependency URI/,
        );
        assert.equal(networkCalls, 0);
      },
    );
    await t.test('real worker returns skin-only bind pose and multiple playable embedded clips without writes', async () => {
      for (const mode of ['rig', 'skin'] as const) {
        const bytes = animatedFixtureGlb(mode), { broker, request } = create({ bytes }), before = files();
        const preview = await broker.previewCandidateModel(request), animation = preview.model.animation;
        assert(animation);
        assert.equal(animation.source.format, 'prepared-animation-playback/1');
        assert.equal(animation.source.sourceSha256, request.expectedSha256);
        assert(!Object.hasOwn(animation.source.skins[0], 'vertices'));
        assert(!Object.hasOwn(preview.model.draw.geometry.meshes[0], 'sourceVertexIds'));
        assert.equal(animation.parts.length, 1);
        assert.equal(animation.parts[0].kind, 'skin');
        assert.equal(animation.parts[0].boneIds.length, 1);
        assert.equal(animation.parts[0].vertexBytes.byteLength, 3 * 128);
        assert.equal(animation.parts[0].partId, preview.model.draw.geometry.meshes[0].partId);
        assert.equal(assertAssetCandidateAnimationBudget(preview.model), 4 + 3 * (44 + 128 + 64) + 64);
        assert.equal(animation.clips.length, mode === 'rig' ? 0 : 2);
        const rest = animationSkinPalette(animation.source, animation.parts[0].bindingId);
        assert.equal(rest.size, 1);
        if (mode === 'skin') {
          assert.deepEqual(animation.clips.map(clip => clip.name), ['Move', 'Second motion']);
          for (const clip of animation.clips) {
            const poses = new Map(sampleAnimationSourceTick(animation.source, clip.id, 30).poses.map(value => [value.id, value.pose]));
            assert.notDeepEqual(animationSkinPalette(animation.source, animation.parts[0].bindingId, poses), rest);
          }
        }
        assert.deepEqual(files(), before);
        assert.equal(networkCalls, 0);
        assert.equal(importedPreviewProcessCount(), 0);
      }
    });
    await t.test('node TRS animation retains its semantic mesh binding', async () => {
      const { broker, request } = create({ bytes: animatedFixtureGlb('node') }), before = files();
      const preview = await broker.previewCandidateModel(request), animation = preview.model.animation!;
      assert.equal(animation.source.skins.length, 0);
      assert.equal(animation.parts[0].kind, 'node');
      assert.deepEqual(animation.parts[0].boneIds, []);
      const clip = animation.clips[0], poses = sampleAnimationSourceTick(animation.source, clip.id, 30).poses;
      const transform = animationNodeMeshPoseTransform(animation.source, animation.parts[0].bindingId, animation.meshResourceId, animation.parts[0].sourcePartId, poses);
      assert.equal(transform[12], 0.5);
      assert.equal(transform[13], 0.25);
      assert.deepEqual(files(), before);
      assert.equal(importedPreviewProcessCount(), 0);
    });
    await t.test('bind-pose framing includes translated and scaled nodes and offset skeletons without baking source geometry', async () => {
      for (const mode of ['node', 'rig'] as const) {
        const bytes = editGlb(animatedFixtureGlb(mode), document => {
          const nodes = document.nodes as Record<string, unknown>[];
          if (mode === 'node') {
            nodes.push({ name: 'Offset parent', translation: [100, 20, 0], scale: [3, 2, 1], children: [1] });
            (document.scenes as { nodes: number[] }[])[0].nodes = [0, 2];
          } else nodes[0].translation = [100, 20, 0];
        });
        const { broker, request } = create({ bytes }), before = files();
        const result = await broker.previewCandidateModel(request), bounds = result.model.animation!.bounds;
        assert.deepEqual(bounds.min, [100, 20, 0]);
        assert(Math.abs(bounds.max[0] - (mode === 'node' ? 101.8 : 100.6)) < 1e-6);
        assert.equal(bounds.max[1], mode === 'node' ? 22 : 21);
        assert.deepEqual(result.model.draw.geometry.bounds!.min, [0, 0, 0]);
        assert.deepEqual(files(), before);
        assert.equal(importedPreviewProcessCount(), 0);
      }
    });
    await t.test('animation preview retains strict authored normal and joint validation', async () => {
      const valid = animatedFixtureGlb('skin');
      const missing = create({ bytes: animationPlayerGlb() });
      await assert.rejects(missing.broker.previewCandidateModel(missing.request), (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === 'MODEL_GLTF_PRIMITIVE_UNSUPPORTED');
      const { document, binary } = readGlbContainer(valid);
      assert(binary);
      const invalidNormals = Buffer.from(binary);
      invalidNormals.writeFloatLE(2, invalidNormals.length - 4);
      const normal = create({ bytes: packGlb(document, invalidNormals) });
      const before = files();
      await assert.rejects(normal.broker.previewCandidateModel(normal.request), /unit vectors/);
      assert.deepEqual(files(), before);
      const joint = create({ bytes: editGlb(valid, value => { (value.skins as { joints: number[] }[])[0].joints = [99]; }) });
      await assert.rejects(joint.broker.previewCandidateModel(joint.request), /joint|Joint|node|Node/);
      assert.equal(importedPreviewProcessCount(), 0);
      assert.equal(networkCalls, 0);
    });
    await t.test(
      'reference failures are separate from independently verified model geometry',
      async () => {
        let value = create({
          parameters: {
            imagePath: `${directory}/missing.png`,
            imageSha256: '0'.repeat(64),
          },
        });
        let result = await value.broker.previewCandidateModel(value.request);
        assert.equal(result.model.draw.geometry.triangleCount, 12);
        assert.equal(result.reference, undefined);
        assert(result.referenceError);
        value = create({
          parameters: { imagePath: `${directory}/missing.png` },
        });
        result = await value.broker.previewCandidateModel(value.request);
        assert(result.referenceError);
        assert.equal(result.reference, undefined);
        const png = modelPng(3, 255),
          path = `${directory}/reference.png`;
        writeFileSync(join(root, path), png);
        value = create({
          parameters: { imagePath: path, imageSha256: hash(png) },
        });
        result = await value.broker.previewCandidateModel(value.request);
        assert.equal(result.reference?.sha256, hash(png));
        assert.equal(result.reference?.path, path);
        assert.equal(
          result.reference!.dataUrl,
          `data:image/png;base64,${png.toString('base64')}`,
        );
        assert.equal(result.referenceError, undefined);
        writeFileSync(join(root, path), modelPng(7, 255));
        result = await value.broker.previewCandidateModel({
          ...value.request,
          requestId: randomUUID(),
        });
        assert.equal(result.reference, undefined);
        assert.match(result.referenceError!, /内容已变化/);
      },
    );
    await t.test(
      'already-cancelled work does not start a preview process',
      async () => {
        const { broker, request } = create();
        await assert.rejects(
          broker.previewCandidateModel(request, {
            signal: AbortSignal.abort(),
          }),
          /cancelled before start/,
        );
        assert.equal(importedPreviewProcessCount(), 0);
        assert.equal(networkCalls, 0);
      },
    );
  } finally {
    assert.equal(importedPreviewProcessCount(), 0);
    const resolved = resolve(scratch);
    assert.equal(resolve(join(resolved, '..')), resolve(tmpdir()));
    assert(
      resolved.split(/[\\/]/).at(-1)!.startsWith('aigame-candidate-model-'),
    );
    rmSync(resolved, { recursive: true, force: true });
  }
});
