import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from './evidence.ts';
globalThis.window={};
const {observeUiOwner}=await import('./r16-ui-capacity-observer.mjs');
let operations=0;
class Owner {
 state={closed:false,surface:{nodes:24}};
 startPromise=Promise.resolve();closePromise;
 constructor(failed=false){this.failed=failed;}
 get work(){return structuredClone(this.state);}
 get capacity(){return {resources:{peaks:{residentBytes:1024}},glyphs:{peaks:{residentBytes:4096}}};}
 start(){operations++;return this.startPromise;}
 dispose(){operations++;this.state={closed:true,surface:{nodes:0}};return this.closePromise??=this.failed?Promise.reject(Error('held failure')):Promise.resolve();}
}
observeUiOwner(Owner);window.r16UiOwnerCycle(0);
const first=new Owner();assert.equal(first.start(),first.startPromise);
const before=operations,ready=window.r16UiOwnerSnapshot();assert.equal(operations,before);assert.equal(ready.owners.length,1);
assert.equal(first.dispose(),first.closePromise);await first.closePromise;await Promise.resolve();
const closed=window.r16UiOwnerSnapshot();assert.equal(closed.retired.length,1);assert.equal(closed.retired[0].status,'FULFILLED');
closed.retired[0].work.surface.nodes=100;assert.equal(window.r16UiOwnerSnapshot().retired[0].work.surface.nodes,0);
closed.retired[0].capacity.resources.peaks.residentBytes=0;assert.equal(window.r16UiOwnerSnapshot().retired[0].capacity.resources.peaks.residentBytes,1024);
window.r16UiOwnerCycle(1);const bad=new Owner(true);bad.start();const rejection=bad.dispose();assert.equal(rejection,bad.closePromise);await assert.rejects(rejection,/held failure/);await Promise.resolve();
assert.equal(window.r16UiOwnerSnapshot().retired.at(-1).status,'REJECTED');
assert.throws(()=>window.r16UiOwnerCycle(1),/UI_OWNER_CYCLE/);
for(let i=2;i<128;i++){window.r16UiOwnerCycle(i);new Owner().start();}
const count=operations;assert.throws(()=>new Owner().start(),/UI_OWNER_OBSERVER_CAPACITY/);assert.equal(operations,count);
assert.equal(window.r16UiOwnerSnapshot().created,128);
const base=resolve('artifacts/engine-functional/r16-mixed-ui-capacity');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'observer-check-'));
const cases=['original-start-and-dispose-promise-identity','explicit-snapshot-no-operation','detached-completion-and-nested-capacity-record','rejected-close-preserved','monotonic-cycle','bounded-weak-registry'].map(id=>({id,status:'PASS'}));
const sources=[process.argv[1],'scripts/engine/r16-ui-capacity-observer.mjs'];
const result={identity:'r16-ui-capacity-observer-controls/1',status:'PASS',cases,failures:[],skips:[],bindings:Object.fromEntries(sources.map(p=>[resolve(p),hashFile(p)])),scope:'Synthetic observer control tests, not product resource retirement or observer performance qualification.',qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,sha256:hashFile(path),cases:cases.length}));
