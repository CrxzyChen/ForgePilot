/** Preserve original full window and retirement; trace only first256RAFs. */
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-cadence-selective.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CADENCE-BROWSER-SELECTIVE.json','N08-NATIVE-CALL-TASK-ATTRIBUTION.json')
 .replace('scripts/engine-product/cadence-browser-trace-selective.mjs','scripts/engine-product/native-call-task-browser-trace.mjs')
 .replace("'cadence-browser-selective','PASSIVE256RAF_BROWSER_DIAGNOSTIC_ORIGINAL4200_LIFECYCLE'","'native-call-task-attribution','CURRENT256RAF_NATIVE_QUERY_GC_DESERIALIZE_BROWSER_WALL_ORIGINAL4200'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-call-task-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
