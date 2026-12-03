import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression(),path=process.argv[2]!,ordinary=JSON.parse(readFileSync(path,'utf8'));
assert.equal(ordinary.identity,'engine-navigation-lifecycle/1');assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);assert.equal(ordinary.rust,rust.report);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),['lifecycle','states','negatives','follow','ordinary-worker-player-caught-errors-retarget-cancel-and-retry']);assert(ordinary.cases.every((c:{status:string})=>c.status==='PASS'));
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);
const proofs=ordinary.cases.slice(0,4).map((c:{details:{report:string}})=>JSON.parse(readFileSync(c.details.report,'utf8')));
for(const proof of proofs){assert.equal(proof.status,'PASS');assert.deepEqual(proof.failures,[]);assert.deepEqual(proof.skips,[]);assert.deepEqual(proof.changedInputs,[]);assert(proof.cases.every((c:{status:string})=>c.status==='PASS'));for(const [p,h] of Object.entries({...proof.hashes,...proof.artifactHashes}))assert.equal(hashFile(p),h,p)}
assert.deepEqual(proofs.map((p:{cases:unknown[]})=>p.cases.length),[2,2,2,1]);
const life=proofs[0].cases[1].details;assert.equal(proofs[0].cases[0].details.staleSaveRejected,true);assert.equal(proofs[0].cases[0].details.rejectionAtomic,true);assert.equal(life.cancelledAgents,64);assert.equal(life.retargetedAgents,64);assert.equal(life.retargetDestinationVersion,2);assert.equal(life.obstacleRevision,4);assert.equal(life.completeSolverSaveParity,true);assert.equal(life.playerTransformsMatching,true);assert.equal(life.ticks,300);
assert.deepEqual(proofs[1].cases.map((c:{details:{all64GuestTerminalStatus:string}})=>c.details.all64GuestTerminalStatus),['outside','unreachable']);for(const row of proofs[1].cases){assert.equal(row.details.agents,64);assert.equal(row.details.allStopped,true);assert.equal(row.details.nullTaskError,true);assert.equal(row.details.sessionUsable,true);assert.equal(row.details.sdkPlayerTransformsMatching,true)}
assert.equal(proofs[2].cases[0].details.variants.length,7);assert(proofs[2].cases[0].details.variants.every((v:{atomic:boolean})=>v.atomic));assert.equal(proofs[2].cases[1].details.variants.length,4);
const follow=proofs[3].cases[0].details;assert.equal(follow.ticks,3000);assert.equal(follow.agents,64);assert.equal(follow.all64Terminal,true);assert.equal(follow.originalCollisionPolicy,true);assert.equal(follow.actualFailuresArePerAgentNotSessionFailure,true);assert.equal(follow.completeProgressSolverScriptWorldParity,true);assert.equal(follow.playerTransformsMatching,true);assert.equal(follow.originalAll64ArrivalQualification,'NOT_ACCEPTED');
const retry=ordinary.cases[4].details;assert.equal(retry.ticks,160);assert.equal(retry.caughtErrors,4);assert.equal(retry.destinationVersion,3);assert.equal(retry.meshRevision,2);assert.equal(retry.retryArrived,true);assert.equal(retry.allTransformsMatch,true);
const required=[
 'retarget_and_cancel_drop_obsolete_in_progress_queries',
 'replacement_invalidates_queued_searching_and_ready_requests',
 'replacement_invalidates_requests_and_failure_preserves_live_state',
 'shared_budget_is_fair_and_rejects_excess_before_mutation',
 'disconnected_and_outside_have_distinct_terminal_results',
 'cancellation_and_retarget_use_actual_body_without_old_motion',
 'physical_blockage_never_reports_planned_arrival_and_invalid_input_is_atomic',
 'unregistered_physical_obstacle_has_bounded_attributable_failure',
 'follow_progress_tick_and_saved_limits_are_strict_and_duplicate_step_is_idempotent',
 'blocked_progress_complete_restore_retargets_without_obsolete_failure',
 'invalid_obstacle_batches_and_failed_build_preserve_live_state',
 'barrier_removal_recovers_current_destination_without_reviving_cancelled_agent',
 'obstacle_catalog_capacity_and_multi_agent_receipt_are_bounded_and_ordered',
 'obstacle_change_replans_moving_physical_character_deterministically',
 'unsupported_dynamic_grid_rejects_and_source_change_preserves_obstacles',
 'save_restores_request_states_and_pending_search_order',
 'actual_backend_budget_failure_round_trips_without_turning_into_a_route',
 'corrupted_and_validly_rehashed_invalid_saves_reject_without_touching_live_world',
 'navigation_sdk_permissions_scope_and_deferred_command_conflicts',
 'navigation_sdk_removed_body_cancels_and_rejects_new_motion',
 'navigation_sdk_script_failure_discards_and_engine_conflict_fails_session',
 'navigation_sdk_engine_routes_around_real_wall_without_guest_path_loop',
 'navigation_sdk_obstacles_admission_scope_and_deferred_isolation',
 'navigation_sdk_source_admission_and_identity_are_explicit',
 'navigation_sdk_obstacles_writers_require_explicit_existing_systems',
 'navigation_sdk_drives_real_character_cancel_and_retarget_deterministically',
 'navigation_sdk_obstacles_guest_failure_and_removed_agent_are_safe',
 'navigation_sdk_obstacles_replan_real_physics_without_guest_path_work',
 'navigation_save_rejects_forged_observations_and_source',
 'navigation_save_restores_solver_obstacles_cancel_and_removed_agent',
 'navigation_save_rejects_pending_commands_and_obstacle_updates',
];
for(const name of required){const matches=rust.runs[0].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name)}
const out=mkdtempSync('artifacts/engine-product/N04/navigation-acceptance-'),sources=[import.meta.filename,path,'docs/development/contracts/N04-NAVIGATION-LIFECYCLE.md',rust.report];
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-navigation-lifecycle-acceptance/1',task:'N04-02',status:'PASS',acceptedCriteria:['N04-02-A1','N04-02-A2','N04-02-A3'],ordinary:path,rustReport:rust.report,requiredRustCases:required,hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 boundaries:{stale:'destinationVersion and meshRevision guard pending and committed tasks',unreachable:'outside/unreachable remain readable stopped outcomes; no session failure',blocked:'180 unproductive authority steps end only the blocked task with NAV_FOLLOW_BLOCKED',invalidUpdate:'guest may catch admission error and explicitly submit valid work; uncaught or engine-phase failure quarantines',persistence:'full source-bound navigation/solver/script/world continuation only'},
 limitations:['Current-source debug functional behavior, no performance or device qualification.','Original all64 crossing arrival remains NOT_ACCEPTED; measured terminal failures are preserved and attributed per agent.','No crowd avoidance or automatic physical obstacle registration.','Older named tests retain their exact assertions; historical plans and completion counts are not adopted.','Source-matched Rust evidence is reused with exact case-status and binary checks; original 131 ignored cases remain unaccepted.'],
},null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',ordinaryCases:5,rustCases:required.length}));
