import { currentEvolutionInputs, validateCurrentSdk } from './r10/current-contract-evolution.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest } from './r10/architecture-inventory.ts';
import { requireRustCases, rustInputs, verifiedRustEvidence } from './r10/architecture-rust-regression.ts';
import { runArchitectureGate } from './r10/evidence.ts';
runArchitectureGate('P67-02', [
  { id: 'P67-02-C1', run() {
    assert.equal(validateCurrentSdk().predecessorSha256, '17d907c7d7949722f50347d632addec722b5878f88f8c4d8cc2933e427a0dfe1');
    return requireRustCases(['quickjs_batches_are_ordered_atomic_isolated_and_scope_bound', 'component_enabled_binding_is_strict_and_scope_bound', 'quickjs_reads_and_writes_native_values_with_json_functions_disabled', 'quickjs_copy_does_not_invoke_polluted_prototype_setters', 'animation_clock_permissions_scope_budget_and_invalid_commands', 'native_audio_control_permission_scope_and_command_budget', 'physics_sdk_query_strict_input_budget_and_failed_tick']);
  } },
  { id: 'P67-02-C2', run() { return requireRustCases(['native_execution_failure_reverts_components_random_state_and_events_together', 'native_prefab_failure_rolls_back_entire_instance_group', 'typed_query_binding_rejects_bad_arguments_and_stale_scope', 'quickjs_batch_result_budget_is_enforced_before_returning_values']); } },
  { id: 'P67-02-C3', run() { return { ...requireRustCases(['native_session_failed_batch_reports_committed_prefix_and_replays_failure', 'engine_cancellation_interrupts_guest_and_rolls_back_entire_tick', 'native_checkpoint_rejects_invalid_data_without_replacing_live_session', 'native_checkpoint_resume_preserves_events_rng_empty_objects_and_state']), rollbackScope: 'Existing committed component/state guarantees; solver and external I/O guarantees remain separate.', publicAvailability: 'No added binding' }; } },
  { id: 'P67-02-C4', run() { return { ...requireRustCases(['native_execution_compile_error_identifies_source_without_running_module', 'native_execution_load_does_not_execute_source_and_rejects_missing_module', 'native_execution_caches_compilation_but_not_module_state', 'native_execution_require_closure_cannot_retain_tick_cache', 'native_execution_import_failures_roll_back_prior_system']), baselineCovered: verifiedRustEvidence().baselineCoverage.length }; } },
], [...rustInputs(), ...currentEvolutionInputs, 'scripts/check-r10-architecture-guest.ts', 'sdk/game-sdk/game-sdk.d.ts'], { vmOwner: 'ai-game-script-quickjs::GuestVm', backendAdaptersOwner: 'engine-runtime', qualification: 'NOT_EVALUATED' });
