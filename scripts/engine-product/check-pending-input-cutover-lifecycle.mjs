/** Exercise the isolated candidate itself through pending cancellation and recovery. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const prior=resolve('artifacts/engine-functional/N08/pending-input-cutover-gpu/run-FlDY9q/result.json'),receipt=JSON.parse(readFileSync(prior,'utf8'));
assert.equal(receipt.status,'PASS');const origin=resolve('artifacts/engine-product/N08/input-candidate-gpu-FBdkgF');
const source=join(origin,'capture.ts');assert.equal(hashFile(source),receipt.artifactHashes[source]??receipt.hashes[source]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-input-lifecycle-')),project=join(out,'project');
cpSync(join(origin,'render-animation-4'),project,{recursive:true});
const snapshots=[0,1,2].map(i=>JSON.parse(readFileSync(join(origin,'reference','frame-'+i+'.json'),'utf8')));
let code=readFileSync(source,'utf8');const before='for(let i=0;i<${snapshots.length};i++){samples.push';
assert.equal(code.split(before).length,2);code=code.replace(before,'for(let i=0;i<${snapshots.length};i++){if(i===1)await new Promise(resolve=>setTimeout(resolve,5200));samples.push');
const generated=join(out,'capture.ts');writeFileSync(generated,code);const files=[generated];
const {captureControllerViewport:capture}=await import(pathToFileURL(generated).href);
const inputs=[import.meta.filename,prior,source,'docs/development/contracts/N08-PENDING-INPUT-CUTOVER.json',...Object.keys(receipt.hashes),...readdirSync(project,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))];
await runEngineGate('N08','engine-product-development/1','pending-input-cutover-lifecycle','ISOLATED_CANDIDATE_PENDING_REPLACEMENT_IDLE_RESIZE_ACTUAL_DEVICE_RECOVERY',[
 {id:'candidate-whole-latest-frame-after-idle-pending-cutover-and-device-recovery',async run(){
  const raw=await capture(join(out,'candidate'),project,snapshots,files,true,false,false,true,false,true,undefined,false,true);
  const r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.status,'PASS');
  assert.deepEqual(r.samples.map(s=>s.tick),[0,135,135]);
  assert(r.samples.at(-1).replacements.some(x=>x.stage==='gpu-pending'&&x.previousTick===121&&x.nextTick===135));
  assert.equal(r.release.owned,0);assert.equal(r.asyncProbe.ownedSyncs,0);assert.equal(r.asyncProbe.fences,r.asyncProbe.deleted);
  assert.equal(r.asyncProbe.blockingWaits,0);assert.equal(r.asyncProbe.readbacksBeforeReady,0);assert.deepEqual(r.asyncProbe.errors,[]);
  assert(r.lifecycle.device.actualDeviceLost&&r.lifecycle.device.actualDeviceRestored);
  assert.deepEqual(r.lifecycle.beforeCalls,r.lifecycle.afterCalls);
  assert.equal(hashFile(join(out,'candidate/before-device.png')),hashFile(join(out,'candidate/after-device.png')));
  assert.equal(hashFile(join(origin,'reference/frame-2.png')),hashFile(join(out,'candidate/frame-2.png')));
  assert(r.samples.every(s=>s.contextAttributes.preserveDrawingBuffer&&!s.contextAttributes.desynchronized));
  return{raw,idleMs:5200,replacements:r.samples.at(-1).replacements,actualLatestPngEqual:true,actualDevicePngEqual:true,
    resized:[r.lifecycle.resized.width,r.lifecycle.resized.height],returned:[r.lifecycle.returned.width,r.lifecycle.returned.height],syncsRetired:r.asyncProbe.deleted,ownedAfterClose:r.release.owned,
    limitation:'Project/resource-generation replacement and ordinary120 latency are not established by this case.'};
 }},
],inputs,()=>{for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&(e.name.endsWith('.png')||e.name==='studio-failure.json'))files.push(join(e.parentPath,e.name));return files;});
