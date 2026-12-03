import { verifyAuthoringResult } from './authoring-result-checks.ts';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { createAuthoringParityMcp } from '../../studio/capabilities/authoring-parity-mcp-client.ts';
import { NATIVE_HIERARCHY_TEST, NATIVE_3D_TEST, NATIVE_PREFAB_TEST, NATIVE_UI_TEST, NATIVE_ANIMATION_TEST, NATIVE_CAPABILITY_LIFECYCLE_TEST } from '../../studio/capabilities/installed-authoring-test-protocol.ts';
import type { runInstalledAuthoringTest } from '../../studio/capabilities/installed-authoring-test-host.ts';

type Receipt = Awaited<ReturnType<typeof runInstalledAuthoringTest>> & {
  passed: boolean;
  testRunId: string;
  detailTool: unknown;
};
const persistedResult = (receipt: Receipt) => {
  const {
    passed: _passed,
    testRunId: _id,
    detailTool: _detail,
    ...result
  } = receipt;
  return result;
};

/** Exact public commands in a relocated installation; no shortcuts to the host function. */
export async function verifyAuthoringPublicRecipes(installation: string) {
  const manager = new ProjectManager({
    templateRoot: join(installation, 'templates'),
    storageDirectory: join(installation, 'settings'),
    engineVersion: 'test',
  });
  const project = manager.createProject({
    parentDirectory: installation,
    directoryName: 'project',
    name: 'Public recipe isolation',
    preset: 'empty-2d',
    initializeGit: false,
  });
  const manifestFile = join(project.root, 'project.aigame.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  manifest.capabilities = ['2d', '3d', 'ui'];
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const binary = (name: string) => join(installation, 'bin', `${name}.exe`);
  const registry = new StudioCommandRegistry({
    projectRoot: project.root,
    kernelCliPath: binary('kernelctl'),
    worldRuntimePath: binary('game-runtime'),
    worldRuntimePath: binary('game-runtime'),
  });
  const client = createAuthoringParityMcp({
    projectRoot: project.root,
    entry: join(installation, 'dist/electron/engine-mcp/server.js'),
    kernelCliPath: binary('kernelctl'),
    worldRuntimePath: binary('game-runtime'),
    playerPath: binary('ai-game-player'),
  });
  const before = workspaceFingerprint(project.root);
  const reports = join(project.root, '.aigame/local/test-results');
  const readReport = (receipt: Receipt) =>
    JSON.parse(
      readFileSync(
        join(reports, receipt.testRunId.replace(':', '_') + '.json'),
        'utf8',
      ),
    );
  const runs: Array<Record<string, unknown>> = [];
  try {
    const list = registry.execute('capability.test.list').data as Array<{
      id: string;
    }>;
    assert.deepEqual(await client.call('capability.test.list', {}), list);
    assert.equal(list.length, 9);
    for (const id of [
      NATIVE_HIERARCHY_TEST,
      NATIVE_3D_TEST,
      NATIVE_PREFAB_TEST,
      NATIVE_UI_TEST,
      NATIVE_ANIMATION_TEST,
      NATIVE_CAPABILITY_LIFECYCLE_TEST,
    ])
      assert(list.some((r) => r.id === id));
    const capabilities = await client.call<{
      capabilities: Array<{
        id: string;
        tests: string[];
        contract: { implementation: string };
        admission: { declaration: string; missing: string[] };
      }>;
    }>('capabilities.list', {});
    for (const [id, recipe, retired] of [
      ['2d', NATIVE_HIERARCHY_TEST, 'check:r10:hierarchy-write-parity'],
      ['3d', NATIVE_3D_TEST, 'check:r10:3d-write-parity'],
      ['core', NATIVE_PREFAB_TEST, 'check:r10:prefab-write-parity'],
      ['ui', NATIVE_UI_TEST, 'check:r10:ui-write-parity'],
      ['core', NATIVE_ANIMATION_TEST, 'check:r10:animation-authoring'],
    ]) {
      const capability = capabilities.capabilities.find((c) => c.id === id)!;
      assert(capability);
      assert(capability.tests.includes(recipe!));
      assert(!capability.tests.includes(retired!));
      assert(!capability.admission.missing.includes('test:' + recipe));
      assert.equal(capability.contract.implementation, 'partial');
      assert.equal(capability.admission.declaration, 'INCOMPLETE');
    }
    assert(
      capabilities.capabilities
        .find((c) => c.id === 'core')!
        .tests.includes(NATIVE_HIERARCHY_TEST),
    );
    const missingRecipes = [
      ...new Set(
        capabilities.capabilities.flatMap((c) =>
          c.admission.missing.filter((m) => m.startsWith('test:')),
        ),
      ),
    ].sort();
    assert.deepEqual(missingRecipes, [
      'test:check:p17:authoring',
      'test:check:p19:capabilities',
    ]);
    assert(
      capabilities.capabilities
        .find((c) => c.id === 'core')!
        .tests.includes(NATIVE_CAPABILITY_LIFECYCLE_TEST),
    );
    await registry.executeNativeLive('runtime.run', {
      ticks: 2,
      continuous: false,
    });
    const preview = await registry.executeNativeLive('runtime.read_state');
    for (const id of [
      NATIVE_HIERARCHY_TEST,
      NATIVE_3D_TEST,
      NATIVE_PREFAB_TEST,
      NATIVE_UI_TEST,
      NATIVE_ANIMATION_TEST,
      NATIVE_CAPABILITY_LIFECYCLE_TEST,
    ]) {
      const pending = registry.executeAsync('capability.test.run', { id });
      await assert.rejects(
        registry.executeAsync('capability.test.run', { id }),
        { code: 'NATIVE_TEST_BUSY' },
      );
      const human = (await pending).data as Receipt;
      const ai = await client.call<Receipt>('capability.test.run', { id });
      for (const result of [human, ai]) {
        assert.equal(result.passed, true, JSON.stringify(result.diagnostics));
        assert.equal(result.status, 'completed');
        assert.equal(result.recipe, id);
        verifyAuthoringResult(result, id);
        assert.deepEqual(readReport(result).result, persistedResult(result));
        const saved = await client.call<{ result: unknown }>('test.result', {
          id: result.testRunId,
        });
        assert.deepEqual(saved.result, persistedResult(result));
      }
      assert.deepEqual(
        verifyAuthoringResult(human, id),
        verifyAuthoringResult(ai, id),
      );
      assert.equal(workspaceFingerprint(project.root), before);
      assert.deepEqual(
        await registry.executeNativeLive('runtime.read_state'),
        preview,
      );
      runs.push({
        id,
        human,
        ai,
        persisted: true,
        previewUnchanged: true,
        busyRejected: true,
      });
    }
    await assert.rejects(
      registry.executeAsync('capability.test.run', {
        id: NATIVE_HIERARCHY_TEST,
        executable: 'untrusted.exe',
      }),
      { code: 'CAPABILITY_TEST_ARGUMENT' },
    );
    const extra = await client.call<{ code: string }>(
      'capability.test.run',
      { id: NATIVE_3D_TEST, script: 'untrusted.ts' },
      true,
    );
    assert.equal(extra.code, 'CAPABILITY_TEST_ARGUMENT');
    const originalReports = readdirSync(reports).sort();
    for (const id of [
      NATIVE_HIERARCHY_TEST,
      NATIVE_3D_TEST,
      NATIVE_PREFAB_TEST,
      NATIVE_UI_TEST,
      NATIVE_ANIMATION_TEST,
      NATIVE_CAPABILITY_LIFECYCLE_TEST,
    ]) {
      const controller = new AbortController();
      const cancelled = registry.executeAsync(
        'capability.test.run',
        { id },
        { signal: controller.signal },
      );
      controller.abort();
      await assert.rejects(cancelled);
      assert.deepEqual(readdirSync(reports).sort(), originalReports);
    }
    const worker = join(installation, 'dist/electron/authoring-test/worker.js');
    const failures = [];
    renameSync(worker, worker + '.missing');
    try {
      for (const id of [
        NATIVE_HIERARCHY_TEST,
        NATIVE_3D_TEST,
        NATIVE_PREFAB_TEST,
        NATIVE_UI_TEST,
        NATIVE_ANIMATION_TEST,
        NATIVE_CAPABILITY_LIFECYCLE_TEST,
      ]) {
        const human = (
          await registry.executeAsync('capability.test.run', {
            id,
          })
        ).data as Receipt;
        const ai = await client.call<Receipt>(
          'capability.test.run',
          { id },
          true,
        );
        for (const result of [human, ai]) {
          assert.equal(result.status, 'failed');
          assert.equal(result.passed, false);
          assert.deepEqual(readReport(result).result, persistedResult(result));
          const saved = await client.call<{ result: unknown }>('test.result', {
            id: result.testRunId,
          });
          assert.deepEqual(saved.result, persistedResult(result));
          failures.push(result);
        }
      }
    } finally {
      renameSync(worker + '.missing', worker);
    }
    const fixture = join(
      installation,
      'dist/electron/authoring-test/fixtures/animation',
    );
    const fixtureFailures: Receipt[] = [];
    renameSync(fixture, fixture + '.missing');
    try {
      const human = (
        await registry.executeAsync('capability.test.run', {
          id: NATIVE_ANIMATION_TEST,
        })
      ).data as Receipt;
      const ai = await client.call<Receipt>(
        'capability.test.run',
        { id: NATIVE_ANIMATION_TEST },
        true,
      );
      for (const result of [human, ai]) {
        assert.equal(result.status, 'failed');
        assert.equal(result.passed, false);
        assert.match(JSON.stringify(result.diagnostics), /ENOENT/);
        assert.deepEqual(readReport(result).result, persistedResult(result));
        const saved = await client.call<{ result: unknown }>('test.result', {
          id: result.testRunId,
        });
        assert.deepEqual(saved.result, persistedResult(result));
        fixtureFailures.push(result);
      }
    } finally {
      renameSync(fixture + '.missing', fixture);
    }
    assert.equal(workspaceFingerprint(project.root), before);
    assert.deepEqual(
      await registry.executeNativeLive('runtime.read_state'),
      preview,
    );
    return {
      list,
      capabilities,
      missingRecipes,
      runs,
      failures,
      fixtureFailures,
      humanCancellationNoReport: true,
      extraArgumentsRejected: true,
      projectUnchanged: true,
    };
  } finally {
    try {
      await client.close();
    } finally {
      await registry.executeNativeLive('runtime.stop');
      registry.dispose();
      manager.closeProject();
      await NativeSessionHost.shutdownIdleWorkers();
    }
  }
}
