import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-certificate-submit-stages.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CERTIFICATE-SUBMIT-STAGES.json','N08-CERTIFICATE-ADMISSION-STAGES.json')
 .replace("'certificate-submit-stages','PASSIVE256RAF_CERTIFICATE_NATIVE_CALL_BOUNDARIES_ORIGINAL4200'","'certificate-admission-stages','PASSIVE256RAF_NATIVE_ACTIVITY_QUERY_AND_RANGE_LOOP_ORIGINAL4200'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-admission-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
