/** Original async-pool oracle with its large boundary using contiguous storage. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine/check-r15-controller-async-pool.ts');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("largePool.beginAsyncBatch(largeRequests,'scope:multiple-gather-chunks')","largePool.beginAsyncContiguousBatch(largeRequests,'scope:multiple-gather-chunks')");
replace('const readLarge=buffer=>','const readLarge=(buffer,offset=0)=>');
replace('gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,a);','gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,offset,a);');
replace('readLarge(largeLeases[i].buffer)','readLarge(largeLeases[i].buffer,largeLeases[i].byteOffset)');
replace("check(largePool.report().residentStagingGpuBytes<=16*1024*1024,'Gather staging exceeded bound');","check(largePool.report().residentStagingGpuBytes<=16*1024*1024,'Gather staging exceeded bound');check(largePool.report().certificateSubmissions===0&&largePool.report().residentOutputArenas===1,'Large boundary must exercise contiguous CPU fallback');");
replace("'R15','r15-render-animation/1','controller-async-pool','INTERNAL_ACTUAL_ASYNC_POOL_NOT_NORMAL_VIEWPORT_OR_PERFORMANCE'","'N08','engine-product-development/1','certified-fallback-multichunk','ACTUAL_CONTIGUOUS_256_OUTPUT_CPU_FALLBACK_ORIGINAL_FULL_ORACLE'");
replace("['scripts/engine/check-r15-controller-async-pool.ts',","["+JSON.stringify(import.meta.filename)+",'docs/development/contracts/N08-CERTIFIED-FALLBACK-WORK.json','scripts/engine/check-r15-controller-async-pool.ts',");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certified-fallback-multichunk-adapter-')),generated=join(out,'check.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
