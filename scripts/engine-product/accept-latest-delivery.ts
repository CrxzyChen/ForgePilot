import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';

const rust=verifiedRustRegression();
const inputs=JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Record<string,string>;
assert.deepEqual(Object.keys(inputs).sort(),['presentation','react','window']);
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
const receipts=Object.fromEntries(Object.entries(inputs).map(([name,path])=>{
  const r=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(r.status,'PASS',name);
  for(const field of ['changed','changedInputs','failures','skips'])if(r[field])assert.deepEqual(r[field],[],name+field);
  for(const [p,h] of Object.entries({...r.hashes,...r.fixtureHashes}))assert.equal(hash(p),h,p);
  return [name,r];
}));
assert.deepEqual(receipts.presentation.cases.map((c:{name:string})=>c.name),[
  '600-commits-one-latest-presentation-reliable-stream-intact',
  'lifecycle-boundary-immediate-and-cancelled-callback-cannot-overwrite',
  'paused-failed-stopped-immediate-even-without-raf',
  'last-unsubscribe-releases-old-state-remount-reads-current',
  'same-sequence-command-new-content-and-stale-command-order']);
assert(receipts.presentation.cases.every((c:{status:string})=>c.status==='PASS'));
assert.deepEqual(receipts.react.probe.cases,[
  'controlled-raf-64-reliable-commits-one-react-presentation',
  'immediate-lifecycle-and-cancelled-callback','unmount-release','default-native-raf-latest-state']);
assert.equal(receipts.react.probe.reliable,66);assert.equal(receipts.react.probe.coalesced,63);
assert.equal(receipts.window.checks.length,6);
assert(receipts.window.checks.includes('ordinary-window-host-delivery-byte-reservation-and-cancel-release'));
const required=[
  'shared_presentation_preserves_old_frame_across_actual_ticks_and_parts_replacement',
  'late_pose_failure_retains_whole_previous_owned_packet',
  'paused_window_drains_coalesced_commits_without_new_worker_notification',
  'independent_host_commits_without_consumer_and_preserves_input_order',
  'full_consumer_queue_is_bounded_overloads_and_cancel_has_reserved_terminal',
  'player_delivery_production_byte_pressure_stops_host_and_preserves_fifo_on_close',
  'player_delivery_paused_consumer_expires_without_polling_or_losing_commit',
  'independent_host_save_load_keeps_order_and_requires_restore_consumption',
  'player_projection_refresh_preserves_audio2_revision_chain_on_ordinary_host',
];
for(const name of required){const matches=rust.runs[1].cases.filter((c:{name:string})=>c.name.endsWith('::'+name));assert.equal(matches.length,1,name);assert.equal(matches[0].status,'ok',name);}
const own=[import.meta.filename,'docs/development/contracts/N02-LATEST-PRESENTATION.md','docs/development/contracts/N02-PLAYER-CONSUMER-WAKE.md','docs/development/contracts/N02-PLAYER-SHARED-PRESENTATION.md'];
const out=mkdtempSync(resolve('artifacts/engine-product/N02/latest-delivery-acceptance-'));
const report={identity:'engine-latest-delivery-acceptance/1',task:'N02-02',criterion:'N02-02-A2',status:'PASS',acceptedTask:false,
  rustReport:rust.report,requiredRustCases:required,receipts:inputs,receiptHashes:Object.fromEntries(Object.values(inputs).map(p=>[p,hash(p)])),
  hashes:{...rust.hashes,...rust.binaries,...Object.fromEntries(own.map(p=>[p,hash(p)]))},
  qualification:'NOT_RUN',limitations:[
    'This receipt accepts only A2. A1 channel bounds and A3 old-generation isolation require separate evidence.',
    'Winit capacity case uses six actual Tick commits plus one real save receipt at the normal seven-delivery limit; no visible GPU window in that case.',
    'Separate ordinary window regression retains 512 objects/16 systems. Posted input is not physical input latency.',
    'Audio revision admission is not downstream one-shot sound or physical-device qualification; N02-03 remains separate.',
    'Original ignored Rust cases are not accepted. No historical task counts imported.']};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({status:report.status,criterion:report.criterion,report:relative(process.cwd(),path).replaceAll('\\','/')}));
