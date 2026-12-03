import { temporaryFixture } from './test-support/run-storage.mjs';
import type { StudioChangeSet } from '../studio/contracts/commands/changesets.ts';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { GoalChangeAuthorization } from '../studio/workspace/goal-change-authorization.ts';

import { developmentExecutionPolicy } from '../studio/electron/development-execution-policy.ts';
import { DevelopmentPolicyService } from '../studio/settings/development-policy-service.ts';

// Legacy grants remain readable for audit tests; runtime uses Codex native presets.
for (const permission of [
  'on-request',
  'auto-review',
  'full-access',
] as const) {
  assert.deepEqual(
    developmentExecutionPolicy(permission, 'agent', 'D:/project'),
    developmentExecutionPolicy(permission, 'goal', 'D:/project'),
  );
}

const context = {
  projectRoot: 'D:/project',
  threadId: 'thread:1',
  goalCreatedAt: 1,
  active: true,
};
const change = {
  operations: [{ command: 'model.create' }],
  files: [{ path: 'models/player.model.json', afterHash: 'hash' }],
} as StudioChangeSet;
const policy = new GoalChangeAuthorization();
assert.equal(policy.authorize(context, change), null);
const grant = policy.grant(context);
assert.equal(policy.authorize(context, change)?.id, grant.id);
for (const command of ['material.create', 'material.edit']) {
  const materialChange = {
    ...change,
    operations: [{ ...change.operations[0], command }],
    files: [
      { ...change.files[0], path: 'assets/materials/lens.material.json' },
      { ...change.files[0], path: 'assets/asset-manifest.json' },
    ],
  };
  assert.equal(policy.authorize(context, materialChange)?.id, grant.id);
  for (const path of [
    'AGENTS.md',
    '../secret.json',
    'capabilities/providers.json',
    '.aigame/local/credentials.json',
  ]) {
    assert.equal(
      policy.authorize(context, {
        ...materialChange,
        files: [{ ...change.files[0], path }],
      }),
      null,
    );
  }
}
assert.equal(
  policy.authorize(context, {
    ...change,
    operations: [{ ...change.operations[0], command: 'material.delete' }],
  }),
  null,
);
for (const path of [
  '../secret.json',
  'models/../secret.json',
  'C:/secret.json',
  '.ai/permissions.json',
  'AGENTS.md',
  'package.json',
  'scripts/.env',
  'scripts/run.exe',
  'capabilities/permissions.json',
  'capabilities/providers.json',
  'capabilities/components.json.exe',
  'capabilities/../components.json',
]) {
  assert.equal(
    policy.authorize(context, {
      ...change,
      files: [{ ...change.files[0], path }],
    }),
    null,
    path,
  );
}
assert.equal(
  policy.authorize(context, {
    ...change,
    files: [{ ...change.files[0], afterHash: null }],
  }),
  null,
);
assert.equal(
  policy.authorize(context, {
    ...change,
    operations: [
      { ...change.operations[0], command: 'project.model_knowledge.install' },
    ],
  }),
  null,
);
const originalNow = Date.now;
try {
  for (const days of [1, 2, 365, 3650]) {
    Date.now = () => originalNow() + days * 24 * 60 * 60 * 1000;
    assert.equal(
      policy.current(context)?.id,
      grant.id,
      `${days} days must not expire a grant`,
    );
    assert.equal(policy.authorize(context, change)?.id, grant.id);
  }
  assert.equal('expiresAt' in grant, false);
} finally {
  Date.now = originalNow;
}
for (const replacement of [
  { ...context, active: false },
  { ...context, threadId: 'other' },
  { ...context, projectRoot: 'D:/other' },
  { ...context, goalCreatedAt: 2 },
]) {
  policy.grant(context);
  assert.equal(policy.current(replacement), null);
  assert.equal(
    policy.current(context),
    null,
    'invalidated grants must not revive',
  );
}
policy.grant(context);
policy.revoke();
assert.equal(policy.authorize(context, change), null);
assert.equal(
  new GoalChangeAuthorization().current(context),
  null,
  'restart fails closed',
);
console.log('Goal change authorization scope/lifecycle checks passed.');

const repository = resolve('.');
const root = temporaryFixture('goal-authorization');
mkdirSync(join(root, 'projects'));
const manager = new ProjectManager({
  templateRoot: join(repository, 'templates'),
  storageDirectory: join(root, 'studio-data'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(root, 'projects'),
  directoryName: 'fixture',
  name: 'Goal authorization fixture',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = join(repository, 'target', 'debug', 'kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath,
});
const hostContext = { ...context, projectRoot: project.root };
const projectPolicy = new DevelopmentPolicyService(join(root, 'policy-user'));
const service = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry,
  authorizeProjectChange: (proposal) =>
    projectPolicy.authorizeChange(project.root, proposal),
  authorizeGoalChange: (proposal) =>
    policy.authorize(hostContext, proposal)?.id ?? null,
});
const propose = async (path: string) =>
  await service.propose({
    summary: 'Fixture game source',
    operations: [
      {
        command: 'project.file.create',
        input: { path, content: 'export const fixture = 1;\n' },
      },
    ],
  });
