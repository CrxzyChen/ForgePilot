import { neutralGameplayProjection } from './r10/current-output-evolution.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { sourceModuleFiles } from './r10/architecture-source-imports.ts';
import { existingRegression } from './r10/architecture-regression.ts';
import { rustInputs, verifiedRustEvidence } from './r10/architecture-rust-regression.ts';
import { runAsyncArchitectureGate } from './r10/evidence.ts';

function playerCases(names: string[]) {
  const result = verifiedRustEvidence();
  const migration = JSON.parse(readFileSync('artifacts/engine-product/N11/application-acceptance-02/full-rust-test-mapping.json', 'utf8'));
  const renamed: Record<string, string> = {
    native_player_worker_save_cross_process: 'execution_host_save_cross_process',
    native_player_worker_sdk_persistence_failures: 'execution_host_sdk_persistence_failures',
  };
  for (const name of names) {
    const actualName = renamed[name] ?? name;
    if (actualName !== name) {
      const mapped = migration.filter((row: any) => row.before.name.endsWith('::' + name));
      assert.equal(mapped.length, 1);
      assert(mapped[0].after.name.endsWith('::' + actualName) && mapped[0].sameStatus);
    }
    const actual = result.runs[1].cases.filter((item: { name: string }) => item.name.endsWith('::' + actualName));
    assert.equal(actual.length, 1, name);
    assert.equal(actual[0].status, 'ok', name);
  }
  return { report: result.report, cases: names, failures: 0, skips: 0, fullRegressionStatus: result.fullRegressionStatus, retainedFailures: result.retainedFailures };
}
const scripts = ['scripts/check-r10-native-persistent-save.ts', 'scripts/check-r10-physics-process-save.ts', 'scripts/check-r10-native-sdk-scene-dispatch.ts', 'scripts/check-single-game-sdk.ts'];
await runAsyncArchitectureGate('P67-03', [
  { id: 'P67-03-C1', async run() {
    const scratch = mkdtempSync(resolve('artifacts/r10-architecture/headless-parity-'));
    const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(scratch, 'studio'), engineVersion: '0.4.0-preview.1' });
    const project = manager.createProject({ parentDirectory: scratch, name: 'Framework parity', directoryName: 'project', preset: 'empty-2d', initializeGit: false });
    cpSync('fixtures/r10/native-render-2d', project.root, { recursive: true });
    const prepared = prepareNativePlayerPackage(project.root, { id: project.manifest.id, name: project.manifest.name, version: '1' }, project.manifest.entry.scene, '0.4.0-preview.1');
    const packagePath = join(scratch, 'player-package.json'), request = join(scratch, 'request.json');
    writeFileSync(packagePath, JSON.stringify(prepared.payload));
    writeFileSync(request, JSON.stringify({ ticks: 3, inputs: [{ tick: 0, action: 'input:move', value: 1 }, { tick: 2, action: 'input:move', value: 0 }] }));
    const runs: Array<{ checkpoint: unknown; renderSnapshot: { sessionId: string; payload: unknown }; tick: number; work: { moduleCompilations: number } }> = [];
    for (let index = 0; index < 3; index++) {
      const output = join(scratch, `observed-${index}.json`);
      const child = spawnSync(resolve('target/debug/ai-game-player.exe'), ['--package', packagePath, '--observe-runtime', output, '--request', request], { cwd: scratch, windowsHide: true, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: join(process.env.SystemRoot!, 'System32') } });
      assert.equal(child.status, 0, child.stdout + child.stderr);
      const actual = JSON.parse(readFileSync(output, 'utf8'));
      assert.equal(actual.tick, 3);
      assert.equal(actual.work.moduleCompilations, 1);
      if (runs.length) { assert.deepEqual(actual.checkpoint, runs[0]!.checkpoint); assert.notEqual(actual.renderSnapshot.sessionId, runs[0]!.renderSnapshot.sessionId); }
      runs.push(actual);
    }
    const session = await NativeProjectSession.open(project.root, resolve('target/debug/game-runtime.exe'), { render: true });
    try {
      await session.advance([[{ action: 'input:move', phase: 'value', value: 1 }], [], [{ action: 'input:move', phase: 'value', value: 0 }]]);
      assert.deepEqual(runs[0]!.checkpoint, await session.checkpoint());
      const normalized = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, part) => typeof part === 'number' ? Math.round(part * 1e12) / 1e12 : part));
      assert.deepEqual(normalized(neutralGameplayProjection(runs[0]!.renderSnapshot.payload)), normalized(session.renderSnapshot(1, 0)!.payload));
    } finally { await session.close(); }
    return { output: scratch, independentPlayerRuns: 3, studioPlayerCheckpointAndProjectionParity: true, playerNeedsNode: false, scope: 'Headless observation; no window/GPU qualification' };
  } },
  { id: 'P67-03-C2', run() {
    const player = playerCases(['native_player_physics_save_new_process', 'native_player_worker_save_cross_process', 'cross_scene_save_new_process_restores_without_scene_travel']);
    const save = existingRegression(scripts[0]!);
    const physics = existingRegression(scripts[1]!);
    assert.equal(physics.result.results.length, 2);
    assert(physics.result.results.every((item: { resumed: unknown[] }) => item.resumed.length > 0));
    return { player, save, physics, scope: 'Existing format per host; no cross-host interchange guarantee' };
  } },
  { id: 'P67-03-C3', run() {
    const player = playerCases(['native_player_save_failures_preserve_world_and_slot', 'player_scenes_failures_preserve_world_and_feed_next_tick', 'player_scenes_save_binds_catalog_revision_and_accepts_original_bundle', 'native_player_worker_sdk_persistence_failures', 'worker_recovery_retains_failed_world_until_valid_host_load']);
    const scene = existingRegression(scripts[2]!);
    assert.deepEqual(Object.keys(scene.result.records).sort(), ['failed', 'plainTarget', 'queued', 'restored', 'studio', 'switched']);
    return { player, scene, failedSessionContinuation: 'Explicit rejection retained' };
  } },
  { id: 'P67-03-C4', run() {
    const sdk = existingRegression(scripts[3]!);
    assert.equal(sdk.result.cases.length, 11);
    assert.equal(sdk.result.cases.filter((item: { id: string }) => item.id.startsWith('create-compile-execute-reopen-player-')).length, 3);
    return { ...sdk, headlessPresets: 3, qualification: 'NOT_EVALUATED' };
  } },
], [...rustInputs(), 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', ...scripts, 'scripts/check-r10-architecture-composition.ts', 'scripts/r10/architecture-regression.ts', 'scripts/r10/current-output-evolution.ts', 'artifacts/engine-product/N11/application-acceptance-02/full-rust-test-mapping.json', ...sourceModuleFiles('studio/capabilities'), ...sourceModuleFiles('sdk/game-sdk'), 'studio/capabilities/installed-sdk-contract-expectations.json', 'studio/capabilities/installed-sdk-scene-expectations.json', ...['studio/compiler', 'studio/runtime-host', 'studio/workspace', 'studio/presentation', 'studio/contracts'].flatMap(sourceModuleFiles)], { composition: 'game-runtime and Player both use ai-game-runtime', publicSDK: 'unchanged', qualification: 'NOT_EVALUATED' });
