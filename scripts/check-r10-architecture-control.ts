import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { runAsyncArchitectureGate } from './r10/evidence.ts';
import { sourceModuleFiles } from './r10/architecture-source-imports.ts';
import { existingRegression } from './r10/architecture-regression.ts';

const scripts = [
  'scripts/check-r10-ui-session-owner.ts',
  'scripts/check-r9-changeset-baseline.mjs',
  'scripts/check-r10-authoring-scenario-lifecycle.ts',
];
await runAsyncArchitectureGate(
  'P66-03',
  [
    {
      id: 'P66-03-C1',
      run() {
        assert(!existsSync('studio/runtime/native-live-tools.ts'));
        assert(existsSync('studio/commands/native-live-tools.ts'));
        const routed = existingRegression(scripts[0]!);
        assert.equal(routed.result.status, 'PASS');
        assert(
          routed.result.cases.some((name: string) => /mcp|parity/u.test(name)),
        );
        assert(
          routed.result.cases.some((name: string) => /restart/u.test(name)),
        );
        assert.equal(routed.result.rendererIntegration, false);
        return routed;
      },
    },
    {
      id: 'P66-03-C2',
      async run() {
        const base = resolve('artifacts/r10-architecture/control-fixture');
        mkdirSync(base, { recursive: true });
        const output = mkdtempSync(join(base, 'run-'));
        const manager = new ProjectManager({
          templateRoot: resolve('templates'),
          storageDirectory: join(output, 'settings'),
          engineVersion: 'test',
        });
        const project = manager.createProject({
          parentDirectory: output,
          directoryName: 'project',
          name: 'R10 control',
          preset: 'empty-2d',
          initializeGit: false,
        });
        const registry = new StudioCommandRegistry({
          projectRoot: project.root,
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
        });
        const changes = new StudioChangeSetService({
          projectRoot: project.root,
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
          registry,
        });
        try {
          const change = await changes.propose({
            summary: 'Existing approval boundary',
            operations: [
              {
                command: 'project.file.create',
                input: { path: 'review.txt', content: 'approved bytes' },
              },
            ],
          });
          assert.throws(() => changes.apply(change.id), {
            code: 'CHANGESET_APPROVAL_REQUIRED',
          });
          assert(!existsSync(join(project.root, 'review.txt')));
          assert.throws(
            () =>
              changes.reject(change.id, {
                proposalHash: '0'.repeat(64),
                reason: 'stale review',
              }),
            { code: 'CHANGESET_REVIEW_STALE' },
          );
          assert.equal(changes.read(change.id).status, 'awaitingApproval');
          changes.approve(change.id);
          assert.equal(changes.apply(change.id).status, 'applied');
          assert.equal(
            readFileSync(join(project.root, 'review.txt'), 'utf8'),
            'approved bytes',
          );
          assert.throws(() => changes.apply(change.id), {
            code: 'CHANGESET_APPROVAL_REQUIRED',
          });
          const baseline = existingRegression(scripts[1]!);
          assert(
            baseline.result.checks.length >= 5 &&
              baseline.result.checks.every(
                (item: { passed: boolean }) => item.passed,
              ),
          );
          return {
            approvalRequired: true,
            staleReviewRejected: true,
            duplicateApplyRejected: true,
            baseline,
          };
        } finally {
          registry.dispose();
          manager.closeProject();
        }
      },
    },
    {
      id: 'P66-03-C3',
      run() {
        const lifecycle = existingRegression(scripts[2]!);
        assert.equal(lifecycle.result.status, 'PASS');
        assert(lifecycle.result.cases.length === 6);
        assert(
          lifecycle.result.cases.every(
            (item: { status: string }) => item.status === 'PASS',
          ),
        );
        assert(
          lifecycle.result.cases.some(
            (item: { mode: string }) => item.mode === 'mcp-request-cancel',
          ),
        );
        const recovery = existingRegression(
          'scripts/check-r9-changeset-recovery.mjs',
        );
        assert.equal(recovery.result.checks.length, 8);
        assert(
          recovery.result.checks.every(
            (item: { passed: boolean }) => item.passed,
          ),
        );
        return {
          lifecycle,
          recovery,
          rollbackScope:
            'workspace files/transaction receipts; solver and external I/O not established',
        };
      },
    },
  ],
  [
    ...[
      'studio/commands',
      'studio/workspace',
      'studio/server',
      'studio/capabilities',
      'studio/runtime-host',
      'studio/presentation',
      'studio/contracts',
    ].flatMap(sourceModuleFiles),
    ...scripts,
    'scripts/check-r9-changeset-recovery.mjs',
    'scripts/check-r10-architecture-control.ts',
    'scripts/r10/architecture-regression.ts',
    'scripts/r10/evidence.ts',
    'scripts/build-electron.mjs',
    'target/debug/game-runtime.exe',
    'target/debug/ui-runtime.exe',
    'target/debug/kernelctl.exe',
  ],
  {
    mode: 'FRAMEWORK_ONLY',
    commandOperations: 'unchanged',
    playerDependencies: 'no Studio control in native Tick dependency',
    qualification: 'NOT_EVALUATED',
  },
);
