import assert from'node:assert/strict';import{mkdirSync,mkdtempSync,readdirSync}from'node:fs';import{join,resolve}from'node:path';import{pathToFileURL}from'node:url';import{build}from'esbuild';
import{StudioPresentationMatrixCache,StudioPresentationFrustumCache}from'../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import{conservativeFrustumVisible}from'../../studio/engine-math/conservative-frustum.ts';
import{createControllerAttachmentProjectFixture}from'./controller-attachment-project-fixture.ts';
import{NativeProjectSession}from'../../studio/workspace/project-session-service.ts';import{nativeRuntimeEvidenceSources}from'../r10/native-runtime-sources.ts';import{runEngineGate}from'./evidence.ts';
import type{RuntimeDrawableProjection}from'../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-studio-numeric-cache',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-numeric-cache/run-')),bundle=join(out,'original.mjs'),files:string[]=[bundle];
const deps=await build({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],outfile:bundle,bundle:true,format:'esm',platform:'node',packages:'external',metafile:true,logLevel:'silent'});
const{drawableModelMatrix}=await import(pathToFileURL(bundle).href)as typeof import('../../studio/electron/renderer/webgl3d-renderer.ts');
await runEngineGate('R15','r15-render-animation/1','studio-numeric-cache','ACTUAL_SOURCE_PURE_NUMERIC_CACHES_ORIGINAL_ORACLES_NOT_GPU_OR_PERFORMANCE',[
 {id:'actual672-drawables-exact-f64-matrix-isolation-change-removal-capacity-and-independent-generation',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true});let first:RuntimeDrawableProjection[],last:RuntimeDrawableProjection[];
  try{first=[...host.renderSnapshot(1,0)!.payload.drawables];for(let i=0;i<135;i++)assert.equal((await host.advance([[]])).failure,null);last=[...host.renderSnapshot(1,135)!.payload.drawables];}finally{await host.close();}
  files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  assert.equal(first.length,672);const cache=new StudioPresentationMatrixCache(drawableModelMatrix),scratch=new Float32Array(16);
  cache.begin();for(const d of first){assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix!,scratch),drawableModelMatrix(d));scratch[12]=999;}cache.finish();assert.equal(cache.report().prepared,672);
  cache.begin();for(const d of structuredClone(first))assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix!,scratch),drawableModelMatrix(d));cache.finish();assert.equal(cache.report().prepared,0);assert.equal(cache.report().reused,672);
  cache.begin();for(const d of last)assert.deepEqual(cache.getInto(d.id,d,'world',d.worldMatrix!,scratch),drawableModelMatrix(d));cache.finish();assert(cache.report().reused>=512);assert(cache.report().prepared>0);
  const d=structuredClone(last[0]!),normal=[...d.worldMatrix!]as NonNullable<RuntimeDrawableProjection['worldMatrix']>;cache.begin();cache.getInto(d.id,d,'world',normal,scratch);
  const tiny={...d,worldMatrix:[...normal]as typeof normal};tiny.worldMatrix[12]+=1e-12;const before=cache.report().prepared;assert.deepEqual(cache.getInto(d.id,tiny,'world',tiny.worldMatrix,scratch),drawableModelMatrix(tiny));assert.equal(cache.report().prepared,before+1);
  for(const change of[NaN,Infinity,1e40]){const bad={...d,worldMatrix:[...normal]as typeof normal};bad.worldMatrix[0]=change;assert.throws(()=>cache.getInto(d.id,bad,'world',bad.worldMatrix,scratch));}
  const singular={...d,worldMatrix:[...normal]as typeof normal};singular.worldMatrix[0]=singular.worldMatrix[1]=singular.worldMatrix[2]=0;assert.throws(()=>cache.getInto(d.id,singular,'world',singular.worldMatrix,scratch));
  assert.throws(()=>cache.getInto(d.id,d,'world',normal,new Float32Array(15)));assert.deepEqual(cache.getInto(d.id,d,'world',normal,scratch),drawableModelMatrix(d));cache.finish();assert.equal(cache.report().entries,1);
  cache.begin();cache.finish();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  cache.begin();for(let i=0;i<4200;i++)cache.getInto('drawable:pressure-'+i,d,'world',normal,scratch);cache.finish();assert.equal(cache.report().entries,4096);assert(cache.report().retainedBytesEstimate<=4*1024*1024);cache.clear();assert.equal(cache.report().entries,0);
  const next=new StudioPresentationMatrixCache(drawableModelMatrix);next.begin();next.getInto(d.id,d,'world',normal,scratch);assert.equal(next.report().prepared,1);
  return{actualDrawables:672,staticReusedAt135:512,originalMatrixOracle:true,dirtyF64:true,invalidCurrentInputRejected:true,callerIsolation:true,capacity:4096,clearedBytes:0};
 }},
 {id:'exact-original-frustum-six-bounds-sixteen-lanes-camera-outline-depth-negative-capacity-and-isolation',run(){
  const cache=new StudioPresentationFrustumCache(),matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};let checked=0;
  cache.begin();for(let i=0;i<1200;i++){const m=[...matrix];m[12]=(i%29-14)/4;m[13]=(i%17-8)/4;m[0]=i%2?-1:1;const b={min:bounds.min.map(v=>v*(i%3+1)),max:bounds.max.map(v=>v*(i%3+1))};
   for(const depth of['zero-to-one','minus-one-to-one']as const)for(const outline of[0,.05]){const key=JSON.stringify([i,depth,outline]);assert.equal(cache.visible(key,b,m,depth,outline),conservativeFrustumVisible(b,m,depth,outline));assert.equal(cache.visible(key,{min:[...b.min],max:[...b.max]},new Float32Array(m),depth,outline),conservativeFrustumVisible(b,m,depth,outline));checked+=2;}}
  assert.equal(cache.report().prepared,4800);assert.equal(cache.report().reused,4800);cache.finish();
  const key='drawable:current/main';cache.begin();cache.visible(key,bounds,matrix,'minus-one-to-one');const tiny=[...matrix];tiny[12]+=1e-12;const before=cache.report().prepared;assert.equal(cache.visible(key,bounds,tiny,'minus-one-to-one'),conservativeFrustumVisible(bounds,tiny,'minus-one-to-one'));assert.equal(cache.report().prepared,before+1);
  for(const bad of[NaN,Infinity,1e300]){const m=[...matrix];m[0]=bad;assert.throws(()=>cache.visible(key,bounds,m,'minus-one-to-one'));}
  assert.throws(()=>cache.visible(key,{min:[1,0,0],max:[0,1,1]},matrix,'minus-one-to-one'));assert.throws(()=>cache.visible(key,{min:[0,0],max:[1,1,1]},matrix,'minus-one-to-one'));assert.throws(()=>cache.visible(key,bounds,matrix.slice(1),'minus-one-to-one'));assert.throws(()=>cache.visible(key,bounds,matrix,'minus-one-to-one',-.1));
  assert.equal(cache.visible(key,bounds,matrix,'minus-one-to-one'),true);cache.finish();assert.equal(cache.report().entries,1);
  cache.begin();cache.finish();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  cache.begin();for(let i=0;i<8300;i++)assert.equal(cache.visible('drawable:pressure-'+i,bounds,matrix,'minus-one-to-one'),true);cache.finish();assert.equal(cache.report().entries,8192);assert(cache.report().retainedBytesEstimate<=4*1024*1024);cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  return{oracleComparisons:checked,exactF64Comparison:true,mainShadowKeysSeparated:true,invalidBeforeHit:true,capacity:8192,clearedBytes:0};
 }}
],['scripts/engine/check-r15-studio-numeric-cache.ts','docs/design/R15-STUDIO-PRESENTATION-NUMERIC-CACHE-CONTRACT.json','studio/electron/renderer/studio-presentation-numeric-cache.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe'],()=>files);
