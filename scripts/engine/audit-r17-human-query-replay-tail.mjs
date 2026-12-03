import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const matrixPath=resolve(process.argv[2]);assert.equal(process.argv.length,3);
const read=p=>JSON.parse(readFileSync(p,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
const bindings=new Map();
function bind(p,expected){p=resolve(p);const previous=bindings.get(p);if(previous){if(expected)assert.equal(previous,expected,p);return previous;}const h=sha(readFileSync(p));if(expected)assert.equal(h,expected,p);bindings.set(p,h);return h;}
const matrix=read(matrixPath);bind(matrixPath);bind(process.argv[1]);
const profilePath=resolve('docs/testing/R17-HUMAN-QUERY-REPLAY-TAIL-v1.json'),profile=read(profilePath);bind(profilePath);
assert.equal(matrix.identity,profile.identity);assert.equal(matrix.status,'PASS_NINE_SELECTED_HUMAN_CELLS');assert.deepEqual(matrix.notRun,[]);assert.deepEqual(matrix.changedInputs,[]);
for(const[p,h]of Object.entries(matrix.bindings))bind(p,h);
const oracle=read(profile.oracle);bind(profile.oracle);
const oraclePath=Object.keys(oracle.artifactHashes).find(p=>p.endsWith('observations.json'));bind(oraclePath,oracle.artifactHashes[oraclePath]);const oracleRows=read(oraclePath);
const protectedPaths=['lib/roadmap.ts','docs/design/ENGINE-FUNCTIONAL-PLAN.json','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'];
const protectedHashes=Object.fromEntries(protectedPaths.map(p=>[p,bind(p)]));
assert.deepEqual(protectedHashes,{
 'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
 'docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
});
const sequence=[{phase:'cold',command:profile.commands[0],index:0},...['warm','measured'].flatMap(phase=>Array.from({length:phase==='warm'?8:100},(_,index)=>profile.commands.map(command=>({phase,command,index}))).flat())];

function checkCell(cell,data){
 const {preactor,rows,samples,bytes}=data;
 assert.equal(rows.length,325);assert.equal(samples.samples.length,325);assert.equal(preactor.preset,cell.preset);assert.equal(preactor.repetition,cell.repetition);assert.equal(preactor.entry,profile.entry);
 const expected=oracleRows.find(r=>r.preset===cell.preset&&r.first).first.hashes.map(h=>h.sha256);assert.deepEqual(preactor.expected,expected);
 const sessions=new Set();let descriptor,components,previousEnd=-Infinity,completeBytes=0;
 for(let i=0;i<rows.length;i++){
  const row=rows[i],sample=samples.samples[i],target=sequence[i];
  for(const key of ['phase','command','index'])assert.equal(row[key],target[key]);
  assert.equal(row.status,'RETURNED');assert(!row.error);assert(Number.isFinite(row.startedAt)&&Number.isFinite(row.receivedAt)&&Number.isFinite(row.ms));
  assert(row.startedAt>=previousEnd&&row.receivedAt>=row.startedAt);assert.equal(row.ms,row.receivedAt-row.startedAt);previousEnd=row.receivedAt;
  assert.equal(row.result.command,row.command);assert.equal(row.result.changed,false);
  const json=JSON.stringify(row.result);assert.equal(row.returnSha256,sha(json));assert.equal(row.returnBytes,Buffer.byteLength(json));completeBytes+=row.returnBytes;
  const {result,...actualSample}=row;assert.deepEqual(actualSample,sample);
  const value=result.data;
  if(row.command==='runtime.sdk.describe'){
   assert.equal(value.sdkVersion,'game-sdk/2');assert.equal(value.state,'selection-checked');assert.equal(value.qualification,'NOT_EVALUATED');descriptor??=value;assert.deepEqual(value,descriptor);
  }else if(row.command==='component.types'){
   assert(Array.isArray(value));for(const t of preactor.selectedTypes)assert(value.some(v=>v.type===t));components??=value;assert.deepEqual(value,components);
  }else{
   assert.equal(value.status,'completed');assert.equal(value.passed,true);assert.equal(value.comparison,'CHECKED');assert.equal(value.tick,24);assert.equal(value.fullHistoryRetained,0);
   assert.deepEqual(value.hashes.map(h=>h.sha256),expected);assert(value.hashes.every(h=>h.matched===true));assert.equal(typeof value.sessionId,'string');assert(!sessions.has(value.sessionId));sessions.add(value.sessionId);
  }
 }
 assert.equal(sessions.size,108);assert.deepEqual([...sessions],samples.distinctReplaySessions);assert.equal(samples.transcriptBytes,bytes);assert(bytes<=64*1024*1024);
 const groups=['warm','measured'].flatMap(phase=>profile.commands.map(command=>{
  const found=rows.filter(r=>r.phase===phase&&r.command===command),v=found.map(r=>r.ms).sort((a,b)=>a-b),n=v.length;
  assert.equal(n,phase==='warm'?8:100);const p95=v[Math.ceil(n*.95)-1];
  return {entry:profile.entry,preset:cell.preset,repetition:cell.repetition,phase,command,n,p50:v[Math.ceil(n*.5)-1],p95,max:v.at(-1),exceedances:v.filter(ms=>ms>1000).length,completed:n,targetMs:1000,timingStatus:p95<=1000?'WITHIN_TARGET':'EXCEEDS_TARGET'};
 }));
 assert.deepEqual(groups,samples.groups);assert.deepEqual(groups.filter(g=>g.phase==='measured'),cell.timingGroups);
 return {groups,sessions:[...sessions],completeBytes};
}
const schedule=profile.repetitions.flatMap(repetition=>profile.presets.map(preset=>({repetition,preset})));
assert.equal(matrix.cells.length,9);
const cells=[],allSessions=new Set(),pids=new Set(),controls=[];let firstData;
let hardwareId;
for(const[cellIndex,cell]of matrix.cells.entries()){
 assert.equal(cell.preset,schedule[cellIndex].preset);assert.equal(cell.repetition,schedule[cellIndex].repetition);assert.equal(cell.status,'PASS');assert.equal(cell.exitCode,0);
 bind(cell.gate,cell.gateSha256);const gate=read(cell.gate);assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);
 assert.equal(gate.cases[0].id,`${profile.entry}/${cell.preset}/repetition-${cell.repetition}`);assert.equal(gate.cases[0].status,'PASS');
 for(const[p,h]of Object.entries({...gate.hashes,...gate.artifactHashes}))bind(p,h);
 if(cell.stdout)bind(cell.stdout);if(cell.stderr)bind(cell.stderr);
 const raw=resolve(cell.raw),preactor=read(join(raw,'preactor.json')),samples=read(join(raw,'samples.json')),text=readFileSync(join(raw,'returns.jsonl'),'utf8');
 assert(text.endsWith('\n'));const rows=text.trimEnd().split('\n').map(s=>JSON.parse(s));
 const data={preactor,rows,samples,bytes:Buffer.byteLength(text)},checked=checkCell(cell,data);
 assert.deepEqual(gate.cases[0].details.groups,checked.groups);assert.equal(gate.cases[0].details.checkedTicks,2592);
 for(const[p,h]of Object.entries(preactor.hashes))assert.equal(bind(p,h),gate.hashes[p]);
 for(const[p,h]of Object.entries(preactor.before))bind(join(preactor.root,p),h);
 const afterHardware=read(join(raw,'hardware-after.json'));assert.equal(afterHardware.id,preactor.hardware.id);hardwareId??=preactor.hardware.id;assert.equal(preactor.hardware.id,hardwareId);
 assert(Number.isInteger(preactor.pid)&&preactor.pid>0);assert(!pids.has(preactor.pid));pids.add(preactor.pid);if(cellIndex)assert.equal(cell.pid,preactor.pid);
 for(const session of checked.sessions){assert(!allSessions.has(session));allSessions.add(session);}
 cells.push({preset:cell.preset,repetition:cell.repetition,pid:preactor.pid,gate:cell.gate,groups:checked.groups.filter(g=>g.phase==='measured'),returns:rows.length,transcriptBytes:data.bytes,completeReturnBytes:checked.completeBytes});
 if(!firstData)firstData=data;
}
function reject(id,mutate){const data=structuredClone(firstData);mutate(data);let rejected=false;try{checkCell(matrix.cells[0],data);}catch{rejected=true;}assert(rejected,`False evidence accepted: ${id}`);controls.push({id,status:'REJECTED'});}
reject('missing-complete-return',d=>d.rows.pop());
reject('changed-command',d=>d.rows[1].command='replay.run');
reject('changed-phase',d=>d.rows[1].phase='measured');
reject('nonfinite-time',d=>d.rows[1].ms=null);
reject('changed-return-byte-count',d=>d.rows[1].returnBytes++);
reject('changed-return-digest',d=>d.rows[1].returnSha256='0'.repeat(64));
reject('pooled-or-changed-p95',d=>d.samples.groups[3].p95=0);
reject('duplicate-session',d=>{const a=d.rows.filter(r=>r.command==='runtime.run_replay');a[1].result.data.sessionId=a[0].result.data.sessionId;const row=a[1],json=JSON.stringify(row.result);row.returnSha256=sha(json);row.returnBytes=Buffer.byteLength(json);const{result,...s}=row;d.samples.samples[d.rows.indexOf(row)]=s;});
reject('wrong-oracle',d=>d.preactor.expected[0]='0'.repeat(64));
reject('incomplete-transcript',d=>d.bytes--);
const groups=cells.flatMap(c=>c.groups);assert.deepEqual(groups,matrix.timingGroups);assert.equal(groups.length,27);assert.equal(allSessions.size,972);
for(const[p,h]of Object.entries(protectedHashes))assert.equal(sha(readFileSync(p)),h,p);
const exceeding=groups.filter(g=>g.timingStatus!=='WITHIN_TARGET');assert.deepEqual(exceeding,matrix.exceedingGroups);
const result={identity:'r17-human-query-replay-tail-audit/1',status:exceeding.length?'FUNCTIONAL_COMPLETE_TIMING_EXCEEDS':'PASS_SELECTED_HUMAN_QUERY_REPLAY_TAIL',matrix:{path:matrixPath,sha256:bind(matrixPath)},
 cells,hardwareId,independentParents:pids.size,completeReturns:2925,independentReplays:972,checkedTicks:23328,measuredGroups:27,exceedingGroups:exceeding,controls,
 hashes:Object.fromEntries(bindings),protected:protectedHashes,qualification:'NOT_RUN',formalAdmission:false,limits:profile.limitations,
 entryScope:'Actual shared human command registry under source Node; not GUI event delivery, bundled human execution or MCP transport. Full wrapper is timed, serialization and synchronous evidence writes are outside each request. Different timing endpoints and source epochs prevent a causal comparison with prior MCP matrices.'};
const base=resolve('artifacts/engine-functional/r17-human-query-replay-tail');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'audit-')),path=join(out,'record.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({path,sha256:sha(readFileSync(path)),status:result.status,parents:9,returns:2925,replays:972,groups:27,controls:controls.length,bindings:bindings.size,ranges:profile.commands.map(command=>{const g=groups.filter(v=>v.command===command);return{command,p95Min:Math.min(...g.map(v=>v.p95)),p95Max:Math.max(...g.map(v=>v.p95)),max:Math.max(...g.map(v=>v.max))};})}));
