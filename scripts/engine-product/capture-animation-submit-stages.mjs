/** Original lifecycle with passive synchronous stage markers, no browser/GPU query. */
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-cadence-passive.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CADENCE-PASSIVE.json','N08-ANIMATION-SUBMIT-STAGES.json')
 .replace("'cadence-passive-window','PASSIVE256RAF_NO_BROWSER_TRACE_NO_GPU_QUERY_ORIGINAL4200'","'animation-submit-stages','PASSIVE256RAF_SYNCHRONOUS_SUBMISSION_STAGES_ORIGINAL4200'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-submit-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
