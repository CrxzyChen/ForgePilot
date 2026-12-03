import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {createReceiverScopes,instrumentReceiverScopes} from './receiver-native-scopes.mjs';
const contract=resolve('docs/development/contracts/N08-RECEIVER-NATIVE-SCOPES.json');
for(const r of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(r.path),r.sha256,r.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-native-scopes-build-'));
const source=resolve('scripts/engine-product/prepare-current-presentation-queue.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-RECEIVER-NATIVE-SCOPES.json');
assert.equal(code.split('snapshot:pending.input.snapshot,regions:step.value').length,3);
code=code.replaceAll('snapshot:pending.input.snapshot,regions:step.value','snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value');
const hostSource=readFileSync('scripts/engine-product/input-host-stages.mjs','utf8');
const hostStart=hostSource.indexOf('  const helper=`'),hostEnd=hostSource.indexOf("  const marker='const hook=",hostStart);assert(hostStart>0&&hostEnd>hostStart);
const hostModule=join(out,'host-hook.mjs');writeFileSync(hostModule,hostSource.slice(hostStart,hostEnd)+'\nexport {hostHook};\n');
let extra=(await import(pathToFileURL(hostModule).href)).hostHook;const transforms=[];
for(const file of ['studio/electron/renderer/runtime-publication-port.ts','studio/workspace/runtime-publication-subscription.ts','studio/workspace/native-runtime-publication.ts']){
 const p=resolve(file),r=instrumentReceiverScopes(basename(p),readFileSync(p,'utf8'));transforms.push({path:p,sha256:hashFile(p),edits:r.edits});
 extra+=`if(resolve(file)===${JSON.stringify(p)}){edits.push(...${JSON.stringify(r.edits.map(e=>({path:p,...e})))});return ${JSON.stringify(r.code)};}\n`;
}
replace('const hook=`','let hook=`');replace('const append=`','hook='+JSON.stringify(extra)+'+hook;\nlet append=`');
replace('// Add transformations',`append+=${JSON.stringify('\nObject.assign(globalThis,{__n08ReceiverScopes:('+createReceiverScopes.toString()+')()});\n')};\n// Add transformations`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),helper:resolve('scripts/engine-product/receiver-native-scopes.mjs'),helperSha256:hashFile('scripts/engine-product/receiver-native-scopes.mjs'),transforms,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
