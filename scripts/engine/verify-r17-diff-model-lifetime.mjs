import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);const reports=paths.map(readJson),raw=reports.map(r=>readJson(r.raw.path));
for(const[i,r]of reports.entries()){
 assert.equal(r.status,'COLLECTED');assert.deepEqual(r.exit,{code:0,signal:null});assert.equal(r.forced,false);assert.deepEqual(r.changedInputs,[]);assert.equal(hashFile(r.raw.path),r.raw.sha256);
 for(const[p,h]of Object.entries(r.bindings)){const source=i===0&&p==='studio/electron/renderer/SourceEditor.tsx'?join(dirname(paths[i]),'SourceEditor.before.tsx'):p;assert.equal(hashFile(source),h,p);}
 const mapped=[];for(const p of walk(join(dirname(paths[i]),'app')).filter(p=>p.endsWith('.js.map'))){const m=readJson(p);for(const[j,s]of m.sources.entries())if(s.endsWith('/SourceEditor.tsx'))mapped.push(m.sourcesContent[j].replaceAll('\r\n','\n'));}assert.deepEqual(mapped,[readFileSync(join(dirname(paths[i]),'SourceEditor.before.tsx'),'utf8').replaceAll('\r\n','\n')]);
 assert.equal(raw[i].repeat.rows.length,20);
 for(const[n,row]of raw[i].repeat.rows.entries()){
  assert.equal(row.modelLifetimes.length,(n+1)*2);assert.equal(new Set(row.modelLifetimes.map(m=>m.id)).size,(n+1)*2);
  for(const m of row.modelLifetimes){assert.equal(m.active,false);if(i===0){assert.equal(m.alive,true);assert.equal(m.disposed,false);assert.equal(m.disposables,6);}else if(m.alive){assert.equal(m.disposed,true);assert.equal(m.disposables,0);}else{assert.equal(m.disposed,null);assert.equal(m.disposables,null);}}
 }
 assert.equal(raw[i].modelLifetimes.length,42);assert(raw[i].modelLifetimes.every(m=>!m.active));if(i===1)assert(raw[i].modelLifetimes.every(m=>!m.alive||m.disposed&&m.disposables===0));
}
for(const[p,h]of Object.entries(reports[0].bindings))if(p!=='studio/electron/renderer/SourceEditor.tsx')assert.equal(reports[1].bindings[p],h,p);
const componentPath=join(dirname(paths[1]),'verified.json'),component=readJson(componentPath);assert.equal(component.status,'SCOPED_DIFF_REGISTRY_LIFETIME_VERIFIED');assert.equal(component.candidate.sha256,hashFile(paths[1]));assert.equal(hashFile(component.verifier.path),component.verifier.sha256);
const ref=p=>({path:resolve(p),sha256:hashFile(p)}),result={status:'SCOPED_EXPLICIT_DIFF_MODEL_LIFETIME_VERIFIED',baseline:ref(paths[0]),candidate:ref(paths[1]),componentVerification:ref(componentPath),verifier:ref(process.argv[1]),coverage:{cyclesPerArm:20,replacementsPerArm:20,baselineUndisposedModels:40,baselineRemainingDisposables:240,candidateUndisposedSurvivors:0,candidateCollectedModels:raw[1].repeat.modelLifetimes.filter(m=>!m.alive).length,candidateDisposedSurvivors:raw[1].repeat.modelLifetimes.filter(m=>m.disposed).length,requiredSkips:0},qualification:'NOT_RUN',formalAdmission:false};const target=join(dirname(paths[1]),'model-verified.json');writeFileSync(target,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:target,...result.coverage}));
