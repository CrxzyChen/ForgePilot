import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-POSE-LEAD.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-lead-candidate-')),sources=[];
for(const row of spec.sources){
 assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);
 let code=readFileSync(row.path,'utf8').replaceAll('\r\n','\n');const changes=[];
 const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);changes.push([a,b]);};
 if(row.path.endsWith('selected-animation-cadence.ts')){
  patch('  private rows = new Map<string, Row>();',`  private rows = new Map<string, Row>();
  private prepared: {token:object;rows:Map<string,Row>}|undefined;
  /** Reserve exactly one fully admitted, one-frame-leading private sample. */
  prepareNext():object|undefined {
    const pending=this.pending;
    if(this.prepared||!pending||!pending.rows.size||[...pending.decisions.values()].some(d=>d.refresh))return undefined;
    for(const row of pending.rows.values())if(!row.playing||row.cadence===1||row.clockTick===row.sampledTick||pending.frame-row.poseFrame!==row.cadence-1)return undefined;
    const token=Object.freeze({});
    this.prepared={token,rows:new Map([...pending.rows].map(([id,row])=>[id,{...row,poseFrame:pending.frame,sampledTick:row.clockTick}]))};
    return token;
  }
  /** CPU reservation never establishes GPU validity. The caller must still wait. */
  acceptPrepared(token:object):boolean {
    const prepared=this.prepared,pending=this.pending;
    if(!prepared||prepared.token!==token||!pending||pending.rows.size!==prepared.rows.size)return false;
    for(const[id,row]of pending.rows){const source=prepared.rows.get(id);
      if(!source||row.revision!==source.revision||row.cadence!==source.cadence||!row.playing||
        row.clockTick<source.sampledTick||pending.frame<=source.poseFrame||pending.frame-source.poseFrame>=row.cadence)return false;}
    for(const[id,row]of pending.rows){const source=prepared.rows.get(id)!;
      pending.rows.set(id,{...row,poseFrame:source.poseFrame,sampledTick:source.sampledTick});
      pending.decisions.set(id,Object.freeze({refresh:true,cadence:row.cadence,sampledTick:source.sampledTick}));}
    pending.prepared=true;return true;
  }
  discardPrepared():void {this.prepared=undefined;}`);
  patch('        frame: number;','        frame: number;\n        prepared?: boolean;');
  patch('    const { frame, rows, decisions } = this.pending,','    if(this.pending.prepared)this.prepared=undefined;\n    const { frame, rows, decisions } = this.pending,');
  patch('  abort(): void {\n    this.pending = undefined;','  abort(): void {\n    this.prepared=undefined;\n    this.pending = undefined;');
  patch('  clear(): void {\n    this.rows.clear();','  clear(): void {\n    this.prepared=undefined;\n    this.rows.clear();');
 }else if(row.path.endsWith('webgl-controller-model-resource.ts')){
  patch('export function clearWebGlControllerModels(gl:WebGL2RenderingContext){states.delete(gl);}',`type PreparedControllerMetadata={token:object;owner:object;scope:string;inputRevision:string|undefined};
type PreparedController={metadata:PreparedControllerMetadata;task:ReturnType<typeof controllerModelsTransaction>;started:boolean};
const preparedControllers=new WeakMap<WebGL2RenderingContext,PreparedController>();
const completedControllerPreparations=new WeakMap<WebGL2RenderingContext,object>();
export function preparedControllerModels(gl:WebGL2RenderingContext){return preparedControllers.get(gl)?.metadata;}
export function cancelPreparedControllerModels(gl:WebGL2RenderingContext){
 completedControllerPreparations.delete(gl);const row=preparedControllers.get(gl);if(!row)return;preparedControllers.delete(gl);row.task.return(new Map());
}
/** This reserves CPU state only. GPU submission occurs after the current draw fence. */
export function queuePreparedControllerModels(metadata:PreparedControllerMetadata,budget:()=>number,...args:Parameters<typeof controllerModelsTransaction>){
 const gl=args[0];if(preparedControllers.has(gl)||!args[1].length||!args[1].some(r=>r.decision?.refresh))throw Error('NATIVE_CONTROLLER_PREPARED_QUEUE_INVALID');
 const task=(function*(){args[6]=budget();return yield* controllerModelsTransaction(...args);})();
 preparedControllers.set(gl,{metadata,task,started:false});
}
export function startPreparedControllerModels(gl:WebGL2RenderingContext){
 const row=preparedControllers.get(gl);if(!row||row.started)return;
 try{row.started=true;if(row.task.next().done)throw Error('NATIVE_CONTROLLER_PREPARED_SUBMISSION_MISSING');}
 catch(error){cancelPreparedControllerModels(gl);throw error;}
}
export function* completePreparedControllerModels(gl:WebGL2RenderingContext,token:object):Generator<void,void,void>{
 const row=preparedControllers.get(gl);
 if(!row||!row.started||row.metadata.token!==token)throw Error('NATIVE_CONTROLLER_PREPARED_OWNER_INVALID');
 let complete=false;
 try{while(true){const step=row.task.next();if(step.done){complete=true;preparedControllers.delete(gl);completedControllerPreparations.set(gl,token);return;}yield;}}
 finally{if(!complete)cancelPreparedControllerModels(gl);}
}
export function clearWebGlControllerModels(gl:WebGL2RenderingContext){cancelPreparedControllerModels(gl);states.delete(gl);}`);
  patch('demand?:ControllerDemand,identity?:string):Generator', 'demand?:ControllerDemand,identity?:string,preparedToken?:object):Generator');
  patch('if(prior&&d&&!d.refresh&&prior.tick===d.sampledTick)', 'if(prior&&d&&(!d.refresh||(preparedToken!==undefined&&completedControllerPreparations.get(gl)===preparedToken))&&prior.tick===d.sampledTick)');
  patch('  states.set(gl,{generation,resource,actors});', '  states.set(gl,{generation,resource,actors});\n  if(preparedToken!==undefined&&completedControllerPreparations.get(gl)===preparedToken)completedControllerPreparations.delete(gl);');
 }else if(row.path.endsWith('webgl3d-renderer.ts')){
  patch('import {controllerModelsTransaction,prepareWebGlControllerDemand,clearWebGlControllerModels,',
        'import {preparedControllerModels,cancelPreparedControllerModels,queuePreparedControllerModels,startPreparedControllerModels,completePreparedControllerModels,controllerModelsTransaction,prepareWebGlControllerDemand,clearWebGlControllerModels,');
  patch('function cancelWebGlPresentation(canvas:WebGlSurface){',`function cancelWebGlPresentation(canvas:WebGlSurface){
  const preparedGl=ownedContexts.get(canvas);if(preparedGl){cancelPreparedControllerModels(preparedGl);selectedPresenters.get(preparedGl)?.cadence.discardPrepared();}`);
  patch("fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')});", "fence:new ControllerGpuCandidate(drawnGl,identity,{validateAndPublish(){},cancel(){}},undefined,'pending')});\n      startPreparedControllerModels(drawnGl);");
  patch('  selectedDecisions=selectedPresenter.cadence.begin(selectedPresenter.frame,actorInputs);',`  selectedDecisions=selectedPresenter.cadence.begin(selectedPresenter.frame,actorInputs);
  const preparedController=asyncIdentity?preparedControllerModels(gl):undefined;
  let consumePrepared=false;
  if(preparedController){
    consumePrepared=preparedController.owner===input.presentationOwner&&preparedController.scope===presentationScope(input)&&
      preparedController.inputRevision===input.inputPresentationRevision&&selectedPresenter.cadence.acceptPrepared(preparedController.token);
    if(!consumePrepared){cancelPreparedControllerModels(gl);selectedPresenter.cadence.discardPrepared();}
  }`);
  patch('    const prepared=snapshot.payload.controller\n      ?yield* observedPresentation',
        '    if(consumePrepared)yield* observedPresentation(completePreparedControllerModels(gl,preparedController!.token),cpuPhases);\n    const prepared=snapshot.payload.controller\n      ?yield* observedPresentation');
  patch('allowance,cpuPhases,demand,asyncIdentity),cpuPhases)', 'allowance,cpuPhases,demand,asyncIdentity,consumePrepared?preparedController!.token:undefined),cpuPhases)');
  patch("    cpuPhases?.cost('animation_binding',cpuPhases.activeNow()-started);",`    cpuPhases?.cost('animation_binding',cpuPhases.activeNow()-started);
    if(asyncIdentity&&input.presentationOwner&&preservedContexts.get(gl)&&snapshot.payload.controller&&!preparedControllerModels(gl)){
      const token=selectedPresenter.cadence.prepareNext();
      if(token)queuePreparedControllerModels({token,owner:input.presentationOwner,scope:presentationScope(input),inputRevision:input.inputPresentationRevision},
        ()=>256*1024*1024-otherResourceBytes-(instancePool?.report().residentGpuBytes??0)-(shadows.get(gl)?.instanceReport().residentGpuBytes??0)-[...state.meshes.values()].reduce((sum,mesh)=>sum+mesh.count*24,0),
        gl,requests.map(request=>({...request,decision:request.decision?{...request.decision,refresh:true,sampledTick:snapshot.tick}:undefined})),
        snapshot.payload.controller,selectedGeneration,snapshot.sessionId,snapshot.tick,allowance,undefined,demand,asyncIdentity+'/lead');
    }`);
 }else continue; // Pool admission and its original one-candidate rejection stay intact.
 const candidate=join(out,row.path.split(/[\\/]/).at(-1));writeFileSync(candidate,code);
 sources.push({path:row.path,originalSha256:row.sha256,candidate,sha256:hashFile(candidate),changes});
}
const manifest=join(out,'manifest.json');writeFileSync(manifest,JSON.stringify({identity:'n08-pose-lead-candidate/1',contract,contractSha256:hashFile(contract),sources,qualification:'NOT_RUN'},null,2));
console.log(JSON.stringify({manifest}));
