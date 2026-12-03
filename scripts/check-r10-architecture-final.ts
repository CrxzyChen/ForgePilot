import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { digest, readJson, walk } from './r10/architecture-inventory.ts';
import { validateFrameworkAcceptance } from './r10/architecture-acceptance.ts';
import { validateFrameworkSources } from './r10/architecture-guard.ts';
import { reconcileTests } from './r10/architecture-test-reconciliation.ts';
import { rustInputs, verifiedRustRegression } from './r10/architecture-rust-regression.ts';
import { sourceModuleFiles } from './r10/architecture-source-imports.ts';
import { runAsyncArchitectureGate } from './r10/evidence.ts';
import { checkBuiltWorker } from './r10/architecture-built-worker.ts';
await runAsyncArchitectureGate('P68-03', [
  { id: 'P68-03-C1', async run() {
    const structure = validateFrameworkSources();
    const rust = verifiedRustRegression();
    const root = 'artifacts/r10-architecture/electron-build/final/dist/electron';
    const bundles = ['main/main.js', 'engine-mcp/server.js', 'native-session-worker/worker.js', 'compute-service/host.js', 'capability-test-worker/worker.js', 'authoring-test/worker.js', 'renderer/index.html', 'preload/preload.cjs'];
    for (const path of bundles) assert(existsSync(root + '/' + path), path);
    const packaging = readFileSync('scripts/package-studio-windows.mjs', 'utf8');
    assert(packaging.includes("copy(join(root, 'sdk'), join(appRoot, 'sdk'))"));
    assert(packaging.includes("'ai-game-runtime'"));
    assert.equal(digest(readFileSync('artifacts/r10-architecture/electron-build/final/sdk/game-sdk/game-sdk.d.ts')), digest(readFileSync('sdk/game-sdk/game-sdk.d.ts')));
    const compiledWorker = await checkBuiltWorker();
    return { structure, rustBinaries: rust.binaries, compiledWorker, compiledStudioBundles: Object.fromEntries(bundles.map(path => [root + '/' + path, digest(readFileSync(root + '/' + path))])), scope: 'Isolated build wiring; no installation or real Electron window claim' };
  } },
  { id: 'P68-03-C2', run() {
    const acceptance = validateFrameworkAcceptance();
    const mapping = reconcileTests();
    assert.equal(mapping.mapped, 14274);
    return { ...acceptance, originalSourceIdentitiesMapped: mapping.mapped, additionalStructuralAssertions: mapping.additional.length, originalFailureStatus: 'F03 remains explicit preexisting failure' };
  } },
  { id: 'P68-03-C3', run() {
    const plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
    assert.equal(plan.qualification, 'NOT_EVALUATED');
    assert(plan.tasks.every((task: { workKind: string; validationScope: string }) => plan.scopePolicy.allowedWorkKinds.includes(task.workKind) && task.validationScope === 'STRUCTURE_AND_EXISTING_BEHAVIOR'));
    const ports = readJson('docs/design/R10-ARCHITECTURE-BOUNDARIES.json').internalPorts;
    assert(ports.filter((port: { availability: string }) => port.availability === 'NOT_IMPLEMENTED').every((port: { publicAvailable: boolean }) => !port.publicAvailable));
    assert.equal(digest(readFileSync('sdk/game-sdk/game-sdk.d.ts')), '17d907c7d7949722f50347d632addec722b5878f88f8c4d8cc2933e427a0dfe1');
    const deferred = readJson('docs/testing/R10-ARCHITECTURE-DEFERRED.json');
    assert.equal(deferred.items.length, 6);
    return { unchangedSDKDeclaration: true, engineCapabilityExpansion: false, deferredItems: deferred.items.map((item: { id: string }) => item.id), qualification: 'NOT_EVALUATED' };
  } },
  { id: 'P68-03-C4', run() {
    const plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
    plan.tasks[0].evidence = [];
    assert.throws(() => validateFrameworkAcceptance(plan), /Missing mandatory evidence/u);
    const pending = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
    pending.tasks[0].status = 'PLANNED';
    assert.throws(() => validateFrameworkAcceptance(pending), /Required task not accepted/u);
    return { missingEvidenceAndUnfinishedTasksRejectClosure: true };
  } },
], [...rustInputs(), ...['studio/contracts', 'studio/compiler', 'studio/runtime-host', 'studio/presentation', 'studio/engine-math', 'studio/resource-validation', 'studio/commands', 'studio/workspace', 'studio/server', 'sdk/game-sdk'].flatMap(sourceModuleFiles), 'docs/design/R10-ARCHITECTURE-PLAN.json', 'docs/design/R10-ARCHITECTURE-BOUNDARIES.json', 'docs/design/R10-ARCHITECTURE-OWNERSHIP.json', 'docs/design/R10-TEST-RECONCILIATION.json', 'docs/design/R10-RUST-ASSERTION-PRESERVATION.json', 'docs/testing/R10-ARCHITECTURE-DEFERRED.json', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', 'scripts/check-r10-architecture-final.ts', 'scripts/r10/architecture-acceptance.ts', 'scripts/r10/architecture-built-worker.ts', 'scripts/r10/architecture-guard.ts', 'scripts/package-studio-windows.mjs', ...walk('artifacts/r10-architecture/electron-build/final').filter(path => /\.(?:js|cjs|html|d\.ts)$/u.test(path))], { mode: 'FRAMEWORK_ONLY', rollback: 'Source/module/build configuration recovery only; no blanket solver or I/O rollback', qualification: 'NOT_EVALUATED' });
