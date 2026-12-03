import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import {
  cargoPackages,
  rejectLegacyForwarder,
  validateCargo,
  validateFrameworkSources,
} from './r10/architecture-guard.ts';
import {
  assignOwnership,
  readJson,
  type InventoryPolicy,
} from './r10/architecture-inventory.ts';
import { validateSourceBoundary } from './r10/architecture-source-imports.ts';
import { rustInputs } from './r10/architecture-rust-regression.ts';
import { runArchitectureGate } from './r10/evidence.ts';
import { sourceModuleFiles } from './r10/architecture-source-imports.ts';

runArchitectureGate('P68-01', [
  { id: 'P68-01-C1', run: validateFrameworkSources },
  { id: 'P68-01-C2', run() {
    const packages = cargoPackages();
    const world = packages.find(pkg => pkg.name === 'ai-game-world')!;
    world.dependencies.push({ name: 'rquickjs', kind: null });
    assert.throws(() => validateCargo(packages), /Forbidden Cargo external/u);
    world.dependencies.pop();
    world.dependencies.push({ name: 'ai-game-runtime', kind: 'dev', path: resolve('crates/engine-runtime') });
    assert.throws(() => validateCargo(packages), /Forbidden dependency/u);
    world.dependencies.pop();
    const wait = packages.find(pkg => pkg.name === 'ai-game-platform-wait')!;
    assert(wait, 'Missing platform deadline wait backend');
    wait.dependencies.push({ name: 'ai-game-runtime', kind: null, path: resolve('crates/engine-runtime') });
    assert.throws(() => validateCargo(packages), /Forbidden dependency/u);
    wait.dependencies.pop();
    wait.dependencies.push({ name: 'serde_json', kind: null });
    assert.throws(() => validateCargo(packages), /Forbidden Cargo external/u);
    wait.dependencies.pop();
    const clock = packages.find(pkg => pkg.name === 'studio-host-clock')!;
    assert(clock, 'Missing host-only clock binary Cargo member');
    clock.dependencies.push({ name: 'ai-game-runtime', kind: null, path: resolve('crates/engine-runtime') });
    assert.throws(() => validateCargo(packages), /Forbidden dependency/u);
    clock.dependencies.pop();
    clock.dependencies.push({ name: 'rquickjs', kind: null });
    assert.throws(() => validateCargo(packages), /Forbidden Cargo external/u);
    clock.dependencies.pop();
    const launcher = packages.find(pkg => pkg.name === 'studio-launcher')!;
    assert(launcher, 'Missing ordinary Studio bootstrap Cargo member');
    launcher.dependencies.push({ name: 'ai-game-runtime', kind: null, path: resolve('crates/engine-runtime') });
    assert.throws(() => validateCargo(packages), /Studio bootstrap must remain std-only/u);
    launcher.dependencies.pop();
    launcher.dependencies.push({ name: 'serde_json', kind: 'dev' });
    assert.throws(() => validateCargo(packages), /Studio bootstrap must remain std-only/u);
    launcher.dependencies.pop();
    for (const source of ["type Hidden = import('../electron/renderer/runtime-game-projection.ts').Game;", "export * from '../runtime-host/native-project-session.ts';", "const load = import('../workspace/project-session-service.ts');"]) assert.throws(() => validateSourceBoundary('studio/compiler/injected.ts', ['studio/compiler/'], source), /Forbidden source dependency/u);
    assert.throws(() => validateSourceBoundary('studio/compiler/injected.ts', ['studio/compiler/'], 'const load = import(variable);'), /Nonliteral module loader/u);
    return { platformWaitEngineAndSerializationRejected: true, cargoVMRejected: true, cargoDevCycleRejected: true, hostClockEngineAndVMRejected: true, studioBootstrapDependenciesRejected: 2, erasedTypesExportsAndLoadersRejected: 4 };
  } },
  { id: 'P68-01-C3', run() {
    const policy = readJson('docs/design/R10-ARCHITECTURE-OWNERSHIP.json') as InventoryPolicy;
    assert.throws(() => assignOwnership(['crates/undeclared-engine/src/lib.rs'], policy), /Unowned production file/u);
    return { unknownOwnerRejected: true };
  } },
  { id: 'P68-01-C4', run() {
    assert.throws(() => rejectLegacyForwarder('studio/runtime/native-project-session.ts', "export * from '../runtime-host/native-project-session.ts';"), /Retired source forwarding/u);
    assert.throws(() => rejectLegacyForwarder('crates/script-host/src/lib.rs', 'pub use ai_game_runtime::*;'), /Retired source forwarding/u);
    assert.throws(() => rejectLegacyForwarder('crates/engine-runtime/src/alias.rs', 'pub use ai_game_script_host::*;'), /Retired crate alias/u);
    return { retiredForwardingEntriesRejected: 3 };
  } },
], [...rustInputs(), ...['studio/contracts', 'studio/compiler', 'studio/runtime-host', 'studio/presentation', 'studio/engine-math', 'studio/resource-validation', 'studio/commands', 'studio/workspace', 'studio/server', 'sdk/game-sdk'].flatMap(sourceModuleFiles), 'studio/runtime-host/native-clock/Cargo.toml', 'studio/runtime-host/native-clock/src/main.rs', 'docs/design/R10-ARCHITECTURE-BOUNDARIES.json', 'docs/design/R10-ARCHITECTURE-OWNERSHIP.json', 'scripts/check-r10-architecture-guard.ts', 'scripts/r10/architecture-guard.ts'], { mode: 'FRAMEWORK_ONLY', qualification: 'NOT_EVALUATED' });
