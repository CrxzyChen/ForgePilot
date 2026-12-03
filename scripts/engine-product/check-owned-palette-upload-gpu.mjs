import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {controllerProjectEvidence} from '../engine/controller-project-evidence.ts';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const prerequisite='artifacts/engine-functional/R15/controller-project-admission/run-hdmoEm/result.json',actual=controllerProjectEvidence(prerequisite);
const contract=resolve('docs/development/contracts/N08-OWNED-PALETTE-UPLOAD.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const source=resolve('scripts/engine-product/owned-palette-upload-gpu-probe.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/owned-palette-upload-gpu-')),files=[],inputs=new Set();
const save=(name,body)=>{const p=join(out,name);writeFileSync(p,body);files.push(p);return p;};
const fixture=save('fixture.json',JSON.stringify({skins:actual.source.skins,actors:actual.controller.runtimeSource.bindings.map(b=>b.id),samples:actual.journey.samples,
 pins:{poseSourceHash:actual.journey.catalog.poseSourceHash,constraintHash:actual.journey.catalog.constraintHash,morphHash:actual.journey.catalog.morphHash,baseHash:actual.journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']}}));
const replace=(s,b,a)=>{assert.equal(s.split(b).length,2,b);return s.replace(b,a);};
const results=[];
for(const frozen of [true,false]){
 const label=frozen?'before':'current',entry=save(label+'-entry.mjs',`import data from ${JSON.stringify(fixture.replaceAll('\\','/'))};import ${JSON.stringify(source.replaceAll('\\','/'))};window.__paletteFixture=data;`),bundle=join(out,label+'.js');
 const built=await build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'exact-frozen-upload-and-copy-work',setup(api){api.onLoad({filter:/(selected-skin-palette-admission|selected-skin-output-pool|webgl-animation-skinner)\.ts$/},args=>{
  const row=spec.sources.find(s=>resolve(s.path)===args.path);assert(row);let code=readFileSync(frozen?row.snapshot:args.path,'utf8');
  if(args.path.endsWith('selected-skin-palette-admission.ts'))code=replace(code,'copy: () => item.bytes.slice(),',"copy: () => {if(globalThis.__palettePhase==='owned')globalThis.__paletteWork.ownedCopies++;return item.bytes.slice();},");
  if(args.path.endsWith('webgl-animation-skinner.ts'))code=replace(code,'new Float32Array(job.palette.slice().buffer)',"(globalThis.__paletteWork[globalThis.__palettePhase==='owned'?'ownedDispatchCopies':'genericDispatchCopies']++,new Float32Array(job.palette.slice().buffer))");
  save(label+'-'+args.path.split(/[\\/]/).at(-1),code);return{contents:code,loader:'ts',resolveDir:dirname(args.path)};
 });}}]});files.push(bundle);for(const p of Object.keys(built.metafile.inputs))inputs.add(p);
 const html=save(label+'.html',`<script src="${label}.js"></script>`),result=join(out,label+'-result.json');
 const main=save(label+'.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,label+'-profile'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
 const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:60000});save(label+'-process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);results.push({label,run,result});
}
await runEngineGate('N08','engine-product-development/1','owned-palette-upload-gpu','ACTUAL_TEN_POSES_FULL_PRIVATE_GENERIC_AND_FROZEN_FIELDS_WITH_COPY_COUNTS',results.map(({label,run,result})=>({id:label+'-actual-full-palette-output-parity-and-copy-work',run(){assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error+' '+r.stack);assert.equal(run.status,0);assert.equal(r.poses.length,10);assert.equal(r.compared,7864320);assert.equal(r.ownedAfterClose,0);assert.equal(r.blockingWaits,0);const fresh=r.poses.reduce((sum,p)=>sum+p.fresh,0);assert(fresh>0);assert.equal(r.work.ownedCopies,label==='before'?fresh:0);assert.equal(r.work.ownedDispatchCopies,label==='before'?fresh:0);assert.equal(r.work.genericDispatchCopies,fresh);if(label==='current'){const previous=JSON.parse(readFileSync(results[0].result,'utf8'));assert.deepEqual(r.poses.map(p=>p.hash),previous.poses.map(p=>p.hash));assert.equal(fresh,previous.poses.reduce((sum,p)=>sum+p.fresh,0));}return r;}})),[import.meta.filename,source,contract,prerequisite,...actual.files,...spec.sources.map(row=>row.snapshot),...inputs],()=>files);
