/** Extend the six renderer milestones with the original six input-specific host marks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-HOST-MILESTONES.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const prior=resolve('scripts/engine-product/input-host-stages.mjs'),original=readFileSync(prior,'utf8');
const start=original.indexOf('  const helper=`'),end=original.indexOf('  const hostHook=`',start);
assert(start>0&&end>start);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-host-milestones-build-adapter-'));
// Preserve the original helper and substitutions literally; execute only the inert declaration slice.
const declarations=original.slice(start,end);
const transform=join(out,'host-transform.mjs');writeFileSync(transform,declarations+'\nexport {helper,substitutions};\n');
const {helper,substitutions}=await import(pathToFileURL(transform).href);
const host=resolve('studio/workspace/runtime-control-service.ts');let hostCode=readFileSync(host,'utf8').replaceAll('\r\n','\n');
for(const[before,after]of substitutions){assert.equal(hostCode.split(before).length,2,before);hostCode=hostCode.replace(before,after);}
const target=join(out,'runtime-control-service.ts');writeFileSync(target,hostCode+helper);
const source=resolve('scripts/engine-product/prepare-input-publication-milestones.mjs');let code=readFileSync(source,'utf8');
const anchor="let hook='';for(const r of transforms)";assert.equal(code.split(anchor).length,2);
const row={path:host,sourceHash:hashFile(host),target,targetHash:hashFile(target),edits:substitutions};
code=code.replace(anchor,'transforms.push('+JSON.stringify(row)+');\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),prior,priorSha256:hashFile(prior),source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),transform,transformSha256:hashFile(transform),row,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
