import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createWorkbenchRuntimeStore } from '../../studio/electron/renderer/workbench-runtime-store.ts';
import type { RuntimeSessionSummary } from '../../studio/workspace/workspace-types.ts';
const baseline=process.argv.includes('--baseline');
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync('artifacts/engine-product/N02/latest-presentation-'+(baseline?'before-':''));
const paths=['scripts/engine-product/check-latest-presentation.ts','studio/electron/renderer/workbench-runtime-store.ts',
  'studio/electron/renderer/WorkbenchRuntimeView.tsx','docs/development/contracts/N02-LATEST-PRESENTATION.md'];
const hashes=Object.fromEntries(paths.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
if(baseline)paths.forEach((p,i)=>copyFileSync(p,join(out,'before-'+i)));
const initial:RuntimeSessionSummary={backend:'game-runtime',sessionId:'session:latest',generation:1,sequence:0,tick:0,
  seed:1,stateHash:null,durationMs:null,status:'running'};
function fixture(){
  let id=0;const callbacks=new Map<number,()=>void>(),cancelled:number[]=[];
  const store=createWorkbenchRuntimeStore(initial,{request:cb=>{callbacks.set(++id,cb);return id;},cancel:key=>{cancelled.push(key);callbacks.delete(key);}});
  return {store,callbacks,cancelled,flush(){const work=[...callbacks.values()];callbacks.clear();for(const cb of work)cb();}};
}
const cases: {name:string,status:string,error?:string}[]=[];
const test=(name:string,run:()=>void)=>{try{run();cases.push({name,status:'PASS'});}catch(error){cases.push({name,status:'FAIL',error:String(error)});}};
test('600-commits-one-latest-presentation-reliable-stream-intact',()=>{
  const f=fixture(),raw:number[]=[],paint:number[]=[];
  f.store.subscribe(()=>raw.push(f.store.getSnapshot().tick));f.store.subscribePresentation(()=>paint.push(f.store.getPresentationSnapshot().tick));
  for(let tick=1;tick<=600;tick++)f.store.publish({...initial,tick,sequence:tick});
  assert.equal(f.callbacks.size,1);assert.equal(f.store.getSnapshot().tick,600);assert.equal(f.store.getPresentationSnapshot().tick,0);
  assert.deepEqual(raw,Array.from({length:600},(_,i)=>i+1));assert.deepEqual(paint,[]);
  f.flush();assert.deepEqual(paint,[600]);assert.equal(f.callbacks.size,0);
});
test('lifecycle-boundary-immediate-and-cancelled-callback-cannot-overwrite',()=>{
  const f=fixture(),seen:number[]=[];f.store.subscribePresentation(()=>seen.push(f.store.getPresentationSnapshot().tick));
  f.store.publish({...initial,tick:1,sequence:1});const stale=[...f.callbacks.values()][0]!;
  const replacement:RuntimeSessionSummary={...initial,sessionId:'session:new',generation:2,tick:0};f.store.publish(replacement);
  assert.equal(f.store.getPresentationSnapshot(),replacement);assert.equal(f.callbacks.size,0);assert.equal(f.cancelled.length,1);
  f.store.publish({...replacement,tick:2,sequence:2});stale();assert.equal(f.store.getPresentationSnapshot(),replacement);
  f.flush();assert.deepEqual(seen,[0,2]);
});
test('paused-failed-stopped-immediate-even-without-raf',()=>{
  const f=fixture();f.store.subscribePresentation(()=>{});
  for(const status of ['paused','failed','stopped'] as const){const next={...initial,status};f.store.publish(next);assert.equal(f.store.getPresentationSnapshot(),next);assert.equal(f.callbacks.size,0);}
});
test('last-unsubscribe-releases-old-state-remount-reads-current',()=>{
  const f=fixture();const off=f.store.subscribePresentation(()=>{});f.store.publish({...initial,tick:1,sequence:1});
  const stale=[...f.callbacks.values()][0]!;off();assert.equal(f.callbacks.size,0);assert.equal(f.store.getPresentationSnapshot(),f.store.getSnapshot());
  f.store.publish({...initial,tick:2,sequence:2});let calls=0;const nextOff=f.store.subscribePresentation(()=>calls++);stale();
  assert.equal(f.store.getPresentationSnapshot().tick,2);assert.equal(calls,0);nextOff();
});
test('same-sequence-command-new-content-and-stale-command-order',()=>{
  const f=fixture();f.store.subscribePresentation(()=>{});f.store.publish({...initial,tick:4,sequence:4});f.flush();
  const command={...initial,tick:4,sequence:4,pausedAt:{reason:'manual'}};f.store.publish(command);
  assert.equal(f.store.publish({...initial,tick:3,sequence:3}),false);f.flush();assert.equal(f.store.getPresentationSnapshot(),command);
});
const status=cases.every(c=>c.status==='PASS')?'PASS':'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify({status,baseline,cases,hashes,qualification:'NOT_RUN'},null,2)+'\n');
console.log(JSON.stringify({out,status,cases}));assert(baseline?status==='FAIL':status==='PASS');
