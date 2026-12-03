import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {StudioBoundsProjectionCache as Current} from '../../studio/electron/renderer/studio-bounds-projection-cache.ts';
import {StudioPresentationMatrixCache,StudioPresentationFrustumCache} from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-BOUNDS-VERSION-KEY.json',spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
const original=before.files.find(r=>r.source.endsWith('studio-bounds-projection-cache.ts'));assert.equal(hashFile(original.snapshot),original.sha256);
const {StudioBoundsProjectionCache:Original}=await import(pathToFileURL(original.snapshot).href);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-version-key-')),bundle=join(out,'oracle.mjs');
const deps=await build({entryPoints:['studio/electron/renderer/webgl3d-renderer.ts'],outfile:bundle,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});
const {projectBounds,drawableModelMatrix}=await import(pathToFileURL(bundle).href);
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-WQan4P/capture-OqMKjM/result.json';
const raw=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert.equal(raw.length,1152);
const own=createRuntimeRenderPayloadOwner('message-port-transfer/1'),rows=own(structuredClone(raw)),projection=new Float32Array([.025,0,0,0,0,.04,0,0,0,0,.02,0,0,0,0,1]);
const matrices=new StudioPresentationMatrixCache(drawableModelMatrix),frusta=new StudioPresentationFrustumCache(),scratch=new Float32Array(16);matrices.begin();
const models=rows.map(d=>matrices.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch)),_token=frusta.projectionVersion('main',projection);
const scalars=(d,w=1280,h=720,edges=false,bounds)=>[d.objectId,w,h,edges,...[0,1,2].map(i=>bounds?.min[i]??-.5),...[0,1,2].map(i=>bounds?.max[i]??.5)];
const lanes=(d,m,p=projection,w=1280,h=720,edges=false,bounds)=>[d.objectId,...p,...m,w,h,edges,...[0,1,2].map(i=>bounds?.min[i]??-.5),...[0,1,2].map(i=>bounds?.max[i]??.5)];
await runEngineGate('N08','engine-product-development/1','bounds-version-key','EXACT_ORIGINAL_BOUNDS_VERSION_KEYS_AND_WORK_NOT_FRAME_QUALIFICATION',[
 {id:'mixed-original-region-edges-null-invalidation-and-copy-isolation',run(){
  const old=new Original(),current=new Current();old.begin();current.begin();let comparisons=0;
  const query=(d,p=projection,w=1280,h=720,edges=false,bounds)=>{
   const model=matrices.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch),version=matrices.version(d.id),pv=frusta.projectionVersion('main',p);
   const compute=()=>projectBounds(d,p,w,h,bounds,edges,()=>model),expected=compute();
   const a=old.get(d.id,lanes(d,model,p,w,h,edges,bounds),compute),b=current.getProjected(d.id,scalars(d,w,h,edges,bounds),pv,version,compute);
   assert.deepEqual(a,expected);assert.deepEqual(b,expected);comparisons++;return b;
  };
  for(const d of rows){query(d);query(d);}assert.equal(current.report().reused,1152);assert.equal(current.report().retainedBytesEstimate,old.report().retainedBytesEstimate);
  const d=structuredClone(rows[0]);query(d,projection,640,360);query(d,projection,640,360,true,{min:[-1,-2,-3],max:[1,2,3]});
  for(let i=0;i<16;i++){const p=projection.slice();p[i]+=.01;query(d,p);}
  d.objectId+='-changed';query(d);d.worldMatrix[12]+=.125;query(d);d.worldMatrix[3]=-0;query(d);
  const prepared=current.report().prepared;d.worldMatrix[12]+=1e-12;query(d);assert.equal(current.report().prepared,prepared+1);
  for(const value of [NaN,Infinity,1e300]){const bad=structuredClone(d);bad.worldMatrix[12]=value;assert.throws(()=>query(bad));}
  const edgeRow={...d,worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]},edge=query(edgeRow,projection,1280,720,true);assert(edge?.boundsEdges?.length);edge.left=999;edge.boundsEdges[0][0][0]=999;query(edgeRow,projection,1280,720,true);
  const far={...edgeRow,id:'far',objectId:'far',worldMatrix:edgeRow.worldMatrix.map((v,i)=>i===14?1000:v)};assert.equal(query(far),null);assert.equal(query(far),null);
  current.finish();current.begin();query(edgeRow);current.finish();assert.equal(current.report().entries,1);current.clear();assert.equal(current.report().retainedBytesEstimate,0);
  return{drawables:1152,comparisons,changedProjectionLanes:16,invalidModels:3,prunedEntries:1,clearedBytes:0};
 }},
 {id:'foreign-versions-mode-boundaries-callback-failure-and-capacity',run(){
  const current=new Current(),d=rows[0],values=scalars(d),model=matrices.version(d.id),p=frusta.projectionVersion('main',projection),region={objectId:d.objectId,left:1,top:2,right:3,bottom:4};let calls=0;
  const compute=()=>{calls++;return{...region};};current.begin();current.getProjected(d.id,values,p,model,compute);current.getProjected(d.id,values,p,model,compute);assert.equal(calls,1);
  for(const [a,b] of [[{},model],[p,{}],[undefined,undefined],[Object.freeze({}),model]])assert.throws(()=>current.getProjected(d.id,values,a,b,compute),/STUDIO_BOUNDS_MATRIX_VERSION_INVALID/);assert.equal(calls,1);
  current.get(d.id,values,compute);assert.equal(calls,2);current.getProjected(d.id,values,p,model,compute);assert.equal(calls,3);
  for(let i=0;i<values.length;i++){const changed=values.slice();changed[i]=i===0?'different':i===3?true:Number(values[i])+1;current.getProjected(d.id,changed,p,model,compute);const n=calls;current.getProjected(d.id,changed,p,model,compute);assert.equal(calls,n);current.getProjected(d.id,values,p,model,compute);assert.equal(calls,n+1);}
  const negative=values.slice();negative[4]=-0;current.getProjected(d.id,negative,p,model,compute);negative[4]=0;const n=calls;current.getProjected(d.id,negative,p,model,compute);assert.equal(calls,n+1);
  assert.throws(()=>current.getProjected('failure',values,p,model,()=>{throw Error('ORACLE_FAILED');}),/ORACLE_FAILED/);assert.equal(current.report().entries,1);
  current.clear();current.begin();for(let i=0;i<4100;i++)assert.deepEqual(current.getProjected('row:'+i,values,p,model,compute),region);assert.equal(current.report().entries,4096);assert(current.report().retainedBytesEstimate<=4*1024*1024);
  current.finish();current.begin();current.finish();assert.equal(current.report().entries,0);
  const pressure=new Current();pressure.begin();pressure.getProjected('long',['x'.repeat(3*1024*1024)],p,model,compute);assert.equal(pressure.report().entries,0);
  const retained=new Current();retained.begin();retained.getProjected('old',values,p,model,compute);const priorCalls=calls;matrices.clear();frusta.clear();retained.getProjected('old',values,p,model,compute);assert.equal(calls,priorCalls);retained.clear();
  return{foreignRejected:4,scalarInvalidations:10,signedZero:true,modeTransitions:2,overflow:4,byteCap:4194304,failedOracleNotCached:true,retiredVersionsRemainValid:true};
 }},
 {id:'warm-comparison-count-and-paired-key-assembly',run(){
  matrices.begin();rows.forEach(d=>matrices.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch));const pv=frusta.projectionVersion('main',projection),old=new Original(),current=new Current(),inputs=rows.filter(d=>!d.animation);assert.equal(inputs.length,1024);
  // Match the renderer's fixed-capacity, fully assigned scratch keys.
  // eslint-disable-next-line unicorn/no-new-array
  const modelById=new Map(rows.map((d,i)=>[d.id,models[i]])),v42=new Array(42),v10=new Array(10);let originalComparisons=0,currentComparisons=0;
  const query=(cache,d,versioned)=>{const m=modelById.get(d.id),v=versioned?v10:v42;v[0]=d.objectId;if(versioned){v[1]=1280;v[2]=720;v[3]=false;for(let i=0;i<3;i++){v[4+i]=-.5;v[7+i]=.5;}return cache.getProjected(d.id,v,pv,matrices.version(d.id),()=>projectBounds(d,projection,1280,720,undefined,false,()=>m));}
   for(let i=0;i<16;i++){v[1+i]=projection[i];v[17+i]=m[i];}v[33]=1280;v[34]=720;v[35]=false;for(let i=0;i<3;i++){v[36+i]=-.5;v[39+i]=.5;}return cache.get(d.id,v,()=>projectBounds(d,projection,1280,720,undefined,false,()=>m));};
  old.begin();current.begin();for(const d of inputs){assert.deepEqual(query(old,d,false),query(current,d,true));}
  const originalIs=Object.is;let count=0;Object.is=(a,b)=>{count++;return originalIs(a,b);};try{for(let frame=0;frame<60;frame++)for(const d of inputs)query(old,d,false);originalComparisons=count;count=0;for(let frame=0;frame<60;frame++)for(const d of inputs)query(current,d,true);currentComparisons=count;}finally{Object.is=originalIs;}
  assert.equal(originalComparisons,1024*60*42);assert.equal(currentComparisons,1024*60*10);assert.equal(old.report().retainedBytesEstimate,current.report().retainedBytesEstimate);
  const measure=versioned=>{const start=performance.now();let sum=0;for(let frame=0;frame<16;frame++)for(const d of inputs)sum+=query(versioned?current:old,d,versioned)?.left??0;return{ms:(performance.now()-start)/16,sum};};for(let i=0;i<5;i++){measure(false);measure(true);}const samples=[];
  for(let i=0;i<30;i++){const pair={order:i%2?['current','original']:['original','current']};for(const name of pair.order)pair[name]=measure(name==='current');assert.equal(pair.original.sum,pair.current.sum);samples.push(pair);}
  const stats=name=>{const a=samples.map(s=>s[name].ms).sort((a,b)=>a-b);return{p50:a[14],p95:a[28],min:a[0],max:a.at(-1)};};
  return{objects:1024,frames:60,originalComparisons,currentComparisons,retainedBytes:current.report().retainedBytesEstimate,originalMs:stats('original'),currentMs:stats('current'),samples,qualification:'NOT_RUN'};
 }}
],[import.meta.filename,contract,spec.before,original.snapshot,fixture,...Object.keys(deps.metafile.inputs)],()=>[bundle]);
