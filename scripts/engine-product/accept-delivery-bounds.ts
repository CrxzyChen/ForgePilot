import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
const rust=verifiedRustRegression();
const inputs=JSON.parse(readFileSync(process.argv[2]!,'utf8')) as Record<string,string>;
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.deepEqual(Object.keys(inputs).sort(),['bridge','electron','gpu','gui','owner','port','window']);
const receipts=Object.fromEntries(Object.entries(inputs).map(([name,path])=>{
  const r=JSON.parse(readFileSync(path,'utf8'));assert.equal(r.status,'PASS',name);
  for(const field of ['failures','skips','changedInputs','changed'])if(r[field])assert.deepEqual(r[field],[],name+field);
  for(const [p,h] of Object.entries({...r.hashes,...r.artifactHashes,...r.fixtureHashes}))assert.equal(hash(p),h,p);
  if(r.cases)assert(r.cases.every((c:{status:string})=>c.status==='PASS'));
  return[name,r];
}));
assert.equal(receipts.port.cases.length,9);assert.equal(receipts.owner.cases.length,4);
assert.equal(receipts.electron.cases.length,2);assert.equal(receipts.gui.cases.length,1);
assert.equal(receipts.gpu.cases.length,3);assert.equal(receipts.window.checks.length,6);
assert.deepEqual(receipts.bridge.cases.map((c:{id:string})=>c.id),[
  'one-operation-per-owner-stop-and-status-independent-no-queue',
  'failure-release-workspace-and-byte-admission-preserved',
  'real-75-second-timeout-retains-slot-until-underlying-completion']);
const required=[
  'player_delivery_owned_charge_matches_original_for_real_worker_frames',
  'player_delivery_shared_charge_covers_expansion_and_preserves_frozen_header',
  'shared_part_charge_preserves_capacity_and_nested_depth_rejections',
  'late_pose_failure_retains_whole_previous_owned_packet',
  'player_delivery_budget_reports_bounded_reservation_before_dispatch',
  'player_delivery_paused_consumer_expires_without_polling_or_losing_commit',
  'player_delivery_rejected_output_keeps_real_tick_input_applied_and_requires_reopen',
  'player_delivery_input_action_bytes_reject_before_queue_ownership',
  'player_delivery_charge_counts_reserved_value_capacity_and_exact_boundary',
  'player_delivery_reservation_prevents_overcommit_and_keeps_terminal_space',
  'player_delivery_error_bound_preserves_large_commit_receipt',
  'player_delivery_production_byte_pressure_stops_host_and_preserves_fifo_on_close',
  'player_projection_bounds_apply_failure_retains_unapplied_tail_for_terminal_record',
  'player_projection_bounds_real_buffer_reports_charge_and_releases_on_success',
  'player_projection_bounds_late_response_rejects_before_mutation_and_keeps_applied_input',
  'player_projection_bounds_production_bytes_reject_before_count_and_keep_terminal_stream',
  'player_projection_bounds_exact_deadline_latches_and_late_response_cannot_revive',
  'player_projection_bounds_rejected_persistence_preserves_result_without_payload_copy',
  'player_gpu_candidate_exact_age_and_existing_earlier_wake',
  'player_gpu_candidate_deadline_wakes_quiet_winit_without_visible_window',
];
for(const name of required){const cases=rust.runs[1].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(cases.length,1,name);assert.equal(cases[0].status,'ok',name);}
const own=[import.meta.filename,'docs/development/contracts/N02-DIAGNOSTIC-BRIDGE-BOUNDS.md','docs/development/contracts/N02-PLAYER-OWNED-DELIVERY-CHARGE.md','docs/development/contracts/N02-PLAYER-SHARED-PRESENTATION.md'];
const report={identity:'engine-delivery-bounds-acceptance/1',task:'N02-02',criterion:'N02-02-A1',status:'PASS',acceptedTask:false,
  rustReport:rust.report,requiredRustCases:required,receipts:inputs,receiptHashes:Object.fromEntries(Object.values(inputs).map(p=>[p,hash(p)])),
  hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(own.map(p=>[p,hash(p)]))},
  qualification:'NOT_RUN',limitations:[
    'A1 covers declared transport, recovery and candidate logical ownership budgets; not process RSS/private commit or driver physical allocation qualification.',
    'Bridge uses actual 75-second timeout with controlled blocked service, plus separate ordinary Electron/preload/registry/Player regression.',
    'A3 candidate old-generation isolation requires separate evidence. N02-03 downstream reliable audio/events are separate.',
    'Original ignored device cases remain unaccepted.']};
const out=mkdtempSync(resolve('artifacts/engine-product/N02/delivery-bounds-acceptance-'));const path=join(out,'result.json');writeFileSync(path,JSON.stringify(report,null,2));
console.log(JSON.stringify({status:'PASS',criterion:report.criterion,report:relative(process.cwd(),path).replaceAll('\\','/')}));
