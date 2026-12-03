import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-cull-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-cull-before/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-studio-cull-baseline.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-studio-cull-baseline',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-studio-cull-before','BASELINE',[
 {id:'actual-normal-far-camera-no-shadow0_32_64_96ticks-still-deforms-with-zero-consumers-before-conservative-cull',async run(){
  const f=createControllerProjectFixture(out),camera=f.scene.objects.find(o=>o.id==='render:camera')!;
  camera.components.find(c=>c.type==='core:transform3d')!.data.position={x:1000,y:25,z:40};
  let lights=0;for(const o of f.scene.objects)for(const c of o.components)if(c.type==='render:directional-light'){c.data.shadowEnabled=false;lights++;}assert.equal(lights,1);f.put(f.manifest.scene,f.scene);
  const host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),frames:RuntimeRenderSnapshot[]=[];
  try{frames.push(host.renderSnapshot(1,0)!);for(let tick=1;tick<=96;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick%32===0)frames.push(host.renderSnapshot(1,tick)!);}}
  finally{await host.close();}
  const raw=await captureControllerViewport(out,f.root,frames,files),r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.samples.length,4);
  for(const sample of r.samples){assert.equal(sample.visibility.mainSubmissions,0);assert.equal(sample.visibility.shadowSubmissions,0);assert.equal(sample.selected.gpu.residentDrawables,128);}
  const before=r.samples[0].selected.gpu.deformations,after=r.samples[3].selected.gpu.deformations;assert(after>before,'Baseline no longer exhibits hidden hot deformation');assert.equal(r.release.owned,0);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,ticks:96,observedTicks:[0,32,64,96],mainSubmissions:0,shadowSubmissions:0,initialDeformations:before,finalDeformations:after,hiddenHotDeformations:after-before,afterImplementation:'NOT_RUN',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-studio-cull-baseline.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-CONTROLLER-STUDIO-CULL-CONTRACT.json'],()=>files);
