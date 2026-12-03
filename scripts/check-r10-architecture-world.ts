import assert from 'node:assert/strict';
import { readJson } from './r10/architecture-inventory.ts';
import { cargoPackages, validateCargo } from './r10/architecture-guard.ts';
import { requireRustCases, rustInputs, verifiedRustEvidence } from './r10/architecture-rust-regression.ts';
import { runArchitectureGate } from './r10/evidence.ts';
runArchitectureGate('P67-01', [
  { id: 'P67-01-C1', run() {
    const proof = readJson('docs/design/R10-RUST-ASSERTION-PRESERVATION.json');
    const names = proof.cases.filter((item: { currentId: string }) => item.currentId.startsWith('crates/engine-world/')).map((item: { currentId: string }) => item.currentId.split('::')[1]);
    assert.equal(names.length, 90);
    return { ...requireRustCases(names), pureWorldCases: names.length, vmDependencies: 0 };
  } },
  { id: 'P67-01-C2', run() {
    const result = requireRustCases(['native_batch_execution_matches_scalar_and_rolls_back_failed_tick', 'native_checkpoint_resume_preserves_events_rng_empty_objects_and_state', 'failed_batch_is_atomic_and_preserves_views', 'typed_query_tracks_safe_points_rollback_restore_and_close']);
    assert.equal(verifiedRustEvidence().baselineCoverage.length, 261);
    return { ...result, originalLibraryCasesPreserved: 261, newWorldCopyOrTickProcessBoundary: false };
  } },
  { id: 'P67-01-C3', run() {
    validateCargo();
    for (const name of ['rquickjs', 'wgpu']) {
      const packages = cargoPackages();
      packages.find(pkg => pkg.name === 'ai-game-world')!.dependencies.push({ name, kind: null });
      assert.throws(() => validateCargo(packages), /Forbidden Cargo external/u);
    }
    return { actualWorldDependenciesChecked: true, forbiddenVMAndGPURejected: 2 };
  } },
], [...rustInputs(), 'scripts/check-r10-architecture-world.ts', 'scripts/r10/architecture-guard.ts', 'docs/design/R10-RUST-ASSERTION-PRESERVATION.json'], { scope: 'Existing world algorithms only', qualification: 'NOT_EVALUATED' });
