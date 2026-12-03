import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-studio-cycle-heap-diagnostic',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-cycle-heap-diagnostic/run-')),files:string[]=[];
const source='scripts/fixtures/controller-studio-cycle-capture.ts',original=readFileSync(source,'utf8'),originalHash=hashFile(source);
const needle=' const os=await observeWindowProcesses(survivors,false),summary=summarizeWindowObservation(os);';
assert.equal(original.split(needle).length,2);
const observer=` const {getHeapStatistics}=await import('node:v8');
 if(!w.webContents.debugger.isAttached())w.webContents.debugger.attach('1.3');
 const rendererHeap=await w.webContents.debugger.sendCommand('Runtime.getHeapUsage'),mainHeap=getHeapStatistics(),mainMemory=process.memoryUsage(),activeResourceTypes=process.getActiveResourcesInfo();
 const heap={rendererHeap,mainHeap,mainMemory,activeResourceTypes,scope:'Passive actual owned heaps/resources only. No collectGarbage, heap snapshot, reload, cache clear, changed idle or default performance qualification.'};
`;
let body=original.replace(needle,observer+needle);
const returnNeedle='return{index,full,runtimeIdentity,idle,stopCommandMs,releasedMs,afterRuntimeExit,os,summary};';assert.equal(body.split(returnNeedle).length,2);
body=body.replace(returnNeedle,'return{index,full,runtimeIdentity,idle,stopCommandMs,releasedMs,afterRuntimeExit,os,summary,heap};');
body=body.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,p:string)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const fixture=join(out,'heap-observed-cycle.ts');writeFileSync(fixture,body);files.push(fixture);
await runEngineGate('R15','r15-render-animation/1','studio-cycle-heap-diagnostic','ACTUAL_OWNED_POST_CLOSE_HEAP_OBSERVATION_NOT_DEFAULT_RSS_QUALIFICATION',[
 {id:'same-owned-process-full-parent-three-reopens-passive-node-and-renderer-heap-residency',async run(){
  const module=await import(pathToFileURL(fixture).href),f=createControllerPerformanceProjectFixture(join(out,'project'));
  const raw=await module.captureControllerStudioCycles(join(out,'window'),f.root,files),r=JSON.parse(readFileSync(raw,'utf8'));
  assert.equal(r.status,'PASS');assert.equal(r.cycles.length,3);assert.equal(r.release.owned,0);
  const rows=[r.baseline,...r.cycles].map((c:any)=>{assert(c.full.tick>=720&&c.full.localPresentations>=720);assert.equal(c.idle.gpuObjects,0);assert.equal(c.idle.viewportMounted,false);assert(Number.isFinite(c.heap.rendererHeap.usedSize));assert(Number.isFinite(c.heap.mainHeap.used_heap_size));return{index:c.index,sourceTicks:c.full.tick,presentations:c.full.localPresentations,heap:c.heap,os:c.os,summary:c.summary};});
  const report=join(out,'heaps.json');writeFileSync(report,JSON.stringify({rows,raw,qualification:'NOT_RUN_OBSERVED_HEAP_PATH'},null,2));files.push(report);
  assert.equal(hashFile(source),originalHash);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{report,raw,processIdentities:'Same original owned PID/birth groups',productionAndOriginalCycleFixture:'UNCHANGED',defaultGrowthQualification:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-studio-cycle-heap-diagnostic.ts',source,'scripts/fixtures/controller-live-viewport-capture.ts',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/kernelctl.exe','docs/design/R15-STUDIO-FINAL-PERFORMANCE-DIAGNOSTIC-CONTRACT.json',fixture],()=>files);
