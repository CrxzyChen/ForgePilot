import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-candidate-gpu-')),files=[],source=resolve('scripts/fixtures/controller-viewport-capture.ts');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('snapshot={current}mode="game"','snapshot={current}inputPresentationRevision={current.tick?"audit:"+current.tick:undefined}mode="game"');
replace('tick:current.tick,width:canvas().width','contextAttributes:canvas().getContext("webgl2").getContextAttributes(),tick:current.tick,width:canvas().width');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);const derived=await import(pathToFileURL(generated).href);files.push(generated);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));files.push(join(out,'derivation.json'));
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-input-candidate-gpu',metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','input-candidate-gpu','ACTUAL_GPU_INPUT_CANDIDATE_REPLACEMENT_LIFECYCLE_NOT_PERFORMANCE',[
{id:'pending-old-tick-is-retired-latest-whole-picture-matches-reference-resize-device-recovery-close',async run(){
 const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
 files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 const reference=await captureControllerViewport(join(out,'reference'),f.root,snapshots,files,false,false,false,true),actual=await derived.captureControllerViewport(join(out,'replacement'),f.root,snapshots,files,false,false,false,true,false,true),deviceRaw=await captureControllerViewport(join(out,'device'),f.root,snapshots,files,true,false,false,false),device=JSON.parse(readFileSync(deviceRaw,'utf8')),before=JSON.parse(readFileSync(reference,'utf8')),after=JSON.parse(readFileSync(actual,'utf8'));
 assert.equal(before.status,'PASS');assert.equal(after.status,'PASS');assert.deepEqual(after.samples.map(s=>s.tick),[0,135,135]);assert(!after.overlapProbe.ticks.some(r=>r.tick===121));assert(after.overlapProbe.ticks.some(r=>r.tick===135));assert.deepEqual(after.asyncProbe.errors,[]);assert.equal(after.asyncProbe.blockingWaits,0);assert.equal(after.asyncProbe.readbacksBeforeReady,0);assert.equal(after.asyncProbe.ownedSyncs,0);assert.equal(after.asyncProbe.fences,after.asyncProbe.deleted);assert.equal(after.release.owned,0);assert.equal(before.release.owned,0);assert.equal(device.release.owned,0);assert(device.lifecycle.device.actualDeviceLost&&device.lifecycle.device.actualDeviceRestored);assert.deepEqual(device.lifecycle.beforeCalls,device.lifecycle.afterCalls);
 for(const s of after.samples){assert.equal(s.contextAttributes.desynchronized,true);assert.equal(s.selected.gpu.pendingOutputs,0);assert.equal(s.selected.cadence.pendingActors,0);assert.equal(s.selected.gpu.residentDrawables,128);}
 assert.equal(hashFile(join(out,'reference/frame-2.png')),hashFile(join(out,'replacement/frame-2.png')));assert.equal(hashFile(join(out,'device/before-device.png')),hashFile(join(out,'device/after-device.png')));
 return{reference,actual,deviceRaw,sourceTicks:135,oldTick:121,presentedTick:135,actualPngEqual:true,devicePngEqual:true,syncsRetired:after.asyncProbe.deleted,ownedAfterClose:after.release.owned,normalFrames:after.samples.length};
}}
],[import.meta.filename,source,'docs/development/contracts/N08-INPUT-CANDIDATE-REPLACEMENT.json',...Object.keys(deps.metafile.inputs),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&(e.name.endsWith('.png')||e.name==='studio-failure.json'))files.push(join(e.parentPath,e.name));return files;});
