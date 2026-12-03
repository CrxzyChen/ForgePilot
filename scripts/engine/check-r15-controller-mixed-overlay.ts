import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';import {join,resolve} from 'node:path';
import {build} from 'esbuild';import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {createSpriteProject} from './sprite-project-fixture.ts';import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
import {runEngineGate} from './evidence.ts';import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';import {rustInputs} from '../r10/architecture-rust-regression.ts';
mkdirSync('artifacts/engine-functional/r15-controller-mixed-overlay',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-mixed-overlay/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-mixed-overlay.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:'unused-controller-mixed-overlay',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-mixed-overlay','ADDITIVE_ACTUAL_CONTROLLER_AND_SPRITE_OVERLAY_REGRESSION_NOT_PARENT_PERFORMANCE',[{id:'ordinary-controller-source7-thirtytwo-followers-and64-atlas-sprites-final-linear-overlay-two-host-parity',async run(){
 const f=createControllerAttachmentProjectFixture(join(out,'controller')),sprites=createSpriteProject(join(out,'sprites'));
 const scene=structuredClone(f.scene),spriteScene=structuredClone(sprites.scene),manifest=structuredClone(f.manifest);
 const camera=spriteScene.objects.find(o=>o.id==='fixture:camera')!;camera.id='fixture:camera2d';camera.name= camera.id;
 const overlap=spriteScene.objects.find(o=>o.id==='fixture:sprite-0')!;
 overlap.components[0]!.data.position={x:0,y:0};overlap.components[1]!.data.layer=-100;overlap.components[1]!.data.size={x:4,y:4};overlap.components[1]!.data.tint='#80808080';
 scene.space='mixed';scene.objects.push(...spriteScene.objects.map(o=>({...o,order:o.order+2000})));
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...sprites.manifest.builtin_components])];
 const catalog=JSON.parse(readFileSync(join(f.root,'assets/resources.json'),'utf8')),images=JSON.parse(readFileSync(join(sprites.root,'assets/resources.json'),'utf8'));
 for(const resource of images.resources){copyFileSync(join(sprites.root,resource.projectPath),join(f.root,resource.projectPath));catalog.resources.push(resource);}
 f.put('assets/resources.json',catalog);f.put(manifest.scene,scene);f.put('scripts/runtime.json',manifest);
 const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-controller-mixed',name:'Controller mixed regression',version:'1'},manifest.scene,'functional-r15'),packagePath=join(f.root,'mixed-player.json');writeFileSync(packagePath,JSON.stringify(compiled.payload));
 const snapshots=[],host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true});
 try{for(let tick=1;tick<=300;tick++){assert.equal((await host.advance([[]])).failure,null);if([1,135,300].includes(tick)){
  const snapshot=host.renderSnapshot(1,tick)!;assert.equal(snapshot.payload.drawables.length,736);assert.equal(snapshot.payload.controller!.observation.actors.length,32);
  assert.equal(snapshot.payload.drawables.filter(d=>d.space==='2d').length,64);assert.equal(snapshot.payload.cameras.filter(c=>c.primary).length,2);snapshots.push(snapshot);
 }}}finally{await host.close();}
 const comparisons=[];
 for(const snapshot of snapshots){
  const dir=join(out,'tick-'+snapshot.tick);mkdirSync(dir);const studio=await captureControllerViewport(dir,f.root,[snapshot],files),r=JSON.parse(readFileSync(studio,'utf8'));
  assert.equal(r.release.owned,0);assert.equal(r.samples[0].selected.gpu.residentDrawables,128);
  const png=join(dir,'player.png'),player=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',packagePath,'--smoke','10','--smoke-tick',String(snapshot.tick),'--smoke-capture',png],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  const processPath=join(dir,'player.process.json');writeFileSync(processPath,JSON.stringify({exit:player.status,error:player.error?.message,stdout:player.stdout,stderr:player.stderr}));files.push(processPath);
  assert(!player.error);assert.equal(player.status,0,player.stdout+player.stderr);const receipt=JSON.parse(player.stdout);assert.equal(receipt.drawableCount,736);assert.equal(receipt.controllerWindowConstruction.residentOutputsAfterClose,0);files.push(png);
  const a=readRgbaCapture(png),b=readRgbaCapture(join(dir,'frame-0.png'));assert.equal(a.width,1280);assert.equal(a.height,720);assert.equal(b.width,a.width);assert.equal(b.height,a.height);
  let squared=0,large=0,foregroundSquared=0,union=0,intersection=0,foregroundLarge=0;
  for(let pixel=0;pixel<a.width*a.height;pixel++){
   let activeA=false,activeB=false,local=0,max=0;
   for(let lane=0;lane<3;lane++){const left=a.pixels[pixel*4+lane],right=b.pixels[pixel*4+lane],difference=left-right;local+=difference*difference;max=Math.max(max,Math.abs(difference));activeA||=Math.abs(left-a.pixels[lane])>8;activeB||=Math.abs(right-b.pixels[lane])>8;}
   squared+=local;if(max>32)large++;if(activeA||activeB){union++;foregroundSquared+=local;if(max>32)foregroundLarge++;}if(activeA&&activeB)intersection++;
  }
  assert(union>10000);const comparison={tick:snapshot.tick,rmse:Math.sqrt(squared/(a.width*a.height*3)),foregroundRmse:Math.sqrt(foregroundSquared/(union*3)),largeFraction:large/(a.width*a.height),foregroundLargeFraction:foregroundLarge/union,silhouetteIou:intersection/union};
  comparisons.push(comparison);const progress=join(out,'comparisons.json');writeFileSync(progress,JSON.stringify(comparisons));if(!files.includes(progress))files.push(progress);
  assert(comparison.rmse<=8&&comparison.foregroundRmse<=8&&comparison.largeFraction<=.02&&comparison.foregroundLargeFraction<=.02&&comparison.silhouetteIou>=.98,JSON.stringify(comparison));
 }
 files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 return{actualSourceTicks:300,actors:32,parts:128,followers:32,static:512,sprites:64,comparisons,trackedAfterClose:0,scope:'Fresh supplemental mixed source7 fixture under current strict compiler and both normal hosts. Not a change to frozen512/32 performance workload, not independent raster reference or parent qualification.'};
}}],['scripts/engine/check-r15-controller-mixed-overlay.ts','docs/design/R15-CONTROLLER-MIXED-ADMISSION-CONTRACT.json','docs/design/R15-OWNED-FINAL-COMPOSITE-CONTRACT.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','target/debug/kernelctl.exe'],()=>files);
