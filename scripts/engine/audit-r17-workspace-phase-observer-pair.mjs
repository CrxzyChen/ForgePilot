import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream,mkdtempSync,readdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {createInterface} from 'node:readline';

assert.equal(process.argv.length,3);const matrixPath=resolve(process.argv[2]);
const read=p=>JSON.parse(readFileSync(p,'utf8')),sha=b=>createHash('sha256').update(b).digest('hex');
const bindings=new Map();
function bind(p,expected){p=resolve(p);let h=bindings.get(p);if(!h){h=sha(readFileSync(p));bindings.set(p,h);}if(expected)assert.equal(h,expected,p);return h;}
const sourceAssertionProof=[];for(const [before,after,start,end]of [
 ['scripts/engine/measure-r17-human-authoring-tail.mjs','scripts/engine/measure-r17-workspace-phase-observer-pair.mjs',"  for(const phase of ['warm','measured']){",'  const after=referenceMachine();'],
 ['scripts/engine/audit-r17-human-authoring-tail.mjs',process.argv[1],'function expectedOperation(','function deriveGroups(']
]){bind(before);bind(after);const a=readFileSync(before,'utf8'),b=readFileSync(after,'utf8');const left=a.slice(a.lastIndexOf(start),a.lastIndexOf(end)),right=b.slice(b.lastIndexOf(start),b.lastIndexOf(end));assert(left.length>1000);assert.equal(left,right);sourceAssertionProof.push({before,after,blockSha256:sha(left),unchanged:true});}
const profilePath='docs/testing/R17-WORKSPACE-PHASE-OBSERVER-PAIR-v1.json',profile=read(profilePath),matrix=read(matrixPath);bind(matrixPath);bind(profilePath);bind(process.argv[1]);
assert.equal(matrix.identity,profile.identity);assert.equal(matrix.status,'PASS_EIGHTEEN_SELECTED_OBSERVER_CELLS');assert.deepEqual(matrix.notRun,[]);assert.deepEqual(matrix.changedInputs,[]);
for(const[p,h]of Object.entries(matrix.bindings))bind(p,h);
const fixture=read(profile.fixture);bind(profile.fixture);
const protectedHashes={
 'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e',
 'docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd',
 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669',
 'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65',
};for(const[p,h]of Object.entries(protectedHashes))bind(p,h);
const scenePath='scenes/main.game.json',navPath='assets/navigation/neutral.nav.json';
const sequence=[];
for(const phase of ['warm','measured']){
 let completed=0,batch=0;const count=phase==='warm'?8:100;
 while(completed<count){batch++;const stack=[];
  for(let cycle=0;cycle<3&&completed<count;cycle++,completed++)for(let slot=0;slot<8;slot++){
   const label={phase,batch,cycle,ordinal:completed,slot};sequence.push({...label,kind:'query'},{...label,kind:'forward'});stack.push(label);
  }
  sequence.push(...stack.toReversed().map(l=>({...l,kind:'undo'})));
 }
}
assert.equal(sequence.length,2592);
function labelKey(r){return `${r.phase}/${r.ordinal}/${r.slot}`;}
function checkOrder(row,index){for(const[k,v]of Object.entries(sequence[index]))assert.equal(row[k],v,`sequence${index}/${k}`);}
function checkReturn(row,sample,previousEnd){
 assert.equal(row.status,'RETURNED');assert(!row.error);assert(Number.isFinite(row.startedAt)&&Number.isFinite(row.receivedAt)&&Number.isFinite(row.ms));
 assert(row.startedAt>=previousEnd&&row.receivedAt>=row.startedAt);assert.equal(row.ms,row.receivedAt-row.startedAt);
 const serialized=JSON.stringify(row.result);assert.equal(row.returnSha256,sha(serialized));assert.equal(row.returnBytes,Buffer.byteLength(serialized));const{result,...metadata}=row;assert.deepEqual(metadata,sample);
 if(row.kind==='query'){assert.equal(row.command,'readText');assert.deepEqual(row.input,{path:scenePath});}
 else{assert.equal(result.command,row.command);assert.equal(result.changed,true);}
}

