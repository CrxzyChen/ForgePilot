import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { planModelKnowledgeUpgrade } from '../studio/project/model-knowledge-plan.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { CompletionRunService } from '../studio/workspace/completion-run-service.ts';
import { callImportMcp as callMcp } from './fixtures/check-import-mcp-preview.ts';

function callImportMcp<T>(
  root: string,
  name: string,
  input: Record<string, unknown>,
): T {
  return callMcp<T>(root, name, input, {
    bundled: process.argv.includes('--bundled'),
  });
}

type Plan = ReturnType<typeof planModelKnowledgeUpgrade>;
const scratch = mkdtempSync(join(tmpdir(), 'p38-knowledge-transaction-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'partial-knowledge',
  name: 'Incomplete current-SDK knowledge',
  preset: 'empty-2d',
  runtimeSdk: 'game-sdk',
  initializeGit: false,
});
const original = readFileSync(join(root, 'AGENTS.md'));
const custom = '.agents/skills/author-static-model/SKILL.md';
mkdirSync(join(root, '.agents/skills/author-static-model'), {
  recursive: true,
});
writeFileSync(join(root, custom), 'Custom user skill. Preserve exactly.');
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
});
const runs = new CompletionRunService({ projectRoot: root });
const syncPlan = (step: string) =>
  runs.syncGoal({
    threadId: 'thread-knowledge-transaction',
    objective: 'Upgrade project knowledge',
    status: 'active',
    createdAt: 1_788_540_000,
    updatedAt: step === 'Prepare migration' ? 1_788_540_001 : 1_788_540_002,
    authority: {
      providerApprovalMode: 'per-call',
      candidateSelectionMode: 'human-required',
      changeSetApprovalMode: 'human-required',
      budgetCurrency: 'CNY',
      budgetLimit: 0,
    },
    plan: [{ step, status: 'inProgress' }],
  });
const originalRun = syncPlan('Prepare migration');
try {
  const plan = registry.execute('project.model_knowledge.preview', {})
    .data as Plan;
  assert.deepEqual(
    callImportMcp(root, 'project.model_knowledge.preview', {}),
    plan,
  );
  assert.deepEqual(plan.conflicts, [custom]);
  assert.throws(
    () =>
      registry.execute('project.model_knowledge.preview', {
        templateRoot: scratch,
      }),
    /不接受/u,
  );
  assert.throws(
    () =>
      registry.execute('project.model_knowledge.install', {
        expectedRevision: '0'.repeat(64),
      }),
    /重新预览/u,
  );
  const change = callImportMcp<{
    id: string;
    proposalHash: string;
    files: { path: string }[];
  }>(root, 'change.propose', {
    summary:
      'Upgrade missing model knowledge without overwriting custom skills',
    operations: [
      {
        command: 'project.model_knowledge.install',
        input: { expectedRevision: plan.revision },
      },
    ],
  });
  assert.deepEqual(
    change.files.map((file) => file.path).sort(),
    plan.files
      .filter((file) => file.status === 'missing')
      .map((file) => file.path)
      .sort(),
  );
  assert(!existsSync(join(root, 'models/AGENTS.md')));
  // MCP may obtain approval from effective policy; the service alone cannot.
  assert.throws(() => changes.apply(change.id), {
    code: 'CHANGESET_APPROVAL_REQUIRED',
  });
  changes.approve(change.id);
  const replacementPlan = syncPlan('Verify migration');
  assert.notEqual(
    replacementPlan.activePlanStepId,
    originalRun.activePlanStepId,
  );
  assert.equal(
    callImportMcp<{ status: string }>(root, 'change.apply', {
      id: change.id,
      proposalHash: change.proposalHash,
    }).status,
    'applied',
    'Applying an approved proposal after replanning must report its actual result',
  );
  assert.equal(
    runs.list().find((run) => run.runId === originalRun.runId)!
      .externalStepIds?.[`changeSets/${change.id}`],
    originalRun.activePlanStepId,
    'Applying must preserve proposal-time Plan ownership',
  );
  for (const file of plan.files.filter((file) => file.status === 'missing'))
    assert.equal(
      readFileSync(join(root, file.path), 'utf8'),
      file.candidateContent,
    );
  assert.deepEqual(readFileSync(join(root, 'AGENTS.md')), original);
  assert.equal(
    readFileSync(join(root, custom), 'utf8'),
    'Custom user skill. Preserve exactly.',
  );
  const after = callImportMcp<Plan>(
    root,
    'project.model_knowledge.preview',
    {},
  );
  assert.equal(
    after.files.filter((file) => file.status === 'missing').length,
    0,
  );
  assert.deepEqual(after.conflicts, [custom]);
  const noop = registry.execute('project.model_knowledge.install', {
    expectedRevision: after.revision,
  });
  assert.equal(noop.changed, false);
  const applied = changes.read(change.id);
  const inverse = callImportMcp<{ id: string; proposalHash: string }>(
    root,
    'change.propose_rollback',
    {
      id: change.id,
      expectedProposalHash: applied.proposalHash,
      summary: 'Undo only installed knowledge',
    },
  );
  changes.approve(inverse.id);
  callImportMcp(root, 'change.apply', {
    id: inverse.id,
    proposalHash: inverse.proposalHash,
  });
  assert(!existsSync(join(root, 'models/AGENTS.md')));
  assert(
    !existsSync(join(root, '.agents/skills/edit-imported-model/SKILL.md')),
  );
  for (const file of plan.files.filter((file) => file.status === 'missing'))
    assert(!existsSync(join(root, file.path)), `Undo left ${file.path}`);
  assert.deepEqual(readFileSync(join(root, 'AGENTS.md')), original);
  assert.equal(
    readFileSync(join(root, custom), 'utf8'),
    'Custom user skill. Preserve exactly.',
  );
  const next = registry.execute('project.model_knowledge.preview', {})
    .data as Plan;
  writeFileSync(
    join(root, 'AGENTS.md'),
    Buffer.concat([original, Buffer.from('\nNew user instruction\n')]),
  );
  await assert.rejects(
    async () =>
      await changes.propose({
        summary: 'Stale migration',
        operations: [
          {
            command: 'project.model_knowledge.install',
            input: { expectedRevision: next.revision },
          },
        ],
      }),
    /重新预览/u,
  );
  const fresh = registry.execute('project.model_knowledge.preview', {})
    .data as Plan;
  const approvedThenChanged = await changes.propose({
    summary: 'Reject changes after approval',
    operations: [
      {
        command: 'project.model_knowledge.install',
        input: { expectedRevision: fresh.revision },
      },
    ],
  });
  changes.approve(approvedThenChanged.id);
  writeFileSync(join(root, custom), 'New custom skill after approval');
  assert.throws(() => changes.apply(approvedThenChanged.id));
  assert.equal(
    readFileSync(join(root, custom), 'utf8'),
    'New custom skill after approval',
  );
  assert(!existsSync(join(root, 'models/AGENTS.md')));
  assert(
    !existsSync(join(root, '.agents/skills/edit-imported-model/SKILL.md')),
  );
  console.log(
    JSON.stringify({
      gate: 'P38 model knowledge shared transaction / MCP',
      customInstructionsPreserved: true,
      approvalRequired: true,
      exactRollback: true,
      staleRejected: true,
      noOp: true,
      providerCalls: 0,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
}
