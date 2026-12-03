import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-live-renderer-phases',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-live-renderer-phases/run-')),files:string[]=[];
const source='scripts/fixtures/controller-live-viewport-capture.ts',before=hashFile(source),fixture=join(out,'observed-fixture.ts');
let body=readFileSync(source,'utf8');
for(const [needle,replacement] of [
 ['import{webGlSelectedAnimationWork}', 'import{webGlSelectedAnimationWork,observeWebGlCpuPhases,webGlCpuPhases}'],
 ["if(c)c.dataset.measureControllerCallbacks='true';", "if(c){c.dataset.measureControllerCallbacks='true';if(current?.tick>=720)observeWebGlCpuPhases(c);}"],
 ['return{rows,publications,interrupted,observedCpuMs', 'return{cpuPhases:canvas()?webGlCpuPhases(canvas()):undefined,rows,publications,interrupted,observedCpuMs'],
] as const){assert.equal(body.split(needle).length,2,needle);body=body.replace(needle,replacement);}
body=body.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,p:string)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
writeFileSync(fixture,body);files.push(fixture);
await runEngineGate('R15','r15-render-animation/1','live-renderer-phases','PASSIVE_ACTUAL_FULL_INPUT_PATH_PHASE_DIAGNOSTIC_NOT_DEFAULT_QUALIFICATION',[
 {id:'original120transitions-source720-fullparent-normal-GPU-transaction-phase-observation',async run(){
  const module=await import(pathToFileURL(fixture).href),f=createControllerInputProjectFixture(join(out,'project'));
  const raw=await module.captureLiveControllerViewport(join(out,'window'),f.root,files,f.pixelAnchor),r=JSON.parse(readFileSync(raw,'utf8'));
  assert.equal(r.status,'PASS');assert.equal(r.inputPixel.samples.length,120);assert(r.profile.progress.tick>=720);assert.equal(r.release.owned,0);
  const phases=r.profile.cpuPhases;assert(phases.length>0&&phases.length<=128);assert(phases.every((p:any)=>Number.isFinite(p.elapsedMs)&&p.elapsedMs>=0));
  const summaries:Record<string,unknown>={};
  const pc=(v:number[])=>v.sort((a,b)=>a-b)[Math.ceil(v.length*.95)-1];
  for(const group of ['phases','subcosts'])for(const key of new Set<string>(phases.flatMap((r:any)=>Object.keys(r[group])))){
   const values=phases.map((r:any)=>r[group][key]??0);summaries[group+'.'+key]={meanMs:values.reduce((n:number,v:number)=>n+v,0)/values.length,p95Ms:pc(values)};
  }
  const report=join(out,'phases.json');writeFileSync(report,JSON.stringify({raw,summaries,phases,inputP95Ms:pc(r.inputPixel.samples.map((s:any)=>s.elapsedMs)),scope:'Existing opt-in phase observer, source>=720; nested wall intervals not additive exclusive CPU; original default timing qualifier unchanged.'},null,2));files.push(report);
  assert.equal(hashFile(source),before);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,report,samples:phases.length,qualification:'NOT_RUN_OBSERVED_PATH',productionAndOriginalFixture:'UNCHANGED'};
 }}
],['scripts/engine/check-r15-live-renderer-phases.ts',source,fixture,'docs/design/R15-STUDIO-FINAL-PERFORMANCE-DIAGNOSTIC-CONTRACT.json',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe'],()=>files);
