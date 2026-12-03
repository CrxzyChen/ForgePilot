import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {createFrustumProductCensus} from './frustum-product-census.mjs';
const contract=resolve('docs/development/contracts/N08-FRUSTUM-PRODUCT-CENSUS.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const path=resolve('studio/electron/renderer/studio-presentation-numeric-cache.ts'),out=mkdtempSync(resolve('artifacts/engine-product/N08/frustum-product-build-adapter-'));
let instrumented=readFileSync(path,'utf8');const edits=[];
function replace(a,b){assert.equal(instrumented.split(a).length,2,a);instrumented=instrumented.replace(a,b);edits.push({before:a,after:b});}
replace('  begin(){this.visit={};this.prepared=0;this.reused=0;}','  begin(){(globalThis as any).__n08ProductCensus?.begin(this);this.visit={};this.prepared=0;this.reused=0;}');
replace("    if(!left||!right||!this.multiply)throw Error('STUDIO_FRUSTUM_VERSION_INVALID');","    if(!left||!right||!this.multiply)throw Error('STUDIO_FRUSTUM_VERSION_INVALID');\n    (globalThis as any).__n08ProductCensus?.miss(this,projection,model);");
const finish='  finish(){for(const[key,row]of this.rows)if(row.visit!==this.visit){this.rows.delete(key);this.bytes-=row.bytes;}this.visit={};}';
// Both matrix and frustum classes have the same finish text. Select the class boundary.
const split=instrumented.indexOf('export class StudioPresentationFrustumCache');assert(split>0);
const tail=instrumented.slice(split);assert.equal(tail.split(finish).length,2);
instrumented=instrumented.slice(0,split)+tail.replace(finish,finish.replace('finish(){','finish(){(globalThis as any).__n08ProductCensus?.finish(this);'));
const target=join(out,'studio-presentation-numeric-cache.ts');writeFileSync(target,instrumented);
const observer=`\nObject.assign(globalThis,{__n08ProductCensus:(${createFrustumProductCensus.toString()})()});\n`;
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=`if(resolve(file)===${JSON.stringify(path)}){const target=${JSON.stringify(target)};assert.equal(hashFile(target),${JSON.stringify(hashFile(target))});bindings[target]=hashFile(target);edits.push({path:resolve(file),instrumented:target});return readFileSync(target,'utf8');}\n`;
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(observer)+';')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),path,sourceHash:hashFile(path),target,targetHash:hashFile(target),edits,observer,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
