import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mock, test, type TestContext } from 'node:test';
import type { AssetImportReview } from '../../contracts/asset-import-review.ts';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { StudioChangeSetService } from '../changesets/index.ts';
import { StudioCommandRegistry } from '../studio-command-registry.ts';
import { StudioAssetJobBroker } from './index.ts';

const scratch = mkdtempSync(resolve('artifacts/asset-import-review-test-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(scratch, 'private-service');
let sequence = 0;
function fixture(t: TestContext) {
  const root = join(scratch, `project-${++sequence}`);
  cpSync(resolve('fixtures/authoring/tank-arena'), root, {
    recursive: true,
    filter: path => !['.git', '.aigame', 'dist', 'out'].includes(path.split(/[\\/]/u).at(-1)!),
  });
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath });
  const changes = new StudioChangeSetService({ projectRoot: root, kernelCliPath, registry, defaultReviewProtocol: 'changeset-review/2' });
  const broker = new StudioAssetJobBroker({ projectRoot: root, registry, changes });
  const job = broker.run(broker.submit({
    kind: 'image', providerId: 'local-placeholder', prompt: 'Exact scoped native import fixture',
    outputName: 'review-fixture.svg', variants: 2,
  }).id);
  const request = { requestId: `request:${sequence}`, jobId: job.id,
    candidateId: job.candidates[0].id, expectedSha256: job.candidates[0].sha256 };
  t.after(() => registry.dispose());
  return { root, registry, changes, broker, job, request,
    store: join(root, '.aigame/local/asset-jobs/jobs.json'),
    manifest: join(root, 'assets/asset-manifest.json') };
}
const confirm = (review: AssetImportReview) => ({ reviewId: review.reviewId,
  jobId: review.jobId, candidateId: review.candidateId,
  expectedSha256: review.sha256, scopeHash: review.scopeHash });
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
};
const changeFile = (root: string, id: string) => join(root, '.aigame/local/changes', `${id.replace(':', '_')}.json`);

