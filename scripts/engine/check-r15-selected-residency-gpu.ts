import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-selected-residency-device',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-selected-residency-device/run-')),
  files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts',
  'studio/workspace/project-session-service.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-selected-device',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','selected-residency-device',
  'ACTUAL_DERIVED_GPU_SLICE_NOT_PARENT_ACCEPTANCE',[
  {id:'actual1_2_4-cadence-hit-validation-version-pin-generation-removal-budget-and-device-recovery',
  async run(){
    const regression=verifiedRustRegression();files.push(regression.report,...regression.runs.map((r:{log:string})=>r.log));
    const fixture=createSelectedRenderAnimationFixture(output);files.push(...fixture.files);
    const session=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true});
    let snapshot;
    try{
      for(let tick=0;tick<150;tick++)assert.equal((await session.advance([[]])).failure,null);
      snapshot=session.renderSnapshot(1,150)!;
      assert.equal(snapshot.payload.drawables.length,640);
      assert.equal(snapshot.payload.drawables.filter(d=>d.animation?.schemaVersion==='1.9.0').length,128);
    }finally{await session.close();}
    const snapshotFile=raw('sdk150',snapshot),device=join(output,'device');mkdirSync(device);
    const fixtureFile=raw('device-fixture',{root:fixture.root,snapshot:snapshotFile});
    const run=spawnSync('cargo',['test','--locked','-p','ai-game-player','--bin','ai-game-player',
      'animation_selected_residency_test::selected_residency_cadence_validation_generation_release_budget_and_device',
      '--','--ignored','--exact','--test-threads=1','--nocapture'],{
      windowsHide:true,encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024,
      env:{...process.env,AIGAME_SELECTED_RESIDENCY_FIXTURE:fixtureFile,AIGAME_SELECTED_RESIDENCY_OUTPUT:device}});
    raw('actual-device-process',{exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
    assert(!run.error);assert.equal(run.status,0,run.stdout+run.stderr);
    assert.match(run.stdout,/1 passed; 0 failed; 0 ignored/u);
    const proof=JSON.parse(readFileSync(join(device,'selected-residency-gpu.json'),'utf8'));
    files.push(...readdirSync(device).map(path=>join(device,path)));
    assert.equal(proof.status,'PASS');assert.equal(proof.scenarios.length,4);
    assert.deepEqual(proof.scenarios.slice(0,3).map((r:any)=>r.cadence),[1,2,4]);
    assert(proof.scenarios.slice(0,3).every((r:any)=>r.dynamicHotAdditionalReads===0
      &&r.sameTickAndPausedAdditionalDeformations===0&&r.malformedResidentInputsRejected===2));
    assert.equal(proof.scenarios[3].actualDeviceGeneration,2);
    assert.equal(proof.scenarios[3].deviceAdditionalCpuReads,0);
    const submissions=JSON.parse(readFileSync(join(device,'empty-submission-parity.json'),'utf8'));
    assert.equal(submissions.status,'PASS');assert.equal(submissions.pixelsExact,true);
    assert.equal(submissions.records.length,4);
    assert.deepEqual(submissions.records.map((r:any)=>[r.exactBounds,r.forceOriginal]),
      [[false,true],[false,false],[true,true],[true,false]]);
    assert(submissions.records.every((r:any)=>r.frames===2&&r.submitted>0));
    for(let i=0;i<4;i+=2){const original=submissions.records[i],optimized=submissions.records[i+1];
      assert.equal(original.emptySkipped,0);
      assert.equal(optimized.submitted+optimized.emptySkipped,original.submitted);
      if(original.exactBounds)assert.equal(optimized.emptySkipped,0);
      else assert(optimized.emptySkipped>0&&optimized.submitted<original.submitted);
    }
    return {actualFreshSdkTicks:150,actualExplicitGpuCases:1,explicitSkips:0,scenarios:proof.scenarios,
      emptySubmissionParity:submissions,
      actualSurfaceFrames:0,offscreenCompletedDynamicFramesPerDistance:9,
      frameTerminology:'The underlying Renderer.render completion counter also serves offscreen captures; these device slices are not displayed window frames.',
      scope:'Actual Player renderer device slice1actor/4parts plus full512/32x4 two-frame submission pixel parity, including exact-bounds fallback; separate ordinary windows/two-host images',
      globalFixtureIgnores:'REMAIN_UNACCEPTED',full600FrameQualification:'NOT_RUN'};
  }},
  {id:'original1_8-frame-integrity-pressure-inventory-assertions-remain-executed',run(){
    const pressure=join(output,'pressure');mkdirSync(pressure);
    const run=spawnSync('cargo',['test','--locked','-p','ai-game-player','--bin','ai-game-player',
      'animation_frame_io::pressure_tests::frame_read_pressure_and_inventory_are_fail_closed',
      '--','--ignored','--exact','--test-threads=1'],{windowsHide:true,encoding:'utf8',timeout:120000,
      maxBuffer:16*1024*1024,env:{...process.env,AIGAME_FRAME_PRESSURE_OUTPUT:pressure}});
    raw('original-pressure-process',{exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
    assert(!run.error);assert.equal(run.status,0,run.stdout+run.stderr);
    assert.match(run.stdout,/1 passed; 0 failed; 0 ignored/u);
    const path=join(pressure,'pressure.json'),records=JSON.parse(readFileSync(path,'utf8'));files.push(path);
    assert.equal(records.length,6);assert(records.every((r:{passed:boolean})=>r.passed));
    assert.deepEqual(records.map((r:{case:string})=>r.case),
      ['unchanged','changed','missing','reread-changed','entry-boundary','entry-overflow']);
    return {actualOriginalCaseExecuted:1,pressureScenarios:6,skips:0,
      policy:'Original physical checks preserved;1.9 pinned residency has a distinct explicit contract'};
  }}
], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-selected-residency-gpu.ts',
  'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json',
  'docs/design/R15-SELECTED-ANIMATION-BINDING-CONTRACT.json',
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
