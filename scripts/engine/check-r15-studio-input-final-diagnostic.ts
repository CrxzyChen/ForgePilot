import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-studio-input-final-diagnostic',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-input-final-diagnostic/run-')),files:string[]=[];
const sourceFixture='scripts/fixtures/controller-live-viewport-capture.ts',sourceDiagnostic='scripts/fixtures/controller-live-cost-diagnostic.ts';
const before=Object.fromEntries([sourceFixture,sourceDiagnostic].map(p=>[p,hashFile(p)]));
const rebase=(body:string,source:string)=>body.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,p:string)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const diagnostic=join(out,'input-stage-observer.ts'),fixture=join(out,'input-observed-fixture.ts');
const original=readFileSync(sourceDiagnostic,'utf8'),needle='tick>=120&&tick<720',replacement='tick>=720&&tick<1440';assert.equal(original.split(needle).length,2);
writeFileSync(diagnostic,rebase(original.replace(needle,replacement),sourceDiagnostic));
const originalFixture=readFileSync(sourceFixture,'utf8'),importNeedle="from'./controller-live-cost-diagnostic.ts'";assert.equal(originalFixture.split(importNeedle).length,2);
writeFileSync(fixture,rebase(originalFixture.replace(importNeedle,'from '+JSON.stringify(pathToFileURL(diagnostic).href)),sourceFixture));
files.push(diagnostic,fixture);
await runEngineGate('R15','r15-render-animation/1','studio-input-final-diagnostic','PASSIVE_ORIGINAL_INPUT_STAGE_OBSERVATION_NOT_DEFAULT_PERFORMANCE_QUALIFICATION',[
 {id:'original120transitions-post720-native-main-renderer-publication-and-composed-pixel-timeline',async run(){
  const module=await import(pathToFileURL(fixture).href),f=createControllerInputProjectFixture(join(out,'project'));
  const raw=await module.captureLiveControllerViewport(join(out,'window'),f.root,files,f.pixelAnchor,true),r=JSON.parse(readFileSync(raw,'utf8'));
  assert.equal(r.status,'PASS');assert.equal(r.inputPixel.samples.length,120);assert(r.profile.progress.tick>=720);assert.equal(r.release.owned,0);assert.equal(r.liveCostDiagnostic.truncated,false);
  const main=JSON.parse(readFileSync(join(out,'window/main-cost.json'),'utf8')),worker=JSON.parse(readFileSync(join(out,'window/worker-cost.json'),'utf8'));
  assert.equal(main.truncated,false);assert.equal(worker.truncated,false);
  const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
  const stages=(data:any)=>Object.fromEntries(Object.entries(data.stages).map(([stage,value])=>{const v=value as any;return[stage,{rows:v.rows.length,meanMs:v.rows.length?v.rows.reduce((n:number,r:any)=>n+r.elapsedMs,0)/v.rows.length:null,p95Ms:v.rows.length?percentile(v.rows.map((r:any)=>r.elapsedMs),.95):null,scope:'Observed nested wall intervals, not exclusive CPU'}];}));
  const timeline=r.inputPixel.samples.map((sample:any)=>{const commit=r.profile.publications.find((p:any)=>p.tick>sample.ack.tick&&p.arrivedEpochMs>=sample.beganEpochMs),draw=commit&&r.profile.rows.find((p:any)=>p.tick>=commit.tick&&p.completedEpochMs>=commit.arrivedEpochMs);return{index:sample.index,value:sample.value,ackTick:sample.ack.tick,ackMs:sample.ackMs,totalMs:sample.elapsedMs,captureMs:sample.pixel.observerMs,commitTick:commit?.tick,commandToPublicationMs:commit?commit.arrivedEpochMs-sample.beganEpochMs:null,publicationToDrawMs:draw&&commit?draw.completedEpochMs-commit.arrivedEpochMs:null,drawToPixelMs:draw?sample.pixelEpochMs-draw.completedEpochMs:null,scope:'First following ordered publication/draw timestamps are diagnostic bounds, not proof that a particular marker was applied; final actual pixel still verified.'};});
  const report=join(out,'diagnosis.json');writeFileSync(report,JSON.stringify({main:stages(main),worker:stages(worker),timeline,inputP95Ms:percentile(timeline.map((r:any)=>r.totalMs),.95),clockCalibration:r.clockCalibration,raw,qualification:'NOT_RUN'},null,2));files.push(report);
  for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{report,raw,actualTransitions:120,defaultInputQualification:'NOT_RUN_OBSERVED_PATH',productionAndOriginalFixture:'UNCHANGED'};
 }}
],['scripts/engine/check-r15-studio-input-final-diagnostic.ts',sourceFixture,sourceDiagnostic,...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/kernelctl.exe','docs/design/R15-STUDIO-FINAL-PERFORMANCE-DIAGNOSTIC-CONTRACT.json',diagnostic,fixture],()=>files);
