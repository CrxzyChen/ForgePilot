import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs'),contract=resolve('docs/development/contracts/N08-SHADOW-MATRIX-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-matrix-build-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/shadow-caster-matrix.ts')){
 const before='return isPrivatePresentationMatrix(matrix) ? matrix : Array.from(matrix);',after='const owned=isPrivatePresentationMatrix(matrix);(globalThis as any).__n08ShadowMatrices?.add(owned);return owned ? matrix : Array.from(matrix);';
 assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});return code.replace(before,after);
}
`;
const append=`
{let borrowed=0,copied=0;Object.assign(globalThis,{__n08ShadowMatrices:{add:(owned:boolean)=>{if(owned)borrowed++;else copied++;if(borrowed>1e9||copied>1e9)throw Error('N08_SHADOW_COUNTER_OVERFLOW');},report:()=>({version:'n08-shadow-matrices/1',borrowed,copied})}});}
`;
replace('\nconst poolHook=`','\nlet poolHook=`');replace('\nconst append=`','\nlet append=`');
replace("const marker='// Add transformations to the underlying ordinary builder before it is emitted.';",`poolHook+=${JSON.stringify(hook)};append+=${JSON.stringify(append)};\nconst marker='// Add transformations to the underlying ordinary builder before it is emitted.';`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
