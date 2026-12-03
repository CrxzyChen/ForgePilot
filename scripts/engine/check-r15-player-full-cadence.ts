import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-player-full-cadence',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-player-full-cadence/run-')),files:string[]=[];
const raw=(path:string,value:unknown)=>{writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts','studio/workspace/player-build-service.ts'],bundle:true,packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-native-full-cadence',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','player-full-cadence','ACTUAL_FULL512_32X4_PLAYER_DISTANCES_NOT600_FRAME_QUALIFICATION',[
  ...([{z:0,cadence:1},{z:20,cadence:2},{z:40,cadence:4}] as const).map(({z,cadence})=>({
    id:'ordinary-full512_32x4-player-distance-cadence-'+cadence,
    run(){
      files.push(verifiedRustRegression().report);
      const destination=join(output,'cadence-'+cadence);mkdirSync(destination);
      const fixture=createSelectedRenderAnimationFixture(destination);
      const camera=fixture.scene.objects.find(o=>o.id==='render:camera')!;
      camera.components.find(c=>c.type==='core:transform3d')!.data.position={x:0,y:2,z};
      fixture.put(fixture.manifest.scene,fixture.scene);
      const pkg=prepareNativePlayerPackage(fixture.root,{id:'fixture:r15-full-cadence',name:'Neutral full cadence',version:'1'},fixture.manifest.scene,'0.4.0-preview.1').payload;
      const packagePath=raw(join(fixture.root,'player-full-cadence.json'),pkg);files.push(...fixture.files);
      // All32 authored actor positions retained. The three cameras put every
      // actor in one exact15/30m bucket, without changing geometry or clocks.
      const distances=fixture.scene.objects.filter(o=>/^actor:\d+$/u.test(o.id)).map(o=>{
        const p=o.components.find(c=>c.type==='core:transform3d')!.data.position as {x:number;y:number;z:number};
        return Math.hypot(p.x,p.y-2,p.z-z);
      });assert.equal(distances.length,32);
      assert(distances.every(d=>(d<15?1:d<30?2:4)===cadence));
      const capture=join(destination,'player.png');
      const run=spawnSync(resolve('target/debug/ai-game-player.exe'),['--package',packagePath,'--smoke','3','--smoke-tick','96','--smoke-capture',capture],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:24*1024*1024});
      raw(join(destination,'process.json'),{exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
      assert(!run.error);assert.equal(run.status,0,run.stderr);files.push(capture);
      const report=JSON.parse(run.stdout);assert.equal(report.framesPresented,3);assert.equal(report.drawableCount,640);assert.equal(report.capturedGpuFrame,true);
      const resources=report.staticMeshResources,work=resources.selectedAnimationCadence.work;
      assert.equal(resources.selectedAnimationCadence.residentActors,32);
      // The first of three final surface presents reuses Tick96 preparation;
      // two further renderer calls repeat that clock. Cadence1 has already
      // sampled96; cadence2/4 settle their last held pose on frame96.
      assert.equal(work.presentedFrames,98);assert.equal(work.actorsConsidered,98*32);
      assert.equal(work.actorRefreshes,(cadence===1?96:96/cadence+1)*32);
      assert.equal(work.heldPoses,work.actorsConsidered-work.actorRefreshes);assert.equal(work.lastFrameActors,32);
      assert.equal(resources.selectedAnimationResources.work.sourceReads,1);assert.equal(resources.selectedAnimationResources.work.meshReads,4);
      assert.equal(resources.animationReadWork.physicalReads,5);
      return {fullTopology:640,staticMeshes:512,actors:32,partsPerActor:4,camera:{x:0,y:2,z},distanceRange:[Math.min(...distances),Math.max(...distances)],cadence,authoritativeTargetTick:96,actualWindowSurfaceFrames:3,completedRendererFrames:98,work,sourceReads:1,meshReads:4,scope:'All32 basic2 actors and512 static meshes, actual ordinary Player window and GPU. Captures freeze at96 before walk switch;96 committed-tick render preparations plus2 final repeats are counted separately from3 surface presents. No controller3 or600-frame budget qualification'};
    }
  }))
],[...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),'scripts/engine/check-r15-player-full-cadence.ts','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','target/debug/ai-game-player.exe','target/debug/game-runtime.exe'],()=>files);
