/** Current-source certificate/query scopes, unchanged ordinary scheduler and GL work. */
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-certificate-admission-stages.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-CERTIFICATE-ADMISSION-STAGES.json','N08-NATIVE-CALL-TASK-ATTRIBUTION.json');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-call-task-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
