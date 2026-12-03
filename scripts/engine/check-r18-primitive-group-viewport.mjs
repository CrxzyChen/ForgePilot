import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';

const root=resolve('artifacts/engine-functional/r18-primitive-group-reuse');mkdirSync(root,{recursive:true});
const out=mkdtempSync(join(root,'viewport-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const baselinePath='artifacts/engine-functional/R18/primitive-group-reuse-before/run-wAl4kc/result.json',baseline=readJson(baselinePath);
const rendererSource='studio/electron/renderer/webgl3d-renderer.ts';
const before=join(dirname(baselinePath),baseline.sourceSnapshots[rendererSource]);assert.equal(hashFile(before),baseline.hashes[rendererSource]);
// Retain all original statements and use the identical current dependency graph.
const oracle=save('original-webgl3d-renderer.ts',readFileSync(before,'utf8').replace(/from (['"])(\.[^'"]+)\1/gu,(_all,_quote,p)=>'from '+JSON.stringify(resolve(dirname(rendererSource),p).replaceAll('\\','/'))));
const helperSource='scripts/fixtures/controller-viewport-capture.ts';let helper=readFileSync(helperSource,'utf8');
const edits=[];
function replace(a,b){assert.equal(helper.split(a).length,2,a);helper=helper.replace(a,b);edits.push({before:a,after:b});}
const ownerPath=JSON.stringify(resolve('studio/workspace/native-runtime-publication.ts').replaceAll('\\','/'));
replace('const owned=new Set(),work=',`import{createRuntimeRenderPayloadOwner}from${ownerPath};
const groupOwner=createRuntimeRenderPayloadOwner('message-port-transfer/1');
async function receivePrivate(payload){const channel=new MessageChannel();try{const reply=new Promise((resolve,reject)=>{channel.port2.onmessage=e=>{try{resolve(groupOwner(e.data))}catch(error){reject(error)}};channel.port2.onmessageerror=reject;});channel.port1.postMessage(payload);return await reply;}finally{channel.port1.close();channel.port2.close();}}
const owned=new Set(),work=`);
replace('current=JSON.parse(await window.controllerFrames.next());render();','current=JSON.parse(await window.controllerFrames.next());current.payload=await receivePrivate(current.payload);render();');
replace('metrics=()=>({tick:current.tick,','metrics=()=>({groupSerializations:globalThis.__r18GroupSerializations??0,tick:current.tick,');
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'primitive-group-reference-and-counter',setup(api){
 if(frozenRenderer)api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}));
 api.onLoad({filter:/primitive-group-serialization\\.ts$/},args=>{const source=readFileSync(args.path,'utf8'),marker='material: unknown, roughness: unknown, mirror: boolean): string {';assert.equal(source.split(marker).length,2);return{contents:source.replace(marker,marker+'\\n  (globalThis as any).__r18GroupSerializations=((globalThis as any).__r18GroupSerializations??0)+1;'),loader:'ts',resolveDir:resolve(args.path,'..')};});
}}]`);
save('helper-edits.json',JSON.stringify({source:helperSource,sha256:hashFile(helperSource),edits,scope:'Private proof harness. Ordinary EngineViewport/resources, actual browser MessageChannel, scalar serializer-entry counter. Preserve all original helper assertions and device actions. Fresh original capture is necessary because earlier material capture did not count group serialization.'},null,2));
const helperPath=save('capture.ts',helper),{captureControllerViewport}=await import(pathToFileURL(helperPath).href);
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',prior=readJson(basis);
const frames=prior.cases[0].details.frames.slice(0,3),snapshots=frames.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const project=resolve('artifacts/engine-functional/r15-controller-async-viewport/run-zHLCxl/render-animation-4');
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-primitive-group-deps',metafile:true,logLevel:'silent'});
const cases=[{id:'full-source-frames-ordinary-viewport-group-work-pixels-and-device-rebuild',async run(){
 const reports=[];
 for(const [name,frozen]of [['original',oracle],['current',undefined]]){
  const output=join(out,name),p=await captureControllerViewport(output,project,snapshots,files,true,false,false,false,false,false,frozen);
  const r=readJson(p);assert.equal(r.status,'PASS');assert.equal(r.samples.length,3);assert.deepEqual(r.samples.map(s=>s.tick),snapshots.map(s=>s.tick));
  assert.equal(r.release.owned,0);assert.deepEqual(r.before,r.after);assert.deepEqual(r.stable.before.work,r.stable.after.work);
  assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);
  assert.equal(r.lifecycle.device.after.selected.gpu.residentDrawables,128);
  // Sequence-only refresh intentionally performs no draw. Existing resize
  // actions force two real draws of the same immutable payload.
  const warm=r.lifecycle.returned.groupSerializations-r.stable.after.groupSerializations;
  if(name==='original')assert(warm>0);else assert.equal(warm,0);
  assert.deepEqual(readRgbaCapture(join(output,'before-device.png')),readRgbaCapture(join(output,'after-device.png')));
  reports.push({name,path:p,resizeGroupSerializations:warm,firstGroupSerializations:r.samples[0].groupSerializations,finalGroupSerializations:r.samples.at(-1).groupSerializations,deviceRecovered:true,retiredGlObjects:r.release.owned});
 }
 let pairs=0;for(const name of ['frame-0.png','frame-2.png','before-device.png','after-device.png']){
  assert.deepEqual(readRgbaCapture(join(out,'original',name)),readRgbaCapture(join(out,'current',name)));pairs++;
 }
 const result={reports,pixelPairs:pairs,devicePixelPairs:2,actualFrames:6,actorsPerFrame:32,drawablesPerFrame:672,qualification:'NOT_RUN'};
 save('comparison.json',JSON.stringify(result,null,2)+'\n');return result;
}}];
await runEngineGate('R18','r18-engine-qualification/1','primitive-group-viewport','ACTUAL_PRIVATE_RECEIVER_GROUP_PARITY_NOT_PERFORMANCE',cases,
 [process.argv[1],'docs/testing/R18-PRIMITIVE-GROUP-REUSE-v1.json',baselinePath,before,helperSource,basis,...frames,...walk(project),...Object.keys(deps.metafile.inputs),'target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>files);
console.log(JSON.stringify({output:out}));
