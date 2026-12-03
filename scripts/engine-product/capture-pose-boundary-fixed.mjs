import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-reply-phases.mjs');
let code=readFileSync(source,'utf8');
const changes=[
 ['N08-WORKER-REPLY-PHASES.json','N08-POSE-WAIT-BOUNDARY.json'],
 ["'worker-reply-phases','ORDINARY4200_WORKER_EXECUTION_PARSE_ENCODING_AND_GC_DIAGNOSTIC'",
  "'pose-wait-boundary','ORDINARY4200_POSE_ADMISSION_ALLOCATION_AND_COMPLETION_BOUNDARY'"],
 ['[import.meta.filename,contract,','[import.meta.filename,contract,'+JSON.stringify(import.meta.filename.replaceAll('\\','/'))+','+JSON.stringify(source.replaceAll('\\','/'))+','],
];
for(const[a,b]of changes){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-boundary-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
