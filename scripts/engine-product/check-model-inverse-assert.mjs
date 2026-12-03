/** Exact model matrices and complete private two-consumer cache path in Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-MODEL-INVERSE-ASSERT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
for(const[p,h]of Object.entries(spec.dependencyHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/model-inverse-assert-check-')),files=[],inputs=new Set([import.meta.filename,contract,spec.source,spec.snapshot,...Object.keys(spec.dependencyHashes)]);
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const original=readFileSync(spec.snapshot,'utf8');let candidateSource=original;
for(const[before,after]of [["import { invertAnimationMatrix }","import { assertAnimationMatrixInverse }"],['    invertAnimationMatrix(drawable.worldMatrix);','    assertAnimationMatrixInverse(drawable.worldMatrix);']]){
 assert.equal(candidateSource.split(before).length,2,before);candidateSource=candidateSource.replace(before,after);
}
const candidate=save('candidate.ts',candidateSource);
const fixture=resolve('artifacts/engine-product/N08/input-capture-page-prepared-q3Pjgv/capture-cisFKu/result.json');inputs.add(fixture);
const drawables=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload.drawables.filter(d=>d.space==='3d'&&d.animation?.schemaVersion==='1.9.0');assert.equal(drawables.length,128);assert(drawables.every(d=>d.worldMatrix.length===16));
for(const[name,source]of [['Baseline',original],['Candidate',candidateSource]]){
 const bundle=join(out,name+'.js');const built=await build({stdin:{contents:`export {drawableModelMatrix} from './studio/electron/renderer/webgl3d-renderer.ts';export {StudioFrameMatrixCache} from './studio/electron/renderer/studio-frame-matrix-cache.ts';export {StudioPresentationMatrixCache} from './studio/electron/renderer/studio-presentation-numeric-cache.ts';export {createRuntimeRenderPayloadOwner} from './studio/workspace/native-runtime-publication.ts';`,loader:'ts',resolveDir:process.cwd()},outfile:bundle,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'frozen-model-matrix',setup(b){b.onLoad({filter:/webgl3d-renderer\.ts$/},args=>({contents:source,loader:'ts',resolveDir:dirname(args.path)}));}}]});files.push(bundle);save(name+'-meta.json',JSON.stringify(built.metafile));for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
save('test.js',`const source=${JSON.stringify(drawables)},apis=[Baseline,Candidate];
const check=(v,m)=>{if(!v)throw Error(m)},key=v=>JSON.stringify(v,(_k,x)=>typeof x==='number'?(Object.is(x,-0)?'-0':String(x)):x),equal=(a,b,m)=>check(key(a)===key(b),m);
const outcome=fn=>{try{return{value:Array.from(fn())}}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}}}};
const fixtures=apis.map(api=>{const own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');return Array.from({length:24},(_,frame)=>own(source.map(d=>{const x=structuredClone(d);x.worldMatrix[12]+=frame*.015;return x;})));});
const caches=apis.map(api=>new api.StudioPresentationMatrixCache(api.drawableModelMatrix));
function pass(index,frameIndex,verify=false){const api=apis[index],cache=caches[index],frame=new api.StudioFrameMatrixCache(api.drawableModelMatrix),scratch=new Float32Array(16),rows=fixtures[index][frameIndex],resolve=d=>cache.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch);let sum=0;cache.begin();
 for(let consumer=0;consumer<2;consumer++)for(const d of rows){const matrix=frame.borrowPrivate(d,resolve);if(verify)equal(Array.from(matrix),Array.from(api.drawableModelMatrix(d)),'cached matrix');sum+=matrix[12];}
 const report={numeric:cache.report(),frame:frame.report()};cache.finish();return{sum,report};}
window.verify=()=>{let cases=0,rejected=0,seed=1801;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const compare=d=>{const before=key(d),r=apis.map(a=>outcome(()=>a.drawableModelMatrix(d)));equal(r[0],r[1],'original model output/error');equal(key(d),before,'input mutation');cases++;if(r[0].error)rejected++;};
 for(const d of source)compare(d);
 for(let n=0;n<2000;n++){const d=structuredClone(source[n%128]);d.worldMatrix=Array.from({length:16},()=>random()*8-4);d.worldMatrix[3]=d.worldMatrix[7]=d.worldMatrix[11]=0;d.worldMatrix[15]=1;compare(d);}
 for(let lane=0;lane<16;lane++)for(const value of [NaN,Infinity,-Infinity,-0,1e-320,1e-13,1e-12,1e-11,1e39,1e308]){const d=structuredClone(source[0]);d.worldMatrix[lane]=value;compare(d);}
 for(const matrix of [null,[],new Array(15).fill(0),new Array(17).fill(0),new Float32Array(16)]){const d=structuredClone(source[0]);d.worldMatrix=matrix;compare(d);}
 for(let n=0;n<32;n++){const d=structuredClone(source[n]);delete d.worldMatrix;d.transform3d.position[0]+=n*.1;compare(d);}
 let reads=0;for(let n=0;n<32;n++){const r=apis.map(api=>{const access=[],d=structuredClone(source[n]);d.worldMatrix=new Proxy(d.worldMatrix,{get(t,k,receiver){access.push(String(k));return Reflect.get(t,k,receiver)}});return{result:outcome(()=>api.drawableModelMatrix(d)),access}});equal(r[0],r[1],'input access order');reads++;}
 let cacheFrames=0;for(let n=0;n<24;n++){const r=[pass(0,n,true),pass(1,n,true)];equal(r[0],r[1],'complete cache output/report');check(r[0].report.numeric.prepared===128,'changed matrices not prepared');check(r[0].report.frame.prepared===128&&r[0].report.frame.reused===128,'frame consumers');cacheFrames++;}
 const held=apis.map((api,i)=>{const d=fixtures[i][0][0],cache=caches[i],scratch=new Float32Array(16);cache.begin();const value=cache.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch);scratch.fill(99);cache.clear();return Array.from(value)});equal(held[0],held[1],'borrow survives disposal');return{cases,rejected,reads,cacheFrames,drawables:128,consumers:2,heldAfterClear:true};};
window.timing=()=>{for(let n=0;n<96;n++){pass(0,n%24);pass(1,n%24);}const rows=[];for(let round=0;round<21;round++){const values=[];for(const index of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let n=0;n<24;n++)sum+=pass(index,n).sum;values[index]={ms:(performance.now()-start)/24,sum};}equal(values[0].sum,values[1].sum,'benchmark work');rows.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}return rows;};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','model-inverse-assert','EXACT_MODEL_MATRICES_AND_COMPLETE_CACHE_PATH_NOT_ORDINARY_LATENCY',[
 {id:'model-numerics-access-order-cache-lifetime-and-alternating-electron-timing',run(){const proc=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:proc.status,error:proc.error?.message,stdout:proc.stdout,stderr:proc.stderr}));assert(!proc.error);const data=JSON.parse(readFileSync(result,'utf8'));assert.equal(proc.status,0,data.error);assert.equal(data.status,'PASS');assert.equal(data.verify.cases,2325);assert.equal(data.verify.reads,32);assert.equal(data.verify.cacheFrames,24);
 const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)],originalMedianMs=median(data.timing.map(r=>r.originalMs)),candidateMedianMs=median(data.timing.map(r=>r.candidateMs));const analysis={originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs,verify:data.verify,productionChanged:false,candidate,candidateSha256:hashFile(candidate)};analysis.candidateDecision=analysis.reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';save('analysis.json',JSON.stringify(analysis,null,2));return analysis;}
}],[...inputs],()=>files);
