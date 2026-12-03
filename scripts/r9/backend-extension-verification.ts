import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { startModelBuild } from '../../studio/model/model-build-executor.ts';
import type { ModelBuildArtifact } from '../../studio/model/model-build.ts';

export async function verifyDocumentSession(
  window: BrowserWindow,
  output: string,
  _ports?: { approveProject(root: string): void },
) {
  const evaluate = <T>(code: string): Promise<T> =>
    window.webContents.executeJavaScript(code);
  const inputs = JSON.parse(
    readFileSync(join(output, 'inputs.json'), 'utf8'),
  ) as { source: string }[];
  const fixtures: { source: string; artifact: ModelBuildArtifact }[] = [];
  for (const { source } of inputs) {
    const task = startModelBuild(source);
    const artifact = await task.result;
    await task.closed;
    assert.equal(artifact.partCount, 200);
    // The public compute transport and durable cache use JSON (including -0 -> 0).
    // Compare that complete wire artifact, not an in-memory representation the transport cannot retain.
    fixtures.push({
      source,
      artifact: JSON.parse(JSON.stringify(artifact)) as ModelBuildArtifact,
    });
  }
  writeFileSync(join(output, 'baseline.json'), JSON.stringify(fixtures));
  const root = process.env.AIGAME_STUDIO_R9_GATE_PROJECT!;
  const trace = () =>
    readFileSync(join(output, 'backend.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const execute = <T>(command: string, input: object): Promise<T> =>
    evaluate(
      `(async()=>{const r=await window.aiGameStudio.workspace.execute(${JSON.stringify(command)},${JSON.stringify(input)});if(!r.ok)throw Error(JSON.stringify(r));return r.value.data;})()`,
    );
  type Job = {
    id: string;
    status: string;
    ownerPid: number | null;
    cacheHit: boolean;
    attempt: number;
    artifactHash: string | null;
    diagnostic: { code: string } | null;
  };
  const wait = async <T>(
    operation: () => Promise<T>,
    ready: (value: T) => boolean,
    message: string,
  ) => {
    const deadline = Date.now() + 15000;
    for (;;) {
      const value = await operation();
      if (ready(value)) return value;
      assert(Date.now() < deadline, message);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  await wait(
    () => evaluate<boolean>('!!document.querySelector(".activity-bar")'),
    Boolean,
    'Workbench did not mount',
  );
  const start = (index: number, key: string) =>
    execute<Job>('model.build.start', {
      path: `models/backend-${index}.model.json`,
      expectedSourceHash: fixtures[index].artifact.sourceHash,
      idempotencyKey: key,
    });
  const terminal = (id: string) =>
    wait(
      () => execute<Job>('model.build.status', { id }),
      (job) =>
        !['queued', 'running'].includes(job.status) && job.ownerPid === null,
      'Model job did not settle',
    );
  const result = async (job: Job, index: number) => {
    assert.equal(job.status, 'succeeded');
    assert.equal(job.cacheHit, false);
    const actual = await execute('model.build.result', { id: job.id });
    const artifact = fixtures[index].artifact;
    assert.deepEqual(actual, {
      id: job.id,
      modelId: artifact.modelId,
      sourceHash: artifact.sourceHash,
      artifactHash: artifact.artifactHash,
      adapterTuple: artifact.adapterTuple,
      partCount: artifact.partCount,
      triangleCount: artifact.triangleCount,
      materialCount: artifact.materialCount,
      bounds: artifact.geometry.bounds,
      published: false,
    });
    const cache = join(root, '.aigame/model-jobs/cache');
    const recorded = readdirSync(cache)
      .map((file) => JSON.parse(readFileSync(join(cache, file), 'utf8')))
      .find((item) => item.sourceHash === artifact.sourceHash);
    assert.deepEqual(
      recorded,
      artifact,
      'Full numerical result changed at the backend boundary',
    );
    return actual;
  };
  const success = await terminal((await start(0, 'backend-success')).id);
  const first = await result(success, 0);
  const pending = await start(1, 'backend-cancel');
  await wait(
    async () =>
      trace().some(
        (event) =>
          event.kind === 'start' &&
          event.sourceHash === fixtures[1].artifact.sourceHash,
      ),
    Boolean,
    'Mock backend was not admitted before cancellation',
  );
  await execute('model.build.cancel', { id: pending.id });
  const cancelled = await terminal(pending.id);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.artifactHash, null);
  assert.equal(
    readdirSync(join(root, '.aigame/model-jobs/cache')).length,
    1,
    'Cancelled backend published a cache artifact',
  );
  assert.equal(
    await evaluate(
      `window.aiGameStudio.workspace.execute('model.build.result',{id:${JSON.stringify(pending.id)}}).then(r=>r.ok)`,
    ),
    false,
  );
  await execute('model.build.resume', { id: pending.id });
  const resumed = await terminal(pending.id);
  assert.equal(resumed.attempt, cancelled.attempt + 1);
  const second = await result(resumed, 1);
  const unsupported = JSON.parse(
    readFileSync(join(output, 'unsupported.json'), 'utf8'),
  );
  const failed = await terminal(
    (
      await execute<Job>('model.build.start', {
        path: 'models/backend-unsupported.model.json',
        expectedSourceHash: unsupported.sourceHash,
        idempotencyKey: 'unsupported',
      })
    ).id,
  );
  assert.equal(failed.status, 'failed');
  assert.equal(failed.ownerPid, null);
  assert.equal(failed.diagnostic?.code, 'MODEL_MOCK_UNSUPPORTED');
  assert.equal(failed.artifactHash, null);
  const events = trace();
  assert(events.some((e) => e.kind === 'cancelled'));
  assert(
    events.every((e) => e.pid !== process.pid),
    'Backend must execute in the existing compute service, not Electron main',
  );
  for (const start of events.filter((e) => e.kind === 'start'))
    assert(
      events.some(
        (e) => e.kind === 'closed' && e.executionId === start.executionId,
      ),
      'Every mock execution must release resources',
    );
  await evaluate(
    `Array.from(document.querySelectorAll('.ide-shell-v2 button')).find(x=>x.textContent.trim()==='关闭项目').click()`,
  );
  await wait(
    () => evaluate<boolean>('!!document.querySelector(".start-shell")'),
    Boolean,
    'Project close failed',
  );
  writeFileSync(
    join(output, 'ui-result.json'),
    JSON.stringify(
      {
        passed: true,
        actualStudio: true,
        actualCommandsAndSharedService: true,
        first,
        second,
        cancelled,
        resumed,
        failed,
        trace: events,
        fullArtifactEquality: true,
        mainPid: process.pid,
      },
      null,
      2,
    ),
  );
}
