/** Run every original observer assertion against the exact marked build observer. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const prepared=resolve(process.argv[2]),p=JSON.parse(readFileSync(prepared,'utf8'));
const observers=Object.keys(p.sourceHashes).filter(f=>f.includes('complete-frame-build-adapter-')&&f.endsWith('observer.ts'));
assert.equal(observers.length,1);const observer=observers[0];assert.equal(hashFile(observer),p.sourceHashes[observer]);
const source=resolve('scripts/engine-product/check-main-frame-gpu-observer.mjs');
let code=readFileSync(source,'utf8');
code=code.replace("'./main-frame-gpu-observer.ts'",JSON.stringify(pathToFileURL(observer).href));
code=code.replace("'main-frame-gpu-observer','DIAGNOSTIC_QUERY_OWNERSHIP_NOT_GPU_PERFORMANCE'",
                  "'complete-frame-observer','ORIGINAL_QUERY_OWNERSHIP_MARKED_BUILD_NOT_PERFORMANCE'");
code=code.replace("[import.meta.filename,'scripts/engine-product/main-frame-gpu-observer.ts'",
 `[import.meta.filename,${[source,prepared,observer,import.meta.filename].map(p=>JSON.stringify(p)).join(',')},'scripts/engine-product/main-frame-gpu-observer.ts'`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,prefix,_q,f)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/complete-frame-observer-check-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),
 prepared,observer,observerSha256:hashFile(observer),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
