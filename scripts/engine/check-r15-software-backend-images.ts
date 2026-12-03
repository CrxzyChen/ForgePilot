import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {referenceScene} from './software-reference-scene.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
const baselinePath='artifacts/engine-functional/R15/software-whole-image-before/run-Mmd28w/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(baseline.status,'PASS');for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h);
const d=baseline.cases[0].details,snapshots=JSON.parse(readFileSync(d.snapshots,'utf8')) as RuntimeRenderSnapshot[];
mkdirSync('artifacts/engine-functional/r15-software-backend-images',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-software-backend-images/run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe');
const manifest=JSON.parse(readFileSync(join(d.root,'scripts/runtime.json'),'utf8'));
const compiled=prepareNativePlayerPackage(d.root,{id:'fixture:r15-software-reference',name:'Full parent reference',version:'1'},manifest.scene,'functional-r15');
assert.equal(compiled.payload.runtime.native.version,'native-player/13');
const packagePath=join(d.root,'software-reference-player.json');writeFileSync(packagePath,JSON.stringify(compiled.payload));files.push(packagePath);
const deps=await build({entryPoints:['scripts/engine/check-r15-software-backend-images.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-software-reference-deps',metafile:true,logLevel:'silent'});
function compare(reference:Uint8Array,actual:Uint8Array,width:number,height:number,clear:readonly number[]){
 assert.equal(actual.length,reference.length);let foreground=0,square=0,large=0,intersection=0,union=0;
 for(let p=0;p<width*height;p++){
  const bg=clear.slice(0,3).map(v=>Math.round(v*255)),a=[0,1,2].some(c=>Math.abs(reference[p*4+c]!-bg[c]!)>8),b=[0,1,2].some(c=>Math.abs(actual[p*4+c]!-bg[c]!)>8);
  if(a&&b)intersection++;if(!a&&!b)continue;union++;foreground++;let max=0;
  for(let c=0;c<3;c++){const delta=reference[p*4+c]!-actual[p*4+c]!;square+=delta*delta;max=Math.max(max,Math.abs(delta));}if(max>contract.budgets.pixelComparison.largeErrorThreshold)large++;
 }
 assert(foreground>10000);return {foregroundPixels:foreground,channelRmse:Math.sqrt(square/(foreground*3)),largeErrorFraction:large/foreground,silhouetteIou:intersection/union};
}
await runEngineGate('R15','r15-render-animation/1','software-backend-images','ACTUAL_FULL_PARENT_TEN_EPOCHS_INDEPENDENT_SOFTWARE_COLOR_REFERENCE_SHADOW_MASK_COMPARISON_NOT_RUN',snapshots.map(snapshot=>({
 id:'independent-software-studio-player-full-parent-color-epoch-'+snapshot.tick,async run(){
  const dir=join(out,'tick-'+snapshot.tick);mkdirSync(dir);const reference=referenceScene(d.root,snapshot);
  assert.deepEqual([reference.counters.staticDrawables,reference.counters.animatedDrawables,reference.counters.followers,reference.counters.animatedCorners],[512,128,32,49152]);
  const png=join(dir,'software.png');writeFileSync(png,modelPng(1280,255,720,[0,0,0],(x,y)=>{const i=(y*1280+x)*4;return [reference.rgba[i]!,reference.rgba[i+1]!,reference.rgba[i+2]!];}));files.push(png);
  const studioReport=await captureControllerViewport(join(dir,'studio'),d.root,[snapshot],files),studio=JSON.parse(readFileSync(studioReport,'utf8'));
  assert.equal(studio.samples.length,1);assert.equal(studio.release.owned,0);assert.equal(studio.samples[0].selected.actors.length,32);
  const playerPng=join(dir,'player.png'),r=spawnSync(player,['--package',packagePath,'--smoke','10','--smoke-tick',String(snapshot.tick),'--smoke-capture',playerPng],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  const process=join(dir,'player-process.json');writeFileSync(process,JSON.stringify({exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr}));files.push(process);assert.equal(r.status,0,r.stdout+r.stderr);assert(!r.error);files.push(playerPng);
  const receipt=JSON.parse(r.stdout.trim());assert.equal(receipt.ticksExecuted,snapshot.tick);assert.equal(receipt.framesPresented,10);assert.equal(receipt.drawableCount,672);assert.equal(receipt.controllerWindowConstruction.residentOutputsAfterClose,0);
  const results=[];for(const[backend,path]of[['Studio',join(dir,'studio','frame-0.png')],['Player',playerPng]]){
   const actual=readRgbaCapture(path!);assert.equal(actual.width,1280);assert.equal(actual.height,720);
   const measured=compare(reference.rgba,actual.pixels,1280,720,snapshot.payload.cameras[0]!.clearColor!);
   results.push({backend,...measured,status:measured.channelRmse<=8&&measured.largeErrorFraction<=.02&&measured.silhouetteIou>=.98?'PASS':'FAIL'});
  }
  const report=join(dir,'comparison.json');writeFileSync(report,JSON.stringify({tick:snapshot.tick,results,referenceCounters:reference.counters,referenceMain:reference.main,referenceShadow:reference.shadow,shadowMaskComparison:'NOT_RUN'},null,2));files.push(report);
  assert(results.every(r=>r.status==='PASS'),JSON.stringify(results));return {tick:snapshot.tick,results,report,studioReport,player:process,referenceCounters:reference.counters,shadowMaskComparison:'NOT_RUN'};
 }
})),['scripts/engine/check-r15-software-backend-images.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),player,'target/debug/game-runtime.exe','docs/design/R15-INDEPENDENT-SOFTWARE-WHOLE-IMAGE-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json',baselinePath,...Object.keys(baseline.artifactHashes)],()=>files);
