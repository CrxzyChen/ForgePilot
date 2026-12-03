import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-host-wait-phases.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ['N08-HOST-WAIT-PHASES.json','N08-WORKER-REPLY-PHASES.json'],
 ["'host-wait-phases','ORDINARY4200_HOST_EXECUTION_COMPLETION_GC_DIAGNOSTIC_NOT_QUALIFICATION'",
  "'worker-reply-phases','ORDINARY4200_WORKER_EXECUTION_PARSE_ENCODING_AND_GC_DIAGNOSTIC'"],
 ['[import.meta.filename,contract]',`[import.meta.filename,contract,${JSON.stringify(import.meta.filename)},${JSON.stringify(source)}]`],
 ['const patches=[',`const patches=[
 ["import { appendFileSync,","import { readdirSync, appendFileSync,"],
 ["() => artifacts",${JSON.stringify("() => [...artifacts,...readdirSync(out).filter(n=>n.startsWith('worker-wait-')&&n.endsWith('.json')).map(n=>join(out,n))]")}],`],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-reply-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
