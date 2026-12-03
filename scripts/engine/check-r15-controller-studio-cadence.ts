import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-cadence',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-cadence/run-')),files:string[]=[];
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts',
  'studio/electron/model-import-preview-requests.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',
  packages:'external',write:false,outdir:'unused-controller-cadence-deps',metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-studio-cadence','ACTUAL_NORMAL_CONTROLLER_CADENCE_DEVICE_PARTIAL_PARENT_NOT_ACCEPTED',[
  {id:'normal-full32actors-four-parts-distance1_2_4-settle-resident-resource-device-rebuild-and-release',async run(){
    const f=createControllerProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true});
    const snapshots:RuntimeRenderSnapshot[]=[];
    try{for(let tick=1;tick<=176;tick++){
      assert.equal((await host.advance([[]])).failure,null);if(tick<150)continue;
      const source=structuredClone(host.renderSnapshot(1,tick)!);assert.equal(source.payload.controller!.observation.actors.length,32);
      const d=source.payload.drawables.find(d=>d.animation?.schemaVersion==='1.9.0'&&d.animation.state.instanceId==='animation-instance:r15-0');assert(d?.worldMatrix);
      const camera=source.payload.cameras.find(c=>c.space==='3d'&&c.primary);assert(camera?.worldMatrix);
      const distance=tick<159?10:tick<168?20:40,matrix=[...camera.worldMatrix] as typeof camera.worldMatrix;
      for(let axis=0;axis<3;axis++)matrix![12+axis]=d.worldMatrix[12+axis]!+(axis===2?distance:0);
      snapshots.push({...source,payload:{...source.payload,cameras:source.payload.cameras.map(c=>c===camera?{...c,worldMatrix:matrix}:c)}});
    }}finally{await host.close();}
    files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
    const raw=await captureControllerViewport(out,f.root,snapshots,files,true),r=JSON.parse(readFileSync(raw,'utf8'));
    assert.equal(r.samples.length,27);const cadences=new Set<number>(),previous=new Map<string,any>();
    for(const sample of r.samples){
      const metrics=sample.selected,s=snapshots.find(s=>s.tick===sample.tick)!;assert(metrics);
      assert.equal(metrics.cadence.residentActors,32);assert.equal(metrics.cadence.pendingActors,0);assert.equal(metrics.actors.length,32);
      assert.equal(metrics.gpu.residentDrawables,128);assert.equal(metrics.gpu.residentInputKernels,4);
      const camera=s.payload.cameras.find(c=>c.space==='3d'&&c.primary)!.worldMatrix!;
      for(const actor of metrics.actors){const parts=s.payload.drawables.filter(d=>d.animation?.schemaVersion==='1.9.0'&&d.animation.state.instanceId===actor.actor);assert.equal(parts.length,4);
        const distance=Math.min(...parts.map(d=>Math.hypot(...[0,1,2].map(axis=>Math.fround(camera[12+axis]!)-Math.fround(d.worldMatrix![12+axis]!)))));
        const cadence=distance<15?1:distance<30?2:4;assert.equal(actor.cadence,cadence);cadences.add(cadence);
        assert.equal(actor.clockTick,sample.tick);assert.equal(actor.sampledTick,sample.tick,'Full controller latest committed pose did not settle');
        const prior=previous.get(actor.actor);if(prior?.cadence===cadence)assert(actor.poseFrame-prior.poseFrame>=cadence);previous.set(actor.actor,actor);
      }
      assert.equal(sample.visibility.mainCandidates,640);assert.equal(sample.visibility.mainCandidates,sample.visibility.mainCulled+sample.visibility.mainSubmissions);
    }
    assert.deepEqual([...cadences].sort(),[1,2,4]);assert.deepEqual(r.stable.before.work,r.stable.after.work);
    assert.equal(r.stable.before.selected.gpu.deformations,r.stable.after.selected.gpu.deformations);
    assert.equal(r.stable.before.selected.gpu.readbacks,r.stable.after.selected.gpu.readbacks);assert.deepEqual(r.before,r.after);
    assert.equal(r.responses.length,4);assert(r.responses.every((r:any)=>r.controller==='native-controller-resource-preview/1'&&r.guards.length===9));
    assert.equal(r.lifecycle.resized.width,640);assert.equal(r.lifecycle.resized.height,360);assert.equal(r.lifecycle.returned.width,1280);
    assert.equal(r.lifecycle.device.actualDeviceLost,true);assert.equal(r.lifecycle.device.actualDeviceRestored,true);
    assert.equal(r.lifecycle.device.after.selected.gpu.residentDrawables,128);assert.equal(r.lifecycle.device.after.selected.cadence.pendingActors,0);
    assert.deepEqual(r.lifecycle.beforeCalls,r.lifecycle.afterCalls,'Device rebuild re-read authored resources instead of resident verified versions');
    const a=readRgbaCapture(join(out,'before-device.png')),b=readRgbaCapture(join(out,'after-device.png'));assert.deepEqual(a.pixels,b.pixels,'Controller device rebuild changed actual pixels');
    assert.equal(r.release.owned,0);
    const observations=join(out,'cadence.json');writeFileSync(observations,JSON.stringify(r.samples,null,2));files.push(observations);
    return{raw,actualRuntimeTicks:176,normalViewportFrames:27,actors:32,parts:128,groups:[1,2,4],settled:true,
      deviceRebuildPixels:'EXACT_EQUAL',resize:[1280,720,640,360,1280,720],hotStaticUploads:0,deviceSourceReads:0,finalTrackedGpuObjects:0,
      scope:'Actual normal controller consumption with derived presentation camera distance; no SDK camera-write, full frustum deformation culling, reference silhouette or parent720frame budget acceptance.',formalP82_02:'NOT_RUN'};
  }}
],['scripts/engine/check-r15-controller-studio-cadence.ts','scripts/fixtures/controller-viewport-capture.ts',
  'scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',...Object.keys(deps.metafile!.inputs),
  ...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json'],()=>files);
