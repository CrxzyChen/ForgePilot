import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
const candidate=manifest.sources.find(r=>r.path.endsWith('selected-animation-cadence.ts'));
assert.equal(hashFile(candidate.candidate),candidate.sha256);
const {SelectedAnimationCadence}=await import(pathToFileURL(candidate.candidate).href);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-phases-check-'));
const original=resolve('scripts/engine/check-r15-selected-cadence-math.ts');let old=readFileSync(original,'utf8');
old=old.replace("'../../studio/engine-math/selected-animation-cadence.ts'",JSON.stringify(pathToFileURL(candidate.candidate).href));
old=old.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(original),f)).href));
const originalCheck=join(out,'original-default-cases.ts');writeFileSync(originalCheck,old);await import(pathToFileURL(originalCheck).href);
const actors=(tick,count=32,distance=40)=>Array.from({length:count},(_,i)=>({actor:'animation-instance:actor-'+i,revision:'revision-1',playing:true,tick,distance}));
await runEngineGate('N08','engine-product-development/1','cadence-phases','ISOLATED_POLICY_CADENCE_AGE_AND_TRANSACTION_INVARIANTS',[
 {id:'steady-cadence-age-immediate-first-and-order-independent-phase',run(){
  const a=new SelectedAnimationCadence('actor-phase/1'),b=new SelectedAnimationCadence('actor-phase/1');const refreshes=[],last=new Map();let checks=0;
  for(let frame=0;frame<65;frame++){
   const input=actors(frame),left=a.begin(frame,input),right=b.begin(frame,[...input].reverse());
   const order=(a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0;
   assert.deepEqual([...left].sort(order),[...right].sort(order));
   for(const [id,d]of left){assert.equal(d.cadence,4);if(d.refresh){assert.equal(d.sampledTick,frame);if(last.has(id))assert(frame-last.get(id)<=4);last.set(id,frame);}else assert.equal(d.sampledTick,last.get(id));assert(frame-d.sampledTick<4);checks++;}
   refreshes.push([...left.values()].filter(d=>d.refresh).length);a.commit();b.commit();
  }
  assert.equal(refreshes[0],32);assert(Math.max(...refreshes.slice(1))<32);
  for(let f=4;f<61;f+=4)assert.equal(refreshes.slice(f,f+4).reduce((a,b)=>a+b),32);
  return{checks,initialRefreshes:refreshes[0],warmRefreshes:refreshes.slice(1,9),maximumWarmBatch:Math.max(...refreshes.slice(1)),originalWarmPeak:32};
 }},
 {id:'near-mid-far-full-rate-and-input-settles-within-unchanged-cadence',run(){
  let checks=0;
  for(const distance of [0,14.999,15,29.999,30,40])for(const phaseTick of [1,2,3,4,5]){
   const p=new SelectedAnimationCadence('actor-phase/1'),cadence=distance<15?1:distance<30?2:4;
   for(let frame=0;frame<16;frame++){
    const tick=frame<phaseTick?0:1,ds=p.begin(frame,actors(tick,32,distance));
    for(const d of ds.values()){assert.equal(d.cadence,cadence);if(frame>=phaseTick+cadence-1)assert.equal(d.sampledTick,1);if(cadence===1)assert.equal(d.sampledTick,tick);checks++;}
    p.commit();
   }
   assert.equal(p.report().pendingActors,0);assert(p.canHold(16));p.hold(16);
  }return{checks,distances:6,inputOffsets:5,authoritativeClock:'never advanced by policy'};
 }},
 {id:'revision-distance-pause-abort-removal-clear-and-max-safe-frame',run(){
  const p=new SelectedAnimationCadence('actor-phase/1');p.begin(0,actors(0));p.commit();const before=p.observations();
  const changed=actors(1).map((a,i)=>({...a,revision:i===0?'revision-2':a.revision,distance:i===1?0:a.distance}));
  const ds=p.begin(1,changed);assert(ds.get(changed[0].actor).refresh&&ds.get(changed[1].actor).refresh);p.abort();assert.deepEqual(p.observations(),before);assert.throws(()=>p.commit());
  assert.throws(()=>p.begin(1,[...actors(1),actors(1)[0]]));assert.throws(()=>p.commit());assert.deepEqual(p.observations(),before);
  p.begin(1,changed);p.commit();p.begin(2,[]);p.commit();assert.equal(p.report().residentActors,0);
  const returned=p.begin(3,actors(3));assert([...returned.values()].every(d=>d.refresh));p.commit();
  const paused=actors(4).map(a=>({...a,playing:false,revision:'paused'}));p.begin(4,paused);p.commit();
  for(let f=5;f<30;f++){assert([...p.begin(f,paused.map(a=>({...a,tick:f}))).values()].every(d=>!d.refresh));p.commit();}
  assert([...p.begin(30,actors(30)).values()].every(d=>d.refresh));p.commit();p.clear();assert.equal(p.report().residentActors,0);
  p.begin(Number.MAX_SAFE_INTEGER-4,actors(1));p.commit();p.begin(Number.MAX_SAFE_INTEGER,actors(2));p.commit();assert(p.observations().every(r=>r.sampledTick===2));
  assert.throws(()=>new SelectedAnimationCadence('bad'));
  return{abort:'prior committed rows preserved',pauseFrames:25,removalAndReentry:true,maxSafeFrame:true};
 }},
], [import.meta.filename,manifestPath,manifest.contract,candidate.candidate,original,originalCheck],()=>[originalCheck]);
