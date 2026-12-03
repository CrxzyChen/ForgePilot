/** Actual pending work must retire across generation and workspace changes. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const prior=resolve('artifacts/engine-functional/N08/pending-input-cutover-gpu/run-FlDY9q/result.json');
const receipt=JSON.parse(readFileSync(prior,'utf8')),origin=resolve('artifacts/engine-product/N08/input-candidate-gpu-FBdkgF');
const source=join(origin,'capture.ts');assert.equal(hashFile(source),receipt.hashes[source]??receipt.artifactHashes[source]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-input-scope-')),files=[],inputs=[import.meta.filename,prior,source,'docs/development/contracts/N08-PENDING-INPUT-DISPOSE-PROGRAM.json',...Object.keys(receipt.hashes)];
const cases=[];
for(const variant of ['candidate','baseline'])for(const mode of ['generation','project']){
 const area=join(out,variant+'-'+mode),project=join(area,'project'),other=join(area,'other');cpSync(join(origin,'render-animation-4'),project,{recursive:true});cpSync(project,other,{recursive:true});
 const snapshots=[0,1,2].map(i=>JSON.parse(readFileSync(join(origin,'reference','frame-'+i+'.json'),'utf8')));
 if(mode==='generation'){snapshots[2].generation++;snapshots[2].sessionId+='-replacement';snapshots[2].payload.controller.observation.session=snapshots[2].sessionId;}
 let code=readFileSync(source,'utf8');
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);};
 replace('heldForRaf:globalThis.__heldForRaf??0,','cancelled:globalThis.__scopeCancelled??[],heldForRaf:globalThis.__heldForRaf??0,');
 const hook="const anchor='    pending.task.return([]);';";
 replace(hook,`const cancel='pendingPresentations.delete(canvas);pending.task.return([]);';assert.equal(contents.split(cancel).length,2);contents=contents.replace(cancel,'(globalThis.__scopeCancelled??=[]).push(pending.input.snapshot.tick);'+cancel);`+hook);
 if(mode==='project'){
  replace('projectRoot=${JSON.stringify(rootPath)}/>','projectRoot={current.tick===135?'+JSON.stringify(other.replaceAll('\\','/'))+':'+JSON.stringify(project.replaceAll('\\','/'))+'}/>');
  replace("calls.frame++;return fs.readFileSync", "calls.frame++;if(index===2){owner.dispose();owner=new StudioCommandRegistry({projectRoot:"+JSON.stringify(other.replaceAll('\\','/'))+",kernelCliPath:${JSON.stringify(resolve('target/debug/kernelctl.exe'))},playerExecutablePath:${JSON.stringify(resolve('target/debug/ai-game-player.exe'))}},'memory');}return fs.readFileSync");
  replace("require('node:path').resolve(${JSON.stringify(rootPath)}))throw Error('WORKSPACE_CHANGED')", "require('node:path').resolve(index>=3?"+JSON.stringify(other.replaceAll('\\','/'))+":${JSON.stringify(rootPath)}))throw Error('WORKSPACE_CHANGED')");
 }
 if(variant==='baseline'){
  const candidate=JSON.parse(readFileSync(resolve('artifacts/engine-product/N08/pending-input-cutover-candidate-5wys4_16/candidate.json'),'utf8'));
  for(const row of candidate.sources)code=code.replaceAll(row.candidate.replaceAll('\\','/'),row.path.replaceAll('\\','/'));
  const start=code.indexOf("const anchor='    pending.task.return([]);';"),end=code.indexOf('if(forceReady){',start);assert(start>0&&end>start);code=code.slice(0,start)+code.slice(end);
 }
 const latest="if(current.tick!==135)throw Error('OVERLAP_LATEST_TICK_INVALID');render();";
 replace(latest,"if(current.tick!==135)throw Error('OVERLAP_LATEST_TICK_INVALID');previousTick=undefined;previousComposed=undefined;baselineSequence++;render();");
 const fixedManifest=resolve('artifacts/engine-product/N08/pending-input-cutover-lifecycle-candidate-wnereaqe/candidate.json'),fixed=JSON.parse(readFileSync(fixedManifest,'utf8'));
 inputs.push(fixedManifest,...fixed.sources.map(r=>r.candidate));
 if(variant==='candidate'){
  const before=JSON.parse(readFileSync(resolve('artifacts/engine-product/N08/pending-input-cutover-candidate-5wys4_16/candidate.json'),'utf8'));
  for(const row of fixed.sources){assert.equal(hashFile(row.candidate),row.sha256);const original=before.sources.find(r=>r.path===row.path);code=code.replaceAll(original.candidate.replaceAll('\\','/'),row.candidate.replaceAll('\\','/'));}
 }else{
  const point="const cancel='pendingPresentations.delete(canvas);pending.task.return([]);';";
  replace(point,"const unbind='  ownedContexts.delete(canvas);';assert.equal(contents.split(unbind).length,2);contents=contents.replace(unbind,'  gl.useProgram(null);\\n'+unbind);"+point);
 }
 const generated=join(area,'capture.ts');writeFileSync(generated,code);files.push(generated);
 const {captureControllerViewport:capture}=await import(pathToFileURL(generated).href);
 for(const root of [project,other])for(const e of readdirSync(root,{recursive:true,withFileTypes:true}))if(e.isFile())inputs.push(join(e.parentPath,e.name));
 cases.push({id:variant+'-pending-'+mode+'-change-retires-old-work',async run(){
  const raw=await capture(join(area,'candidate'),project,snapshots,files,false,false,false,true,false,true,undefined,false,true);
  const r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.samples.map(s=>s.tick),[0,135,135]);
  assert(r.samples.at(-1).cancelled.includes(121));assert.equal(r.samples.at(-1).replacements.length,0);
  assert.equal(r.release.owned,0);assert.equal(r.asyncProbe.ownedSyncs,0);assert.equal(r.asyncProbe.fences,r.asyncProbe.deleted);
  assert.equal(r.asyncProbe.blockingWaits,0);assert.equal(r.asyncProbe.readbacksBeforeReady,0);assert.deepEqual(r.asyncProbe.errors,[]);
  assert.equal(hashFile(join(area,'candidate/frame-2.png')),hashFile(join(origin,'reference/frame-2.png')));
  assert(r.samples.every(s=>s.contextAttributes.preserveDrawingBuffer&&!s.contextAttributes.desynchronized));
  return{raw,mode,variant,cancelled:r.samples.at(-1).cancelled,replacements:r.samples.at(-1).replacements,latestWholePngEqual:true,retiredSyncs:r.asyncProbe.deleted,ownedAfterClose:r.release.owned,scope:'Actual renderer and resource-owner workspace switch using identical fixture content; not content migration.'};
 }});
}
await runEngineGate('N08','engine-product-development/1','pending-input-scope-dispose-fixed','ACTUAL_PENDING_GENERATION_AND_WORKSPACE_CANCELLATION',cases,inputs,()=>{for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&(e.name.endsWith('.png')||e.name==='studio-failure.json'))files.push(join(e.parentPath,e.name));return files;});
