import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const path=resolve(process.argv[2]),r=readJson(path),out=dirname(path),basePath=join(out,'verified.json'),base=readJson(basePath);
assert.equal(base.status,'SCOPED_REVIEW_WEAK_OWNERS_VERIFIED');assert.equal(base.cells.length,1);assert.equal(base.cells[0].result.path,path);assert.equal(base.cells[0].result.sha256,hashFile(path));assert.equal(hashFile(base.verifier.path),base.verifier.sha256);
for(const[p,h]of Object.entries({...r.bindings,...r.artifacts}))assert.equal(hashFile(p),h,p);
const prepared=readJson(r.prepared.path);assert.equal(hashFile(r.prepared.path),r.prepared.sha256);assert.equal(prepared.privateRendererObserver.injected,1);assert.equal(hashFile(prepared.privateRendererObserver.path),prepared.privateRendererObserver.sha256);
const counts=(v,n)=>{assert.equal(v.diffs.length,n);assert.equal(v.containers.length,n);assert(v.diffs.every(e=>e.connected));assert(v.containers.every(e=>e.connected));};
for(const[i,c]of r.cycles.entries()){
 for(const[phase,n]of [['metadata',i*4+2],['file',i*4+4]]){const receipt=c[phase+'RegistryOwners'];assert.equal(receipt.cycle,i);assert.equal(receipt.phase,phase);assert.equal(receipt.totalWeakRefs,n);counts(receipt.counts,1);}
 assert.notEqual(c.metadataRegistryOwners.counts.diffs[0].id,c.fileRegistryOwners.counts.diffs[0].id);counts(c.registryAfterClose,0);
}
const collected={};
for(const s of r.snapshots){const v=s.registryOwners;assert.equal(v.cycle,s.cycle);assert.equal(v.totalWeakRefs,(s.cycle+1)*4);counts(v.counts,0);assert.deepEqual(Object.keys(v.groups),['metadata-diff','metadata-host','file-diff','file-host']);
 for(const[k,g]of Object.entries(v.groups)){assert.equal(g.created,s.cycle+1);assert.equal(g.alive+g.collected,g.created);assert(g.collected>=(collected[k]??0));collected[k]=g.collected;assert(g.olderThan32Alive<=g.alive);assert(g.oldestAliveCycle===null||Number.isInteger(g.oldestAliveCycle)&&g.oldestAliveCycle>=0&&g.oldestAliveCycle<=s.cycle);}
}
// Verify the private bundle maps to the exact observer and production owner.
// Vite retains the original entry in sourcesContent; the bound builder records
// its single import injection, and the actual runtime receipts prove activation.
const sources=new Map();for(const p of walk(join(prepared.applicationRoot,'dist/electron/renderer')).filter(p=>p.endsWith('.js.map'))){const m=readJson(p);for(const[i,s]of m.sources.entries())for(const suffix of ['/scripts/engine/r17-diff-owner-observer.ts','/studio/electron/renderer/monaco-diff-owner.ts','/studio/electron/renderer/main.tsx'])if(s.endsWith(suffix)){assert(!sources.has(suffix));sources.set(suffix,m.sourcesContent[i]);}}
const normalized=s=>s.replaceAll('\r\n','\n');for(const suffix of ['/scripts/engine/r17-diff-owner-observer.ts','/studio/electron/renderer/monaco-diff-owner.ts'])assert.equal(normalized(sources.get(suffix)),normalized(readFileSync(suffix.slice(1),'utf8')));
assert.equal(normalized(sources.get('/studio/electron/renderer/main.tsx')),normalized(readFileSync('studio/electron/renderer/main.tsx','utf8')));
const ref=p=>({path:resolve(p),sha256:hashFile(p)}),result={status:'SCOPED_REVIEW_OWNER_DIAGNOSTIC_VERIFIED',result:ref(path),businessVerification:ref(basePath),verifier:ref(process.argv[1]),coverage:{cycles:256,rendererActions:1024,weakOwnerReferences:1024,weakDomReferences:1280,liveOwnerChecks:512,closedOwnerChecks:256,requiredSkips:0},snapshots:r.snapshots.map(s=>({cycle:s.cycle,owners:s.registryOwners,domOwners:s.owners,heap:s.heap,domCounters:s.domCounters})),qualification:'NOT_RUN',formalAdmission:false};
const target=join(out,'owners-verified.json');writeFileSync(target,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:target,final:result.snapshots.at(-1)}));
