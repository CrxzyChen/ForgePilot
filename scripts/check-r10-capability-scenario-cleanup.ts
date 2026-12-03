import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { runCapabilityLifecycleScenario } from '../studio/capabilities/capability-lifecycle-scenario.ts';
import { createAuthoringParityMcp } from '../studio/capabilities/authoring-parity-mcp-client.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const planPath = 'docs/testing/R10-CAPABILITY-SCENARIO-CLEANUP-v1.json';
const plan = JSON.parse(readFileSync(planPath, 'utf8')) as { cases: string[] };
const base = resolve('artifacts/r10-capability-scenario-cleanup-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...['studio', 'schemas', 'templates'].flatMap((root) =>
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name).replaceAll('\\', '/'),
        ),
    ),
    planPath,
    'scripts/check-r10-capability-scenario-cleanup.ts',
    'target/debug/kernelctl.exe',
  ]),
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);
/* oxlint-disable typescript/unbound-method */
const originalManagerClose = ProjectManager.prototype.closeProject;
const originalDispose = StudioCommandRegistry.prototype.dispose;
/* oxlint-enable typescript/unbound-method */
const cases: Array<Record<string, unknown>> = [];
try {
  for (const mode of plan.cases) {
    const root = join(output, mode);
    mkdirSync(root);
    const controller = new AbortController();
    const reason = new Error(`fixture-cancel:${mode}`);
    const disposed = new Map<StudioCommandRegistry, number>();
    const clients: Array<{ pid: number; closes: number; requests: number }> =
      [];
    let managerCloses = 0,
      starts = 0;
    ProjectManager.prototype.closeProject = function (...args) {
      managerCloses++;
      return originalManagerClose.apply(this, args);
    };
    StudioCommandRegistry.prototype.dispose = function (...args) {
      disposed.set(this, (disposed.get(this) ?? 0) + 1);
      return originalDispose.apply(this, args);
    };
    if (mode === 'pre-aborted') controller.abort(reason);
    try {
      await assert.rejects(
        runCapabilityLifecycleScenario({
          output: root,
          templateRoot:
            mode === 'template-failure'
              ? join(root, 'missing')
              : resolve('templates'),
          kernelCliPath: resolve('target/debug/kernelctl.exe'),
          signal: controller.signal,
          createMcp(projectRoot) {
            starts++;
            if (
              mode === 'mcp-start-failure' ||
              (mode === 'mcp-restart-failure' && starts === 2)
            )
              throw new Error(`fixture-failure:${mode}`);
            const client = createAuthoringParityMcp({
              projectRoot,
              entry: resolve('studio/server/engine-mcp-server.ts'),
              kernelCliPath: resolve('target/debug/kernelctl.exe'),
              worldRuntimePath: resolve('target/debug/game-runtime.exe'),
              playerPath: resolve('target/debug/ai-game-player.exe'),
            });
            assert(typeof client.pid === 'number');
            const state = { pid: client.pid, closes: 0, requests: 0 };
            clients.push(state);
            const ordinal = clients.length;
            return {
              pid: client.pid,
              async call<T>(
                name: string,
                input: Record<string, unknown>,
                expectError = false,
              ): Promise<T> {
                state.requests++;
                const pending = client.call<T>(name, input, expectError);
                if (
                  (mode === 'first-request-cancel' && ordinal === 1) ||
                  (mode === 'reopened-request-cancel' && ordinal === 2) ||
                  (mode === 'third-process-request-cancel' && ordinal === 3)
                )
                  controller.abort(reason);
                return pending;
              },
              async close() {
                state.closes++;
                await client.close();
                if (mode === 'mcp-close-failure')
                  throw new Error(`fixture-failure:${mode}`);
              },
            };
          },
        }),
        (error) => {
          if (mode === 'pre-aborted' || mode.endsWith('-cancel'))
            return error === reason;
          if (mode === 'template-failure')
            return (
              (error as { code?: string }).code === 'PROJECT_TEMPLATE_INVALID'
            );
          return (
            error instanceof Error &&
            error.message === `fixture-failure:${mode}`
          );
        },
      );
      assert.equal(managerCloses, mode === 'pre-aborted' ? 0 : 1);
      assert([...disposed.values()].every((count) => count === 1));
      for (const client of clients) {
        assert.equal(client.closes, 1);
        assert.throws(() => process.kill(client.pid, 0), { code: 'ESRCH' });
      }
      if (mode === 'third-process-request-cancel')
        assert.equal(clients.length, 3);
      if (mode === 'reopened-request-cancel') assert.equal(clients.length, 2);
      cases.push({
        mode,
        status: 'PASS',
        managerCloses,
        registriesDisposed: disposed.size,
        clients,
      });
    } finally {
      ProjectManager.prototype.closeProject = originalManagerClose;
      StudioCommandRegistry.prototype.dispose = originalDispose;
    }
  }
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        cases,
        hashes,
        hashesVerified: true,
        qualification: 'NOT_RUN',
        scope: 'Source scenario cleanup; real MCP children',
      },
      null,
      2,
    ),
  );
  console.log('PASS capability scenario cleanup', output, cases.length);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        cases,
        error:
          error instanceof Error
            ? { message: error.message, stack: error.stack }
            : String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
