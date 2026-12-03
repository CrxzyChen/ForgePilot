import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
const source='studio/electron/renderer/webgl3d-renderer.ts',out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-preparation-overlap-unit-')),bundle=join(out,'test.mjs');
const built=await build({stdin:{contents:readFileSync(source,'utf8')+'\nexport{drawCompletions,pendingPresentations,waitForPreviousDraw,cancelWebGlPresentation};',resolveDir:resolve('studio/electron/renderer'),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:bundle,metafile:true,logLevel:'silent'});
const api=await import(pathToFileURL(bundle).href);
function fixture(){const canvas={},input={canvas,presentationOwner:{},assetSources:{a:'one'}};let status='pending',polls=0,cancels=0,returns=0,throwCancel=false;const fence={identity:'main',poll:id=>{assert.equal(id,'main');polls++;if(status==='error')throw Error('MAIN_GPU_ERROR');return{status};},cancel:()=>{cancels++;if(throwCancel)throw Error('MAIN_CANCEL_ERROR');}};
 api.drawCompletions.set(canvas,{input,scope:'scope',fence});api.pendingPresentations.set(canvas,{input,scope:'scope',stage:'gpu-pending',task:{return(){returns++;return{done:true,value:[]};}}});
 return{canvas,input,fence,status:v=>status=v,throwCancel:()=>throwCancel=true,counts:()=>({polls,cancels,returns})};}
await runEngineGate('N08','engine-product-development/1','gpu-preparation-overlap','BOUNDED_MAIN_AND_CANDIDATE_BARRIER_OWNERSHIP_NOT_PERFORMANCE',[
 {id:'barrier-yields-once-per-resume-and-preserves-both-owners-until-main-ready',run(){
   const f=fixture();let pauses=0,resumes=0;const barrier=api.waitForPreviousDraw(f.input,'scope',{pause(){pauses++;},resume(){resumes++;}});
   for(let i=0;i<3;i++){assert.deepEqual(barrier.next(),{done:false,value:'gpu-pending'});assert.equal(f.counts().polls,i+1);assert.equal(api.drawCompletions.get(f.canvas).fence,f.fence);assert(api.pendingPresentations.has(f.canvas));}
   f.status('ready');assert.deepEqual(barrier.next(),{done:true,value:undefined});assert.equal(api.drawCompletions.has(f.canvas),false);assert.equal(pauses,3);assert.equal(resumes,3);api.cancelWebGlPresentation(f.canvas);assert.deepEqual(f.counts(),{polls:4,cancels:0,returns:1});return{polls:4,pauses,resumes,pendingCandidatePreserved:true};
 }},
 {id:'scope-owner-resource-boundaries-cancel-prior-main-without-poll',run(){
   for(const[patch,scope]of [[{presentationOwner:{}},'scope'],[{},'other'],[{assetSources:{a:'two'}},'scope']]){const f=fixture();assert.equal(api.waitForPreviousDraw({...f.input,...patch},scope).next().done,true);assert.deepEqual(f.counts(),{polls:0,cancels:1,returns:0});api.cancelWebGlPresentation(f.canvas);assert.equal(f.counts().returns,1);}return{boundaries:3};
 }},
 {id:'poll-failure-and-throwing-main-cancel-still-retire-pending-candidate-once',run(){
   const failed=fixture();failed.status('error');assert.throws(()=>api.waitForPreviousDraw(failed.input,'scope').next(),/MAIN_GPU_ERROR/);api.cancelWebGlPresentation(failed.canvas);assert.deepEqual(failed.counts(),{polls:1,cancels:1,returns:1});
   const cancel=fixture();cancel.throwCancel();assert.throws(()=>api.cancelWebGlPresentation(cancel.canvas),/MAIN_CANCEL_ERROR/);assert.equal(api.drawCompletions.has(cancel.canvas),false);assert.equal(api.pendingPresentations.has(cancel.canvas),false);api.cancelWebGlPresentation(cancel.canvas);assert.deepEqual(cancel.counts(),{polls:0,cancels:1,returns:1});return{pollFailureRetires:true,cleanupFailureRetiresBoth:true};
 }},
],[import.meta.filename,source,'docs/development/contracts/N08-GPU-PREPARATION-OVERLAP.json',...Object.keys(built.metafile.inputs).filter(p=>p!=='<stdin>')],()=>[bundle]);