function checkCost(row,mode){
 if(mode==='off'||row.kind==='query'){assert.equal(row.cost,null);return;}
 const c=row.cost;assert(c);assert.equal(c.format,'workspace-command-cost/1');assert.equal(c.command,row.command);assert.equal(c.state,'SUCCEEDED');assert.equal(c.complete,true);assert.equal(c.droppedRecords,0);assert.equal(c.maxRecords,128);assert.equal(c.maxReturnedBytes,65536);assert.equal(c.timing,'inclusive-monotonic-wall-time-not-additive');assert(c.records.length>1&&c.records.length<=128);assert(Buffer.byteLength(JSON.stringify(c))<=65536);
 for(const [i,r]of c.records.entries()){assert.equal(r.id,i);assert.equal(r.status,'SUCCEEDED');assert(Number.isFinite(r.startMs)&&Number.isFinite(r.endMs)&&Number.isFinite(r.durationMs));assert(r.startMs>=0&&r.endMs>=r.startMs);assert.equal(r.durationMs,r.endMs-r.startMs);if(i===0){assert.equal(r.phase,'command');assert.equal(r.parentId,null);assert.equal(r.startMs,0);assert(r.durationMs<=row.ms);}else{assert(Number.isInteger(r.parentId)&&r.parentId>=0&&r.parentId<i);const p=c.records[r.parentId];assert(r.startMs>=p.startMs&&r.endMs<=p.endMs);}}
 if(row.kind==='undo')for(const p of ['transaction-owner','lock-acquire-wait','lock-release-wait','history-reload','pending-recovery','history-conflict-check','morph-reference-check','pending-prepared','source-apply','pending-applied','history-cursor-save','pending-retire','registry-snapshot'])assert(c.records.some(r=>r.phase===p),p);
}

function checkLaunch(cell,pre,index,previous,seenRoots){
 assert(Number.isInteger(pre.pid)&&pre.pid>0);assert(!seenRoots.has(pre.root));assert.equal(cell.exitCode,0);
 if(index){assert.equal(pre.pid,cell.pid);assert(Number.isFinite(cell.startUnix)&&Number.isFinite(cell.endUnix)&&cell.startUnix<cell.endUnix);if(index>1)assert(cell.startUnix>=previous.endUnix);assert.deepEqual(cell.command,['node',resolve('scripts/engine/measure-r17-workspace-phase-observer-pair.mjs'),cell.preset,String(cell.repetition),cell.mode]);}
 else assert.equal(cell.collection,'FIRST_FROZEN_CELL_ALREADY_EXECUTED_ONCE');
}

