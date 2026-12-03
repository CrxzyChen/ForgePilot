/** Archived integration under one changed arena usage; current production stays READ. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-GPU-CERTIFICATE-COPY-FEASIBILITY.json');for(const r of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(r.path),r.sha256);
const source=resolve('scripts/engine-product/check-gpu-morph-production.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("setup(api){api.onResolve",`setup(api){api.onLoad({filter:/webgl-animation-skinner\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='gl.bufferData(gl.COPY_WRITE_BUFFER,bytes,gl.DYNAMIC_READ);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'gl.bufferData(gl.COPY_WRITE_BUFFER,bytes,gl.DYNAMIC_COPY);');return{contents,loader:'ts',resolveDir:dirname(args.path)};});api.onResolve`);
replace("import {resolve,join} from 'node:path';","import {resolve,join,dirname} from 'node:path';");
replace("'gpu-morph-withdrawn-replay','WITHDRAWN_CERTIFICATE_FROZEN_REPLAY_NOT_CURRENT_PRODUCTION'","'gpu-certificate-copy','ISOLATED_COPY_CERTIFICATE_FULL_FAILURE_LIFECYCLE_NOT_PRODUCTION'");
replace('[import.meta.filename,resolve(', '[import.meta.filename,'+[source,contract,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+',resolve(');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-certificate-copy-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
