import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression(),path=process.argv[2]!;
const ordinary=JSON.parse(readFileSync(path,'utf8'));assert.equal(ordinary.identity,'engine-physics-movement/1');assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),['selected-2d-3d-contact-bounce-and-complete-solver-restore','full-scale-character-idle-wall-jump-climb-steep-both-hosts','selected-query-layers-configuration-and-guest-failure-atomicity','ordinary-sdk-physical-wall-detour-both-hosts','ordinary-studio-worker-physics-pause-step-resume']);assert(ordinary.cases.every((c:{status:string})=>c.status==='PASS'));
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);assert.equal(ordinary.rust,rust.report);
for(const index of [0,2]){const proof=JSON.parse(readFileSync(ordinary.cases[index].details.report,'utf8'));assert.equal(proof.status,'PASS');assert.equal(proof.cases.length,3);assert(proof.cases.every((c:{status:string})=>c.status==='PASS'));assert.deepEqual(proof.failures,[]);assert.deepEqual(proof.skips,[]);assert.deepEqual(proof.changedInputs,[]);for(const [p,h] of Object.entries({...proof.hashes,...proof.artifactHashes}))assert.equal(hashFile(p),h,p);
 if(index===0){const detail=proof.cases[2].details;assert.deepEqual(detail.rows.map((r:{dimension:string})=>r.dimension),['2d','3d']);for(const row of detail.rows){assert.equal(row.bodyCount,256);assert.equal(row.hostPlayerTransformsEqual,true);assert.equal(row.fullSaveEqual,true);assert.equal(row.continuationTicks,32);assert.equal(row.work.steps,120)}}
 else{assert.equal(proof.cases[0].details.length,2);assert.equal(proof.cases[1].details.length,8);assert.equal(proof.cases[2].details.length,20);assert(proof.cases[2].details.every((r:{solverSteps:number;applied:number;allTransformsUnchanged:boolean})=>r.solverSteps===0&&r.applied===0&&r.allTransformsUnchanged))}
}
assert.equal(ordinary.cases[1].details.modes,5);assert.equal(ordinary.cases[1].details.characters,32);assert.equal(ordinary.cases[1].details.bodies,256);assert.equal(ordinary.cases[1].details.playerMatches,true);assert.equal(ordinary.cases[3].details.allTransformsMatch,true);assert.equal(ordinary.cases[3].details.ticks,601);assert.equal(ordinary.cases[4].details.length,2);assert(ordinary.cases[4].details.every((r:{pausedTick:number;stepTick:number;resumedTick:number;all256TransformsMatchContinuous:boolean})=>r.pausedTick===4&&r.stepTick===5&&r.resumedTick===8&&r.all256TransformsMatchContinuous));
const required={engine:[
 'two_dimensional_contact_layers_and_replay','three_dimensional_contact_layers_and_replay',
 'real_character_follows_obstacle_route_and_repeats_exactly',
 'resident_active_contact_collection_rejects_overflow_without_truncation',
 'selected_contact_stay_shared_event_overflow_quarantines_without_truncation',
 'selected_contact_stay_order_guest_delivery_restore_and_mode_rejection',
 'selected_contact_stay_restore_rejects_ghost_pairs_wrong_sensor_and_duplicates',
 'physics_tick_contact_events_arrive_next_tick_and_overflow_rolls_back',
 'physics_tick_two_and_three_match_resident_solver_and_previous_pose_visibility',
 'physics_sdk_query_scope_and_same_tick_visibility',
 'physics_sdk_character_admission_permissions_and_motion_conflict',
 'physics_sdk_character_guest_failure_discards_intent',
 'physics_sdk_character_deferred_grounded_jump_and_result_expiry',
 'physics_sdk_character_shares_global_command_budget',
 'physics_source_component_pose_rejects_ambiguous_or_unauthorized_sources',
 'physics_source_component_pose_precision_and_ordered_continuation',
 'physics_outputs_commit_affine_delta_and_rollback_without_static_rewrites',
 'physics_output_invalid_pose_and_disabled_target_preserve_components',
 'thirty_two_root_channel_deltas_reach_solver_once_and_obstruction_stops_only_one_actor',
 'ordinary_character_writer_and_duplicate_root_consumer_conflict_before_motion',
 'failed_guest_discards_root_intents_without_solver_step',
 'invalid_late_root_actor_tick_and_command_budgets_preserve_staged_state',
 'animation_roots_thirty_two_controllers_pause_speed_obstruction_orientation_and_complete_save',
 'animation_roots_guest_parameter_mailbox_and_ordinary_writer_fail_before_solver',
 'animation_roots_source_sets_hashes_body_kind_catalog_and_root_write_ownership_reject',
 'animation_roots_complete_restore_rejects_forged_consumption_receipts_without_replay',
 'physics_tick_failures_rollback_and_refuse_incomplete_saves',
 'physics_execution_checkpoint_preserves_engine_authority_and_failed_session_rules',
],player:[
 'native_player_physics_save_new_process',
 'native_player_physics_save_restores_solver_and_presentation',
 'native_player_save_physics_tick_updates_projection_but_preserves_slot',
 'pause_preserves_debt_excludes_pause_time_and_accepts_one_step',
 'restore_resets_old_debt_and_step_preserving_pause',
]};
for(const [target,names] of Object.entries(required))for(const name of names){const matches=rust.runs[target==='engine'?0:1].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name)}
const baseline='artifacts/engine-product/N04/physics-movement-48JkVD/result.json',snapshot='artifacts/engine-product/N04/physics-movement-48JkVD/check-physics-movement.ts';const before=JSON.parse(readFileSync(baseline,'utf8'));assert.equal(before.status,'FAIL');assert.equal(before.cases.filter((c:{status:string})=>c.status==='FAIL').length,1);assert.equal(hashFile(snapshot),before.hashes['scripts/engine-product/check-physics-movement.ts']);
const sources=[import.meta.filename,path,baseline,snapshot,'docs/development/contracts/N04-PHYSICS-MOVEMENT.md',rust.report],out=mkdtempSync('artifacts/engine-product/N04/physics-acceptance-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-physics-movement-acceptance/1',task:'N04-01',status:'PASS',acceptedCriteria:['N04-01-A1','N04-01-A2','N04-01-A3'],ordinary:path,rustReport:rust.report,requiredRustCases:required,hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 boundaries:{step:'1/60; script/audio controls/animation/navigation/physics/audio validation/commit',visibility:'queries see prior solver commit; transforms after solver; contact callbacks next Tick',rootMotion:'selected animation root binding only; same character queue and shared intent limit',failure:'guest discards intents; solver-phase failure quarantines; component rollback is not solver rollback'},
 limitations:['Current-source debug behavior; no Release performance or device qualification.','Historical test names retain their original assertions only; their plan and prior completion are not adopted.','One ordinary agent detours a physical wall in a world retaining 256 bodies, 32 characters and 64 admitted agents; full navigation lifecycle is N04-02.','Selected root program and engine internals have separate current Rust cases; this task does not claim every animation editor or presentation path.','Studio pause/step/resume uses the real command registry and Worker with physics; Player pause debt and solver persistence use separate current Rust tests.','Original 131 ignored cases remain unaccepted.','Initial aggregate failure was an incorrect expected test ID; the original actual subtest passed. The immutable failed runner and receipt are retained.'],
},null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',ordinaryCases:5,rustCases:Object.values(required).flat().length}));
