import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
const source='studio/electron/renderer/webgl3d-renderer.ts',out=mkdtempSync(resolve('artifacts/engine-product/N08/draw-backpressure-unit-')),bundle=join(out,'test.mjs');
const b=await build({stdin:{contents:readFileSync(source,'utf8')+'\nexport {drawCompletions,completePreviousDraw,cancelWebGlPresentation};',resolveDir:resolve('studio/electron/renderer'),loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:bundle,metafile:true,logLevel:'silent'});
const api=await import(pathToFileURL(bundle).href);
function fixture(){const canvas={},input={canvas,presentationOwner:{},assetSources:{a:'one'}};let polls=0,cancels=0,status='pending';const fence={identity:'frame',poll:id=>{assert.equal(id,'frame');polls++;if(status==='error')throw Error('GPU_FAILED');return{status};},cancel:()=>cancels++};api.drawCompletions.set(canvas,{input,scope:'scope',fence});return{canvas,input,fence,counts:()=>({polls,cancels}),status:value=>status=value};}
await runEngineGate('N08','engine-product-development/1','draw-backpressure','ONE_MAIN_DRAW_COMPLETION_OWNER_NOT_PERFORMANCE',[
 {id:'pending-remains-single-owner-until-signal',run(){const f=fixture();assert.equal(api.completePreviousDraw(f.input,'scope'),false);assert.equal(api.completePreviousDraw(f.input,'scope'),false);assert.equal(api.drawCompletions.get(f.canvas).fence,f.fence);f.status('ready');assert.equal(api.completePreviousDraw(f.input,'scope'),true);assert.equal(api.drawCompletions.has(f.canvas),false);assert.equal(api.completePreviousDraw(f.input,'scope'),true);assert.deepEqual(f.counts(),{polls:3,cancels:0});return f.counts();}},
 {id:'owner-scope-and-resource-change-cancel-without-poll',run(){for(const [patch,scope]of [[{presentationOwner:{}},'scope'],[{},'changed'],[{assetSources:{a:'new'}},'scope']]){const f=fixture();assert.equal(api.completePreviousDraw({...f.input,...patch},scope),true);assert.deepEqual(f.counts(),{polls:0,cancels:1});assert.equal(api.drawCompletions.has(f.canvas),false);}return{boundaries:3};}},
 {id:'failure-and-explicit-disposal-retire-once',run(){const f=fixture();f.status('error');assert.throws(()=>api.completePreviousDraw(f.input,'scope'),/GPU_FAILED/u);assert.equal(api.drawCompletions.has(f.canvas),false);api.cancelWebGlPresentation(f.canvas);assert.deepEqual(f.counts(),{polls:1,cancels:1});const d=fixture();api.cancelWebGlPresentation(d.canvas);api.cancelWebGlPresentation(d.canvas);assert.deepEqual(d.counts(),{polls:0,cancels:1});return{failureRetired:true,disposeIdempotent:true};}},
],[import.meta.filename,source,'docs/development/contracts/N08-DRAW-BACKPRESSURE.json',...Object.keys(b.metafile.inputs).filter(p=>p!=='<stdin>')],()=>[bundle]);
