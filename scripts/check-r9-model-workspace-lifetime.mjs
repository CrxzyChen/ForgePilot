import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ModelBuildJobs } from '../studio/model/model-build-jobs.ts';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';

const output = mkdtempSync(resolve('artifacts/r9-model-workspace-lifetime-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'private-service');
const { projects, model } = copySchedulingFixture(output);
const root = projects.model;
mkdirSync(join(root, 'models'), { recursive: true });
const path = 'models/lifetime.model.json';
writeFileSync(join(root, path), model);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const input = {
  path,
  expectedSourceHash: hash(model),
  idempotencyKey: 'owner-close',
};
const open = () =>
  new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
const jobs = new ModelBuildJobs(root);
const owners = [];
try {
  const first = open();
  owners.push(first);
  const pending = first.execute('model.build.start', input).data;
  first.dispose();
  const stopped = await jobs.wait(pending.id);
  assert.equal(stopped.status, 'cancelled');
  assert.equal(stopped.ownerPid, null);
  assert.equal(stopped.artifactHash, null);
  assert.deepEqual(
    readdirSync(jobs.cache),
    [],
    'closed owner published a cache result',
  );
  assert.throws(
    () =>
      first.execute('model.build.start', {
        ...input,
        idempotencyKey: 'closed-submit',
      }),
    /cancelled/i,
  );
  assert.throws(
    () => first.execute('model.build.resume', { id: pending.id }),
    /cancelled/i,
  );

  const reopened = open();
  owners.push(reopened);
  const resumed = reopened.execute('model.build.resume', {
    id: pending.id,
  }).data;
  const complete = await jobs.wait(resumed.id);
  assert.equal(complete.status, 'succeeded');
  assert.equal(complete.attempt, stopped.attempt + 1);
  const cacheBefore = readdirSync(jobs.cache).map((p) => [
    p,
    hash(readFileSync(join(jobs.cache, p))),
  ]);

  const cachedOwner = open();
  owners.push(cachedOwner);
  const cached = cachedOwner.execute('model.build.start', {
    ...input,
    idempotencyKey: 'cached-close',
  }).data;
  cachedOwner.dispose();
  const cachedStopped = await jobs.wait(cached.id);
  assert.equal(cachedStopped.status, 'cancelled');
  assert.equal(cachedStopped.artifactHash, null);
  assert.deepEqual(
    readdirSync(jobs.cache).map((p) => [
      p,
      hash(readFileSync(join(jobs.cache, p))),
    ]),
    cacheBefore,
  );

  // A second view of the same project must never cancel another owner's work.
  const unrelated = open();
  owners.push(unrelated);
  const current = reopened.execute('model.build.start', {
    ...input,
    idempotencyKey: 'current-owner',
  }).data;
  unrelated.dispose();
  assert.equal((await jobs.wait(current.id)).status, 'succeeded');
  assert.equal(readFileSync(join(root, path), 'utf8'), model);
  const sources = Object.fromEntries(
    [
      'studio/model/model-build-jobs.ts',
      'studio/commands/domains/model-jobs.ts',
      'studio/workspace/studio-command-registry.ts',
      'scripts/check-r9-model-workspace-lifetime.mjs',
    ].map((p) => [p, hash(readFileSync(p))]),
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        sources,
        checks: [
          'workspace disposal cancels owned build before artifact publication',
          'closed workspace rejects new submission and resume',
          'reopened owner explicitly resumes next attempt',
          'cache-hit completion cannot resurrect cancelled work',
          'other owner disposal does not cancel current owner',
          'source and existing cache remain unchanged',
        ],
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }));
} finally {
  for (const owner of owners) owner.dispose();
}