function expectedOperation(preset,cycle,slot,navText){
 const dim=preset==='2d'?2:3,vector=v=>dim===2?{x:v,y:v}:{x:v,y:v,z:v};
 const update=(objectId,componentId,data)=>({command:'scene.component.update',input:{scene:scenePath,objectId,componentId,data}});
 if(slot===0)return{command:'prefab.create',input:{scene:scenePath,objectId:'fixture:root',name:'Neutral',path:`prefabs/neutral-cycle-${cycle+1}.prefab.json`}};
 if(slot===1)return update('fixture:root','fixture:transform',{position:vector(cycle+1)});
 if(slot===2)return update('fixture:body','fixture:rigidbody',{velocity:vector([.25,.5,.75][cycle])});
 if(slot===3){if(dim===2)return update('fixture:paint','fixture:shape',{size:vector([10,12,14][cycle])});const nav=JSON.parse(navText);nav.agents[0].speed=cycle+1;return{command:'project.file.write',input:{path:navPath,baseHash:sha(navText),content:JSON.stringify(nav,null,2)+'\n'}};}
 if(slot===4)return update('fixture:paint',dim===2?'fixture:shape':'fixture:material',{color:['#336699','#4d80b3','#6699cc'][cycle]});
 if(slot===5)return update('fixture:animation','fixture:clock',{speedNumerator:cycle+3,speedDenominator:4});
 if(slot===6)return update('fixture:ui','fixture:ui-state',{text:'Neutral '+(cycle+1)});
 assert.equal(slot,7);return update('fixture:audio','fixture:audio-bus',{volume:[.75,.5,.25][cycle]});
}
function checkTransition(t,preset,state,texts){
 const op=expectedOperation(preset,t.cycle,t.slot,texts[navPath]);assert.equal(t.command,op.command);assert.deepEqual(t.input,op.input);
 const target=op.command==='scene.component.update'?scenePath:op.input.path;assert.equal(t.target,target);assert.deepEqual(t.before,state);
 assert.equal(t.beforeText,texts[target]??null);assert.equal(t.before[target]??null,t.beforeText===null?null:sha(t.beforeText));assert.equal(t.after[target],sha(t.afterText));
 const changed=[...new Set([...Object.keys(t.before),...Object.keys(t.after)])].filter(p=>t.before[p]!==t.after[p]);assert.deepEqual(changed,[target]);
 const scene=JSON.parse(texts[scenePath]);
 if(t.command==='scene.component.update'){
  const c=scene.objects.find(o=>o.id===op.input.objectId).components.find(c=>c.id===op.input.componentId);c.data={...c.data,...op.input.data};assert.deepEqual(JSON.parse(t.afterText),scene);
 }else if(t.command==='project.file.write')assert.equal(t.afterText,op.input.content);
 else assert.deepEqual(JSON.parse(t.afterText),{schemaVersion:'2.0.0-alpha.1',id:scene.id.split(':')[0]+':prefab/neutral',name:'Neutral',objects:[scene.objects.find(o=>o.id==='fixture:root')],rootObjectIds:['fixture:root']});
}
function checkUndo(state,t){assert.deepEqual(state,t.after);return t.before;}
function deriveGroups(samples,preset,repetition,mode){return ['warm','measured'].flatMap(phase=>profile.slots.flatMap((slotName,slot)=>['query','forward','undo'].map(kind=>{
 const rows=samples.filter(r=>r.phase===phase&&r.slot===slot&&r.kind===kind),v=rows.map(r=>r.ms).sort((a,b)=>a-b),n=v.length;assert.equal(n,phase==='warm'?8:100);assert(rows.every(r=>r.status==='RETURNED'));const p95=v[Math.ceil(n*.95)-1];
 return{preset,repetition,mode,entry:profile.entry,phase,slot,slotName,kind,n,p50:v[Math.ceil(n*.5)-1],p95,max:v.at(-1),exceedances:v.filter(x=>x>1000).length,completeReturns:n,targetMs:1000,timingStatus:p95<=1000?'WITHIN_TARGET':'EXCEEDS_TARGET'};
})));}
const phaseRows=[],slowRows=[],largestObserved=[],processInstances=[];const roots=new Set();let costControl,launchControl;
const cells=[],pids=new Set(),controls=[];let hardwareId,controlData;
assert.equal(matrix.cells.length,18);
const schedule=profile.repetitions.flatMap(repetition=>profile.presets.flatMap(preset=>(repetition===2?['on','off']:['off','on']).map(mode=>({preset,repetition,mode}))));
for(const[index,cell]of matrix.cells.entries()){
 assert.equal(cell.mode,schedule[index].mode);assert.equal(cell.preset,schedule[index].preset);assert.equal(cell.repetition,schedule[index].repetition);assert.equal(cell.status,'PASS');assert.equal(cell.exitCode,0);bind(cell.gate,cell.gateSha256);
 const gate=read(cell.gate);assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,1);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);assert.deepEqual(gate.changedInputs,[]);assert.equal(gate.cases[0].id,`${cell.preset}/repetition-${cell.repetition}/${cell.mode}`);
 for(const[p,h]of Object.entries({...gate.hashes,...gate.artifactHashes}))bind(p,h);if(cell.stdout)bind(cell.stdout);if(cell.stderr)bind(cell.stderr);
 const raw=resolve(cell.raw),pre=read(join(raw,'preactor.json')),data=read(join(raw,'samples.json')),seed=fixture.presets.find(s=>s.preset===cell.preset);
 assert.equal(pre.mode,cell.mode);assert.equal(pre.preset,cell.preset);assert.equal(pre.repetition,cell.repetition);assert.equal(pre.entry,profile.entry);assert.deepEqual(pre.original,seed.sourceHashes);
 for(const[p,h]of Object.entries(pre.hashes))assert.equal(bind(p,h),gate.hashes[p]);
 checkLaunch(cell,pre,index,matrix.cells[index-1],roots);roots.add(pre.root);pids.add(pre.pid);processInstances.push({index,pid:pre.pid,raw:cell.raw,startUnix:cell.startUnix??null,endUnix:cell.endUnix??null,exitCode:cell.exitCode,identityScope:index?'Runner Popen instance followed by wait result; Unix bounds are launch/wait observation times, not OS birth timestamps.':'First standalone Node invocation: terminal exec session67571/chunkc678b0 exit0, followed by runner admission of this immutable gate; OS birth timestamp not captured.'});if(index===1)launchControl={cell:structuredClone(cell),pre:structuredClone(pre)};
 hardwareId??=pre.hardware.id;assert.equal(pre.hardware.id,hardwareId);assert.equal(sha(JSON.stringify(pre.hardware.details)),hardwareId);
 const afterHardware=read(join(raw,'hardware-after.json'));assert.equal(afterHardware.id,hardwareId);assert.equal(sha(JSON.stringify(afterHardware.details)),hardwareId);
 const texts={[scenePath]:readFileSync(join(seed.root,scenePath),'utf8'),[navPath]:readFileSync(join(seed.root,navPath),'utf8')};let state=pre.original;
 assert.equal(data.samples.length,2592);assert.equal(data.transitions.length,864);assert.equal(data.batches.length,37);
 let rowIndex=0,forwardIndex=0,previousEnd=-Infinity;const active=new Map(),batchChecks=[];
 const stream=createInterface({input:createReadStream(join(raw,'returns.jsonl'),{encoding:'utf8'}),crlfDelay:Infinity});
 for await(const line of stream){
  const row=JSON.parse(line);assert(rowIndex<sequence.length);checkOrder(row,rowIndex);checkReturn(row,data.samples[rowIndex],previousEnd);checkCost(row,cell.mode);previousEnd=row.receivedAt;
  if(row.kind==='query'){assert.equal(row.result.path,scenePath);assert.equal(row.result.source,texts[scenePath]);assert.equal(row.result.hash,state[scenePath]);}
  else if(row.kind==='forward'){
   const t=data.transitions[forwardIndex++];for(const k of ['phase','batch','cycle','ordinal','slot','command','input'])assert.deepEqual(t[k],row[k]);checkTransition(t,cell.preset,state,texts);
   if(!controlData&&t.slot===1)controlData={transition:structuredClone(t),state:structuredClone(state),texts:structuredClone(texts),row:structuredClone(row),sample:structuredClone(data.samples[rowIndex]),rowIndex};
   state=t.after;texts[t.target]=t.afterText;assert(!active.has(labelKey(t)));active.set(labelKey(t),t);
  }else{
   assert.equal(row.command,'history.undo');assert.deepEqual(row.input,{});const t=active.get(labelKey(row));assert(t);state=checkUndo(state,t);if(t.beforeText===null)delete texts[t.target];else texts[t.target]=t.beforeText;active.delete(labelKey(row));
   if(!active.size){assert.deepEqual(state,pre.original);const count=data.transitions.filter(t=>t.phase===row.phase&&t.batch===row.batch).length;batchChecks.push({phase:row.phase,batch:row.batch,completed:Math.min(row.batch*3,row.phase==='warm'?8:100),forwardCount:count,undoCount:count,restored:state});}
  }
  if(row.cost){for(const record of row.cost.records)phaseRows.push({preset:cell.preset,repetition:cell.repetition,phase:row.phase,kind:row.kind,slot:row.slot,name:record.phase,ms:record.durationMs});phaseRows.push({preset:cell.preset,repetition:cell.repetition,phase:row.phase,kind:row.kind,slot:row.slot,name:'outer-minus-command-observation-envelope',ms:row.ms-row.cost.records[0].durationMs});costControl??=structuredClone(row);}if(row.phase==='measured'&&row.cost){largestObserved.push({preset:cell.preset,repetition:cell.repetition,mode:cell.mode,...row,result:undefined,source:{path:join(raw,'returns.jsonl'),line:rowIndex+1}});largestObserved.sort((a,b)=>b.ms-a.ms);largestObserved.length=Math.min(10,largestObserved.length);}if(row.phase==='measured'&&row.ms>1000)slowRows.push({preset:cell.preset,repetition:cell.repetition,mode:cell.mode,...row,result:undefined,source:{path:join(raw,'returns.jsonl'),line:rowIndex+1}});rowIndex++;
 }
 assert.equal(rowIndex,2592);assert.equal(forwardIndex,864);assert.equal(active.size,0);assert.deepEqual(state,pre.original);assert.deepEqual(batchChecks,data.batches);
 const finalFiles={};for(const e of readdirSync(pre.root,{recursive:true,withFileTypes:true})){
  if(!e.isFile())continue;const p=join(e.parentPath,e.name),local=relative(pre.root,p).replaceAll('\\','/');if(local.split('/').includes('.aigame'))continue;
  finalFiles[local]=bind(p);
 }assert.deepEqual(finalFiles,pre.original);
 assert.equal(statSync(join(raw,'returns.jsonl')).size,data.transcriptBytes);assert(data.transcriptBytes<=profile.limits.transcriptBytesPerCell);
 const groups=deriveGroups(data.samples,cell.preset,cell.repetition,cell.mode);assert.deepEqual(groups,data.groups);assert.deepEqual(groups,gate.cases[0].details.groups);assert.deepEqual(groups.filter(g=>g.phase==='measured'),cell.timingGroups);
 assert.deepEqual({forward:gate.cases[0].details.forward,undo:gate.cases[0].details.undo,queries:gate.cases[0].details.queries},{forward:864,undo:864,queries:864});
 cells.push({mode:cell.mode,preset:cell.preset,repetition:cell.repetition,pid:pre.pid,gate:cell.gate,groups:groups.filter(g=>g.phase==='measured'),forward:864,undo:864,queries:864,restoredBatches:37,transcriptBytes:data.transcriptBytes});
}
function reject(id,fn){let rejected=false;try{fn();}catch{rejected=true;}assert(rejected,'False evidence accepted: '+id);controls.push({id,status:'REJECTED'});}
function changedTransition(change){const c=structuredClone(controlData);change(c);checkTransition(c.transition,'2d',c.state,c.texts);}
reject('wrong-input-value',()=>changedTransition(c=>c.transition.input.data.position.x=99));
reject('extra-component-mutation',()=>changedTransition(c=>{const v=JSON.parse(c.transition.afterText);v.objects[1].name='mutated';c.transition.afterText=JSON.stringify(v,null,2)+'\n';c.transition.after[c.transition.target]=sha(c.transition.afterText);}));
reject('unexpected-source-path',()=>changedTransition(c=>c.transition.after['unrelated.txt']='0'.repeat(64)));
reject('corrupt-before-bytes',()=>changedTransition(c=>c.transition.beforeText+=' '));
reject('corrupt-after-hash',()=>changedTransition(c=>c.transition.after[c.transition.target]='0'.repeat(64)));
reject('wrong-fixed-slot',()=>changedTransition(c=>c.transition.slot=7));
reject('wrong-phase-order',()=>checkOrder({...controlData.row,phase:'measured'},controlData.rowIndex));
reject('missing-slot-count',()=>deriveGroups([],'2d',1));
reject('wrong-full-return-hash',()=>checkReturn({...controlData.row,returnSha256:'0'.repeat(64)},controlData.sample,-Infinity));
reject('invalid-clock',()=>checkReturn({...controlData.row,ms:NaN},controlData.sample,-Infinity));
reject('undo-from-stale-source',()=>checkUndo({...controlData.transition.after,[scenePath]:'0'.repeat(64)},controlData.transition));
reject('wrong-command-return',()=>{const c=structuredClone(controlData);c.row.result.changed=false;const json=JSON.stringify(c.row.result);c.row.returnSha256=sha(json);c.row.returnBytes=Buffer.byteLength(json);const{result:_result,...metadata}=c.row;checkReturn(c.row,metadata,-Infinity);});
const groups=cells.flatMap(c=>c.groups);assert.deepEqual(groups,matrix.timingGroups);assert.equal(groups.length,432);const editGroups=groups.filter(g=>g.kind!=='query');assert.equal(editGroups.length,288);
const exceeding=groups.filter(g=>g.timingStatus!=='WITHIN_TARGET');assert.deepEqual(exceeding,matrix.exceedingGroups);
for(const[p,h]of Object.entries(protectedHashes))assert.equal(sha(readFileSync(p)),h,p);
const pairResults=[];for(const off of groups.filter(g=>g.mode==='off')){const on=groups.find(g=>g.mode==='on'&&g.preset===off.preset&&g.repetition===off.repetition&&g.slot===off.slot&&g.kind===off.kind);assert(on);pairResults.push({preset:off.preset,repetition:off.repetition,slot:off.slot,kind:off.kind,offP95Ms:off.p95,onP95Ms:on.p95,p95DeltaMs:on.p95-off.p95,p95Ratio:on.p95/off.p95,p50DeltaMs:on.p50-off.p50});}
const phaseBuckets=new Map();for(const r of phaseRows.filter(r=>r.phase==='measured')){const key=JSON.stringify([r.preset,r.repetition,r.kind,r.slot,r.name]);if(!phaseBuckets.has(key))phaseBuckets.set(key,[]);phaseBuckets.get(key).push(r.ms);}const phaseGroups=[];for(const [key,values]of phaseBuckets){const[preset,repetition,kind,slot,name]=JSON.parse(key);values.sort((a,b)=>a-b);phaseGroups.push({preset,repetition,kind,slot,name,n:values.length,p50:values[Math.ceil(values.length*.5)-1],p95:values[Math.ceil(values.length*.95)-1],max:values.at(-1)});}
for(const [id,mutate] of [['missing-cost',r=>r.cost=null],['wrong-parent',r=>r.cost.records[1].parentId=1],['wrong-duration',r=>r.cost.records[0].durationMs+=1],['false-complete',r=>r.cost.droppedRecords=1],['cost-outside-command',r=>r.ms=0]])reject(id,()=>{const r=structuredClone(costControl);mutate(r);checkCost(r,'on');});reject('unexpected-off-cost',()=>checkCost(costControl,'off'));
reject('nonzero-launch-exit',()=>checkLaunch({...launchControl.cell,exitCode:1},launchControl.pre,1,null,new Set()));reject('invalid-launch-interval',()=>checkLaunch({...launchControl.cell,startUnix:NaN},launchControl.pre,1,null,new Set()));reject('reused-project-instance',()=>checkLaunch(launchControl.cell,launchControl.pre,1,null,new Set([launchControl.pre.root])));
const result={processInstances,distinctPids:pids.size,pidReuseCount:processInstances.length-pids.size,sourceAssertionProof,pairResults,phaseGroups,slowRows,largestObserved,identity:'r17-workspace-phase-observer-pair-audit/1',status:exceeding.length?'FUNCTIONAL_COMPLETE_TIMING_EXCEEDS':'PASS_SELECTED_OBSERVER_PAIR',
 matrix:{path:matrixPath,sha256:bind(matrixPath)},cells,hardwareId,independentParents:processInstances.length,forward:15552,undo:15552,queries:15552,completeReturns:46656,
 measuredEditGroups:288,measuredQueryGroups:144,restoredBatches:666,exceedingGroups:exceeding,controls,hashes:Object.fromEntries(bindings),protected:protectedHashes,
 qualification:'NOT_RUN',formalAdmission:false,scope:'Observer on/off descriptive comparison; no causal or statistical equivalence claim. Outer-minus-command envelope includes collector construction/settlement/snapshot and caller bookkeeping, not instrumentation inside the command. Actual source human registry; independent reconstruction of all8 fixed operation slots, complete returned wrappers, captured forward source transitions and expected undo chain. No pooled slot latency.',
 sourceWitnessScope:'Each actual undo is checked against OS-read full source hashes by the bound actor before it proceeds. Offline audit independently checks captured forward maps/text and666 actual batch restoration maps; it does not have a separately persisted OS source map after every individual undo.',limits:profile.remaining};
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-workspace-phase-observer-pair/audit-')),path=join(out,'record.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({path,sha256:sha(readFileSync(path)),status:result.status,parents:18,completeReturns:46656,measuredEditGroups:288,controls:controls.length,bindings:bindings.size,maxEditP95Ms:Math.max(...editGroups.map(g=>g.p95)),maxEditMs:Math.max(...editGroups.map(g=>g.max))}));
