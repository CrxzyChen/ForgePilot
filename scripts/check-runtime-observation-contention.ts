import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { captureMcpCompletionLink } from '../studio/workspace/mcp-completion-context.ts';
import { linkRuntimeObservation } from '../studio/server/runtime-observation-completion.ts';

assert.equal(process.platform, 'win32');
const root = mkdtempSync(resolve('artifacts/observation-contention-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
const runs = new CompletionRunService({ projectRoot: root });
const run = runs.syncGoal({
  threadId: 'thread-observation-contention',
  objective:
    'Retain captured observation ownership during transient contention.',
  status: 'active',
  createdAt: 1788540000,
  updatedAt: 1788540001,
  plan: [{ step: 'Observe', status: 'inProgress' }],
  authority: {
    providerApprovalMode: 'per-call',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'human-required',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
});
const captured = captureMcpCompletionLink(root, runs);
const moduleUrl = pathToFileURL(
  resolve('studio/workspace/workspace-write-lock.ts'),
).href;
const worker = `import {withWorkspaceWriteLock} from ${JSON.stringify(moduleUrl)};
withWorkspaceWriteLock(process.argv[1],()=>{process.stdout.write('READY');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,900);});`;
const child = spawn(
  process.execPath,
  ['--input-type=module', '-e', worker, root],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
);
const exited = once(child, 'exit');
let calls = 0;
try {
  await Promise.race([
    once(child.stdout, 'data'),
    exited.then(() => {
      throw Error('Lock holder exited before ready');
    }),
  ]);
  await linkRuntimeObservation(
    { sessionId: 'session:held', observationId: 'observation:held' },
    (kind, id) => {
      calls++;
      captured(kind, id);
    },
  );
  await exited;
} finally {
  if (child.exitCode === null) child.kill();
}
assert(
  calls > 2,
  'Must exercise a real failed lock acquisition before successful retry',
);
const restored = new CompletionRunService({ projectRoot: root }).read(
  run.runId,
);
assert.deepEqual(restored.links.runtimeSessions, ['session:held']);
assert.deepEqual(restored.links.observations, ['observation:held']);
assert.equal(
  restored.externalStepIds?.['observations/observation:held'],
  run.activePlanStepId,
);
const audit = readFileSync(
  join(root, '.aigame/local/completion-runs/audit.jsonl'),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
assert.equal(
  audit.filter((event) => event.event === 'completion-run.linked').length,
  2,
);
const result = {
  passed: true,
  root,
  calls,
  persistedLinks: 2,
  auditEntries: 2,
  scope:
    'Actual Windows workspace lock contention and persisted captured Completion ownership; no game rendering or active-project writes',
};
writeFileSync(join(root, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