void test('native candidate import has one exact confirmation and keeps ChangeSet transactions', async t => {
  await t.test('preview is read-only; duplicate confirmation applies once; owned files roll back exactly', async t => {
    const f = fixture(t), before = readFileSync(f.manifest), jobBefore = readFileSync(f.store);
    const review = await f.broker.prepareImportReview(f.request);
    assert.equal(f.changes.list().length, 0);
    assert.deepEqual(readFileSync(f.store), jobBefore);
    assert.deepEqual(readFileSync(f.manifest), before);
    assert(review.files.some(file => file.path === 'assets/asset-manifest.json' && file.action === 'replace'));
    assert(review.files.some(file => file.action === 'add' && file.path.endsWith('.svg')));
    const apply = mock.method(f.changes, 'apply');
    const [first, second] = await Promise.all([
      f.broker.confirmImportReview(confirm(review)), f.broker.confirmImportReview(confirm(review)),
    ]);
    assert.deepEqual(first, second);
    assert.equal(first.status, 'imported');
    assert.equal(apply.mock.callCount(), 1);
    assert.equal(f.changes.list().length, 1);
    const change = f.changes.read(first.importChangeSetId!);
    assert.equal(change.status, 'applied');
    assert.equal(change.reviewProtocol, 'changeset-review/2');
    assert(change.approval);
    assert.equal(change.approval.authority, undefined);
    const audit = readFileSync(join(f.root, '.aigame/local/asset-jobs/audit.jsonl'), 'utf8');
    assert(audit.includes('asset-import.confirmed'));
    assert(audit.includes(review.scopeHash));
    f.changes.rollback(change.id);
    assert.deepEqual(readFileSync(f.manifest), before);
    for (const file of review.files.filter(file => file.beforeHash === null)) assert(!existsSync(join(f.root, file.path)));
    assert.equal(f.broker.list().find(job => job.id === f.job.id)?.status, 'awaitingReview');
    apply.mock.restore();
    // A previous rolled-back reference does not strand the next human review.
    const renewed = await f.broker.prepareImportReview({ ...f.request, requestId: 'review:after-rollback' });
    assert.equal(renewed.existingChangeSetId, undefined);
    f.broker.cancelImportReview({ requestId: renewed.requestId });
  });

  await t.test('candidate, project and scope revisions require a fresh review', async t => {
    const f = fixture(t), review = await f.broker.prepareImportReview(f.request);
    await assert.rejects(f.broker.confirmImportReview({ ...confirm(review), scopeHash: '0'.repeat(64) }), { code: 'ASSET_IMPORT_REVIEW_STALE' });
    const manifest = readFileSync(f.manifest);
    writeFileSync(f.manifest, Buffer.concat([manifest, Buffer.from('\n')]));
    await assert.rejects(f.broker.confirmImportReview(confirm(review)), { code: 'ASSET_IMPORT_REVIEW_STALE' });
    assert.equal(f.changes.list().length, 0);
    assert.equal(f.broker.list()[0].selectedCandidateId, null);
    const refreshed = await f.broker.prepareImportReview({ ...f.request, requestId: 'review:new-base' });
    writeFileSync(join(f.root, f.job.candidates[0].path), Buffer.alloc(f.job.candidates[0].bytes, 1));
    await assert.rejects(f.broker.confirmImportReview(confirm(refreshed)), { code: 'ASSET_CANDIDATE_HASH_MISMATCH' });
    assert.equal(f.changes.list().length, 0);
  });

  await t.test('cancellation before prepare returns releases authority without selecting or persisting', async t => {
    const f = fixture(t), ready = deferred(), release = deferred();
    const original = f.changes.prepareProposalAsync.bind(f.changes);
    const probe = mock.method(f.changes, 'prepareProposalAsync', async (...args: Parameters<typeof original>) => {
      const result = await original(...args); ready.release(); await release.promise; return result;
    });
    const pending = f.broker.prepareImportReview(f.request);
    const rejected = assert.rejects(pending, { code: 'ASSET_IMPORT_REVIEW_CANCELLED' });
    await ready.promise;
    assert.deepEqual(f.broker.cancelImportReview({ requestId: f.request.requestId }), { cancelled: true });
    release.release(); await rejected; probe.mock.restore();
    assert.equal(f.changes.list().length, 0);
    assert.equal(f.broker.list()[0].selectedCandidateId, null);
    const next = await f.broker.prepareImportReview(f.request);
    f.broker.cancelImportReview({ requestId: next.requestId, reviewId: next.reviewId });
    await assert.rejects(f.broker.confirmImportReview(confirm(next)), { code: 'ASSET_IMPORT_REVIEW_STALE' });
  });

  await t.test('late rejection during approval preparation wins before durable approval', async t => {
    const f = fixture(t), review = await f.broker.prepareImportReview(f.request);
    const ready = deferred(), release = deferred(), original = f.registry.prepareChangeSetApproval.bind(f.registry);
    const probe = mock.method(f.registry, 'prepareChangeSetApproval', async (...args: Parameters<typeof original>) => {
      const result = await original(...args); ready.release(); await release.promise; return result;
    });
    const pending = f.broker.confirmImportReview(confirm(review));
    const rejected = assert.rejects(pending, { code: 'ASSET_REVIEW_STALE' });
    await ready.promise;
    f.broker.rejectCandidate(f.job.id, f.request.candidateId, 'Human changed decision during preparation');
    release.release(); await rejected; probe.mock.restore();
    assert.equal(f.changes.list().length, 1);
    assert.equal(f.changes.list()[0].status, 'awaitingApproval');
    assert.equal(f.changes.list()[0].approval, null);
    assert(!readFileSync(f.manifest, 'utf8').includes('review-fixture.svg'));
  });

  await t.test('workspace retirement invalidates prepared reviews', async t => {
    const f = fixture(t), review = await f.broker.prepareImportReview(f.request);
    f.registry.dispose();
    await assert.rejects(f.broker.confirmImportReview(confirm(review)), { code: 'ASSET_IMPORT_REVIEW_STALE' });
    assert(!readFileSync(f.manifest, 'utf8').includes('review-fixture.svg'));
  });

  await t.test('legacy selected proposal stays pending until one explicit confirmation', async t => {
    const f = fixture(t), selected = await f.broker.select(f.job.id, f.request.candidateId);
    const decision = selected.reviewDecisionId;
    const review = await f.broker.prepareImportReview(f.request);
    assert.equal(review.existingChangeSetId, selected.importChangeSetId);
    assert.equal(f.changes.read(selected.importChangeSetId!).status, 'awaitingApproval');
    assert.equal(f.broker.list()[0].status, 'awaitingImportApproval');
    const imported = await f.broker.confirmImportReview(confirm(review));
    assert.equal(imported.status, 'imported');
    assert.equal(imported.reviewDecisionId, decision);
    assert.equal(imported.importChangeSetId, selected.importChangeSetId);
    assert.equal(f.changes.list().length, 1);
  });

  await t.test('legacy stale base is re-materialized read-only and replaced only after confirmation', async t => {
    const f = fixture(t), selected = await f.broker.select(f.job.id, f.request.candidateId);
    writeFileSync(f.manifest, readFileSync(f.manifest, 'utf8') + '\n');
    const review = await f.broker.prepareImportReview(f.request);
    assert.equal(f.changes.list().length, 1);
    assert.equal(f.changes.read(selected.importChangeSetId!).status, 'awaitingApproval');
    assert(review.warnings.some(warning => warning.includes('重新生成')));
    const imported = await f.broker.confirmImportReview(confirm(review));
    assert.equal(imported.status, 'imported');
    assert.notEqual(imported.importChangeSetId, selected.importChangeSetId);
    assert.equal(f.changes.read(selected.importChangeSetId!).status, 'rejected');
    assert.equal(f.changes.list().length, 2);
  });

  await t.test('legacy extra operations or changed import settings cannot use scoped confirmation', async t => {
    const f = fixture(t), selected = await f.broker.select(f.job.id, f.request.candidateId);
    const path = changeFile(f.root, selected.importChangeSetId!), original = readFileSync(path, 'utf8');
    for (const mutate of [
      (change: StudioChangeSet) => { change.operations.push({ id: 'op:extra', command: 'project.file.create', input: { path: 'notes/unreviewed.txt', content: 'extra' }, description: 'extra' }); },
      (change: StudioChangeSet) => { change.operations[0].input.importSettings = { unreviewed: true }; },
      (change: StudioChangeSet) => { (change.operations[0].input.provenance as Record<string, unknown>).sourceHashes = ['0'.repeat(64)]; },
    ]) {
      const change = JSON.parse(original); mutate(change); writeFileSync(path, JSON.stringify(change));
      await assert.rejects(f.broker.prepareImportReview({ ...f.request, requestId: `tampered:${Math.random()}` }), { code: 'ASSET_IMPORT_REVIEW_SCOPE_UNSUPPORTED' });
      assert(!readFileSync(f.manifest, 'utf8').includes('review-fixture.svg'));
    }
  });

  await t.test('legacy durable proposal changes after review invalidate confirmation', async t => {
    const f = fixture(t), selected = await f.broker.select(f.job.id, f.request.candidateId);
    const review = await f.broker.prepareImportReview(f.request), path = changeFile(f.root, selected.importChangeSetId!);
    writeFileSync(path, readFileSync(path, 'utf8') + '\n');
    await assert.rejects(f.broker.confirmImportReview(confirm(review)), { code: 'CHANGESET_REVIEW_STALE' });
    assert.equal(f.changes.read(selected.importChangeSetId!).status, 'awaitingApproval');
  });

  await t.test('committed apply with a late host error recovers without repeating the transaction', async t => {
    const f = fixture(t), review = await f.broker.prepareImportReview(f.request), original = f.changes.apply.bind(f.changes);
    const probe = mock.method(f.changes, 'apply', (id: string) => { original(id); throw new Error('late local report failure'); });
    assert.equal((await f.broker.confirmImportReview(confirm(review))).status, 'imported');
    assert.equal((await f.broker.confirmImportReview(confirm(review))).status, 'imported');
    assert.equal(probe.mock.callCount(), 1);
    assert.equal(f.changes.list().length, 1);
    probe.mock.restore();
  });

  await t.test('malformed native inputs and externally redirected candidate sources are rejected', async t => {
    const f = fixture(t);
    await assert.rejects(f.broker.prepareImportReview({ ...f.request, bypass: true } as typeof f.request), { code: 'ASSET_IMPORT_REVIEW_ARGUMENT_INVALID' });
    await assert.rejects(f.broker.confirmImportReview(null as never), { code: 'ASSET_IMPORT_REVIEW_ARGUMENT_INVALID' });
    assert.throws(() => f.broker.cancelImportReview(null as never), { code: 'ASSET_IMPORT_REVIEW_ARGUMENT_INVALID' });
    const store = JSON.parse(readFileSync(f.store, 'utf8')) as { jobs: StudioAssetJob[] };
    store.jobs[0].candidates[0].path = '../../outside.svg';
    writeFileSync(f.store, JSON.stringify(store));
    const reopened = new StudioAssetJobBroker({ projectRoot: f.root, registry: f.registry, changes: f.changes });
    await assert.rejects(reopened.prepareImportReview(f.request), { code: 'ASSET_CANDIDATE_PATH_INVALID' });
    assert.equal(f.changes.list().length, 0);
  });
});
