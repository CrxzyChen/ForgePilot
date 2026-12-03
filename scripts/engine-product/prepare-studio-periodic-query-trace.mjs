/** Low-frequency query-only specialization of the existing isolated phase build. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-query-trace.mjs');
const contract=resolve('docs/development/contracts/N08-PERIODIC-QUERY-TRACE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/periodic-query-adapter-'));
let code=readFileSync(source,'utf8');
const hook='(globalThis as unknown as {__n08QueryTrace:(kind:string,start:number,end:number,tick:number,debt?:number)=>void}).__n08QueryTrace';
const narrow=`
transforms.splice(2,1);
transforms[1].edits=transforms[1].edits.filter(([before])=>before.includes('this.#scheduleOverload ='));
transforms[0].edits.push(${JSON.stringify(['      return { ...structuredClone(metadata), runtime };',`      const n08Started=performance.now();try{return { ...structuredClone(metadata), runtime };}finally{${hook}("query-metadata-clone",n08Started,performance.now(),runtime.tick);}`])});
`;
const marker='const extra=`';assert.equal(code.split(marker).length,2);code=code.replace(marker,narrow+marker);
assert.equal(code.split('queryRows.length<4096').length,2);code=code.replace('queryRows.length<4096','queryRows.length<256');
const binding='bindings[${JSON.stringify(source)}]=hashFile(${JSON.stringify(source)});';assert.equal(code.split(binding).length,2);
const self=import.meta.filename.replaceAll('\\','/'),policy=contract.replaceAll('\\','/');
code=code.replace(binding,`bindings[${JSON.stringify(self)}]=hashFile(${JSON.stringify(self)});bindings[${JSON.stringify(policy)}]=hashFile(${JSON.stringify(policy)});`+binding);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),narrow},null,2));
await import(pathToFileURL(generated).href);
