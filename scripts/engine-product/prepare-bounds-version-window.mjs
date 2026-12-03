import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs'),contract=resolve('docs/development/contracts/N08-BOUNDS-VERSION-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-version-build-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const patches=[
 ['  get(key: string, values: readonly unknown[], compute: () => Region | null): Region | null {','  get(key: string, values: readonly unknown[], compute: () => Region | null): Region | null {\n    (globalThis as any).__n08BoundsKeys?.add(false,values.length);'],
 ['  getProjected(key: string, values: readonly unknown[], projection: object, model: object, compute: () => Region | null): Region | null {','  getProjected(key: string, values: readonly unknown[], projection: object, model: object, compute: () => Region | null): Region | null {\n    (globalThis as any).__n08BoundsKeys?.add(true,values.length);'],
];
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/studio-bounds-projection-cache.ts')){
 code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(patches)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
`;
const append=`
{let versioned=0,generic=0,slots=0;Object.assign(globalThis,{__n08BoundsKeys:{add:(owned:boolean,count:number)=>{if(owned)versioned++;else generic++;slots+=count;if(!Number.isSafeInteger(slots)||slots>1e9||versioned>1e9||generic>1e9)throw Error('N08_BOUNDS_COUNTER_OVERFLOW');},report:()=>({version:'n08-bounds-keys/1',versioned,generic,slots})}});}
`;
replace('\nconst poolHook=`','\nlet poolHook=`');replace('\nconst append=`','\nlet append=`');
replace("const marker='// Add transformations to the underlying ordinary builder before it is emitted.';",`poolHook+=${JSON.stringify(hook)};append+=${JSON.stringify(append)};\nconst marker='// Add transformations to the underlying ordinary builder before it is emitted.';`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
