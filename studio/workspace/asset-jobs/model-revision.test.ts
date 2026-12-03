import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { animationPlayerGlb } from '../../../scripts/fixtures/animation-player-glb.ts';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { exportModelGlb } from '../../model/model-glb.ts';
import { readGlbContainer } from '../../model/model-glb-container.ts';
import { importedPreviewProcessCount } from '../../model/model-import-preview-executor.ts';
import type { StudioChangeSetService } from '../changesets/index.ts';
import type { StudioCommandRegistry } from '../studio-command-registry.ts';
import { StudioAssetJobBroker } from './index.ts';

const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const candidateDirectory = '.aigame/local/asset-candidates';
const timestamp = '2026-11-09T00:00:00.000Z';

function fixtureGlb(height = 2) {
  return exportModelGlb(
    JSON.stringify({
      schemaVersion: '1.0.0',
      generatorVersion: 'forgepilot-static-1',
      modelId: 'model:revision-test',
      name: 'Revision fixture',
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
          geometry: { kind: 'box', size: [1, height, 1] },
          transform: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    }),
  ).bytes;
}

function zeroNormal(bytes: Buffer): Buffer {
  const changed = Buffer.from(bytes);
  const { document, binary } = readGlbContainer(changed);
  assert(binary);
  const meshes = document.meshes as Array<{
    primitives: Array<{ attributes: { NORMAL: number } }>;
  }>;
  const accessors = document.accessors as Array<{
    bufferView: number;
    byteOffset?: number;
    componentType: number;
    type: string;
  }>;
  const views = document.bufferViews as Array<{ byteOffset?: number }>;
  const accessor = accessors[meshes[0].primitives[0].attributes.NORMAL];
  assert.equal(accessor.componentType, 5126);
  assert.equal(accessor.type, 'VEC3');
  const offset =
    binary.byteOffset -
    changed.byteOffset +
    (views[accessor.bufferView].byteOffset ?? 0) +
    (accessor.byteOffset ?? 0);
  changed.fill(0, offset, offset + 12);
  return changed;
}

function animatedGlb(bytes: Buffer, field: 'skins' | 'animations'): Buffer {
  const { document, binary } = readGlbContainer(bytes);
  assert(binary);
  document[field] = [{}];
  return packGlb(document, binary);
}

function packGlb(
  document: Record<string, unknown>,
  binary: Uint8Array,
): Buffer {
  const json = Buffer.from(JSON.stringify(document));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4, 32);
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

function validAnimationGlb(clips: boolean, revision: boolean): Buffer {
  const { document, binary } = readGlbContainer(animationPlayerGlb());
  assert(binary);
  const normals = Buffer.alloc(36);
  for (let index = 0; index < 3; index++)
    normals.writeFloatLE(1, index * 12 + 8);
  const views = document.bufferViews as object[];
  const accessors = document.accessors as object[];
  const primitive = (
    document.meshes as {
      primitives: { attributes: Record<string, number> }[];
    }[]
  )[0].primitives[0];
  primitive.attributes.NORMAL = accessors.length;
  accessors.push({
    bufferView: views.length,
    componentType: 5126,
    type: 'VEC3',
    count: 3,
  });
  views.push({
    buffer: 0,
    byteOffset: binary.length,
    byteLength: normals.length,
  });
  const complete = Buffer.concat([binary, normals]);
  (document.buffers as { byteLength: number }[])[0].byteLength =
    complete.length;
  if (!clips) delete document.animations;
  if (revision)
    (document.nodes as { name: string }[])[1].name = 'Revised triangle';
  return packGlb(document, complete);
}

async function waitForWorker(): Promise<void> {
  const deadline = Date.now() + 3_000;
  while (importedPreviewProcessCount() === 0 && Date.now() < deadline)
    await delay(5);
  assert(
    importedPreviewProcessCount() > 0,
    'Expected actual model admission worker to start',
  );
}

