/** Same ordinary workload and stage hooks; move the existing bounded native trace window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-DYNAMIC-NATIVE-TRACE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/dynamic-native-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const native=derive('native',resolve('scripts/engine-product/prepare-cold-native-stages.mjs'),replace=>{
 replace("['--trace-compound-cost']","['--trace-compound-cost','--trace-compound-after-tick=100']");
});
const presentation=derive('presentation',resolve('scripts/engine-product/prepare-presentation-load-control.mjs'),replace=>{
 replace("resolve('scripts/engine-product/prepare-cold-native-stages.mjs')",JSON.stringify(native));
 replace('[contract,earlySource,import.meta.filename]','[contract,earlySource,import.meta.filename,'+[contract,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),afterTick:100,maxRecords:128,maxBytes:65536,records},null,2));
await import(pathToFileURL(presentation).href);
