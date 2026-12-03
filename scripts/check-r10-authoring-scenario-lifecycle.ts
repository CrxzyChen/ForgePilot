import { NativeProjectSession as SessionImplementation } from '../studio/runtime-host/native-project-session.ts';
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
import { runAuthoringParityScenario, type AuthoringParityMcp } from '../studio/capabilities/authoring-parity-scenario.ts';
import { runAnimationParityScenario } from '../studio/capabilities/animation-parity-scenario.ts';
import { runUiParityScenario } from '../studio/capabilities/ui-parity-scenario.ts';
import { runPrefabParityScenario } from '../studio/capabilities/prefab-parity-scenario.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { nativeMcpClient } from './r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const prefab = process.argv.includes('--prefab');
const ui = process.argv.includes('--ui');
const animation = process.argv.includes('--animation');
assert(
  [prefab, ui, animation].filter(Boolean).length <= 1,
  'Choose one scenario',
);
const base = resolve(
  animation
    ? 'artifacts/r10-animation-scenario-lifecycle-v1'
    : ui
      ? 'artifacts/r10-ui-scenario-lifecycle-v1'
      : prefab
        ? 'artifacts/r10-prefab-scenario-lifecycle-v1'
        : 'artifacts/r10-authoring-scenario-lifecycle-v1',
);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...(animation
      ? readdirSync('fixtures/r10/native-animation-project', {
          recursive: true,
          withFileTypes: true,
        })
          .filter((d) => d.isFile())
          .map((d) => join(d.parentPath, d.name))
      : []),
    'studio/capabilities/authoring-parity-scenario.ts',
    'scripts/check-r10-authoring-scenario-lifecycle.ts',
    'scripts/r10/native-mcp-client.ts',
    'target/debug/kernelctl.exe',
    'target/debug/game-runtime.exe',
  ]),
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
// Preserve prototype methods for instrumentation; wrappers invoke them with .apply(this, args).
/* oxlint-disable typescript/unbound-method */
const originalManagerClose = ProjectManager.prototype.closeProject;
const originalRegistryDispose = StudioCommandRegistry.prototype.dispose;
const originalExecute = StudioCommandRegistry.prototype.execute;
const originalNativeClose = SessionImplementation.prototype.close;
const originalAdvance = SessionImplementation.prototype.advance;
const originalRestore = SessionImplementation.prototype.restore;
/* oxlint-enable typescript/unbound-method */
const cases: Array<Record<string, unknown>> = [];

