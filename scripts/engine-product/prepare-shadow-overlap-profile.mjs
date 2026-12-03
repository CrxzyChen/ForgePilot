import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-worker-ordinary-profile.mjs');let code=readFileSync(source,'utf8');
const contract=resolve('docs/development/contracts/N08-SHADOW-OVERLAP.json'),manifestPath=resolve(process.argv[6]);
const manifest=JSON.parse(readFileSync(manifestPath,'utf8')),arm=process.argv[7];assert(['A','B'].includes(arm));
for(const row of manifest.sources){assert.equal(hashFile(row.path),row.originalSha256);assert.equal(hashFile(row.candidate),row.sha256);}
const candidates=Object.fromEntries(manifest.sources.map(r=>[resolve(r.path),r.candidate]));
const hook=`{
 const replacement=${JSON.stringify(candidates)}[resolve(file)];
 if(replacement){
  if(${JSON.stringify(arm)}==='B'){
   code=readFileSync(replacement,'utf8');
   for(const[a,b]of ${JSON.stringify([
    ['()=>{prepareShadowCasters(true);}', '()=>{(globalThis as any).__n08ShadowStart?.();try{prepareShadowCasters(true);}finally{(globalThis as any).__n08ShadowEnd?.(staticShadowRows.size,Array.from(staticShadowRows.keys()).some(d=>Boolean(d.animation)));}}'],
    ['if(previous){casters.push(...previous);continue;}', 'if(previous){(globalThis as any).__n08ShadowReuse?.(previous.length);casters.push(...previous);continue;}'],
   ])}){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
  }
  edits.push({path:resolve(file),arm:${JSON.stringify(arm)},replacement:${JSON.stringify(arm)}==='B'?replacement:null});return code;
 }
}\n`;
const observation=`
{let enabled=false,active=false,started=0;const work={hooks:0,staticRows:0,reusedRows:0,casters:0,animatedRows:0,errors:0,cpuMs:0};
 Object.assign(globalThis,{
 __n08ShadowBegin:()=>{if(enabled)throw Error('SHADOW_TRACE_ALREADY_STARTED');enabled=true;},
 __n08ShadowStart:()=>{if(!enabled)return;if(active)work.errors++;active=true;started=performance.now();work.hooks++;},
 __n08ShadowEnd:(rows:number,animated:boolean)=>{if(!enabled)return;if(!active)work.errors++;work.cpuMs+=performance.now()-started;active=false;work.staticRows+=rows;if(animated)work.animatedRows++;},
 __n08ShadowReuse:(casters:number)=>{if(!enabled)return;if(active)work.errors++;work.reusedRows++;work.casters+=casters;},
 __n08ShadowReport:()=>{enabled=false;return{identity:'n08-shadow-overlap-observation/1',active,...work};}
 });}
`;
const patches=[
 ['assert.equal(hashFile(manifest.candidate),manifest.sha256);','for(const row of manifest.sources){assert.equal(hashFile(row.candidate),row.sha256);assert.equal(hashFile(row.path),row.originalSha256);}'],
 ["const bound=[import.meta.filename,contract,manifestPath,manifest.candidate];",`const bound=[import.meta.filename,contract,manifestPath,...manifest.sources.map(r=>r.candidate),${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)}];`],
 ["rendererBackend:'${arm==='B'?'worker':'direct'}',workerPreparation:'${arm==='B'?'before-host-ack/1':'none'}'","rendererBackend:'direct',workerPreparation:'none',shadowPreparation:'${arm==='B'?'during-animation-wait/1':'after-animation/1'}'"],
 ['const observation=',`const observation=${JSON.stringify(observation)}+`],
];
const start=code.indexOf("const overlay=arm==='B'?"),end=code.indexOf('const bound=',start);assert(start>0&&end>start);code=code.slice(0,start)+`const overlay=${JSON.stringify(hook)};\n`+code.slice(end);
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-overlap-profile-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),hook,observation,patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
