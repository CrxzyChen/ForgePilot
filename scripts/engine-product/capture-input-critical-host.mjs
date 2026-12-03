/** Same original120 collection plus host/RPC marks, flushed after timed work. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-CRITICAL-HOST.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/capture-input-critical-window.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
replace('assert.deepEqual(counts,spec.expectedMethodCounts);',
  'assert.deepEqual(counts,'+JSON.stringify(spec.expectedMethodCounts)+');'+
  'const unique={};for(const row of method.edits){const name=basename(row.path);(unique[name]??=new Set()).add(JSON.stringify(row));}'+
  'assert.deepEqual(Object.fromEntries(Object.entries(unique).map(([k,v])=>[k,v.size])),'+
  JSON.stringify(spec.uniqueMethodCounts)+');');
const old="assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();";
const inserted=`assert.deepEqual(state.retirement.alive, []);assert(!state.logOverflow);
for(const[file,key,identity,count]of [['input-host-stages.json','hostInputStages','n08-input-host-stages/1',720],['input-worker-stages.json','workerInputStages','n08-input-worker-stages/1',120]]){
 const path=join(out,file),report=read(path);assert.equal(report.identity,identity);assert.equal(report.rows.length,count);assert.equal(report.overflow,0);
 assert.equal(report.pid,read(join(out,'startup.json')).pid);assert.equal(report.threadId,0);state[key]=report;artifacts.push(path);}
normal=true;state.status='PASS';saveState();`;
replace('const out=mkdtempSync(',`replace(${JSON.stringify(old)},${JSON.stringify(inserted)});\nreplace("'input-critical-window','POSTWARMUP64RAF_INPUT_CRITICAL_PATH_DIAGNOSTIC_ORIGINAL120'","'input-critical-host','POSTWARMUP64RAF_HOST_RPC_RENDERER_DIAGNOSTIC_ORIGINAL120'");\nconst out=mkdtempSync(`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-critical-host-capture-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
