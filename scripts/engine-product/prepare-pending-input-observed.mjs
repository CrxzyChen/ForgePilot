/** Full ordinary build with explicit isolated product substitutions and scalar observer. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
// Preserve ordinary builder argv2..5; candidate manifest is an additional explicit argument.
const manifest=resolve(process.argv[6]),spec=JSON.parse(readFileSync(manifest,'utf8'));
const contract=resolve(spec.contract),frozen=JSON.parse(readFileSync(contract,'utf8'));
for(const r of frozen.sources)assert.equal(hashFile(r.path),r.sha256);
for(const r of spec.sources)assert.equal(hashFile(r.candidate),r.sha256);
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const scalarPath=resolve('artifacts/engine-product/N08/input-publication-build-adapter-SfaWsE/derivation.json');
const scalar=JSON.parse(readFileSync(scalarPath,'utf8'));
assert.equal(code.split(scalar.before).length,2);code=code.replace(scalar.before,scalar.after);
const anchor='  if (resolve(file) === main) {';
const mapping=Object.fromEntries(spec.sources.map(r=>[resolve(r.path),{path:r.candidate,sha256:r.sha256}]));
const hook=`  const productOverride=${JSON.stringify(mapping)}[resolve(file)];if(productOverride){assert.equal(hashFile(productOverride.path),productOverride.sha256);bindings[productOverride.path]=productOverride.sha256;bindings[${JSON.stringify(manifest)}]=hashFile(${JSON.stringify(manifest)});bindings[${JSON.stringify(import.meta.filename)}]=hashFile(${JSON.stringify(import.meta.filename)});bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});let overridden=readFileSync(productOverride.path,'utf8');if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){const cut='    pending.task.return([]);';assert.equal(overridden.split(cut).length,2);overridden=overridden.replace(cut,cut+'const rows=((globalThis as any).__n08PendingInputCutovers??=[]);if(rows.length>=256)throw Error(\"INPUT_CUTOVER_OBSERVER_CAPACITY\");rows.push([pending.input.snapshot.tick,input.snapshot.tick]);');}return overridden;}\n`+anchor;
const insertion=code.indexOf('code = code.replace(/(^import');assert(insertion>0);
const patches=`replace(${JSON.stringify(anchor)},${JSON.stringify(hook)});\nreplace('fullOrdinaryBuild: true,',${JSON.stringify('fullOrdinaryBuild: true, candidateObservation: "bounded256-cutover-pairs/1", productSubstitutions: '+JSON.stringify(spec.sources.map(r=>({path:r.path,candidate:r.candidate,sha256:r.sha256})))+',')});\n`;
code=code.slice(0,insertion)+patches+code.slice(insertion);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pending-input-ordinary-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),manifest,manifestSha256:hashFile(manifest),contract,contractSha256:hashFile(contract),scalarPath,scalarSha256:hashFile(scalarPath),generated,generatedSha256:hashFile(generated),productSubstitutions:spec.sources},null,2));
await import(pathToFileURL(generated).href);
