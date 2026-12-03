/** Exact, frame-owned joint contribution reuse; production files stay untouched. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-BOUNDS-JOINT-REUSE.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-joint-reuse-check-')),files=[],inputs=new Set([contract,import.meta.filename,electron]);
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
for(const row of spec.sources){assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);inputs.add(row.path);inputs.add(row.snapshot);}
const originals=Object.fromEntries(spec.sources.slice(0,2).map(r=>[r.path.split(/[\\/]/u).at(-1),readFileSync(r.snapshot,'utf8')]));
const candidates={...originals};
function edit(file,before,after){assert.equal(candidates[file].split(before).length,2,before);candidates[file]=candidates[file].replace(before,()=>after);}
const bounds='native-controller-bounds.ts',cache='controller-frame-bounds-cache.ts';
edit(bounds,'type Box={min:number[];max:number[]};','type Box={min:number[];max:number[]};\ntype JointContribution={matrix:Float64Array;extrema:Float64Array};');
edit(bounds,' transformed(packed:Uint8Array):{bounds:RenderBounds;jointCornerTransforms:number}{',
` transformed(packed:Uint8Array):{bounds:RenderBounds;jointCornerTransforms:number}{return this.#transformed(packed);}
 /** One caller-owned frame batch; no actor, pose or external byte storage retained. */
 jointBatch(){
  const rows:Array<JointContribution|undefined>=Array.from({length:16});
  return(packed:Uint8Array)=>{try{return this.#transformed(packed,rows);}catch(error){rows.fill(undefined);throw error;}};
 }
 #transformed(packed:Uint8Array,rows?:Array<JointContribution|undefined>):{bounds:RenderBounds;jointCornerTransforms:number}{`);
edit(bounds,'magnitude=[0,0,0];let count=0;','magnitude=[0,0,0];let count=0,represented=0;');
edit(bounds,'   for(let ix=0;ix<2;ix++)',
`   represented+=8;
   const prior=rows?.[joint];
   let same=prior!==undefined;
   if(prior)for(let lane=0;lane<16;lane++)if(!Object.is(matrices[at+lane],prior.matrix[lane])){same=false;break;}
   if(same){
    const e=prior!.extrema;for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis]!,e[axis]!);max[axis]=Math.max(max[axis]!,e[3+axis]!);magnitude[axis]=Math.max(magnitude[axis]!,e[6+axis]!);}
    continue;
   }
   const low=rows?[Infinity,Infinity,Infinity]:min,high=rows?[-Infinity,-Infinity,-Infinity]:max,mag=rows?[0,0,0]:magnitude;
   for(let ix=0;ix<2;ix++)`);
edit(bounds,'     magnitude[axis]=Math.max(magnitude[axis]!,0+Math.abs(t0)+Math.abs(t1)+Math.abs(t2)+Math.abs(t3));min[axis]=Math.min(min[axis]!,point);max[axis]=Math.max(max[axis]!,point);',
'     mag[axis]=Math.max(mag[axis]!,0+Math.abs(t0)+Math.abs(t1)+Math.abs(t2)+Math.abs(t3));low[axis]=Math.min(low[axis]!,point);high[axis]=Math.max(high[axis]!,point);');
edit(bounds,'    }count++;\n   }\n  }',
`    }count++;
   }
   if(rows){
    rows[joint]={matrix:matrices.slice(at,at+16),extrema:new Float64Array([...low,...high,...mag])};
    for(let axis=0;axis<3;axis++){min[axis]=Math.min(min[axis]!,low[axis]!);max[axis]=Math.max(max[axis]!,high[axis]!);magnitude[axis]=Math.max(magnitude[axis]!,mag[axis]!);}
   }
  }`);
edit(bounds,'  if(!count||','  if(!represented||');
edit(cache,'  private frame:NativeControllerPaletteFrame|undefined;','  private frame:NativeControllerPaletteFrame|undefined;\n  private readonly batches=new Map<NativeControllerBounds,ReturnType<NativeControllerBounds[\'jointBatch\']>>();');
edit(cache,'  clear(){this.rows.clear();','  clear(){this.batches.clear();this.rows.clear();');
edit(cache,'    const result=cold.transformed(frame.packedPalette(instance,skin));this.prepared++;',
`    let batch=this.frame===frame?this.batches.get(cold):undefined;
    if(!batch&&this.frame===frame&&this.bytes+8192<=128*1024){batch=cold.jointBatch();this.batches.set(cold,batch);this.bytes+=8192;}
    const packed=frame.packedPalette(instance,skin),result=batch?batch(packed):cold.transformed(packed);this.prepared++;`);
const candidatePaths={};
for(const [name,code]of Object.entries(candidates))candidatePaths[name]=save(name,code);
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json'),g=JSON.parse(readFileSync(receipt,'utf8'));
assert.equal(g.status,'PASS');assert.equal(g.cases.length,6);assert(!g.failures.length&&!g.skips.length);inputs.add(receipt);
const jp=Object.keys(g.artifactHashes).find(p=>p.endsWith('journey.json')),sp=Object.keys(g.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of[jp,sp]){assert.equal(hashFile(p),g.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(jp,'utf8')),model=JSON.parse(readFileSync(sp,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
for(const[name,contents]of/** @type {[string, Record<string,string>][]} */([['Baseline',originals],['Candidate',candidates]])){
 const p=join(out,name+'.js'),b=await build({stdin:{contents:`export{NativeControllerBounds}from'./studio/animation/native-controller-bounds.ts';export{NativeControllerPalettePlan}from'./studio/animation/native-controller-palette.ts';export{compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart}from'./studio/animation/native-controller-morph-gpu.ts';export{ControllerFrameBoundsCache}from'./studio/electron/renderer/controller-frame-bounds-cache.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:p,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',
 plugins:[{name:'bounds-joint-reuse',setup(b){b.onLoad({filter:/(native-controller-bounds|controller-frame-bounds-cache)\.ts$/},a=>({contents:contents[a.path.split(/[\\/]/u).at(-1)],loader:'ts',resolveDir:dirname(a.path)}));}}]});
 files.push(p);save(name+'-meta.json',JSON.stringify(b.metafile));for(const p of Object.keys(b.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
function browserTests(fixture){
 const apis=[Baseline,Candidate],check=(x,m)=>{if(!x)throw Error(m);},key=x=>JSON.stringify(x,(_k,v)=>typeof v==='number'?(Object.is(v,-0)?'-0':String(v)):v),equal=(a,b,m)=>check(key(a)===key(b),m);
 const outcome=fn=>{try{return{bounds:fn().bounds};}catch(e){return{error:{name:e.name,message:e.message}};}},actors=fixture.samples[0].actors.map(a=>a.instance);
 const arms=apis.map(api=>{
  const morph=api.compileNativeControllerMorphGpuInput({version:'native-controller-morph/1',baseSourceHash:'a'.repeat(64),cornerIds:Array.from({length:1536},(_,i)=>'vertex:c'+i),targets:[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:[{vertexId:'vertex:c0',position:[1,2,3]}]},{id:'morph:spread',name:'Spread',defaultWeight:0,deltas:[]}]},'b'.repeat(64),'a'.repeat(64));
  const parts=Array.from({length:4},(_,part)=>{const bytes=new Uint8Array(384*128),v=new DataView(bytes.buffer);for(let i=0;i<384;i++){for(const[s,x]of [[0,Math.sin(i+part)],[1,i*.01-part],[2,Math.cos(i+part)],[3,1],[20,1]])v.setFloat32(i*128+s*4,x,true);v.setUint32(i*128+64,i%16,true);}return new api.NativeControllerBounds(bytes,api.nativeControllerMorphGpuPart(morph,part*384,384));});
  return{parts,plan:new api.NativeControllerPalettePlan(fixture.skins,actors,fixture.pins),cache:new api.ControllerFrameBoundsCache()};
 });
 const changing=fixture.samples.map((s,n)=>{const c=structuredClone(s);c.actors.forEach((a,i)=>Object.values(a.boneWorlds).forEach((m,j)=>{m[12]+=i*.173+n*.013+j*.007;}));return c;});
 function complete(index,samples,n,values=false){
  const a=arms[index],s=samples[n%10],frame=a.plan.prepare(s.actors,s.tick);a.cache.begin();let sum=0,corners=0;const result=[];
  for(let part=0;part<4;part++)for(const actor of actors){const r=a.cache.transformed(a.parts[part],frame,actor,fixture.skins[part].id);corners+=r.jointCornerTransforms;sum+=r.bounds.min[0]+r.bounds.max[0];if(values)result.push(r.bounds);}
  return{sum,corners,...(values?{bounds:result,report:a.cache.report()}:{})};
 }
 window.verify=()=>{
  const batch=arms[1].parts[0].jointBatch();let cases=0,rejected=0;
  const compare=p=>{const a=outcome(()=>arms[0].parts[0].transformed(p)),b=outcome(()=>batch(p));equal(a,b,'batch exact bounds/error');equal(outcome(()=>arms[1].parts[0].transformed(p)),a,'uncached exact bounds/error');cases++;if(a.error)rejected++;};
  let seed=1801;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let n=0;n<1200;n++){const p=new Float32Array(256);for(let j=0;j<16;j++){const at=j*16;for(const lane of[0,1,2,4,5,6,8,9,10,12,13,14])p[at+lane]=(random()*2-1)*10**(n%9-4);p[at+15]=1;}const bytes=new Uint8Array(p.buffer);compare(bytes);compare(bytes);}
  const id=new Float32Array(256);for(let j=0;j<16;j++)for(const k of[0,5,10,15])id[j*16+k]=1;
  for(const lane of[0,3,12,15,243,255])for(const value of[0,-0,NaN,Infinity,-Infinity,3.4028234663852886e38]){const p=id.slice();p[lane]=value;compare(new Uint8Array(p.buffer));compare(new Uint8Array(id.buffer));}
  compare(new Uint8Array(1023));const offset=new Uint8Array(1040);offset.set(new Uint8Array(id.buffer),8);compare(offset.subarray(8,1032));
  const stable=arms[1].parts[0].jointBatch(),bytes=new Uint8Array(id.buffer),first=stable(bytes),second=stable(bytes);equal(first.bounds,second.bounds,'repeat bounds');check(first.jointCornerTransforms===128&&second.jointCornerTransforms===0,'actual corner count');
  const held=structuredClone(second.bounds),identityBytes=bytes.slice();second.bounds.min[0]=999;bytes.fill(255);
  equal(stable(identityBytes).bounds,held,'detached input and output');
  const work=[];
  for(const[mode,samples]of[['recorded',fixture.samples],['all-changing',changing]])for(let n=0;n<10;n++){
   const a=complete(0,samples,n,true),b=complete(1,samples,n,true);equal(a.bounds,b.bounds,'complete128bounds');equal(a.sum,b.sum,'sum');
   check(b.report.retainedBytesEstimate<=128*1024&&b.report.entries===128,'budget and full original entries');check(b.corners<=a.corners,'work increased');if(mode==='recorded')check(b.corners<a.corners,'no measured joint reuse');
   work.push({mode,tick:samples[n].tick,baseline:a.corners,candidate:b.corners,entries:b.report.entries,bytes:b.report.retainedBytesEstimate});
  }
  for(const a of arms){a.cache.clear();check(a.cache.report().entries===0&&a.cache.report().retainedBytesEstimate===0,'clear owner');}
  return{cases,rejected,fullFrames:20,work,exactRepeatCorners:[first.jointCornerTransforms,second.jointCornerTransforms],batchFailureRecovery:true,detached:true,cacheCleared:true};
 };
 window.timing=()=>{
  const result=[];
  for(const[mode,samples]of[['recorded',fixture.samples],['all-changing',changing]]){
   for(let n=0;n<96;n++)equal(complete(0,samples,n).sum,complete(1,samples,n).sum,'warm complete');
   const rows=[];
   for(let round=0;round<21;round++){const values=[];for(const i of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let n=0;n<20;n++)sum+=complete(i,samples,n).sum;values[i]={ms:(performance.now()-start)/20,sum};}equal(values[0].sum,values[1].sum,'timed work');rows.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}
   result.push({mode,rows});
  }return result;
 };
}
save('test.js','('+browserTests.toString()+')('+JSON.stringify(fixture)+');');
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','bounds-joint-reuse','EXACT_BATCH_BOUNDS_WITH_COMPLETE_PALETTE_AND128BOUNDS_LOCAL',[
 {id:'exact-cached-and-uncached-errors-detachment-frame-budget-actual-work-and-complete-timing',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));
  assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.verify.cases,2474);assert(r.verify.rejected>0);assert.equal(r.verify.fullFrames,20);assert.equal(r.timing.length,2);
  const median=a=>a.toSorted((a,b)=>a-b)[10],timing=r.timing.map(r=>{assert.equal(r.rows.length,21);const originalMedianMs=median(r.rows.map(v=>v.originalMs)),candidateMedianMs=median(r.rows.map(v=>v.candidateMs));return{mode:r.mode,originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs};});
  const analysis={verify:r.verify,timing,candidates:Object.entries(candidatePaths).map(([name,path])=>({name,path,sha256:hashFile(path)})),productionChanged:false,decision:timing[0].reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED'};
  save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
 }}
],[...inputs],()=>files);
