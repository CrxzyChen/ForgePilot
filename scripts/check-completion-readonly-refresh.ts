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

const root = mkdtempSync(resolve('artifacts/completion-readonly-refresh-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
const runs = new CompletionRunService({ projectRoot: root });
const input: Parameters<CompletionRunService['syncGoal']>[0] = {
  threadId: 'thread-refresh',
  objective: 'Keep unchanged presentation refresh read-only',
  status: 'active',
  createdAt: 1788540000,
  updatedAt: 1788540001,
  plan: [{ step: 'Author game', status: 'inProgress' }],
  authority: {
    providerApprovalMode: 'per-call',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'human-required',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
};
const run = runs.syncGoal(input);
runs.link(run.runId, 'observations', 'observation:preserved');
const store = join(root, '.aigame/local/completion-runs/runs.json');
const audit = join(root, '.aigame/local/completion-runs/audit.jsonl');
const before = [readFileSync(store, 'utf8'), readFileSync(audit, 'utf8')];
const lockModule = pathToFileURL(
  resolve('studio/workspace/workspace-write-lock.ts'),
).href;
const script = `import {withWorkspaceWriteLock} from ${JSON.stringify(lockModule)};withWorkspaceWriteLock(${JSON.stringify(root)},()=>{process.stdout.write('READY');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,10000)});`;
const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
  windowsHide: true,
});
try {
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw new Error('Lock owner exited early');
    }),
  ]);
  const result = runs.syncGoal({ ...input, updatedAt: input.updatedAt + 10 });
  assert(result.links.observations.includes('observation:preserved'));
  assert.deepEqual(
    [readFileSync(store, 'utf8'), readFileSync(audit, 'utf8')],
    before,
  );
  assert.throws(() => runs.syncGoal({ ...input, status: 'paused' }), {
    code: 'WORKSPACE_WRITE_BUSY',
  });
} finally {
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}
const changed = runs.syncGoal({ ...input, status: 'paused' });
assert.notEqual(changed.checkpoint.sequence, run.checkpoint.sequence);
assert(changed.links.observations.includes('observation:preserved'));
const result = {
  passed: true,
  root,
  checks: [
    'unchanged-goal-no-write-lock',
    'preserves-external-evidence',
    'no-audit-or-store-write',
    'semantic-update-still-locks',
    'update-after-release',
  ],
};
writeFileSync(join(root, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
