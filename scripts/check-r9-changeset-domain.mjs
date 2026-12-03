import { createChangeCommandContext, dispatchBrokerCommand } from '../studio/commands/host-contexts.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { changeCommands } from '../studio/commands/domains/changesets.ts';
import { executeChangeTool } from '../studio/server/change-command-adapter.ts';

const output = mkdtempSync(resolve('artifacts/r9-changeset-domain-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'compute-service');
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(output, 'projects'),
  directoryName: 'game',
  name: 'Domain fixture',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  registry,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const context = createChangeCommandContext(changes);
const services = {
  changes: () => changes,
  jobs: () => {
    throw Error('Unexpected asset access');
  },
  assets: () => [],
};
const authorized = {
  ...context,
  applyAuthorizedTool: (id, hash) =>
    dispatchBrokerCommand('change.apply', { id, proposalHash: hash }, services),
};
const links = [];
const tool = (command, input, host = context) =>
  executeChangeTool(command, input, host, (change) => links.push(change.id));
const path = 'notes/domain-contract.txt';
try {
  for (const command of changeCommands.commands) {
    await assert.rejects(
      async () =>
        changeCommands.execute(command, { authority: 'injected' }, context),
      (error) => error.code === 'CHANGESET_ARGUMENT_INVALID',
    );
  }
  assert.deepEqual(changes.list(), []);
  const invalidProposal = changes.propose({
    summary: 'Read commands cannot become writes',
    operations: [{ command: 'project.snapshot', input: {} }],
  });
  assert(invalidProposal instanceof Promise);
  await assert.rejects(invalidProposal, {
    code: 'CHANGESET_COMMAND_NOT_MUTATING',
  });
  assert.deepEqual(changes.list(), []);
  const proposed = await tool('change.propose', {
    summary: 'Domain contract',
    operations: [
      {
        command: 'project.file.create',
        input: { path, content: 'reviewed\n' },
      },
    ],
  });
  assert.equal(proposed.status, 'awaitingApproval');
  assert.equal(existsSync(join(root, path)), false);
  assert.equal(JSON.stringify(proposed).includes('afterText'), false);
  const details = await tool('change.read', { id: proposed.id });
  assert.equal(details.files[0].afterText, 'reviewed\n');
  const listed = await tool('change.list', {});
  assert.equal(listed.changes[0].id, proposed.id);
  assert.equal(JSON.stringify(listed).includes('afterText'), false);
  const input = { id: proposed.id, proposalHash: proposed.proposalHash };
  await assert.rejects(
    () => tool('change.apply', input),
    (error) => error.code === 'CHANGESET_TOOL_AUTHORITY_REQUIRED',
  );
  await assert.rejects(
    () =>
      tool(
        'change.apply',
        { ...input, proposalHash: '0'.repeat(64) },
        authorized,
      ),
    (error) => error.code === 'CHANGESET_PROPOSAL_CHANGED',
  );
  assert.equal(changes.read(proposed.id).status, 'awaitingApproval');
  const applied = await tool('change.apply', input, authorized);
  assert.equal(applied.status, 'applied');
  assert.equal(readFileSync(join(root, path), 'utf8'), 'reviewed\n');
  const transactionCount = registry.snapshot().history.transactionCount;
  await assert.rejects(
    () => tool('change.apply', input, authorized),
    (error) => error.code === 'CHANGESET_APPROVAL_REQUIRED',
  );
  assert.equal(registry.snapshot().history.transactionCount, transactionCount);
  assert.deepEqual(
    links,
    [proposed.id],
    'Apply/replay/read must not reassign captured Goal ownership',
  );
  const inverseInput = {
    id: proposed.id,
    expectedProposalHash: proposed.proposalHash,
    summary: 'Reviewed inverse',
  };
  const proposalCount = changes.list().length;
  const abortedInverse = changes.proposeRollback(inverseInput, {
    signal: AbortSignal.abort(),
  });
  assert(abortedInverse instanceof Promise);
  await assert.rejects(abortedInverse, /abort|cancel/i);
  assert.equal(changes.list().length, proposalCount);
  assert.equal(readFileSync(join(root, path), 'utf8'), 'reviewed\n');
  await assert.rejects(
    changes.proposeRollback({
      ...inverseInput,
      expectedProposalHash: '0'.repeat(64),
    }),
    { code: 'CHANGESET_ROLLBACK_STALE' },
  );
  assert.equal(changes.list().length, proposalCount);
  const inverse = await tool('change.propose_rollback', inverseInput);
  assert.equal(inverse.status, 'awaitingApproval');
  await tool(
    'change.apply',
    { id: inverse.id, proposalHash: inverse.proposalHash },
    authorized,
  );
  assert.equal(existsSync(join(root, path)), false);
  assert.deepEqual(links, [proposed.id, inverse.id]);
  const nativeProposal = await changeCommands.execute(
    'change.propose',
    {
      summary: 'Native reviewed create',
      operations: [
        {
          command: 'project.file.create',
          input: { path, content: 'native-reviewed' },
        },
      ],
    },
    context,
  );
  assert.equal(nativeProposal.status, 'awaitingApproval');
  assert.throws(
    () => changes.apply(nativeProposal.id),
    (error) => error.code === 'CHANGESET_APPROVAL_REQUIRED',
  );
  assert.equal(existsSync(join(root, path)), false);
  await changes.approveAsync(nativeProposal.id);
  assert.equal(changes.apply(nativeProposal.id).status, 'applied');
  assert.equal(readFileSync(join(root, path), 'utf8'), 'native-reviewed');
  const files = [
    'studio/workspace/changesets/index.ts',
    'studio/workspace/changesets/preview-task.ts',
    'studio/commands/host-contexts.ts',
    'studio/commands/domains/changesets.ts',
    'studio/server/change-command-adapter.ts',
    'studio/server/engine-mcp-server.ts',
    'studio/electron/main.ts',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        commands: 5,
        projectRoot: root,
        invalidInputRejected: true,
        nativeAuthorityRequired: true,
        nativeApplyRejectsBeforeReview: true,
        productionBrokerApplyVerified: true,
        revisionGuardPreserved: true,
        previewBeforeWrites: true,
        fullAndSummarySeparated: true,
        duplicateApplyRejectedWithoutNewTransaction: true,
        inverseApplied: true,
        asyncPublicProposals: true,
        abortedInverseDoesNotPersist: true,
        staleInverseDoesNotPersist: true,
        linksOnlyOnCreation: true,
        node: process.version,
        platform: process.platform,
        sources: Object.fromEntries(
          files.map((file) => [
            file,
            createHash('sha256').update(readFileSync(file)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }, null, 2));
} finally {
  registry.dispose();
  manager.closeProject();
}
