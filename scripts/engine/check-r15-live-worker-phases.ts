import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-live-worker-phases',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-live-worker-phases/run-')),files:string[]=[];
const source='scripts/fixtures/controller-live-viewport-capture.ts',diagnosticSource='scripts/fixtures/controller-live-cost-diagnostic.ts',before=Object.fromEntries([source,diagnosticSource].map(p=>[p,hashFile(p)]));
const fixture=join(out,'observed-fixture.ts'),diagnostic=join(out,'worker-phase-observer.ts');
const rebase=(body:string,p:string)=>body.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,v:string)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(p),v)).href));
let body=readFileSync(diagnosticSource,'utf8');
const addImports="import{NativeWorldProjection}from${path('studio/presentation/native-world-projection.ts')};import{NativeControllerRenderProjection}from${path('studio/presentation/native-controller-render-projection.ts')};\n";
const needle=body.includes("${common}\r\nconst originalRecord")?"${common}\r\nconst originalRecord":"${common}\nconst originalRecord";assert.equal(body.split(needle).length,2);
body=body.replace(needle,addImports+"${common}\ninline(NativeWorldProjection.prototype,'applyTransferredRecords','worker.world.applyTransferred',function(){return this.tick});\ninline(NativeControllerRenderProjection.prototype,'update','worker.render.update',args=>args[0]?.tick);\ninline(NativeControllerRenderProjection.prototype,'poseRequests','worker.render.poseRequests',args=>args[0]?.tick);\ninline(NativeControllerRenderProjection.prototype,'acceptControllerPacket','worker.render.acceptPacket',args=>args[0]?.observation?.tick);\nconst decoded=NativeRuntimeClient.prototype.requestDecoded;NativeRuntimeClient.prototype.requestDecoded=function(command,decode,installed){const wrap=fn=>value=>{const began=performance.now();try{return fn(value)}finally{record('worker.native.ownerDecode',began,sourceOf(command?.request?.expected_tick),'RETURNED','INLINE_NESTED_WALL_NOT_EXCLUSIVE_CPU')}};return decoded.call(this,command,wrap(decode),installed?{...installed,decode:wrap(installed.decode)}:undefined);};\nconst originalRecord");
body=body.replace('tick>=120&&tick<720','tick>=720&&tick<1440');writeFileSync(diagnostic,rebase(body,diagnosticSource));
let fixtureBody=readFileSync(source,'utf8');const importNeedle="from'./controller-live-cost-diagnostic.ts'";assert.equal(fixtureBody.split(importNeedle).length,2);fixtureBody=fixtureBody.replace(importNeedle,'from '+JSON.stringify(pathToFileURL(diagnostic).href));writeFileSync(fixture,rebase(fixtureBody,source));files.push(fixture,diagnostic);
await runEngineGate('R15','r15-render-animation/1','live-worker-phases','PASSIVE_ORIGINAL_METHODS_FULL_INPUT_WORKER_DIAGNOSTIC_NOT_DEFAULT_QUALIFICATION',[
 {id:'actual120transitions-fullparent-world-update-controller-request-acceptance-and-native-owner-decode-wall',async run(){
  const module=await import(pathToFileURL(fixture).href),f=createControllerInputProjectFixture(join(out,'project'));
  const raw=await module.captureLiveControllerViewport(join(out,'window'),f.root,files,f.pixelAnchor,true),r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.status,'PASS');assert.equal(r.inputPixel.samples.length,120);assert.equal(r.release.owned,0);
  const workerPath=join(out,'window/worker-cost.json'),worker=JSON.parse(readFileSync(workerPath,'utf8'));assert.equal(worker.truncated,false);
  const summaries=Object.fromEntries(Object.entries(worker.stages).map(([key,s]:[string,any])=>{const times=s.rows.map((r:any)=>r.elapsedMs).sort((a:number,b:number)=>a-b);return[key,{samples:times.length,meanMs:times.length?times.reduce((n:number,v:number)=>n+v,0)/times.length:null,p95Ms:times[Math.ceil(times.length*.95)-1]??null}];}));
  const report=join(out,'worker-phases.json');writeFileSync(report,JSON.stringify({raw,workerPath,summaries,scope:'Passive wrappers preserve original method receiver/arguments/results/errors; decoder wrapper preserves original synchronous callback; nested wall intervals are not additive/exclusive CPU or default qualification.'},null,2));files.push(report);
  for(const[p,h]of Object.entries(before))assert.equal(hashFile(p),h);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,report,workerPath,qualification:'NOT_RUN_OBSERVED_PATH',productionAndOriginalFixture:'UNCHANGED'};
 }}
],['scripts/engine/check-r15-live-worker-phases.ts',source,diagnosticSource,fixture,diagnostic,'docs/design/R15-STUDIO-FINAL-PERFORMANCE-DIAGNOSTIC-CONTRACT.json',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','target/release/ai-game-player.exe'],()=>files);
