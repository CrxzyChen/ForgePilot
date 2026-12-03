/// <reference types="node" />
/** Exact supplied eye revisions: private owner only, never selects/imports/live-project writes. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import type { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import type { StudioAssetJob } from '../studio/contracts/commands/asset-jobs.ts';

const source = resolve('work/projects/starfield-farm');
const base = resolve('artifacts/studio-candidate-quality-20261110');
const out = mkdtempSync(join(base, 'eye-revision-private-')),
  root = join(out, 'project');
const record = JSON.parse(
  readFileSync(join(base, 'eye-repair-v3/repair-record.json'), 'utf8'),
);
const originalJobs = JSON.parse(
  readFileSync(join(source, '.aigame/local/asset-jobs/jobs.json'), 'utf8'),
).jobs as StudioAssetJob[];
const jobs = originalJobs.filter((job) =>
  record.records.some((item: { jobId: string }) => item.jobId === job.id),
);
assert.equal(jobs.length, 3);
assert(
  jobs.every(
    (job) => job.status === 'awaitingReview' && !job.selectedCandidateId,
  ),
);
const hash = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const write = (path: string, value: Uint8Array | string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, value);
};
const storePath = join(root, '.aigame/local/asset-jobs/jobs.json');
write(storePath, JSON.stringify({ schemaVersion: '2.0.0', jobs }));
write(
  join(root, 'project.aigame.json'),
  readFileSync(join(source, 'project.aigame.json')),
);
for (const item of record.records) {
  const original = readFileSync(join(source, item.sourcePath)),
    derived = readFileSync(item.derivedPath);
  assert.equal(hash(original), item.sourceSha256);
  assert.equal(hash(derived), item.derivedSha256);
  write(join(root, item.sourcePath), original);
  write(
    join(
      root,
      `.aigame/local/asset-candidates/eye-revision-stage/${item.key}.glb`,
    ),
    derived,
  );
}
let providerCalls = 0;
const owner = new AbortController();
const open = () =>
  new StudioAssetJobBroker({
    projectRoot: root,
    audioInspectorPath: resolve('target/debug/ai-game-player.exe'),
    registry: {
      lifetimeSignal: owner.signal,
      readText: (path: string) => ({
        source: readFileSync(join(root, path), 'utf8'),
      }),
    } as unknown as StudioCommandRegistry,
    fetchImpl: async () => {
      providerCalls++;
      throw Error('PRIVATE_REVISION_NETWORK_FORBIDDEN');
    },
  });
let broker = open();
const cases = [];
for (const item of record.records) {
  const input = {
    id: item.jobId,
    candidateId: item.candidateId,
    expectedSha256: item.sourceSha256,
    sourcePath: `.aigame/local/asset-candidates/eye-revision-stage/${item.key}.glb`,
    derivedSha256: item.derivedSha256,
    reason:
      '私有副本验证眼部贴图修订；原始几何、骨骼、权重、动画保留，未选择或导入。',
  };
  const before = readFileSync(storePath);
  await assert.rejects(
    broker.registerModelRevision({ ...input, expectedSha256: '0'.repeat(64) }),
    /版本已变化|HASH_MISMATCH/,
  );
  await assert.rejects(
    broker.registerModelRevision(input, { signal: AbortSignal.abort() }),
    /取消|CANCELLED/,
  );
  assert.deepEqual(readFileSync(storePath), before);
  if (item.key === 'actions') {
    const controller = new AbortController(),
      pending = broker.registerModelRevision(input, {
        signal: controller.signal,
      });
    const settled = pending.then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    for (let i = 0; i < 200 && importedPreviewProcessCount() === 0; i++)
      await sleep(5);
    assert(importedPreviewProcessCount() > 0);
    controller.abort();
    const result = await settled;
    assert('error' in result);
    assert.deepEqual(readFileSync(storePath), before);
    assert.equal(importedPreviewProcessCount(), 0);
  }
  const result = await broker.registerModelRevision(input),
    revision = result.candidates.find(
      (candidate) =>
        candidate.modelRevision?.derivedSha256 === item.derivedSha256,
    )!;
  assert(revision);
  assert.equal(result.status, 'awaitingReview');
  assert.equal(result.selectedCandidateId, null);
  assert.equal(revision.reviewState, 'awaitingReview');
  assert.equal(revision.modelRevision!.sourceSha256, item.sourceSha256);
  assert.equal(
    hash(readFileSync(join(root, item.sourcePath))),
    item.sourceSha256,
  );
  assert.equal(
    hash(readFileSync(join(root, revision.path))),
    item.derivedSha256,
  );
  broker = open();
  const reopened = await broker.registerModelRevision(input);
  assert.equal(reopened.candidates.length, result.candidates.length);
  const preview = await broker.previewCandidateModel({
    requestId: randomUUID(),
    jobId: reopened.id,
    candidateId: revision.id,
    expectedSha256: revision.sha256,
  });
  assert.equal(preview.sha256, item.derivedSha256);
  assert.equal(
    preview.model.animation?.clips.length ?? 0,
    item.key === 'actions' ? 2 : 0,
  );
  if (item.key !== 'static')
    assert(preview.model.animation?.source.skeletons.length);
  cases.push({
    key: item.key,
    revisionId: revision.id,
    sourceSha256: item.sourceSha256,
    derivedSha256: revision.sha256,
    clips: preview.model.animation?.clips.length ?? 0,
    skeletons: preview.model.animation?.source.skeletons.length ?? 0,
    selected: false,
    imported: false,
    reopenedIdempotently: true,
    hashMismatchRejected: true,
    cancelledWithoutWrites: true,
  });
}
assert.equal(providerCalls, 0);
assert.equal(importedPreviewProcessCount(), 0);
owner.abort();
write(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      cases,
      providerCalls,
      workersAfterClose: importedPreviewProcessCount(),
      scope:
        'PRIVATE_SELECTED_JOB_CLONE_REGISTRATION_AND_REOPEN_ONLY; NO_LIVE_PROJECT_WRITES',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ out, status: 'PASS', cases: cases.length }));
