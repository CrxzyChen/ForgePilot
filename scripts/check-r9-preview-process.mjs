import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { startPreviewProcess } from '../studio/runtime-host/adapters/preview-process.ts';
import { startModelResourcePreview, importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
const output = mkdtempSync(resolve('artifacts/r9-preview-process-'));
const worker = join(output, 'fixture.mjs');
writeFileSync(
  worker,
  `process.once('message', input => {
  if (input.mode === 'busy') { process.send({type:'progress',phase:'building'}); setInterval(()=>{}, 1000); }
  else if (input.mode === 'noise') process.stderr.write('x'.repeat(17000), () => setInterval(()=>{},1000));
  else if (input.mode === 'malformed') process.send(null);
  else if (input.mode === 'error') process.send({type:'error',error:{code:'FIXTURE_ERROR',message:'owned error'}},()=>process.disconnect());
  else if (input.mode === 'empty') process.disconnect();
  else process.send({type:'result',result:{id:input.id,value:42}},()=>process.disconnect());
});`,
);
const defaults = {
  workerUrl: pathToFileURL(worker),
  validInput: true,
  timeoutMs: 2000,
  matches: (reply) => reply.id === 'task:one',
  error: (suffix, message) =>
    Object.assign(new Error(message), { code: 'PREVIEW_' + suffix }),
  decodeError: (reply) =>
    reply.error?.code === 'FIXTURE_ERROR'
      ? Object.assign(new Error(reply.error.message), {
          code: reply.error.code,
        })
      : undefined,
};
const run = (mode, extra = {}) =>
  startPreviewProcess({ mode, id: 'task:one' }, { ...defaults, ...extra });
const good = run('good');
assert(good.started);
assert.deepEqual(await good.result, { id: 'task:one', value: 42 });
await good.closed;
for (const [mode, extra, code] of [
  ['good', { signal: AbortSignal.abort() }, 'PREVIEW_CANCELLED'],
  ['good', { validInput: false }, 'PREVIEW_INVALID'],
  ['good', { timeoutMs: 0 }, 'PREVIEW_INVALID'],
  ['busy', { timeoutMs: 100 }, 'PREVIEW_TIMEOUT'],
  ['noise', {}, 'PREVIEW_OUTPUT_LIMIT'],
  ['malformed', {}, 'PREVIEW_PROTOCOL'],
  [
    'good',
    {
      matches() {
        throw new Error('decoder bug');
      },
    },
    'PREVIEW_PROTOCOL',
  ],
  ['error', {}, 'FIXTURE_ERROR'],
  ['empty', {}, 'PREVIEW_PROCESS_FAILED'],
  [
    'busy',
    {
      onProgress() {
        throw new Error('observer failed');
      },
    },
    'PREVIEW_CALLBACK_FAILED',
  ],
]) {
  const task = run(mode, extra);
  await assert.rejects(task.result, { code });
  await task.closed;
}
const abort = new AbortController();
let started = false;
const cancelled = run('busy', {
  signal: abort.signal,
  onProgress() {
    started = true;
    abort.abort();
  },
});
await assert.rejects(cancelled.result, { code: 'PREVIEW_CANCELLED' });
await cancelled.closed;
assert(started);
// The domain wrapper must publish its settled result before acknowledging close.
// Returning the raw child's closed promise races the wrapper's finally cleanup.
const domainWorker = join(output, 'domain-fixture.mjs');
writeFileSync(
  domainWorker,
  `process.once('message', input => {
  const reply = input.requestId === 'failure'
    ? {type:'error', diagnostic:{code:'FIXTURE_DOMAIN_ERROR',path:'/preview',message:'failure'}}
    : {type:'result',result:{kind:input.kind,requestId:input.requestId,resourceId:input.resourceId,artifactHash:input.expectedArtifactHash}};
  process.send(reply, () => process.disconnect());
});`,
);
for (let iteration = 0; iteration < 12; iteration++) {
  const fails = iteration % 2 === 1;
  const task = startModelResourcePreview(
    {
      kind: 'resource-preview',
      projectRoot: output,
      resourceId: 'model:fixture',
      requestId: fails ? 'failure' : 'success',
      expectedArtifactHash: 'a'.repeat(64),
      inspectorExecutable: '',
    },
    { workerUrl: pathToFileURL(domainWorker) },
  );
  let settled = false;
  const outcome = task.result.then(
    (value) => {
      settled = true;
      assert(!fails);
      return value;
    },
    (error) => {
      settled = true;
      assert(fails);
      assert.equal(error.diagnostic.code, 'FIXTURE_DOMAIN_ERROR');
    },
  );
  await task.closed;
  assert(settled, 'domain closed acknowledgement preceded result settlement');
  assert.equal(importedPreviewProcessCount(), 0);
  await outcome;
}
const paths = [
  'studio/runtime-host/adapters/preview-process.ts',
  'studio/model/model-import-preview-executor.ts',
  'scripts/check-r9-preview-process.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      scope:
        'Shared private preview process lifecycle; domain scratch and proposal semantics tested separately',
      checks: 24,
      sources: Object.fromEntries(
        paths.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
      command: ['node', 'scripts/check-r9-preview-process.mjs'],
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
