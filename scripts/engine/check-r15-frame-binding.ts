import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-frame-binding',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-frame-binding/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts',
  'studio/workspace/project-session-service.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-frame-binding',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','selected-frame-binding',
  'ACTUAL_CPU_BINDING_SLICE_NO_GPU_OR_PARENT_ACCEPTANCE',[{
  id:'verified-mapped-source-exact-input-sharing-invalid-pose-pressure-and-frame-release',
  async run(){
    files.push(verifiedRustRegression().report);
    const fixture=createSelectedRenderAnimationFixture(output);files.push(...fixture.files);
    const session=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true});
    let snapshot;
    try{
      for(let tick=0;tick<150;tick++)assert.equal((await session.advance([[]])).failure,null);
      snapshot=session.renderSnapshot(1,150)!;assert.equal(snapshot.payload.drawables.length,640);
    }finally{await session.close();}
    const manifest=raw('fixture',{root:fixture.root,snapshot:raw('sdk150',snapshot)});
    const run=spawnSync('cargo',['test','--locked','-p','ai-game-player','--bin','ai-game-player',
      'animation_frame_binding::tests::exact_verified_binding_reuse_pose_identity_pressure_and_frame_release',
      '--','--ignored','--exact','--test-threads=1'],{windowsHide:true,encoding:'utf8',timeout:120000,
      maxBuffer:16*1024*1024,env:{...process.env,AIGAME_SELECTED_RESIDENCY_FIXTURE:manifest}});
    raw('actual-process',{exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
    assert(!run.error);assert.equal(run.status,0,run.stdout+run.stderr);
    assert.match(run.stdout,/1 passed; 0 failed; 0 ignored/u);
    return {actualFreshSdkTicks:150,explicitCpuCases:1,explicitSkips:0,
      actualCompatibleBindings:32,initialBindingsPrepared:1,bindingsReused:31,
      exactUncachedVerticesAndPalette:true,changedPoseAndVerifiedRowsMiss:true,
      invalidPoseSkinMeshPartRejected:true,pressureFallbackExact:true,frameReleaseVerified:true,
      pureCpuOnly:true,parentP82Acceptance:'NOT_RUN',full600FrameQualification:'SEPARATE_MEASUREMENT'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-frame-binding.ts','docs/design/R15-SELECTED-FRAME-BINDING-CONTRACT.json',
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
