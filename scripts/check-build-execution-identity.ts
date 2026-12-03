import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { captureMcpCompletionLink } from '../studio/workspace/mcp-completion-context.ts';
const evidence = mkdtempSync(resolve('artifacts/build-execution-identity-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'build-identity',
  name: 'Build identity',
  preset: 'empty-3d',
  initializeGit: false,
});
const service = new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const runs = new CompletionRunService({ projectRoot: project.root });
const goal = {
  threadId: 'thread-build-identity',
  objective: 'Build the same content in two steps.',
  status: 'active' as const,
  createdAt: 1788540000,
  updatedAt: 1788540001,
  authority: {
    providerApprovalMode: 'per-call' as const,
    candidateSelectionMode: 'human-required' as const,
    changeSetApprovalMode: 'human-required' as const,
    budgetCurrency: 'CNY',
    budgetLimit: 0,
  },
};
const firstRun = runs.syncGoal({
  ...goal,
  plan: [
    { step: 'First build', status: 'inProgress' },
    { step: 'Second build', status: 'pending' },
  ],
});
const firstLink = captureMcpCompletionLink(project.root, runs);
const first = await service.execute('build.windows');
const firstManifest = JSON.parse(
  readFileSync(join(first.outputDirectory, 'BUILD-MANIFEST.json'), 'utf8'),
);
assert.equal(firstManifest.buildId, first.buildId);
assert.equal(service.readReport('development').buildId, first.buildId);
const next = runs.syncGoal({
  ...goal,
  updatedAt: 1788540002,
  plan: [
    { step: 'First build', status: 'completed' },
    { step: 'Second build', status: 'inProgress' },
  ],
});
firstLink('builds', first.buildId); // A late completion must keep its captured owner.
const secondLink = captureMcpCompletionLink(project.root, runs);
const second = await service.execute('build.windows');
secondLink('builds', second.buildId);
assert.equal(first.reproducibleCoreHash, second.reproducibleCoreHash);
assert.notEqual(first.buildId, second.buildId);
assert.equal(service.readReport('development').buildId, second.buildId);
const legacy =
  'build:' +
  createHash('sha256')
    .update(
      JSON.stringify({
        profile: first.profile,
        reproducibleCoreHash: first.reproducibleCoreHash,
      }),
    )
    .digest('hex')
    .slice(0, 24);
runs.link(firstRun.runId, 'builds', legacy, firstRun.activePlanStepId);
assert.throws(
  () => runs.link(firstRun.runId, 'builds', legacy, next.activePlanStepId),
  (e: unknown) =>
    e instanceof Error && 'code' in e && e.code === 'COMPLETION_STEP_CONFLICT',
);
assert.throws(
  () =>
    runs.link(firstRun.runId, 'builds', first.buildId, next.activePlanStepId),
  (e: unknown) =>
    e instanceof Error && 'code' in e && e.code === 'COMPLETION_STEP_CONFLICT',
);
const reopened = new CompletionRunService({ projectRoot: project.root }).read(
  firstRun.runId,
);
assert.equal(
  reopened.externalStepIds?.['builds/' + first.buildId],
  firstRun.activePlanStepId,
);
assert.equal(
  reopened.externalStepIds?.['builds/' + second.buildId],
  next.activePlanStepId,
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      firstBuildId: first.buildId,
      secondBuildId: second.buildId,
      coreHash: first.reproducibleCoreHash,
      legacyCollisionReproduced: true,
      rebindStillRejected: true,
      lateCompletionKeptOwner: true,
      scope:
        'Two actual builds of identical payload; report/manifest identity persistence and Completion ownership checked. Not installed MCP acceptance.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ evidence, first: first.buildId, second: second.buildId }),
);
