/** Reuse actual pool ownership tests with candidate-specific exact byte charges. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8'));
assert.equal(hashFile(spec.candidate),spec.sha256);assert.equal(hashFile(spec.source.path),spec.source.sha256);
const source=resolve('scripts/engine-product/check-certificate-block64-lifecycle-charged.mjs');let code=readFileSync(source,'utf8');
const edits=[],patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
patch("resolve('scripts/engine-product/certificate-block64-candidate.ts')",JSON.stringify(spec.candidate));
patch("const source=resolve('scripts/engine-product/certificate-block64-lifecycle-probe.mjs'),bundle=join(out,'renderer.js');",`const source=resolve('scripts/engine-product/certificate-block64-lifecycle-probe.mjs'),bundle=join(out,'renderer.js');const raw=readFileSync(source,'utf8');assert.equal(raw.split('196628').length,4);const probe=raw.replaceAll('196628','98340');save('probe.mjs',probe);`);
patch("setup(api){api.onResolve", "setup(api){api.onLoad({filter:/certificate-block64-lifecycle-probe\\.mjs$/},()=>({contents:probe,loader:'js',resolveDir:resolve('scripts/engine-product')}));api.onResolve");
patch("'certificate-block64-lifecycle-charged','ISOLATED_BLOCK64_CANDIDATE_NOT_CURRENT_PRODUCTION'","'certificate-raster-transfer-lifecycle','ACTUAL_POOL_INTEGER_TRANSFER_ALLOCATION_FAULTS_AND_RETIREMENT'");
patch("resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK64.json')",[spec.contract,manifest,spec.builder,import.meta.filename].map(p=>JSON.stringify(p)).join(','));
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-raster-transfer-lifecycle-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),manifest,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