void test('model revisions preserve originals and require exact candidate admission before review registration', async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'aigame-model-revision-'));
  const original = fixtureGlb(),
    revised = fixtureGlb(3);
  let sequence = 0,
    providerCalls = 0;
  const create = (
    options: {
      parent?: Buffer;
      derived?: Buffer;
      configure?: (job: StudioAssetJob) => void;
      changes?: StudioChangeSetService;
    } = {},
  ) => {
    const root = join(scratch, `project-${++sequence}`);
    const parentPath = `${candidateDirectory}/original.glb`;
    const derivedPath = `${candidateDirectory}/revised.glb`;
    const parent = options.parent ?? original,
      derived = options.derived ?? revised;
    mkdirSync(join(root, candidateDirectory), { recursive: true });
    const storePath = join(root, '.aigame/local/asset-jobs/jobs.json');
    mkdirSync(dirname(storePath), { recursive: true });
    writeFileSync(join(root, parentPath), parent);
    writeFileSync(join(root, derivedPath), derived);
    const job: StudioAssetJob = {
      id: 'asset-job:revision',
      idempotencyKey: 'idem:revision-fixture',
      completionRunId: null,
      planStepId: null,
      toolCallId: 'tool-call:revision-fixture',
      executionSource: 'broker-provider',
      kind: 'threeD',
      requestedKind: 'threeD',
      providerId: 'test-provider',
      credentialRef: null,
      modelId: 'static-fixture',
      endpointClass: 'local',
      parameterSchemaId: 'fixture:model-revision',
      routeSource: 'request-override',
      parameters: {},
      prompt: 'Local fixture; never call a provider',
      outputName: 'fixture.glb',
      variants: 1,
      attempts: 1,
      attemptHistory: [
        {
          id: 'asset-attempt:fixture',
          number: 1,
          status: 'succeeded',
          startedAt: timestamp,
          finishedAt: timestamp,
          reconciliation: 'not-required',
        },
      ],
      retryPolicy: {
        maxAttempts: 1,
        backoffBaseMs: 1000,
        backoffCapMs: 30000,
        nextRetryAt: null,
      },
      status: 'awaitingReview',
      candidates: [
        {
          id: 'candidate:original',
          artifactId: 'artifact:original',
          path: parentPath,
          sha256: hash(parent),
          mime: 'model/gltf-binary',
          bytes: parent.length,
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
      progress: {
        stage: 'finalizing',
        fraction: 1,
        message: 'Awaiting fixture review',
      },
      providerOperationId: null,
      remoteCancellationGuaranteed: false,
      estimatedCostCny: 0,
      costEstimateConfigured: false,
      actualCostCny: null,
      approval: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    options.configure?.(job);
    writeFileSync(
      storePath,
      JSON.stringify({ schemaVersion: '2.0.0', jobs: [job] }),
    );
    const owner = new AbortController();
    const broker = new StudioAssetJobBroker({
      projectRoot: root,
      registry: {
        lifetimeSignal: owner.signal,
        readText: () => ({
          source: JSON.stringify({ id: 'local:model-revision-fixture' }),
        }),
      } as unknown as StudioCommandRegistry,
      changes: options.changes,
      audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
      fetchImpl: async () => {
        providerCalls++;
        throw new Error('Local model revision must not call a provider');
      },
    });
    const request = {
      id: job.id,
      candidateId: job.candidates[0].id,
      expectedSha256: hash(parent),
      sourcePath: derivedPath,
      derivedSha256: hash(derived),
      reason: 'Fixture local model revision',
    };
    return {
      root,
      storePath,
      broker,
      owner,
      job,
      request,
      parent,
      derived,
      parentFile: join(root, parentPath),
      derivedFile: join(root, derivedPath),
    };
  };
  type Fixture = ReturnType<typeof create>;
  const unchangedAfterFailure = async (
    f: Fixture,
    operation: () => Promise<unknown>,
    expected?: RegExp | { code: string } | ((error: unknown) => boolean),
  ) => {
    const disk = readFileSync(f.storePath),
      memory = f.broker.list();
    if (expected) await assert.rejects(operation(), expected);
    else await assert.rejects(operation());
    assert.deepEqual(
      readFileSync(f.storePath),
      disk,
      'Failed registration must not change job bytes',
    );
    assert.deepEqual(
      f.broker.list(),
      memory,
      'Failed registration must not change the broker projection',
    );
    assert.equal(importedPreviewProcessCount(), 0);
    assert.equal(providerCalls, 0);
  };
  try {
    await t.test(
      'registers a review-only child, retains parent bytes and is idempotent across reopen',
      async () => {
        const f = create();
        let responsive = false;
        setImmediate(() => {
          responsive = true;
        });
        const result = await f.broker.registerModelRevision(f.request);
        assert(responsive);
        assert.equal(result.status, 'awaitingReview');
        assert.equal(result.candidates.length, 2);
        assert.deepEqual(result.candidates[0], f.job.candidates[0]);
        const child = result.candidates[1];
        assert.notEqual(child.id, f.request.candidateId);
        assert.equal(child.parentCandidateId, f.request.candidateId);
        assert.equal(child.sha256, f.request.derivedSha256);
        assert.equal(child.reviewState, 'awaitingReview');
        assert.equal(child.decision, null);
        assert.equal(child.recommendation, null);
        assert.equal(child.modelRevision?.version, 'model-revision-v1');
        assert(child.modelRevision?.id);
        assert.equal(
          child.modelRevision.sourceSha256,
          f.request.expectedSha256,
        );
        assert.equal(
          child.modelRevision.derivedSha256,
          f.request.derivedSha256,
        );
        assert.equal(child.modelRevision.reason, f.request.reason);
        assert.equal(result.selectedCandidateId, null);
        assert.equal(result.importedAssetId, null);
        assert.equal(result.importChangeSetId, null);
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        assert.deepEqual(readFileSync(f.derivedFile), f.derived);
        assert.deepEqual(readFileSync(join(f.root, child.path)), f.derived);
        const before = readFileSync(f.storePath);
        const again = await f.broker.registerModelRevision({
          ...f.request,
          reason: 'Do not replace provenance on retry',
        });
        assert.deepEqual(again, result);
        assert.deepEqual(readFileSync(f.storePath), before);
        const reopened = new StudioAssetJobBroker({
          projectRoot: f.root,
          registry: {
            lifetimeSignal: new AbortController().signal,
          } as StudioCommandRegistry,
          audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
          fetchImpl: async () => {
            providerCalls++;
            throw new Error('Must not call a provider');
          },
        });
        assert.deepEqual(
          await reopened.registerModelRevision(f.request),
          result,
        );
        assert.deepEqual(readFileSync(f.storePath), before);
        assert.equal(importedPreviewProcessCount(), 0);
        assert.equal(providerCalls, 0);
      },
    );
    await t.test(
      'rejects tampered persisted revision provenance or child hashes during an idempotent reopen',
      async () => {
        for (const field of ['sourceSha256', 'childSha256'] as const) {
          const f = create();
          await f.broker.registerModelRevision(f.request);
          const stored = JSON.parse(readFileSync(f.storePath, 'utf8')) as {
            jobs: StudioAssetJob[];
          };
          const child = stored.jobs[0].candidates[1];
          assert(child.modelRevision);
          if (field === 'sourceSha256')
            child.modelRevision.sourceSha256 = 'f'.repeat(64);
          else child.sha256 = 'f'.repeat(64);
          writeFileSync(f.storePath, JSON.stringify(stored));
          const reopened = new StudioAssetJobBroker({
            projectRoot: f.root,
            registry: {
              lifetimeSignal: f.owner.signal,
            } as StudioCommandRegistry,
            audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
            fetchImpl: async () => {
              providerCalls++;
              throw new Error('Must not call a provider');
            },
          });
          await unchangedAfterFailure(
            { ...f, broker: reopened },
            () => reopened.registerModelRevision(f.request),
            { code: 'ASSET_MODEL_REVISION_STALE' },
          );
          assert.deepEqual(readFileSync(f.parentFile), f.parent);
          assert.deepEqual(readFileSync(f.derivedFile), f.derived);
        }
      },
    );
    await t.test(
      'audit prewrite failure preserves jobs and releases the slot for a successful retry',
      async () => {
        const f = create();
        const auditPath = join(f.root, '.aigame/local/asset-jobs/audit.jsonl');
        mkdirSync(auditPath);
        const auditFailures: unknown[] = [];
        await unchangedAfterFailure(f, async () => {
          try {
            return await f.broker.registerModelRevision(f.request);
          } catch (error) {
            auditFailures.push(error);
            throw error;
          }
        });
        assert.equal(auditFailures.length, 1);
        const failure = auditFailures[0] as NodeJS.ErrnoException;
        assert.equal(failure.code, 'EISDIR', String(failure));
        // Node may open a directory then fail on write; that error has no path.
        if (failure.path === undefined) assert.equal(failure.syscall, 'write');
        else assert.equal(failure.path, auditPath, String(failure));
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        assert.deepEqual(readFileSync(f.derivedFile), f.derived);
        rmdirSync(auditPath);
        const retried = await f.broker.registerModelRevision(f.request);
        assert.equal(retried.candidates.length, 2);
        assert.equal(
          retried.candidates[1].parentCandidateId,
          f.request.candidateId,
        );
        assert.equal(retried.candidates[1].sha256, f.request.derivedSha256);
        assert.equal(retried.status, 'awaitingReview');
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        assert.equal(importedPreviewProcessCount(), 0);
      },
    );
    await t.test(
      'rejects revision-of-revision parents so import provenance cannot lose an ancestor',
      async () => {
        const f = create();
        const registered = await f.broker.registerModelRevision(f.request);
        const child = registered.candidates[1];
        const next = fixtureGlb(4);
        const sourcePath = `${candidateDirectory}/second-revision.glb`;
        writeFileSync(join(f.root, sourcePath), next);
        await unchangedAfterFailure(
          f,
          () =>
            f.broker.registerModelRevision({
              id: registered.id,
              candidateId: child.id,
              expectedSha256: child.sha256,
              sourcePath,
              derivedSha256: hash(next),
              reason: 'Fixture must use the original candidate as parent',
            }),
          { code: 'ASSET_MODEL_REVISION_PARENT_INVALID' },
        );
        assert.equal(f.broker.list()[0].candidates.length, 2);
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
      },
    );
    await t.test(
      'subsequent explicit fixture selection retains revision provenance in the import proposal',
      async () => {
        type Proposal = Parameters<
          StudioChangeSetService['prepareProposalAsync']
        >[0];
        const proposals: Proposal[] = [];
        const handle = { id: 'changeset:captured-fixture' };
        const changes = {
          prepareProposalAsync: async (input: Proposal) => {
            proposals.push(structuredClone(input));
            return handle;
          },
          persistPreparedProposal: (prepared: unknown) => {
            assert.equal(prepared, handle);
            return handle;
          },
        } as unknown as StudioChangeSetService;
        const f = create({ changes });
        const registered = await f.broker.registerModelRevision(f.request);
        const child = registered.candidates[1];
        assert.equal(
          proposals.length,
          0,
          'Registration itself must not create an import proposal',
        );
        const selected = await f.broker.select(f.job.id, child.id);
        assert.equal(selected.status, 'awaitingImportApproval');
        assert.equal(proposals.length, 1);
        const operation = proposals[0].operations[0];
        assert.equal(operation.command, 'asset.generated.import');
        const provenance = operation.input!.provenance as {
          sourceHashes: string[];
          derivedContentHashes: string[];
          transformations: unknown[];
          candidateId: string;
        };
        assert.deepEqual(provenance.sourceHashes, [f.request.expectedSha256]);
        assert.deepEqual(provenance.derivedContentHashes, [
          f.request.derivedSha256,
        ]);
        assert.deepEqual(provenance.transformations, [
          { ...child.modelRevision, parentCandidateId: f.request.candidateId },
        ]);
        assert.equal(provenance.candidateId, child.id);
        assert.equal(selected.candidates[0].reviewState, 'awaitingReview');
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        assert.equal(providerCalls, 0);
      },
    );
    await t.test(
      'accepts a corrected derivative of invalid original NORMAL without weakening static admission',
      async () => {
        const f = create({ parent: zeroNormal(original), derived: original });
        await assert.rejects(
          f.broker.previewCandidateModel({
            requestId: randomUUID(),
            jobId: f.job.id,
            candidateId: f.request.candidateId,
            expectedSha256: f.request.expectedSha256,
          }),
          /NORMAL must contain unit vectors/,
        );
        const result = await f.broker.registerModelRevision(f.request);
        assert.equal(result.candidates.length, 2);
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        const child = result.candidates[1];
        const preview = await f.broker.previewCandidateModel({
          requestId: randomUUID(),
          jobId: result.id,
          candidateId: child.id,
          expectedSha256: child.sha256,
        });
        assert.equal(preview.model.draw.geometry.triangleCount, 12);
        assert.equal(child.parentCandidateId, f.request.candidateId);
      },
    );
    await t.test(
      'rejects an invalid derived NORMAL and retains the exact failure baseline',
      async () => {
        const f = create({ derived: zeroNormal(revised) });
        await unchangedAfterFailure(
          f,
          () => f.broker.registerModelRevision(f.request),
          /NORMAL must contain unit vectors/,
        );
        assert.deepEqual(readFileSync(f.derivedFile), f.derived);
      },
    );
    await t.test(
      'rejects stale identities, hashes, unreviewable states and empty reasons',
      async () => {
        for (const patch of [
          { expectedSha256: 'f'.repeat(64) },
          { derivedSha256: 'e'.repeat(64) },
          { candidateId: 'candidate:foreign' },
          { id: 'asset-job:foreign' },
          { reason: '' },
          { reason: 'r'.repeat(1001) },
        ]) {
          const f = create();
          await unchangedAfterFailure(f, () =>
            f.broker.registerModelRevision({ ...f.request, ...patch }),
          );
        }
        for (const configure of [
          (job: StudioAssetJob) => {
            job.status = 'imported';
          },
          (job: StudioAssetJob) => {
            job.candidates[0].reviewState = 'rejected';
          },
          (job: StudioAssetJob) => {
            job.kind = 'image';
          },
        ]) {
          const f = create({ configure });
          await unchangedAfterFailure(f, () =>
            f.broker.registerModelRevision(f.request),
          );
        }
        const f = create();
        const changedParent = Buffer.from(f.parent);
        changedParent[changedParent.length - 1] ^= 1;
        writeFileSync(f.parentFile, changedParent);
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision(f.request),
        );
      },
    );
    await t.test(
      'rejects paths outside the current controlled candidate directory and junction escapes',
      async () => {
        for (const path of [
          `${candidateDirectory}/../../../outside.glb`,
          'outside.glb',
        ]) {
          const f = create();
          writeFileSync(join(f.root, 'outside.glb'), f.derived);
          await unchangedAfterFailure(f, () =>
            f.broker.registerModelRevision({ ...f.request, sourcePath: path }),
          );
        }
        const f = create();
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision({
            ...f.request,
            sourcePath: f.derivedFile,
          }),
        );
        const outside = join(scratch, 'external');
        mkdirSync(outside);
        writeFileSync(join(outside, 'derived.glb'), f.derived);
        symlinkSync(
          outside,
          join(f.root, candidateDirectory, 'linked'),
          'junction',
        );
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision({
            ...f.request,
            sourcePath: `${candidateDirectory}/linked/derived.glb`,
          }),
        );
      },
    );
    await t.test(
      'keeps the 32 MiB source budget and GLB-only contract',
      async () => {
        let f = create();
        truncateSync(f.derivedFile, 32 * 1024 * 1024 + 1);
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision(f.request),
        );
        f = create();
        writeFileSync(f.derivedFile, Buffer.alloc(0));
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision(f.request),
        );
        f = create();
        const path = `${candidateDirectory}/disguised.png`;
        writeFileSync(join(f.root, path), f.derived);
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision({ ...f.request, sourcePath: path }),
        );
        f = create({ parent: Buffer.from('not a GLB') });
        await unchangedAfterFailure(
          f,
          () => f.broker.registerModelRevision(f.request),
          (error) =>
            error instanceof ModelDocumentError &&
            error.diagnostic.code === 'MODEL_GLB_CONTAINER_INVALID',
        );
      },
    );
    await t.test(
      'registers valid skeleton and animated revisions without selecting or importing them',
      async () => {
        for (const clips of [false, true]) {
          const f = create({
            parent: validAnimationGlb(clips, false),
            derived: validAnimationGlb(clips, true),
          });
          const result = await f.broker.registerModelRevision(f.request);
          const child = result.candidates[1];
          assert.equal(result.status, 'awaitingReview');
          assert.equal(result.selectedCandidateId, null);
          assert.equal(result.importedAssetId, null);
          assert.equal(
            child.modelRevision?.sourceSha256,
            f.request.expectedSha256,
          );
          assert.equal(child.sha256, f.request.derivedSha256);
          assert.deepEqual(readFileSync(f.parentFile), f.parent);
          assert.deepEqual(readFileSync(join(f.root, child.path)), f.derived);
          const preview = await f.broker.previewCandidateModel({
            requestId: randomUUID(),
            jobId: result.id,
            candidateId: child.id,
            expectedSha256: child.sha256,
          });
          assert.equal(preview.model.animation?.source.skeletons.length, 1);
          assert.equal(preview.model.animation?.clips.length, clips ? 1 : 0);
          assert.equal(importedPreviewProcessCount(), 0);
          f.owner.abort();
        }
      },
    );
    await t.test(
      'rejects malformed skeletons and animations without accepting a static approximation',
      async () => {
        for (const field of ['skins', 'animations'] as const) {
          const f = create({ derived: animatedGlb(revised, field) });
          await unchangedAfterFailure(
            f,
            () => f.broker.registerModelRevision(f.request),
            (error: unknown) =>
              error instanceof ModelDocumentError &&
              error.diagnostic.code ===
                (field === 'skins'
                  ? 'ANIMATION_GLTF_HIERARCHY_INVALID'
                  : 'ANIMATION_GLTF_CLIP_INVALID'),
          );
        }
      },
    );
    await t.test(
      'enforces the existing candidate count bound without deleting originals',
      async () => {
        const f = create({
          configure: (job) => {
            const source = job.candidates[0];
            for (let i = 1; i < 16; i++)
              job.candidates.push({ ...source, id: `candidate:original-${i}` });
          },
        });
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision(f.request),
        );
        assert.equal(f.broker.list()[0].candidates.length, 16);
      },
    );
    await t.test(
      'pre-aborted and in-flight cancellation do not register a child and reclaim the worker',
      async () => {
        let f = create();
        await unchangedAfterFailure(f, () =>
          f.broker.registerModelRevision(f.request, {
            signal: AbortSignal.abort(),
          }),
        );
        f = create();
        const controller = new AbortController();
        await unchangedAfterFailure(f, async () => {
          const pending = f.broker.registerModelRevision(f.request, {
            signal: controller.signal,
          });
          const settled = pending.then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
          await waitForWorker();
          controller.abort();
          const result = await settled;
          if ('error' in result) throw result.error;
          return result.value;
        });
      },
    );
    await t.test(
      'retired workspace ownership cancels admission without registering a child',
      async () => {
        const f = create();
        await unchangedAfterFailure(f, async () => {
          const pending = f.broker.registerModelRevision(f.request);
          const settled = pending.then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
          await waitForWorker();
          f.owner.abort();
          const result = await settled;
          if ('error' in result) throw result.error;
          return result.value;
        });
      },
    );
    await t.test(
      'changes to the original during admission prevent a stale child commit',
      async () => {
        const f = create();
        await unchangedAfterFailure(f, async () => {
          const pending = f.broker.registerModelRevision(f.request);
          const settled = pending.then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
          await waitForWorker();
          const changed = Buffer.from(f.parent);
          changed[changed.length - 1] ^= 1;
          writeFileSync(f.parentFile, changed);
          const result = await settled;
          if ('error' in result) throw result.error;
          return result.value;
        });
      },
    );
    await t.test(
      'same-job concurrent registration cannot duplicate or overwrite the registered revision',
      async () => {
        const f = create();
        const results = await Promise.allSettled([
          f.broker.registerModelRevision(f.request),
          f.broker.registerModelRevision(f.request),
        ]);
        assert.equal(
          results.filter((result) => result.status === 'fulfilled').length,
          1,
        );
        assert.equal(
          results.filter((result) => result.status === 'rejected').length,
          1,
        );
        const stored = f.broker.list()[0];
        assert.equal(stored.candidates.length, 2);
        assert.equal(
          stored.candidates[1].parentCandidateId,
          f.request.candidateId,
        );
        assert.equal(stored.candidates[1].sha256, f.request.derivedSha256);
        assert.deepEqual(readFileSync(f.parentFile), f.parent);
        assert.equal(importedPreviewProcessCount(), 0);
        assert.equal(providerCalls, 0);
      },
    );
  } finally {
    assert.equal(importedPreviewProcessCount(), 0);
    assert.equal(providerCalls, 0);
    const target = resolve(scratch);
    assert.equal(dirname(target), resolve(tmpdir()));
    assert(target.split(/[\\/]/).at(-1)!.startsWith('aigame-model-revision-'));
    rmSync(target, { recursive: true, force: true });
  }
});
