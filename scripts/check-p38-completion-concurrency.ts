import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';

const root = mkdtempSync(join(tmpdir(), 'p38-completion-concurrency-'));
copyFileSync(
  resolve('fixtures/authoring/collect-room-3d/project.aigame.json'),
  join(root, 'project.aigame.json'),
);
const runs = new CompletionRunService({ projectRoot: root });
const run = runs.syncGoal({
  threadId: 'thread-concurrent',
  objective: 'Keep concurrent model task evidence.',
  status: 'active',
  createdAt: 1788540000,
  updatedAt: 1788540001,
  plan: [{ step: 'Build models', status: 'inProgress' }],
  authority: {
    providerApprovalMode: 'per-call',
    candidateSelectionMode: 'human-required',
    changeSetApprovalMode: 'human-required',
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
});
const moduleUrl = pathToFileURL(
  resolve('studio/workspace/completion-run-service.ts'),
).href;
const worker = `
import { CompletionRunService } from ${JSON.stringify(moduleUrl)};
const [root, runId, prefix] = process.argv.slice(1);
const runs = new CompletionRunService({projectRoot:root});
for(let index=0;index<30;index++) {
  const deadline = Date.now()+10000;
  for(;;) {
    try { runs.link(runId,'builds','build:'+prefix+'-'+index); break; }
    catch(error) {
      if(error.code!=='WORKSPACE_WRITE_BUSY'||Date.now()>=deadline) throw error;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
  }
}
`;
await Promise.all(
  ['main', 'mcp'].map(
    (prefix) =>
      new Promise<void>((resolveTask, reject) => {
        const child = spawn(
          process.execPath,
          ['--input-type=module', '-e', worker, root, run.runId, prefix],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let output = '';
        child.stdout.on('data', (data) => {
          output += String(data);
        });
        child.stderr.on('data', (data) => {
          output += String(data);
        });
        child.on('error', reject);
        child.on('exit', (code) =>
          code === 0
            ? resolveTask()
            : reject(new Error(output || `Child exit ${code}`)),
        );
      }),
  ),
);
const reopened = new CompletionRunService({ projectRoot: root }).read(
  run.runId,
);
assert.equal(reopened.links.builds.length, 60);
assert.equal(new Set(reopened.links.builds).size, 60);
for (const prefix of ['main', 'mcp'])
  for (let index = 0; index < 30; index++)
    assert(reopened.links.builds.includes(`build:${prefix}-${index}`));
assert.equal(reopened.checkpoint.sequence, run.checkpoint.sequence + 60);
const audit = readFileSync(
  join(root, '.aigame/local/completion-runs/audit.jsonl'),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
assert.equal(
  audit.filter((event) => event.event === 'completion-run.linked').length,
  60,
);
assert.equal(
  new Set(
    audit
      .filter((event) => event.event === 'completion-run.linked')
      .map((event) => event.checkpointSequence),
  ).size,
  60,
);
console.log(
  JSON.stringify({
    gate: 'P38 concurrent completion persistence',
    root,
    processes: 2,
    links: 60,
    auditEntries: 60,
    result: 'passed',
  }),
);
