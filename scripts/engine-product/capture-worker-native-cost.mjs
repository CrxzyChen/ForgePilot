import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-reply-phases.mjs');
let code=readFileSync(source,'utf8');
const patches=[
 ['N08-WORKER-REPLY-PHASES.json','N08-WORKER-NATIVE-COST.json'],
 ["'worker-reply-phases','ORDINARY4200_WORKER_EXECUTION_PARSE_ENCODING_AND_GC_DIAGNOSTIC'",
  "'worker-native-cost','ORDINARY4200_WORKER_NATIVE_RESPONSE_COST_DIAGNOSTIC'"],
 ["n.startsWith('worker-wait-')&&n.endsWith('.json')","(n.startsWith('worker-wait-')&&n.endsWith('.json'))||n==='worker-native-cost.json'"],
 ['${JSON.stringify(source)}]','${JSON.stringify(source)},${JSON.stringify('+JSON.stringify(import.meta.filename)+')},${JSON.stringify('+JSON.stringify(source)+')}]'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-native-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
