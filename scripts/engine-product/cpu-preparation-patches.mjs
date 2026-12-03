import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {hashFile} from '../engine/evidence.ts';

export function cpuPreparationPatches(enabled){
 const spec=JSON.parse(readFileSync('docs/development/contracts/N08-CPU-PREPARATION-AHEAD.json','utf8'));
 const source=resolve('studio/electron/renderer/webgl3d-renderer.ts'),frozen=spec.snapshots.find(r=>r.source===source);
 assert(frozen);assert.equal(hashFile(source),frozen.sha256);assert.equal(hashFile(frozen.snapshot),frozen.sha256);
 const text=readFileSync(source,'utf8').replaceAll('\r\n','\n');
 const start=text.indexOf('  const requests:SelectedAnimatedModelRequest[]=[];'),end=text.indexOf('  const reference=controllerDemandReferences.get(gl)',start);assert(start>0&&end>start);
 return [
 ['type PendingPresentation=',`import {ControllerCpuPreparation,collectControllerRequests} from './controller-cpu-preparation.ts';
import {checkCpuPreparation} from '../../../scripts/engine-product/cpu-preparation-browser-check.mjs';
const cpuPreparations=new WeakMap<WebGlSurface,ControllerCpuPreparation>();
let cpuTestInput:WebGl3DInput|undefined,cpuTestOpen=true;
Object.assign(globalThis,{__n08CpuPreparationCheck:()=>{const input=cpuTestInput;cpuTestInput=undefined;cpuTestOpen=false;return checkCpuPreparation(input);},
 __n08CpuPreparationReport:()=>{const canvas=document.querySelector<HTMLCanvasElement>('.game-runtime-editor .engine-viewport-webgl');return{enabled:${enabled},work:canvas?cpuPreparations.get(canvas)?.report()??null:null};}});
type PendingPresentation=`],
 ['function cancelWebGlPresentation(canvas:WebGlSurface){', 'function cancelWebGlPresentation(canvas:WebGlSurface){\n  cpuPreparations.get(canvas)?.clear();'],
 ['  if(!completePreviousDraw(input,scope)){nextPresentations.add(input.canvas);return\'pending\';}',`  if(!completePreviousDraw(input,scope)){
    if(${enabled}){const numeric=numericOwners.get(gl);
      if(numeric?.generation===JSON.stringify([input.snapshot.sessionId,input.snapshot.generation,input.snapshot.payload.activeSceneId])){
        if(pendingPresentations.has(input.canvas))throw Error('CPU_PREPARATION_GPU_OVERLAP');
        let preparation=cpuPreparations.get(input.canvas);if(!preparation){preparation=new ControllerCpuPreparation();cpuPreparations.set(input.canvas,preparation);}
        preparation.prepare(input,numeric.controllerBounds);
      }
    }
    nextPresentations.add(input.canvas);return'pending';
  }`],
 [text.slice(start,end),`  if(cpuTestOpen)cpuTestInput=input;
  const {requests,controllerDrawables}=selectedActive&&input.animationBatch?.enabled!==false
    ? cpuPreparations.get(canvas)?.take(input,numericOwner?.controllerBounds)??collectControllerRequests(input,resources,animated)
    : {requests:[],controllerDrawables:new Map<string,RuntimeDrawableProjection>()};
`],
 ];
}
