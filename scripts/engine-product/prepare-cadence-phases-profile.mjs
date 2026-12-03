/** Same bounded scalar observations in both ordinary app arms. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-worker-ordinary-profile.mjs');let code=readFileSync(source,'utf8');
const contract=resolve('docs/development/contracts/N08-CADENCE-PHASES.json'),manifestPath=resolve(process.argv[6]);
const manifest=JSON.parse(readFileSync(manifestPath,'utf8')),arm=process.argv[7];assert(['A','B'].includes(arm));
for(const row of manifest.sources){assert.equal(hashFile(row.path),row.originalSha256);assert.equal(hashFile(row.candidate),row.sha256);}
const candidates=Object.fromEntries(manifest.sources.map(r=>[resolve(r.path),r.candidate]));
const hook=`{
 const replacement=${JSON.stringify(candidates)}[resolve(file)];
 if(replacement&&${JSON.stringify(arm)}==='B')code=readFileSync(replacement,'utf8');
 if(resolve(file)===resolve('studio/engine-math/selected-animation-cadence.ts')){
  for(const before of ['this.work.lastFrameRefreshes = refreshed;','this.work.lastFrameRefreshes = 0;']){assert.equal(code.split(before).length,2);code=code.replace(before,before+'(globalThis as any).__n08CadenceFrame?.(this.lastFrame,this.rows,this.work.lastFrameRefreshes);');}
  edits.push({path:resolve(file),arm:${JSON.stringify(arm)},observer:'cadence-frame'});return code;
 }
 if(resolve(file)===resolve('studio/electron/renderer/selected-skin-output-pool.ts')){
  const before='this.certificateSubmissions++;',after=before+'(globalThis as any).__n08CadenceBatch?.(pending.length,newRowBytes/64);';assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);
 }
 if(replacement){edits.push({path:resolve(file),arm:${JSON.stringify(arm)},replacement:${JSON.stringify(arm)}==='B'?replacement:null});return code;}
}\n`;
const observation=`
{let enabled=false,count=0,overflow=0;const frames:any[]=[],batches:any[]=[],histogram:Record<string,number>={};
 Object.assign(globalThis,{
 __n08CadenceBegin:()=>{if(enabled||count)throw Error('CADENCE_TRACE_ALREADY_STARTED');enabled=true;},
 __n08CadenceFrame:(frame:number,rows:Map<string,any>,refreshed:number)=>{if(!enabled)return;count++;histogram[refreshed]=(histogram[refreshed]??0)+1;if(count>=601&&count<=1202){if(frames.length>=602){overflow++;return;}frames.push({ordinal:count,frame,refreshed,actors:Array.from(rows,([actor,row])=>({actor,cadence:row.cadence,poseFrame:row.poseFrame,sampledTick:row.sampledTick,clockTick:row.clockTick}))});}},
 __n08CadenceBatch:(outputs:number,vertices:number)=>{if(enabled&&count>=600&&count<=1202){if(batches.length>=1204){overflow++;return;}batches.push({afterOrdinal:count,outputs,vertices});}},
 __n08CadenceEnd:()=>{enabled=false;return{identity:'n08-cadence-phases-observation/1',count,frames,batches,histogram,overflow};}
 });}
`;
const patches=[
 ['assert.equal(hashFile(manifest.candidate),manifest.sha256);','for(const row of manifest.sources){assert.equal(hashFile(row.candidate),row.sha256);assert.equal(hashFile(row.path),row.originalSha256);}'],
 ["const bound=[import.meta.filename,contract,manifestPath,manifest.candidate];",`const bound=[import.meta.filename,contract,manifestPath,...manifest.sources.map(r=>r.candidate),${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)}];`],
 ["rendererBackend:'${arm==='B'?'worker':'direct'}',workerPreparation:'${arm==='B'?'before-host-ack/1':'none'}'","rendererBackend:'direct',workerPreparation:'none',cadencePolicy:'${arm==='B'?'actor-phase/1':'synchronous/1'}'"],
 ['const observation=',`const observation=${JSON.stringify(observation)}+`],
];
const start=code.indexOf("const overlay=arm==='B'?"),end=code.indexOf('const bound=',start);assert(start>0&&end>start);code=code.slice(0,start)+`const overlay=${JSON.stringify(hook)};\n`+code.slice(end);
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-phases-profile-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),hook,observation,patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
