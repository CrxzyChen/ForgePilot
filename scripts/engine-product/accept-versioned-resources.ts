import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const selected: Record<string,[string,number]> = {
  compiler:['artifacts/engine-functional/R16/ui-resources-v2/run-1vH0xe/result.json',5],
  host:['artifacts/engine-functional/R16/ui-resource-host-v2/run-lbeNgC/result.json',3],
  electron:['artifacts/engine-functional/R16/ui2-electron-resources/run-hQDRYv/result.json',1],
  font:['artifacts/engine-functional/N06/live-font-admission/run-VRUxfP/result.json',3],
  reply:['artifacts/engine-functional/R16/resource-reply-owner/run-hWNKAh/result.json',5],
  capacity:['artifacts/engine-functional/R16/resource-reply-capacity/run-hghVV2/result.json',3],
  ipc:['artifacts/engine-functional/R16/resource-reply-electron/run-G5icKo/result.json',1],
  ipcCapacity:['artifacts/engine-functional/R16/resource-reply-capacity-electron/run-nWsjdt/result.json',1],
  selection:['artifacts/engine-functional/R16/runtime-resource-paths/run-INInSG/result.json',2],
  bitmap:['artifacts/engine-functional/R16/viewport-image-retirement/run-QvNlh3/result.json',3],
  audio:['artifacts/engine-functional/R16/audio2-output/run-3ysd3L/result.json',11],
  pcm:['artifacts/engine-functional/R16/audio-capacity-peaks/run-yNW8ds/result.json',4],
  gpu:['artifacts/engine-functional/N06/resource-gpu-accounting/run-hd80UF/result.json',5],
  fence:['artifacts/engine-functional/R15/controller-candidate-fence/run-K1fIRN/result.json',1],
  candidates:['artifacts/engine-functional/R15/controller-studio-candidate-gpu/run-5QvHYE/result.json',1],
  pool:['artifacts/engine-functional/R15/controller-async-pool/run-zpFUAN/result.json',1],
  device:['artifacts/engine-product/N05/gpu-retirement-DiSWSl/result.json',5],
};
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const hashes:Record<string,string>={}, coverage:Record<string,string[]>={};
const proof=Object.fromEntries(Object.entries(selected).map(([name,[path,count]])=>{
  const r=read(path);assert.equal(r.status,'PASS',name);assert.equal(r.cases.length,count,name);
  for(const field of ['failures','skips','changedInputs'])assert.deepEqual(r[field],[],name+':'+field);
  assert(r.cases.every((c:{status:string})=>c.status==='PASS'));
  for(const[p,h]of Object.entries({...r.hashes,...r.artifactHashes}) as [string,string][]){assert.equal(hashFile(p),h,p);hashes[p]=h;}
  hashes[path]=hashFile(path);coverage[name]=r.cases.map((c:{id:string})=>c.id);return[name,r];
}));
const actualUi=read(proof.electron.cases[0].details.receipt);
assert.equal(actualUi.status,'PASS');assert.equal(actualUi.cases.length,8);assert(actualUi.cases.every((c:{status:string})=>c.status==='PASS'));
const decoded=actualUi.cases.find((c:{id:string})=>c.id==='real-preload-pinned-font-chinese-ink-image-pixels-and-resource-release').details;
assert.equal(decoded.work.decodes,1);assert.equal(decoded.work.decodedBytes,1024);
assert.equal(decoded.disposed.decodedBytes,0);assert.equal(decoded.closedBitmapWidth,0);
const audio=proof.audio.cases[0].details;
assert.equal(audio.work.loads,4);assert.equal(audio.work.decodes,4);assert.equal(audio.work.residentBytes,1536000);assert.equal(audio.idleTicks,600);
assert.deepEqual(proof.selection.cases[1].details,{updates:600,resourceIterations:0,additionalRequests:0});
assert.equal(proof.gpu.cases[3].details.result.actualSpriteBytes,160);
assert.equal(proof.gpu.cases[3].details.result.actualOwnedBytes,224);
assert.equal(proof.gpu.cases[3].details.result.legacy.ownedResourcePayloadBytes,64);
const contract='docs/development/contracts/N06-VERSIONED-RESOURCES.md';
for(const p of [contract,import.meta.filename])hashes[p]=hashFile(p);
const out=mkdtempSync('artifacts/engine-product/N06/resource-acceptance-'),path=join(out,'result.json');
writeFileSync(path,JSON.stringify({identity:'engine-versioned-resources-acceptance/1',task:'N06-02',status:'PASS',
  acceptedCriteria:['N06-02-A1','N06-02-A2','N06-02-A3'],evidence:Object.fromEntries(Object.entries(selected).map(([k,[p]])=>[k,p])),
  caseCoverage:coverage,actualElectronCases:actualUi.cases.map((c:{id:string})=>c.id),
  accounting:{uiDecodedPixelPayload:1024,uiAfterClose:0,audioResidentPcm:1536000,audioClips:4,actualSpriteBuffers:160,actualGpuOwnedPayload:224,legacyIncompleteGpuObservation:64},
  hashes,failures:[],skips:[],changedInputs:[],qualification:'NOT_RUN',
  limitations:[
    'Resource-owned CPU/decoded pixel payload, GPU buffer/texture payload, and PCM/device-operation capacity are separate. These are not total browser/driver allocations, unique physical RAM, or process-tree RSS.',
    'GPU checks use actual hardware with explicitly controlled small budgets. Original ignored identities remain ignored in the broad regression; only named cases are accepted here.',
    'Current unchanged-source GPU candidate/fence tests are reused for their concrete behavior. Historical roadmap progress is not imported.',
    'The older controller async viewport receipt is source-stale after UI/registry changes and is excluded; resource preparation, actual candidate ownership and complete Workbench acceptance remain distinct scopes.',
    'A dedicated resource dependency may be revalidated even when decoded content is shared; same-size corruption and changed physical aliases remain rejected.',
    'Long-duration natural reclamation is N06-03; audio listening is still N06-01-A2 pending. No N08 qualification is inferred.',
  ],
},null,2)+'\n');
const planPath='docs/development/ENGINE-PLAN.json',plan=read(planPath);
const task=plan.milestones.flatMap((m:{tasks:Array<{id:string}>})=>m.tasks).find((t:{id:string})=>t.id==='N06-02');
task.status='DONE';task.evidence=[path,contract];for(const item of task.acceptance){item.status='PASS';item.evidence=[path];}
writeFileSync(planPath,JSON.stringify(plan,null,2)+'\n');console.log(JSON.stringify({out,status:'PASS',task:'N06-02'}));
