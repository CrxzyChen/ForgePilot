/** Restore the measured decoder category, retaining the128RAF/32MiB bounds. */
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-native-call-task-128.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-NATIVE-CALL-TASK-128.json','N08-NATIVE-CALL-DECODER-128.json')
 .replace('native-call-task128-browser-trace.mjs','native-call-decoder128-browser-trace.mjs')
 .replace("'native-call-task128','CURRENT128RAF_NATIVE_QUERY_GC_DESERIALIZE_BROWSER_WALL_ORIGINAL4200'","'native-call-decoder128','CURRENT128RAF_WITH_EXPLICIT_BLINK_DESERIALIZER_ORIGINAL4200'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-call-decoder128-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
