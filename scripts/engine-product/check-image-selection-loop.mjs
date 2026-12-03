/** Exact image references and whole content selection in real Electron. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-IMAGE-SELECTION-LOOP.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/image-selection-loop-check-')),files=[],inputs=new Set([contract,spec.source,spec.snapshot,import.meta.filename]);
const save=(name,value)=>{const p=join(out,name);writeFileSync(p,value);files.push(p);return p;};
const original=readFileSync(spec.snapshot,'utf8'),anchor='  return !projectRoot || !visible ? [] : [...new Map(drawables';assert.equal(original.split(anchor).length,2);
const addition=`  if (projectRoot && visible && isPrivateRuntimeRenderData(drawables) &&
      Object.getPrototypeOf(drawables) === Array.prototype &&
      !Object.hasOwn(drawables, 'filter') && !Object.hasOwn(drawables, 'constructor')) {
    const images = new Map<string, NonNullable<RuntimeRenderSnapshot['payload']['drawables'][number]['asset']>>();
    for (let index = 0; index < drawables.length; index++) {
      if (!(index in drawables)) continue;
      const drawable = drawables[index];
      if (!drawable.visible) continue;
      if (drawable.primitive === 'sprite2d') {
        if (drawable.asset !== undefined) images.set(drawable.asset.id, drawable.asset);
      } else if (drawable.primitive === 'mesh3d') {
        const material = drawable.materialBinding;
        if (drawable.texture !== undefined) images.set(drawable.texture.id, drawable.texture);
        if (material?.normalTexture !== undefined) images.set(material.normalTexture.id, material.normalTexture);
        if (material?.metallicRoughnessTexture !== undefined) images.set(material.metallicRoughnessTexture.id, material.metallicRoughnessTexture);
      }
    }
    return [...images.values()];
  }
`;
const candidateSource=original.replace(anchor,addition+anchor),candidate=save('candidate.ts',candidateSource);
const fixture=resolve('artifacts/engine-product/N08/input-capture-page-prepared-bNQssx/capture-6D2C3H/result.json'),snapshot=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot;inputs.add(fixture);assert(snapshot.payload.drawables.length>1000);
for(const[name,contents]of [['Baseline',original],['Candidate',candidateSource]]){
 const path=join(out,name+'.js');const b=await build({stdin:{contents:`export{selectViewportImages,createViewportContentSource}from'./studio/electron/renderer/viewport-content-source.ts';export{createViewportFrameSource}from'./studio/electron/renderer/viewport-frame-source.ts';export{createRuntimeRenderPayloadOwner}from'./studio/workspace/native-runtime-publication.ts';export{ownNativeControllerRender}from'./studio/resource-validation/native-controller-render.ts';`,resolveDir:process.cwd(),loader:'ts'},outfile:path,bundle:true,platform:'browser',format:'iife',globalName:name,metafile:true,logLevel:'silent',plugins:[{name:'image-loop-arm',setup(b){b.onLoad({filter:/viewport-content-source\.ts$/},a=>({contents,loader:'ts',resolveDir:dirname(a.path)}));}}]});files.push(path);save(name+'-meta.json',JSON.stringify(b.metafile));for(const p of Object.keys(b.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
}
save('test.js',`const snapshot=${JSON.stringify(snapshot)},apis=[Baseline,Candidate];
const check=(x,m)=>{if(!x)throw Error(m)},key=x=>JSON.stringify(x),equal=(a,b,m)=>check(key(a)===key(b),m),outcome=fn=>{try{return{value:fn()}}catch(e){return{error:{name:e.name,message:e.message}}}};
window.verify=()=>{const ref=(id,n)=>({id,projectPath:'assets/'+id+'.png',sourceHash:String(n)}),a=ref('texture:a',1),b=ref('texture:b',2),c=ref('texture:a',3);
const cases=[[],[{visible:true,primitive:'sprite2d',asset:a}],[{visible:true,primitive:'mesh3d',texture:a,materialBinding:{normalTexture:b,metallicRoughnessTexture:c}}],[{visible:true,primitive:'sprite2d',asset:a},{visible:false,primitive:'sprite2d',asset:b},{visible:true,primitive:'sprite2d',asset:c}],[{visible:true,primitive:'shape2d',asset:a}],[{visible:true,primitive:'mesh3d'}],[,{visible:true,primitive:'sprite2d',asset:a}],[{visible:true,primitive:'sprite2d',asset:null}],snapshot.payload.drawables];let comparisons=0;
for(const rows of cases)for(const owned of [false,true])for(const visible of [false,true])for(const project of [undefined,'','project']){const results=apis.map(api=>{const data=structuredClone(rows),input=owned?api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(data):data;const r=outcome(()=>api.selectViewportImages(input,visible,project));if(r.value)for(const value of r.value)check(input.some(d=>d&&[d.asset,d.texture,d.materialBinding?.normalTexture,d.materialBinding?.metallicRoughnessTexture].includes(value)),'detached resource reference');return r;});equal(results[0],results[1],'image result/error');comparisons++;}
let reads=0;for(const mode of ['getter','filter','constructor','sparse']){const results=apis.map(api=>{const accesses=[],d={visible:true,primitive:'sprite2d',asset:a},rows=[d];if(mode==='getter')Object.defineProperty(d,'asset',{get(){accesses.push('asset');return a;}});if(mode==='filter')Object.defineProperty(rows,'filter',{value:()=>{accesses.push('custom-filter');return[];}});if(mode==='constructor')Object.defineProperty(rows,'constructor',{value:null});if(mode==='sparse')rows.length=5;const result=outcome(()=>api.selectViewportImages(rows,true,'project'));return{result,accesses};});equal(results[0],results[1],'generic access behavior');reads++;}
for(const property of ['filter','constructor']){const results=apis.map(api=>{const rows=[{visible:true,primitive:'sprite2d',asset:a}];rows[property]=null;api.createRuntimeRenderPayloadOwner('message-port-transfer/1')(rows);return outcome(()=>api.selectViewportImages(rows,true,'project'));});equal(results[0],results[1],'custom owned array fallback');reads++;}
return{comparisons,reads,fixtureDrawables:snapshot.payload.drawables.length};};
const arms=apis.map(api=>{const raw=structuredClone(snapshot),controller=api.ownNativeControllerRender(raw.payload.controller),own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1');const states=Array.from({length:24},(_,i)=>({...raw,tick:raw.tick+i,sequence:raw.sequence+i,payload:own({...raw.payload,controller,drawables:structuredClone(raw.payload.drawables).map(d=>({...d,...(d.worldMatrix?{worldMatrix:d.worldMatrix.map((v,j)=>j===12?v+i*.01:v)}:{})}))})}));const frames=api.createViewportFrameSource(states[0]),content=api.createViewportContentSource(frames,true,'project');return{states,frames,content};});
function pass(index,n){const arm=arms[index];arm.frames.publish(arm.states[n]);const content=arm.content.getSnapshot();check(content.selection,'private selection absent');return content.selection.imageKey.length+content.selection.modelTargets.length+content.selection.animationTargets.length;}
window.timing=()=>{for(let i=0;i<96;i++){equal(pass(0,i%24),pass(1,i%24),'complete selection equality');}const rounds=[];for(let round=0;round<21;round++){const values=[];for(const index of round%2?[1,0]:[0,1]){let sum=0;const start=performance.now();for(let i=0;i<24;i++)sum+=pass(index,i);values[index]={ms:(performance.now()-start)/24,sum};}equal(values[0].sum,values[1].sum,'complete work');rounds.push({round,originalMs:values[0].ms,candidateMs:values[1].ms});}return rounds;};`);
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await w.webContents.executeJavaScript('window.timing()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,verify,timing}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','image-selection-loop','EXACT_IMAGE_REFERENCES_AND_COMPLETE_CONTENT_SELECTION_LOCAL',[
 {id:'private-generic-images-access-errors-complete-content-alternating-timing',run(){const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.verify.comparisons,108);assert.equal(r.verify.reads,6);assert.equal(r.timing.length,21);const median=values=>values.toSorted((a,b)=>a-b)[10],originalMedianMs=median(r.timing.map(x=>x.originalMs)),candidateMedianMs=median(r.timing.map(x=>x.candidateMs));const a={originalMedianMs,candidateMedianMs,reduction:1-candidateMedianMs/originalMedianMs,verify:r.verify,candidate,candidateSha256:hashFile(candidate),productionChanged:false};a.decision=a.reduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';save('analysis.json',JSON.stringify(a,null,2));return a;}}
],[...inputs,electron],()=>files);
