import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import ts from 'typescript';
import {hashFile,readJson} from './evidence.ts';
const contractPath='docs/testing/R16-MEMORY-OBSERVER-PAIR-v1.json',contract=readJson(contractPath),gate=readJson(contract.sourceGate);
assert.equal(gate.status,'PASS');assert.deepEqual(gate.changedInputs,[]);assert.deepEqual(gate.skips,[]);
const hashes={};const bind=(p,h)=>{p=resolve(p);const actual=hashFile(p);if(h!==undefined)assert.equal(actual,h,p);if(hashes[p])assert.equal(hashes[p],actual);hashes[p]=actual;};
for(const[p,h]of Object.entries(gate.artifactHashes))bind(p,h);
const prior=dirname(gate.cases[0].details.receipt),method=readJson(join(prior,'method.json')),prepared=readJson(contract.application);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))bind(p,h);
const controls=['artifacts/engine-functional/r16-cold-start-memory/launch-controls-7jscsff4/result.json','artifacts/engine-functional/r16-cold-start-memory/peak-controls-klcea___/result.json'];
for(const p of controls){const r=readJson(p);assert.equal(r.status,'PASS');assert(r.cases.every(c=>c.status==='PASS'));assert.deepEqual(r.skips,[]);bind(p);for(const[f,h]of Object.entries(r.hashes))bind(f,h);}
for(const p of [process.argv[1],process.execPath,contractPath,contract.sourceGate,contract.application,'scripts/engine/run-r16-memory-observer-pair.py','scripts/engine/suspended-owned-process.py','scripts/engine/observe-r16-owned-memory-timeline-v3.py','scripts/engine/observe-r16-owned-memory-timeline.py','scripts/engine/owned-process-native-snapshot-v2.py','scripts/engine/owned-process-native-snapshot.py','scripts/engine/lifecycle-record-writes.ts','scripts/engine/evaluate-r16-memory-lifecycle.py','scripts/engine/run-r16-memory-trend-calibration.py','scripts/engine/run-r16-memory-timeline-lifecycle.py'])bind(p);
const base=resolve('artifacts/engine-functional/r16-memory-observer-pair');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'matrix-')),windows=[];
const originalPath=join(prior,'probe.mjs'),original=readFileSync(originalPath,'utf8'),priorProject=join(prior,'project');
const assertions=text=>{const f=ts.createSourceFile('probe.mjs',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),a=[];const visit=n=>{if(ts.isCallExpression(n)&&/^assert(?:\.|$)/u.test(n.expression.getText(f)))a.push(n.getText(f));ts.forEachChild(n,visit);};visit(f);return a;};
for(let repetition=1;repetition<=3;repetition++)for(const mode of contract.schedule[repetition-1]){
 const dir=join(out,'pair-'+repetition+'-'+mode),root=join(dir,'project');mkdirSync(root,{recursive:true});let fixtureFiles=0;
 for(const[p,h]of Object.entries(gate.hashes)){
  const rel=relative(priorProject,resolve(p));if(isAbsolute(rel)||rel.startsWith('..')||resolve(priorProject,rel)!==resolve(p))continue;
  const to=join(root,rel);mkdirSync(dirname(to),{recursive:true});copyFileSync(p,to);bind(to,h);fixtureFiles++;
 }assert(fixtureFiles>10);
 let probe=original;const edits=[];const change=(before,after)=>{assert.equal(probe.split(before).length,2,before);probe=probe.replace(before,()=>after);edits.push({before,after});};
 change(original.split('\n').find(line=>line.startsWith('const out=')),'const out='+JSON.stringify(dir)+',root='+JSON.stringify(root)+',appRoot='+JSON.stringify(prepared.applicationRoot)+';');
 change("import {writeFileSync} from 'node:fs'","import {writeFileSync,existsSync} from 'node:fs'");
 change('win?.destroy();app.exit(failure?1:0);','const observerDeadline=performance.now()+15000;while(!existsSync(out+"/observer-stopped.json")&&performance.now()<observerDeadline)await new Promise(r=>setTimeout(r,10));if(!existsSync(out+"/observer-stopped.json")){write("observer-handshake-failure",{error:"OBSERVER_STOP_TIMEOUT"});failure??="OBSERVER_STOP_TIMEOUT";}win?.destroy();app.exit(failure?1:0);');
 assert.deepEqual(assertions(probe),assertions(original));let reverse=probe;for(const e of [...edits].reverse())reverse=reverse.replace(e.after,()=>e.before);assert.equal(reverse,original);
 const entry=join(dir,'probe.mjs');writeFileSync(entry,probe);const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);bind(entry);
 const spec=join(dir,'specialization.json');writeFileSync(spec,JSON.stringify({original:originalPath,originalSha256:hashFile(originalPath),candidate:entry,candidateSha256:hashFile(entry),edits,preservedAssertions:40,fixtureFiles,repetition,qualification:'NOT_RUN'},null,2));bind(spec);
 const currentMethod=join(dir,'method.json');writeFileSync(currentMethod,JSON.stringify({...method,prepared:contract.application,candidate:entry,candidateHash:hashFile(entry),timeline:contract.identity,repetition},null,2));bind(currentMethod);
 windows.push({repetition,mode,directory:dir,entry});
}
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify({identity:contract.identity,status:'PREPARED_NOT_COLLECTED',windows,electron:prepared.runtimeExecutable,node:process.execPath,prior,controls,application:contract.application,hashes,qualification:'NOT_RUN'},null,2));console.log(JSON.stringify({path}));
