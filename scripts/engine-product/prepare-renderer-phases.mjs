import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs'),contract=resolve('docs/development/contracts/N08-RENDERER-PHASES.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-phases-build-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const append=`
import {observeWebGlCpuPhases,webGlCpuPhases} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\','/'))};
{const canvas=()=>document.querySelector('.game-runtime-editor .engine-viewport-webgl') as HTMLCanvasElement;
Object.assign(globalThis,{__n08CpuStart:()=>observeWebGlCpuPhases(canvas()),__n08CpuReport:()=>webGlCpuPhases(canvas())});}
`;
replace('\nconst append=`','\nlet append=`');
replace("const marker='// Add transformations to the underlying ordinary builder before it is emitted.';",`append+=${JSON.stringify(append)};\nconst marker='// Add transformations to the underlying ordinary builder before it is emitted.';`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
