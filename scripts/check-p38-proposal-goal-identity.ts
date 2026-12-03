import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { createMcpThreadBinding, bindMcpThread } from '../studio/workspace/mcp-thread-binding.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';

const scratch = evidenceRun('p38-proposal-identity');
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: 'test',
});
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  name: 'Proposal identity',
  preset: 'empty-3d',
  initializeGit: false,
});
const runs = new CompletionRunService({ projectRoot: root });
const goal = {
  threadId: 'thread-proposal-identity',
  objective: 'Create one file',
  status: 'active',
  createdAt: 1788540000,
  updatedAt: 1788540001,
  authority: {
    providerApprovalMode: 'per-call' as const,
    candidateSelectionMode: 'human-required' as const,
    changeSetApprovalMode: 'human-required' as const,
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
  plan: [{ step: 'Propose file', status: 'inProgress' as const }],
};
const original = runs.syncGoal(goal);
const binding = createMcpThreadBinding(root);
bindMcpThread(root, binding, goal.threadId);
const configPath = join(scratch, 'race.json');
writeFileSync(
  configPath,
  JSON.stringify({
    root,
    originalRunId: original.runId,
    replacement: {
      ...goal,
      createdAt: goal.createdAt + 10,
      updatedAt: goal.updatedAt + 10,
    },
  }),
);
const result = spawnSync(
  process.execPath,
  [
    '--import',
    pathToFileURL(
      resolve('scripts/fixtures/p38-replace-goal-after-proposal.ts'),
    ).href,
    resolve('studio/server/engine-mcp-server.ts'),
    '--project',
    root,
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env,
      P38_GOAL_RACE_CONFIG: configPath,
      AIGAME_STUDIO_THREAD_BINDING: binding,
      AIGAME_STUDIO_ASSET_BROKER_URL: '',
      AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
      AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
    },
    input:
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'change.propose',
          arguments: {
            summary: 'Identity probe',
            operations: [
              {
                command: 'project.file.create',
                input: {
                  path: 'docs/probe.txt',
                  content: 'Test-only proposal',
                },
              },
            ],
          },
        },
      }) + '\n',
  },
);
assert.equal(result.status, 0, result.stderr);
const reply = result.stdout
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .find((item) => item.id === 1);
assert(reply && !reply.error && !reply.result.isError, JSON.stringify(reply));
const old = runs.list().find((run) => run.runId === original.runId)!;
const replacement = runs.latestForThread(goal.threadId)!;
assert.notEqual(replacement.runId, original.runId);
// An old completion can update its audit timestamp after a newer Goal exists.
// Activity time must never rebind the thread's current Goal to that old run.
runs.syncGoal({
  ...goal,
  status: 'stopped',
  updatedAt: Date.parse(replacement.updatedAt) / 1000 + 10,
});
assert.equal(
  runs.latestForThread(goal.threadId)?.runId,
  replacement.runId,
  'Late activity on an old Goal must not supersede the newer Goal identity',
);
assert.equal(
  old.links.changeSets.length,
  1,
  'Proposal must remain attached to the Goal that started it',
);
assert.equal(
  replacement.links.changeSets.length,
  0,
  'Replacement Goal must not steal old proposal',
);
assert.equal(
  old.externalStepIds?.[`changeSets/${old.links.changeSets[0]}`],
  original.activePlanStepId,
);
const options = { threadBinding: binding };
const proposalInput = {
  summary: 'Stopping boundary probe',
  operations: [
    {
      command: 'project.file.create',
      input: { path: 'docs/stopping-probe.txt', content: 'proposal only' },
    },
  ],
};
runs.beginStopping(replacement.runId);
const before = callImportMcp(root, 'change.list', {}, options);
for (const name of [
  'change.propose',
  'runtime.run',
  'test.run',
  'build.windows',
  'release.package',
]) {
  const result = callImportMcp(
    root,
    name,
    name === 'change.propose' ? proposalInput : {},
    { ...options, expectError: true },
  );
  assert.match(JSON.stringify(result), /COMPLETION_RUN_STOPPING/);
}
assert.match(
  JSON.stringify(
    callImportMcp(root, 'model.create', {}, { ...options, expectError: true }),
  ),
  /ENGINE_MCP_TOOL_NOT_FOUND/,
);
assert.deepEqual(callImportMcp(root, 'change.list', {}, options), before);
callImportMcp(root, 'model.describe', {}, options);
callImportMcp(root, 'runtime.stop', {}, options);
runs.stop(replacement.runId);
const previousLinks = runs
  .list()
  .map((run) => ({ id: run.runId, links: run.links.changeSets }));
callImportMcp(root, 'change.propose', proposalInput, options);
assert.deepEqual(
  runs.list().map((run) => ({ id: run.runId, links: run.links.changeSets })),
  previousLinks,
  'No active Goal must not attach a proposal to a stopped Goal',
);
const report = {
  result: 'passed',
  scratch,
  actualMcpAndProposal: true,
  goalReplacement: 'controlled test preload',
  lateOldGoalActivityCannotRebindThread: true,
  stoppingRejectsNewWorkBeforeWrites: true,
  queriesAndStopRemainAvailable: true,
  noGoalDoesNotAttachToStoppedGoal: true,
  providerCalls: 0,
};
writeFileSync(
  join(scratch, 'result.json'),
  JSON.stringify({ passed: true, ...report }, null, 2),
);
console.log(JSON.stringify(report));
