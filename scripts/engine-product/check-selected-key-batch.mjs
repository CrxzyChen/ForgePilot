/** Exact image references and whole content selection in real Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SELECTED-KEY-BATCH.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selected-key-batch-check-')),files=[],inputs=new Set([contract,spec.source,spec.snapshot,import.meta.filename]);
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const original=readFileSync(spec.snapshot,'utf8');
const candidatePath=spec.candidate;assert.equal(hashFile(candidatePath),"e7636d443c13c915273b48f958119ebe8b5249770640dc2c67173fdd2baedff8");inputs.add(candidatePath);
const candidateSource=readFileSync(candidatePath,'utf8'),candidate=save('candidate.ts',candidateSource);
const fixture=resolve('artifacts/engine-product/N08/input-capture-page-prepared-0rStZ0/capture-nPK6jO/result.json'),snapshot=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot;inputs.add(fixture);assert(snapshot.payload.drawables.length>1000);
for(const[name,contents]of [['Baseline',original],['Candidate',candidateSource]]){
 const path=join(out,name+'.js');const b=await build({stdin:{contents:`export{createViewportResourceTargets}from'./studio/electron/renderer/viewport-resource-targets.ts';export{selectViewportImages,createViewportContentSource}from'./studio/electron/renderer/viewport-content-source.ts';export{createViewportFrameSource}from'./studio/electron/renderer/viewport-frame-source.ts';export{createRuntimeRenderPayloadOwner}from'./studio/workspace/native-runtime-publication.ts';export{ownNativeControllerRender}from'./studio/resource-validation/native-controller-render.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:path,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'image-loop-arm',setup(b){b.onLoad({filter:/viewport-resource-targets\.ts$/},a=>({contents,loader:'ts',resolveDir:dirname(a.path)}));}}]});files.push(path);save(name+'-meta.json',JSON.stringify(b.metafile));for(const p of Object.keys(b.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
save('test.js',`const snapshot=${JSON.stringify(snapshot)},apis=[Baseline,Candidate];
const check=(x,m)=>{if(!x)throw Error(m)},key=x=>JSON.stringify(x),equal=(a,b,m)=>check(key(a)===key(b),m),outcome=fn=>{try{return{value:fn()}}catch(e){return{error:{name:e.name,message:e.message}}}};
window.verify=()=>{
 const cases=['fixture','hidden','asset-hash','asset-case','asset-duplicate','no-assets','lod-valid','lod-duplicate','lod-size','lod-invalid-hash','cyclic-binding','obj-key-collision','model-key-collision','duplicate-animation-last','duplicate-lod-error','duplicate-static-animated','collision-return',"selected-source-path","selected-source-hash","selected-descriptor","selected-skin","selected-resource-hash","selected-resource-id","selected-machine","selected-morph","selected-constraints","selected-lod","selected-bone-lod","selected-capacity","selected-state-last","selected-error"];let comparisons=0;
 for(const name of cases)for(const owned of [false,true])for(const visible of [false,true]){
  const results=apis.map(api=>{const raw=structuredClone(snapshot),d=raw.payload.drawables.find(d=>d.visible&&d.asset&&d.asset.projectPath.toLowerCase().endsWith('.obj'));
   check(d,'obj absent');
   if(name==='hidden')d.visible=false;
   if(name==='asset-hash')d.asset.derivedHash='e'.repeat(64);
   if(name==='asset-case')d.asset.projectPath=d.asset.projectPath.toUpperCase();
   if(name==='asset-duplicate')raw.payload.drawables.push({...d,asset:{...d.asset,sourceHash:'d'.repeat(64)}});
   if(name==='no-assets')raw.payload.drawables=raw.payload.drawables.map(d=>({...d,asset:undefined}));
   if(name.startsWith('lod-')){d.resourceLod={version:'native-static-mesh-lod/1',resources:[d.asset,{...d.asset,id:'mesh:alternate',projectPath:'assets/alternate.obj'}]};if(name==='lod-duplicate')d.resourceLod.resources[1]=d.asset;if(name==='lod-size')d.resourceLod.resources.pop();if(name==='lod-invalid-hash')d.resourceLod.resources[1].sourceHash='bad';}
   if(name==='cyclic-binding'){const d=raw.payload.drawables.find(d=>d.animation);d.animation.cycle=d.animation;}
   if(name==='obj-key-collision'){const one={...d,asset:{...d.asset,projectPath:'assets/a.obj@b.obj',sourceHash:'c',derivedHash:undefined}},two={...d,asset:{...d.asset,projectPath:'assets/a.obj',sourceHash:'b.obj@c',derivedHash:undefined}};raw.payload.drawables=[one,two];}
   if(name==='model-key-collision'){const one={...d,asset:{...d.asset,id:'mesh:a@b',projectPath:'assets/a.glb',sourceHash:'c',derivedHash:undefined}},two={...d,asset:{...d.asset,id:'mesh:a',projectPath:'assets/a.glb',sourceHash:'b@c',derivedHash:undefined}};raw.payload.drawables=[one,two];}
   if(name==='duplicate-animation-last'){const one=raw.payload.drawables.find(d=>d.animation),two=structuredClone(one);two.animation.extraMarker='last';raw.payload.drawables=[one,two];}
   if(name==='duplicate-lod-error'){const two=structuredClone(d);two.resourceLod={version:'native-static-mesh-lod/1',resources:[two.asset]};raw.payload.drawables=[d,two];}
   if(name==='duplicate-static-animated'){const one=raw.payload.drawables.find(d=>d.animation),two=structuredClone(one);const first={...one,animation:undefined};raw.payload.drawables=[first,two];}
   if(name==='collision-return'){const one={...d,asset:{...d.asset,id:'mesh:first',projectPath:'assets/a.obj@b.obj',sourceHash:'c',derivedHash:undefined}},two={...d,asset:{...d.asset,id:'mesh:second',projectPath:'assets/a.obj',sourceHash:'b.obj@c',derivedHash:undefined}};raw.payload.drawables=[one,two,structuredClone(one)];}
   if(name.startsWith('selected-')){const one=structuredClone(raw.payload.drawables.find(d=>d.animation)),two=structuredClone(one);two.animation.state.instanceId='last-instance';
    if(name==='selected-source-path')two.animation.sourcePath='animations/changed.json';
    if(name==='selected-source-hash')two.animation.sourceHash='c'.repeat(64);
    if(name==='selected-descriptor')two.animation.descriptorPath='animations/descriptor.json';
    if(name==='selected-skin')two.animation.skinId='skin:changed';
    if(name==='selected-resource-hash')two.asset.sourceHash='b'.repeat(64);
    if(name==='selected-resource-id')two.asset.id='mesh:changed';
    if(name==='selected-machine')two.animation.machine={path:'machine.json',checkpoint:{machineHash:'a',sourceHash:'b'}};
    if(name==='selected-morph')two.morph={value:1};
    if(name==='selected-constraints')two.constraints={constraintPath:'c',constraintHash:'h',sourceHash:'s'};
    if(name==='selected-lod')two.animationLod={value:1};
    if(name==='selected-bone-lod')two.boneLod={value:1};
    if(name==='selected-error')two.animation.sourceHash=1n;
    raw.payload.drawables=[one,two,structuredClone(one)];
    if(name==='selected-state-last')raw.payload.drawables=[one,two];
    if(name==='selected-capacity')raw.payload.drawables=[...Array.from({length:70},(_,i)=>({...structuredClone(one),asset:{...one.asset,id:'mesh:capacity-'+i}})),one,two];
   }
   return outcome(()=>{if(owned)api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(raw.payload);return api.createViewportResourceTargets()(raw,visible,'project');});
  });equal(results[0],results[1],'targets/error '+name);comparisons++;
 }
 let reads=0;for(const mode of ['asset-getter','lod-getter','lod-iterator']){
  const results=apis.map(api=>{const raw=structuredClone(snapshot),d=raw.payload.drawables.find(d=>d.visible&&d.asset&&d.asset.projectPath.endsWith('.obj')),seen=[],asset=d.asset;
   if(mode==='asset-getter')Object.defineProperty(d,'asset',{get(){seen.push('asset');return asset;}});
   if(mode==='lod-getter')Object.defineProperty(d,'resourceLod',{get(){seen.push('lod');return undefined;}});
   if(mode==='lod-iterator'){const resources=[asset,{...asset,id:'mesh:alternate',projectPath:'assets/alternate.obj'}];resources[Symbol.iterator]=function*(){seen.push('iterator');yield this[1];yield this[0];};d.resourceLod={version:'native-static-mesh-lod/1',resources};}
   const result=outcome(()=>api.createViewportResourceTargets()(raw,true,'project'));return{result,seen};
  });equal(results[0],results[1],'generic access '+mode);reads++;
 }
 return{comparisons,reads,fixtureDrawables:snapshot.payload.drawables.length};
};
const arms=apis.map(api=>{const raw=structuredClone(snapshot),controller=api.ownNativeControllerRender(raw.payload.controller),own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');const states=Array.from({length:24},(_,i)=>({...raw,tick:raw.tick+i,sequence:raw.sequence+i,payload:own({...raw.payload,controller,drawables:structuredClone(raw.payload.drawables).map(d=>({...d,...(d.worldMatrix?{worldMatrix:d.worldMatrix.map((v,j)=>j===12?v+i*.01:v)}:{})}))})}));const frames=api.createViewportFrameSource(states[0]),content=api.createViewportContentSource(frames,true,'project');return{states,frames,content};});
function pass(index,n){const arm=arms[index];arm.frames.publish(arm.states[n]);const content=arm.content.getSnapshot();check(content.selection,'private selection absent');return content.selection.imageKey.length+content.selection.modelTargets.length+content.selection.animationTargets.length;}
window.timing=()=>{for(let n=0;n<24;n++){const values=arms.map(a=>{a.frames.publish(a.states[n]);return a.content.getSnapshot().selection;});equal(values[0],values[1],'full selection exact');}for(let i=0;i<96;i++){equal(pass(0,i%24),pass(1,i%24),'complete selection equality');}const rounds=[];for(let round=0;round<21;round++){const values=[];for(const index of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let i=0;i<24;i++)sum+=pass(index,i);values[index]={ms:(performance.now()-start)/24,sum};}equal(values[0].sum,values[1].sum,'complete work');rounds.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}return rounds;};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','selected-key-batch','PRIVATE_SELECTED_KEYS_ALL_FIELDS_LAST_BINDING_CAPACITY_COMPLETE_SELECTION',[
 {id:'private-generic-targets-access-errors-complete-content-alternating-timing',run(){const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.verify.comparisons,124);assert.equal(r.verify.reads,3);assert.equal(r.timing.length,21);const median=values=>values.toSorted((a,b)=>a-b)[10],originalMedianMs=median(r.timing.map(x=>x.originalMs)),candidateMedianMs=median(r.timing.map(x=>x.candidateMs));const a={originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs,verify:r.verify,candidate,candidateSha256:hashFile(candidate),productionChanged:false};a.decision=a.reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';save('analysis.json',JSON.stringify(a,null,2));return a;}}
],[...inputs,electron],()=>files);
