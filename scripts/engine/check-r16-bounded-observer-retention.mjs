import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import ts from 'typescript';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {reconstructLifecycleRecords} from './lifecycle-record-writes.ts';
const mode=process.argv[2];assert(['baseline','bounded'].includes(mode));
const contractPath='docs/testing/R16-BOUNDED-OBSERVER-RETENTION-v1.json',contract=readJson(contractPath),gate=readJson(contract.sourceGate);
const original=readFileSync(contract.source,'utf8');assert.equal(hashFile(contract.source),gate.artifactHashes[resolve(contract.source)]);
const raw=dirname(resolve(contract.source)),cyclePath=join(raw,'cycles.json'),observationPath=join(raw,'process-observations.json');
for(const p of[cyclePath,observationPath])assert.equal(hashFile(p),gate.artifactHashes[p]);
const cycles=readJson(cyclePath),observations=readJson(observationPath);assert.equal(cycles.length,99);assert.equal(observations.length,199);
const base=resolve('artifacts/engine-functional/r16-bounded-observer-retention');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,mode+'-'));
const inputs=[process.argv[1],contractPath,contract.sourceGate,contract.source,cyclePath,observationPath,'scripts/engine/lifecycle-record-writes.ts','scripts/engine/evidence.ts'],artifacts=[];
let candidate=original,edits=[];
if(mode==='bounded'){
 const helper='scripts/engine/bounded-lifecycle-observer.ts';inputs.push(helper);
 ({source:candidate,edits}= (await import('./bounded-lifecycle-observer.ts')).boundLifecycleObserver(original));
}
writeFileSync(join(out,'probe.mjs'),candidate);artifacts.push(join(out,'probe.mjs'));
const calls=source=>{const file=ts.createSourceFile('probe.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),values=[];const visit=n=>{if(ts.isCallExpression(n)&&/^assert(?:\.|$)/u.test(n.expression.getText(file)))values.push(n.getText(file));ts.forEachChild(n,visit);};visit(file);return values;};
assert.deepEqual(calls(candidate),calls(original));let reversed=candidate;for(const e of [...edits].reverse()){assert.equal(reversed.split(e.after).length,2);reversed=reversed.replace(e.after,e.before);}assert.equal(reversed,original);
const specialization=join(out,'specialization.json');writeFileSync(specialization,JSON.stringify({mode,original:resolve(contract.source),originalHash:hashFile(contract.source),candidate:join(out,'probe.mjs'),candidateHash:hashFile(join(out,'probe.mjs')),edits,preservedAssertCalls:calls(original).length},null,2));artifacts.push(specialization);
const sequence={cycles:cycles.map(c=>({path:join(raw,'cycle-'+c.cycle+'.json'),sha256:gate.artifactHashes[join(raw,'cycle-'+c.cycle+'.json')]})),observations:observations.map(o=>({observation:o.observation,label:o.label,attempts:o.attempts.map(s=>({path:join(raw,'process-observation-'+o.observation+'-'+s.attempt+'.json'),sha256:gate.artifactHashes[join(raw,'process-observation-'+o.observation+'-'+s.attempt+'.json')]}))}))};
for(const row of[...sequence.cycles,...sequence.observations.flatMap(o=>o.attempts)]){assert.equal(hashFile(row.path),row.sha256);inputs.push(row.path);}
const sequencePath=join(out,'sequence.json');writeFileSync(sequencePath,JSON.stringify(sequence));artifacts.push(sequencePath);
const cycleInit=candidate.match(/cycles=(\[\]|\{length:0,frames:0,ticks:0\});/u)?.[0];assert(cycleInit);
const cycleAdd=mode==='baseline'?'cycles.push(sample);':'cycles.length++;cycles.frames+=sample.completedFrames;cycles.ticks+=sample.committedTicks;';assert(candidate.includes(cycleAdd));
const observationInit=mode==='baseline'?'const processObservations=[];let rootBirth;':'let processObservationCount=0;let rootBirth;';assert(candidate.includes(observationInit));
const observationAdd=mode==='baseline'?'const observation=processObservations.length,attempts=[];processObservations.push({observation,label,attempts});':'const observation=processObservationCount++,attempts=[];';assert(candidate.includes(observationAdd));
const frameSum=mode==='baseline'?'cycles.reduce((n,c)=>n+c.completedFrames,0)':'cycles.frames',tickSum=mode==='baseline'?'cycles.reduce((n,c)=>n+c.committedTicks,0)':'cycles.ticks';
assert(candidate.includes(frameSum)&&candidate.includes(tickSum));
const keeper=`const ${cycleInit}${observationInit} return {cycle(sample){${cycleAdd}},observation(label,samples){${observationAdd}for(const sample of samples)attempts.push(sample);return observation;},stats(){return{cycles:cycles.length,frames:${frameSum},ticks:${tickSum},retainedCyclePayloads:Array.isArray(cycles)?cycles.length:0,retainedProcessObservations:typeof processObservations==='undefined'?0:processObservations.length};}};`;
const records=join(out,'records');mkdirSync(records);const main=join(out,'replay.mjs');writeFileSync(main,`
import{app}from'electron';import assert from'node:assert/strict';import{readFileSync,writeFileSync}from'node:fs';
const out=${JSON.stringify(out)},records=${JSON.stringify(records)};app.setPath('userData',out+'/profile');
app.whenReady().then(()=>{let failure;try{
const sequence=JSON.parse(readFileSync(${JSON.stringify(sequencePath)},'utf8')),keeper=(new Function(${JSON.stringify(keeper)}))(),samples=[];
const write=(name,value)=>writeFileSync(records+'/'+name+'.json',JSON.stringify(value,null,2));
function observation(o){const rows=o.attempts.map(a=>JSON.parse(readFileSync(a.path,'utf8')));assert.equal(keeper.observation(o.label,rows.map(r=>r.sample)),o.observation);for(const row of rows)write('process-observation-'+row.observation+'-'+row.sample.attempt,row);}
observation(sequence.observations[0]);
for(let i=0;i<99;i++){observation(sequence.observations[1+i*2]);observation(sequence.observations[2+i*2]);const sample=JSON.parse(readFileSync(sequence.cycles[i].path,'utf8'));keeper.cycle(sample);write('cycle-'+i,sample);samples.push({cycle:i,keeper:keeper.stats(),memory:process.memoryUsage()});}
const result={status:'PASS',mode:${JSON.stringify(mode)},stats:keeper.stats(),samples,versions:process.versions,qualification:'NOT_RUN'};writeFileSync(out+'/replay-result.json',JSON.stringify(result,null,2));
}catch(e){failure=String(e.stack??e);writeFileSync(out+'/replay-result.json',JSON.stringify({status:'FAIL',error:failure}));}finally{app.exit(failure?1:0);}});
`);artifacts.push(main);
const electron=createRequire(import.meta.url)('electron');inputs.push(electron);
await runEngineGate('R16',contract.identity,'bounded-observer-retention-'+mode,'BASELINE',[{id:'actual99-record-replay-canonical-parity-and-zero-completed-payload-retention',async run(){
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const timer=setTimeout(()=>child.kill(),60000);
 const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(out,'process.json'),JSON.stringify({exit,stdout,stderr},null,2));artifacts.push(join(out,'process.json'),join(out,'replay-result.json'));
 for(const n of readdirSync(records))artifacts.push(join(records,n));
 const result=readJson(join(out,'replay-result.json'));assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');
 const rebuilt=reconstructLifecycleRecords(records);assert.equal(rebuilt.cycles,99);assert.equal(rebuilt.observations,199);artifacts.push(join(records,'cycles.json'),join(records,'process-observations.json'));
 assert.equal(readFileSync(join(records,'cycles.json'),'utf8'),readFileSync(cyclePath,'utf8'));assert.equal(readFileSync(join(records,'process-observations.json'),'utf8'),readFileSync(observationPath,'utf8'));
 assert.equal(result.stats.cycles,99);assert.equal(result.stats.frames,cycles.reduce((n,c)=>n+c.completedFrames,0));assert.equal(result.stats.ticks,cycles.reduce((n,c)=>n+c.committedTicks,0));
 const parity=join(out,'parity.json');writeFileSync(parity,JSON.stringify({status:'PASS',cycles:99,observations:199,canonicalBytesEqual:true,stats:result.stats,preservedAssertCalls:calls(original).length},null,2));artifacts.push(parity);
 assert.equal(result.stats.retainedCyclePayloads,0,'Completed cycle payload history remains reachable');assert.equal(result.stats.retainedProcessObservations,0,'Completed process observation history remains reachable');
 return{receipt:join(out,'replay-result.json'),parity,scope:'Collector retention statement replay only; not current product/Workbench memory or GC qualification'};
}}],inputs,()=>artifacts);
console.log(JSON.stringify({out,mode}));
