import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs'),contract=resolve('docs/development/contracts/N08-PALETTE-STORAGE-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-storage-build-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const patches=[
 ['        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, boneCount);','        (globalThis as any).__n08PaletteStorage?.add("storage",boneCount*64);gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, boneCount);'],
 ['          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,k.boneCount,gl.RGBA,gl.FLOAT,job.values);','          (globalThis as any).__n08PaletteStorage?.add("batch",job.values.byteLength);gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,4,k.boneCount,gl.RGBA,gl.FLOAT,job.values);'],
 ['      gl.texSubImage2D(','      (globalThis as any).__n08PaletteStorage?.add("direct",values.byteLength);gl.texSubImage2D('],
];
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/webgl-animation-skinner.ts')){
 code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ${JSON.stringify(patches)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
`;
const appended=`
{const counters:Record<string,{calls:number;bytes:number}>={storage:{calls:0,bytes:0},batch:{calls:0,bytes:0},direct:{calls:0,bytes:0}};
Object.assign(globalThis,{__n08PaletteStorage:{add:(kind:string,bytes:number)=>{const row=counters[kind];if(!row||!Number.isSafeInteger(bytes)||bytes<0||row.calls>=1e9||!Number.isSafeInteger(row.bytes+bytes))throw Error('N08_PALETTE_COUNTER_INVALID');row.calls++;row.bytes+=bytes;},report:()=>({version:'n08-palette-storage-work/1',storage:{...counters.storage},batch:{...counters.batch},direct:{...counters.direct}})}});}
`;
replace('\nconst poolHook=`','\nlet poolHook=`');replace('\nconst append=`','\nlet append=`');
replace("const marker='// Add transformations to the underlying ordinary builder before it is emitted.';",`poolHook+=${JSON.stringify(hook)};append+=${JSON.stringify(appended)};\nconst marker='// Add transformations to the underlying ordinary builder before it is emitted.';`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
