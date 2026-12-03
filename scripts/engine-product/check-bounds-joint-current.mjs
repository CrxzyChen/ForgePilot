/** Replay the original frame-cache assertions, with the explicit actual-work delta. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build,transform} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8'));
const originalPath=resolve('scripts/engine/check-r15-controller-frame-bounds-reuse.ts'),currentTest=readFileSync(originalPath,'utf8');
const frozenContract=resolve('docs/development/contracts/N08-BOUNDS-JOINT-REUSE.json'),frozen=JSON.parse(readFileSync(frozenContract,'utf8'));
const originalTest=frozen.sources.find(r=>resolve(r.path)===originalPath);assert(originalTest);assert.equal(hashFile(originalTest.snapshot),originalTest.sha256);
const original=readFileSync(originalTest.snapshot,'utf8'),originals=new Map(frozen.sources.slice(0,2).map(r=>{assert.equal(hashFile(r.snapshot),r.sha256);return[resolve(r.path),r.snapshot];}));
const proofPath=resolve('artifacts/engine-product/N08/bounds-joint-production-comment-equivalence.json'),proof=JSON.parse(readFileSync(proofPath,'utf8'));for(const r of proof.sources)assert.equal(hashFile(r.path),r.after);
// Historical data supplies immutable pose fixtures, not current process acceptance.
const reference='artifacts/engine-functional/R15/controller-project-admission/run-H94lNr/result.json';
const receipt=JSON.parse(readFileSync(reference,'utf8'));
assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,6);assert(!receipt.failures.length&&!receipt.skips.length);
for(const[p,h]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(p),h,p);
const journeyPath=Object.keys(receipt.artifactHashes).find(p=>p.endsWith('journey.json'));
const sourcePath=Object.keys(receipt.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
assert(journeyPath&&sourcePath);
const controllerPath=join(dirname(sourcePath),'controllers.json');assert(receipt.artifactHashes[controllerPath]);
const actual={journey:JSON.parse(readFileSync(journeyPath,'utf8')),source:JSON.parse(readFileSync(sourcePath,'utf8')),controller:JSON.parse(readFileSync(controllerPath,'utf8')),files:[reference,...Object.keys(receipt.artifactHashes)]};
assert.equal(actual.journey.samples.length,10);assert(actual.journey.samples.every(s=>s.actors.length===32));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-joint-current-cache-')),files=[],inputs=new Set([manifest,originalPath,reference,import.meta.filename,electron,...actual.files,frozenContract,originalTest.snapshot,proofPath,...originals.values()]);
const save=(n,v)=>{const p=join(out,n);writeFileSync(p,v);files.push(p);return p;};
const replacements=new Map(spec.sources.map(r=>{assert.equal(hashFile(r.candidate),r.sha256);inputs.add(r.path);inputs.add(r.candidate);return[resolve(r.path),r.path];}));
for(const arm of['Baseline','Candidate']){
 const outfile=join(out,arm+'.js'),r=await build({stdin:{contents:`export{NativeControllerBounds}from'./studio/animation/native-controller-bounds.ts';export{NativeControllerPalettePlan}from'./studio/animation/native-controller-palette.ts';export{compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart}from'./studio/animation/native-controller-morph-gpu.ts';export{ControllerFrameBoundsCache}from'./studio/electron/renderer/controller-frame-bounds-cache.ts';`,loader:'ts',resolveDir:process.cwd()},outfile,bundle:true,platform:'browser',format:'iife',globalName:arm,metafile:true,logLevel:'silent',
  plugins:[{name:'exact-bounds-candidate',setup(b){b.onLoad({filter:/(native-controller-bounds|controller-frame-bounds-cache)\.ts$/},a=>({contents:readFileSync((arm==='Candidate'?replacements:originals).get(resolve(a.path)),'utf8'),loader:'ts',resolveDir:dirname(a.path)}));}}]});
 files.push(outfile);save(arm+'-meta.json',JSON.stringify(r.metafile));for(const p of Object.keys(r.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
 const testSource=arm==='Candidate'?currentTest:original;let body=testSource.slice(testSource.indexOf('const actual='));
 const anchor=`controllerProjectEvidence('${reference}')`;assert.equal(body.split(anchor).length,2);body=body.replace(anchor,()=>JSON.stringify(actual));

 const code=`window.run${arm}=async()=>{const assert=globalThis.require('node:assert/strict');const{ControllerFrameBoundsCache,NativeControllerBounds,NativeControllerPalettePlan,compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart}=${arm};let result;
 async function runEngineGate(_phase,_identity,_task,_scope,cases){assert.equal(cases.length,1);result=await cases[0].run();}
 ${body}
 return result;};`;
 save(arm+'-test.js',(await transform(code,{loader:'ts',target:'es2022'})).code);
}
const html=save('index.html','<script src="Baseline.js"></script><script src="Candidate.js"></script><script src="Baseline-test.js"></script><script src="Candidate-test.js"></script>'),result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{nodeIntegration:true,contextIsolation:false,backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const baseline=await w.webContents.executeJavaScript('window.runBaseline()'),candidate=await w.webContents.executeJavaScript('window.runCandidate()');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',baseline,candidate}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','bounds-joint-current-cache','CURRENT_MAINTAINED_CACHE_CASE_AND_FROZEN_ORIGINAL_ASSERTIONS',[
 {id:'original-baseline-and-candidate-mutation-capacity-owner-replacement-and-clear',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);
  const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');
  for(const a of[r.baseline,r.candidate]){assert.equal(a.comparisons,2560);assert.equal(a.reusedBounds,1280);assert.equal(a.foreignRejections,4);assert(a.capacity128And129Verified&&a.framePayloadBudgetVerified&&a.callerMutationIsolated);assert.equal(a.afterClearBytes,0);}
  assert(r.candidate.computedJointCorners<r.baseline.computedJointCorners);return r;
 }}
],[...inputs],()=>files);
