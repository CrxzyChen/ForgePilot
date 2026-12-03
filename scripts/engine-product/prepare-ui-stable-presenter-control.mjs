/** Freeze only the certificate implementation; retain the ordinary build and observers. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-UI-STABLE-PRESENTER.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source.snapshot),spec.source.sha256);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'),out=mkdtempSync(resolve('artifacts/engine-product/N08/ui-stable-presenter-control-adapter-'));
let code=readFileSync(source,'utf8');
const anchor="const generated = join(out, 'prepare.mjs');";
assert.equal(code.split(anchor).length,2);
const hook=`  if(resolve(file)===${JSON.stringify(spec.source.path)}){const snapshot=${JSON.stringify(spec.source.snapshot)};assert.equal(hashFile(snapshot),${JSON.stringify(spec.source.sha256)});bindings[snapshot]=hashFile(snapshot);bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});return readFileSync(snapshot,'utf8');}\n`;
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),contract,contractSha256:hashFile(contract),snapshot:spec.source},null,2));
await import(pathToFileURL(generated).href);
