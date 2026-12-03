import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {captureMaterialViewport} from '../fixtures/material-viewport-capture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-studio-full-cadence',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-full-cadence/run-')),files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/fixtures/material-viewport-capture.ts',
  'studio/electron/renderer/EngineViewport.tsx','studio/workspace/project-session-service.ts',
  'scripts/engine/selected-render-animation-fixture.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-studio-cadence',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-selected-full-cadence',
  'ACTUAL_STUDIO_FULL512_32X4_CAMERA_DISTANCE_CADENCE_NOT_PARENT_ACCEPTANCE',[{
  id:'real-viewport1_2_4-actor-parts-latest-pose-settle-static-no-work-and-release',
  async run(){
    const regression=verifiedRustRegression();files.push(regression.report,...regression.runs.map((r:{log:string})=>r.log));
    const fixture=createSelectedRenderAnimationFixture(output);files.push(...fixture.files);
    const session=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true});
    const snapshots:RuntimeRenderSnapshot[]=[];
    try{
      for(let tick=1;tick<=176;tick++){
        assert.equal((await session.advance([[]])).failure,null);
        if(tick<150)continue;
        const source=structuredClone(session.renderSnapshot(1,tick)!);
        assert.equal(source.payload.drawables.length,640);
        const drawables=source.payload.drawables.filter(d=>
          d.animation?.schemaVersion==='1.9.0'&&d.animation.state.instanceId==='animation-instance:r15-0');
        assert.equal(drawables.length,4);
        const distance=tick<159?10:tick<168?20:40;
        const origin=drawables[0]!.worldMatrix!.slice(12,15);
        const camera=source.payload.cameras.find(c=>c.space==='3d'&&c.primary)!;
        const matrix=[...camera.worldMatrix!] as typeof camera.worldMatrix;
        for(let axis=0;axis<3;axis++) matrix![12+axis]=origin[axis]!+(axis===2?distance:0);
        const snapshot:RuntimeRenderSnapshot={...source,payload:{...source.payload,drawables:source.payload.drawables,
          cameras:source.payload.cameras.map(c=>c===camera?{...c,worldMatrix:matrix}:c)}};
        snapshots.push(snapshot);raw('sdk-slice-'+tick,snapshot);
      }
    }finally{await session.close();}
    const studio=await captureMaterialViewport(output,fixture,snapshots,files,raw,'game',false,true);
    assert.equal(studio.samples.length,27);
    assert.equal(studio.modelReads,4);assert.equal(studio.animationReads,4);assert.equal(studio.textReads,4);
    assert.equal(studio.assetReads,1);assert.equal(studio.animationMaximum,1);
    const rows=[];
    const previous=new Map<string,any>(),seenCadences=new Set<number>();
    for(const sample of studio.samples){
      const metrics=sample.selectedAnimation;
      assert(metrics);assert.equal(metrics.cadence.residentActors,32);
      assert.equal(metrics.cadence.pendingActors,0);assert.equal(metrics.cadence.lastFrameActors,32);
      assert.equal(metrics.actors.length,32);assert(metrics.gpu.allocations>=4);
      assert(metrics.gpu.residentUniqueOutputs>=4&&metrics.gpu.residentUniqueOutputs<=128);
      assert.equal(metrics.gpu.residentDrawables,128);
      const snapshot=snapshots.find(s=>s.tick===sample.tick)!;
      const camera=snapshot.payload.cameras.find(c=>c.space==='3d'&&c.primary)!.worldMatrix!;
      const actorRows=[];
      for(const actor of metrics.actors){
        const parts=snapshot.payload.drawables.filter(d=>d.animation?.schemaVersion==='1.9.0'&&d.animation.state.instanceId===actor.actor);
        assert.equal(parts.length,4);
        const distance=Math.min(...parts.map(d=>Math.hypot(...[0,1,2].map(axis=>Math.fround(camera[12+axis]!)-Math.fround(d.worldMatrix![12+axis]!)))));
        const cadence=distance<15?1:distance<30?2:4;seenCadences.add(cadence);
        assert.equal(actor.cadence,cadence);assert.equal(actor.clockTick,sample.tick);
        assert.equal(actor.sampledTick,sample.tick,'Full topology left held old pose after settling');
        const prior=previous.get(actor.actor);if(prior&&prior.cadence===cadence)assert(actor.poseFrame-prior.poseFrame>=cadence);
        previous.set(actor.actor,actor);actorRows.push({...actor,distance});
      }
      const visibility=sample.visibilityLastFrame;assert.equal(visibility.mainCandidates,640);
      assert.equal(visibility.mainCandidates,visibility.mainCulled+visibility.mainSubmissions);
      assert.equal(visibility.shadowCandidates,visibility.shadowCulled+visibility.shadowSubmissions);
      rows.push({tick:sample.tick,actors:actorRows,visibility,completedRafDraws:metrics.cadence.presentedFrames});
    }
    assert.equal(studio.stable.animationAfter.gpu.deformations,studio.stable.animationBefore.gpu.deformations);
    assert.equal(studio.stable.animationAfter.gpu.readbacks,studio.stable.animationBefore.gpu.readbacks);
    assert.deepEqual(studio.stable.before,studio.stable.after);
    assert.equal(studio.release.owned,0);
    assert.deepEqual([...seenCadences].sort(),[1,2,4]);raw('actual-cadence-observations',rows);
    return {actualFreshAuthoritativeSdkTicks:176,ordinaryEngineViewportCaptures:27,
      displayTopology:'All512static plus32 semantic actors with4parts each; original full source retained',cadenceGroups:[1,2,4],
      framesPerGroup:9,latestHeldPoseSettled:true,coldAnimationWorkers:4,coldModelWorkers:4,
      stableAdditionalGpuWork:0,finalOwnedGpuObjectsIncludingShaders:0,
      cameraScope:'Derived presentation camera distance profiles from real committed SDK snapshots; not guest camera-write or controller3 admission proof',scheduling:'Normal EngineViewport requestAnimationFrame coalescence; no feature switch or alternative renderer',
      rendererCompletionCounter:'GPU issue/composite completion perRAF; OS scanout/video-latency measurement is separate',
      full600FrameQualification:'NOT_RUN'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-selected-studio-full-cadence.ts',
  'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json',
  'docs/design/R15-SELECTED-ANIMATION-BINDING-CONTRACT.json',
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
