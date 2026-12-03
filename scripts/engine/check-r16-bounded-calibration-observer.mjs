import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {compileFunction} from 'node:vm';
import ts from 'typescript';
import {boundCalibrationObserver} from './bounded-calibration-observer.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const baseline=process.argv.includes('--baseline');
const contractPath='docs/testing/R16-BOUNDED-CALIBRATION-OBSERVER-v1.json',contract=readJson(contractPath);
const receipt=readJson(contract.sourceReceipt),inputs=[process.argv[1],contractPath,contract.sourceReceipt,
 'scripts/engine/bounded-calibration-observer.ts','scripts/engine/bounded-lifecycle-observer.ts','scripts/engine/evidence.ts'];
const base=resolve('artifacts/engine-functional/r16-bounded-calibration-observer');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'verified-')),artifacts=[];
const sources={};
for(const arm of ['active','idle']){
 const path=contract[arm+'Source'],row=receipt.arms.find(r=>r.arm===arm),gate=readJson(row.gate);
 assert.equal(hashFile(row.gate),receipt.artifactHashes[row.gate]);
 assert.equal(gate.status,'PASS');assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
 assert.equal(hashFile(path),gate.artifactHashes[resolve(path)]);
 sources[arm]={path,original:readFileSync(path,'utf8'),gate};inputs.push(path,row.gate);
}
const calls=source=>{const f=ts.createSourceFile('probe.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),a=[];
 const visit=n=>{if(ts.isCallExpression(n)&&/^assert(?:\.|$)/u.test(n.expression.getText(f)))a.push(n.getText(f));ts.forEachChild(n,visit);};visit(f);return a;};
function keeper(source,arm){
 const bounded=source.includes('cycles={length:0,frames:0,ticks:0};');
 const init=source.match(/cycles=(\[\]|\{length:0,frames:0,ticks:0\});/u)[0];
 const name=arm==='idle'&&!bounded?'row':'sample';
 const add=bounded?'cycles.length++;cycles.frames+=sample.completedFrames;cycles.ticks+=sample.committedTicks;':`cycles.push(${name});`;
 const observationInit=bounded?'let processObservationCount=0;let rootBirth;':'const processObservations=[];let rootBirth;';
 const observationAdd=bounded?'const observation=processObservationCount++,attempts=[];':'const observation=processObservations.length,attempts=[];processObservations.push({observation,label,attempts});';
 for(const fragment of [add,observationInit,observationAdd])assert(source.includes(fragment),fragment);
 return compileFunction(`const ${init}${observationInit}return{cycle(${name}){${add}},query(label,rows){${observationAdd}for(const row of rows)attempts.push(row);return observation;},stats(){return{cycles:cycles.length,frames:${bounded?'cycles.frames':'cycles.reduce((n,c)=>n+c.completedFrames,0)'},ticks:${bounded?'cycles.ticks':'cycles.reduce((n,c)=>n+c.committedTicks,0)'},retainedCycles:Array.isArray(cycles)?cycles.length:0,retainedQueries:typeof processObservations==='undefined'?0:processObservations.length}}}`)();
}
const cases=['active','idle'].map(arm=>({id:arm+'-actual-record-replay-zero-completed-payloads',run(){
 const {original,path,gate}=sources[arm],candidate=baseline?original:boundCalibrationObserver(original,arm).source;
 const prior=keeper(original,arm),current=keeper(candidate,arm),folder=dirname(resolve(path));
 const readBound=name=>{const p=join(folder,name);assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.push(p);return readJson(p);};
 // These immutable aggregates select the original stream; the keeper itself receives one query/cycle at a time.
 const rows=readBound('cycles.json'),observations=readBound('process-observations.json');
 assert.equal(rows.length,39);assert.equal(observations.length,79);
 for(const query of observations){assert.equal(prior.query(query.label,query.attempts),query.observation);assert.equal(current.query(query.label,query.attempts),query.observation);}
 for(const row of rows){prior.cycle(row);current.cycle(row);}
 const old=prior.stats(),now=current.stats();
 assert.deepEqual(now, {...old,retainedCycles:0,retainedQueries:0});
 return {cycles:now.cycles,frames:now.frames,ticks:now.ticks,retainedCompletedCyclesBefore:old.retainedCycles,
  retainedCompletedQueriesBefore:old.retainedQueries,retainedCompletedPayloadsAfter:0,scope:'Executable ownership statements; no RSS or reclamation timing claim.'};
}}));
if(!baseline)cases.push(
 {id:'full-probe-assertions-reversal-and-syntax',run(){
  const counts={};
  for(const arm of ['active','idle']){
   const original=sources[arm].original,{source,edits}=boundCalibrationObserver(original,arm);
   assert.deepEqual(calls(source),calls(original));let reversed=source;
   for(const {before,after}of [...edits].reverse()){
    assert.equal(reversed.split(after).length,2);reversed=reversed.replace(after,()=>before);
   }
   assert.equal(reversed,original);assert(!source.includes('processObservations'));assert(!source.includes('cycles.push('));
   const path=join(out,arm+'.mjs');writeFileSync(path,source);artifacts.push(path);
   const result=spawnSync(process.execPath,['--check',path],{encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.stderr);
   counts[arm]=calls(source).length;
  }return {preservedAssertCalls:counts};
 }},
 {id:'idle-query-retries-duration-and-failure-semantics',async run(){
  const original=sources.idle.original,candidate=boundCalibrationObserver(original,'idle').source;
  function fixture(source,sequence){
   const start=source.indexOf(source.includes('const processObservations=[];')?'const processObservations=[];':'let processObservationCount=0;');
   const end=source.indexOf('\nconst initialTree=await tree(',start);assert(start>=0&&end>start);
   let clock=0,index=0;const records=[];
   const context=compileFunction(source.slice(start,end)+
    `return {tree,duration(label){return ${source===original?"(()=>{const q=processObservations.find(o=>o.label===label);return q.attempts.at(-1).completedAt-q.attempts[0].startedAt;})()":'lastProcessObservationElapsedMs'};}};`,['assert','write','execFile','performance','setTimeout','process'])(
    assert,(name,value)=>records.push({name,value}),(_cmd,_args,_options,callback)=>{const row=sequence[index++];assert(row);clock+=row.ms;callback(row.error?Error('IO'):null,JSON.stringify({status:'MEASURED',version:'owned-process-tree/2',rootBirth:row.birth??'one'}),'');},
    {now:()=>clock},(callback,ms)=>{clock+=ms;callback();},{pid:123});
   return {context,records};
  }
  const sequence=[{ms:5,error:true},{ms:7},{ms:99},{ms:3,birth:'reused'}];
  const a=fixture(original,sequence),b=fixture(candidate,sequence);
  assert.deepEqual(await a.context.tree('before-close-0'),await b.context.tree('before-close-0'));
  const duration=b.context.duration('before-close-0');assert.equal(duration,32);
  assert.deepEqual(await a.context.tree('after-close-0'),await b.context.tree('after-close-0'));
  assert.equal(duration,a.context.duration('before-close-0'));assert.equal(b.context.duration('after-close-0'),99);
  for(const f of [a,b])await assert.rejects(f.context.tree('reused'),/reused/);
  assert.deepEqual(b.records,a.records);
  const exhausted=[{ms:1,error:true},{ms:2,error:true},{ms:3,error:true}];
  const x=fixture(original,exhausted),y=fixture(candidate,exhausted);
  for(const f of [x,y])await assert.rejects(f.context.tree('exhausted'),/OWNED_PROCESS_OBSERVATION_UNAVAILABLE:exhausted/);
  assert.deepEqual(y.records,x.records);
  return {originalAndCandidateAttempts:7,beforeCloseElapsedMs:duration,laterQueryElapsedMs:99,rawAttemptRecordsIdentical:true};
 }},
 {id:'ambiguous-and-unconverted-history-rejected',run(){
  const source=sources.idle.original;
  assert.throws(()=>boundCalibrationObserver(source+'\nvoid processObservations.length;','idle'));
  assert.throws(()=>boundCalibrationObserver(source.replace('cycles=[];','cycles = [];'),'idle'));
  assert.throws(()=>boundCalibrationObserver(source+'\ncycles.push(row);write(\'cycle-\'+cycle,row);','idle'));
 }}
);
// Bind stream files before gate hashing, rather than adding them during execution.
for(const {path,gate}of Object.values(sources))for(const name of ['cycles.json','process-observations.json']){
 const p=join(dirname(resolve(path)),name);assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.push(p);
}
await runEngineGate('R16',contract.identity,'bounded-calibration-observer'+(baseline?'-baseline':''),
 baseline?'BASELINE':'COLLECTOR_OWNERSHIP_NOT_MEMORY_QUALIFICATION',cases,[...new Set(inputs)],()=>artifacts);
