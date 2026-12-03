import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression(),path=process.argv[2]!;
const ordinary=JSON.parse(readFileSync(path,'utf8'));assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),['new-process-two-systems-input-events-rng-and-queued-save-replay','corruption-and-compatibility-reject-without-world-or-slot-replacement','sdk-real-file-replacement-failure-preserves-original-and-explicit-retry','ordinary-worker-scene-replacement-cancels-old-queue-and-later-save','failed-tick-never-dispatches-save-or-scene-and-refuses-continuation']);
assert(ordinary.cases.every((c:{status:string})=>c.status==='PASS'));assert.equal(ordinary.cases[1].details.rejected,9);assert.equal(ordinary.cases[2].details.originalPreserved,true);assert.equal(ordinary.cases[2].details.retrySaved,true);assert.equal(ordinary.cases[3].details.oldFramesCancelled,3);assert.equal(ordinary.cases[4].details.externalOperations,0);
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);assert.equal(ordinary.rust,rust.report);
const required={engine:[
 'native_checkpoint_identity_binds_code_schema_and_schedule',
 'native_checkpoint_rejects_invalid_data_without_replacing_live_session',
 'native_checkpoint_resume_preserves_events_rng_empty_objects_and_state',
 'native_session_failed_batch_reports_committed_prefix_and_replays_failure',
 'physics_tick_failures_rollback_and_refuse_incomplete_saves',
 'physics_execution_checkpoint_preserves_engine_authority_and_failed_session_rules',
 'physics_execution_checkpoint_restores_script_components_and_full_solver',
 'physics_external_envelope_bounds_and_integrity',
 'navigation_sdk_script_failure_discards_and_engine_conflict_fails_session',
 'navigation_save_restores_solver_obstacles_cancel_and_removed_agent',
 'mailbox_rolls_back_requests_inputs_and_result_consumption',
 'scene_request_and_consumption_roll_back_with_the_tick',
],player:[
 'native_player_worker_save_cross_process',
 'cross_scene_save_new_process_restores_without_scene_travel',
 'cross_scene_save_entry_restore_and_invalid_selection_preserve_world',
 'native_player_save_failures_preserve_world_and_slot',
 'native_player_save_rejects_source_model_mismatch',
 'native_player_physics_save_new_process',
 'native_player_physics_save_restores_solver_and_presentation',
 'native_player_worker_save_failure_is_nonterminal',
 'replacement_faults_preserve_original_and_report_cleanup',
 'corrupt_files_are_rejected_without_rewrite',
 'sdk_fault_receipt_retry_and_failed_consumer_tick_are_atomic',
 'player_scenes_save_binds_catalog_revision_and_accepts_original_bundle',
 'player_scenes_replace_cancel_retry_and_share_catalog',
 'player_scenes_failures_preserve_world_and_feed_next_tick',
 'scheduled_scene_replacement_retires_old_sdk_queue_before_new_tick',
 'scheduled_window_failed_session_loads_explicitly_and_resumes_once',
 'window_persistence_close_drains_committed_save',
 'worker_recovery_retains_failed_world_until_valid_host_load',
 'worker_recovery_failed_owner_remains_cancellable',
]};
for(const [target,names] of Object.entries(required))for(const name of names){const matches=rust.runs[target==='engine'?0:1].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name)}
const beforePath='artifacts/engine-product/N03/persistence-recovery-2N7FIH/result.json',snapshot='artifacts/engine-product/N03/persistence-recovery-2N7FIH/check-persistence-recovery.ts';
const before=JSON.parse(readFileSync(beforePath,'utf8'));assert.equal(before.status,'FAIL');assert.equal(before.cases.filter((c:{status:string})=>c.status==='FAIL').length,1);assert.equal(hashFile(snapshot),before.hashes[resolve('scripts/engine-product/check-persistence-recovery.ts')]);
const sources=[import.meta.filename,path,beforePath,snapshot,'docs/development/contracts/N03-PERSISTENCE-RECOVERY.md',rust.report];const out=mkdtempSync('artifacts/engine-product/N03/persistence-acceptance-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-persistence-recovery-acceptance/1',task:'N03-03',status:'PASS',acceptedCriteria:['N03-03-A1','N03-03-A2','N03-03-A3'],ordinary:path,rustReport:rust.report,requiredRustCases:required,
 hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 boundaries:{recoverable:'malformed/incompatible save preserves world; failed write returns a retryable receipt',failedSession:'guest/solver failure cannot continue until valid explicit recovery or fresh world',externalIO:'committed file writes are not undone by component rollback',formats:'manual host, SDK mailbox and complete physics envelopes remain explicitly distinct'},
 limitations:['Studio file replacement failure is exercised using a real read-only Windows destination; Player partial-write/sync/rename/cleanup failures use existing thread-local fault injection against real temporary files.','Player current tests fork distinct writer/reader processes and compare full state and continuation; no new visible-window or physical-device claim.','Power loss, real disk exhaustion, OS crash and durability beyond the implemented flush/rename boundary are not tested.','Initial probe failure read presentation identity without selecting presentation; final scene probe uses the ordinary rendered Worker configuration. No engine contract was relaxed.','Original 131 ignored device cases remain unaccepted; performance qualification is separate.'],
},null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',ordinaryCases:5,rustCases:Object.values(required).flat().length}));
