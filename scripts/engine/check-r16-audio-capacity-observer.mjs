import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from './evidence.ts';
globalThis.window={};
const {observeAudioResidency}=await import('./r16-audio-capacity-observer.mjs');
let operations=0;
class Owner {
 state={closed:false,activeVoices:32};
 closePromise;
 constructor(failed=false){this.failed=failed;}
 get residency(){return {...this.state};}
 get capacity(){return {version:'native-audio-capacity/1',peaks:{activeVoices:32},limits:{pcmBytes:268435456}};}
 update(value){operations++;return value;}
 dispose(){operations++;this.state={closed:true,activeVoices:0};return this.closePromise??=this.failed?Promise.reject(Error('held failure')):Promise.resolve();}
}
observeAudioResidency(Owner);window.r16AudioResidencyCycle(0);
const first=new Owner(),token={};assert.equal(first.update(token),token);
const before=operations,ready=window.r16AudioResidencySnapshot();assert.equal(operations,before);assert.equal(ready.owners.length,1);
assert.equal(first.dispose(),first.closePromise);await first.closePromise;await Promise.resolve();
const closed=window.r16AudioResidencySnapshot();assert.equal(closed.retired.length,1);assert.equal(closed.retired[0].status,'FULFILLED');
assert.equal(closed.retired[0].residency.activeVoices,0);assert.equal(closed.retired[0].capacity.peaks.activeVoices,32);
closed.retired[0].capacity.peaks.activeVoices=100;closed.retired[0].capacity.limits.pcmBytes=0;
assert.deepEqual(window.r16AudioResidencySnapshot().retired[0].capacity,first.capacity);
window.r16AudioResidencyCycle(1);const bad=new Owner(true);bad.update();const rejection=bad.dispose();assert.equal(rejection,bad.closePromise);await assert.rejects(rejection,/held failure/);await Promise.resolve();
assert.equal(window.r16AudioResidencySnapshot().retired.at(-1).status,'REJECTED');
assert.throws(()=>window.r16AudioResidencyCycle(1),/AUDIO_RESIDENCY_CYCLE/);
for(let i=2;i<128;i++){window.r16AudioResidencyCycle(i);new Owner().update();}
const count=operations;assert.throws(()=>new Owner().update(),/AUDIO_RESIDENCY_OBSERVER_OWNER_LIMIT/);assert.equal(operations,count);
assert.equal(window.r16AudioResidencySnapshot().created,128);
const base=resolve('artifacts/engine-functional/r16-workbench-audio-capacity');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'observer-check-'));
const cases=['original-update-result-and-dispose-promise-identity','explicit-snapshot-no-operation','peaks-survive-retirement','detached-nested-capacity-record','rejected-close-preserved','monotonic-cycle','bounded-weak-registry'].map(id=>({id,status:'PASS'}));
const sources=[process.argv[1],'scripts/engine/r16-audio-capacity-observer.mjs'];
const result={identity:'r16-audio-capacity-observer-controls/1',status:'PASS',cases,failures:[],skips:[],bindings:Object.fromEntries(sources.map(p=>[resolve(p),hashFile(p)])),scope:'Synthetic observer controls; no observer performance qualification.',qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,sha256:hashFile(path),cases:cases.length}));
