/** Full-call differential and balanced timing for the current isolated candidate. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const contract=resolve('docs/development/contracts/N08-COMBINED-SELECTION.json'),spec=read(contract);
const pointer=resolve('artifacts/engine-product/N08/combined-selection-candidate-pointer.json'),receiptPath=read(pointer).path,receipt=read(receiptPath);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/combined-selection-check-')),files=[],inputs=new Set([contract,pointer,receiptPath,import.meta.filename]);
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const arms={Baseline:new Map(),Candidate:new Map()};
for(const row of spec.sources){
  assert.equal(hashFile(row.path),row.sha256);assert.equal(hashFile(row.snapshot),row.sha256);
  const candidate=receipt.candidates.find(r=>r.path===row.path);assert(candidate);assert.equal(hashFile(candidate.candidate),candidate.sha256);
  arms.Baseline.set(basename(row.path),readFileSync(row.snapshot,'utf8'));
  arms.Candidate.set(basename(row.path),readFileSync(candidate.candidate,'utf8'));
  for(const p of [row.path,row.snapshot,candidate.candidate])inputs.add(p);
}
const fixture=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-HQxcUZ/capture-YwE93K/result.json');
const snapshot=read(fixture).initial.renderSnapshot;assert(snapshot.payload.drawables.length>1000);inputs.add(fixture);
for(const[name,sources]of Object.entries(arms)){
  const path=join(out,name+'.js');
  const built=await build({stdin:{contents:`export{createViewportResourceTargets}from'./studio/electron/renderer/viewport-resource-targets.ts';export{selectViewportImages,createViewportContentSource}from'./studio/electron/renderer/viewport-content-source.ts';export{createViewportFrameSource}from'./studio/electron/renderer/viewport-frame-source.ts';export{createRuntimeRenderPayloadOwner}from'./studio/workspace/native-runtime-publication.ts';export{ownNativeControllerRender}from'./studio/resource-validation/native-controller-render.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:path,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'isolated-combined-arm',setup(b){b.onLoad({filter:/viewport-(content-source|resource-targets)\.ts$/},a=>({contents:sources.get(basename(a.path)),loader:'ts',resolveDir:dirname(a.path)}));}}]});
  files.push(path);save(name+'-meta.json',JSON.stringify(built.metafile));
  for(const p of Object.keys(built.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
function existingVerify(file,name){
  const p=resolve('scripts/engine-product/'+file);inputs.add(p);const code=readFileSync(p,'utf8');
  const start=code.indexOf('window.verify=()=>'),end=code.indexOf('\nconst arms=',start);
  assert(start>=0&&end>start);return code.slice(start,end).replace('window.verify=',`window.${name}=`);
}
const targets=existingVerify('check-adjacent-static-resource.mjs','verifyTargets');
const images=existingVerify('check-image-selection-loop.mjs','verifyImages');
save('test.js',`const snapshot=${JSON.stringify(snapshot)},apis=[Baseline,Candidate];
const check=(x,m)=>{if(!x)throw Error(m)},key=x=>JSON.stringify(x),equal=(a,b,m)=>check(key(a)===key(b),m),outcome=fn=>{try{return{value:fn()}}catch(e){return{error:{name:e.name,message:e.message}}}};
${targets}
${images}
function admitted(api,raw,privateOwner=true){
 const controller=api.ownNativeControllerRender(raw.payload.controller);
 const payload={...raw.payload,controller};
 return {...raw,payload:privateOwner?api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(payload):payload};
}
window.verifyComplete=()=>{
 const names=['fixture','hidden','no-assets','sparse','image-null','image-duplicate','image-lod-errors','invalid-static-asset','lod-error','collision-return','owned-filter','owned-constructor','own-iterator','generation','catalog'];
 let comparisons=0,recoveries=0;
 for(const name of names)for(const privateOwner of [false,true])for(const visible of [false,true]){
  const results=apis.map(api=>outcome(()=>{
   let raw=structuredClone(snapshot),d=raw.payload.drawables.find(d=>d.asset?.projectPath.endsWith('.obj'));
   if(name==='hidden')raw.payload.drawables=raw.payload.drawables.map(d=>({...d,visible:false}));
   if(name==='no-assets')raw.payload.drawables=raw.payload.drawables.map(d=>({...d,asset:undefined,texture:undefined,materialBinding:undefined}));
   if(name==='sparse')delete raw.payload.drawables[20];
   if(name==='image-null')raw.payload.drawables.push({id:'extra',space:'2d',primitive:'sprite2d',visible:true,asset:null});
   if(name==='image-duplicate')raw.payload.drawables.push({id:'extra',space:'2d',primitive:'sprite2d',visible:true,asset:{id:'image:a',projectPath:'a.png',sourceHash:'a'}},{id:'extra2',space:'2d',primitive:'sprite2d',visible:true,asset:{id:'image:a',projectPath:'b.png',sourceHash:'b'}});
   if(name==='image-lod-errors'){d.resourceLod={version:'native-static-mesh-lod/1',resources:[]};raw.payload.drawables.push({id:'extra',space:'2d',primitive:'sprite2d',visible:true,asset:null});}
   if(name==='invalid-static-asset')d.asset.projectPath=null;
   if(name==='lod-error')d.resourceLod={version:'native-static-mesh-lod/1',resources:[]};
   if(name==='collision-return'){const a={...d,asset:{...d.asset,id:'mesh:first',projectPath:'a.obj@b.obj',sourceHash:'c',derivedHash:undefined}},b={...d,asset:{...d.asset,id:'mesh:second',projectPath:'a.obj',sourceHash:'b.obj@c',derivedHash:undefined}};raw.payload.drawables=[a,b,structuredClone(a)];}
   if(name==='owned-filter')raw.payload.drawables.filter=null;
   if(name==='owned-constructor')raw.payload.drawables.constructor=null;
   if(name==='own-iterator')raw.payload.drawables[Symbol.iterator]=function*(){for(let i=this.length-1;i>=0;i--)yield this[i];};
   if(name==='generation')raw.generation++;
   if(name==='catalog')raw.payload.controller.catalog=structuredClone(raw.payload.controller.catalog);
   raw=admitted(api,raw,privateOwner);
   const source=api.createViewportFrameSource(raw),content=api.createViewportContentSource(source,visible,'project');
   const first=outcome(()=>content.getSnapshot());
   const again=outcome(()=>content.getSnapshot());equal(first,again,'repeated result/error');
   const repaired=admitted(api,structuredClone(snapshot),privateOwner);source.publish(repaired);
   const recovered=content.getSnapshot();recoveries++;
   return{first,recovered};
  }));
  equal(results[0],results[1],'complete content '+name+' '+privateOwner+' '+visible);comparisons++;
 }
 return{comparisons,recoveries};
};
function makeArms(sameArray){
 return apis.map(api=>{
  const initial=admitted(api,structuredClone(snapshot)),own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');
  const states=Array.from({length:24},(_,i)=>({...initial,tick:initial.tick+i,sequence:initial.sequence+i,payload:own({...initial.payload,
   cameras:structuredClone(initial.payload.cameras),
   drawables:sameArray?initial.payload.drawables:structuredClone(initial.payload.drawables).map(d=>({...d,...(d.worldMatrix?{worldMatrix:d.worldMatrix.map((v,j)=>j===12?v+i*.01:v)}:{})}))})}));
  const frames=api.createViewportFrameSource(states[0]),content=api.createViewportContentSource(frames,true,'project');
  return{states,frames,content};
 });
}
window.timing=()=>{
 const results=[];
 for(const sameArray of [false,true]){
  const arms=makeArms(sameArray);
  function pass(index,n){const arm=arms[index];arm.frames.publish(arm.states[n]);const content=arm.content.getSnapshot();check(content.selection,'private selection absent');return content.selection.imageKey.length+content.selection.modelTargets.length+content.selection.animationTargets.length;}
  for(let n=0;n<24;n++){const values=arms.map(a=>{a.frames.publish(a.states[n]);return a.content.getSnapshot().selection;});equal(values[0],values[1],'complete exact selection');}
  for(let i=0;i<96;i++)equal(pass(0,i%24),pass(1,i%24),'complete warm work');
  const rounds=[];
  for(let round=0;round<21;round++){const values=[];for(const index of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let i=0;i<24;i++)sum+=pass(index,i);values[index]={ms:(performance.now()-start)/24,sum};}equal(values[0].sum,values[1].sum,'complete measured work');rounds.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}
  results.push({sameArray,rounds});
 }
 return results;
};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const targets=await w.webContents.executeJavaScript('window.verifyTargets()'),images=await w.webContents.executeJavaScript('window.verifyImages()'),complete=await w.webContents.executeJavaScript('window.verifyComplete()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,targets,images,complete,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','combined-selection','PRIVATE_COMPLETE_SELECTION_FUSED_WORKLIST_DIFFERENTIAL_AND_COST',[
  {id:'original-target-image-assertions-complete-content-and-cost',run(){
    const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
    save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);
    const r=read(result);assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');
    assert.equal(r.targets.comparisons,68);assert.equal(r.targets.reads,3);assert.equal(r.images.comparisons,108);assert.equal(r.images.reads,6);
    assert.equal(r.complete.comparisons,60);assert.equal(r.complete.recoveries,120);
    const median=values=>values.toSorted((a,b)=>a-b)[10];
    const costs=r.timing.map(t=>{assert.equal(t.rounds.length,21);const originalMedianMs=median(t.rounds.map(x=>x.originalMs)),candidateMedianMs=median(t.rounds.map(x=>x.candidateMs));return{sameArray:t.sameArray,originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs};});
    const eligible=costs[0].reduction>=.10&&costs[1].reduction>=-.05;
    const analysis={decision:eligible?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_COMPLETE_CALL_COST',costs,targets:r.targets,images:r.images,complete:r.complete,productionChanged:false,candidate:receiptPath};
    save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
  }},
],[...inputs,electron],()=>files);
