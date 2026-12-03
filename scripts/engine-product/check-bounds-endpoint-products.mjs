/** Exact corner arithmetic and complete pose-plus-bounds work in Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-BOUNDS-ENDPOINT-PRODUCTS.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-endpoint-check-')),files=[],inputs=new Set([contract,spec.source,spec.snapshot,import.meta.filename]);
function save(name,value){const p=join(out,name);writeFileSync(p,value);files.push(p);return p;}
const original=readFileSync(spec.snapshot,'utf8'),start=original.indexOf('   for(let ix=0;ix<2;ix++)'),end=original.indexOf('\n  for(let axis=0;axis<3;axis++){',start);assert(start>0&&end>start);
const replacement=`   for(let axis=0;axis<3;axis++){
    const x0=matrices[at+axis]!*box.min[0]!,x1=matrices[at+axis]!*box.max[0]!;
    const y0=matrices[at+4+axis]!*box.min[1]!,y1=matrices[at+4+axis]!*box.max[1]!;
    const z0=matrices[at+8+axis]!*box.min[2]!,z1=matrices[at+8+axis]!*box.max[2]!,t3=matrices[at+12+axis]!;
    for(let ix=0;ix<2;ix++)for(let iy=0;iy<2;iy++)for(let iz=0;iz<2;iz++){
     const t0=ix===0?x0:x1,t1=iy===0?y0:y1,t2=iz===0?z0:z1,point=0+t0+t1+t2+t3;
     magnitude[axis]=Math.max(magnitude[axis]!,0+Math.abs(t0)+Math.abs(t1)+Math.abs(t2)+Math.abs(t3));min[axis]=Math.min(min[axis]!,point);max[axis]=Math.max(max[axis]!,point);
    }
   }count+=8;
  }`;
const candidateSource=original.slice(0,start)+replacement+original.slice(end),candidate=save('candidate.ts',candidateSource);
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-mSilBi/result.json'),gate=JSON.parse(readFileSync(receipt,'utf8'));inputs.add(receipt);assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,6);assert(!gate.failures.length&&!gate.skips.length);
const journeyPath=Object.keys(gate.artifactHashes).find(p=>p.endsWith('journey.json')),sourcePath=Object.keys(gate.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of [journeyPath,sourcePath]){assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(journeyPath,'utf8')),model=JSON.parse(readFileSync(sourcePath,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
assert.equal(fixture.samples.length,10);assert(fixture.samples.every(s=>s.actors.length===32));
for(const[name,contents]of [['Baseline',original],['Candidate',candidateSource]]){
 const p=join(out,name+'.js'),b=await build({stdin:{contents:`export{NativeControllerBounds}from'./studio/animation/native-controller-bounds.ts';export{NativeControllerPalettePlan}from'./studio/animation/native-controller-palette.ts';export{compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart}from'./studio/animation/native-controller-morph-gpu.ts';export{ControllerFrameBoundsCache}from'./studio/electron/renderer/controller-frame-bounds-cache.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:p,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'bounds-endpoints',setup(b){b.onLoad({filter:/native-controller-bounds\.ts$/},a=>({contents,loader:'ts',resolveDir:dirname(a.path)}));}}]});files.push(p);save(name+'-meta.json',JSON.stringify(b.metafile));for(const p of Object.keys(b.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
save('test.js',`const fixture=${JSON.stringify(fixture)},apis=[Baseline,Candidate],actors=fixture.samples[0].actors.map(a=>a.instance);
const check=(x,m)=>{if(!x)throw Error(m)},key=x=>JSON.stringify(x,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v),equal=(a,b,m)=>check(key(a)===key(b),m),outcome=fn=>{try{return{value:fn()}}catch(e){return{error:{name:e.name,message:e.message}}}};
const arms=apis.map(api=>{const morph=api.compileNativeControllerMorphGpuInput({version:'native-controller-morph/1',baseSourceHash:'a'.repeat(64),cornerIds:Array.from({length:1536},(_,i)=>'vertex:c'+i),targets:[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:[{vertexId:'vertex:c0',position:[1,2,3]}]},{id:'morph:spread',name:'Spread',defaultWeight:0,deltas:[]}]},'b'.repeat(64),'a'.repeat(64));
 const parts=Array.from({length:4},(_,part)=>{const bytes=new Uint8Array(384*128),v=new DataView(bytes.buffer);for(let i=0;i<384;i++){for(const[s,x]of [[0,Math.sin(i+part)],[1,i*.01-part],[2,Math.cos(i+part)],[3,1],[20,1]])v.setFloat32(i*128+s*4,x,true);v.setUint32(i*128+64,i%16,true);}return new api.NativeControllerBounds(bytes,api.nativeControllerMorphGpuPart(morph,part*384,384));});
 return{parts,plan:new api.NativeControllerPalettePlan(fixture.skins,actors,fixture.pins),cache:new api.ControllerFrameBoundsCache()};});
function complete(index,n,values=false){const a=arms[index],sample=fixture.samples[n%10],frame=a.plan.prepare(sample.actors,sample.tick);a.cache.begin();let sum=0;const result=[];for(let part=0;part<4;part++)for(const actor of actors){const r=a.cache.transformed(a.parts[part],frame,actor,fixture.skins[part].id);sum+=r.jointCornerTransforms+r.bounds.min[0]+r.bounds.max[0];if(values)result.push(r);}return values?result:sum;}
window.verify=()=>{let cases=0,rejected=0;const compare=p=>{const r=arms.map(a=>outcome(()=>a.parts[0].transformed(p)));equal(r[0],r[1],'exact bounds/errors');cases++;if(r[0].error)rejected++;};
 let seed=1801;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
 for(let n=0;n<1200;n++){const p=new Float32Array(256);for(let joint=0;joint<16;joint++){const at=joint*16;for(const lane of [0,1,2,4,5,6,8,9,10,12,13,14])p[at+lane]=(random()*2-1)*10**(n%9-4);p[at+15]=1;}compare(new Uint8Array(p.buffer));}
 const id=new Float32Array(256);for(let j=0;j<16;j++)for(const k of [0,5,10,15])id[j*16+k]=1;
 for(const lane of [0,3,12,15,243,255])for(const value of [0,-0,NaN,Infinity,-Infinity,3.4028234663852886e38]){const p=id.slice();p[lane]=value;compare(new Uint8Array(p.buffer));}
 compare(new Uint8Array(1023));const offset=new Uint8Array(1040);offset.set(new Uint8Array(id.buffer),8);compare(offset.subarray(8,1032));
 let fullFrames=0;for(let n=0;n<10;n++){equal(complete(0,n,true),complete(1,n,true),'actual pose plus128bounds');fullFrames++;}
 const packed=arms[0].plan.prepare(fixture.samples[0].actors,fixture.samples[0].tick).packedPalette(actors[0],fixture.skins[0].id);const held=arms[1].parts[0].transformed(packed),original=structuredClone(held);packed.fill(255);equal(held,original,'detached bound');
 return{cases,rejected,fullFrames,actors:actors.length,parts:4,boundsPerFrame:128,detached:true};};
window.timing=()=>{for(let n=0;n<96;n++)equal(complete(0,n),complete(1,n),'warm complete work');const rows=[];for(let round=0;round<21;round++){const values=[];for(const index of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let n=0;n<20;n++)sum+=complete(index,n);values[index]={ms:(performance.now()-start)/20,sum};}equal(values[0].sum,values[1].sum,'timed complete work');rows.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}return rows;};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','bounds-endpoint-products','EXACT_CORNER_ARITHMETIC_AND_COMPLETE_PALETTE_PLUS_BOUNDS_LOCAL',[
 {id:'exact-extreme-errors-actual32actor4part-frames-and-alternating-complete-work',run(){const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.verify.cases,1238);assert(r.verify.rejected>0);assert.equal(r.verify.fullFrames,10);assert.equal(r.timing.length,21);const median=a=>a.toSorted((a,b)=>a-b)[10],originalMedianMs=median(r.timing.map(r=>r.originalMs)),candidateMedianMs=median(r.timing.map(r=>r.candidateMs));const a={originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs,verify:r.verify,candidate,candidateSha256:hashFile(candidate),productionChanged:false};a.decision=a.reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';save('analysis.json',JSON.stringify(a,null,2));return a;}}
],[...inputs,electron],()=>files);
