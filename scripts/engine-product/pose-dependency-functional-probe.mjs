import {prepareWebGlControllerModels,queuePreparedControllerModels,startPreparedControllerModels,completePreparedControllerModels,cancelPreparedControllerModels,clearWebGlControllerModels,preparedControllerModels} from '../../studio/electron/renderer/webgl-controller-model-resource.ts';
import {retainWebGlAnimations} from '../../studio/electron/renderer/webgl-animated-model-resource.ts';
import {retainWebGlModelResources} from '../../studio/electron/renderer/webgl-model-resource.ts';
import {WebGlSkinner} from '../../studio/electron/renderer/webgl-animation-skinner.ts';
const check=(v,m)=>{if(!v)throw Error(m);};
const next=()=>new Promise(r=>setTimeout(r,0));
export function installPoseProbe(){
 // oxlint-disable-next-line typescript/unbound-method -- Saved prototype methods are invoked with the actual context as explicit receiver.
 const syncs=new Set(),proto=WebGL2RenderingContext.prototype,fence=proto.fenceSync,remove=proto.deleteSync;let allocatedSyncs=0,deletedSyncs=0;
 proto.fenceSync=function(...args){const sync=fence.apply(this,args);if(sync){syncs.add(sync);allocatedSyncs++;}return sync;};
 proto.deleteSync=function(sync){if(sync){check(syncs.delete(sync),'Duplicate sync deletion');deletedSyncs++;}return remove.call(this,sync);};
 const canvas=document.createElement('canvas'),reference=canvas.getContext('webgl2',{preserveDrawingBuffer:true,desynchronized:false});check(reference,'Reference WebGL2');
 const oracle=new Map(),inputs=new Map(),frames=[],events=[],cadence=[];let bytes=0,staged=0,ignore=false;
 globalThis.__poseFunctionalCadence=(frame,rows)=>{check(rows.length===32,'Actor count');for(const r of rows){check(r.sampledTick<=r.clockTick,'Future source');check(frame-r.poseFrame>=0&&frame-r.poseFrame<r.cadence,'Source age');}cadence.push({frame,rows});};
 window.poseSyncReport=()=>{check(syncs.size===0&&allocatedSyncs===deletedSyncs,'Live GPU sync after unmount');return{allocatedSyncs,deletedSyncs,live:syncs.size};};
 const read=(gl,models)=>{const out=new Map(),prior=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);try{for(const[id,model]of models){const parts=[];for(const p of model.parts){check(p.deformedBuffer,'Missing deformed buffer');const v=new Uint8Array(p.count*64);gl.bindBuffer(gl.COPY_READ_BUFFER,p.deformedBuffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,p.deformedByteOffset??0,v);parts.push(v);}out.set(id,parts);}}finally{gl.bindBuffer(gl.COPY_READ_BUFFER,prior);}return out;};
 const clean=gl=>{clearWebGlControllerModels(gl);retainWebGlAnimations(gl,new Set());retainWebGlModelResources(gl,new Set());};
 globalThis.__poseFunctionalEvent=(event,token)=>events.push({event,token});
 globalThis.__poseFunctionalResult=(gl,requests,raw,generation,session,tick,result,identity)=>{
  if(ignore||gl===reference)return;
  if(!inputs.has(tick))inputs.set(tick,{requests,raw,generation,session,tick});
  if(!oracle.has(tick)){
   const fresh=requests.map(r=>({...r,decision:{refresh:true,cadence:r.decision?.cadence??1,sampledTick:tick}}));
   oracle.set(tick,read(reference,prepareWebGlControllerModels(reference,fresh,raw,generation,session,tick,256*1024*1024)));
  }
  const actual=read(gl,result),sourceTicks=[];
  for(const request of requests){const source=request.decision?.sampledTick??tick,expected=oracle.get(source)?.get(request.drawableId),parts=actual.get(request.drawableId);check(expected&&parts&&parts.length===expected.length,'Missing reference sampledTick '+source);
   for(let p=0;p<parts.length;p++){check(parts[p].length===expected[p].length,'Output length');for(let i=0;i<parts[p].length;i++)check(parts[p][i]===expected[p][i],'Pose output mismatch tick '+tick+' sampled '+source+' byte '+i);bytes+=parts[p].length;}
   sourceTicks.push(source);if(source<tick)staged++;
  }
  frames.push({tick,lead:identity?.endsWith('/lead')??false,sourceTicks:[...new Set(sourceTicks)],morph:raw.observation.actors[0].deformation.morphWeights});
 };
 window.poseFunctionalDone=async()=>{
  const ordinaryEvents=events.map(e=>e.event);check(ordinaryEvents.includes('validated'),'No ordinary future-pose consumption');check(frames.some(f=>f.lead),'No actual future-pose GPU transaction');
  ignore=true;clean(reference);
  const cases=[],captured=[...inputs.values()];check(captured.length>=16,'Too few actual source ticks');
  const context=()=>{const c=document.createElement('canvas'),gl=c.getContext('webgl2',{preserveDrawingBuffer:true,desynchronized:false});check(gl,'Lifecycle WebGL2');return{c,gl};};
  const prepare=(gl,row,id)=>{const token={},requests=row.requests.map(r=>({...r,decision:{refresh:true,cadence:4,sampledTick:row.tick}}));queuePreparedControllerModels({token,owner:{},scope:'functional',inputRevision:'input'},()=>256*1024*1024,gl,requests,row.raw,row.generation,row.session,row.tick,256*1024*1024,undefined,undefined,id);return token;};
  const finish=async(gl,token)=>{const task=completePreparedControllerModels(gl,token),deadline=performance.now()+10000;while(!task.next().done){check(performance.now()<deadline,'Lifecycle completion timeout');await next();}};
  for(const started of [false,true]){const{gl}=context();prepare(gl,captured[2],'cancel');if(started)startPreparedControllerModels(gl);check(preparedControllerModels(gl),'Candidate not present');cancelPreparedControllerModels(gl);check(!preparedControllerModels(gl),'Candidate retained');clean(gl);cases.push(started?'submitted-cancel':'queued-cancel');}
  {const{gl}=context(),submit=WebGlSkinner.submitUnpublishedInstancedBatch;
   WebGlSkinner.submitUnpublishedInstancedBatch=(...args)=>{const arena=submit(...args),old=gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);gl.bindBuffer(gl.COPY_WRITE_BUFFER,arena.buffer);gl.bufferSubData(gl.COPY_WRITE_BUFFER,arena.bytes-64+7*4,new Float32Array([0]));gl.bindBuffer(gl.COPY_WRITE_BUFFER,old);return arena;};
   const token=prepare(gl,captured[3],'invalid');try{startPreparedControllerModels(gl);}finally{WebGlSkinner.submitUnpublishedInstancedBatch=submit;}
   let rejected=false;try{await finish(gl,token);}catch{rejected=true;}check(rejected,'Invalid real GPU output accepted');check(!preparedControllerModels(gl),'Failed candidate retained');clean(gl);cases.push('invalid-output-rejected');
  }
  {const{c,gl}=context(),ext=gl.getExtension('WEBGL_lose_context');check(ext,'Device loss extension');let lost=false,restored=false;c.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;});c.addEventListener('webglcontextrestored',()=>{restored=true;});
   const token=prepare(gl,captured[4],'lost');startPreparedControllerModels(gl);ext.loseContext();let rejected=false;try{await finish(gl,token);}catch{rejected=true;}check(rejected,'Lost candidate accepted');clean(gl);
   let deadline=performance.now()+5000;while(!lost&&performance.now()<deadline)await next();check(lost,'Loss event');ext.restoreContext();deadline=performance.now()+5000;while(!restored&&performance.now()<deadline)await next();check(restored,'Restore event');
   const rebuilt=prepare(gl,captured[5],'rebuilt');startPreparedControllerModels(gl);await finish(gl,rebuilt);check(!preparedControllerModels(gl),'Rebuilt candidate retained');clean(gl);cases.push('pending-device-loss-and-rebuild');
  }
  return{bytesCompared:bytes,heldPartsCompared:staged,frames,cadence,ordinaryEvents,events:events.map(e=>e.event),cases,sourceTicks:captured.map(r=>r.tick)};
 };
}
