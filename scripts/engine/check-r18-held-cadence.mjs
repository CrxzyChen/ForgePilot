import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {SelectedAnimationCadence} from '../../studio/engine-math/selected-animation-cadence.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const frozenPath='artifacts/engine-functional/r18-held-presentation/frozen.json',frozen=readJson(frozenPath);
const saved=frozen.sources['studio/engine-math/selected-animation-cadence.ts'];
assert.equal(hashFile(saved.snapshot),saved.sha256);
const Original=(await import(pathToFileURL(saved.snapshot).href)).SelectedAnimationCadence;
const baseline=process.argv.includes('--baseline'),Actual=baseline?Original:SelectedAnimationCadence;
await runEngineGate('R18','r18-engine-qualification/1',baseline?'held-cadence-baseline':'held-cadence','UNCHANGED_PRESENTATION_CADENCE_ORACLE_NOT_QUALIFICATION',[
 {id:'same-input-held-frames-exact-original-work-and-actor-state',run(){
  const actual=new Actual(),original=new Original();let previous='',holds=0,refreshes=0;
  for(let frame=0;frame<360;frame++){
   const inputs=Array.from({length:32},(_,i)=>({actor:'animation-instance:actor-'+i,revision:frame<120?'first':frame<240?'second':'third',distance:[5,20,40][i%3],playing:frame<280,tick:Math.min(60,Math.floor(frame/5))}));
   const signature=JSON.stringify(inputs),decision=original.begin(frame,inputs);
   const needsRefresh=[...decision.values()].some(d=>d.refresh);
   if(signature===previous){assert.equal(actual.canHold(frame),!needsRefresh);}
   if(signature===previous&&!needsRefresh){actual.hold(frame);holds++;}
   else {assert.deepEqual(actual.begin(frame,inputs),decision);actual.commit();refreshes++;}
   original.commit();assert.deepEqual(actual.observations(),original.observations());assert.deepEqual(actual.report(),original.report());previous=signature;
  }
  assert(holds>200);return{frames:360,actors:32,holds,fullFrames:refreshes,exactWorkAndState:true};
 }},
 {id:'hold-does-not-bypass-cold-pending-due-invalid-order-or-clear',run(){
  const policy=new Actual(),actor={actor:'animation-instance:neutral',revision:'source',distance:40,playing:true,tick:0};
  assert.equal(policy.canHold(0),false);assert.throws(()=>policy.hold(0),/HOLD_INVALID/);
  policy.begin(0,[actor]);assert.equal(policy.canHold(0),false);assert.throws(()=>policy.hold(0),/HOLD_INVALID/);policy.commit();
  policy.begin(1,[{...actor,tick:1}]);policy.commit();
  policy.hold(2);policy.hold(3);const before=policy.report();assert.equal(policy.canHold(4),false);assert.throws(()=>policy.hold(4),/HOLD_INVALID/);assert.deepEqual(policy.report(),before);
  assert(policy.begin(4,[{...actor,tick:1}]).get(actor.actor).refresh);policy.commit();assert.equal(policy.report().pendingActors,0);
  for(const frame of [4,3,-1,NaN,Infinity,1.5]){assert.throws(()=>policy.hold(frame),/ORDER_INVALID/);assert.throws(()=>policy.canHold(frame),/ORDER_INVALID/);}
  policy.begin(5,[{...actor,tick:2}]);policy.abort();assert(policy.canHold(5));policy.hold(5);policy.clear();assert.equal(policy.canHold(0),false);
  return{dueAtFrame:4,coldPendingAndDueRejected:true,invalidOrders:6,abortAndClear:true};
 }}
],[process.argv[1],frozenPath,saved.snapshot,'docs/testing/R18-HELD-PRESENTATION-v1.json',resolve('studio/engine-math/selected-animation-cadence.ts')]);
