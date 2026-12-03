import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { CompletionRefresh } from '../studio/electron/completion-refresh.ts';
import { CompletionRunService, type CompletionRun } from '../studio/workspace/completion-run-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';

const evidence = mkdtempSync(resolve('artifacts/completion-refresh-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'refresh',
  name: 'Refresh',
  preset: 'empty-3d',
  initializeGit: false,
});
const runs = new CompletionRunService({ projectRoot: project.root });
const run = runs.syncGoal({
  threadId: 'thread:refresh',
  objective: 'Keep input responsive',
  status: 'active',
  createdAt: 1788584000,
  updatedAt: 1788584001,
  plan: [{ step: 'Review', status: 'inProgress' }],
  authority: {
    providerApprovalMode: 'codex-native',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'codex-native',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
});
const changes = join(project.root, '.aigame/local/changes');
mkdirSync(changes, { recursive: true });
const id = 'changeset:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const record = {
  schemaVersion: '1.0.0',
  id,
  status: 'awaitingApproval',
  approval: null,
  approvedFiles: null,
  originalFiles: null,
  createdAt: new Date().toISOString(),
  files: [],
  operations: [],
};
const linked = join(changes, id.replace(':', '_') + '.json');
writeFileSync(linked, JSON.stringify(record));
runs.link(run.runId, 'changeSets', id);
// Large unrelated history is never parsed by the progress presentation path.
for (let i = 0; i < 184; i++)
  writeFileSync(
    join(
      changes,
      `changeset_${i.toString(16).padStart(8, '0')}-bbbb-bbbb-bbbb-bbbbbbbbbbbb.json`,
    ),
    JSON.stringify({ ...record, summary: 'x'.repeat(768 * 1024) }),
  );
writeFileSync(
  join(changes, 'changeset_cccccccc-cccc-cccc-cccc-cccccccccccc.json'),
  'unrelated corrupt record',
);
const input = {
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  runId: run.runId,
  presentationKey: 'test',
};
let resolveResult: (run: CompletionRun) => void = () => {};
let rejectResult: (error: unknown) => void = () => {};
const workerEntry = process.env.COMPLETION_REFRESH_WORKER
  ? pathToFileURL(resolve(process.env.COMPLETION_REFRESH_WORKER))
  : undefined;
const client = new CompletionRefresh(
  (_input, result) => resolveResult(result),
  (error) => rejectResult(error),
  workerEntry,
);
let beats = 0;
let lastBeat = performance.now();
let maxHeartbeatGapMs = 0;
const heartbeat = setInterval(() => {
  const now = performance.now();
  maxHeartbeatGapMs = Math.max(maxHeartbeatGapMs, now - lastBeat);
  lastBeat = now;
  beats++;
}, 10);
async function refresh() {
  const result = new Promise<CompletionRun>((yes, no) => {
    resolveResult = yes;
    rejectResult = no;
  });
  client.request(input);
  return await Promise.race([
    result,
    delay(30000, undefined, { ref: false }).then(() => {
      throw new Error('refresh timeout');
    }),
  ]);
}
try {
  const start = performance.now();
  const waiting = await refresh();
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.planSteps[0]?.waitReason, 'changeset-approval');
  assert(
    beats > 0,
    'host event loop must run while worker initializes/reconciles',
  );
  writeFileSync(linked, JSON.stringify({ ...record, status: 'rejected' }));
  assert.equal(
    (await refresh()).status,
    'running',
    'external status edits remain visible',
  );
  // Invalid linked data fails closed and the same worker can recover.
  writeFileSync(linked, '{');
  await assert.rejects(refresh());
  writeFileSync(linked, JSON.stringify(record));
  assert.equal((await refresh()).status, 'waiting');
  const result = {
    ok: true,
    evidence,
    worker: workerEntry?.href ?? 'source',
    elapsedMs: performance.now() - start,
    heartbeatTicks: beats,
    maxHeartbeatGapMs,
    unrelatedHistoryMiB: 138,
    checks: [
      'background reconciliation',
      'linked approval preserved',
      'unrelated corrupt history not read',
      'external status update',
      'failure then recovery',
    ],
  };
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  clearInterval(heartbeat);
  client.dispose();
}

// A deliberately busy worker verifies bounded replacement and teardown.
const slowPath = join(evidence, 'slow.mjs');
writeFileSync(
  slowPath,
  `import {parentPort} from 'node:worker_threads'; parentPort.on('message',input=>{const end=Date.now()+150;while(Date.now()<end){} parentPort.postMessage({result:{runId:input.runId}});});`,
);
const seen: string[] = [];
const slow = new CompletionRefresh(
  (request) => seen.push(request.presentationKey),
  (error) => {
    throw error;
  },
  pathToFileURL(slowPath),
);
slow.request({ ...input, presentationKey: 'first' });
for (let i = 0; i < 2000; i++)
  slow.request({ ...input, presentationKey: String(i) });
await delay(1000);
assert.deepEqual(seen, ['first', '1999']);
slow.request(input);
slow.dispose();
await delay(300);
assert.equal(seen.length, 2, 'disposed host cannot receive late results');
const resultPath = join(evidence, 'result.json');
const final = JSON.parse(readFileSync(resultPath, 'utf8'));
final.checks.push(
  '2000 invalidations bounded to latest replacement',
  'dispose rejects late presentation',
);
writeFileSync(resultPath, JSON.stringify(final, null, 2));
