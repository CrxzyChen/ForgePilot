import assert from 'node:assert/strict';
export function createPreSubmitObserver(now=()=>performance.now()){
 let active=false,canvas,rows=[],overflow=0,invalid=0,last=-Infinity;
 const add=(sequence,tick,stage,detail)=>{if(rows.length>=32768){overflow++;return;}const at=now();if(!Number.isFinite(at)||at<last||![sequence,tick,stage,detail].every(v=>Number.isSafeInteger(v)&&v>=0)){invalid++;return;}last=at;rows.push([stage,at,sequence,tick,detail]);};
 return{
  begin(target){if(active||!target)throw Error('PRE_SUBMIT_ACTIVE_OR_NO_TARGET');active=true;canvas=target;rows=[];overflow=invalid=0;last=-Infinity;},
  at(target,sequence,tick,stage,detail=0){if(active&&target===canvas)add(sequence,tick,stage,detail);},
  mark(target,identity,stage,detail=0){if(!active||target!==canvas||identity===undefined)return;const lastSlash=identity.lastIndexOf('/'),before=identity.lastIndexOf('/',lastSlash-1),a=identity.slice(before+1,lastSlash),b=identity.slice(lastSlash+1),sequence=Number(a),tick=Number(b);if(before<1||String(sequence)!==a||String(tick)!==b){invalid++;return;}add(sequence,tick,stage,detail);},
  end(){if(!active)throw Error('PRE_SUBMIT_INACTIVE');active=false;canvas=undefined;return{identity:'n08-pre-submit-calls/1',rows,overflow,invalid,retired:true};},
 };
}
export function instrumentPreSubmit(file,source){
 let code=source;const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 const at=(n,detail='0')=>`(globalThis as any).__n08PreSubmit?.at(input.canvas,input.snapshot.sequence,input.snapshot.tick,${n},${detail});\n`;
 const mark=(n,detail='0',canvas='gl.canvas')=>`(globalThis as any).__n08PreSubmit?.mark(${canvas},identity,${n},${detail});\n`;
 if(file==='webgl3d-renderer.ts'){
  for(const [n,anchor]of [[110,'  const camera =\n'],[120,'  const requests:SelectedAnimatedModelRequest[]=[];'],[130,'  const reference=controllerDemandReferences.get(gl)'],[140,'  if(demand){\n'],[150,'  if(selectedActive && input.animationBatch?.enabled!==false){'],[160,'  // The detached transaction owns this list across the draw-ready barrier.']])replace(anchor,at(n)+anchor);
  const anchor="    cpuPhases?.mark('shadow_caster_prepare');";replace(anchor,anchor+'\n'+at(170));
 }else if(file==='webgl-controller-model-resource.ts'){
  for(const[n,anchor]of [[210,'  let packet=packets.get(raw);'],[220,'  const old=states.get(gl),same=old?.generation===generation&&old.resource===resource;'],[230,'  const result=yield* selectedSkinModelsTransaction(']])replace(anchor,mark(n)+anchor);
 }else if(file==='selected-skin-model-resource.ts'){
  replace("  if(requests.length>4096)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');",mark(310,'requests.length')+"  if(requests.length>4096)throw Error('SELECTED_SKIN_BATCH_REQUEST_BUDGET');");
  replace('  finally{paletteBatch.clear();}','  finally{paletteBatch.clear();}\n'+mark(320));
  replace('  const skins=plans.flatMap(plan=>plan.requests.map(item=>item.skin));','  const skins=plans.flatMap(plan=>plan.requests.map(item=>item.skin));\n'+mark(330,'skins.length'));
  replace('    const candidate=state.pool.beginAsyncInstancedBatch(skins,identity,gpuAllowance);','    const candidate=state.pool.beginAsyncInstancedBatch(skins,identity,gpuAllowance);\n'+mark(340));
  replace('  const committed:typeof plans=[];',mark(350)+'  const committed:typeof plans=[];');
  replace('    return results;',mark(360)+'    return results;');
 }else if(file==='selected-skin-output-pool.ts'){
  const anchor='    const task=this.acquireAllSteps(requests,gpuAllowance,true,contiguous,instanced),step=task.next();';
  replace(anchor,mark(410,'requests.length','this.gl.canvas')+anchor+'\n'+mark(420,'step.done?1:0','this.gl.canvas'));
 }else throw Error(file);
 return{code,edits};
}
