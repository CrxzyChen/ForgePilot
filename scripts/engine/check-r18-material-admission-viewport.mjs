import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';

const root=resolve('artifacts/engine-functional/r18-material-admission-reuse');mkdirSync(root,{recursive:true});
const out=mkdtempSync(join(root,'viewport-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const baselinePath='artifacts/engine-functional/R18/material-admission-reuse-before/run-2Trtp8/result.json',baseline=readJson(baselinePath);
const rendererSource='studio/electron/renderer/webgl3d-renderer.ts';
const before=join(dirname(baselinePath),baseline.sourceSnapshots[rendererSource]);assert.equal(hashFile(before),baseline.hashes[rendererSource]);
const original=readFileSync(before,'utf8');
// Keep every original statement; relocate imports only so the original renderer
// uses exactly the same current dependencies as the candidate in this test.
const oracle=save('original-webgl3d-renderer.ts',original.replace(/from (['"])(\.[^'"]+)\1/gu,(_all,_quote,p)=>'from '+JSON.stringify(resolve(dirname(rendererSource),p).replaceAll('\\','/'))));
const helperSource='scripts/fixtures/controller-viewport-capture.ts';let helper=readFileSync(helperSource,'utf8');
const edits=[];
function replace(a,b){assert.equal(helper.split(a).length,2,a);helper=helper.replace(a,b);edits.push({before:a,after:b});}
const ownerPath=JSON.stringify(resolve('studio/workspace/native-runtime-publication.ts').replaceAll('\\','/'));
replace('const owned=new Set(),work=',`import{createRuntimeRenderPayloadOwner}from${ownerPath};
const materialOwner=createRuntimeRenderPayloadOwner('message-port-transfer/1');
async function receivePrivate(payload){const channel=new MessageChannel();try{const reply=new Promise((resolve,reject)=>{channel.port2.onmessage=e=>{try{resolve(materialOwner(e.data))}catch(error){reject(error)}};channel.port2.onmessageerror=reject;});channel.port1.postMessage(payload);return await reply;}finally{channel.port1.close();channel.port2.close();}}
const owned=new Set(),work=`);
replace('current=JSON.parse(await window.controllerFrames.next());render();','current=JSON.parse(await window.controllerFrames.next());current.payload=await receivePrivate(current.payload);render();');
replace('metrics=()=>({tick:current.tick,','metrics=()=>({materialValidations:globalThis.__r18MaterialValidations??0,tick:current.tick,');
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'material-admission-reference-and-counter',setup(api){
 if(frozenRenderer)api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}));
 api.onLoad({filter:/native-material-policy\\.ts$/},args=>{const source=readFileSync(args.path,'utf8'),marker='): asserts value is NativeMaterialBinding {';assert.equal(source.split(marker).length,2);return{contents:source.replace(marker,marker+'\\n  (globalThis as any).__r18MaterialValidations=((globalThis as any).__r18MaterialValidations??0)+1;'),loader:'ts',resolveDir:resolve(args.path,'..')};});
}}]`);
save('helper-edits.json',JSON.stringify({source:helperSource,sha256:hashFile(helperSource),edits,scope:'Private proof harness only. Same ordinary EngineViewport/resources, actual browser MessageChannel receiver, scalar validator-entry count; original helper assertions and device actions retained.'},null,2));
const helperPath=save('capture.ts',helper);
const {captureControllerViewport}=await import(pathToFileURL(helperPath).href);
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',prior=readJson(basis);
const frames=prior.cases[0].details.frames.slice(0,3),snapshots=frames.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const project=resolve('artifacts/engine-functional/r15-controller-async-viewport/run-zHLCxl/render-animation-4');
const priorGatePath='artifacts/engine-functional/R18/material-admission-viewport/run-WAjb5U/result.json',priorGate=readJson(priorGatePath);
assert.equal(priorGate.failures.length,1);assert(priorGate.failures[0].error.includes('assert(warm>0)'));
const preservedProbe='artifacts/engine-functional/r18-material-admission-reuse/viewport-nvUhXg/executed-probe.mjs';
assert.equal(hashFile(preservedProbe),priorGate.hashes[resolve(process.argv[1])]);
for(const[p,h]of Object.entries(priorGate.hashes))if(resolve(p)!==resolve(process.argv[1]))assert.equal(hashFile(p),h,p);
for(const[p,h]of Object.entries(priorGate.artifactHashes))assert.equal(hashFile(p),h,p);
const priorOutput=resolve('artifacts/engine-functional/r18-material-admission-reuse/viewport-nvUhXg');
assert.equal(hashFile(helperPath),hashFile(join(priorOutput,'capture.ts')));assert.equal(hashFile(oracle),hashFile(join(priorOutput,'original-webgl3d-renderer.ts')));
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-material-admission-deps',metafile:true,logLevel:'silent'});
const cases=[{id:'full-controller-source-frames-private-receiver-current-original-pixels-stable-work-and-device-rebuild',async run(){
 const reports=[];
 for(const [name,frozen]of [['original',oracle],['current',undefined]]){
  const output=join(name==='original'?priorOutput:out,name),p=name==='original'?join(output,'studio.json'):await captureControllerViewport(output,project,snapshots,files,true,false,false,false,false,false,frozen);
  const r=readJson(p);assert.equal(r.status,'PASS');assert.equal(r.samples.length,3);assert.deepEqual(r.samples.map(s=>s.tick),snapshots.map(s=>s.tick));
  assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
  assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);
  assert.equal(r.lifecycle.device.after.selected.gpu.residentDrawables,128);
  // Stable sequence-only refresh correctly performs no draw in either build.
  // The original resize actions force two real draws of the same material graph.
  const warm=r.lifecycle.returned.materialValidations-r.stable.after.materialValidations;
  if(name==='original')assert(warm>0);else assert.equal(warm,0);
  const a=readRgbaCapture(join(output,'before-device.png')),b=readRgbaCapture(join(output,'after-device.png'));assert.deepEqual(a,b);
  reports.push({name,path:p,warmMaterialValidations:warm,firstMaterialValidations:r.samples[0].materialValidations,finalMaterialValidations:r.samples.at(-1).materialValidations,deviceRecovered:true,retiredGlObjects:r.release.owned});
 }
 let pairs=0;for(const name of ['frame-0.png','frame-2.png','before-device.png','after-device.png']){
  const a=readRgbaCapture(join(priorOutput,'original',name)),b=readRgbaCapture(join(out,'current',name));assert.deepEqual(a,b);pairs++;
 }
 const result={reports,pixelPairs:pairs,devicePixelPairs:2,actualFrames:6,actorsPerFrame:32,drawablesPerFrame:672,reusedOriginal:priorGatePath,preservedHarnessFailure:'The initial checker incorrectly expected sequence-only refresh to redraw. Its original capture passed and is reused unchanged; resize already forces actual draws.',qualification:'NOT_RUN'};
 save('comparison.json',JSON.stringify(result,null,2)+'\n');return result;
}}];
await runEngineGate('R18','r18-engine-qualification/1','material-admission-viewport','ACTUAL_PRIVATE_RECEIVER_RENDERER_PARITY_NOT_PERFORMANCE',cases,
 [process.argv[1],'docs/testing/R18-MATERIAL-ADMISSION-REUSE-v1.json',baselinePath,before,helperSource,basis,priorGatePath,preservedProbe,...Object.keys(priorGate.artifactHashes),...frames,...walk(project),...Object.keys(deps.metafile.inputs),'target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>files);
console.log(JSON.stringify({output:out}));
