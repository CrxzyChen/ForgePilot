/** Ordinary current build with only the two frozen UI sources restored. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-HIDDEN-RUNTIME-DETAILS.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const r of spec.sources)assert.equal(hashFile(r.snapshot),r.sha256);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=spec.sources.map(r=>`if(resolve(file)===${JSON.stringify(r.path)}){const snapshot=${JSON.stringify(r.snapshot)};assert.equal(hashFile(snapshot),${JSON.stringify(r.sha256)});bindings[snapshot]=hashFile(snapshot);bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});return readFileSync(snapshot,'utf8');}`).join('\n')+'\n';
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/hidden-details-control-adapter-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),sources:spec.sources},null,2));await import(pathToFileURL(generated).href);
