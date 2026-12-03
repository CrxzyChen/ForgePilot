import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);const reports=paths.map(readJson),raw=reports.map(r=>readJson(r.raw.path));
const retiredModels=rows=>{for(const m of rows){assert.equal(m.active,false);if(m.alive){assert.equal(m.disposed,true);assert.equal(m.disposables,0);}else{assert.equal(m.disposed,null);assert.equal(m.disposables,null);}}};
for(const[i,r]of reports.entries()){
 assert.equal(r.status,'COLLECTED');assert.deepEqual(r.exit,{code:0,signal:null});assert.equal(r.forced,false);assert.deepEqual(r.changedInputs,[]);assert.equal(hashFile(r.raw.path),r.raw.sha256);
 for(const[p,h]of Object.entries(r.bindings)){const source=i===0&&p==='studio/electron/renderer/monaco-diff-owner.ts'?join(dirname(paths[i]),'monaco-diff-owner.before.ts'):p;assert.equal(hashFile(source),h,p);}
 const mapped=new Map();for(const p of walk(join(dirname(paths[i]),'app')).filter(p=>p.endsWith('.js.map'))){const m=readJson(p);for(const[j,s]of m.sources.entries())for(const suffix of ['/SourceEditor.tsx','/monaco-diff-owner.ts'])if(s.endsWith(suffix)){assert(!mapped.has(suffix));mapped.set(suffix,m.sourcesContent[j].replaceAll('\r\n','\n'));}}
 for(const[suffix,file]of [['/SourceEditor.tsx','SourceEditor.before.tsx'],['/monaco-diff-owner.ts','monaco-diff-owner.before.ts']])assert.equal(mapped.get(suffix),readFileSync(join(dirname(paths[i]),file),'utf8').replaceAll('\r\n','\n'));
 const current=raw[i],b=current.repeat.baseline;assert.deepEqual(b.contexts,{size:1,ids:[0],active:[]});assert.equal(current.repeat.rows.length,20);
 for(const[n,row]of current.repeat.rows.entries()){
  assert.equal(row.contextOwners.length,2*(n+1));assert.equal(new Set(row.contextOwners.flatMap(o=>[o.parent,o.original,o.modified])).size,6*(n+1));
  for(const o of row.contextOwners){assert.equal(o.active,false);assert.equal(o.parentPresent,false);assert.equal(o.originalPresent,i===0);assert.equal(o.modifiedPresent,i===0);for(const[k,present]of [['parent',o.parentPresent],['original',o.originalPresent],['modified',o.modifiedPresent]])assert.equal(row.closed.contexts.ids.includes(o[k]),present);}
  for(const key of ['diffMounted','diffReplaced']){const s=row[key];assert.equal(s.contexts.active.length,1);for(const o of s.contexts.active){assert(o.active&&o.parentPresent&&o.originalPresent&&o.modifiedPresent);assert([o.parent,o.original,o.modified].every(id=>s.contexts.ids.includes(id)));}}
  if(i===0)assert.equal(row.closed.contexts.size,1+4*(n+1));else for(const[key,n]of [['sourceMounted',2],['sourceClosed',1],['diffMounted',4],['diffReplaced',4],['closed',1]])assert.equal(row[key].contexts.size,n,key);
  assert.equal(row.modelLifetimes.length,2*(n+1));retiredModels(row.modelLifetimes);
 }
 assert.equal(current.contextOwners.length,42);retiredModels(current.modelLifetimes);
 if(i===1){assert.deepEqual(current.after.contexts,b.contexts);assert(current.contextOwners.every(o=>!o.active&&!o.parentPresent&&!o.originalPresent&&!o.modifiedPresent));assert.equal(current.diffBefore.contexts.size,7);assert.equal(current.remainingDiff.contexts.size,4);assert.deepEqual(current.remainingDiff.contexts.active,[current.diffBefore.contexts.active[1]]);assert.deepEqual(current.remainingNavigation.contexts,current.remainingDiff.contexts);}
}
for(const[p,h]of Object.entries(reports[0].bindings))if(p!=='studio/electron/renderer/monaco-diff-owner.ts')assert.equal(reports[1].bindings[p],h,p);
const componentPath=join(dirname(paths[1]),'verified.json'),component=readJson(componentPath);assert.equal(component.status,'SCOPED_DIFF_REGISTRY_LIFETIME_VERIFIED');assert.equal(component.candidate.sha256,hashFile(paths[1]));assert.equal(hashFile(component.verifier.path),component.verifier.sha256);
const ref=p=>({path:resolve(p),sha256:hashFile(p)}),result={status:'SCOPED_DIFF_CONTEXT_LIFETIME_VERIFIED',baseline:ref(paths[0]),candidate:ref(paths[1]),componentVerification:ref(componentPath),verifier:ref(process.argv[1]),coverage:{cyclesPerArm:20,replacementsPerArm:20,baselineRetiredParents:40,baselineOrphanedChildContexts:80,candidateRetiredParentAndChildContexts:120,candidateResidualOwnedContexts:0,survivingEditorContexts:3,preservedModelDisposal:true,requiredSkips:0},qualification:'NOT_RUN',formalAdmission:false};const target=join(dirname(paths[1]),'context-verified.json');writeFileSync(target,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:target,...result.coverage}));
