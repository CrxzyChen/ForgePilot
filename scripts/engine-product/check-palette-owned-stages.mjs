/** Batch timings on matrices produced by the installed private presentation owner. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-owned-stages-')),files=[],inputs=new Set([import.meta.filename,electron]);
function save(name,value){const p=join(out,name);writeFileSync(p,value);files.push(p);return p;}
const receipt=resolve('artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json'),gate=JSON.parse(readFileSync(receipt,'utf8'));inputs.add(receipt);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,6);assert(!gate.failures.length&&!gate.skips.length);
const jp=Object.keys(gate.artifactHashes).find(p=>p.endsWith('journey.json')),sp=Object.keys(gate.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
for(const p of[jp,sp]){assert.equal(hashFile(p),gate.artifactHashes[p]);inputs.add(p);}
const journey=JSON.parse(readFileSync(jp,'utf8')),model=JSON.parse(readFileSync(sp,'utf8'));
const fixture={skins:model.skins,samples:journey.samples,catalog:journey.catalog,pins:{poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}};
const palettePath=resolve('studio/animation/native-controller-palette.ts'),source=readFileSync(palettePath,'utf8');inputs.add(palettePath);
const contract=save('contract.json',JSON.stringify({identity:'n08-palette-owned-stages/1',createdAt:new Date().toISOString(),
 method:'Current-source packer and copying presentation owner produce real admitted frozen matrices; no production mutations. Four batch stages plus full prepare compare mutable and frozen matrices. Warm80calls;21rotated rounds of20complete32actor workloads. Fresh-owner case pre-admits20packets outside timer; timer includes first lazy field materialization plus fullprepare. Separate workloads, not additive CPU attribution. No per-matrix timers.',
 stages:['finite-shape','spread-copy','inverse-after-copy','matrix-complete','prepare-materialized','prepare-first-read'],
 qualification:'NOT_RUN',ordinaryWindow:false,sourceHashes:{[palettePath]:hashFile(palettePath),[import.meta.filename]:hashFile(import.meta.filename),[jp]:hashFile(jp),[sp]:hashFile(sp)}},null,2));inputs.add(contract);
const js=join(out,'api.js');
const bundled=await build({stdin:{contents:`export{NativeControllerPalettePlan,diagnosticMatrix}from'./studio/animation/native-controller-palette.ts';
export{assertAnimationMatrixInverse}from'./studio/engine-math/animation-math.ts';
export{packNativeControllerRender}from'./studio/presentation/native-controller-wire.ts';
export{ownPresentationNativeControllerRender,isOwnedNativeControllerRender}from'./studio/resource-validation/native-controller-render.ts';`,
 resolveDir:process.cwd(),loader:'ts'},outfile:js,bundle:true,platform:'browser',format:'iife',globalName:'API',metafile:true,logLevel:'silent',
 plugins:[{name:'expose-current-private-matrix-for-batch-diagnostic',setup(b){b.onLoad({filter:/native-controller-palette\.ts$/},a=>({contents:source+'\nexport{matrix as diagnosticMatrix};',loader:'ts',resolveDir:dirname(a.path)}));}}]});
files.push(js);save('meta.json',JSON.stringify(bundled.metafile));for(const p of Object.keys(bundled.metafile.inputs))if(p!=='<stdin>')inputs.add(resolve(p));
function browser(fixture){
 const check=(v,m)=>{if(!v)throw Error(m);},equal=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m);
 const raw=fixture.samples.map(s=>({version:'native-controller-render/1',catalog:fixture.catalog,observation:{version:'native-animation-pose-observation/1',session:'session:palette-stage',revision:'palette-stage',tick:s.tick,actors:s.actors}}));
 const wires=raw.map(API.packNativeControllerRender),owned=wires.map(API.ownPresentationNativeControllerRender);
 const allMatrices=rows=>rows.map(s=>s.actors.flatMap(a=>Object.values(a.boneWorlds)));
 const frozen=owned.map(p=>p.observation),matrices={mutable:allMatrices(fixture.samples),owned:allMatrices(frozen)};
 check(owned.every(API.isOwnedNativeControllerRender),'private ownership');
 check(matrices.owned.every(ms=>ms.length===512&&ms.every(m=>Object.isFrozen(m)&&m.length===16)),'512 frozen matrices per frame');
 for(let n=0;n<10;n++)equal(matrices.mutable[n],matrices.owned[n],'same numeric workload');
 const actors=fixture.samples[0].actors.map(a=>a.instance),plan=new API.NativeControllerPalettePlan(fixture.skins,actors,fixture.pins,4);
 const frame=f=>actors.map(a=>fixture.skins.map(s=>Array.from(f.packedPalette(a,s.id))));
 for(let n=0;n<10;n++)equal(frame(plan.prepare(fixture.samples[n].actors,fixture.samples[n].tick)),frame(plan.prepare(frozen[n].actors,frozen[n].tick)),'owned and mutable full palettes');
 // Copies are prepared outside the inverse-only stage: the production assertion
 // receives a detached mutable copy, even when its source was frozen.
 const copies=Object.fromEntries(Object.entries(matrices).map(([k,rows])=>[k,rows.map(ms=>ms.map(m=>[...m]))]));
 const stages={
  'finite-shape':ms=>{for(const value of ms)check(Array.isArray(value)&&value.length===16&&!value.some(v=>typeof v!=='number'||!Number.isFinite(v)),'shape');return ms.length;},
  'spread-copy':ms=>{const retained=ms.map(value=>[...value]);window.retained=retained;return retained.length;},
  'inverse-after-copy':ms=>{for(const value of ms)API.assertAnimationMatrixInverse(value,'/matrix');return ms.length;},
  'matrix-complete':ms=>{const retained=ms.map(value=>API.diagnosticMatrix(value,true));window.retained=retained;return retained.length;}
 };
 const tasks=[];
 for(const kind of ['mutable','owned'])for(const [stage,fn]of Object.entries(stages)){
  const rows=stage==='inverse-after-copy'?copies[kind]:matrices[kind];
  tasks.push({kind,stage,run:n=>fn(rows[n%10])});
 }
 for(const kind of ['mutable','owned']){
  const samples=kind==='mutable'?fixture.samples:frozen;
  tasks.push({kind,stage:'prepare-materialized',run:n=>plan.prepare(samples[n%10].actors,samples[n%10].tick).report().bytes});
 }
 tasks.push({kind:'owned',stage:'prepare-first-read',setup:count=>Array.from({length:count},(_,n)=>API.ownPresentationNativeControllerRender(wires[n%10])),
  run:(n,packets)=>{const o=packets[n].observation;return plan.prepare(o.actors,o.tick).report().bytes;}});
 const execute=(t,count)=>{const prepared=t.setup?.(count);let sum=0;const start=performance.now();for(let n=0;n<count;n++)sum+=t.run(n,prepared);return{ms:(performance.now()-start)/count,sum};};
 for(const t of tasks)execute(t,80);
 const rows=[];
 for(let round=0;round<21;round++)for(let at=0;at<tasks.length;at++){
  const t=tasks[(at+round)%tasks.length],v=execute(t,20);
  check(v.sum===(t.stage.startsWith('prepare')?32768:512)*20,'complete measured work');
  rows.push({round,kind:t.kind,stage:t.stage,...v});
 }
 return{status:'PASS',checks:{frames:10,matricesPerFrame:512,paletteByteComparisons:1280,ownedFrozen:true},rows};
}
save('test.js','window.run=()=>('+browser.toString()+')('+JSON.stringify(fixture)+');');
const html=save('index.html','<script src="api.js"></script><script src="test.js"></script>'),rawResult=join(out,'result.json');files.push(rawResult);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const result=await w.webContents.executeJavaScript('window.run()');fs.writeFileSync(${JSON.stringify(rawResult)},JSON.stringify({...result,versions:process.versions}));w.close();app.exit(0);}catch(e){fs.writeFileSync(${JSON.stringify(rawResult)},JSON.stringify({status:'FAIL',error:String(e.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','palette-owned-stages','CURRENT_OWNER_FROZEN_MATRIX_BATCH_STAGES_NOT_ORDINARY_LATENCY',[
 {id:'admitted-frozen-matrices-exact-palettes-and-complete-batch-work',run(){
  const p=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);
  const r=JSON.parse(readFileSync(rawResult,'utf8'));assert.equal(p.status,0,r.error);assert.equal(r.status,'PASS');assert.equal(r.rows.length,231);
  const timing=[];for(const kind of ['mutable','owned'])for(const stage of ['finite-shape','spread-copy','inverse-after-copy','matrix-complete','prepare-materialized','prepare-first-read']){
   const rows=r.rows.filter(r=>r.kind===kind&&r.stage===stage);if(!rows.length)continue;assert.equal(rows.length,21);
   timing.push({kind,stage,medianMs:rows.map(r=>r.ms).toSorted((a,b)=>a-b)[10]});
  }
  const a={status:'MEASURED_BATCH_STAGES',checks:r.checks,timing,productionChanged:false,ordinaryLatency:'NOT_MEASURED',contract};save('analysis.json',JSON.stringify(a,null,2));return a;
 }}
],[...inputs],()=>files);
