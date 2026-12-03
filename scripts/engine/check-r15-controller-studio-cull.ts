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
mkdirSync('artifacts/engine-functional/r15-controller-studio-cull',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-cull/run-')),files:string[]=[];
const baseline='artifacts/engine-functional/R15/controller-studio-cull-before/run-Z9u3wy/result.json';assert.equal(JSON.parse(readFileSync(baseline,'utf8')).status,'PASS');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-studio-cull.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-studio-cull-proof',metafile:true,logLevel:'silent'});
function camera(f:ReturnType<typeof createControllerProjectFixture>,x:number){const object=f.scene.objects.find(o=>o.id==='render:camera')!;object.components.find(c=>c.type==='core:transform3d')!.data.position={x,y:25,z:40};return object;}
function shadow(f:ReturnType<typeof createControllerProjectFixture>,enabled:boolean){let n=0;for(const o of f.scene.objects)for(const c of o.components)if(c.type==='render:directional-light'){c.data.shadowEnabled=enabled;n++;}assert.equal(n,1);}
async function pair(name:string,configure:(f:ReturnType<typeof createControllerProjectFixture>)=>void,ticks:readonly number[]){
 const dir=join(out,name);mkdirSync(dir);const f=createControllerProjectFixture(dir);configure(f);f.put(f.manifest.scene,f.scene);f.put('scripts/runtime.json',f.manifest);
 const host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),frames:RuntimeRenderSnapshot[]=[];
 try{if(ticks.includes(0))frames.push(host.renderSnapshot(1,0)!);for(let tick=1;tick<=Math.max(...ticks);tick++){assert.equal((await host.advance([[]])).failure,null);if(ticks.includes(tick))frames.push(host.renderSnapshot(1,tick)!);}}
 finally{await host.close();}
 const reports=[];
 for(const reference of [false,true]){const output=join(dir,reference?'reference':'normal');mkdirSync(output);const raw=await captureControllerViewport(output,f.root,frames,files,false,reference),r=JSON.parse(readFileSync(raw,'utf8'));
  assert.equal(r.samples.length,ticks.length);assert.equal(r.release.owned,0);assert.deepEqual(r.stable.before.work,r.stable.after.work);assert.deepEqual(r.before,r.after);
  assert.equal(r.samples.at(-1).selected.controllerCull.forcedFullReference,reference);assert(r.samples.every((s:any)=>s.selected.gpu.residentDrawables===128));reports.push({raw,...r});
  assert.equal(r.samples.at(-1).referenceRejections,reference?4:0);
 }
 for(const index of [0,frames.length-1])assert(readFileSync(join(dir,'normal','frame-'+index+'.png')).equals(readFileSync(join(dir,'reference','frame-'+index+'.png'))),'Actual normal cull and forced-full Studio PNG differs');
 files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 return{normal:reports[0],reference:reports[1],actualEndpointPngBytesEqual:true,ticks,sourceTicks:Math.max(...ticks),parentPerformance:'NOT_RUN'};
}
await runEngineGate('R15','r15-render-animation/1','controller-studio-cull','ACTUAL_NORMAL_STUDIO_CONSERVATIVE_MAIN_SHADOW_DEMAND_AND_BOUND_FULL_REFERENCE_PIXELS_PARTIAL_PARENT_PENDING',[
 {id:'normal-hidden0_32_64_96tick-hot-deformation-zero-vs-frozen384-with-identical-reference-pixels',async run(){const r=await pair('hidden',f=>{camera(f,1000);shadow(f,false);},[0,32,64,96]);
  const first=r.normal.samples[0].selected.gpu.deformations,last=r.normal.samples.at(-1).selected.gpu.deformations;assert.equal(first,128);assert.equal(last,first);
  assert.equal(r.normal.samples.at(-1).selected.cadence.residentActors,0);assert(r.normal.samples.at(-1).selected.controllerCull.excludedActors>0);
  assert(r.reference.samples.at(-1).selected.gpu.deformations>r.reference.samples[0].selected.gpu.deformations);
  for(const s of r.normal.samples){assert.equal(s.visibility.mainSubmissions,0);assert.equal(s.visibility.shadowSubmissions,0);}return{...r,baseline,hiddenHotDeformations:0};
 }},
 {id:'main-hidden-directional-shadow-consumers-still-deform-same-geometry0_32_64_96tick',async run(){const r=await pair('shadow-only',f=>{camera(f,1000);shadow(f,true);},[0,32,64,96]);assert(r.normal.samples.at(-1).selected.gpu.deformations>r.normal.samples[0].selected.gpu.deformations);
  for(const s of r.normal.samples){assert.equal(s.visibility.mainSubmissions,0);assert(s.visibility.shadowSubmissions>0);}assert(r.normal.samples.at(-1).selected.controllerCull.shadowConsumers>0);return r;
 }},
 {id:'normal-parent-view-four-materials0_32_64_96tick-main-shadow-reference-pixels-equal',async run(){const r=await pair('parent',()=>{},[0,32,64,96]);for(const s of r.normal.samples){assert(s.visibility.mainSubmissions>0);assert(s.visibility.shadowSubmissions>0);}return r;}},
 {id:'actual-sdk-camera-hide60tick-reappear90tick-authoritative150tick-catches-current-pose',async run(){const r=await pair('reappear',f=>{const o=camera(f,0),c=o.components.find(c=>c.type==='core:transform3d')!;shadow(f,false);f.manifest.systems[0].writable.push({object:o.id,component:c.id});
  const text=readFileSync(join(f.root,'scripts/render-animation.ts'),'utf8');assert(text.includes('onFixedUpdate(ctx){'));f.put('scripts/render-animation.ts',text.replace('onFixedUpdate(ctx){',`onFixedUpdate(ctx){\nif(ctx.tick===60||ctx.tick===90)ctx.writeField('${o.id}','${c.id}','/position/x',ctx.tick===60?1000:0);\n`));
 },[0,59,60,61,75,89,90,91,150]);
  // ctx.tick identifies the source tick; the write is visible in the next commit.
  const sample=(tick:number)=>r.normal.samples.find((s:any)=>s.tick===tick);assert.equal(sample(61).visibility.mainSubmissions,0);assert.equal(sample(75).visibility.mainSubmissions,0);assert.equal(sample(75).selected.gpu.deformations,sample(61).selected.gpu.deformations);assert.equal(sample(89).selected.gpu.deformations,sample(61).selected.gpu.deformations);assert.equal(sample(90).visibility.mainSubmissions,0);
  assert(sample(91).visibility.mainSubmissions>0);assert(sample(150).visibility.mainSubmissions>0);assert(sample(150).selected.actors.every((a:any)=>a.sampledTick===150));return{...r,sdkWriteTicks:[60,90],visibleCommitTicks:[61,91]};
 }}
],['scripts/engine/check-r15-controller-studio-cull.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-CONTROLLER-STUDIO-CULL-CONTRACT.json',baseline],()=>files);
