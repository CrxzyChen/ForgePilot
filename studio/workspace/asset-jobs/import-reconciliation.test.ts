import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { mock, test } from 'node:test';
import { StudioAssetJobBroker } from './index.ts';
import { StudioCommandRegistry } from '../studio-command-registry.ts';
import { StudioChangeSetService } from '../changesets/index.ts';
import { WorkspaceHistory } from '../history/index.ts';
import {
  changeTransactionIdentity,
  transactionReceiptPath,
} from '../workspace-transaction-receipts.ts';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';

const scratch = mkdtempSync(resolve('artifacts/asset-import-reconciliation-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(scratch, 'private-compute');
const write = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value));

void test('asset import polling shares recovery but retains fresh durable verification', async (t) => {
  const root = join(scratch, 'project');
  cpSync(resolve('fixtures/authoring/tank-arena'), root, {
    recursive: true,
    filter: (path) =>
      !['.git', '.aigame', 'dist', 'out'].includes(
        path.split(/[\\/]/u).at(-1)!,
      ),
  });
  const kernelCliPath = resolve('target/debug/kernelctl.exe');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath,
  });
  const changes = new StudioChangeSetService({
    projectRoot: root,
    kernelCliPath,
    registry,
    defaultReviewProtocol: 'changeset-review/2',
  });
  const broker = () =>
    new StudioAssetJobBroker({ projectRoot: root, registry, changes });
  const owner = broker();
  t.after(() => registry.dispose());
  const imported: StudioAssetJob[] = [];
  for (let index = 0; index < 3; index++) {
    const job = owner.run(
      owner.submit({
        kind: 'image',
        providerId: 'local-placeholder',
        prompt: `Neutral import ${index}`,
        outputName: `reconcile-${index}.svg`,
        variants: 1,
      }).id,
    );
    const candidate = job.candidates[0];
    const review = await owner.prepareImportReview({
      requestId: `review:${index}`,
      jobId: job.id,
      candidateId: candidate.id,
      expectedSha256: candidate.sha256,
    });
    imported.push(
      await owner.confirmImportReview({
        reviewId: review.reviewId,
        jobId: job.id,
        candidateId: candidate.id,
        expectedSha256: candidate.sha256,
        scopeHash: review.scopeHash,
      }),
    );
  }
  const storePath = join(root, '.aigame/local/asset-jobs/jobs.json');
  const storeBefore = readFileSync(storePath);
  const changePath = (job: StudioAssetJob) =>
    join(
      root,
      '.aigame/local/changes',
      `${job.importChangeSetId!.replace(':', '_')}.json`,
    );
  const assetPath = (job: StudioAssetJob) =>
    join(root, 'assets/imported', job.outputName);
  const restoreStore = () => writeFileSync(storePath, storeBefore);

  await t.test(
    'three applied imports use one history reload and one manifest read per fresh poll',
    () => {
      const reload = mock.method(WorkspaceHistory.prototype, 'reload');
      const manifestRead = mock.method(registry, 'readText');
      try {
        const current = broker();
        for (let poll = 0; poll < 2; poll++) {
          const before = reload.mock.callCount();
          const readsBefore = manifestRead.mock.calls.filter(
            (call) => call.arguments[0] === 'assets/asset-manifest.json',
          ).length;
          assert(current.list().every((job) => job.status === 'imported'));
          assert.equal(reload.mock.callCount() - before, 1);
          assert.equal(
            manifestRead.mock.calls.filter(
              (call) => call.arguments[0] === 'assets/asset-manifest.json',
            ).length - readsBefore,
            1,
          );
        }
        assert.deepEqual(readFileSync(storePath), storeBefore);
      } finally {
        reload.mock.restore();
        manifestRead.mock.restore();
      }
    },
  );

  await t.test(
    'warm public reads skip private JSON parsing and callers cannot mutate later reads',
    () => {
      const id = imported[0].importChangeSetId!;
      const expected = changes.read(id);
      const parse = mock.method(JSON, 'parse');
      try {
        const first = changes.read(id);
        first.summary = 'caller mutation';
        first.files.length = 0;
        assert.deepEqual(changes.read(id), expected);
        assert.equal(
          parse.mock.calls.filter(
            (call) =>
              typeof call.arguments[0] === 'string' &&
              call.arguments[0].includes('"approvedFiles"'),
          ).length,
          0,
        );
      } finally {
        parse.mock.restore();
      }
    },
  );

  await t.test(
    'same-size same-mtime ChangeSet edits invalidate public reuse and corrupt or missing files cannot hit it',
    () => {
      const id = imported[0].importChangeSetId!,
        path = changePath(imported[0]);
      const before = readFileSync(path),
        stat = statSync(path);
      const expected = changes.read(id);
      const ascii = expected.summary.search(/[a-z0-9]/iu);
      assert(ascii >= 0, 'Neutral import summary contains its ASCII output name');
      const replacement = `${expected.summary.slice(0, ascii)}${expected.summary[ascii] === 'X' ? 'Y' : 'X'}${expected.summary.slice(ascii + 1)}`;
      const altered = before
        .toString('utf8')
        .replace(JSON.stringify(expected.summary), JSON.stringify(replacement));
      assert.equal(Buffer.byteLength(altered), before.length);
      try {
        writeFileSync(path, altered);
        utimesSync(path, stat.atime, stat.mtime);
        assert.equal(changes.read(id).summary, replacement);
        writeFileSync(path, '{invalid json');
        assert.throws(() => changes.read(id), SyntaxError);
        rmSync(path);
        assert.throws(() => changes.read(id), { code: 'CHANGESET_NOT_FOUND' });
        writeFileSync(path, before);
        utimesSync(path, stat.atime, stat.mtime);
        assert.deepEqual(changes.read(id), expected);
      } finally {
        writeFileSync(path, before);
      }
    },
  );

  await t.test(
    'a newly available receipt recovers a cached approved record and invalidates its old projection',
    () => {
      const job = imported[0],
        path = changePath(job),
        before = readFileSync(path);
      const applied = changes.read(job.importChangeSetId!);
      const receiptPath = transactionReceiptPath(
        root,
        changeTransactionIdentity(
          applied.id,
          applied.approval!.contentHash,
          'apply',
        ).id,
      );
      const receiptBefore = readFileSync(receiptPath);
      const stale = JSON.parse(before.toString('utf8'));
      stale.status = 'approved';
      try {
        write(path, stale);
        rmSync(receiptPath);
        assert.equal(changes.read(applied.id).status, 'approved');
        assert.equal(changes.read(applied.id).status, 'approved');
        writeFileSync(receiptPath, receiptBefore);
        assert.equal(changes.read(applied.id).status, 'applied');
        assert.equal(JSON.parse(readFileSync(path, 'utf8')).status, 'applied');
        assert.equal(changes.read(applied.id).status, 'applied');
      } finally {
        writeFileSync(path, before);
        writeFileSync(receiptPath, receiptBefore);
      }
    },
  );

  await t.test(
    'committed apply receipt restores an approved record without reapplying files',
    () => {
      const job = imported[0],
        path = changePath(job),
        prior = readFileSync(path);
      const durable = JSON.parse(prior.toString('utf8'));
      const assetBefore = readFileSync(assetPath(job));
      durable.status = 'approved';
      write(path, durable);
      const reload = mock.method(WorkspaceHistory.prototype, 'reload');
      try {
        assert.equal(
          broker()
            .list()
            .find((value) => value.id === job.id)?.status,
          'imported',
        );
        assert.equal(reload.mock.callCount(), 1);
        assert.equal(JSON.parse(readFileSync(path, 'utf8')).status, 'applied');
        assert.deepEqual(readFileSync(assetPath(job)), assetBefore);
      } finally {
        reload.mock.restore();
        writeFileSync(path, prior);
        restoreStore();
      }
    },
  );

  await t.test(
    'same-size same-mtime imported-file tampering is detected on the next poll',
    () => {
      const job = imported[0],
        path = assetPath(job),
        prior = readFileSync(path),
        stat = statSync(path);
      const current = broker();
      assert(current.list().every((value) => value.status === 'imported'));
      const altered = Buffer.from(prior);
      altered[altered.length - 1] ^= 1;
      writeFileSync(path, altered);
      utimesSync(path, stat.atime, stat.mtime);
      try {
        const result = current.list();
        assert.equal(
          result.find((value) => value.id === job.id)?.failure?.code,
          'ASSET_IMPORT_VERIFICATION_FAILED',
        );
        assert(
          result
            .filter((value) => value.id !== job.id)
            .every((value) => value.status === 'imported'),
        );
      } finally {
        writeFileSync(path, prior);
        restoreStore();
      }
    },
  );

  await t.test(
    'receipt mismatch and missing ChangeSet remain fail-closed for their jobs',
    () => {
      const job = imported[0],
        change = changes.read(job.importChangeSetId!);
      const receiptPath = transactionReceiptPath(
        root,
        changeTransactionIdentity(
          change.id,
          change.approval!.contentHash,
          'apply',
        ).id,
      );
      const receiptBefore = readFileSync(receiptPath),
        receipt = JSON.parse(receiptBefore.toString('utf8'));
      const missingPath = changePath(imported[1]),
        missingBefore = readFileSync(missingPath);
      receipt.files[0].afterHash = '0'.repeat(64);
      write(receiptPath, receipt);
      rmSync(missingPath);
      try {
        const result = broker().list();
        assert.equal(
          result.find((value) => value.id === job.id)?.failure?.code,
          'ASSET_IMPORT_CHANGESET_MISSING',
        );
        assert.equal(
          result.find((value) => value.id === imported[1].id)?.failure?.code,
          'ASSET_IMPORT_CHANGESET_MISSING',
        );
        assert.equal(
          result.find((value) => value.id === imported[2].id)?.status,
          'imported',
        );
      } finally {
        writeFileSync(receiptPath, receiptBefore);
        writeFileSync(missingPath, missingBefore);
        restoreStore();
      }
    },
  );

  await t.test(
    'rollback receipt returns the final imported job to review and removes its file',
    () => {
      const job = imported[2];
      changes.rollback(job.importChangeSetId!);
      const result = broker().list();
      assert.equal(
        result.find((value) => value.id === job.id)?.status,
        'awaitingReview',
      );
      assert.equal(
        result.find((value) => value.id === job.id)?.importedAssetId,
        null,
      );
      assert.equal(existsSync(assetPath(job)), false);
      assert(
        result
          .filter((value) => value.id !== job.id)
          .every((value) => value.status === 'imported'),
      );
    },
  );

  await t.test(
    'a failed shared recovery rejects the poll without marking unrelated jobs missing',
    () => {
      const pending = join(
        root,
        '.aigame/local/pending-workspace-transaction.json',
      );
      const before = readFileSync(storePath);
      write(pending, { schemaVersion: '1.0.0', phase: 'invalid', entry: {} });
      try {
        assert.throws(() => broker().list(), {
          code: 'WORKSPACE_RECOVERY_INVALID',
        });
        assert.deepEqual(readFileSync(storePath), before);
        assert.equal(existsSync(pending), true);
      } finally {
        rmSync(pending);
      }
    },
  );
});
