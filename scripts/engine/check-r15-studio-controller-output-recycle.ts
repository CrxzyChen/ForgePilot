import assert from 'node:assert/strict';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runEngineGate,hashFile } from './evidence.ts';
const baseline='artifacts/engine-functional/R15/studio-controller-output-recycle-oracle-before/run-dGfU6a/result.json';
const r=JSON.parse(readFileSync(baseline,'utf8'));assert.equal(r.status,'PASS');for(const[p,h]of Object.entries(r.artifactHashes))assert.equal(hashFile(p),h,p);
const originals=r.cases[0].details.originals as string[],originalPool=originals.find(p=>p.endsWith('selected-skin-output-pool.ts'))!;
mkdirSync('artifacts/engine-functional/r15-output-recycle-proof',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-output-recycle-proof/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','studio-controller-output-recycle','ORIGINAL_ACTUAL_GPU_AND_AFFINE_ORACLE_UNLEASED_RECYCLING_FAILURES',[
 {id:'original-full128part-async-assertions-frozen-pre-recycle-oracle-and256allocation-plateau',run(){
  let script=readFileSync('scripts/engine/check-r15-controller-async-pool.ts','utf8');
  const replacements:[string,string][]=[
   ["window.run=async()=>{","import{SelectedSkinOutputPool as OriginalPool}from${JSON.stringify("+JSON.stringify(originalPool.replaceAll('\\','/'))+")};\nwindow.run=async()=>{"],
   ['original=new SelectedSkinOutputPool(gl)','original=new OriginalPool(gl)'],
   ['largeReference=new SelectedSkinOutputPool(gl)','largeReference=new OriginalPool(gl)'],
   ["const input=requests(frame),reference=original.acquireAll(input)","const oldBytes=live.map(l=>bytes(l.buffer));const input=requests(frame),reference=original.acquireAll(input)"],
   ["const ready=await finish(batch,'scope:'+frame);","const ready=await finish(batch,'scope:'+frame);for(let i=0;i<live.length;i++){const actual=bytes(live[i].buffer);check(actual.every((v,j)=>v===oldBytes[i][j]),'Borrowed storage mutated live lease');}"],
   ["}check(pool.report().batchPaletteTextureUploads===128","}const recycling=pool.report();check(recycling.outputBufferAllocations===256,'Allocation did not plateau after two sets');check(recycling.recycledOutputBuffers===256&&recycling.spareOutputBuffers===128,'No real private buffer reuse');check(recycling.spareGpuPayloadBytes===128*384*64,'Spare bytes unaccounted');check(recycling.residentGpuPayloadBytes<=256*1024*1024,'GPU residency exceeded budget');check(pool.report().batchPaletteTextureUploads===128"],
   ["return{status:'PASS',cases,actualFieldsCompared:fields","return{status:'PASS',recycling,cases,actualFieldsCompared:fields"],
  ];
  for(const [before,after]of replacements){assert.equal(script.split(before).length,2,before);script=script.replace(before,after);}
  script=script.replaceAll("'controller-async-pool'","'studio-controller-output-recycle-gpu'").replaceAll('r15-controller-async-pool','r15-controller-output-recycle-gpu');
  const entry=join(out,'run.ts');
  script=script.replace("'scripts/engine/check-r15-controller-output-recycle-gpu.ts'",JSON.stringify(entry.replaceAll('\\','/')));
  script=script.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/gu,(_all,_quote,spec)=>'from '+JSON.stringify(pathToFileURL(resolve('scripts/engine',spec)).href));
  writeFileSync(entry,script);files.push(entry);
  const process=spawnSync(globalThis.process.execPath,[entry],{encoding:'utf8',timeout:150000,maxBuffer:4*1024*1024});
  const log=join(out,'process.json');writeFileSync(log,JSON.stringify({exit:process.status,stdout:process.stdout,stderr:process.stderr,error:process.error?.message}));files.push(log);assert.equal(process.status,0,process.stdout+process.stderr);
  const match=process.stdout.match(/cases; (.+)\s*$/u);assert(match);const proofPath=join(match[1].trim(),'result.json'),proof=JSON.parse(readFileSync(proofPath,'utf8'));assert.equal(proof.status,'PASS');assert.deepEqual(proof.skips,[]);assert.equal(proof.cases.length,1);
  for(const[p,h]of Object.entries(proof.artifactHashes)){assert.equal(hashFile(p),h,p);files.push(p);}files.push(proofPath);
  return {actualProof:proofPath,details:proof.cases[0].details,originalPool,originalAssertions:'UNCHANGED_PLUS_RECYCLING_AND_LIVE_BYTES_GUARDS',defaultPerformance:'NOT_RUN'};
 }}],['scripts/engine/check-r15-studio-controller-output-recycle.ts','scripts/engine/check-r15-controller-async-pool.ts',baseline,...originals,'studio/electron/renderer/selected-skin-output-pool.ts','studio/electron/renderer/webgl-animation-skinner.ts','studio/electron/renderer/controller-gpu-candidate.ts','docs/design/R15-STUDIO-CONTROLLER-OUTPUT-RECYCLE-CONTRACT.json'],()=>files);
