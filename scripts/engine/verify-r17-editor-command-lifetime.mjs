import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
const baselinePath=resolve(process.argv[2]),candidatePath=resolve(process.argv[3]),baseline=readJson(baselinePath),candidate=readJson(candidatePath);
for(const r of [baseline,candidate]){assert.equal(r.status,'COLLECTED');assert.deepEqual(r.changedInputs,[]);assert.deepEqual(r.exit,{code:0,signal:null});assert.equal(r.forced,false);assert.equal(hashFile(r.raw.path),r.raw.sha256);}
const old=readJson(baseline.raw.path),current=readJson(candidate.raw.path);
assert.equal(old.repeat.rows.length,20);assert.equal(old.repeat.final.commands-old.repeat.baseline.commands,180);assert.equal(old.repeat.final.bindings-old.repeat.baseline.bindings,180);
for(const r of [old,current]){assert.equal(r.focusA.hasTextFocus,true);assert.equal(r.focusB.hasTextFocus,true);assert(r.focusA.uri.endsWith('/neutral-0.txt'));assert(r.focusB.uri.endsWith('/neutral-1.txt'));assert(r.navigation.every(n=>n.focused.hasTextFocus));assert.equal(r.repeat.final.editors,0);assert.equal(r.repeat.final.models,1);}
assert.deepEqual(old.saveA.saves,[0,1]);assert.deepEqual(old.saveB.saves,[0,2]);assert.deepEqual(old.navigation[0].state.hunks,['1/3','2/3']);
assert.equal(current.repeat.baseline.bindings,0);assert.equal(current.repeat.rows.length,20);
const b=current.repeat.baseline;
for(const row of current.repeat.rows){
 for(const[key,n,e,m]of [['sourceMounted',1,1,1],['sourceClosed',0,0,1],['diffMounted',4,2,3],['diffReplaced',4,2,3],['closed',0,0,1]]){
  const s=row[key];assert.equal(s.commands,b.commands+n,key);assert.equal(s.bindings,b.bindings+n,key);assert.equal(s.editors,e,key);assert.equal(s.models,m,key);assert.equal(s.styles,b.styles,key);
 }
}
assert.deepEqual(current.repeat.final,b);assert.deepEqual(current.saveA.saves,[1,0]);assert.deepEqual(current.saveB.saves,[1,1]);
assert.deepEqual(current.navigation.map(n=>n.state.hunks),[['2/3','1/3'],['3/3','1/3'],['3/3','2/3'],['3/3','3/3']]);
assert.equal(current.after.commands,b.commands);assert.equal(current.after.bindings,0);assert.equal(current.after.editors,0);assert.equal(current.after.models,2);
for(const[p,h]of Object.entries(candidate.bindings))assert.equal(hashFile(p),h,p);
const shared=Object.keys(candidate.bindings).filter(p=>p!=='studio/electron/renderer/SourceEditor.tsx');for(const p of shared)assert.equal(baseline.bindings[p],candidate.bindings[p],p);
const result={status:'SCOPED_EDITOR_COMMAND_LIFETIME_VERIFIED',baseline:{path:baselinePath,sha256:hashFile(baselinePath)},candidate:{path:candidatePath,sha256:hashFile(candidatePath)},verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},coverage:{cycles:20,sourceMounts:20,diffMounts:20,diffContentReplacements:20,baselineResidualCommands:180,baselineResidualBindings:180,candidateResidualCommands:0,candidateResidualBindings:0,focusedSaveTargets:2,focusedDiffNavigationChecks:4,closedEditors:0,preservedDocumentModels:2},qualification:'NOT_RUN',formalAdmission:false};
const out=join(resolve(candidatePath,'..'),'verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,...result.coverage}));

