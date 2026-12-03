import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);
const reports=paths.map(readJson),raw=reports.map(r=>readJson(r.raw.path));
for(const[i,r]of reports.entries()){
 assert.equal(r.status,'COLLECTED');assert.deepEqual(r.exit,{code:0,signal:null});assert.equal(r.forced,false);assert.deepEqual(r.changedInputs,[]);assert.equal(hashFile(r.raw.path),r.raw.sha256);
 for(const[p,h]of Object.entries(r.bindings)){
  const archived=join(dirname(paths[i]),'sources',relative(process.cwd(),resolve(p)));
  const selected=i===0&&p==='studio/electron/renderer/SourceEditor.tsx'?join(dirname(paths[i]),'SourceEditor.before.tsx'):i===0&&existsSync(archived)?archived:p;
  assert.equal(hashFile(selected),h,p);
 }
 // Every pre-existing current-source command, focus, navigation and model assertion remains required in both arms.
 const current=raw[i],b=current.repeat.baseline;
 assert.equal(current.repeat.rows.length,20);assert.equal(b.bindings,0);
 assert(current.focusA.hasTextFocus&&current.focusB.hasTextFocus);assert(current.focusA.uri.endsWith('/neutral-0.txt'));assert(current.focusB.uri.endsWith('/neutral-1.txt'));
 assert(current.navigation.every(n=>n.focused.hasTextFocus));
 for(const row of current.repeat.rows)for(const[key,n,e,m]of [['sourceMounted',1,1,1],['sourceClosed',0,0,1],['diffMounted',4,2,3],['diffReplaced',4,2,3],['closed',0,0,1]]){
  const s=row[key];assert.equal(s.commands,b.commands+n,key);assert.equal(s.bindings,b.bindings+n,key);assert.equal(s.editors,e,key);assert.equal(s.models,m,key);assert.equal(s.styles,b.styles,key);
 }
 const scalar=s=>{const {diffEditors,domListenerContainers,...v}=s;assert(Array.isArray(diffEditors)&&Array.isArray(domListenerContainers));return v;};
 assert.deepEqual(scalar(current.repeat.final),scalar(b));assert.deepEqual(current.saveA.saves,[1,0]);assert.deepEqual(current.saveB.saves,[1,1]);
 assert.deepEqual(current.navigation.map(n=>n.state.hunks),[['2/3','1/3'],['3/3','1/3'],['3/3','2/3'],['3/3','3/3']]);
 assert.equal(current.after.commands,b.commands);assert.equal(current.after.bindings,0);assert.equal(current.after.editors,0);assert.equal(current.after.models,2);
 const mapped=[];
 for(const p of walk(join(dirname(paths[i]),'app')).filter(p=>p.endsWith('.js.map'))){const m=readJson(p);for(const[j,s]of m.sources.entries())if(s.endsWith('/SourceEditor.tsx'))mapped.push(m.sourcesContent[j].replaceAll('\r\n','\n'));}
 assert.deepEqual(mapped,[readFileSync(join(dirname(paths[i]),'SourceEditor.before.tsx'),'utf8').replaceAll('\r\n','\n')]);
}
const [old,current]=raw;
assert.equal(old.repeat.final.diffEditors.length,40);assert(old.repeat.final.diffEditors.every(e=>!e.connected));assert.equal(old.repeat.final.domListenerContainers.length,40);assert(old.repeat.final.domListenerContainers.every(e=>!e.connected));
for(const row of current.repeat.rows)for(const[key,d,c]of [['sourceMounted',0,1],['sourceClosed',0,0],['diffMounted',1,1],['diffReplaced',1,1],['closed',0,0]]){
 const s=row[key];assert.equal(s.diffEditors.length,d,key);assert.equal(s.domListenerContainers.length,c,key);assert(s.diffEditors.every(e=>e.connected));assert(s.domListenerContainers.every(e=>e.connected));
}
assert.deepEqual(current.repeat.final,current.repeat.baseline);assert.deepEqual(current.after.diffEditors,[]);assert.deepEqual(current.after.domListenerContainers,[]);
assert.equal(current.diffBefore.diffEditors.length,2);assert.equal(current.diffBefore.domListenerContainers.length,2);
assert.deepEqual(current.remainingDiff.diffEditors,[current.diffBefore.diffEditors[1]]);assert.equal(current.remainingDiff.domListenerContainers.length,1);assert(current.remainingDiff.domListenerContainers[0].connected);
assert(current.remainingFocus.hasTextFocus);assert(current.remainingFocus.uri.endsWith('/review-1.txt'));assert.deepEqual(current.remainingNavigation.diffEditors,current.remainingDiff.diffEditors);assert.deepEqual(current.remainingNavigation.hunks,['2/3']);
const ref=p=>({path:resolve(p),sha256:hashFile(p)});
const result={status:'SCOPED_DIFF_REGISTRY_LIFETIME_VERIFIED',baseline:ref(paths[0]),candidate:ref(paths[1]),verifier:ref(process.argv[1]),coverage:{cyclesPerArm:20,replacementsPerArm:20,baselineResidualDiffs:40,baselineResidualListenerContainers:40,candidateResidualDiffs:0,candidateResidualListenerContainers:0,focusedSaveTargets:2,focusedNavigationChecks:4,survivingOwnerNavigation:1,requiredSkips:0},limits:['Baseline actors archived after the run by exact original hash; candidate adds the single-owner-removal check after all unchanged original scenarios.','Minimal component scenario does not establish full Workbench memory qualification.'],qualification:'NOT_RUN',formalAdmission:false};
const out=join(dirname(paths[1]),'verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({out,...result.coverage}));