for (const mode of [
  'pre-aborted',
  'template-failure',
  'mcp-start-failure',
  'mcp-close-failure',
  'mcp-request-cancel',
  'native-advance-cancel',
  ...(prefab
    ? ['replay-restore-cancel', 'native-close-failure', 'replay-close-failure']
    : []),
  ...(animation
    ? [
        'animation-second-advance-cancel',
        'animation-third-advance-cancel',
        'animation-restore-cancel',
        'animation-native-close-failure',
      ]
    : []),
  ...(ui
    ? [
        'ui-second-advance-cancel',
        'ui-third-advance-cancel',
        'ui-native-close-failure',
      ]
    : []),
]) {
  const root = join(output, mode);
  mkdirSync(root);
  const controller = new AbortController();
  const reason = new Error(`fixture-cancel:${mode}`);
  let managerCloses = 0,
    registryDisposes = 0,
    nativeCloses = 0,
    mcpCloses = 0,
    requests = 0;
  const disposedInstances = new Map<StudioCommandRegistry, number>();
  let ownedRegistry: StudioCommandRegistry | undefined;
  const nativeInstances = new Set<NativeProjectSession>();
  const nativeDisposeCounts = new Map<NativeProjectSession, number>();
  let nativeClosed = false,
    mcpClosed = false;
  ProjectManager.prototype.closeProject = function (...args) {
    managerCloses++;
    return originalManagerClose.apply(this, args);
  };
  StudioCommandRegistry.prototype.dispose = function (...args) {
    registryDisposes++;
    disposedInstances.set(this, (disposedInstances.get(this) ?? 0) + 1);
    return originalRegistryDispose.apply(this, args);
  };
  StudioCommandRegistry.prototype.execute = function (...args) {
    // Instance identity is the assertion subject, not a callback binding workaround.
    // oxlint-disable-next-line typescript/no-this-alias
    ownedRegistry ??= this;
    return originalExecute.apply(this, args);
  };
  SessionImplementation.prototype.close = async function (...args) {
    nativeCloses++;
    nativeDisposeCounts.set(this, (nativeDisposeCounts.get(this) ?? 0) + 1);
    await originalNativeClose.apply(this, args);
    nativeClosed = true;
    if (
      (mode === 'replay-close-failure' && nativeCloses === 1) ||
      (mode === 'native-close-failure' && nativeCloses === 2) ||
      (['ui-native-close-failure', 'animation-native-close-failure'].includes(
        mode,
      ) &&
        nativeCloses === 1)
    )
      throw new Error(`fixture-${mode}`);
  };
  SessionImplementation.prototype.advance = function (...args) {
    nativeInstances.add(this);
    const pending = originalAdvance.apply(this, args);
    if (
      mode === 'native-advance-cancel' ||
      (mode.endsWith('second-advance-cancel') && nativeInstances.size === 2) ||
      (mode.endsWith('third-advance-cancel') && nativeInstances.size === 3)
    )
      controller.abort(reason);
    return pending;
  };
  SessionImplementation.prototype.restore = function (...args) {
    nativeInstances.add(this);
    const pending = originalRestore.apply(this, args);
    if (mode === 'replay-restore-cancel' || mode === 'animation-restore-cancel')
      controller.abort(reason);
    return pending;
  };
  if (mode === 'pre-aborted') controller.abort(reason);
  try {
    await assert.rejects(
      (animation
        ? runAnimationParityScenario
        : ui
          ? runUiParityScenario
          : prefab
            ? runPrefabParityScenario
            : runAuthoringParityScenario)({
        mode: 'hierarchy',
        output: root,
        fixtureRoot: resolve('fixtures/r10/native-animation-project'),
        templateRoot: resolve(
          mode === 'template-failure'
            ? join(root, 'missing-templates')
            : 'templates',
        ),
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
        runtimeExecutable: resolve('target/debug/game-runtime.exe'),
        signal: controller.signal,
        createMcp(projectRoot): AuthoringParityMcp {
          if (mode === 'mcp-start-failure')
            throw new Error('fixture-start-failure');
          if (mode === 'mcp-close-failure')
            return {
              async call() {
                throw new Error('fixture-request-failure');
              },
              async close() {
                mcpCloses++;
                throw new Error('fixture-close-failure');
              },
            };
          const client = nativeMcpClient(projectRoot);
          return {
            async call<T>(
              name: string,
              input: Record<string, unknown>,
              expectError = false,
            ): Promise<T> {
              requests++;
              if (mode === 'mcp-request-cancel') await client.listTools();
              const pending = client.call<T>(name, input, expectError);
              if (mode === 'mcp-request-cancel') controller.abort(reason);
              return pending;
            },
            async close() {
              mcpCloses++;
              await client.close();
              mcpClosed = true;
            },
          };
        },
      }),
      (error) => {
        if (mode.endsWith('cancel') || mode === 'pre-aborted')
          assert.equal(error, reason);
        else if (
          mode === 'native-close-failure' ||
          mode === 'ui-native-close-failure' ||
          mode === 'animation-native-close-failure' ||
          mode === 'replay-close-failure'
        )
          assert.match(String(error), new RegExp(`fixture-${mode}`));
        else if (mode === 'mcp-close-failure')
          assert.match(String(error), /fixture-close-failure/);
        else if (mode === 'mcp-start-failure')
          assert.match(String(error), /fixture-start-failure/);
        else assert.match(String(error), /template/i);
        return true;
      },
    );
    assert.equal(managerCloses, mode === 'pre-aborted' ? 0 : 1);
    if (['pre-aborted', 'template-failure'].includes(mode))
      assert.equal(registryDisposes, 0);
    else {
      assert(registryDisposes >= 1);
      for (const count of disposedInstances.values()) assert.equal(count, 1);
      if (ownedRegistry) {
        assert.equal(disposedInstances.get(ownedRegistry), 1);
        assert.equal(ownedRegistry.lifetimeSignal.aborted, true);
      } else assert.equal(disposedInstances.size, 1); // Failure before first command.
    }
    assert.equal(
      mcpCloses,
      [
        'mcp-close-failure',
        'mcp-request-cancel',
        'native-advance-cancel',
        'replay-restore-cancel',
        'native-close-failure',
        'replay-close-failure',
        'ui-second-advance-cancel',
        'ui-third-advance-cancel',
        'ui-native-close-failure',
        'animation-second-advance-cancel',
        'animation-third-advance-cancel',
        'animation-restore-cancel',
        'animation-native-close-failure',
      ].includes(mode)
        ? 1
        : 0,
    );
    const twoSessions = [
      'replay-restore-cancel',
      'native-close-failure',
      'replay-close-failure',
    ].includes(mode);
    assert.equal(
      nativeCloses,
      mode.endsWith('third-advance-cancel')
        ? 3
        : mode.endsWith('second-advance-cancel')
          ? 2
          : twoSessions
            ? 2
            : [
                  'native-advance-cancel',
                  'ui-native-close-failure',
                  'animation-native-close-failure',
                  'animation-restore-cancel',
                ].includes(mode)
              ? 1
              : 0,
    );
    for (const session of nativeInstances)
      assert.equal(nativeDisposeCounts.get(session), 1);
    if (twoSessions) {
      assert.equal(nativeInstances.size, 2);
      assert.equal(mcpClosed, true);
      assert.equal(nativeClosed, true);
    }
    if (mode.endsWith('cancel')) assert.equal(mcpClosed, true);
    if (mode === 'native-advance-cancel') assert.equal(nativeClosed, true);
    if (mode === 'mcp-request-cancel') assert.equal(requests, 1);
    if (mode === 'pre-aborted') assert.deepEqual(readdirSync(root), []);
    cases.push({
      mode,
      status: 'PASS',
      managerCloses,
      registryDisposes,
      nativeCloses,
      mcpCloses,
      nativeClosed,
      mcpClosed,
      requests,
    });
  } catch (error) {
    writeFileSync(
      join(output, 'failure.json'),
      JSON.stringify(
        {
          status: 'FAIL',
          mode,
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
  } finally {
    StudioCommandRegistry.prototype.execute = originalExecute;
    ProjectManager.prototype.closeProject = originalManagerClose;
    StudioCommandRegistry.prototype.dispose = originalRegistryDispose;
    SessionImplementation.prototype.close = originalNativeClose;
    SessionImplementation.prototype.advance = originalAdvance;
    SessionImplementation.prototype.restore = originalRestore;
  }
}
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scenario: animation
        ? 'animation'
        : ui
          ? 'ui'
          : prefab
            ? 'prefab'
            : 'hierarchy',
      cases,
      hashes,
      qualification: 'NOT_RUN',
      scope:
        'Scenario lifecycle: partial initialization and cleanup fault injection, real MCP cancellation, actual native advance cancellation. Not installed worker/process-tree acceptance.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output, cases }));
