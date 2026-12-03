import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdtempSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression(),path=process.argv[2]!;
const ordinary=JSON.parse(readFileSync(path,'utf8'));
assert.equal(ordinary.status,'PASS');assert.deepEqual(ordinary.changedInputs,[]);
assert.deepEqual(ordinary.cases.map((c:{id:string})=>c.id),['empty-2d','empty-3d','empty'].flatMap(p=>[p+'-ordinary-queries-propagation-rebuild-static-work',p+'-ordinary-no-history-worker-and-player']));
for(const c of ordinary.cases){assert.equal(c.status,'PASS');if(c.id.endsWith('static-work')){assert.equal(c.details.objects,512);assert.equal(c.details.staticTicks,64);assert.equal(c.details.transformRecomputations,0);assert.equal(c.details.indexMaintenance,0);assert.equal(c.details.rebuildMatches,true);assert(c.details.queryCalls>=128)}else{assert.equal(c.details.workerTicks,4);assert.equal(c.details.playerTicks,3);assert.equal(c.details.defaultStaticTicks,64);assert.equal(c.details.fullWorldSnapshotIncrease,0)}}
for(const [p,h] of Object.entries({...ordinary.hashes,...ordinary.artifactHashes}))assert.equal(hashFile(p),h,p);
assert.equal(ordinary.rust,rust.report);
const required=[
 'native_transform2d_affine_incremental_reparent_and_delete',
 'component_enabled_transform_recomputes_only_affected_subtree',
 'native_transform2d_incremental_matches_independent_matrix_reference',
 'native_transform2d_deep_chain_and_nonfinite_reject_atomically',
 'native_transform3d_incremental_reference_static_reparent_disable_delete',
 'native_transform3d_failure_publishes_neither_dimension',
 'committed_spatial_hierarchy_matches_corners_and_rebuild',
 'committed_spatial_filters_shape_changes_delete_and_close',
 'rejected_spatial_commit_rolls_back_all_derived_state',
 'native_spatial3d_affine_corners_incremental_and_rebuild',
 'native_spatial3d_layers_bounds_enable_flags_and_deletion',
 'native_spatial3d_failed_changes_leave_index_and_transform_unchanged',
 'mixed_indexes_isolate_dimensions_and_reuse_unchanged_data',
 'mixed_failure_never_publishes_either_index_and_destroy_removes_both',
 'seeded_mutations_match_linear_oracle',
 'supplied_hierarchy_changes_match_rebuild',
 'monotonic_tree_is_bounded_and_prunes',
 'capacity_rejection_is_atomic_and_storage_is_reused',
 'spatial_work_saturates_explicitly_and_keeps_maxima_and_dimensions_separate',
];
for(const name of required){const matches=rust.runs[0].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name)}
const baseline='artifacts/engine-product/N03/spatial-propagation-11ojrL/result.json',snapshot='artifacts/engine-product/N03/spatial-propagation-11ojrL/check-spatial-propagation.ts';
const before=JSON.parse(readFileSync(baseline,'utf8'));assert.equal(before.status,'FAIL');assert(before.cases.every((c:{status:string;error:string})=>c.status==='FAIL'&&c.error.includes('Expected 1..8 bounded input frames')));assert.equal(hashFile(snapshot),before.hashes[resolve('scripts/engine-product/check-spatial-propagation.ts')]);
const sources=[import.meta.filename,path,baseline,snapshot,'docs/development/contracts/N03-SPATIAL-PROPAGATION.md',rust.report];
const out=mkdtempSync('artifacts/engine-product/N03/spatial-acceptance-');
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-spatial-propagation-acceptance/1',task:'N03-02',status:'PASS',acceptedCriteria:['N03-02-A1','N03-02-A2','N03-02-A3'],ordinary:path,rustReport:rust.report,requiredRustCases:required,
 hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(sources.map(p=>[p,hashFile(p)]))},failures:[],skips:[],changedInputs:[],ignoredUnaccepted:rust.ignored.length,
 scope:{objectsPerProject:512,manifests:['game-project/6','game-project/7','game-project/8'],sdk:'game-sdk/2',steadyTicksPerPath:64,ordinaryPaths:['NativeProjectSession','StudioCommandRegistry/Worker','Player --verify'],reference:'new-process checkpoint rebuild plus independent geometric and linear Rust oracles'},
 limitations:['This gate accepts transform/spatial correctness and static work counts; no wall-time/frame/input-latency qualification.','Explicit initialization, checkpoint capture and restore may do full maintenance. Ordinary no-history steady Tick adds no full-world snapshots.','Player verification executes gameplay without a visible window; no GPU/physical-display claim.','The preserved initial failure is a probe attempting 64 frames in a single 8-frame-bounded call; the final gate keeps 64 Ticks in eight legal batches. No engine limit or assertion was relaxed.','Original 131 ignored device cases remain unaccepted.'],
},null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',ordinaryCases:6,rustCases:required.length}));
