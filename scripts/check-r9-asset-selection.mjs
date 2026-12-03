import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { mock } from 'node:test';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const output = mkdtempSync(resolve('artifacts/r9-asset-selection-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'private-service');
const projectRoot = join(output, 'project');
cpSync(resolve('fixtures/authoring/tank-arena'), projectRoot, {
  recursive: true,
  filter: (path) =>
    !['.git', '.aigame', 'dist', 'out'].includes(path.split(/[\\/]/).at(-1)),
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({ projectRoot, kernelCliPath });
const changes = new StudioChangeSetService({
  projectRoot,
  kernelCliPath,
  registry,
});
const broker = new StudioAssetJobBroker({ projectRoot, registry, changes });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const checks = [];
const makeJob = (name) =>
  broker.run(
    broker.submit({
      kind: 'image',
      providerId: 'local-placeholder',
      prompt: 'local review race fixture',
      outputName: `${name}.svg`,
      variants: 2,
    }).id,
  );
try {
  const original = changes.prepareProposalAsync.bind(changes);
  const ready = deferred(),
    release = deferred();
  const probe = mock.method(
    changes,
    'prepareProposalAsync',
    async (...args) => {
      const handle = await original(...args);
      ready.resolve();
      await release.promise;
      return handle;
    },
  );
  const job = makeJob('reject-during-preparation');
  const initial = broker.list().find((item) => item.id === job.id);
  const pending = broker.select(job.id, job.candidates[0].id);
  const rejected = assert.rejects(pending, { code: 'ASSET_REVIEW_STALE' });
  await ready.promise;
  assert.deepEqual(
    broker.list().find((item) => item.id === job.id),
    initial,
  );
  const newer = broker.rejectCandidate(
    job.id,
    job.candidates[0].id,
    'new human decision',
  );
  release.resolve();
  await rejected;
  probe.mock.restore();
  assert.deepEqual(
    broker.list().find((item) => item.id === job.id),
    newer,
  );
  assert.equal(changes.list().length, 0);
  checks.push(
    'pending selection leaves authoritative job unchanged; later rejection wins and no proposal is persisted',
  );

  const second = makeJob('concurrent-selection');
  const releases = [deferred(), deferred()],
    prepared = [deferred(), deferred()];
  let sequence = 0;
  const concurrent = mock.method(
    changes,
    'prepareProposalAsync',
    async (...args) => {
      const index = sequence++;
      const handle = await original(...args);
      prepared[index].resolve();
      await releases[index].promise;
      return handle;
    },
  );
  const firstChoice = broker.select(second.id, second.candidates[0].id);
  const secondChoice = broker.select(second.id, second.candidates[1].id);
  const staleChoice = assert.rejects(secondChoice, {
    code: 'ASSET_REVIEW_STALE',
  });
  await Promise.all(prepared.map((item) => item.promise));
  releases[0].resolve();
  const selected = await firstChoice;
  releases[1].resolve();
  await staleChoice;
  concurrent.mock.restore();
  assert.equal(selected.selectedCandidateId, second.candidates[0].id);
  assert.equal(changes.list().length, 1);
  assert.equal(
    changes.read(selected.importChangeSetId).status,
    'awaitingApproval',
  );
  assert.deepEqual(
    await broker.select(second.id, second.candidates[0].id),
    selected,
  );
  checks.push(
    'concurrent choices cannot overwrite the first committed review or persist a second proposal; later repeat is idempotent',
  );

  const handle = await changes.prepareProposalAsync({
    summary: 'original review',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'notes/prepared.txt', content: 'original' },
      },
    ],
  });
  assert.throws(
    () => changes.persistPreparedProposal(structuredClone(handle)),
    { code: 'CHANGESET_PREPARATION_INVALID' },
  );
  handle.summary = 'tampered';
  handle.operations[0].input.content = 'tampered';
  const saved = changes.persistPreparedProposal(handle);
  assert.equal(saved.summary, 'original review');
  assert.equal(saved.operations[0].input.content, 'original');
  assert.throws(() => changes.persistPreparedProposal(handle), {
    code: 'CHANGESET_PREPARATION_INVALID',
  });
  checks.push(
    'preparation handle is service-owned, immutable to callers and single-use',
  );
  const beforeCancelled = changes.list().length;
  const cancellation = new AbortController();
  const cancelledHandle = await changes.prepareProposalAsync(
    {
      summary: 'cancel prepared review',
      operations: [
        {
          command: 'project.file.create',
          input: {
            path: 'notes/cancelled-review.txt',
            content: 'not persisted',
          },
        },
      ],
    },
    { signal: cancellation.signal },
  );
  cancellation.abort();
  assert.throws(() => changes.persistPreparedProposal(cancelledHandle), {
    name: 'AbortError',
  });
  assert.equal(changes.list().length, beforeCancelled);
  assert.throws(() => changes.persistPreparedProposal(cancelledHandle), {
    code: 'CHANGESET_PREPARATION_INVALID',
  });
  const closedHandle = await changes.prepareProposalAsync({
    summary: 'closed workspace review',
    operations: [
      {
        command: 'project.file.create',
        input: { path: 'notes/closed-review.txt', content: 'not persisted' },
      },
    ],
  });
  registry.dispose();
  assert.throws(() => changes.persistPreparedProposal(closedHandle), {
    name: 'AbortError',
  });
  assert.equal(changes.list().length, beforeCancelled);
  checks.push(
    'cancelled or closed-owner prepared handles cannot persist and are consumed without a proposal',
  );
  const paths = [
    'studio/workspace/asset-jobs/index.ts',
    'studio/workspace/changesets/index.ts',
    'scripts/check-r9-asset-selection.mjs',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        acceptanceId: 'P56-03',
        checks,
        scope:
          'same broker owner selection races through actual shared proposal computation; no network or provider fees',
        sources: Object.fromEntries(
          paths.map((path) => [
            path,
            createHash('sha256').update(readFileSync(path)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }, null, 2));
} finally {
  registry.dispose();
}
