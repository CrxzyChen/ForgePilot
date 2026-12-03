import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-ORDINARY-FRAME-CHAIN.json');
const observer=resolve('scripts/engine-product/ordinary-frame-chain-observer.mjs');
const manifestPath=resolve(process.argv[6]),manifest=JSON.parse(readFileSync(manifestPath,'utf8')),arm=process.argv[7];assert(['A','B'].includes(arm));
const frozen=JSON.parse(readFileSync(contract,'utf8'));for(const row of frozen.sources)assert.equal(hashFile(row.path),row.sha256);
assert.equal(hashFile(manifest.candidate),manifest.sha256);assert.equal(hashFile(manifest.source.path),manifest.source.sha256);
let code=readFileSync(source,'utf8');
const hook=`
  {let original=code;
   if(${JSON.stringify(arm)}==='B'&&resolve(file)===resolve(${JSON.stringify(manifest.source.path)})){assert.equal(hashFile(${JSON.stringify(manifest.candidate)}),${JSON.stringify(manifest.sha256)});original=readFileSync(${JSON.stringify(manifest.candidate)},'utf8');}
   const traced=chainObserver.instrument(file,original);if(traced){edits.push({path:resolve(file),changes:traced.changes,arm:${JSON.stringify(arm)}});return traced.code;}
  }
`;
const bound=[import.meta.filename,contract,observer,manifestPath,manifest.candidate];
const extra=`
replace('const edits = [];',${JSON.stringify('const edits = [];const chainObserver=await import('+JSON.stringify(pathToFileURL(observer).href)+');'+bound.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join(''))});
replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});
replace('return code + append;','return code + append + chainObserver.appendix;');
replace("identity: 'n08-studio-engine-profile-prepared/1', profile", "identity: 'n08-studio-engine-profile-prepared/1', profile:{...profile,frameChain:'${arm}',rendererBackend:'direct'}");
`;
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>extra+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/ordinary-frame-chain-build-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,observer,arm,hook,extra,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
