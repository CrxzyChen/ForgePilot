/** Second diagnostic: split active preparation and post-signal native calls. */
import assert from 'node:assert/strict';
import {basename} from 'node:path';
import {instrument as chainInstrument,appendix} from './ordinary-frame-chain-observer.mjs';
export {appendix};
export function instrument(file,source){
 const original=chainInstrument(file,source);let code=(original?.code??source).replaceAll('\r\n','\n');
 const changes=[...(original?.changes??[])],t='(globalThis as any).__n08FrameChain';
 const patch=(a,b)=>{assert.equal(code.split(a).length,2,basename(file)+': '+a);code=code.replace(a,()=>b);changes.push([a,b]);};
 const mark=(anchor,name)=>patch(anchor,`${t}.event('phase-${name}');${anchor}`);
 switch(basename(file)){
  case 'webgl3d-renderer.ts':
   mark('  const matrixFrame = new StudioFrameMatrixCache','numeric-owner');
   mark('  const state = states.get(gl) ?? createState(gl);','resource-retention');
   mark('  const camera =\n','camera-actor-setup');
   mark('  const otherResourceBytes = assertViewportResourceBudget(','resource-budget');
   mark('  const requests:SelectedAnimatedModelRequest[]=[];','controller-requests');
   mark('  const reference=controllerDemandReferences.get(gl)','controller-demand');
   mark('  selectedDecisions=selectedPresenter.cadence.begin','cadence-decisions');
   mark('  const animationBytes = (selectedActive','animation-budget');
   mark('    const prepared=snapshot.payload.controller','controller-transaction');
   mark('  const prepareShadowCasters = (): ShadowCaster[] => {','post-controller-shadow-plan');
   break;
  case 'controller-gpu-candidate.ts':
   patch('const error=this.gl.getError();',`const error=${t}.call('completion-get-error',()=>this.gl.getError());`);
   patch('      this.releaseFence();',`      ${t}.call('completion-delete-sync',()=>this.releaseFence());`);
   break;
  case 'selected-skin-model-resource.ts':
   patch('try{plans=requests.map(request=>modelPlan(gl,request,paletteBatch));}',`try{plans=${t}.call('skin-model-plans',()=>requests.map(request=>modelPlan(gl,request,paletteBatch)));}`);
   break;
  case 'selected-skin-output-pool.ts':
   mark('    const basePayload=this.payloadBytes-(this.certificate?.gpuBytes??0);','pool-cpu-admission');
   mark('    let grewStaging=false;','pool-gpu-setup');
   mark('          const storage=instanced','pool-skin-submit');
   mark('          candidateArena={storage,rows:0};','pool-after-skin-submit');
   break;
  default:break;
 }
 return changes.length?{code,changes}:undefined;
}