try {
  const proposal = await propose('scripts/authorization-fixture.ts');
  assert.throws(
    () => service.approveByGoalPolicy(proposal.id, proposal.proposalHash),
    /授权/,
  );
  policy.grant(hostContext);
  assert.throws(
    () => service.approveByGoalPolicy(proposal.id, 'wrong-hash'),
    /授权/,
  );
  const approved = service.approveByGoalPolicy(
    proposal.id,
    proposal.proposalHash,
  );
  assert.equal(approved.approval?.authority?.kind, 'goal-policy');
  // A standalone MCP process cannot apply a host-policy approval without live authority.
  const standalone = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath,
    registry,
  });
  assert.throws(() => standalone.apply(proposal.id), /授权/);
  service.apply(proposal.id);
  assert.equal(
    readFileSync(
      join(project.root, 'scripts/authorization-fixture.ts'),
      'utf8',
    ),
    'export const fixture = 1;\n',
  );
  const second = await propose('scripts/revoked-fixture.ts');
  service.approveByGoalPolicy(second.id, second.proposalHash);
  policy.revoke();
  assert.throws(() => service.apply(second.id), /授权/);
  const third = await propose('scripts/manual-fixture.ts');
  service.approve(third.id);
  assert.equal(
    service.apply(third.id).status,
    'applied',
    'human approval remains independent',
  );
  const audit = readFileSync(join(project.root, '.aigame/audit.jsonl'), 'utf8');
  assert(audit.includes('changeset.policy-approve'));
  assert(audit.includes(approved.approval!.authority!.grantId));
  let projectProposal = await propose('scripts/project-policy.ts');
  assert.throws(
    () =>
      service.approveByProjectPolicy(
        projectProposal.id,
        projectProposal.proposalHash,
      ),
    /授权/,
  );
  const projectGrant = projectPolicy.update(project.root, 'project-auto', 0);
  const componentPath = 'capabilities/components.json';
  const originalComponents = registry.readText(componentPath);
  const componentSource = JSON.stringify({
    schemaVersion: '2.0.0-alpha.1',
    components: [
      {
        type: 'fixture:capture-state',
        label: 'Capture state',
        fields: [{ name: 'count', type: 'number', default: 0 }],
      },
    ],
  });
  const componentProposal = await service.propose({
    summary: 'Define ordinary game state fields',
    operations: [
      {
        command: 'project.file.write',
        input: {
          path: componentPath,
          baseHash: originalComponents.hash,
          content: componentSource,
        },
      },
    ],
  });
  service.approveByProjectPolicy(
    componentProposal.id,
    componentProposal.proposalHash,
  );
  assert.equal(service.apply(componentProposal.id).status, 'applied');
  assert.equal(
    readFileSync(join(project.root, componentPath), 'utf8'),
    componentSource,
  );
  await assert.rejects(
    async () =>
      await service.propose({
        summary: 'Invalid component schema must not enter approval',
        operations: [
          {
            command: 'project.file.write',
            input: {
              path: componentPath,
              baseHash: registry.readText(componentPath).hash,
              content: JSON.stringify({
                schemaVersion: '2.0.0-alpha.1',
                components: [{ type: 'invalid' }],
              }),
            },
          },
        ],
      }),
    /Component/,
  );
  // The component transaction changed the workspace; keep stale-base rejection
  // and create a fresh proposal for the independent restart/revocation checks.
  projectProposal = await propose('scripts/project-policy-after-components.ts');
  assert.throws(
    () => service.approveByProjectPolicy(projectProposal.id, 'wrong-hash'),
    /授权/,
  );
  const projectApproval = service.approveByProjectPolicy(
    projectProposal.id,
    projectProposal.proposalHash,
  );
  assert.equal(projectApproval.approval?.authority?.kind, 'project-policy');
  assert.equal(
    projectApproval.approval?.authority?.grantId,
    `${projectGrant.policyId}:revision:1`,
  );
  assert.throws(() => standalone.apply(projectProposal.id), /授权/);
  const resumedPolicy = new DevelopmentPolicyService(join(root, 'policy-user'));
  const resumedService = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath,
    registry,
    authorizeProjectChange: (proposal) =>
      resumedPolicy.authorizeChange(project.root, proposal),
  });
  assert.equal(resumedService.apply(projectProposal.id).status, 'applied');
  const revokedProposal = await propose('scripts/project-policy-revoked.ts');
  service.approveByProjectPolicy(
    revokedProposal.id,
    revokedProposal.proposalHash,
  );
  projectPolicy.update(project.root, 'manual', 1);
  assert.throws(() => service.apply(revokedProposal.id), /授权/);
  projectPolicy.update(project.root, 'project-auto', 2);
  assert.throws(
    () => service.apply(revokedProposal.id),
    /授权/,
    're-grant must not revive an old approval revision',
  );
  const projectAudit = readFileSync(
    join(project.root, '.aigame/audit.jsonl'),
    'utf8',
  );
  assert(projectAudit.includes('project-policy'));
  assert(projectAudit.includes(`${projectGrant.policyId}:revision:1`));
  console.log(
    `Real ChangeSet authorization/apply/revocation/audit checks passed: ${root}`,
  );
} finally {
  registry.dispose();
}
