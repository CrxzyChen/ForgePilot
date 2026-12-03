import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const proofPath='artifacts/engine-functional/r15-player-render-phase-observer/v1/phase-source-diff.json',proof=JSON.parse(readFileSync(proofPath,'utf8'));
for(const[p,h]of Object.entries(proof.originalHashes))assert.equal(hashFile(p),h);
for(const[p,h]of Object.entries(proof.generatedHashes))if(!p.endsWith('Cargo.lock'))assert.equal(hashFile(p),h);
const defaults=['target/debug/game-runtime.exe','target/debug/ai-game-player.exe','target/release/game-runtime.exe','target/release/ai-game-player.exe'];
const before=Object.fromEntries(defaults.map(p=>[p,hashFile(p)])),accepted=JSON.parse(readFileSync('artifacts/engine-functional/R15/selected-release-frames/run-mBbnEu/result.json','utf8'));
for(const p of defaults.filter(p=>p.includes('/release/')))assert.equal(hashFile(p),accepted.hashes[resolve(p)]??accepted.hashes[p]);
const binary='target/release/ai-game-player-render-phase-observer.exe';
mkdirSync('artifacts/engine-functional/r15-player-render-phase-diagnostic',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-player-render-phase-diagnostic/run-')),files:string[]=[];
const raw=(name:string,data:unknown)=>{const path=join(out,name+'.json');writeFileSync(path,JSON.stringify(data,null,2));files.push(path);return path;};
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','player-render-phase-diagnostic','OBSERVED_ORIGINAL_FULL_BASIC2_PHASE_CLOCKS_NOT_DEFAULT_QUALIFICATION',[
 {id:'full640drawables120warm600frames-ordinary-loop-residency-acquire-encoding-submit-phase-cpu-observation',run(){
  assert.equal(proof.reverseByteEqualityWithOrdinaryRun,true);assert.equal(proof.cycleWrapperRemoved,true);
  const fixture=createSelectedRenderAnimationFixture(out);files.push(...fixture.files);
  const args=['--package',fixture.packagePath,'--native-window-input-trace','--profile-frames','720'],run=spawnSync(resolve(binary),args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:64*1024*1024});
  raw('process',{command:[resolve(binary),...args],exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});assert(!run.error);assert.equal(run.status,0,run.stderr);
  const reports=run.stdout.split(/\r?\n/u).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line)),report=reports.find(r=>r.kind==='ai-game-player/window-smoke');assert(report);assert.equal(report.framesPresented,720);assert.equal(report.drawableCount,640);assert.equal(report.renderer,'wgpu-surface');
  const frames=report.frameTimings.slice(120,720);assert.equal(frames.length,600);
  const stages=['items_camera_and_lighting','residency_animation_materials_instances','surface_acquire','record_shadow_main_and_capture','submit_and_present'];
  const measurements=stages.map(stage=>{const values=frames.map((frame:any)=>{assert.deepEqual(frame.renderPhases.map((row:any)=>row.stage),stages);const value=frame.renderPhases.find((row:any)=>row.stage===stage).elapsedMs;assert(Number.isFinite(value)&&value>=0);return value;});return{stage,meanMs:values.reduce((a:number,b:number)=>a+b,0)/values.length,p95Ms:percentile(values,.95),maxMs:Math.max(...values)};});
  const summary=raw('phases',{cpuP95Ms:percentile(frames.map((f:any)=>f.hostRenderMs),.95),measurements,frames,warmFrames:120,measuredFrames:600,sourceTicks:report.ticksExecuted,originalHandlerIncludesAllStages:true,defaultQualification:'NOT_RUN_SEPARATE_DIAGNOSTIC_BIN'});
  for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);return{summary,measurements,defaultBinariesUnchanged:true,sourceBodyOnlyPassivePhaseClocks:true,originalDefaultBudgetFailure:'P82-01-C4 17.0553ms versus16.7ms retained',qualification:'NOT_RUN'};
 }}
],[proofPath,...Object.keys(proof.originalHashes),...Object.keys(proof.generatedHashes),binary,...defaults,'scripts/engine/prepare-player-render-phase-observer.ts','scripts/engine/check-r15-player-render-phase-diagnostic.ts'],()=>files);
