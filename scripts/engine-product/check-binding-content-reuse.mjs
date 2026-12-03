/** Real native churn plus complete actor preparation; never an input-latency claim. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {StudioAnimationControlCache as Original} from '../../studio/electron/renderer/studio-animation-control-cache.ts';
import {bindingContentPatches} from './binding-content-patches.mjs';
const contract=resolve('docs/development/contracts/N08-ANIMATION-BINDING-CONTENT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources){assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);}
assert.equal(hashFile(spec.census),spec.censusSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binding-content-check-')),files=[],dependencies=new Set();
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const source=spec.sources[0].path;
let candidateCode=readFileSync(spec.sources[0].snapshot,'utf8').replaceAll('\r\n','\n');
for(const[a,b]of bindingContentPatches){assert.equal(candidateCode.split(a).length,2,a);candidateCode=candidateCode.replace(a,()=>b);}
const candidate=save('candidate.ts',candidateCode),nodeBundle=join(out,'candidate.mjs');files.push(nodeBundle);
const nodeBuild=await build({stdin:{contents:candidateCode,loader:'ts',resolveDir:dirname(source)},outfile:nodeBundle,bundle:true,
 platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',
 plugins:[{name:'shared-receiver-proof',setup(api){api.onResolve({filter:/native-runtime-publication\.ts$/},
 ()=>({path:pathToFileURL(resolve('studio/workspace/native-runtime-publication.ts')).href,external:true}));}}]});
for(const p of Object.keys(nodeBuild.metafile.inputs))if(p!=='<stdin>')dependencies.add(resolve(p));
const {StudioAnimationControlCache:Candidate}=await import(pathToFileURL(nodeBundle).href);
const censusSource=resolve('scripts/engine-product/census-animation-binding-churn.mjs');let census=readFileSync(censusSource,'utf8');
const edits=[];function replace(a,b){assert.equal(census.split(a).length,2,a);census=census.replace(a,()=>b);edits.push({before:a,after:b});}
replace("import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {StudioAnimationControlCache as Candidate} from "+JSON.stringify(pathToFileURL(nodeBundle).href)+";");
replace("const cache=new StudioAnimationControlCache();let state,previous=new Map(),previousObjects=new Set();",
 "const cache=new StudioAnimationControlCache(),candidate=new Candidate(),frames=[];let state,previous=new Map(),previousObjects=new Set();");
replace("const after=cache.actors(drawables,camera,tick,'current-generation');assert.deepEqual(after,before);assert.equal(after.length,32);",
 "const after=cache.actors(drawables,camera,tick,'current-generation');assert.deepEqual(after,before);assert.equal(after.length,32);assert.deepEqual(candidate.actors(drawables,camera,tick,'current-generation'),before);frames.push(drawables);");
replace("writeFileSync(rawPath,JSON.stringify(record));",
 `record.candidateWork=candidate.report();assert.equal(candidate.report().parsed,newKey+changed);assert.equal(candidate.report().contentReused,same);
 assert.equal(candidate.report().entries,128);assert(candidate.report().retainedBytesEstimate<=4*1024*1024);
 globalThis.__n08BindingContent={frames,record,candidate};writeFileSync(rawPath,JSON.stringify(record));`);
replace("'animation-binding-churn','CURRENT_NATIVE137_PUBLICATIONS_EXACT_CONTENT_IDENTITY_NOT_INPUT_QUALIFICATION'",
 "'binding-content-native','ORIGINAL_AND_CANDIDATE137_CURRENT_NATIVE_COMPLETE_ACTOR_PARITY'");
replace('[import.meta.filename,preparedPath,','[import.meta.filename,'+[import.meta.filename,censusSource,contract,nodeBundle,candidate,resolve('scripts/engine-product/binding-content-patches.mjs')].map(p=>JSON.stringify(p)).join(',')+',preparedPath,');
census=census.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(censusSource),f)).href));
const generated=save('native-check.mjs',census);save('native-method.json',JSON.stringify({censusSource,sourceSha256:hashFile(censusSource),edits,generated,sha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
const captured=globalThis.__n08BindingContent;delete globalThis.__n08BindingContent;
assert(captured?.frames.length===137);
const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),base=captured.frames[0].filter(d=>d.animation?.schemaVersion==='1.9.0');
const attempt=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message}};}};
const inputs=[import.meta.filename,contract,...spec.sources.flatMap(s=>[s.path,s.snapshot]),spec.census,
 resolve('scripts/engine-product/binding-content-patches.mjs'),censusSource,candidate,nodeBundle,...dependencies];
await runEngineGate('N08','engine-product-development/1','binding-content-admission','EXACT_PRIVATE_CONTENT_ADMISSION_BOUNDS_ERRORS_AND_LIFETIME',[
 {id:'scalar-shape-signed-zero-private-generic-failure-and-old-output-isolation',run(){
  let comparisons=0;const changes=[
   b=>b.state.positionTick++,b=>b.state.anchorTick++,b=>b.state.speed.numerator=0,b=>b.state.playing=false,b=>b.state.loop=false,
   b=>b.sourceHash='a'.repeat(64),b=>b.sourcePath='animations/changed.animation.json',b=>b.skinId='skin:other',
   b=>b.state.instanceId='animation-instance:other',b=>b.state.clipId='clip:other',b=>b.state.animationId='animation:other',
   b=>b.state.simulationTicksPerSecond=48000,b=>b.state.positionTick=-0,
   b=>b.extra=1,b=>delete b.sourceHash,b=>b.state.extra=1,b=>delete b.state.playing,
   b=>b.state.speed.extra=1,b=>delete b.state.speed.denominator,b=>b.state.speed.denominator=0,
   b=>b.state.positionTick=NaN,b=>b.state.positionTick=Infinity,b=>b.state.anchorTick=-1,b=>b.sourceHash='bad',
   b=>b.state=[],b=>b.state.speed=[],b=>b.schemaVersion='1.8.0',b=>b.descriptorPath='bad',b=>b.state=null,
  ];
  for(const edit of changes)for(const privateInput of [false,true]){
   const a=new Original(),b=new Candidate(),first=own(structuredClone(base[0].animation));
   const before=a.parse(first),after=b.parse(first);assert.deepEqual(after,before);
   const next=structuredClone(base[0].animation);edit(next);const value=privateInput?own(next):next;
   assert.deepEqual(attempt(()=>b.parse(value)),attempt(()=>a.parse(value)));
   assert.deepEqual(after,before);comparisons++;
  }
  const cache=new Candidate(),first=own(structuredClone(base[0].animation)),parsed=cache.parse(first);
  const reversed=Object.fromEntries(Object.entries(structuredClone(first)).reverse());reversed.state=Object.fromEntries(Object.entries(reversed.state).reverse());
  const second=own(reversed);assert.equal(cache.parse(second),parsed);assert.equal(cache.report().entries,1);assert.equal(cache.report().contentReused,1);
  assert(Object.isFrozen(parsed)&&Object.isFrozen(parsed.state)&&Object.isFrozen(parsed.state.speed));
  assert.throws(()=>{parsed.state.speed.denominator=0;});
  const generic=structuredClone(first),a=cache.parse(generic);generic.state.positionTick++;const b=cache.parse(generic);assert.notEqual(a,b);assert.notEqual(a.state.positionTick,b.state.positionTick);
  const invalid=own({...structuredClone(first),extra:1}),before=cache.report();
  assert.throws(()=>cache.parse(invalid),/ANIMATION_SCENE_BINDING_INVALID/);assert.throws(()=>cache.parse(invalid),/ANIMATION_SCENE_BINDING_INVALID/);assert.deepEqual(cache.report(),before);
  return{comparisons,keyOrderReused:true,oldOutputFrozen:true,genericReparsed:true,invalidRetried:true};
 }},
 {id:'canonical-prototype-and-stringify-hooks-do-not-enter-content-index',run(){
  let cases=0;
  for(const target of [Object.prototype,Array.prototype]){
   const descriptor=Object.getOwnPropertyDescriptor(target,'toJSON'),a=new Original(),b=new Candidate();
   const first=own(structuredClone(base[0].animation));a.parse(first);b.parse(first);
   try{
    Object.defineProperty(target,'toJSON',{configurable:true,value:function(){
     return Array.isArray(this)&&this.length===3&&typeof this[0]==='string'&&this[0].startsWith('animations/')?['hook',this[1]]:this;
    }});
    const next=own(structuredClone(base[0].animation)),aa=a.parse(next),bb=b.parse(next);
    assert.deepEqual(bb,aa);assert.equal(b.control(bb),a.control(aa));assert.equal(b.report().contentReused,0);
   }finally{if(descriptor)Object.defineProperty(target,'toJSON',descriptor);else delete target.toJSON;}
   const next=own(structuredClone(base[0].animation)),aa=a.parse(next),bb=b.parse(next);
   assert.equal(b.control(bb),a.control(aa));cases++;
  }
  const stringify=JSON.stringify,a=new Original(),b=new Candidate(),first=own(structuredClone(base[0].animation));
  a.parse(first);b.parse(first);
  try{JSON.stringify=function(value,...args){return Reflect.apply(stringify,JSON,[Array.isArray(value)&&value.length===3?['override',value[1]]:value,...args]);};
   const next=own(structuredClone(base[0].animation)),aa=a.parse(next),bb=b.parse(next);
   assert.equal(b.control(bb),a.control(aa));assert.equal(b.report().contentReused,0);cases++;
  }finally{JSON.stringify=stringify;}
  return{cases,admissionAndRestorationPreserved:true};
 }},
 {id:'complete-actor-errors-dynamic-distance-tick-and-retirement',run(){
  const a=new Original(),b=new Candidate();let comparisons=0;
  for(const edit of [
   r=>r.reverse(),r=>r[0].visible=false,r=>r.splice(0,4),r=>r[1].id=r[0].id,
   r=>r[0].animation.state.anchorTick++,r=>r[0].asset=undefined,r=>r[0].rootMotion={},
   r=>r[0].constraints={},r=>r[0].morph={},r=>r[0].animationLod={},r=>r[0].boneLod={},
   r=>r[0].asset.id={z:1,a:2},r=>r[0].asset.sourceHash='changed',r=>r[0].asset.derivedHash='changed',
  ]){const rows=structuredClone(base);edit(rows);own(rows);assert.deepEqual(attempt(()=>b.actors(rows,[0,2,-40],153,'two')),attempt(()=>a.actors(rows,[0,2,-40],153,'two')));comparisons++;}
  for(const camera of [[0,2,-40],[NaN,0,0],[Infinity,0,0],[],[-0,0,40]])for(const tick of [0,154,5275]){
   const rows=own(structuredClone(base));assert.deepEqual(b.actors(rows,camera,tick,'three'),a.actors(rows,camera,tick,'three'));comparisons++;
  }
  const rows=own(structuredClone(base)),output=b.actors(rows,[0,0,0],1,'one');output[0].revision='changed';output[0].playing=false;
  assert.deepEqual(b.actors(rows,[20,0,0],2,'two'),a.actors(rows,[20,0,0],2,'two'));
  b.actors([],[],3,'two');assert.equal(b.report().entries,0);assert.equal(b.report().semanticEntries,0);assert.equal(b.report().retainedBytesEstimate,0);
  b.actors(rows,[0,0,0],4,'four');b.clear();assert.equal(b.report().entries,0);assert.equal(b.report().semanticEntries,0);assert.equal(b.report().retainedBytesEstimate,0);
  return{comparisons,outputDetached:true,emptyAndClearRetired:true};
 }},
 {id:'bounded-index-relocation-budget-fallback-and-new-owner',run(){
  const cache=new Candidate(),binding=base[0].animation;let first,last;
  for(let i=0;i<4200;i++){const input=structuredClone(binding);input.state.instanceId='animation-instance:capacity-'+i;last=own(input);first??=last;cache.parse(last);}
  const full=cache.report();assert(full.entries<=4096&&full.semanticEntries<=full.entries&&full.retainedBytesEstimate<=4*1024*1024);
  assert(full.entries>0&&full.entries<4200);cache.parse(last);assert.equal(cache.report().parsed,full.parsed+1);
  const count=cache.report().entries,old=cache.parse(first);
  for(let i=0;i<5000;i++)assert.equal(cache.parse(own(structuredClone(first))),old);
  assert.equal(cache.report().entries,count);assert(cache.report().retainedBytesEstimate<=4*1024*1024);
  cache.clear();cache.parse(last);assert.equal(cache.report().entries,1);assert.equal(cache.report().semanticEntries,1);
  const other=new Candidate();other.parse(last);assert.equal(other.report().parsed,1);assert.equal(other.report().contentReused,0);
  return{full,relocations:5000,rowsRemainBounded:true,newOwnerAdmission:true};
 }},
],inputs,()=>files);

// Serialize the exact identity graph, rather than cloning every binding per frame.
const bindings=[],drawables=[],bindingIds=new Map(),drawableIds=new Map();
const frames=captured.frames.map(rows=>rows.map(d=>{
 let id=drawableIds.get(d);if(id!==undefined)return id;id=drawables.length;drawableIds.set(d,id);
 const data={...d};let binding;
 if(d.animation){binding=bindingIds.get(d.animation);if(binding===undefined){binding=bindings.length;bindingIds.set(d.animation,binding);bindings.push(d.animation);}delete data.animation;}
 drawables.push({data,binding});return id;
}));
const graph=save('graph.json',JSON.stringify({bindings,drawables,frames},(_k,v)=>typeof v==='number'&&Object.is(v,-0)?{__n08negativeZero:true}:v));
const renderer=save('renderer.ts',`
import {StudioAnimationControlCache as Original} from ${JSON.stringify(spec.sources[0].snapshot)};
import {StudioAnimationControlCache as Candidate} from ${JSON.stringify(candidate)};
import {createRuntimeRenderPayloadOwner} from ${JSON.stringify(resolve('studio/workspace/native-runtime-publication.ts'))};
import graphRaw from ${JSON.stringify(graph)};
const graph=JSON.parse(JSON.stringify(graphRaw),(_k,v)=>v&&typeof v==='object'&&Object.keys(v).length===1&&v.__n08negativeZero===true?-0:v);
const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),bindings=graph.bindings.map(b=>own(b));
const drawables=graph.drawables.map(r=>own(r.binding===undefined?r.data:{...r.data,animation:bindings[r.binding]}));
const frames=graph.frames.map(ids=>ids.map(i=>drawables[i])),caches=[new Original(),new Candidate()];
const check=(v,m)=>{if(!v)throw Error(m)};
window.runActor=(index,laps)=>{let sum=0;const c=caches[index];for(let n=0;n<laps;n++){c.clear();for(let t=0;t<frames.length;t++){const rows=c.actors(frames[t],[t%3,-0,-40],t,'current-generation');sum+=rows.length+rows[0].revision.length;}}return{sum,work:c.report()};};
window.actorCheck=()=>{for(const c of caches)c.clear();for(let t=0;t<frames.length;t++)check(JSON.stringify(caches[0].actors(frames[t],[t%3,-0,-40],t,'current-generation'))===JSON.stringify(caches[1].actors(frames[t],[t%3,-0,-40],t,'current-generation')),'Actor output mismatch');
 const work=caches.map(c=>c.report());check(work[0].parsed===2180&&work[1].parsed===256&&work[1].contentReused===1924,'Identity graph changed');return{work,frames:frames.length,drawables:drawables.length,bindings:bindings.length};};
window.actorTiming=()=>{window.runActor(0,4);window.runActor(1,4);const rows=[];for(let round=0;round<21;round++){const times=[],sums=[];for(const index of round%2?[1,0]:[0,1]){const at=performance.now();sums[index]=window.runActor(index,4).sum;times[index]=(performance.now()-at)/(4*137);}check(sums[0]===sums[1],'Timing work mismatch');rows.push({round,originalMs:times[0],candidateMs:times[1]});}return rows;};
window.actorDone=()=>{for(const c of caches)c.clear();const reports=caches.map(c=>c.report());check(reports.every(r=>r.entries===0&&r.retainedBytesEstimate===0),'Cache retained');return reports;};
`);
const bundle=join(out,'renderer.js');files.push(bundle);
const browserBuild=await build({entryPoints:[renderer],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',
 plugins:[{name:'snapshot-relative-dependencies',setup(api){api.onLoad({filter:/\.ts$/},args=>{
  if(args.path===candidate||args.path===spec.sources[0].snapshot)return{contents:readFileSync(args.path,'utf8'),loader:'ts',resolveDir:dirname(source)};
 });}}]});
for(const p of Object.keys(browserBuild.metafile.inputs))dependencies.add(resolve(p));
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'electron.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{
 w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});
 const check=await w.webContents.executeJavaScript('window.actorCheck()'),timing=await w.webContents.executeJavaScript('window.actorTiming()');
 w.webContents.debugger.attach('1.3');const sampling={samplingInterval:65536,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true},allocations=[];
 for(const index of [0,1]){await w.webContents.debugger.sendCommand('HeapProfiler.startSampling',sampling);await w.webContents.executeJavaScript('window.runActor('+index+',8)');allocations.push((await w.webContents.debugger.sendCommand('HeapProfiler.stopSampling')).profile);}
 w.webContents.debugger.detach();const disposal=await w.webContents.executeJavaScript('window.actorDone()');
 fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,check,timing,sampling,allocations,disposal}));w.close();app.exit(0);
 }catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','binding-content-electron','ACTUAL_IDENTITY_GRAPH_COMPLETE_ACTOR_PREPARATION_NOT_INPUT_QUALIFICATION',[
 {id:'137-frame-native-identity-graph-alternating21-pairs-and-separate-allocation',run(){
  const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
  save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));
  assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.timing.length,21);
  const median=a=>a.toSorted((a,b)=>a-b)[10],before=median(r.timing.map(x=>x.originalMs)),after=median(r.timing.map(x=>x.candidateMs));
  const bytes=r.allocations.map(p=>{assert(p.samples.length>0);let n=0;const visit=x=>{assert(Number.isFinite(x.selfSize)&&x.selfSize>=0);n+=x.selfSize;for(const c of x.children)visit(c);};visit(p.head);return n;});
  const analysis={originalMedianMs:before,candidateMedianMs:after,reduction:1-after/before,originalAllocationBytes:bytes[0],candidateAllocationBytes:bytes[1],
   allocationReduction:1-bytes[1]/bytes[0],decision:1-after/before>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED',
   candidate,candidateSha256:hashFile(candidate),nativeWork:captured.record.candidateWork,productionChanged:false,qualification:'NOT_RUN'};
  save('analysis.json',JSON.stringify(analysis,null,2));console.log(JSON.stringify({out,...analysis}));return analysis;
 }},
],[...inputs,...dependencies,electron],()=>files);
