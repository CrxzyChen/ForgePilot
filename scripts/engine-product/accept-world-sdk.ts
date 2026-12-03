import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust = verifiedRustRegression();
const path = process.argv[2]!;
const ordinary = JSON.parse(readFileSync(path,'utf8'));
assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),[
  'installed-sdk-structure-batches-events-rng-independent-replay',
  'fresh-process-checkpoint-replays-pending-events-and-rng',
  'ordinary-studio-worker-commits-the-same-world',
  'ordinary-player-package-actually-executes-sdk-three-ticks',
  'ordinary-failed-tick-exception','ordinary-failed-tick-timeout','ordinary-failed-tick-async-leftover',
]);
assert(ordinary.cases.every((c:{status:string})=>c.status==='PASS'));
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);
assert.equal(ordinary.rust,rust.report);
const required=[
  'quickjs_batches_are_ordered_atomic_isolated_and_scope_bound',
  'quickjs_batch_result_budget_is_enforced_before_returning_values',
  'typed_query_binding_rejects_bad_arguments_and_stale_scope',
  'typed_query_is_bounded_indexed_and_returns_independent_pages',
  'typed_query_tracks_safe_points_rollback_restore_and_close',
  'native_prefab_instances_are_atomic_independent_and_revision_bound',
  'native_prefab_capacity_rejection_preserves_accepted_queue',
  'native_prefab_failure_rolls_back_entire_instance_group',
  'structure_budget_conflict_lookup_is_exact_and_invalid_plan_atomic',
  'structure_budget_object_and_component_capacity_keep_removal_credit',
  'native_execution_seeded_random_and_system_state_are_replayable',
  'native_execution_events_are_ordered_deferred_and_state_is_system_local',
  'native_execution_event_byte_budget_rejects_before_count_limit',
  'native_execution_event_overflow_has_explicit_rejection_and_atomicity',
  'native_execution_structure_is_visible_to_next_system_and_reverts_on_failure',
  'native_execution_failure_reverts_components_random_state_and_events_together',
  'native_execution_compile_error_identifies_source_without_running_module',
  'native_execution_rolls_back_exception_and_deadline',
  'native_async_failure_reports_origin_before_later_system_and_drops_resolved_origins',
  'native_execution_rejects_async_and_imports_without_committing',
  'native_execution_caches_compilation_but_not_module_state',
  'native_execution_require_closure_cannot_retain_tick_cache',
  'engine_cancellation_interrupts_guest_and_rolls_back_entire_tick',
];
for(const name of required){const matches=rust.runs[0].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name);}
const baseline='artifacts/engine-product/N03/world-sdk-ASgCxe/result.json';
const before=JSON.parse(readFileSync(baseline,'utf8'));
assert.equal(before.status,'FAIL');assert.equal(before.cases.filter((c:{status:string})=>c.status==='FAIL').length,4);
const snapshots={
  [resolve('scripts/engine-product/check-world-sdk.ts')]:'artifacts/engine-product/N03/world-sdk-ASgCxe/check-world-sdk.ts',
  'docs/development/contracts/N03-WORLD-SDK.md':'artifacts/engine-product/N03/world-sdk-ASgCxe/contract.md',
};
for(const [original,copy] of Object.entries(snapshots))assert.equal(hashFile(copy),before.hashes[original],original);
const sources=[import.meta.filename,path,baseline,...Object.values(snapshots),'docs/development/contracts/N03-WORLD-SDK.md',rust.report];
const out=mkdtempSync('artifacts/engine-product/N03/world-sdk-acceptance-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-world-sdk-acceptance/1',plan:'engine-product-development/1',task:'N03-01',status:'PASS',acceptedCriteria:['N03-01-A1','N03-01-A2','N03-01-A3'],ordinary:path,requiredRustCases:required,rustReport:rust.report,
 hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 subset:{sdk:'game-sdk/2',manifest:'game-project/6',world:'typed components, callback structural safe points, prefab hierarchy, ordered events',execution:'current shared native runtime and isolated synchronous QuickJS callbacks',budget:'existing batch/structure/event budgets, actual native execution deadline'},
 limitations:['No new SDK or world implementation was needed; new acceptance executes the maintained implementation through ordinary entries.','Player verify executes three real runtime Ticks but is not a visible-window/GPU/presentation acceptance.','Tick rollback covers components, structure, system state, events and RNG; solver/external-I/O rollback and general performance qualification are outside this task.','Initial fixture conflict and incorrect expected error code are preserved as test-authoring failures, not attributed to engine defects.','Original explicitly ignored device cases remain unaccepted.'],
},null,2)+'\n');
console.log(JSON.stringify({out,status:'PASS',ordinaryCases:ordinary.cases.length,rustCases:required.length}));
