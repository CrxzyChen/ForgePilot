import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression(),path=process.argv[2]!,ordinary=JSON.parse(readFileSync(path,'utf8'));
assert.equal(ordinary.identity,'engine-animation-synchronization/1');assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);assert.equal(ordinary.rust,rust.report);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),['ordinary-32-independent-instances-one-four-parts-and-batch-display-cadence','attachment-journey','controller-player-lifecycle','controller-player-paused']);assert(ordinary.cases.every((c:{status:string})=>c.status==='PASS'));
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);
const cadence=ordinary.cases[0].details;assert.equal(cadence.completeSaveEquality,true);assert.equal(cadence.materialBehaviorEquality,true);assert.deepEqual(cadence.rows.map((r:{materials:number;batch:number})=>[r.materials,r.batch]),[[4,1],[4,8],[1,8]]);for(const row of cadence.rows){assert.equal(row.ticks,600);assert.equal(row.instances,32);assert.equal(row.events,217);assert.equal(row.rootActors,32);assert.deepEqual(row.idleRootTranslation,[0,0,0])}assert.equal(cadence.rows[0].extraSnapshotReads,2400);
const proofs=ordinary.cases.slice(1).map((c:{details:{report:string}})=>JSON.parse(readFileSync(c.details.report,'utf8')));
for(const proof of proofs){assert.equal(proof.status,'PASS');assert.equal(proof.cases.length,1);assert.equal(proof.cases[0].status,'PASS');assert.deepEqual(proof.failures,[]);assert.deepEqual(proof.skips,[]);assert.deepEqual(proof.changedInputs,[]);for(const [p,h] of Object.entries({...proof.hashes,...proof.artifactHashes}))assert.equal(hashFile(p),h,p)}
const journey=proofs[0].cases[0].details;assert.equal(journey.sourceTicks,600);assert.equal(journey.actualMarkerDeliveries,224);assert.equal(journey.markersPerActor,7);assert.equal(journey.fullRestoreTick,480);assert.equal(journey.socketBone,'bone:joint15');assert.equal(journey.actualFollowers,32);assert.equal(journey.solverCharacterReceipts,32);assert.equal(journey.normalStudioFrames,10);assert.equal(journey.normalPlayerFrames,10);
const studio=JSON.parse(readFileSync(journey.studioRaw,'utf8'));assert.equal(studio.status,'PASS');assert.equal(studio.samples.length,10);assert(studio.samples.every((s:{selected:{gpu:{residentDrawables:number};cadence:{residentActors:number}}})=>s.selected.gpu.residentDrawables===128&&s.selected.cadence.residentActors===32));assert.equal(studio.release.owned,0);
const window=JSON.parse(JSON.parse(readFileSync(journey.process,'utf8')).stdout);assert.equal(window.ticksExecuted,600);assert.equal(window.framesPresented,10);assert.equal(window.drawableCount,672);assert.equal(window.controllerWindowConstruction.residentOutputsAfterClose,0);
const lifecycle=proofs[1].cases[0].details;assert.equal(lifecycle.fullCheckpointEqual,true);assert.equal(lifecycle.actualRestoredPngBytesEqual,true);assert.equal(lifecycle.physicalSaveTick,480);assert.equal(lifecycle.continuationTicks,120);assert.equal(lifecycle.sceneReplacements,2);
const paused=proofs[2].cases[0].details;assert.equal(paused.authoritativeTicks,4);assert.equal(paused.pausedPresentedTicks,5);assert.equal(paused.idleRedraws,0);
assert(ordinary.releaseBuild);const build=JSON.parse(readFileSync(ordinary.releaseBuild,'utf8'));assert.equal(build.status,'PASS');assert.deepEqual(build.changedInputs,[]);for(const [p,h] of Object.entries({...build.hashes,...build.binaries}))assert.equal(hashFile(p),h,p);assert.equal(hashFile(build.log),build.logHash);assert.equal(proofs[0].hashes[resolve('target/release/ai-game-player.exe')],hashFile('target/release/ai-game-player.exe'));
const required={engine:[
 'thirty_two_independent_controller_times_pause_and_speed_without_material_decisions',
 'anchored_rational_time_matches_existing_instance_without_recurring_fractional_drift',
 'pause_resume_half_speed_and_save_hold_fade_until_fifteen_animation_ticks',
 'global_control_overflow_duplicate_actor_and_late_failure_leave_all_times_unchanged',
 'sixteen_bone_crossfade_upper_mask_and_affine_socket_preserve_actor_transform',
 'thirty_two_independent_actor_streams_prepare_one_detached_pose_each',
 'root_intervals_remain_continuous_across_loops_pause_and_reverse_crossfade',
 'animation_events_thirty_two_clocks_commit_next_callback_and_checkpoint_without_duplication',
 'animation_events_scalar_controls_pause_speed_seek_and_play_preserve_committed_visibility',
 'animation_events_guest_failure_and_shared_mailbox_overflow_roll_back_cursor_components_and_state',
 'animation_events_restore_rejects_forged_missing_duplicate_or_reordered_engine_markers',
 'animation_events_source_admission_and_cursor_write_permissions_fail_closed',
 'animation_events_complete_two_and_three_dimensional_solver_save_restores_pending_mailbox',
 'animation_actions_full_six_hundred_tick_schedule_independent_roots_events_and_complete_restore',
 'animation_actions_callback_order_paused_play_seek_and_no_replay_preserve_global_time',
 'animation_actions_unsupported_controls_ownership_command_budget_and_guest_failure_reject',
 'animation_actions_source_definition_keys_hashes_state_and_missing_actor_negatives_reject',
 'animation_actions_pending_markers_and_forged_state_restore_fail_closed_without_root_replay',
 'animation_actions_base_graph_changes_keep_attack_epoch_and_independent_root_fades',
 'animation_actions_late_actor_phase_overflow_rolls_back_all_prepared_intents_before_solver',
 'animation_deformation_thirty_two_independent_profiles_targets_masks_sockets_and_root_consumption',
 'animation_deformation_guest_scalar_writes_are_committed_not_engine_owned_and_late_bounds_rollback',
 'animation_deformation_complete_memory_wire_future_outputs_and_profile_revision_match',
 'animation_deformation_cold_profiles_input_sets_versions_keys_and_foreign_bones_reject',
 'animation_deformation_structural_extra_missing_and_disabled_inputs_reject_before_solver',
 'animation_roots_thirty_two_controllers_pause_speed_obstruction_orientation_and_complete_save',
 'animation_roots_guest_parameter_mailbox_and_ordinary_writer_fail_before_solver',
 'animation_roots_source_sets_hashes_body_kind_catalog_and_root_write_ownership_reject',
 'animation_roots_complete_restore_rejects_forged_consumption_receipts_without_replay',
],player:[
 'materials_share_hierarchy_but_actor_phases_remain_distinct',
 'cadence_counts_presentations_and_never_commits_failed_or_paused_clock_work',
 'latest_pose_settles_after_authoritative_clock_stops_between_cadence_frames',
 'late_bad_pose_rejects_without_modifying_previous_owned_frame',
 'full_source_requires_exact_explicit_version_and_null_never_grants_sampling',
 'late_pose_failure_retains_whole_previous_owned_packet',
]};
for(const [target,names] of Object.entries(required))for(const name of names){const matches=rust.runs[target==='engine'?0:1].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name)}
const baseline='artifacts/engine-product/N04/animation-synchronization-OEjU2J/result.json',snapshot='artifacts/engine-product/N04/animation-synchronization-OEjU2J/check-animation-synchronization.ts',journeySnapshot='artifacts/engine-product/N04/animation-synchronization-OEjU2J/check-r15-controller-attachment-journey.ts',failedJourney='artifacts/engine-functional/R15/controller-attachment-journey/run-CYa162/result.json';
const before=JSON.parse(readFileSync(baseline,'utf8')),failed=JSON.parse(readFileSync(failedJourney,'utf8'));assert.equal(before.status,'FAIL');assert.equal(before.cases.filter((c:{status:string})=>c.status==='FAIL').length,2);assert.equal(hashFile(snapshot),before.hashes[resolve('scripts/engine-product/check-animation-synchronization.ts')]);assert.equal(hashFile(journeySnapshot),failed.hashes['scripts/engine/check-r15-controller-attachment-journey.ts']);assert.equal(failed.status,'FAIL');assert.match(failed.cases[0].error,/frames=0, tick=188/);
const packageBaseline='artifacts/engine-product/N04/animation-synchronization-ASvHCR/result.json',packageSnapshot='artifacts/engine-product/N04/animation-synchronization-ASvHCR/check-animation-synchronization.ts',packageFailure=JSON.parse(readFileSync(packageBaseline,'utf8'));assert.equal(packageFailure.status,'FAIL');assert.equal(packageFailure.cases.filter((c:{status:string})=>c.status==='FAIL').length,1);assert.match(packageFailure.cases[0].error,/NATIVE_CONTROLLER_PLAYER_RESOURCE_INVALID/);assert.equal(hashFile(packageSnapshot),packageFailure.hashes[resolve('scripts/engine-product/check-animation-synchronization.ts')]);
const lintPath='artifacts/engine-product/N04/animation-lint-baseline-ZzAkBy/result.json',lint=JSON.parse(readFileSync(lintPath,'utf8'));assert.equal(lint.newCurrentDiagnostics,0);assert.equal(lint.currentDiagnostics,17);for(const row of lint.rows)assert.equal(hashFile(row.path),row.hash);
const sources=[import.meta.filename,path,ordinary.releaseBuild,baseline,snapshot,journeySnapshot,failedJourney,packageBaseline,packageSnapshot,lintPath,'docs/development/contracts/N04-ANIMATION-SYNCHRONIZATION.md',rust.report],out=mkdtempSync('artifacts/engine-product/N04/animation-acceptance-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-animation-synchronization-acceptance/1',task:'N04-03',status:'PASS',acceptedCriteria:['N04-03-A1','N04-03-A2','N04-03-A3'],ordinary:path,rustReport:rust.report,requiredRustCases:required,hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 boundaries:{instances:'32 simulation instances shared across one/four material parts; idle actor independent of walking actors',events:'next-Tick marker delivery; exact epoch/cycle identities through pause/half-speed/seek/restore',cadence:'batch1 dense snapshots and batch8 Worker produce identical complete save; no cross-Tick interpolation claim',deformation:'declared retarget mapping, two-bone IK, two morph targets and joint15 followers only',failure:'guest/late-actor/marker failures keep quarantine; derived publication atomicity is not solver rollback'},
 limitations:['Current-source Release Player is used for the 600-Tick ordinary window after the unchanged Debug window timed out at Tick188; that failed receipt is retained, and no deadline or Tick count was relaxed.','Debug direct/Worker, Player headless, GPU lifecycle and paused cases retain their distinct scopes; no claim that the failed Debug 600-Tick window now passes.','Original test scope tags are historical metadata only; no old plan or completion count is adopted.','Actual Studio WebGL and Player wgpu functional consumption is verified; this is not Release performance, whole-frame latency or physical display qualification.','Original 131 ignored Rust device cases remain unaccepted.','Initial root receipt expectation was incorrect: all32 roots have receipts, while the idle actor has zero displacement. The immutable failure is retained.','The intermediate headless package was written outside its resource root and correctly rejected; the final probe writes the package alongside the authored resources.','The maintained journey script retains its original17 explicit-any lint diagnostics with no new current-file diagnostics; new probe scripts are checked separately.'],
},null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',ordinaryCases:4,rustCases:Object.values(required).flat().length}));
