/** Same current ordinary build with only the two revision sources frozen. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-ACTOR-REVISION-REUSE.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/actor-revision-control-adapter-'));
let code=readFileSync(source,'utf8');const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
const hook=spec.sources.map(row=>`  if(resolve(file)===${JSON.stringify(row.path)}){const snapshot=${JSON.stringify(row.snapshot)};assert.equal(hashFile(snapshot),${JSON.stringify(row.sha256)});bindings[snapshot]=hashFile(snapshot);bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});return readFileSync(snapshot,'utf8');}\n`).join('');
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),contract,contractSha256:hashFile(contract),snapshots:spec.sources},null,2));
await import(pathToFileURL(generated).href);
